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

test('late-rts: EDV rows are ignored by the Late RTS plan; pre outside 7:30-2:00 is rejected', () => {
  const p = lateRtsPlan({ now: NOW, req: [REQ_HEAD, req('P1', 'refresh', 'DII5', 'pre', 2), req('E1', 'edv-refresh', 'DII5', 'charge', 2)], stat: [ST_HEAD], snap: [SNAP_HEAD] });
  assert.deepStrictEqual(p.marks.map(m => [m[0], m[4]]), [['P1', 'rejected']]);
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

test('late-rts: pre-loadout Update runs late-rts-pre when a pre row exists, else rejected', async () => {
  // 10:00 AM ET Wed (9:00 CT): inside the pre window
  const T = Date.parse('2026-12-16T15:00:00Z');
  const r = (id, st) => ['x', id, 'refresh', st, '', '', '', 'pre', 'd', String(T - 120000)];
  const preRow = [ 'DII5', '2026-12-16', 'pre', new Date(T - 3600000).toISOString(), 'ok', '1', '{}' ];
  const tabs = { Requests: [REQ_HEAD, r('P5', 'DII5'), r('P4', 'DII4')], RequestStatus: [ST_HEAD], RefreshStatus: [EDV_ST_HEAD], Snapshots: [SNAP_HEAD, preRow] };
  const f = fakeSheets(tabs), q = [];
  const p = new RequestPoller({ read: f.read, write: f.write, enqueue: (j, st) => q.push(`${j}:${st}`) });
  await p.tick(T);
  assert.deepStrictEqual(q, ['late-rts-pre:DII5']);
  const by = Object.fromEntries(f.writes[0].ops[0].values.map(m => [m[0], m[4]]));
  assert.deepStrictEqual(by, { P5: 'running', P4: 'rejected' });
});

test('late-rts-pre: builds a pre row from a route-list capture', () => {
  const LR = require('../src/jobs/late-rts');
  const T = Date.parse('2026-12-16T13:47:00Z');
  const cap = { routes: [{ routeCode: 'CX1', routeId: 'r1', transporterIds: ['T1'], plannedStops: 150 }], drivers: {}, details: {}, captureMeta: { station: 'DII5', mode: 'pre', day: '2026-12-16' } };
  const b = LR.buildPre('DII5', cap, {}, { now: T });
  assert.ok(b.snap || b.refuse);
  if (b.snap) { assert.strictEqual(b.snap.mode, 'pre'); assert.strictEqual(b.snap.date, '2026-12-16'); }
  assert.strictEqual(LR.buildPre('DII4', cap, {}, { now: T }).refuse, 'capture is for DII5, not DII4');
});

test('reminders: Slack webhook text is read from attachments; packed row has no transporter ids', async () => {
  const RM = require('../src/jobs/reminders');
  assert.match(RM.msgText({ text: '', attachments: [{ text: 'Below are poor delivery experiences' }] }), /poor delivery/);
  const T = Date.parse('2026-12-16T15:30:00Z');
  const slack = { call: async () => ({ ok: true, messages: [{ ts: String(T / 1000 - 600), bot_id: 'B1', text: 'Below are 1 delivery addresses where customers have had poor delivery experiences.\nHIGH RISK\nCYCLE_1\nCX12, Stop 40 | AID: X | # Packages: TBA123456789012 | Defects: 2' }] }) };
  const r = await RM.readCdf(slack, 'DII5', '2026-12-16', T);
  assert.strictEqual(r.cdf.posts, 1); assert.deepStrictEqual(r.cdf.rows.map(x => [x.route, x.stop]), [['CX12', 40]]);
  const row = RM.packRow({ station: 'DII5', date: '2026-12-16', compiledAt: T, status: 'ok', entries: [] });
  assert.strictEqual(row.length, 9); assert.strictEqual(row[4], '1');
});

test('van-history: appends today\'s DVIC rows and keeps the existing history', async () => {
  const VH = require('../src/jobs/van-history'), L = require(require('path').join(require('../src/config').VAN_AFFINITY, 'pipeline', 'lib.js'));
  const T = Date.parse('2026-12-16T20:05:00Z'), H = L.HISTORY_HEADER;
  const snap = JSON.stringify({ routes: [{ code: 'CX1', driver: 'Ann B', transporterIds: ['A1'], serviceType: 'Standard Parcel' }] });
  const tabs = {
    Snapshots: [S.SNAP_HEAD, ['DII5', '2026-12-16', 'live', 'x', 'ok', '1', snap]],
    Fleet: [['station', 'vin4', 'van_name', 'van_type'], ['DII5', '1234', 'Van 7', 'EDV']],
    VanHistory: [H, ['2026-12-15', 'DII5', 'A1', 'Ann B', '1234', 'Van 7', 'EDV', 'CX1', '', 'dvic', '']],
    Status: [['station', 'date', 'built_at_iso', 'history_from', 'history_to', 'history_rows', 'history_days'], ['DII5', '2026-12-16', 'x', '', '', '', '']],
    Rows_DII5: [['station', 'date', 'check_id', 'list', 'name', 'vin4', 'seconds', 'route_code', 'route_id', 'sweeper', 'started_local'], ['DII5', '2026-12-16', 'c', 'passed', 'Ann B', '1234', '120', 'CX1', 'r', 'FALSE', '']],
    Rows_DII4: [['station', 'date']], Drivers: []
  };
  const f = fakeSheets(tabs);
  const r = await VH.run({ sink: f, now: T });
  assert.strictEqual(r.rows, 2);
  const ops = f.writes[0].ops; assert.strictEqual(ops[0].values.length, 3);
  assert.deepStrictEqual(ops[1].row.slice(3, 7), ['2026-12-15', '2026-12-16', '2', '2']);
});

test('dvic-texts: off unless DVIC_TEXTS=live; output file parsing', async () => {
  const DT = require('../src/dvic-texts');
  assert.deepStrictEqual(await DT.tick({ dataDir: '/tmp/x', sink: {}, live: false }), { off: true });
  assert.deepStrictEqual(DT.fileOf('SHEET ROWS: /p/rows-1.json (2 RequestStatus row(s): append these FIRST)\nSEND WAVE: /p/wave-1.json (1 text(s) from Quo)', 'SEND WAVE'), ['/p/wave-1.json']);
});

test('pace-texts: plans with Grok rules, claims before sending, never texts twice', async () => {
  const PT = require('../src/pace-texts'), fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-')), T = Date.parse('2026-12-16T21:00:00Z');
  fs.mkdirSync(path.join(dir, 'dvic-private')); fs.writeFileSync(path.join(dir, 'dvic-private', 'personal-phones-2026-12-16.json'), JSON.stringify({ associates: [{ tid: 'A1', phone: '+16165550123', name: 'Ann B' }] }));
  const PCS = require(require('path').join(require('../src/config').LEGACY, 'pace-check', 'src', 'pc-shared.js'));
  const row = { code: 'CX1', drivers: [{ role: 'Primary', tid: 'A1', name: 'Ann B' }], status: 'flag' };
  const key = PCS.driverKey(Object.assign({ station: 'DII5' }, row));
  PT.saveData(dir, 'DII5', { rows: [row] });
  const msg = 'Hi Ann, BRDZ Dispatch pace check on CX1: please let us know if you need help. - BRDZ Dispatch';
  const tabs = { Requests: [S.REQ_HEAD, ['x', 'P1', 'pctext', 'DII5', 'CX1', msg, key, 'personal', 'd', String(T - 60000)]], PaceTexts: [['request_id', 'station', 'date', 'route', 'driver_key', 'status', 'status_at_iso', 'detail']] };
  const f = fakeSheets(tabs), sent = [];
  const r = await PT.tick({ dataDir: dir, read: f.read, sink: f, now: T, live: true, send: async m => { sent.push(m.to); return 'ok'; } });
  assert.strictEqual(r.sent, 1, JSON.stringify(f.writes.map(w => w.ops[0].values)));
  assert.deepStrictEqual(sent, ['+16165550123']);
  await PT.tick({ dataDir: dir, read: f.read, sink: f, now: T + 60000, live: true, send: async m => { sent.push(m.to); return 'ok'; } });
  assert.strictEqual(sent.length, 1);
  assert.ok(!JSON.stringify(f.writes).includes('5550123'), 'no phone number in the sheet rows');
});

test('pace-texts: refuses a route the map shows as finished; markFinished clears its flag', () => {
  const PC = require(require('path').join(require('../src/config').LEGACY, 'pace-check', 'src', 'pc-shared.js'));
  const { markFinished } = require('../src/jobs/late-rts');
  const v1 = { rows: [{ code: 'CX1', status: 'flag', over: 90, projOut: 1300, msg: 'x', plan: [], act: [] }, { code: 'CX2', status: 'flag', over: 90, projOut: 1300 }], count: { flag: 2 } };
  markFinished(v1, { routes: [{ code: 'CX1', risk: 'done' }, { code: 'CX2', risk: 'high' }] });
  assert.strictEqual(v1.rows[0].status, 'done'); assert.strictEqual(v1.rows[0].finished, true); assert.strictEqual(v1.rows[0].msg, undefined);
  assert.strictEqual(v1.rows[1].status, 'flag'); assert.deepStrictEqual(v1.count, { done: 1, flag: 1 });
  const now = Date.parse('2026-12-16T21:00:00Z');
  const p = PC.planSend({ request_id: 'P9', station: 'DII5', route_code: 'CX1', driver_key: '', phone_type: 'personal', message: 'Hi there, pace check on CX1 please speed up.', ms: now },
    { data: { rows: v1.rows }, log: [], phones: { route: {}, personal: {} }, mode: 'live', now });
  assert.strictEqual(p.status, 'failed'); assert.match(p.why, /finished/);
});
