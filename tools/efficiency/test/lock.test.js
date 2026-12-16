'use strict';
process.env.EFF_NO_VERIFY = '1';   // these tests record posted without Discord; verification is tested in watchdog.test.js
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const LOCKJS = path.join(__dirname, '..', 'scripts', 'browser-lock.js');
const PREP = '/workspace/ops-center-build/late-rts/pipeline/onroad-prep.js';
function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'effl-')); }
const run = (runs, args, extra) => cp.spawnSync('node', [LOCKJS].concat(args), { env: Object.assign({}, process.env, { LRTS_RUNS: runs }, extra || {}), encoding: 'utf8' });
const spawnBg = (runs, args) => { const c = cp.spawn('node', [LOCKJS].concat(args), { env: Object.assign({}, process.env, { LRTS_RUNS: runs }) }); let out = ''; c.stdout.on('data', d => out += d); return { c, out: () => out, done: new Promise(r => c.on('close', code => r(code))) }; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('acquire, status, release; release never removes someone else\'s lock', () => {
  const runs = tmp();
  let r = run(runs, ['acquire', '--job', 'a', '--wait-min', '0']); assert.strictEqual(r.status, 0); assert.match(r.stdout, /LOCK ACQUIRED discord-a-/);
  r = run(runs, ['acquire', '--job', 'b', '--wait-min', '0']); assert.strictEqual(r.status, 10); assert.match(r.stdout, /LOCK TIMEOUT/);
  assert.match(run(runs, ['status']).stdout, /discord a/);
  // another job's lock appears under job a's name: release must leave it
  fs.writeFileSync(path.join(runs, 'LOCK.json'), JSON.stringify({ runId: '2026-12-08-1301', startedAt: Date.now(), pid: 0 }));
  assert.match(run(runs, ['release', '--job', 'a']).stdout, /not ours/); assert.ok(fs.existsSync(path.join(runs, 'LOCK.json')));
  fs.unlinkSync(path.join(runs, 'LOCK.json'));
  run(runs, ['acquire', '--job', 'c', '--wait-min', '0']); assert.match(run(runs, ['release', '--job', 'c']).stdout, /LOCK RELEASED/); assert.ok(!fs.existsSync(path.join(runs, 'LOCK.json')));
  run(runs, ['release', '--job', 'a']); run(runs, ['release', '--job', 'b']);
  for (const j of ['a', 'b', 'c']) try { fs.unlinkSync(path.join(__dirname, '..', 'state', 'lock-' + j + '.json')); } catch (e) {}
});

test('waits for a held Late RTS style lock and takes it when released', async () => {
  const runs = tmp();
  fs.writeFileSync(path.join(runs, 'LOCK.json'), JSON.stringify({ runId: '2026-12-08-1216', startedAt: Date.now(), pid: 99999 }));
  const p = spawnBg(runs, ['acquire', '--job', 'w', '--wait-min', '1', '--poll-sec', '1']);
  await sleep(2500); assert.match(p.out(), /browser busy/); assert.doesNotMatch(p.out(), /ACQUIRED/);
  fs.unlinkSync(path.join(runs, 'LOCK.json'));
  assert.strictEqual(await p.done, 0); assert.match(p.out(), /LOCK ACQUIRED .* after waiting/);
  run(runs, ['release', '--job', 'w']);
});

test('stale lock (older than --stale-min) is taken over', () => {
  const runs = tmp();
  fs.writeFileSync(path.join(runs, 'LOCK.json'), JSON.stringify({ runId: '2026-12-08-1100', startedAt: Date.now() - 40 * 60000, pid: 0 }));
  const r = run(runs, ['acquire', '--job', 's', '--wait-min', '0']); assert.strictEqual(r.status, 0); assert.match(r.stdout, /taking over STALE lock/);
  run(runs, ['release', '--job', 's']);
});

test('only one of two simultaneous acquirers wins', async () => {
  const runs = tmp();
  const [p1, p2] = [spawnBg(runs, ['acquire', '--job', 'x1', '--wait-min', '0']), spawnBg(runs, ['acquire', '--job', 'x2', '--wait-min', '0'])];
  const codes = [await p1.done, await p2.done]; assert.deepStrictEqual(codes.sort(), [0, 10]);
  for (const j of ['x1', 'x2']) { run(runs, ['release', '--job', j]); try { fs.unlinkSync(path.join(__dirname, '..', 'state', 'lock-' + j + '.json')); } catch (e) {} }
});

test('Late RTS prep waits for a Discord lock, then runs; with wait 0 it skips (exit 10)', async () => {
  const runs = tmp(), dl = tmp(), sheets = tmp();
  const env = { LRTS_RUNS: runs, LRTS_DOWNLOADS: dl, LRTS_TEST_DIR: sheets, LRTS_NO_SERVER: '1', LRTS_FAKE_NOW: '2026-12-08T13:16:00-05:00' };
  // the fake clock is frozen, so a lock started "now" (fake) stays fresh until it is removed
  const mk = () => fs.writeFileSync(path.join(runs, 'LOCK.json'), JSON.stringify({ runId: 'discord-leaderboard-test', startedAt: Date.parse('2026-12-08T13:12:00-05:00'), pid: 0, kind: 'discord' }));
  mk();
  const r0 = cp.spawnSync('node', [PREP], { env: Object.assign({}, process.env, env, { LRTS_LOCK_WAIT_MIN: '0' }), encoding: 'utf8' });
  assert.strictEqual(r0.status, 10, r0.stdout + r0.stderr); assert.match(r0.stdout, /still held after waiting 0 min/);
  const c = cp.spawn('node', [PREP], { env: Object.assign({}, process.env, env, { LRTS_LOCK_WAIT_MIN: '2' }) }); let out = ''; c.stdout.on('data', d => out += d);
  const done = new Promise(r => c.on('close', code => r(code)));
  await sleep(1500); assert.match(out, /Waiting up to 2 min/); assert.doesNotMatch(out, /RESULT/);
  fs.unlinkSync(path.join(runs, 'LOCK.json'));
  assert.strictEqual(await done, 0, out); assert.match(out, /Lock cleared after waiting/); assert.match(out, /RESULT: READY/);
});
