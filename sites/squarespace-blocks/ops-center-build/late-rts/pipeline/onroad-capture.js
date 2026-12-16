#!/usr/bin/env node
/* Late RTS on-road capture, SCRIPT-DRIVEN (Dec 11 2026). Replaces the GUI browser subagent for step 2 of ONROAD-RUN.md when the box Chrome is up.
   Run it AFTER onroad-prep.js (exit 0), while the run lock is held:   node pipeline/onroad-capture.js
   For each station in the lock (DII5 first) it opens its OWN tab in the shared box Chrome over the local DevTools port, injects capture-onroad.js
   BEFORE the page's own code runs (Page.addScriptToEvaluateOnNewDocument; no reload-then-paste race), waits for the route list, lets the script open each
   CX route from inside the app, reads the result back (no browser download), and writes /home/box/Downloads/lrts-<ST>-live.json exactly like the GUI path.
   READ-ONLY: it never clicks or types; it only observes Cortex's own responses. It closes only the tab it opened.
   Output lines:  CAPTURED <ST> ...   PARTIAL <ST> ... (file written; onroad-post refuses it under 90%)   FAILED <ST> <REASON> ...
   Exit 0 = every station has a file (captured or partial). Exit 3 = at least one FAILED that the GUI path could still try: it prints
   "FALLBACK BRIEF: <file>" (only those stations) for ONE computerUse subagent. Exit 4 = no run lock held (nothing done). Exit 5 = FAILED, sign-in needed (no GUI fallback).
   Flags: --stations DII5,DII4  --origin https://logistics.amazon.com  --out <dir>  --budget DII5=11,DII4=7 (min)  --total-min 20  --take-lock (tests only)
          --day YYYY-MM-DD (tests only)  --sweep-stale (also close old Cortex/DevTools tabs left by earlier GUI runs)  --port N (debug port) */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const L = require('./onroad-lib.js'), B = require('./onroad-brief.js'), SL = require('./onroad-slow.js');
const CDP = require(process.env.LRTS_CDP_LIB || '/workspace/ops-center-build/cdp/cdp-lib.js');   // LRTS_CDP_LIB = mock browser (tests only)
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const ORIGIN = String(opt('origin', 'https://logistics.amazon.com')).replace(/\/$/, '');
const OUT = opt('out', L.DOWNLOADS);
const BUDGET_MIN = Object.assign({ DII5: 11, DII4: 7 }, Object.fromEntries(String(opt('budget', '')).split(',').filter(Boolean).map(x => x.split('=')).map(([k, v]) => [k, +v])));
const TOTAL_MIN = +opt('total-min', 20);
const POLL_MS = +process.env.CDP_POLL_MS || 2000;
const NOROUTE_MS = +process.env.CDP_NOROUTE_MS || 35000;      // 0 routes this long after a page load -> reload (hook is already in place, so no race)
const STALL_MS = +process.env.CDP_STALL_MS || 90000;          // no new route details this long -> reload and resume from saved progress
const MAX_RELOADS = 2;
const t0 = Date.now();
const WORKER = !!opt('worker');
const ROUTE_CAP_MS = +process.env.LRTS_ROUTE_CAP_MS || SL.ROUTE_CAP_MS;   // per-route detail time limit handed to capture-onroad.js
let RUN = null;
const log = (...m) => console.log(new Date().toISOString().slice(11, 19) + 'Z', ...m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pct = (v, p) => { v = v.slice().sort((x, y) => x - y); return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * p))] : null; };

function lockFile() { return L.LOCK; }
function renewLock(runId) { try { const l = L.readLock(); if (l && l.runId === runId) { l.startedAt = L.nowMs(); const tmp = L.LOCK + '.tmp' + process.pid; fs.writeFileSync(tmp, JSON.stringify(l)); fs.renameSync(tmp, L.LOCK); } } catch (e) {} }

async function proxyProbe() {   // one unauthenticated HEAD to the Cortex front page through the egress proxy: tells network slowness from Cortex slowness
  const px = process.env.SAND_EGRESS_TUNNEL_PROXY_ADDR || '127.0.0.1:8791';
  return new Promise(res => cp.execFile('curl', ['-s', '-o', '/dev/null', '-I', '-x', 'http://' + px.replace(/^https?:\/\//, ''), '--max-time', '12', '-w', '%{time_appconnect} %{time_starttransfer} %{http_code}', ORIGIN + '/'], { timeout: 15000 }, (e, out) => {
    const m = String(out || '').trim().split(' '); res(e || m.length < 3 ? { ok: false } : { ok: true, tlsMs: Math.round(+m[0] * 1000), ttfbMs: Math.round(+m[1] * 1000), code: +m[2] });
  }));
}

async function captureStation(br, st, ctx) {
  const date = ctx.dates[st], url = `${ORIGIN}/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${date}&serviceAreaId=${B.SA[st]}`;
  const budgetMs = Math.max(30000, Math.min((BUDGET_MIN[st] || 8) * 60000, ctx.deadline ? ctx.deadline - 45000 - Date.now() : Infinity)), res = { station: st, result: 'FAILED', reason: 'UNKNOWN', reloads: 0, retries: 0 };
  const tab = await br.openTab();
  const st0 = Date.now(); let lastLoad = st0, lastProgress = st0, lastDetails = -1, lastRoutes = -1, reloadsLeft = MAX_RELOADS, retriesLeft = 2, loadsSeen = 0, noHookSince = null, lastAttempts = -1;
  try {
    await tab.addInit('window.__lrNoDownload = true; window.__lrRouteCapMs = ' + ROUTE_CAP_MS + (process.env.LRTS_SETTLE_MS ? '; window.__lrSettleMs = ' + (+process.env.LRTS_SETTLE_MS) : '') + '; try { performance.setResourceTimingBufferSize(3000); } catch (e) {}\n' + ctx.script);
    await SL.navigateWithRetry(tab, url, res, log);   // Dec 14 2026 (run 1069: net::ERR_TIMED_OUT): one retry with backoff
    for (;;) {
      await sleep(POLL_MS); renewLock(ctx.runId);
      const now = Date.now();
      if (tab.crashed) { res.reason = 'PAGE_CRASH'; break; }
      if (now - st0 > budgetMs) { res.reason = res.reason === 'UNKNOWN' ? 'BUDGET' : res.reason; res.budget = true; break; }
      if (tab.loads !== loadsSeen) { loadsSeen = tab.loads; lastLoad = now; }
      const href = await tab.url(); let hu = null; try { hu = new URL(href); } catch (e) {}
      if (hu && /^https?:$/.test(hu.protocol) && (hu.host !== new URL(ORIGIN).host || /signin|\/ap\/|login/i.test(hu.pathname))) { res.reason = 'SIGNIN'; break; }
      if (href && /^chrome-error:/.test(href)) {   // the network/proxy failed to load the page
        if (reloadsLeft-- > 0) { res.reloads++; log(`${st}: page failed to load (network error); reload ${res.reloads}/${MAX_RELOADS}`); await sleep(3000); await tab.navigate(url).catch(() => {}); lastLoad = lastProgress = Date.now(); continue; }
        res.reason = 'NET_ERROR'; break;
      }
      let s = null; try { const v = await tab.evaluate('window.__lrLiveState ? JSON.stringify(window.__lrLiveState()) : null', 8000); s = v ? JSON.parse(v) : null; } catch (e) {}
      if (!s) {   // hook missing (page still loading, or the init script did not run): after 15 s inject the same script now
        noHookSince = noHookSince || now;
        if (now - noHookSince > 15000) { try { await tab.evaluate(ctx.script, 15000); } catch (e) {} noHookSince = now; res.injectedLate = (res.injectedLate || 0) + 1; }
        continue;
      }
      noHookSince = null;
      if (s.routes !== lastRoutes || s.details !== lastDetails || (s.attempts || 0) !== lastAttempts) { lastProgress = now; lastRoutes = s.routes; lastDetails = s.details; lastAttempts = s.attempts || 0; }   // a route that hit its time limit is progress too (no reload)
      res.slow = s.slow || 0;
      res.routes = s.routes; res.cx = s.cxTargets; res.details = s.details;
      if (s.routes === 0 && now - lastLoad > NOROUTE_MS) {
        if (reloadsLeft-- > 0) { res.reloads++; log(`${st}: 0 routes ${Math.round((now - lastLoad) / 1000)} s after load; reload ${res.reloads}/${MAX_RELOADS} (hook is pre-installed, no paste race)`); await tab.reload(); lastLoad = lastProgress = Date.now(); continue; }
        res.reason = 'NOROUTES'; break;
      }
      if (s.routes > 0 && !s.running) {                       // the script's loop has finished
        if (s.cxTargets > 0 && s.missing.length === 0) { res.result = 'DONE'; break; }
        if (s.cxTargets > 0 && retriesLeft > 0 && budgetMs - (now - st0) > (s.missing.length * (ROUTE_CAP_MS + 3500) + 15000) / (+process.env.LRTS_TEST_TIME_SCALE || 1) && retriesLeft-- > 0) { res.retries++; log(`${st}: loop ended with ${s.missing.length} route(s) missing; retry ${res.retries}`); await tab.evaluate('window.__lrLiveRetry && window.__lrLiveRetry()', 8000).catch(() => {}); lastProgress = Date.now(); continue; }
        if (s.cxTargets > 0) { res.result = 'DONE'; res.incomplete = true; break; }
        res.reason = 'NO_CX_ROUTES'; break;
      }
      if (s.running && s.routes > 0 && now - lastProgress > STALL_MS) {
        if (reloadsLeft-- > 0) { res.reloads++; log(`${st}: no progress for ${Math.round((now - lastProgress) / 1000)} s (${s.details}/${s.cxTargets}); reload ${res.reloads}/${MAX_RELOADS}, resumes from saved progress`); await tab.reload(); lastLoad = lastProgress = Date.now(); continue; }
        res.reason = 'STALLED'; break;
      }
    }
    // read back whatever there is (also after a budget stop: a partial file is fine, onroad-post refuses under 90%)
    let json = null, timing = {};
    try { json = await tab.evaluate('window.__lrLiveExport ? window.__lrLiveExport() : null', 30000); } catch (e) {}
    let phonesJson = null; try { phonesJson = await tab.evaluate('window.__lrLivePhones ? window.__lrLivePhones() : null', 30000); } catch (e) {}
    try { timing = await tab.evaluate(`(function(){var d=performance.getEntriesByType('resource').filter(function(e){return /route-details/.test(e.name)}).map(function(e){return Math.round(e.duration)});var n=performance.getEntriesByType('navigation')[0];return {detailMs:d,navTtfb:n?Math.round(n.responseStart):null,navLoad:n?Math.round(n.loadEventEnd):null}})()`, 15000); } catch (e) {}
    if (json) {
      const o = JSON.parse(json), cm = o.captureMeta || {}, cx = cm.cxTargets || 0, have = cm.detailsCaptured || 0;
      res.routes = (o.routes || []).length; res.cx = cx; res.details = have;
      if (cx > 0 && have > 0) {
        fs.mkdirSync(OUT, { recursive: true }); const f = path.join(OUT, `lrts-${st}-live.json`), tmp = f + '.tmp'; fs.writeFileSync(tmp, json); fs.renameSync(tmp, f);
        res.file = f; res.result = have / cx >= L.MIN_DETAIL_SHARE ? 'CAPTURED' : 'PARTIAL'; res.reason = null;
      } else if (cx > 0) { res.reason = res.reason === 'UNKNOWN' ? 'NO_DETAILS' : res.reason; }
    }
    // route-assigned phones (Cortex route page -> Contact -> Current device; per driver on multi-driver routes since Dec 12 2026: byTransporter / byRouteTransporter / byDriver) for the live Quo pace texts: its OWN transient file next to the capture (NOT in the capture JSON that goes to the sheet and history).
    // Deleted by onroad-prep.sh / onroad-cleanup.sh. Console/telemetry only ever get counts and field PATHS, never a number.
    try {
      const pf = path.join(OUT, 'lrts-phones-' + st + '.json'); try { fs.unlinkSync(pf); } catch (e) {}
      if (phonesJson) { const pj = JSON.parse(phonesJson), n = Object.keys(pj.phones || {}).length, nt = Object.keys(pj.byTransporter || {}).length; res.phones = n; res.phoneDrivers = nt; res.phoneRouteDrivers = Object.keys(pj.byRouteTransporter || {}).length; res.phoneAmbiguous = (pj.ambiguous || []).length; res.phoneAmbiguousDrivers = (pj.ambiguousTransporters || []).length; res.phonePaths = (pj.fieldPaths || []).slice(0, 12);
        if (n > 0 || nt > 0 || res.phoneRouteDrivers > 0) { fs.mkdirSync(OUT, { recursive: true }); const tmp = pf + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(pj), { mode: 0o600 }); fs.renameSync(tmp, pf); } }
      await tab.evaluate('window.__lrLiveCleanup ? window.__lrLiveCleanup() : null', 8000).catch(() => {});   // drop the in-tab copy of the phones before the tab closes
    // Pace Check v2 (Dec 11 2026, Clifford approved): ALSO merge this capture's route-assigned phones into the private day file through Moonwood's
    // pace-check/sender/stash-phones.js (route <ST> <lrts-phones file>) -> /home/box/pace-check-private/route-phones-<ST>-<day>.json
    // ({station, day, updatedAt, byRoute}, 0600, dir 0700; earlier routes of the day kept, newer numbers replace older). Runs only when this capture
    // wrote lrts-phones-<ST>.json. Best effort: a problem here never changes the capture result or the transient file. Counts only in the output.
    try {
      if (phonesJson && fs.existsSync(path.join(OUT, 'lrts-phones-' + st + '.json'))) {
        const sr = cp.spawnSync('node', ['/workspace/ops-center-build/pace-check/sender/stash-phones.js', 'route', st, path.join(OUT, 'lrts-phones-' + st + '.json')], { encoding: 'utf8', timeout: 20000 });
        res.dayPhonesLine = String(sr.stdout || sr.stderr || '').trim().split('\n').pop() || ('stash-phones exit ' + sr.status);
      }
    } catch (e) { res.dayPhonesLine = 'stash-phones failed: ' + String(e.message).slice(0, 60); }
    } catch (e) { res.phones = res.phones || 0; }
    // per-route pacing from the script's own console lines (counts only, no names)
    const stamps = tab.console.filter(c => /\[\d+\/\d+\] CX\d+ (ok|no details)/.test(c.text)).map(c => c.t), gaps = stamps.slice(1).map((t, i) => (t - stamps[i]) / 1000);
    const dm = (timing && timing.detailMs) || [];
    res.secs = Math.round((Date.now() - st0) / 1000);
    res.pace = { routeGapSec: { n: gaps.length, p50: pct(gaps, .5), p90: pct(gaps, .9), max: pct(gaps, 1) }, detailRespMs: { n: dm.length, p50: pct(dm, .5), p90: pct(dm, .9), max: pct(dm, 1) }, navTtfbMs: timing && timing.navTtfb, navLoadMs: timing && timing.navLoad };
    res.noDetailRoutes = tab.console.filter(c => /CX\d+ no details/.test(c.text)).length;
  } catch (e) { res.reason = res.reason === 'UNKNOWN' ? 'EXCEPTION:' + String(e.message).slice(0, 80) : res.reason; }
  finally { await tab.close(); }
  return res;
}

async function workerMain() {
  const lock = L.readLock();
  let tookLock = false;
  if (!lock || !lock.runId) {
    if (!opt('take-lock')) { console.log('NO RUN LOCK: run pipeline/onroad-prep.js first (exit 0). Nothing done.'); process.exit(4); }
    const r = cp.spawnSync('node', ['/workspace/brdz-discord-efficiency/scripts/browser-lock.js', 'acquire', '--job', 'lrts-cdp-test', '--wait-min', '1'], { encoding: 'utf8' });
    if (r.status !== 0) { console.log('could not take the browser lock: ' + String(r.stdout).trim().slice(-120)); process.exit(4); }
    tookLock = true;
  }
  const lk = L.readLock() || {}, now = L.nowMs();
  const stations = String(opt('stations', (lk.stations || ['DII5', 'DII4']).join(','))).split(',').filter(s => B.SA[s]);
  const dates = Object.assign({}, lk.dates || {}); stations.forEach(s => { dates[s] = opt('day', dates[s] || L.parts(now, L.TZ[s]).date); });
  const runId = lk.runId || (L.etDate(now) + '-0000');
  const src = fs.readFileSync(process.env.LRTS_CAPTURE_SCRIPT || path.join(L.ROOT, 'pipeline', 'capture-onroad.js'), 'utf8').replace("'__LRTS_RUN_ID__'", "'" + runId + "'");
  const deadline = +opt('deadline', 0) || (/^\d{4}-\d\d-\d\d-\d{4}$/.test(lk.runId || '') ? SL.slotDeadline(lk) : 0);   // scheduled/manual runs only (not --take-lock tests)   // Dec 14 2026: never run past the next scheduled run's start
  const ctx = { dates, script: src, runId, deadline }; RUN = { runId, deadline, stations, results: null };
  const results = []; let br = null;
  const done = () => { try { if (tookLock) cp.spawnSync('node', ['/workspace/brdz-discord-efficiency/scripts/browser-lock.js', 'release', '--job', 'lrts-cdp-test']); } catch (e) {} };
  try {
    const probe = process.env.CDP_NO_PROBE ? { skipped: true } : await proxyProbe(); log('proxy probe to Cortex front page: ' + JSON.stringify(probe));
    try { br = await CDP.connect({ port: opt('port', 0) ? +opt('port') : undefined }); }
    catch (e) { if (e.code === 'NO_BROWSER') { log('NO BROWSER: ' + e.message); stations.forEach(s => results.push({ station: s, result: 'FAILED', reason: 'NO_BROWSER' })); } else throw e; }
    if (br) {
      log('connected to the box Chrome (' + br.version + ', debug port ' + br.port + '); stations: ' + stations.join(', '));
      if (opt('sweep-stale')) { const c = await CDP.sweepStale(br); if (c.length) log('closed ' + c.length + ' stale tab(s) from earlier runs: ' + c.join(',')); }
      for (const st of stations) {
        if (deadline && Date.now() > deadline - 90000) { results.push({ station: st, result: 'SKIPPED', reason: 'NEXT_RUN' }); continue; }   // the next scheduled run (about to start) captures it
        if ((Date.now() - t0) / 60000 > TOTAL_MIN - 3) { results.push({ station: st, result: 'FAILED', reason: 'RUN_TIME' }); continue; }
        log(`${st}: opening ${ORIGIN}/operations/execution/dv/routes (selectedDay ${dates[st]}) in a new tab with the capture script pre-installed`);
        let r; try { r = await captureStation(br, st, ctx); } catch (e) { r = { station: st, result: 'FAILED', reason: 'EXCEPTION:' + String(e.message).slice(0, 80) }; }
        results.push(r);
      }
    }
  } finally { if (br) await br.close(); }
  // report + telemetry (counts and timings only; no names)
  const failed = [];
  for (const r of results) {
    const base = `${r.station}`;
    if (r.phones != null) console.log('PHONES ' + base + ' ' + r.phones + '/' + (r.cx || '?') + ' CX routes have a route-assigned phone' + (r.phoneAmbiguous ? ', ' + r.phoneAmbiguous + ' ambiguous at route level (several drivers/phones; each driver with their own route phone is resolved per driver instead)' : '') + (r.phoneDrivers != null ? '; ' + r.phoneDrivers + ' driver(s) resolved by transporter id (' + (r.phoneRouteDrivers || 0) + ' driver-on-route pairs' + (r.phoneAmbiguousDrivers ? ', ' + r.phoneAmbiguousDrivers + ' driver(s) with conflicting phones, not used' : '') + ')' : '') + (r.phones === 0 && !r.phoneDrivers ? ' (nobody can get a live pace text from this capture; seen phone-like field paths: ' + ((r.phonePaths || []).join(' | ') || 'none') + ')' : '') + '. File: ' + path.join(OUT, 'lrts-phones-' + base + '.json') + ' (transient)');
    if (r.dayPhonesLine) console.log('DAY-PHONES ' + base + ': ' + r.dayPhonesLine);
    if (r.result === 'CAPTURED') console.log(`CAPTURED ${base} details ${r.details}/${r.cx} CX routes (${r.routes} routes) in ${r.secs}s; reloads ${r.reloads}, retries ${r.retries}`);
    else if (r.result === 'PARTIAL') console.log(`PARTIAL ${base} details ${r.details}/${r.cx} CX routes in ${r.secs}s (file written; onroad-post will refuse it under 90%). Reason it stopped: ${r.reason || (r.budget ? 'time box' : 'incomplete')}`);
    else if (r.result === 'SKIPPED') { console.log('SKIPPED ' + base + ': the next scheduled run starts at ' + L.clockTxt(deadline, 'America/New_York') + ' ET and captures this station. Not a failure: do nothing for ' + base + ' in this run (no onroad-post, no --fail).'); continue; }
    else { console.log(`FAILED ${base} ${r.reason}${r.cx ? ` (details ${r.details || 0}/${r.cx})` : ''}`); failed.push(r); }
    const rec = { event: 'cdp-capture', runId, station: r.station, result: r.result === 'FAILED' ? 'failed' : r.result.toLowerCase(), reason: r.reason || null, routes: r.routes, cx: r.cx, details: r.details, secs: r.secs, reloads: r.reloads, retries: r.retries, injectedLate: r.injectedLate || 0, noDetailRoutes: r.noDetailRoutes, phones: r.phones == null ? null : r.phones, phoneDrivers: r.phoneDrivers == null ? null : r.phoneDrivers, phoneAmbiguous: r.phoneAmbiguous == null ? null : r.phoneAmbiguous, phoneFieldPaths: r.phones === 0 ? r.phonePaths : undefined, pace: r.pace, navRetries: r.navRetries || 0, slowRoutes: r.slow || 0, mode: WORKER ? 'background' : 'foreground' };
    try { L.log(L.etDate(L.nowMs()), rec); } catch (e) {}
  }
  renewLock(runId);
  const needGui = failed.filter(r => r.reason !== 'SIGNIN');
  let code = 0;
  if (needGui.length) {
    const act = needGui.map(r => L.windowStatus(r.station, L.nowMs()));
    const dir = L.runDir(L.etDate(L.nowMs())); fs.mkdirSync(dir, { recursive: true });
    const port = lk.port || 8767, bf = path.join(dir, 'BROWSER-BRIEF-' + runId.slice(-4) + '-fallback.md');
    fs.writeFileSync(bf, B.buildBrief({ act, runId, port, now: L.nowMs() }));
    console.log('FALLBACK BRIEF: ' + bf + '   (stations: ' + act.map(w => w.station).join(', ') + '; hand it to ONE computerUse subagent exactly as before, for these stations only)');
    code = 3;
  }
  if (failed.some(r => r.reason === 'SIGNIN')) { console.log('SIGN-IN NEEDED: Cortex showed a sign-in page. Do not use the GUI path; treat as a failed capture and report it.'); code = needGui.length ? 3 : 5; }
  done();
  RUN.results = results.map(r => ({ station: r.station, result: r.result, reason: r.reason || null, file: r.file || null, details: r.details, cx: r.cx }));
  return code;
}
// ---------------- Dec 14 2026: background capture, foreground wait, late finish ----------------
// Default (no flag): start the capture in a detached worker, wait up to SL.FG_SEC() (690 s) and print its output; exit with its code.
//   Still running at the cutoff -> prints PENDING and exits 6 (NOT a failure). Then run: pipeline/onroad-capture.sh --wait
// --wait [--run <runId>]: wait again (same cutoff) for the background capture of the run in the lock (or --run).
//   7 = DISCARDED (finished after the next scheduled run started), 8 = HANDED OFF (the watcher posts it), 6 = still PENDING.
// --worker: internal. --foreground (or LRTS_FG_SEC=0, or --take-lock): the old single-process behaviour.
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
const hm = ms => L.clockTxt(ms, 'America/New_York') + ' ET';
async function finishWorker(code) {
  if (!RUN || !RUN.runId) process.exit(code);
  const runId = RUN.runId, finishedAt = Date.now();
  SL.writeJsonAtomic(SL.bgPath(runId, 'result.json'), { code, finishedAt, deadline: RUN.deadline, results: RUN.results || [] });
  // a routine waiter (onroad-capture.sh / --wait) gets the result first; if none is waiting, stage it for the watcher
  const t = Date.now();
  while (Date.now() - t < SL.CLAIM_GRACE_SEC() * 1000) {
    if (SL.claimedBy(runId)) process.exit(code);
    const waiting = SL.ageSec(SL.bgPath(runId, 'waiter')) < 6, gaveUp = fs.existsSync(SL.bgPath(runId, 'cleanup'));
    if (gaveUp && !waiting) break;
    await sleepMs(1000);
  }
  if (!SL.claim(runId, 'late')) process.exit(code);
  const lk = L.readLock() || {}, preppedAt = SL.runStartMs(lk.runId === runId ? lk : { runId, startedAt: t0 });
  const stations = (RUN.results || []).map(r => ({ station: r.station, result: String(r.result || 'FAILED').toLowerCase(), reason: r.reason, file: r.file, details: r.details, cx: r.cx }));
  const rec = { runId, preppedAt, deadline: RUN.deadline, finishedAt, stagedAt: Date.now(), status: 'pending', code, stations };
  if (!(finishedAt <= RUN.deadline)) {
    rec.status = 'discarded'; rec.why = 'finished after the next scheduled run started (' + hm(RUN.deadline) + ')';
    SL.deleteCaptures(RUN.stations);
  }
  SL.writeJsonAtomic(SL.bgPath(runId, 'late.json'), rec);
  L.log(L.etDate(L.nowMs()), { event: rec.status === 'pending' ? 'late-staged' : 'late-discarded', runId, stations: stations.map(s => s.station + ':' + s.result), why: rec.why || null });
  console.log((rec.status === 'pending' ? 'LATE STAGED ' : 'LATE DISCARDED ') + runId + ' ' + stations.map(s => s.station + ' ' + s.result).join(', ') + (rec.why ? ' (' + rec.why + ')' : '; the manual-refresh watcher posts it (onroad-request-check.js RESULT: LATE-POST)'));
  // the routine is gone (no waiter for the grace period): this process is the last user of the browser, so release the run lock now
  if (SL.releaseLockIfOurs(runId)) console.log('run lock ' + runId + ' released by the background finisher');
  process.exit(code);
}
async function waitFor(runId) {
  const meta = SL.readJson(SL.bgPath(runId, 'json'));
  if (!meta) { console.log('NO BACKGROUND CAPTURE for run ' + runId + '. Nothing to wait for.'); process.exit(4); }
  const end = Date.now() + SL.FG_SEC() * 1000, logF = SL.bgPath(runId, 'log'); let off = 0, deadSince = 0;
  const flush = () => { try { const b = fs.readFileSync(logF); if (b.length > off) { process.stdout.write(b.slice(off)); off = b.length; } } catch (e) {} };
  for (;;) {
    SL.touch(SL.bgPath(runId, 'waiter'));
    flush();
    const res = SL.readJson(SL.bgPath(runId, 'result.json'));
    if (res) {
      flush();
      const who = SL.claimedBy(runId);
      if (who === 'late' || who === 'discard') { console.log('HANDED OFF ' + runId + ': this result was already staged for the manual-refresh watcher, which posts it. Nothing more to do in this run (no --fail).'); process.exit(8); }
      if (!(res.finishedAt <= meta.deadline)) {
        if (SL.claim(runId, 'discard') || SL.claimedBy(runId) === 'discard') { SL.deleteCaptures((res.results || []).map(r => r.station)); L.log(L.etDate(L.nowMs()), { event: 'late-discarded', runId, why: 'finished after ' + hm(meta.deadline) }); }
        (res.results || []).forEach(r => console.log('DISCARDED ' + r.station + ': the capture finished at ' + hm(res.finishedAt) + ', after the next scheduled run started (' + hm(meta.deadline) + '); that run has the newer data. Do not post or --fail it.'));
        process.exit(7);
      }
      if (SL.claim(runId, 'routine') || SL.claimedBy(runId) === 'routine') process.exit(res.code);
      console.log('HANDED OFF ' + runId + ' (claimed by ' + SL.claimedBy(runId) + ').'); process.exit(8);
    }
    if (!SL.bgAlive(meta)) {
      deadSince = deadSince || Date.now();
      if (Date.now() - deadSince > 3000) { flush(); (meta.stations || []).forEach(st => console.log('FAILED ' + st + ' WORKER_DIED (the background capture stopped without a result)')); L.log(L.etDate(L.nowMs()), { event: 'bg-died', runId }); process.exit(1); }
    }
    if (Date.now() > end) {
      console.log('PENDING ' + runId + ': the Cortex capture for ' + (meta.stations || []).join(', ') + ' is still running in the background (Cortex is slow; ' + Math.round((Date.now() - meta.startedAt) / 60000) + ' min so far; it stops by itself before ' + hm(meta.deadline) + ', the next scheduled run). This is NOT a failure: do not run onroad-post --fail for these stations. Run pipeline/onroad-capture.sh --wait (Shell timeout 13 min) and handle its output exactly like this command\'s.');
      process.exit(6);
    }
    await sleepMs(1000);
  }
}
(async () => {
  if (WORKER) { let code = 1; try { code = await workerMain(); } catch (e) { console.error('onroad-capture failed: ' + e.message); } return finishWorker(code); }
  if (opt('foreground') || opt('take-lock') || process.env.LRTS_FG_SEC === '0') { const code = await workerMain(); process.exit(code); }
  const lk = L.readLock();
  if (opt('wait')) {
    let runId = typeof opt('run') === 'string' ? opt('run') : lk && lk.runId;
    if (!runId || !SL.readJson(SL.bgPath(runId, 'json'))) {   // the lock may already be gone: newest background run today
      try { const d = path.join(L.RUNS, L.etDate(L.nowMs()), 'bg'); const f = fs.readdirSync(d).filter(x => /^\d{4}-\d\d-\d\d-\d{4}\.json$/.test(x)).sort().pop(); if (f) runId = f.replace(/\.json$/, ''); } catch (e) {}
    }
    if (!runId) { console.log('NO BACKGROUND CAPTURE found. Nothing to wait for.'); process.exit(4); }
    return waitFor(runId);
  }
  if (!lk || !lk.runId) { console.log('NO RUN LOCK: run pipeline/onroad-prep.js first (exit 0). Nothing done.'); process.exit(4); }
  const runId = lk.runId, existing = SL.readJson(SL.bgPath(runId, 'json'));
  if (existing && (SL.bgAlive(existing) || fs.existsSync(SL.bgPath(runId, 'result.json')))) { console.log('(background capture for ' + runId + ' already started; waiting for it)'); return waitFor(runId); }
  const logFd = fs.openSync(SL.bgPath(runId, 'log'), 'a');
  const child = cp.spawn(process.execPath, [__filename, '--worker'].concat(process.argv.slice(2)), { detached: true, stdio: ['ignore', logFd, logFd], env: process.env });
  child.unref(); fs.closeSync(logFd);
  const stations = String(opt('stations', (lk.stations || ['DII5', 'DII4']).join(','))).split(',').filter(s => B.SA[s]);
  SL.writeJsonAtomic(SL.bgPath(runId, 'json'), { runId, pid: child.pid, startedAt: Date.now(), deadline: SL.slotDeadline(lk), fgSec: SL.FG_SEC(), stations });
  try { const l2 = L.readLock(); if (l2 && l2.runId === runId) { l2.bgPid = child.pid; SL.writeJsonAtomic(L.LOCK, l2); } } catch (e) {}
  return waitFor(runId);
})().catch(e => { console.error('onroad-capture failed: ' + e.message); process.exit(1); });


