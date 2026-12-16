'use strict';
process.env.EFF_NO_VERIFY = '1';   // these tests record posted without Discord; verification is tested in watchdog.test.js
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const EFF = path.join(__dirname, '..', 'scripts', 'eff.js');
const mk = () => ({ EFF_STATE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'effs-')), EFF_OUT_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'effo-')), EFF_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'effd-')) });
const run = (env, args, now) => cp.spawnSync('node', [EFF].concat(args, now ? ['--now', now] : []), { env: Object.assign({}, process.env, env), encoding: 'utf8' });

test('guard: post once, unknown after a crash, never twice', () => {
  const env = mk(), at = '2026-12-08T15:15:00-05:00';
  let r = run(env, ['guard', '--station', 'DII5', '--what', 'leaderboard', '--slot', '3:15p'], at); assert.strictEqual(r.status, 0); assert.match(r.stdout, /OK TO POST/);
  r = run(env, ['guard', '--station', 'DII5', '--what', 'leaderboard', '--slot', '3:15p'], at); assert.strictEqual(r.status, 21); assert.match(r.stdout, /Read the channel/);
  assert.strictEqual(run(env, ['record', '--station', 'DII5', '--what', 'leaderboard', '--slot', '3:15p', '--status', 'failed'], at).status, 0);
  assert.strictEqual(run(env, ['guard', '--station', 'DII5', '--what', 'leaderboard', '--slot', '3:15p'], at).status, 0);   // confirmed not posted -> may retry
  run(env, ['record', '--station', 'DII5', '--what', 'leaderboard', '--slot', '3:15p', '--status', 'posted'], at);
  r = run(env, ['guard', '--station', 'DII5', '--what', 'leaderboard', '--slot', '3:15p'], at); assert.strictEqual(r.status, 20); assert.match(r.stdout, /Do NOT post again/);
  assert.strictEqual(run(env, ['guard', '--station', 'DII5', '--what', 'leaderboard', '--slot', '6:15p'], at).status, 0);   // other slot unaffected
  assert.strictEqual(run(env, ['guard', '--station', 'DII4', '--what', 'leaderboard', '--slot', '3:15p'], at).status, 0);   // other station unaffected
});

test('route plan re-run never resets a posted status; --auto asks for a capture when none exists', () => {
  const env = mk(), at = '2026-12-08T09:51:00-05:00';
  let r = run(env, ['routeplan', '--station', 'DII5', '--auto'], at); assert.strictEqual(r.status, 6); assert.match(r.stderr, /NEED CAPTURE/);
  const real = path.join(__dirname, '..', 'data', 'snap-DII5-2026-12-07-pre.json');
  if (!fs.existsSync(real)) return;
  fs.copyFileSync(real, path.join(env.EFF_DATA_DIR, 'snap-DII5-2026-12-08-pre.json'));
  assert.strictEqual(run(env, ['guard', '--station', 'DII5', '--what', 'routePlan'], at).status, 0);
  run(env, ['record', '--station', 'DII5', '--what', 'routePlan', '--status', 'posted'], at);
  r = run(env, ['routeplan', '--station', 'DII5', '--auto'], at); assert.strictEqual(r.status, 0); assert.match(r.stdout, /Route Plan – Tuesday, Dec 8/);
  assert.match(run(env, ['status', '--station', 'DII5'], at).stdout, /"status": "posted"/);
});

test('due: text wave slots', () => {
  const env = mk();
  assert.match(run(env, ['due'], '2026-12-08T12:40:00-05:00').stdout, /WAVE DUE DII5 12:30p/);
  assert.strictEqual(run(env, ['due'], '2026-12-08T13:10:00-05:00').status, 1);
  { const o = run(env, ['due'], '2026-12-08T14:35:00-05:00').stdout; assert.match(o, /WAVE DUE DII4 1:30p/); assert.match(o, /WAVE DUE DII5 2:30p/); }   // both stations at the same :30 (one combined batch)
  assert.strictEqual(run(env, ['due'], '2026-12-08T22:55:00-05:00').status, 1);          // after DII5's 9:30p ET and DII4's 9:30p CT (10:30p ET) slots
});
