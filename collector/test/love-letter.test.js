'use strict';
const test = require('node:test'), assert = require('node:assert');
const LL = require('../src/jobs/love-letter');
const { STATIONS } = require('../src/config');

// Fake browser: answers same-origin fetches (Fleet) and the observe-only hook reads (routes page, safety dashboard).
function fakeBrowser({ date, st, signIn = false }) {
  const sa = STATIONS[st].sa;
  const pair = (r, s) => ({ reporterId: r, serviceAreaId: s });
  const stats = { inspectionsStatList: [
    { vehicleIdentifier: 'V1', inspectionStats: [{ inspectionType: 'PRE_TRIP_DVIC', inspectionDetails: [pair('a', sa)] }, { inspectionType: 'POST_TRIP_DVIC', inspectionDetails: [pair('a', sa)] }] },
    { vehicleIdentifier: 'V2', inspectionStats: [{ inspectionType: 'PRE_TRIP_DVIC', inspectionDetails: [pair('b', sa)] }] }] };
  const vehicles = [{ vin: 'V1', serviceStation: { stationCode: st } }, { vin: 'V2', serviceStation: { stationCode: st } }];
  const [y, m, d] = date.split('-').map(Number);
  const routes = { rmsRouteSummaries: [{ serviceAreaId: sa, localDate: [y, m, d], routeDeliveryProgress: { routePackageSummary: { RETURNED: 3, UNDELIVERABLE: 1, REMAINING: 0 } } },
    { serviceAreaId: sa, localDate: [y, m, d], routeDeliveryProgress: { routePackageSummary: { RETURNED: 2 } } }] };
  const seen = [{ u: 'https://logistics.amazon.com/x/route-summaries?d=1', j: routes }];
  const tabs = [];
  return { tabs, openTab: async () => { let url = ''; const t = {
    goto: async u => { url = signIn ? 'https://www.amazon.com/ap/signin' : u; },
    url: () => url,
    signInWall: () => signIn,
    close: async () => {},
    evaluate: async expr => {
      if (/fetch\(/.test(expr)) { const body = /inspection-stats/.test(expr) ? stats : vehicles; return { status: 200, url, body: JSON.stringify(body) }; }
      if (/\.every\(/.test(expr)) return !/safety/.test(url);   // the safety dashboard never answers in this fake
      if (/__dsSeen/.test(expr)) return JSON.stringify(seen);
      if (/innerText/.test(expr)) return '5 Returned to station';
      return null;
    } }; tabs.push(t); return t; } };
}
function fakeSink(existing = []) { const writes = []; return { writes, read: async () => existing, write: async (id, ops) => { writes.push(ops); return { ok: true }; } }; }

test('love-letter catch-up (1:30 AM local) writes fleet + RTS rows for the previous ops date, skips post-trip %', async () => {
  const now = Date.parse('2026-12-19T06:30:00Z'); // 1:30 AM ET -> ops date 2026-12-18 for DII5
  const sink = fakeSink(), logs = [];
  const r = await LL.run({ browser: fakeBrowser({ date: '2026-12-18', st: 'DII5' }), sink, station: 'DII5', budgetMs: 2000, now, log: m => logs.push(m) });
  assert.strictEqual(r.rows, 2);
  const ops = sink.writes[0];
  const fleet = ops.find(o => o.row[2] === 'fleet_post_trip'), rts = ops.find(o => o.row[2] === 'rts_packages');
  assert.deepStrictEqual(fleet.row.slice(0, 5), ['DII5', '2026-12-18', 'fleet_post_trip', '1', '2']);
  assert.deepStrictEqual(rts.row.slice(0, 4), ['DII5', '2026-12-18', 'rts_packages', '5']);
  assert.match(logs.join('\n'), /catch-up/);
  assert.doesNotMatch(logs.join('\n'), /post-trip %/);
});

test('love-letter catch-up never lowers the evening fleet row', async () => {
  const now = Date.parse('2026-12-19T06:30:00Z');
  const sink = fakeSink([['DII5', '2026-12-18', 'fleet_post_trip', '2', '2']]), logs = [];
  const r = await LL.run({ browser: fakeBrowser({ date: '2026-12-18', st: 'DII5' }), sink, station: 'DII5', budgetMs: 2000, now, log: m => logs.push(m) });
  assert.strictEqual(r.rows, 1);
  assert.match(logs.join('\n'), /kept the evening row/);
});

test('love-letter stops on a Cortex sign-in wall and writes nothing', async () => {
  const sink = fakeSink();
  const r = await LL.run({ browser: fakeBrowser({ date: '2026-12-18', st: 'DII5', signIn: true }), sink, station: 'DII5', budgetMs: 2000, now: Date.parse('2026-12-19T06:30:00Z') });
  assert.deepStrictEqual(r, { signIn: true });
  assert.strictEqual(sink.writes.length, 0);
});
