'use strict';
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
const NW = require('../src/jobs/ninemo-weekly');
const NINE = [NW.HEAD9, ['A1', 'Old', 'High', 20, 'W50 (Dec 6–12)']];
const DET = [NW.HEADD, ['A1', '2026-12-06', '', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]];
const row = (pid, st, o = {}) => ({ people: { id: pid, name: 'Driver ' + pid }, stationCode: st, dateRange: { start: '2026-12-13', end: '2026-12-19' },
  sixWeek: { overallTier: o.tier || { metric: 18, tier: 'High' } },
  safety: { defects: 2, seatBelt: { metric: 1 }, speeding: { metric: 1 }, distraction: null, followingDistance: { metric: 0 }, stopSignNoStop: { metric: 1 }, stopSignRollingStop: null, redLight: { metric: 1 }, fico: { metric: 0 } },
  quality: { cdnf: { defects: 1 }, dsb: { defects: 0 }, dcr: { defects: 2 } } });
const people = { p1: { transporterId: 'A1' }, p2: { transporterId: 'B2' }, p3: {} };
function fakeNm(byStation, waiting = []) {
  return { close: async () => {}, people: async () => people,
    req: async (m, p) => { assert.strictEqual(m, 'GET');
      if (/overview/.test(p)) { assert.match(p, /year=2026&week=51/); return byStation[p.match(/stationCode=(\w+)/)[1]] || []; }
      if (/enable-send/.test(p)) return { waitingMetrics: waiting }; return null; } };
}
const sink = writes => ({ read: async (id, tab) => tab === '9mo' ? NINE : DET, write: async (id, ops) => writes.push({ id, ops }) });
const WED = Date.parse('2026-12-23T13:00:00Z');      // Wed 8 AM ET

test('9mo weekly: next week from the tabs, week label', () => {
  assert.deepStrictEqual(NW.nextWeek(NINE, DET), { year: 2026, week: 51, start: '2026-12-13' });
  assert.strictEqual(NW.weekLabel(51, '2026-12-13'), 'W51 (Dec 13–19)');
  assert.strictEqual(NW.weekLabel(53, '2026-12-27'), 'W53 (Dec 27–Jan 2)');
});

test('9mo weekly: two-station drivers summed, unrated blank, FICO 0 blank, appends only new detail', async () => {
  const w = [];
  const r = await NW.run({ sink: sink(w), now: WED, live: true, nm: fakeNm({ DII5: [row('p1', 'DII5'), row('p2', 'DII5', { tier: { metric: -1, tier: '-' } }), row('p3', 'DII5')], DII4: [row('p2', 'DII4', { tier: { metric: 9, tier: 'Normal' } })] }) });
  assert.deepStrictEqual(r, { week: 51, nine: 2, detail: 2 });
  const [detail, nine] = w[0].ops;
  assert.strictEqual(w[0].id, NW.SCORECARD);
  assert.deepStrictEqual(nine.values, [['A1', 'Driver p1', 'High', 18, 'W51 (Dec 13–19)'], ['B2', 'Driver p2', 'Normal', 9, 'W51 (Dec 13–19)']]);
  assert.deepStrictEqual(detail.values[0], ['A1', '2026-12-13', '', 1, 1, 0, 0, 2, 2, 1, 0, 2, 0]);
  assert.deepStrictEqual(detail.values[1].slice(3), [2, 2, 0, 0, 4, 4, 2, 0, 4, 0]);
});

test('9mo weekly: waits while unpublished or 9mo still filling; not before the week ends; dry run writes nothing', async () => {
  const w = [];
  assert.deepStrictEqual(await NW.run({ sink: sink(w), now: WED, live: true, nm: fakeNm({}) }), { notPublished: true, week: 51, missing: ['DII5', 'DII4'] });
  assert.deepStrictEqual((await NW.run({ sink: sink(w), now: WED, live: true, nm: fakeNm({ DII5: [row('p1', 'DII5')] }) })).missing, ['DII4']);   // half-published week: wait
  const r = await NW.run({ sink: sink(w), now: WED, live: true, nm: fakeNm({ DII5: [row('p1', 'DII5')], DII4: [row('p2', 'DII4')] }, ['POD']) });
  assert.ok(r.waiting);
  assert.deepStrictEqual(await NW.run({ sink: sink(w), now: Date.parse('2026-12-19T15:00:00Z'), live: true, nm: fakeNm({}) }), { notYet: true });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-'));
  const d = await NW.run({ sink: sink(w), now: WED, live: false, dataDir, nm: fakeNm({ DII5: [row('p1', 'DII5')], DII4: [row('p2', 'DII4')] }) });
  assert.ok(d.dryRun); assert.strictEqual(w.length, 0);
  const late = await NW.run({ sink: sink(w), now: Date.parse('2026-12-23T23:05:00Z'), live: true, nm: fakeNm({ DII5: [row('p1', 'DII5')], DII4: [row('p2', 'DII4')] }, ['POD']) });   // Wed 6:05 PM ET: last try writes
  assert.strictEqual(late.week, 51);
});
