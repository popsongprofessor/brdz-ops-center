'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const RT = require('../src/reminder-texts'), RM = require('../src/jobs/reminders');
const { SHEETS } = require('../src/config');
const C = require('../../tools/driver-reminders/src/core.js');
const T = Date.parse('2026-12-19T17:00:00Z');                      // 12:00 PM ET, 11:00 AM CT
const PHONE = '+16165550142';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-'));
  fs.mkdirSync(path.join(dir, 'dvic-private'));
  fs.writeFileSync(path.join(dir, 'dvic-private', 'personal-phones-2026-12-19.json'), JSON.stringify({ associates: [{ tid: 'A1', phone: PHONE }] }));
  const capture = { capturedAt: T, routes: [
    { code: 'CX1', driver: 'Ann B', tid: 'A1', stops: [{ seq: 1 }, { seq: 12, pickup: true, pickups: 1, done: false }] },
    { code: 'CX2', driver: 'Bo C', tid: 'B2', stops: [{ seq: 5, hub: true, pkgs: 3, done: false }] }] };
  const snap = C.compile({ station: 'DII5', date: '2026-12-19', now: T, capture, cdf: { rows: [], posts: 0 }, cdfSource: null, phones: { A1: PHONE }, settings: { mode: 'practice' } });
  fs.mkdirSync(path.join(dir, 'reminders'));
  fs.writeFileSync(path.join(dir, 'reminders', 'compile-DII5-2026-12-19.json'), JSON.stringify({ snap, capture }));
  return dir;
}
const REQ_HEAD = ['timestamp', 'request_id', 'type', 'station', 'route_code', 'status', 'rescuer', 'mode', 'requested_by', 'client_epoch'];
function fakes(reqRows, sendRows = []) {
  const writes = [];
  return { writes,
    read: async (id, tab) => tab === 'Requests' ? [REQ_HEAD].concat(reqRows) : (assert.strictEqual(id, SHEETS.lateRts), [RT.HEAD].concat(sendRows)),
    sink: { write: async (id, ops, label) => { writes.push({ id, ops, label }); } } };
}
const rowsOf = w => w.flatMap(x => x.ops[0].values);

test('reminder-texts practice: records practice / no_phone rows, sends nothing, no numbers or bodies on the sheet', async () => {
  const dir = setup(), f = fakes([['', 'M1', 'remind', 'DII5', 'CX1,CX2', 'send', '', '', 'Disp', String(T - 60000)]]);
  let sent = 0;
  const r = await RT.tick({ dataDir: dir, read: f.read, sink: f.sink, now: T, live: false, send: async () => { sent++; return 'ok'; } });
  assert.strictEqual(sent, 0);
  const rows = rowsOf(f.writes);
  assert.deepStrictEqual(rows.map(x => [x[3], x[4]]), [['CX1', 'practice'], ['CX2', 'no_phone']]);
  const all = JSON.stringify(rows); assert.ok(!all.includes('5550142') && !all.includes('Pickup at stop'));
  assert.ok(all.includes('0142'));                                // last 4 only
  assert.deepStrictEqual(await RT.tick({ dataDir: dir, read: f.read, sink: f.sink, now: T + 60000, live: false }), { idle: true });   // handled once
  assert.strictEqual(r.sent, 0);
});

test('reminder-texts live: claims, sends once, records sent; reasons are not re-texted', async () => {
  const dir = setup(), f = fakes([['', 'M2', 'remind', 'DII5', 'CX1', 'send', '', '', 'Disp', String(T - 60000)]]);
  const calls = [];
  const r = await RT.tick({ dataDir: dir, read: f.read, sink: f.sink, now: T, live: true, send: async c => { calls.push(c); return 'ok'; } });
  assert.strictEqual(calls.length, 1); assert.strictEqual(calls[0].to, PHONE); assert.match(calls[0].content, /CX1 reminders/);
  assert.strictEqual(r.sent, 1);
  assert.deepStrictEqual(rowsOf(f.writes).map(x => x[4]), ['sending', 'sent']);
  const prior = rowsOf(f.writes);
  const g = fakes([['', 'M3', 'remind', 'DII5', 'CX1', 'send', '', '', 'Disp', String(T + 60000)]], prior);
  await RT.tick({ dataDir: dir, read: g.read, sink: g.sink, now: T + 120000, live: true, send: async c => { calls.push(c); return 'ok'; } });
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(rowsOf(g.writes).map(x => x[4]), ['already_sent']);
});

test('reminder-texts: expired presses, missing compile, CDF re-check queues a recompile', async () => {
  const dir = setup(), queued = [];
  const f = fakes([['', 'M4', 'remind', 'DII5', 'CX1', 'send', '', '', 'Disp', String(T - 30 * 60000)],
    ['', 'M5', 'remind', 'DII4', 'CX9', 'send', '', '', 'Disp', String(T - 60000)],
    ['', 'C1', 'remind-refresh', 'DII5', '', 'recheck', '', '', 'Disp', String(T - 60000)]]);
  await RT.tick({ dataDir: dir, read: f.read, sink: f.sink, now: T, live: true, enqueue: (j, st) => queued.push(j + ':' + st), send: async () => assert.fail('no send') });
  const rows = rowsOf(f.writes);
  assert.deepStrictEqual(rows.map(x => [x[0], x[4]]).sort(), [['C1', 'recheck'], ['M4', 'expired'], ['M5', 'failed']]);
  assert.deepStrictEqual(queued, ['reminders-cdf:DII5']);
});

test('reminder-texts: waits for the phone list instead of failing', async () => {
  const dir = setup(); fs.rmSync(path.join(dir, 'dvic-private'), { recursive: true });
  const f = fakes([['', 'M6', 'remind', 'DII5', 'CX1', 'send', '', '', 'Disp', String(T - 60000)]]); let asked = 0;
  const r = await RT.tick({ dataDir: dir, read: f.read, sink: f.sink, now: T, live: true, enqueuePhones: () => asked++ });
  assert.deepStrictEqual(r, { idle: true }); assert.strictEqual(asked, 1); assert.strictEqual(f.writes.length, 0);
});

test('reminders recheck: recompiles from the saved capture with phone last 4 and no transporter ids on the sheet', async () => {
  const dir = setup(), writes = [];
  const slack = { call: async () => ({ ok: true, messages: [{ ts: String(T / 1000 - 600), text: 'Below are poor delivery experiences.\nHIGH RISK\nCX2, Stop 5 | # Packages: TBA123456789012 | Defects: 1' }] }) };
  await RM.recheck({ sink: { write: async (id, ops) => writes.push(ops) }, station: 'DII5', now: T, slack, dataDir: dir });
  const row = writes[0][0].row, snap = JSON.parse(row.slice(5).join(''));
  assert.strictEqual(snap.sources.cdf.status, 'ok');
  assert.strictEqual(snap.entries.find(e => e.route === 'CX1').last4, '0142');
  assert.ok(!JSON.stringify(row).includes('"tid"') && !JSON.stringify(row).includes(PHONE));
  assert.strictEqual(RM.loadLocal(dir, 'DII5', '2026-12-19').snap.entries[0].tid, 'A1');
});
