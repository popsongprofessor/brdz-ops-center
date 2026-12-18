'use strict';
const test = require('node:test'), assert = require('node:assert');
const { lateRtsPlan, RequestPoller, S, R } = require('../src/requests');

// Wed 2026-12-16 3:00 PM ET (2:00 PM CT): inside both on-road windows, not near :15/:45
const NOW = Date.parse('2026-12-16T20:00:00Z');
const REQ_HEAD = S.REQ_HEAD, ST_HEAD = S.STATUS_HEAD, SNAP_HEAD = S.SNAP_HEAD, EDV_ST_HEAD = R.STATUS_HEAD;
const req = (id, type, st, mode, agoMin) => ['x', id, type, st, '', '', '', mode, 'disp', String(NOW - agoMin * 60000)];
const snapRow = (st, agoMin) => [st, '2026-12-16', 'live', new Date(NOW - agoMin * 60000).toISOString(), 'ok', '1', '{}'];

test('late-rts: new Update request runs; old one expires; answered one is done', () => {
  const p = lateRtsPlan({ now: NOW,
    req: [REQ_HEAD, req('R1', 'refresh', 'DII5', 'live', 3), req('R2', 'refresh', 'DII5', 'live', 60), req('R3', 'refresh', 'DII4', 'live', 30)],
    stat: [ST_HEAD], snap: [SNAP_HEAD, snapRow('DII5', 40), snapRow('DII4', 20)] });
  const by = Object.fromEntries(p.marks.map(m => [m[0], m[4]]));
  assert.deepStrictEqual(by, { R1: 'running', R2: 'expired', R3: 'done' });
  assert.deepStrictEqual(p.run, ['DII5']);
});

test('late-rts: refused when updated < 10 min before; left alone when a pull is queued', () => {
  const a = lateRtsPlan({ now: NOW, req: [REQ_HEAD, req('R1', 'refresh', 'DII5', 'live', 2)], stat: [ST_HEAD], snap: [SNAP_HEAD, snapRow('DII5', 5)] });
  assert.strictEqual(a.marks[0][4], 'rejected');
  const b = lateRtsPlan({ now: NOW, req: [REQ_HEAD, req('R1', 'refresh', 'DII5', 'live', 2)], stat: [ST_HEAD], snap: [SNAP_HEAD, snapRow('DII5', 40)], busy: () => true });
  assert.strictEqual(b.marks.length, 0); assert.deepStrictEqual(b.run, []);
});

test('late-rts: pre-loadout and EDV rows are ignored by the Late RTS plan', () => {
  const p = lateRtsPlan({ now: NOW, req: [REQ_HEAD, req('P1', 'refresh', 'DII5', 'pre', 2), req('E1', 'edv-refresh', 'DII5', 'charge', 2)], stat: [ST_HEAD], snap: [SNAP_HEAD] });
  assert.strictEqual(p.marks.length, 0);
});

function fakeSheets(tabs) {
  const writes = [];
  return { writes, read: async (id, tab) => tabs[tab] || [], write: async (id, ops, label) => { writes.push({ id, ops, label }); return { ok: true }; } };
}

test('poller: idle when nothing is open (big tabs not read)', async () => {
  const f = fakeSheets({ Requests: [REQ_HEAD], RequestStatus: [ST_HEAD], RefreshStatus: [EDV_ST_HEAD] });
  let bigRead = false; const read = async (id, tab) => { if (/Snapshots|DII/.test(tab)) bigRead = true; return f.read(id, tab); };
  const p = new RequestPoller({ read, write: f.write, enqueue: () => {} });
  assert.deepStrictEqual(await p.tick(NOW), { idle: true }); assert.strictEqual(bigRead, false);
});

test('poller: Update queues late-rts once, writes running, dry run does not repeat', async () => {
  const f = fakeSheets({ Requests: [REQ_HEAD, req('R1', 'refresh', 'DII4', 'live', 2)], RequestStatus: [ST_HEAD], RefreshStatus: [EDV_ST_HEAD], Snapshots: [SNAP_HEAD, snapRow('DII4', 40)] });
  const q = []; const p = new RequestPoller({ read: f.read, write: f.write, enqueue: (j, st, t) => q.push(`${j}:${st}:${t}`), dryRun: true });
  await p.tick(NOW); await p.tick(NOW + 60000);
  assert.deepStrictEqual(q, ['late-rts:DII4:button']);
  assert.strictEqual(f.writes.length, 1);
  assert.deepStrictEqual(f.writes[0].ops[0].op, 'appendRows');
  assert.strictEqual(f.writes[0].ops[0].values[0][4], 'running');
});

test('poller: EDV full refresh queues edv with force; failed pull marks the request failed', async () => {
  const edvRow = ['2026-12-16', new Date(NOW - 3 * 3600000).toISOString(), '1', JSON.stringify({ status: 'ok', station: 'DII5', date: '2026-12-16', builtAt: new Date(NOW - 3 * 3600000).toISOString(), charge: { status: 'ok', vans: [{}], readAt: new Date(NOW - 3 * 3600000).toISOString() } })];
  const tabs = { Requests: [REQ_HEAD, req('E1', 'edv-refresh', 'DII5', 'full', 2)], RequestStatus: [ST_HEAD], RefreshStatus: [EDV_ST_HEAD], DII5: [['date', 'builtAt', 'revision', 'json'], edvRow], DII4: [['date', 'builtAt', 'revision', 'json']] };
  const f = fakeSheets(tabs); const q = [];
  const p = new RequestPoller({ read: f.read, write: f.write, enqueue: (j, st, t, o) => q.push([j, st, o]) });
  await p.tick(NOW);
  assert.deepStrictEqual(q, [['edv', 'DII5', { force: true }]]);
  tabs.RefreshStatus = [EDV_ST_HEAD, f.writes[0].ops[0].values[0]];
  await p.answer('edv', 'DII5', { error: 'no miles file in Slack today' }, NOW + 60000);
  const last = f.writes[f.writes.length - 1].ops[0].values[0];
  assert.deepStrictEqual([last[0], last[4], last[6]], ['E1', 'failed', 'no miles file in Slack today']);
});

test('schedule-history: one row per shift/block in the window, label exactly as Cortex has it', () => {
  const { rowsFor } = require('../src/jobs/schedule-history');
  const people = { p1: { name: 'Ann B', tid: 'A1', sh: { '2026-12-15': [{ shiftName: 'VTO', mappingStatus: 'ACTIVE' }], '2026-12-01': [{ shiftName: 'VTO' }] }, res: { '2026-12-16': [{ shiftName: 'Driver 10h', mappingStatus: 'ACTIVE' }] } } };
  const r = rowsFor('DII5', people, '2026-12-09', '2026-12-16', 'T');
  assert.deepStrictEqual(r, [['DII5', '2026-12-15', 'Ann B', 'A1', 'shift', 'VTO', 'ACTIVE', 'T'], ['DII5', '2026-12-16', 'Ann B', 'A1', 'block', 'Driver 10h', 'ACTIVE', 'T']]);
});
