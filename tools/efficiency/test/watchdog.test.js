'use strict';
/* Dec 13 2026 reliability fixes: (1) box watchdog, (3) post verification + deleted-post flag. (2) pace-line removal is tested in efficiency.test.js. */
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const W = require('../src/watchdog.js'), DC = require('../src/discord.js'), E = require('../src/efficiency.js');
const ROOT = path.join(__dirname, '..'), EFF = path.join(ROOT, 'scripts', 'eff.js'), WD = path.join(ROOT, 'scripts', 'watchdog.js'), TASKS = path.join(ROOT, 'scripts', 'discord-tasks.js');
const FAKE = path.join(__dirname, 'fixtures', 'fake-discord-cli.js');
const D = '2026-12-08', T = s => Date.parse(D + 'T' + s + ':00-05:00');
const have = true;   // synthetic snapshots below (the Dec 7 real-data fixtures are no longer in data/)
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));

function env(nowEt, extra) {
  const e = { EFF_STATE_DIR: tmp('wds-'), EFF_OUT_DIR: tmp('wdo-'), EFF_DATA_DIR: tmp('wdd-'), EFF_LOCAL_FIRST: '1', EFF_NO_SERVE: '1', EFF_TEXTING: 'practice', LRTS_RUNS: tmp('wdr-'),
    EFF_FAKE_NOW: String(T(nowEt)), EFF_DISCORD_CLI: FAKE, FAKE_DISCORD_DB: path.join(tmp('wdb-'), 'db.json') };
  fs.writeFileSync(e.FAKE_DISCORD_DB, '{}');
  return Object.assign(e, extra || {});
}
const db = e => JSON.parse(fs.readFileSync(e.FAKE_DISCORD_DB, 'utf8'));
const calls = e => { try { return fs.readFileSync(e.FAKE_DISCORD_DB + '.calls', 'utf8').trim().split('\n').filter(Boolean); } catch (x) { return []; } };
const addMsg = (e, st, id, content, ts) => { const d = db(e); (d[DC.CHANNELS[st]] = d[DC.CHANNELS[st]] || []).push({ id, content, timestamp: ts || new Date(T('09:00')).toISOString() }); fs.writeFileSync(e.FAKE_DISCORD_DB, JSON.stringify(d)); };
const route = (code, driver, tid, behind, over) => ({ code, driver, transporterIds: [tid], addon: false, blockHrs: 10, clockIn: T('11:00'), clockInSrc: 'standup', projOut: T('20:30'),
  live: Object.assign({ done: 80, total: 150, todayRatio: 0.88, behindMin: behind, projLast: T('19:40'), lastAt: T('14:10'), finished: false, notStarted: false, breakAdded: 0 }, over || {}) });
const liveSnap = (st, pulledAt) => ({ station: st, date: D, mode: 'live', status: 'ok', pulledAt, routes: [route('CX311', 'Josiah Young', 'T1', -98), route('CX285', 'Dustin Cole', 'T2', -9, { finished: true }), route('CX304', 'Bryanna Cook', 'T3', 0), route('CX306', 'Jacob Smith', 'T4', 12)] });
function seed(e, nowEt, ageMin, states) {
  ['DII5', 'DII4'].forEach(st => {
    const live = liveSnap(st, T(nowEt) - ageMin * 60000); fs.writeFileSync(path.join(e.EFF_DATA_DIR, 'snap-' + st + '-' + D + '-live.json'), JSON.stringify(live));
    const s = Object.assign({ station: st, date: D, enrolled: [], unmatched: [], lateOptIns: [], texts: [], waves: [], leaderboards: [], failures: [], finalTexted: {}, flags: [] }, (states || {})[st] || {});
    fs.writeFileSync(path.join(e.EFF_STATE_DIR, D + '-' + st + '.json'), JSON.stringify(s));
  });
}
const st = (e, s) => JSON.parse(fs.readFileSync(path.join(e.EFF_STATE_DIR, D + '-' + s + '.json'), 'utf8'));
const node = (script, e, args) => cp.spawnSync('node', [script].concat(args), { env: Object.assign({}, process.env, e), encoding: 'utf8' });

// ---- pure planning ----
test('watchdog plan: leaderboards wait for the routine (grace), defer to a run lock, never touch done slots, give up late', () => {
  const lb = (now, states, ctx) => W.plan(T(now), states || {}, ctx).leaderboards.map(x => x.station + ' ' + x.slot + (x.reclaim ? ' reclaim' : '') + (x.giveUp ? ' giveup' : ''));
  assert.deepStrictEqual(lb('15:20'), []);                                              // inside the 15-min grace: the routine goes first
  assert.deepStrictEqual(lb('15:31'), ['DII5 3:15p', 'DII4 2:15p']);
  assert.deepStrictEqual(lb('15:31', {}, { lockStartedAt: T('15:20') }), []);          // a Late RTS run is working
  assert.deepStrictEqual(lb('15:31', {}, { lockStartedAt: T('14:50') }), ['DII5 3:15p', 'DII4 2:15p']);   // old lock: ignore
  assert.deepStrictEqual(lb('15:31', { DII5: { leaderboards: [{ slot: '3:15p', status: 'posted' }] } }), ['DII4 2:15p']);
  ['missed', 'failed', 'deleted'].forEach(x => assert.deepStrictEqual(lb('15:31', { DII5: { leaderboards: [{ slot: '3:15p', status: x }] }, DII4: { leaderboards: [{ slot: '2:15p', status: x }] } }), [], x));
  assert.deepStrictEqual(lb('15:31', { DII5: { leaderboards: [{ slot: '3:15p', status: 'posting', at: new Date(T('15:28')).toISOString() }] } }), ['DII4 2:15p']);   // routine is mid-post
  assert.deepStrictEqual(lb('15:31', { DII5: { leaderboards: [{ slot: '3:15p', status: 'posting', at: new Date(T('15:10')).toISOString() }] } }), ['DII5 3:15p reclaim', 'DII4 2:15p']);
  assert.deepStrictEqual(lb('15:52'), ['DII5 3:15p giveup', 'DII4 2:15p giveup']);
  assert.deepStrictEqual(lb('15:56'), []);                                              // past the window: never posted late
});
test('watchdog overdue: only LIVE waves that are late, enrolled, before 10 PM, not recorded; stale sending claims', () => {
  const en = { enrolled: [{ code: 'CX1' }] }, od = (now, states, mode) => W.overdue(T(now), states, mode).map(x => x.kind + ' ' + x.station + ' ' + x.slot);
  assert.deepStrictEqual(od('12:41', { DII5: en }, 'live'), ['wave DII5 12:30p']);
  assert.deepStrictEqual(od('12:41', { DII5: en }, 'practice'), []);
  assert.deepStrictEqual(od('12:41', {}, 'live'), []);                                       // nobody enrolled
  assert.deepStrictEqual(od('12:41', { DII5: Object.assign({ waves: [{ slot: '12:30p' }] }, en) }, 'live'), []);
  assert.deepStrictEqual(od('12:42', { DII5: en }, 'live').length, 1);
  assert.deepStrictEqual(od('12:33', { DII5: en }, 'live'), []);                              // grace
  assert.deepStrictEqual(od('13:45', { DII5: { enrolled: en.enrolled, waves: [{ slot: '1:30p' }] } }, 'live'), []);   // 12:30p is older than an hour: skipped, the next wave supersedes
  assert.deepStrictEqual(od('14:41', { DII5: en, DII4: en }, 'live'), ['wave DII5 2:30p', 'wave DII4 1:30p']);
  assert.deepStrictEqual(od('21:45', { DII5: en }, 'live'), ['wave DII5 9:30p']);
  assert.deepStrictEqual(od('22:05', { DII5: en }, 'live'), []);                              // nothing after 10:00 PM station time
  assert.deepStrictEqual(od('22:40', { DII4: en }, 'live'), ['wave DII4 9:30p']);            // 9:40 PM CT: still fine
  assert.deepStrictEqual(od('23:05', { DII4: en }, 'live'), []);                              // 10:05 PM CT: cutoff
  const s = od('13:00', { DII5: { texts: [{ code: 'CX1', slot: '12:30p', at: new Date(T('12:30')).toISOString(), status: 'sending' }], waves: [{ slot: '12:30p' }] } }, 'live');
  assert.deepStrictEqual(s, ['sending DII5 12:30p']);
  assert.ok(/Check Quo/.test(W.overdue(T('13:00'), { DII5: { texts: [{ code: 'CX1', slot: '12:30p', at: new Date(T('12:30')).toISOString(), status: 'sending' }] } }, 'live')[0].text));
});

// ---- the watchdog itself ----
test('watchdog once: posts a due leaderboard through the bot API exactly once, records it verified, never reposts', { skip: !have }, () => {
  const e = env('15:31'); seed(e, '15:31', 4);
  const r = node(WD, e, ['once']); assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /"result": "posted"/);
  assert.strictEqual(calls(e).filter(x => /^post /.test(x)).length, 2);              // DII5 3:15p and DII4 2:15p
  const s5 = st(e, 'DII5'), lb = s5.leaderboards.find(x => x.slot === '3:15p');
  assert.strictEqual(lb.status, 'posted'); assert.strictEqual(lb.by, 'watchdog'); assert.strictEqual(lb.verified, true); assert.ok(lb.messageId);
  assert.ok(db(e)[DC.CHANNELS.DII5][0].content.indexOf('top 5 fastest vs. Amazon') > 0);
  assert.ok(!/pace|faster than plan/i.test(db(e)[DC.CHANNELS.DII5][0].content.replace('fastest vs. Amazon', '')));
  node(WD, e, ['once']); node(WD, e, ['once']);
  assert.strictEqual(calls(e).filter(x => /^post /.test(x)).length, 2);              // no repeat, whatever the tick count
});
test('watchdog once: a run lock, an already-posted slot and the grace window all stop it', { skip: !have }, () => {
  let e = env('15:31', { }); seed(e, '15:31', 4);
  fs.writeFileSync(path.join(e.LRTS_RUNS, 'LOCK.json'), JSON.stringify({ startedAt: T('15:20'), pid: process.pid }));
  node(WD, e, ['once']); assert.strictEqual(calls(e).filter(x => /^post /.test(x)).length, 0);
  e = env('15:31'); seed(e, '15:31', 4, { DII5: { leaderboards: [{ slot: '3:15p', status: 'posted' }] }, DII4: { leaderboards: [{ slot: '2:15p', status: 'posted' }] } });
  node(WD, e, ['once']); assert.strictEqual(calls(e).filter(x => /^post /.test(x)).length, 0);
  e = env('15:20'); seed(e, '15:20', 4); node(WD, e, ['once']); assert.strictEqual(calls(e).filter(x => /^post /.test(x)).length, 0);
});
test('watchdog once: stale data -> waits, then records missed and never posts late; permission error -> missed once', { skip: !have }, () => {
  let e = env('15:31'); seed(e, '15:31', 60);                       // snapshot 60 min old
  node(WD, e, ['once']); assert.strictEqual(calls(e).filter(x => /^post /.test(x)).length, 0); assert.strictEqual(st(e, 'DII5').leaderboards.length, 0);   // still hoping for fresh data
  e = env('15:52'); seed(e, '15:52', 60); node(WD, e, ['once']);
  assert.strictEqual(st(e, 'DII5').leaderboards[0].status, 'missed'); assert.strictEqual(calls(e).filter(x => /^post /.test(x)).length, 0);
  e = env('15:31', { FAKE_DISCORD_POST_FAIL: '403' }); seed(e, '15:31', 4); node(WD, e, ['once']);
  assert.strictEqual(st(e, 'DII5').leaderboards[0].status, 'missed'); const n = calls(e).filter(x => /^post /.test(x)).length; node(WD, e, ['once']);
  assert.strictEqual(calls(e).filter(x => /^post /.test(x)).length, n);   // a recorded miss is never retried
});
test('watchdog once: writes the OVERDUE marker for a late LIVE wave, clears it when recorded; extras prints it', { skip: !have }, () => {
  const e = env('12:41', { EFF_TEXTING: 'live' }); seed(e, '12:41', 4, { DII5: { enrolled: [{ code: 'CX1', driver: 'A B', transporterId: 'T1', matchedBy: 'x' }] } });
  node(WD, e, ['once']);
  const m = JSON.parse(fs.readFileSync(path.join(e.EFF_STATE_DIR, 'OVERDUE.json'), 'utf8'));
  assert.strictEqual(m.items.length, 1); assert.match(m.items[0].text, /DII5 12:30p text wave is OVERDUE/); assert.match(m.items[0].text, /EFF_RUN_START=\d+ node scripts\/discord-tasks.js extras/);
  assert.ok(fs.existsSync(path.join(e.EFF_STATE_DIR, 'OVERDUE.md')));
  const x = node(TASKS, e, ['extras']); assert.match(x.stdout, /^OVERDUE: DII5 12:30p text wave is OVERDUE/m);
  const s = st(e, 'DII5'); s.waves.push({ slot: '12:30p' }); fs.writeFileSync(path.join(e.EFF_STATE_DIR, D + '-DII5.json'), JSON.stringify(s));
  node(WD, e, ['once']); assert.ok(!fs.existsSync(path.join(e.EFF_STATE_DIR, 'OVERDUE.json')));
});
test('watchdog launcher: ensure starts one, a second ensure does not, stop ends it; disabled does nothing', () => {
  const e = env('12:00', { EFF_WATCHDOG_INTERVAL_SEC: '5', EFF_FAKE_NOW: '' }); delete e.EFF_FAKE_NOW;
  const run = a => node(WD, Object.assign({}, e, { EFF_FAKE_NOW: undefined }), [a]);
  try {
    assert.match(run('ensure').stdout, /started/);
    const t0 = Date.now(); while (!fs.existsSync(path.join(e.EFF_STATE_DIR, 'watchdog-status.json')) && Date.now() - t0 < 8000) cp.spawnSync('sleep', ['0.3']);
    assert.match(run('ensure').stdout, /running \(pid \d+\)/);
    assert.strictEqual(JSON.parse(run('status').stdout).running, true);
  } finally { assert.match(run('stop').stdout, /stopped|not running/); }
  assert.strictEqual(JSON.parse(run('status').stdout).running, false);
  assert.match(node(WD, Object.assign({}, e, { EFF_WATCHDOG_DISABLE: '1' }), ['ensure']).stdout, /disabled/);
});

// ---- fix 3: verify before recording posted; daily check for vanished posts ----
const OPT = 'React to this post with a red heart to opt in to progress texts';
const rec = (e, args) => node(EFF, e, args.concat(['--now', String(T('09:30'))]));
test('record posted: the message must exist; missing -> never posted, flagged, exit 7', () => {
  const e = env('09:30'); seed(e, '09:30', 4);
  addMsg(e, 'DII5', '1581719817482665001', OPT);
  let r = rec(e, ['record', '--station', 'DII5', '--what', 'optIn', '--status', 'posted', '--message-id', '1581719817482665001']);
  assert.strictEqual(r.status, 0); assert.strictEqual(st(e, 'DII5').optIn.status, 'posted'); assert.strictEqual(st(e, 'DII5').optIn.verified, true);
  r = rec(e, ['record', '--station', 'DII4', '--what', 'optIn', '--status', 'posted', '--message-id', '1581719817482665984']);       // deleted / never existed
  assert.strictEqual(r.status, 7); assert.match(r.stdout, /NOT RECORDED AS POSTED/); assert.match(r.stdout, /^FLAG: DII4 optIn/m);
  const s4 = st(e, 'DII4'); assert.strictEqual(s4.optIn.status, 'missing'); assert.strictEqual(s4.flags.length, 1);
  const eod = node(EFF, e, ['eod', '--now', String(T('22:50'))]).stdout; assert.match(eod, /Opt-in post: missing \(NOT in the channel\)/); assert.match(eod, /ATTENTION: .*optIn post was NOT recorded as posted/);
  assert.strictEqual(rec(e, ['guard', '--station', 'DII4', '--what', 'optIn']).status, 0);      // confirmed absent: a repost is allowed
});
test('record posted: no id -> found by its text; Discord down -> recorded posted but unverified (noted)', () => {
  let e = env('09:30'); seed(e, '09:30', 4); addMsg(e, 'DII5', '1581719817482665002', 'DII5 Route Plan – Tuesday, Dec 8\n...');
  assert.strictEqual(rec(e, ['record', '--station', 'DII5', '--what', 'routePlan', '--status', 'posted']).status, 0); assert.strictEqual(st(e, 'DII5').routePlan.verified, true);
  assert.strictEqual(rec(e, ['record', '--station', 'DII4', '--what', 'routePlan', '--status', 'posted']).status, 7);       // no DII4 route plan in the channel
  e = env('09:30', { FAKE_DISCORD_DOWN: '1' }); seed(e, '09:30', 4);
  const r = rec(e, ['record', '--station', 'DII5', '--what', 'optIn', '--status', 'posted', '--message-id', '1581719817482665003']);
  assert.strictEqual(r.status, 0); assert.match(r.stdout, /unverified/); assert.strictEqual(st(e, 'DII5').optIn.status, 'posted'); assert.strictEqual(st(e, 'DII5').optIn.verified, false);
});
test('verify: a recorded opt-in that disappears becomes deleted + ONE flag; sign-up read and repost are never attempted against it', () => {
  const e = env('13:00'); seed(e, '13:00', 4, { DII4: { optIn: { status: 'posted', messageId: '1581719817482665984' }, enrolled: [] } });
  const now = ['--now', String(T('13:00'))];
  let r = node(EFF, e, ['verify'].concat(now)); assert.match(r.stdout, /VERIFY DII4 optIn: MISSING/); assert.match(r.stdout, /^FLAG: DII4 Opt-in post 1581719817482665984/m);
  const s = st(e, 'DII4'); assert.strictEqual(s.optIn.status, 'deleted'); assert.strictEqual(s.optIn.wasMessageId, '1581719817482665984');
  r = node(EFF, e, ['verify', '--force'].concat(now)); assert.doesNotMatch(r.stdout, /FLAG:/);               // flagged once
  assert.strictEqual(st(e, 'DII4').flags.length, 1);
  assert.strictEqual(node(EFF, e, ['guard', '--station', 'DII4', '--what', 'optIn'].concat(now)).status, 20);   // never reposted
  const x = node(TASKS, Object.assign({}, e, { EFF_FAKE_NOW: String(T('13:05')) }), ['extras']); assert.doesNotMatch(x.stdout, /reactions|R4/);          // no retried reaction read
  assert.match(node(EFF, e, ['eod'].concat(now)).stdout, /Opt-in post: deleted \(was posted, now gone from the channel\)[\s\S]*ATTENTION: Opt-in post 1581719817482665984/);
  assert.match(node(EFF, e, ['flags']).stdout, /UNREPORTED|reported/);
});
test('verify: a present post stays posted; a Discord failure changes nothing; throttled between checks', () => {
  let e = env('13:00'); seed(e, '13:00', 4, { DII5: { optIn: { status: 'posted', messageId: '1581719817482665010' } } }); addMsg(e, 'DII5', '1581719817482665010', OPT);
  const now = ['--now', String(T('13:00'))];
  assert.match(node(EFF, e, ['verify'].concat(now)).stdout, /DII5 optIn: present/); assert.strictEqual(st(e, 'DII5').optIn.status, 'posted');
  const n = calls(e).length; node(EFF, e, ['verify'].concat(now)); assert.strictEqual(calls(e).length, n);   // throttled
  node(EFF, e, ['verify', '--force'].concat(now)); assert.ok(calls(e).length > n);
  e = env('13:00', { FAKE_DISCORD_DOWN: '1' }); seed(e, '13:00', 4, { DII5: { optIn: { status: 'posted', messageId: '1581719817482665010' } } });
  assert.match(node(EFF, e, ['verify'].concat(now)).stdout, /could not check/); assert.strictEqual(st(e, 'DII5').optIn.status, 'posted'); assert.strictEqual(st(e, 'DII5').flags.length, 0);
});
test('discord-tasks morning: an opt-in/route plan recorded deleted counts as done (no repost)', { skip: !have }, () => {
  const e = env('09:00'); seed(e, '09:00', 4, { DII4: { optIn: { status: 'deleted', messageId: '1' }, routePlan: { status: 'deleted' } } });
  const r = node(TASKS, e, ['morning', 'DII4']); assert.match(r.stdout, /NOTHING TO POST/); assert.doesNotMatch(r.stdout, /\bT[12]\b/);
});
test('leaderboard text no longer has pace lines (fix 2)', { skip: !have }, () => {
  const snap = liveSnap('DII5', T('18:15'));
  const m = E.leaderboardPost(snap, 'DII5', snap.pulledAt, { withPace: true }).message;
  assert.doesNotMatch(m, /Best pace|faster than plan|%/); assert.match(m, /top 5 fastest vs\. Amazon's plan/); assert.match(m, /min ahead/); assert.match(m, /~BRDZ Robot$/);
});
