// Slow-Cortex resilience tests (Dec 14 2026): late finish in the background, per-route time limit + stale carry, navigate retry.
// No Cortex, no sheet writes, no Slack/Discord/texts. Mock browser = test/slow/mock-cdp.js. Real data (section E) is read from history/ and removed afterwards.
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), zlib = require('zlib');
const ROOT = path.resolve(__dirname, '..'), T = '/tmp/lrts-slow-test-' + process.pid;
fs.rmSync(T, { recursive: true, force: true }); fs.mkdirSync(T, { recursive: true });
process.env.LRTS_RUNS = path.join(T, 'runs'); process.env.LRTS_DOWNLOADS = path.join(T, 'dl');
fs.mkdirSync(process.env.LRTS_RUNS, { recursive: true }); fs.mkdirSync(process.env.LRTS_DOWNLOADS, { recursive: true });
const SL = require('../pipeline/onroad-slow.js'), L = require('../pipeline/onroad-lib.js');
let fails = 0; const check = (n, ok, x) => { if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x != null && !ok ? ' :: ' + String(x).slice(0, 400) : '')); };
const iso = s => Date.parse(s);
const REAL_HISTORY = '/workspace/ops-center-build/late-rts/history';
const OLD_SCRIPT = '/workspace/ops-center-build/late-rts.bak-2026-12-14-slowfix/pipeline/capture-onroad.js';
function env(extra) { return Object.assign({}, process.env, { CDP_NO_PROBE: '1', LRTS_CDP_LIB: path.join(__dirname, 'slow/mock-cdp.js') }, extra || {}); }
function scenario(name, o) { const f = path.join(T, name + '.json'); fs.writeFileSync(f, JSON.stringify(Object.assign({ day: '2026-12-14', logFile: path.join(T, name + '-stats.json') }, o))); return f; }
function runNode(args, e, ms) { const r = cp.spawnSync('node', args, { cwd: ROOT, env: env(e), encoding: 'utf8', timeout: ms || 240000 }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
function lastLog(runs) { const d = path.join(runs, fs.readdirSync(runs).filter(x => /^20/.test(x)).sort().pop() || '', 'run-log.jsonl'); try { return fs.readFileSync(d, 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch (e) { return []; } }
function freshRuns(name) { const r = path.join(T, name); fs.rmSync(r, { recursive: true, force: true }); fs.mkdirSync(r, { recursive: true }); return r; }

(async () => {
  // ---------------- A. unit ----------------
  console.log('--- A. unit: schedule, retry, coverage, stale carry, late rules');
  check('next slot after 2:27:50 PM ET is 2:45 PM ET', SL.nextSlotMs(iso('2026-12-14T19:27:50Z')) === iso('2026-12-14T19:45:00Z'));
  check('next slot after 2:15:20 PM ET is 2:45 PM ET (not 2:15 itself)', SL.nextSlotMs(iso('2026-12-14T19:15:20Z')) === iso('2026-12-14T19:45:00Z'));
  check('next slot after 5:49:57 PM ET is 6:15 PM ET', SL.nextSlotMs(iso('2026-12-14T22:49:57Z')) === iso('2026-12-14T23:15:00Z'));
  check('deadline from run id when preppedAt is missing (2026-12-14-0867 -> 2:45 PM ET)', SL.slotDeadline({ runId: '2026-12-14-0867', startedAt: iso('2026-12-14T19:35:00Z') }) === iso('2026-12-14T19:45:00Z'));
  { const calls = []; const tab = { n: 0, async navigate(u) { calls.push(u); if (this.n++ === 0) throw new Error('navigate failed: net::ERR_TIMED_OUT'); return {}; } };
    const res = {}, slept = []; await SL.navigateWithRetry(tab, 'u', res, null, async ms => slept.push(ms));
    check('1069: navigate ERR_TIMED_OUT is retried once after a backoff, then succeeds', calls.length === 2 && res.navRetries === 1 && slept[0] >= 1000, JSON.stringify({ calls, res, slept })); }
  { const tab = { async navigate() { throw new Error('navigate failed: net::ERR_TIMED_OUT'); } }; let err = null, n = 0; const t2 = { async navigate(u) { n++; return tab.navigate(u); } };
    try { await SL.navigateWithRetry(t2, 'u', {}, null, async () => {}); } catch (e) { err = e; }
    check('two timeouts in a row: exactly one retry, then the error propagates', err && n === 2); }
  { let n = 0; const tab = { async navigate() { n++; throw new Error('navigate failed: net::ERR_ABORTED'); } }; let err = null;
    try { await SL.navigateWithRetry(tab, 'u', {}, null, async () => {}); } catch (e) { err = e; }
    check('a non-network error is not retried', err && n === 1); }
  const mkCap = (codes, have, staleCodes) => ({ routes: codes.map(c => ({ routeCode: c })), details: Object.fromEntries(have.map(c => [c, { capturedAt: 1.7e12, stale: (staleCodes || []).includes(c) || undefined }])) });
  { const codes = Array.from({ length: 20 }, (_, i) => 'CX' + i);
    check('coverage: 18/20 fresh passes', !SL.coverage(mkCap(codes, codes.slice(0, 18))).refuse);
    check('coverage: 17 fresh + 1 stale of 20 (90%) passes', !SL.coverage(mkCap(codes, codes.slice(0, 18), ['CX17'])).refuse);
    check('coverage: 14 fresh + 5 stale of 20 refused (<75% fresh)', /fresh stop details for only 14 of 20/.test(SL.coverage(mkCap(codes, codes.slice(0, 19), ['CX14', 'CX15', 'CX16', 'CX17', 'CX18'])).refuse || ''));
    check('coverage: 16 fresh + 1 stale of 20 refused (<90% total)', /only 17 of 20/.test(SL.coverage(mkCap(codes, codes.slice(0, 17), ['CX16'])).refuse || ''));
    check('coverage: TX routes are ignored', !SL.coverage({ routes: codes.map(c => ({ routeCode: c })).concat([{ routeCode: 'TX1' }]), details: Object.fromEntries(codes.map(c => [c, { capturedAt: 1 }])) }).refuse); }
  { // stale carry from a synthetic history file
    const hd = path.join(L.HISTORY, '2026-12-14'); fs.mkdirSync(hd, { recursive: true });
    const prevAt = iso('2026-12-14T19:05:00Z');
    const rec = { v: 1, meta: { station: 'DII5', etDate: '2026-12-14', stationDate: '2026-12-14', capturedAt: new Date(prevAt).toISOString() }, capture: { details: { CX1: { capturedAt: prevAt, stops: [{ seq: 1 }] }, CX2: { capturedAt: prevAt - 3600e3, stops: [] } } } };
    fs.writeFileSync(path.join(hd, 'DII5-1405.json.gz'), zlib.gzipSync(JSON.stringify(rec)));
    const cap = { routes: [{ routeCode: 'CX1' }, { routeCode: 'CX2' }, { routeCode: 'CX3' }, { routeCode: 'TX9' }], details: { CX3: { capturedAt: iso('2026-12-14T19:41:00Z'), stops: [] } } };
    const r = SL.carryStale({ station: 'DII5', capture: cap, capEnd: iso('2026-12-14T19:41:00Z'), stationDate: '2026-12-14' });
    check('stale carry: a missing route gets the previous update\'s details, marked stale, with its ORIGINAL read time', r.carried.join() === 'CX1' && r.capture.details.CX1.stale === true && r.capture.details.CX1.capturedAt === prevAt, JSON.stringify(r.carried));
    check('stale carry: details older than ' + SL.STALE_MAX_MIN + ' min are not carried (stay missing)', r.tooOld.join() === 'CX2' && !r.capture.details.CX2);
    check('stale carry: the input capture is not mutated; TX routes are never carried', !cap.details.CX1 && !r.capture.details.TX9);
    fs.rmSync(hd, { recursive: true, force: true }); }
  { // late rules with the REAL 0867 timeline
    const runs = freshRuns('runs-late-rules'); process.env.LRTS_RUNS = runs; delete require.cache[require.resolve('../pipeline/onroad-lib.js')];
    const d = path.join(runs, '2026-12-14'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'run-log.jsonl'), ['{"at":"2026-12-14T19:27:50.391Z","event":"prep","runId":"2026-12-14-0867"}', '{"at":"2026-12-14T19:58:02.515Z","event":"prep","runId":"2026-12-14-0898"}'].join('\n') + '\n');
    const SLx = (() => { Object.keys(require.cache).filter(k => /onroad-(slow|lib)\.js$/.test(k)).forEach(k => delete require.cache[k]); return require('../pipeline/onroad-slow.js'); })();
    const rec = { runId: '2026-12-14-0867', preppedAt: iso('2026-12-14T19:27:50.391Z'), deadline: SLx.nextSlotMs(iso('2026-12-14T19:27:50.391Z')), finishedAt: iso('2026-12-14T19:41:47.742Z'), status: 'pending', stations: [] };
    check('0867 timeline: capture finished 2:41:47 PM ET, before the 2:45 PM ET run -> postable at the 2:45:42 PM watcher tick', SLx.lateStatus(rec, iso('2026-12-14T19:45:42Z')) === 'post', SLx.lateStatus(rec, iso('2026-12-14T19:45:42Z')));
    check('0867 timeline: after run 0898 started (2:58 PM ET) the late result is discarded', /^discard:a newer run started/.test(SLx.lateStatus(rec, iso('2026-12-14T19:58:30Z'))));
    check('a capture that finished after the next scheduled start is discarded', /^discard:finished after/.test(SLx.lateStatus(Object.assign({}, rec, { finishedAt: rec.deadline + 1000 }), iso('2026-12-14T19:46:00Z'))));
    check('a result being posted is not handed out twice within 15 min', SLx.lateStatus(Object.assign({}, rec, { status: 'posting', postingAt: iso('2026-12-14T19:45:42Z') }), iso('2026-12-14T19:50:00Z')) === 'wait');
    process.env.LRTS_RUNS = path.join(T, 'runs'); Object.keys(require.cache).filter(k => /onroad-(slow|lib)\.js$/.test(k)).forEach(k => delete require.cache[k]); }

  // ---------------- B. 1069: navigation retry, end to end (driver + capture script + mock browser) ----------------
  console.log('--- B. run 1069 replay: station page open fails with net::ERR_TIMED_OUT');
  for (const [nf, expect] of [[1, 'CAPTURED'], [2, 'FAILED']]) {
    const runs = freshRuns('runs-b' + nf), dl = path.join(T, 'dl-b' + nf); fs.mkdirSync(dl, { recursive: true });
    const sc = scenario('b' + nf, { cx: 25, tx: 12, scale: 20, listMs: 800, defaultMs: 1200, navFail: nf, abortOnNav: true });
    const r = runNode(['pipeline/onroad-capture.js', '--take-lock', '--stations', 'DII4', '--day', '2026-12-14', '--out', dl],
      { LRTS_RUNS: runs, LRTS_DOWNLOADS: dl, LRTS_MOCK_SCENARIO: sc, CDP_POLL_MS: '100', CDP_NAV_BACKOFF_MS: '1000', LRTS_SETTLE_MS: '400' });
    const st = JSON.parse(fs.readFileSync(path.join(T, 'b' + nf + '-stats.json'), 'utf8')), ev = lastLog(runs).filter(e => e.event === 'cdp-capture').pop() || {};
    if (nf === 1) check('1069 replay: one ERR_TIMED_OUT -> retried after the backoff -> CAPTURED 25/25 (was: FAILED EXCEPTION, no retry)', new RegExp('CAPTURED DII4 details 25/25').test(r.out) && st.navCalls === 2 && ev.navRetries === 1, r.out.split('\n').slice(-6).join(' | '));
    else check('two timeouts in a row: FAILED after exactly one retry (2 navigations), fallback brief offered as before', /FAILED DII4 EXCEPTION:navigate failed: net::ERR_TIMED_OUT/.test(r.out) && st.navCalls === 2 && r.code === 3, r.out.split('\n').slice(-6).join(' | ') + ' code ' + r.code);
  }

  // ---------------- C. per-route time limit (0867 profile) ----------------
  console.log('--- C. run 0867 replay (DII5, 74 CX): route-details p50 ~1.1 s, slow tail 25-48 s, the slow responses never arrive once the app navigates away');
  const SCALE = 40, codes = Array.from({ length: 74 }, (_, i) => 'CX' + (100 + i));
  const slowLat = [25000, 27000, 29000, 31000, 33000, 35000, 41000, 44000, 46000, 48000, 29000, 30000];   // 12 slow routes (~16%, as 0867's p90 29 s / max 48 s)
  const lat = {}; codes.forEach((c, i) => { lat[c] = 1100 + (i % 5) * 150; }); slowLat.forEach((ms, k) => { lat[codes[3 + k * 6]] = ms; });
  const neverLat = {}; codes.forEach(c => { neverLat[c] = lat[c] > 20000 ? [lat[c], lat[c], 1300] : lat[c]; }); slowLat.slice(0, 7).forEach((ms, k) => { neverLat[codes[3 + k * 6]] = 600000; });   // 7 routes that never load in this capture (0867 had 7 "no details")
  const runC = (name, latency, script) => {
    const runs = freshRuns('runs-' + name), dl = path.join(T, 'dl-' + name); fs.mkdirSync(dl, { recursive: true });
    const sc = scenario(name, { cx: 74, tx: 19, scale: SCALE, listMs: 1500, latencyMs: latency, abortOnNav: true });
    const t1 = Date.now();
    const r = runNode(['pipeline/onroad-capture.js', '--take-lock', '--stations', 'DII5', '--day', '2026-12-14', '--out', dl, '--budget', 'DII5=' + (11 / SCALE * 1.0).toFixed(3)],
      Object.assign({ LRTS_RUNS: runs, LRTS_DOWNLOADS: dl, LRTS_MOCK_SCENARIO: sc, CDP_POLL_MS: '100', LRTS_TEST_TIME_SCALE: String(SCALE), CDP_STALL_MS: String(Math.round(90000 / SCALE)), CDP_NOROUTE_MS: String(Math.round(35000 / SCALE)), LRTS_SETTLE_MS: '8000' }, script ? { LRTS_CAPTURE_SCRIPT: script } : {}), 300000);
    const ev = lastLog(runs).filter(e => e.event === 'cdp-capture').pop() || {}, f = path.join(dl, 'lrts-DII5-live.json');
    const cap = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
    return { r, ev, cap, virtMin: Math.round((ev.secs || 0) * SCALE / 6) / 10 };   // the driver's own station time (whole seconds) x SCALE = equivalent Cortex minutes
  };
  // 1) slow but loads on a later request: [slow, slow, fast]
  const transient = {}; codes.forEach(c => { transient[c] = lat[c] > 20000 ? [lat[c], lat[c], 1300] : lat[c]; });
  const newT = runC('c-new-transient', transient), oldT = runC('c-old-transient', transient, OLD_SCRIPT);
  console.log('   transient slowness: NEW ' + (newT.ev.details) + '/74 in ~' + newT.virtMin + ' min (reloads ' + newT.ev.reloads + ', retries ' + newT.ev.retries + ')   OLD ' + (oldT.ev.details) + '/74 in ~' + oldT.virtMin + ' min (reloads ' + oldT.ev.reloads + ', retries ' + oldT.ev.retries + ')');
  check('transient slow tail: new capture gets all 74 routes within the 11-min DII5 budget', newT.ev.details === 74 && newT.ev.result === 'captured', JSON.stringify(newT.ev));
  check('transient slow tail: new capture is faster than the old one and never reloads the page', newT.virtMin < oldT.virtMin && newT.ev.reloads === 0, newT.virtMin + ' vs ' + oldT.virtMin);
  // 2) 7 routes never load
  const newN = runC('c-new-never', neverLat), oldN = runC('c-old-never', neverLat, OLD_SCRIPT);
  console.log('   7 routes never load: NEW ' + newN.ev.details + '/74 result ' + newN.ev.result + ' in ~' + newN.virtMin + ' min (retries ' + newN.ev.retries + '), slowRoutes ' + ((newN.cap || {}).captureMeta || {}).slowRoutes + '   OLD ' + oldN.ev.details + '/74 result ' + oldN.ev.result + ' in ~' + oldN.virtMin + ' min (reloads ' + oldN.ev.reloads + ')');
  check('slow routes go stale instead of blocking: file written with 67/74, the 7 slow routes listed in captureMeta.slowRoutes', newN.cap && newN.ev.details === 67 && ((newN.cap.captureMeta || {}).slowRoutes || []).length === 7, JSON.stringify(newN.ev));
  check('slow routes cost at most ~23 s each: the new capture ends on its own (no time-box stop, no refusal-level partial)', newN.ev.reason == null && newN.ev.result === 'captured', newN.virtMin + ' min, reason ' + newN.ev.reason);
  check('old script on the same profile: reloads the page and ends PARTIAL (would be refused) - the failure this fixes', oldN.ev.result === 'partial' || oldN.ev.reloads > 0, JSON.stringify(oldN.ev).slice(0, 200));
  check('a route that hit its limit counts as progress: no stall reload', newN.ev.reloads === 0);

  // ---------------- D. late finish: background worker, foreground cutoff, --wait, watcher hand-off ----------------
  console.log('--- D. late finish (foreground cutoff shortened to 3 s; capture takes ~8 s)');
  const lockFor = (runs, runId) => { const now = Date.now(); let prepped = now; if (SL.nextSlotMs(now) - now < 6 * 60000) prepped = SL.nextSlotMs(now) + 1000;
    fs.writeFileSync(path.join(runs, 'LOCK.json'), JSON.stringify({ runId, startedAt: now, preppedAt: prepped, pid: 0, stations: ['DII4'], dates: { DII4: '2026-12-14' } })); };
  const slowSc = (name) => scenario(name, { cx: 25, tx: 12, scale: 4, listMs: 800, defaultMs: 1000, abortOnNav: true });
  const runIdD = L.etDate(Date.now()) + '-0867';
  { // D1: the routine keeps waiting
    const runs = freshRuns('runs-d1'), dl = path.join(T, 'dl-d1'); fs.mkdirSync(dl, { recursive: true }); lockFor(runs, runIdD);
    const e = { LRTS_RUNS: runs, LRTS_DOWNLOADS: dl, LRTS_MOCK_SCENARIO: slowSc('d1'), CDP_POLL_MS: '100', LRTS_SETTLE_MS: '2000', LRTS_FG_SEC: '3', LRTS_CLAIM_GRACE_SEC: '20' };
    const a = runNode(['pipeline/onroad-capture.js', '--out', dl], e);
    check('D1: foreground call returns PENDING (exit 6) instead of timing out; says it is not a failure', a.code === 6 && /PENDING .*NOT a failure/.test(a.out), a.out.slice(-300));
    let b; for (let i = 0; i < 10; i++) { b = runNode(['pipeline/onroad-capture.js', '--wait'], Object.assign({}, e, { LRTS_FG_SEC: '20' })); if (b.code !== 6) break; }
    check('D1: --wait returns the normal capture output (CAPTURED DII4 25/25, exit 0) once the background capture finishes', b.code === 0 && /CAPTURED DII4 details 25\/25/.test(b.out), b.out.slice(-400));
    const claimF = path.join(runs, runIdD.slice(0, 10), 'bg', runIdD + '.claim');
    check('D1: claim file says routine; run lock still held for the routine\'s own cleanup', fs.readFileSync(claimF, 'utf8') === 'routine' && fs.existsSync(path.join(runs, 'LOCK.json')) && fs.existsSync(path.join(dl, 'lrts-DII4-live.json')));
    const c = cp.spawnSync('bash', ['pipeline/onroad-cleanup.sh'], { cwd: ROOT, env: env(e), encoding: 'utf8' });
    check('D1: cleanup afterwards releases the lock as before (worker gone)', /run lock released/.test(c.stdout) && !fs.existsSync(path.join(runs, 'LOCK.json')), c.stdout);
  }
  { // D2: the routine gives up (cleanup right after PENDING); the finisher stages the result for the watcher
    const runs = freshRuns('runs-d2'), dl = path.join(T, 'dl-d2'); fs.mkdirSync(dl, { recursive: true }); lockFor(runs, runIdD);
    const e = { LRTS_RUNS: runs, LRTS_DOWNLOADS: dl, LRTS_MOCK_SCENARIO: slowSc('d2'), CDP_POLL_MS: '100', LRTS_SETTLE_MS: '2000', LRTS_FG_SEC: '3', LRTS_CLAIM_GRACE_SEC: '20' };
    const a = runNode(['pipeline/onroad-capture.js', '--out', dl], e);
    const c = cp.spawnSync('bash', ['pipeline/onroad-cleanup.sh'], { cwd: ROOT, env: env(e), encoding: 'utf8' });
    check('D2: cleanup while the background capture runs KEEPS the run lock (never pulled from under the browser)', a.code === 6 && /run lock KEPT/.test(c.stdout) && fs.existsSync(path.join(runs, 'LOCK.json')), c.stdout);
    const lateF = path.join(runs, runIdD.slice(0, 10), 'bg', runIdD + '.late.json');
    for (let i = 0; i < 60 && !fs.existsSync(lateF); i++) await sleep(500);
    await sleep(800);
    const rec = SL.readJson.call(null, lateF) || {};
    check('D2: the background finisher stages the result (late.json pending, DII4 captured)', rec.status === 'pending' && (rec.stations || [])[0] && rec.stations[0].result === 'captured', JSON.stringify(rec));
    check('D2: the finisher released the run lock itself when done (not held past the work)', !fs.existsSync(path.join(runs, 'LOCK.json')));
    const chk = runNode(['pipeline/onroad-late.js', 'check'], e);
    check('D2: watcher check prints the LATE-POST steps (post, write_range, verify, requests, pace check, done) and exits 0', chk.code === 0 && /RESULT: LATE-POST  LRTS_ONLY=DII4 LRTS_LATE=/.test(chk.out) && /onroad-post\.sh DII4/.test(chk.out) && /onroad-late\.js done/.test(chk.out), chk.out);
    const chk2 = runNode(['pipeline/onroad-late.js', 'check'], e);
    check('D2: the next watcher tick does not hand it out twice', chk2.code === 2, chk2.out);
    const dn = runNode(['pipeline/onroad-late.js', 'done', runIdD], e);
    check('D2: done marks it posted and deletes the capture file (holds names)', /done; deleted 1 capture/.test(dn.out) && !fs.existsSync(path.join(dl, 'lrts-DII4-live.json')), dn.out);
    const w = runNode(['pipeline/onroad-capture.js', '--wait', '--run', runIdD], Object.assign({}, e, { LRTS_FG_SEC: '5' }));
    check('D2: a routine that comes back later is told HANDED OFF (exit 8), not a failure', w.code === 8 && /HANDED OFF/.test(w.out), w.out.slice(-200));
  }
  { // D3: a newer run started before the watcher saw it -> discarded, nothing to post, captures deleted
    const runs = freshRuns('runs-d3'), dl = path.join(T, 'dl-d3'); fs.mkdirSync(dl, { recursive: true });
    const bg = path.join(runs, '2026-12-14', 'bg'); fs.mkdirSync(bg, { recursive: true });
    fs.writeFileSync(path.join(dl, 'lrts-DII5-live.json'), '{}');
    fs.writeFileSync(path.join(bg, '2026-12-14-0867.late.json'), JSON.stringify({ runId: '2026-12-14-0867', preppedAt: iso('2026-12-14T19:27:50Z'), deadline: iso('2026-12-14T19:45:00Z'), finishedAt: iso('2026-12-14T19:41:47Z'), status: 'pending', stations: [{ station: 'DII5', result: 'captured' }] }));
    fs.writeFileSync(path.join(runs, '2026-12-14', 'run-log.jsonl'), '{"at":"2026-12-14T19:45:20.000Z","event":"prep","runId":"2026-12-14-0885"}\n');
    const chk = runNode(['pipeline/onroad-late.js', 'check'], { LRTS_RUNS: runs, LRTS_DOWNLOADS: dl, LRTS_FAKE_NOW: '2026-12-14T19:46:00Z' });
    const rec = JSON.parse(fs.readFileSync(path.join(bg, '2026-12-14-0867.late.json'), 'utf8'));
    check('D3: newer run started -> stale late result discarded (exit 2), capture deleted, nothing printed to write', chk.code === 2 && rec.status === 'discarded' && !fs.existsSync(path.join(dl, 'lrts-DII5-live.json')) && !/write_range|LATE-POST/.test(chk.out), chk.out);
  }

  // ---------------- E. post side with REAL data: 0867-profile capture with slow routes carried stale ----------------
  console.log('--- E. onroad-post with real Dec 14 DII5 history, shifted +38 min to the 0867 timeline (prep 2:27:50 PM ET, capture end 2:41:47 PM ET)');
  const H = require('../pipeline/onroad-history.js');
  const rd = f => H.read(path.join(REAL_HISTORY, '2026-12-14', f));
  if (!fs.existsSync(path.join(REAL_HISTORY, '2026-12-14', 'DII5-1403.json.gz'))) { check('E: real history present', false); }
  else {
    const fresh = rd('DII5-1403.json.gz'), prev = rd('DII5-1327.json.gz');
    const freshEnd = Date.parse(fresh.meta.capturedAt), SHIFT = iso('2026-12-14T19:41:47Z') - freshEnd;
    const shiftT = v => (typeof v === 'number' && v > 1e11) ? v + SHIFT : (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) && isFinite(Date.parse(v))) ? new Date(Date.parse(v) + SHIFT).toISOString() : v;
    const shiftObj = o => { if (Array.isArray(o)) return o.map(shiftObj); if (o && typeof o === 'object') { const r = {}; for (const k in o) r[k] = shiftObj(o[k]); return r; } return shiftT(o); };
    const capF = shiftObj(fresh.capture), capP = shiftObj(prev.capture);
    const cxCodes = capF.routes.filter(r => !/^TX/.test(r.routeCode) && capF.details[r.routeCode]).map(r => r.routeCode);
    const runs = freshRuns('runs-e'), dl = path.join(T, 'dl-e'); fs.mkdirSync(dl, { recursive: true });
    const hd = path.join(runs, '_history', '2026-12-14'); fs.mkdirSync(hd, { recursive: true });
    fs.writeFileSync(path.join(hd, 'DII5-1405.json.gz'), zlib.gzipSync(JSON.stringify(Object.assign({}, prev, { meta: Object.assign({}, prev.meta, { capturedAt: new Date(Date.parse(prev.meta.capturedAt) + SHIFT).toISOString() }), capture: capP }))));
    fs.mkdirSync(path.join(runs, '2026-12-14'), { recursive: true });
    fs.copyFileSync('/workspace/ops-center-build/late-rts/runs/2026-12-14/ctx-DII5.json', path.join(runs, '2026-12-14', 'ctx-DII5.json'));
    const sheets = path.join(T, 'sheets-e'); fs.mkdirSync(sheets, { recursive: true });
    fs.writeFileSync(path.join(sheets, 'Snapshots.csv'), L.S.SNAP_HEAD.join(',') + '\n');
    const post = (slowN, name) => {
      const c = JSON.parse(JSON.stringify(capF)); const step = Math.floor(cxCodes.length / slowN), slow = cxCodes.filter((_, i) => i % step === Math.min(3, step - 1)).slice(0, slowN);
      slow.forEach(k => delete c.details[k]);
      fs.writeFileSync(path.join(dl, 'lrts-DII5-live.json'), JSON.stringify(c));
      const r = runNode(['pipeline/onroad-post.js', 'DII5'], { LRTS_RUNS: runs, LRTS_DOWNLOADS: dl, LRTS_TEST_DIR: sheets, LRTS_FAKE_NOW: '2026-12-14T19:43:00Z' });
      return { r, slow };
    };
    const p9 = post(9);
    const snapF = path.join(runs, '2026-12-14', 'work', 'DII5-live-snap.json'); const snap = fs.existsSync(snapF) ? JSON.parse(fs.readFileSync(snapF, 'utf8')) : {};
    const staleR = (snap.routes || []).filter(o => o.stale);
    console.log('   ' + (p9.r.out.split('\n').filter(l => /^(SUMMARY|stale carry|RESULT|REFUSED)/.test(l)).join('\n   ')).replace(/\(([A-Za-z' .-]+)\)/g, '(...)'));
    check('E/(a): 0867-like late capture (65 fresh + 9 slow of 74) would have posted: READY TO WRITE', p9.r.code === 0 && /RESULT: READY TO WRITE DII5 live/.test(p9.r.out), p9.r.out.slice(-500));
    check('E/(b): the 9 slow routes keep the previous update, flagged stale in the built snapshot (routes[].stale + staleDetails)', staleR.length === 9 && (snap.staleDetails || []).length === 9 && staleR.every(o => o.staleAt < snap.pulledAt), staleR.length + ' ' + JSON.stringify(snap.staleDetails));
    check('E: pulledAt is the fresh capture end (2:41:47 PM ET), not a stale route\'s time', snap.pulledAt === iso('2026-12-14T19:41:47Z') || Math.abs(snap.pulledAt - iso('2026-12-14T19:41:47Z')) < 1000, snap.pulledAt);
    const hist = H.read(path.join(runs, '_history', '2026-12-14', fs.readdirSync(path.join(runs, '_history', '2026-12-14')).filter(f => f !== 'DII5-1405.json.gz').pop()));
    check('E: history keeps the stale flag on carried details (so a route never carries past ' + SL.STALE_MAX_MIN + ' min)', Object.values(hist.capture.details).filter(d => d.stale).length === 9);
    const p25 = post(25);
    check('E: 49 fresh + 25 slow of 74 is refused (<75% fresh): never posts mostly-old data', p25.r.code === 4 && /fresh stop details for only 49 of 74/.test(p25.r.out), p25.r.out.slice(-300));
    fs.rmSync(path.join(runs, '_history'), { recursive: true, force: true });
    const p9n = post(9);
    check('E: with no previous update to carry from, 65/74 (<90%) is refused as before', p9n.r.code === 4 && /stop details for only 65 of 74/.test(p9n.r.out), p9n.r.out.slice(-300));
  }
  fs.rmSync(T, { recursive: true, force: true });   // test data (some of it from real history, with names) is not kept
  console.log(fails ? 'SOME SLOW TESTS FAILED' : 'ALL SLOW TESTS PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL - test crashed: ' + e.stack); try { fs.rmSync(T, { recursive: true, force: true }); } catch (x) {} process.exit(1); });
