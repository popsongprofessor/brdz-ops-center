'use strict';
process.env.EFF_NO_VERIFY = '1';   // these tests record posted without Discord; verification is tested in watchdog.test.js
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const SCH = require('../src/schedule.js');
const ROOT = path.join(__dirname, '..'), TASKS = path.join(ROOT, 'scripts', 'discord-tasks.js'), EFF = path.join(ROOT, 'scripts', 'eff.js');
const D = '2026-12-08', T = s => Date.parse(D + 'T' + s + ':00-05:00');     // ET wall time
const have = ['DII5', 'DII4'].every(st => fs.existsSync(path.join(ROOT, 'data', `snap-${st}-2026-12-07-live.json`)) && fs.existsSync(path.join(ROOT, 'data', `snap-${st}-2026-12-07-pre.json`)));

function env(nowEt, opts) {
  opts = opts || {};
  const e = { EFF_STATE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tks-')), EFF_OUT_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tko-')), EFF_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tkd-')),
    EFF_LOCAL_FIRST: '1', EFF_NO_SERVE: '1', EFF_TEXTING: 'practice', LRTS_RUNS: fs.mkdtempSync(path.join(os.tmpdir(), 'tkr-')), EFF_FAKE_NOW: String(T(nowEt)) };
  return e;
}
function seed(e, nowEt, liveAgeMin, states) {
  ['DII5', 'DII4'].forEach(st => {
    const live = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', `snap-${st}-2026-12-07-live.json`), 'utf8'));
    live.date = D; live.pulledAt = T(nowEt) - liveAgeMin * 60000;
    fs.writeFileSync(path.join(e.EFF_DATA_DIR, `snap-${st}-${D}-live.json`), JSON.stringify(live));
    fs.copyFileSync(path.join(ROOT, 'data', `snap-${st}-2026-12-07-pre.json`), path.join(e.EFF_DATA_DIR, `snap-${st}-${D}-pre.json`));
    const s = Object.assign({ station: st, date: D, enrolled: [], unmatched: [], lateOptIns: [], texts: [], waves: [], leaderboards: [], failures: [], finalTexted: {} }, (states || {})[st] || {});
    if (s.enrolled === 'some') s.enrolled = live.routes.filter(r => !r.addon && r.transporterIds && r.transporterIds.length).slice(0, 3).map(r => ({ code: r.code, driver: r.driver, transporterId: r.transporterIds[0], matchedBy: 'test' }));
    fs.writeFileSync(path.join(e.EFF_STATE_DIR, `${D}-${st}.json`), JSON.stringify(s));
  });
}
const run = (e, args, extra) => cp.spawnSync('node', [TASKS].concat(args), { env: Object.assign({}, process.env, e, extra || {}), encoding: 'utf8' });
const effRun = (e, args) => cp.spawnSync('node', [EFF].concat(args), { env: Object.assign({}, process.env, e), encoding: 'utf8' });
const st = (e, s) => JSON.parse(fs.readFileSync(path.join(e.EFF_STATE_DIR, `${D}-${s}.json`), 'utf8'));
const posted = { status: 'posted', messageId: '1450000000000000001' };

test('schedule: leaderboards only in the run that starts within 30 min after 3:15/6:15/9:15/10:30 PM ET (30-min runs, Dec 11 2026)', () => {
  assert.deepStrictEqual(SCH.leaderboardsDue(T('15:16'), {}).map(x => x.station + ' ' + x.slot), ['DII5 3:15p', 'DII4 2:15p']);
  assert.deepStrictEqual(SCH.leaderboardsDue(T('22:46'), {}).map(x => x.station + ' ' + x.slot), ['DII5 10:30p', 'DII4 9:30p']);
  assert.strictEqual(SCH.leaderboardsDue(T('15:46'), {}).length, 0);          // never late
  assert.strictEqual(SCH.leaderboardsDue(T('15:14'), {}).length, 0);
  assert.deepStrictEqual(SCH.leaderboardsDue(T('18:16'), { DII5: { leaderboards: [{ slot: '6:15p', status: 'posted' }] } }).map(x => x.station), ['DII4']);
  assert.strictEqual(SCH.leaderboardsDue(T('21:16'), { DII4: { leaderboards: [{ slot: '8:15p', status: 'posting' }] } })[1].checkFirst, true);
});
test('schedule: enrollment after the deadline once; both stations :30 waves land in the :15 run', () => {
  const s = { DII5: { optIn: posted }, DII4: { optIn: posted } };
  assert.deepStrictEqual(SCH.enrollmentsDue(T('11:14'), s).map(x => x.station), []);
  assert.deepStrictEqual(SCH.enrollmentsDue(T('11:44'), s).map(x => x.station), ['DII5']);
  assert.deepStrictEqual(SCH.enrollmentsDue(T('13:01'), s).map(x => x.station), ['DII5', 'DII4']);
  assert.deepStrictEqual(SCH.enrollmentsDue(T('13:01'), { DII5: { optIn: posted, enrolledAt: 'x' }, DII4: { optIn: { status: 'failed' } } }), []);
  const w = { DII5: { enrolled: [1] }, DII4: { enrolled: [1] } };
  // Dec 12 2026: both stations' waves are on the :30 (DII5 12:30p..9:30p ET, DII4 1:30p..9:30p CT) and are due in the SAME run (the :15 ET run)
  assert.deepStrictEqual(SCH.wavesDue(T('12:16'), w).map(x => x.station + ' ' + x.slot), ['DII5 12:30p']);
  assert.deepStrictEqual(SCH.wavesDue(T('14:16'), w).map(x => x.station + ' ' + x.slot), ['DII5 2:30p', 'DII4 1:30p']);
  assert.deepStrictEqual(SCH.wavesDue(T('21:16'), w).map(x => x.station + ' ' + x.slot), ['DII5 9:30p', 'DII4 8:30p']);
  assert.deepStrictEqual(SCH.wavesDue(T('22:16'), w).map(x => x.station + ' ' + x.slot), ['DII4 9:30p']);       // DII5's last wave is 9:30p ET; DII4's last is 9:30p CT = 10:30p ET
  assert.deepStrictEqual(SCH.wavesDue(T('12:46'), w).map(x => x.slot), ['12:30p']);                            // a skipped :15 run: the :45 run still sends it (up to 30 min late)
  assert.deepStrictEqual(SCH.wavesDue(T('13:14'), w), []);
  assert.deepStrictEqual(SCH.wavesDue(T('12:16'), { DII5: { enrolled: [1], waves: [{ slot: '12:30p' }] } }), []);   // once per wave
  assert.deepStrictEqual(SCH.wavesDue(T('11:16'), w), []);                                              // nothing before DII5's first wave
  assert.deepStrictEqual(SCH.wavesDue(T('13:16'), w).map(x => x.station + ' ' + x.slot), ['DII5 1:30p']);   // DII4 waves start 1:30 PM CT
  assert.deepStrictEqual(SCH.wavesDue(T('23:16'), w).map(x => x.station + ' ' + x.slot), []);           // last waves 9:30p ET / 9:30p CT
  assert.ok(Object.keys(SCH.WAVES).every(st => SCH.WAVES[st].mm === 30));
  assert.deepStrictEqual(SCH.wavesDue(T('12:46'), { DII5: {} }), []);                                   // nobody enrolled
});

test('extras 3:16 PM run: leaderboards + DII4 sign-up read + DII4 practice wave; second run posts nothing twice', { skip: !have }, () => {
  const e = env('15:17'); seed(e, '15:17', 2, { DII5: { optIn: posted, enrolledAt: 'x', enrolled: 'some' }, DII4: { optIn: { status: 'posted', messageId: '1450000000000000444' }, enrolled: 'some' } });
  let r = run(e, ['extras'], { EFF_RUN_START: String(T('15:16')) });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /PRACTICE BLOCK: .*PRACTICE-DII4-230p\.md/);
  const brief = fs.readFileSync(r.stdout.match(/DISCORD BRIEF: (\S+)/)[1], 'utf8');
  assert.match(brief, /L1: POST the DII5 3:15p leaderboard/); assert.match(brief, /L2: POST the DII4 2:15p leaderboard/);
  assert.match(brief, /R4: READ red-heart reactions on the DII4 opt-in/); assert.match(brief, /1532467811341828309\/1450000000000000444/);
  assert.match(brief, /Never post anything else/); assert.doesNotMatch(brief, /DII5 opt-in/);
  assert.match(r.stdout, /AFTER: L1 POSTED or ALREADY THERE: .*--slot 3:15p --status posted/);
  assert.match(r.stdout, /AFTER: always: .*discord-tasks\.js finish/);
  const block = fs.readFileSync(r.stdout.match(/PRACTICE BLOCK: (\S+)/)[1], 'utf8');
  assert.match(block, /^PRACTICE texts, not sent \(DII4 2:30p wave/); assert.doesNotMatch(block, /\d{3}[-) ]\d{3}-\d{4}/);
  assert.ok(fs.existsSync(path.join(e.EFF_OUT_DIR, D, 'send', 'DII5-leaderboard-315p.txt')));
  // the routine records what the browser agent reported
  ['DII5 3:15p', 'DII4 2:15p'].forEach(x => { const [s, slot] = x.split(' '); effRun(e, ['record', '--station', s, '--what', 'leaderboard', '--slot', slot, '--status', 'posted']); });
  const s4 = st(e, 'DII4'); s4.enrolledAt = 'x'; fs.writeFileSync(path.join(e.EFF_STATE_DIR, `${D}-DII4.json`), JSON.stringify(s4));
  r = run(e, ['extras'], { EFF_RUN_START: String(T('15:16')) });
  assert.strictEqual(r.status, 0); assert.match(r.stdout, /EXTRAS: nothing due/); assert.doesNotMatch(r.stdout, /DISCORD BRIEF/);
});

test('extras: DII5 wave in the 3:15/3:45 run; stale data = leaderboard missed, never posted late', { skip: !have }, () => {
  let e = env('15:47'); seed(e, '15:47', 3, { DII5: { optIn: posted, enrolledAt: 'x', enrolled: 'some' } });
  let r = run(e, ['extras'], { EFF_RUN_START: String(T('15:46')) });
  assert.strictEqual(r.status, 0); assert.match(r.stdout, /PRACTICE BLOCK: .*PRACTICE-DII5-330p\.md/); assert.doesNotMatch(r.stdout, /DISCORD BRIEF/);
  assert.strictEqual(st(e, 'DII5').waves[0].slot, '3:30p');
  e = env('18:17'); seed(e, '18:17', 60, { DII5: { optIn: posted, enrolledAt: 'x' }, DII4: { optIn: posted, enrolledAt: 'x' } });
  r = run(e, ['extras'], { EFF_RUN_START: String(T('18:16')) });
  assert.strictEqual(r.status, 0); assert.match(r.stdout, /DII5 6:15p leaderboard NOT posted/); assert.doesNotMatch(r.stdout, /DISCORD BRIEF/);
  assert.strictEqual(st(e, 'DII5').leaderboards[0].status, 'missed');
});

test('extras never fails the Late RTS run', () => {
  const e = env('15:17'); fs.writeFileSync(path.join(e.EFF_STATE_DIR, `${D}-DII5.json`), '{broken');
  const r = run(e, ['extras'], { EFF_RUN_START: 'garbage' });
  assert.strictEqual(r.status, 0); assert.match(r.stdout, /EXTRAS: nothing due|EXTRAS ERROR/);
});

test('morning: DII5 = route plan then opt-in; DII4 adds the DII5 sign-up read; NEED CAPTURE without data', { skip: !have }, () => {
  let e = env('09:52'); seed(e, '09:52', 0, {});
  let r = run(e, ['morning', 'DII5']); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  let brief = fs.readFileSync(r.stdout.match(/DISCORD BRIEF: (\S+)/)[1], 'utf8');
  assert.ok(brief.indexOf('T1: POST the DII5 route plan') < brief.indexOf('T2: POST the DII5 red-heart opt-in'));
  assert.match(brief, /DII5-routeplan-1\.txt/); assert.match(brief, /DII5-optin\.txt/); assert.doesNotMatch(brief, /READ red-heart/);
  assert.match(r.stdout, /--what optIn --status posted --message-id <the opt-in message id>/);
  effRun(e, ['record', '--station', 'DII5', '--what', 'routePlan', '--status', 'posted']); effRun(e, ['record', '--station', 'DII5', '--what', 'optIn', '--status', 'posted', '--message-id', '1450000000000000001']);
  r = run(e, ['morning', 'DII5']); assert.match(r.stdout, /NOTHING TO POST/);
  e = env('11:52'); seed(e, '11:52', 0, { DII5: { optIn: posted } });
  r = run(e, ['morning', 'DII4']); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  brief = fs.readFileSync(r.stdout.match(/DISCORD BRIEF: (\S+)/)[1], 'utf8');
  assert.match(brief, /T1: POST the DII4 route plan/); assert.match(brief, /T2: POST the DII4 red-heart opt-in/);
  assert.match(brief, /T3: READ red-heart reactions on the DII5 opt-in/); assert.match(brief, /1338554116175167592\/1450000000000000001/);
  assert.match(r.stdout, /reactors\.js DII5 && node scripts\/eff\.js enroll --station DII5/);
  e = env('09:52'); r = run(e, ['morning', 'DII5'], { EFF_LOCAL_FIRST: '' }); 
  if (r.status !== 0) { assert.strictEqual(r.status, 6); assert.match(r.stdout, /NEED CAPTURE/); }
});

test('extras uses the Late RTS lock start as the run start and resets the lock clock only when a Discord trip is due', { skip: !have }, () => {
  const e = env('15:20'); seed(e, '15:20', 4, { DII5: { optIn: posted, enrolledAt: 'x' }, DII4: { optIn: posted, enrolledAt: 'x' } });
  const lock = path.join(e.LRTS_RUNS, 'LOCK.json'); fs.writeFileSync(lock, JSON.stringify({ runId: 'r1', startedAt: T('15:16'), pid: 1 }));
  const r = run(e, ['extras']); assert.strictEqual(r.status, 0); assert.match(r.stdout, /DISCORD BRIEF/);
  const l = JSON.parse(fs.readFileSync(lock, 'utf8')); assert.strictEqual(l.runStartedAt, T('15:16')); assert.ok(l.startedAt > T('15:16')); assert.strictEqual(l.runId, 'r1');
  const r2 = run(e, ['extras']); assert.match(r2.stdout, /DISCORD BRIEF/);    // still the 3:16 run (runStartedAt), nothing recorded yet
});

test('morning: when the capture failed twice (routePlan failed), the opt-in still goes out alone', { skip: !have }, () => {
  const e = env('09:58'); seed(e, '09:58', 0, { DII5: { routePlan: { status: 'failed' } } });
  fs.unlinkSync(path.join(e.EFF_DATA_DIR, `snap-DII5-${D}-pre.json`));
  const r = run(e, ['morning', 'DII5'], { EFF_LOCAL_FIRST: '' }); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const brief = fs.readFileSync(r.stdout.match(/DISCORD BRIEF: (\S+)/)[1], 'utf8');
  assert.doesNotMatch(brief, /route plan/); assert.match(brief, /T2: POST the DII5 red-heart opt-in/);
});
