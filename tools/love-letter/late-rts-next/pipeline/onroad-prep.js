#!/usr/bin/env node
/* Start of one on-road run. Prints which stations are in their window, takes the run lock, starts the 127.0.0.1 server for
   capture-onroad.js, clears old captures from Downloads and writes the browser brief with today's date and URLs filled in.
   Exit codes: 0 = brief ready, 2 = nothing to do (no station in window / no-route day), 10 = the lock was still held after waiting (skip).
   Lock wait (added Dec 8): if runs/LOCK.json is held by a fresh run (a previous on-road run, or a Discord efficiency job), wait for it to clear
   (polls every 10 s, up to LRTS_LOCK_WAIT_MIN minutes, default 10; 0 = old behaviour, exit 10 at once). A lock older than LOCK_STALE_MIN is stale and is taken over. */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), net = require('net');
const L = require('./onroad-lib.js');
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
let now = L.nowMs();
function freePort(start) { return new Promise(res => { const t = (p) => { const s = net.createServer(); s.once('error', () => t(p + 1)); s.once('listening', () => s.close(() => res(p))); s.listen(p, '127.0.0.1'); }; t(start); }); }
const LOCK_WAIT_MIN = process.env.LRTS_LOCK_WAIT_MIN != null ? Math.max(0, +process.env.LRTS_LOCK_WAIT_MIN || 0) : 10;
(async () => {
  // wait for a held lock before anything else, so the window check and the capture time use the time we actually start
  const t0 = Date.now(); let waited = false;
  for (;;) {
    const lk = L.readLock();
    if (!(lk && L.lockFresh(lk, L.nowMs()))) break;
    if (Date.now() - t0 >= LOCK_WAIT_MIN * 60000) {
      console.log(`RESULT: SKIP. Lock ${lk.runId} (started ${Math.round((L.nowMs() - lk.startedAt) / 60000)} min ago) was still held after waiting ${LOCK_WAIT_MIN} min. Do nothing this time.`);
      L.log(L.etDate(L.nowMs()), { event: 'skip-locked', lock: lk.runId, waitedMin: LOCK_WAIT_MIN }); process.exit(10);
    }
    if (!waited) console.log(`Lock ${lk.runId} is held (started ${Math.round((L.nowMs() - lk.startedAt) / 60000)} min ago). Waiting up to ${LOCK_WAIT_MIN} min for it to clear...`);
    waited = true; await new Promise(r => setTimeout(r, 10000));
  }
  if (waited) { now = L.nowMs(); console.log(`Lock cleared after waiting ${Math.round((Date.now() - t0) / 1000)} s.`); L.log(L.etDate(now), { event: 'lock-wait', waitedSec: Math.round((Date.now() - t0) / 1000) }); }
  let stations = L.ST_LIST.map(st => L.windowStatus(st, now));
  // Dec 14 2026 (Love Letter): in the late tail (after the core window, until 1:00 AM) stop as soon as the published live row shows every route finished
  if (stations.some(w => w.lateTail && !w.noRoute)) {
    let snapRows = null; try { snapRows = await L.fetchTab(L.SHEET_ID, 'Snapshots'); } catch (e) { snapRows = null; }
    if (snapRows) stations = stations.map(w => w.lateTail ? L.windowStatus(w.station, now, { allFinished: L.allFinishedFromRows(snapRows, w.station, w.date) }) : w);
  }
  stations.forEach(w => console.log(`${w.station}: ${w.local} station time, window ${w.windowTxt} -> ${w.noRoute ? 'NO-ROUTE DAY (' + w.noRoute + ')' : w.inWindow ? (w.lateTail ? 'IN WINDOW (late tail, ops day ' + w.date + ')' : 'IN WINDOW') : (w.allFinished ? 'every route finished (late tail ends)' : 'outside window')}`));
  // housekeeping: driver context and build files from earlier days hold names
  try { fs.readdirSync(L.RUNS).filter(d => /^20\d\d-\d\d-\d\d$/.test(d) && d < L.parts(now, L.TZ.DII4).date).forEach(d => { fs.rmSync(path.join(L.RUNS, d, 'work'), { recursive: true, force: true }); fs.rmSync(path.join(L.RUNS, d, 'raw'), { recursive: true, force: true }); try { fs.readdirSync(path.join(L.RUNS, d)).filter(f => /^ctx-/.test(f)).forEach(f => fs.unlinkSync(path.join(L.RUNS, d, f))); } catch (e) {} }); } catch (e) {}
  // Manual Refresh (Dec 11 2026): LRTS_ONLY=DII5 (or DII5,DII4) limits this run to the stations onroad-request-check.js printed; LRTS_MANUAL=1 marks it a dispatch Refresh run
  const ONLY = String(process.env.LRTS_ONLY || '').toUpperCase().split(/[ ,]+/).filter(x => L.TZ[x]), MANUAL = process.env.LRTS_MANUAL === '1';
  if (ONLY.length) console.log('Only ' + ONLY.join(', ') + ' this run' + (MANUAL ? ' (manual Refresh)' : '') + '.');
  const act = stations.filter(w => w.inWindow && (!ONLY.length || ONLY.indexOf(w.station) >= 0));
  if (!act.length) { console.log('RESULT: NOTHING TO DO (no station in its on-road window). Stop here; do not start a browser.'); process.exit(2); }
  const lock = L.readLock();
  if (lock && L.lockFresh(lock, now)) { console.log(`RESULT: SKIP. A run started ${Math.round((now - lock.startedAt) / 60000)} min ago (${lock.runId}) is still going. Do nothing this time.`); L.log(L.etDate(now), { event: 'skip-locked', lock: lock.runId }); process.exit(10); }
  if (lock) { console.log(`Stale lock from ${lock.runId} (older than ${L.LOCK_STALE_MIN} min): cleaning it up first.`); try { if (lock.pid && L.pidAlive(lock.pid)) process.kill(lock.pid); } catch (e) {} }
  const date = L.etDate(now), dir = L.runDir(date);
  const runId = date + '-' + L.parts(now, 'America/New_York').min.toString().padStart(4, '0');
  // old captures hold driver names: never reuse them
  let removed = 0; try { fs.readdirSync(L.DOWNLOADS).filter(f => /^lrts-DII[45]-live.*\.json$/.test(f) || /^lrts-(phones-DII[45]|quo-wave-(DII[45]|ALL))\.json(\.tmp)?$/.test(f)).forEach(f => { fs.unlinkSync(path.join(L.DOWNLOADS, f)); removed++; }); } catch (e) {}
  if (removed) console.log(`Removed ${removed} leftover capture file(s) from Downloads.`);
  const serve = path.join(L.RUNS, 'serve'); fs.mkdirSync(serve, { recursive: true });
  fs.readdirSync(serve).forEach(f => fs.unlinkSync(path.join(serve, f)));
  // stamp this run's id into the served capture script so it ignores sessionStorage progress saved by earlier runs
  const capSrc = fs.readFileSync(path.join(L.ROOT, 'pipeline', 'capture-onroad.js'), 'utf8');
  if (!capSrc.includes("'__LRTS_RUN_ID__'")) console.log('WARNING: capture script has no run-id placeholder; sessionStorage progress is not keyed by run.');
  fs.writeFileSync(path.join(serve, 'lrts-onroad-capture.js'), capSrc.replace("'__LRTS_RUN_ID__'", "'" + runId + "'"));
  let port = +process.env.LRTS_PORT || 0, pid = 0;
  if (!process.env.LRTS_NO_SERVER) {
    port = await freePort(+process.env.LRTS_PORT_START || 8767);
    const child = cp.spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serve, detached: true, stdio: 'ignore' });
    child.unref(); pid = child.pid;
    for (let i = 0; i < 30; i++) { const ok = await new Promise(r => { const q = net.connect(port, '127.0.0.1'); q.once('connect', () => { q.destroy(); r(true); }); q.once('error', () => r(false)); }); if (ok) break; await new Promise(r => setTimeout(r, 100)); }
  }
  // refresh requests waiting for this run (informational; onroad-requests.js marks them after the publish is verified)
  let reqNote = '';
  try {
    const [rq, rs] = await Promise.all([L.fetchTab(L.REQ_SHEET_ID, 'Requests'), L.fetchTab(L.SHEET_ID, 'RequestStatus').catch(() => [])]);
    reqNote = act.map(w => { const r = L.liveRequests(rq, rs, w.station, now); return `${w.station}: ${r.filter(x => !x.expired).length} live Refresh request(s) waiting, ${r.filter(x => x.expired).length} expired`; }).join('; ');
  } catch (e) { reqNote = 'Could not read the Requests sheet (' + e.message + '). Continue; the capture does not depend on it.'; }
  const brief = require('./onroad-brief.js').buildBrief({ act, runId, port, now });
  const briefPath = path.join(dir, 'BROWSER-BRIEF-' + runId.slice(-4) + '.md'); fs.writeFileSync(briefPath, brief);
  fs.writeFileSync(L.LOCK, JSON.stringify({ runId, startedAt: now, preppedAt: now, pid, port, manual: MANUAL, stations: act.map(w => w.station), date, dates: Object.fromEntries(act.map(w => [w.station, w.date])), briefPath }));
  L.log(date, { event: 'prep', runId, stations: act.map(w => w.station), port, manual: MANUAL });
  console.log('RESULT: READY');
  console.log('stations     : ' + act.map(w => w.station).join(', ') + '  (in this order)');
  console.log('server       : ' + (port ? `http://127.0.0.1:${port}/lrts-onroad-capture.js (pid ${pid})` : 'not started (LRTS_NO_SERVER)'));
  console.log('brief        : ' + briefPath);
  console.log('expect files : ' + act.map(w => path.join(L.DOWNLOADS, `lrts-${w.station}-live.json`)).join(', '));
  console.log('requests     : ' + reqNote);
  console.log('run id       : ' + runId + ' (lock ' + path.relative(L.ROOT, L.LOCK) + ')');
})().catch(e => { console.error('prep failed: ' + e.message); process.exit(1); });
