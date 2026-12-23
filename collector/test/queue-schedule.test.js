'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Queue } = require('../src/queue');
const { dueSlots } = require('../src/schedule');
const { STATIONS, TIMETABLE } = require('../src/config');
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('queue runs one job at a time, in order', async () => {
  const q = new Queue(), seen = []; let active = 0, maxActive = 0;
  const job = n => async () => { active++; maxActive = Math.max(maxActive, active); await sleep(20); seen.push(n); active--; };
  q.add('a', job('a')); q.add('b', job('b')); q.add('c', job('c'));
  await q.drain();
  assert.deepStrictEqual(seen, ['a', 'b', 'c']); assert.strictEqual(maxActive, 1);
});
test('queue skips a duplicate that is already waiting or running', async () => {
  const q = new Queue(); let n = 0;
  q.add('dvic:DII4', async () => { n++; await sleep(20); });
  assert.strictEqual(q.add('dvic:DII4', async () => { n++; }), false);
  await q.drain(); assert.strictEqual(n, 1);
});
test('a stuck job times out and the next one still runs', async () => {
  const logs = [], q = new Queue({ log: m => logs.push(m) }); let ran = false;
  q.add('stuck', () => new Promise(() => {}), { timeoutMs: 50 });
  q.add('next', async () => { ran = true; });
  await q.drain();
  assert.ok(ran); assert.ok(logs.some(l => /stuck failed: timed out/.test(l)));
});

const DVIC = TIMETABLE.filter(e => e.job === 'dvic');
const firedAt = iso => dueSlots(DVIC, STATIONS, Date.parse(iso), new Set()).map(s => `${s.station} ${s.slot}`);
test('DVIC slots are station-local: 11:30 ET for DII5, 11:30 CT for DII4 (December, standard time)', () => {
  assert.deepStrictEqual(firedAt('2026-12-16T16:30:00Z'), ['DII5 11:30']);
  assert.deepStrictEqual(firedAt('2026-12-16T17:30:00Z'), ['DII5 12:30', 'DII4 11:30']);
  assert.deepStrictEqual(firedAt('2026-12-16T20:00:00Z'), ['DII4 14:00']);
});
test('summer time is handled (July: 11:30 ET = 15:30Z)', () => {
  assert.deepStrictEqual(firedAt('2026-07-15T15:30:00Z'), ['DII5 11:30']);
});
test('six checks per station per day, at the times Clifford set', () => {
  const fired = new Set(), slots = [];
  for (let t = Date.parse('2026-12-16T05:00:00Z'); t < Date.parse('2026-12-17T05:00:00Z'); t += 30000)
    for (const s of dueSlots(DVIC, STATIONS, t, fired)) { fired.add(s.key); slots.push(`${s.station} ${s.slot}`); }
  for (const st of ['DII5', 'DII4']) assert.deepStrictEqual(slots.filter(s => s.startsWith(st)).map(s => s.split(' ')[1]), ['11:30', '12:00', '12:30', '13:00', '13:30', '14:00']);
});
test('a slot up to 10 min late still fires; later than that it is skipped', () => {
  assert.deepStrictEqual(firedAt('2026-12-16T16:40:00Z'), ['DII5 11:30']);
  assert.deepStrictEqual(firedAt('2026-12-16T16:41:00Z'), []);
});

test('Late RTS runs every 30 min at :15/:45 local, DII5 to 10:15 PM ET, DII4 to 10:45 PM CT', () => {
  const LR = TIMETABLE.filter(e => e.job === 'late-rts'), fired = new Set(), slots = [];
  for (let t = Date.parse('2026-12-16T05:00:00Z'); t < Date.parse('2026-12-17T07:00:00Z'); t += 30000)
    for (const s of dueSlots(LR, STATIONS, t, fired)) { fired.add(s.key); slots.push(`${s.station} ${s.slot}`); }
  const d5 = slots.filter(s => s.startsWith('DII5')), d4 = slots.filter(s => s.startsWith('DII4'));
  assert.strictEqual(d5[0], 'DII5 12:15'); assert.strictEqual(d5[d5.length - 1], 'DII5 22:15'); assert.strictEqual(d5.length, 21);
  assert.strictEqual(d4[0], 'DII4 12:15'); assert.strictEqual(d4[d4.length - 1], 'DII4 22:45'); assert.strictEqual(d4.length, 22);
});
test('nothing runs on a no-route day (Christmas)', () => {
  assert.deepStrictEqual(dueSlots(TIMETABLE, STATIONS, Date.parse('2026-12-25T17:30:00Z'), new Set()), []);
});

test('alerts: texts once per kind per day, only to ALERT_PHONE, and only logs when not set up', async () => {
  const { alertOnce } = require('../src/alert'), os = require('os'), fs = require('fs'), path = require('path');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alert-')), calls = [];
  const fetchImpl = async (u, o) => { calls.push({ u, body: JSON.parse(o.body), auth: o.headers.authorization }); return { status: 202, ok: true }; };
  const opts = { dataDir, fetchImpl, key: 'k', to: '+15555550100', now: Date.parse('2026-12-17T14:00:00Z') };
  assert.ok((await alertOnce('fleetos-signin', 'sign in', opts)).sent);
  assert.ok((await alertOnce('fleetos-signin', 'sign in', opts)).skipped);
  assert.ok((await alertOnce('fleetos-signin', 'sign in', Object.assign({}, opts, { now: Date.parse('2026-12-18T14:00:00Z') }))).sent);
  assert.strictEqual(calls.length, 2); assert.deepStrictEqual(calls[0].body.to, ['+15555550100']); assert.strictEqual(calls[0].body.from, 'PNX0ANYmnR');
  assert.strictEqual(calls[0].u, 'https://api.quo.com/v1/messages');
  assert.deepStrictEqual(await alertOnce('x', 'y', { dataDir, fetchImpl, key: '', to: '' }), { skipped: 'not configured' });
  assert.strictEqual(calls.length, 2);
});
