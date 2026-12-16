'use strict';
// Late RTS on-the-road update. Pull = Grok's tested capture-onroad.js (pre-installed in a fresh tab, read-only: it opens each CX
// route inside the app and reads the page's own route-details). Math = Grok's late-rts-core.js. Output = the same packed
// "Snapshots" row in "BRDZ Late RTS Data" that the site already reads.
// Not ported yet (next steps): carrying stale routes from the previous update, the pace texts, the Update-button requests.
const path = require('path');
const { STATIONS, routesUrl, LEGACY } = require('../config');
const { parts } = require('../time');
const P = path.join(LEGACY, 'late-rts', 'pipeline');
const C = require(path.join(P, 'late-rts-core.js'));
const S = require(path.join(P, 'sheet-store.js'));
const SL = require(path.join(P, 'onroad-slow.js'));
const L = require(path.join(P, 'onroad-lib.js'));
const fs = require('fs');

const BUDGET_MIN = { DII5: 11, DII4: 7 };   // Grok's per-station browser budgets
const sleep = ms => new Promise(r => setTimeout(r, ms));

function captureScript(now) {
  const p = parts(now, 'America/New_York'), runId = `${p.date}-${String(p.mins).padStart(4, '0')}`;
  const src = fs.readFileSync(path.join(P, 'capture-onroad.js'), 'utf8').split('__LRTS_RUN_ID__').join(runId);
  return `window.__lrNoDownload = true; window.__lrRouteCapMs = ${SL.ROUTE_CAP_MS};\n` + src;
}

async function capture(browser, st, { now = Date.now(), budgetMs = BUDGET_MIN[st] * 60000, pollMs = 2000, noRoutesMs = 35000, stallMs = 90000, maxReloads = 2, log = () => {}, origin } = {}) {
  const day = parts(now, STATIONS[st].tz).date;
  let url = routesUrl(st, day); if (origin) url = url.replace('https://logistics.amazon.com', origin);
  const tab = await browser.openTab({ initScript: captureScript(now) });
  const t0 = Date.now(); let lastLoad = t0, lastProgress = t0, last = '', reloads = 0, retries = 0, reason = null;
  try {
    await tab.goto(url); lastLoad = lastProgress = Date.now();
    for (;;) {
      await sleep(pollMs);
      const nowMs = Date.now();
      if (tab.signInWall()) { reason = 'SIGNIN'; break; }
      if (nowMs - t0 > budgetMs) { reason = 'BUDGET'; break; }   // a partial capture is still read below; post refuses under 90%
      if (!/^https?:/.test(tab.url()) && nowMs - lastLoad > 20000) {
        if (reloads++ < maxReloads) { await tab.goto(url); lastLoad = lastProgress = Date.now(); continue; }
        reason = 'NET_ERROR'; break;
      }
      let s = null; try { const v = await tab.evaluate('window.__lrLiveState ? JSON.stringify(window.__lrLiveState()) : null'); s = v ? JSON.parse(v) : null; } catch (e) {}
      if (!s) continue;
      const sig = `${s.routes}/${s.details}/${s.attempts || 0}`; if (sig !== last) { last = sig; lastProgress = nowMs; }
      if (s.routes === 0 && nowMs - lastLoad > noRoutesMs) {
        if (reloads++ < maxReloads) { log(`late-rts ${st}: no routes yet, reload ${reloads}/${maxReloads}`); await tab.goto(url); lastLoad = lastProgress = Date.now(); continue; }
        reason = 'NOROUTES'; break;
      }
      if (s.routes > 0 && !s.running) {
        if (s.cxTargets > 0 && (s.missing || []).length && retries < 2 && budgetMs - (nowMs - t0) > s.missing.length * (SL.ROUTE_CAP_MS + 3500) + 15000) {
          retries++; log(`late-rts ${st}: ${s.missing.length} route(s) missing, retry ${retries}`); await tab.evaluate('window.__lrLiveRetry && window.__lrLiveRetry()').catch(() => {}); lastProgress = Date.now(); continue;
        }
        if (!s.cxTargets) reason = 'NO_CX_ROUTES';
        break;
      }
      if (s.running && s.routes > 0 && nowMs - lastProgress > stallMs) {
        if (reloads++ < maxReloads) { log(`late-rts ${st}: stalled at ${s.details}/${s.cxTargets}, reload (resumes)`); await tab.goto(url); lastLoad = lastProgress = Date.now(); continue; }
        reason = 'STALLED'; break;
      }
    }
    let json = null; try { json = await tab.evaluate('window.__lrLiveExport ? window.__lrLiveExport() : null'); } catch (e) {}
    await tab.evaluate('window.__lrLiveCleanup ? window.__lrLiveCleanup() : null').catch(() => {});   // drops the route phones held in the tab
    if (reason === 'SIGNIN' || reason === 'NET_ERROR' || reason === 'NOROUTES' || reason === 'NO_CX_ROUTES') return { ok: false, reason };
    if (!json) return { ok: false, reason: reason || 'NO_EXPORT' };
    const cap = JSON.parse(json);
    const have = Object.keys(cap.details || {}).length;
    if (!have) return { ok: false, reason: reason || 'NO_DETAILS' };
    return { ok: true, capture: cap, partial: !!reason, secs: Math.round((Date.now() - t0) / 1000) };
  } finally { await tab.close(); }
}

const REASONS = { SIGNIN: 'Cortex sign-in needed', NET_ERROR: 'Cortex did not load (network)', NOROUTES: 'No routes loaded in Cortex', NO_CX_ROUTES: 'No CX routes in Cortex', NO_EXPORT: 'Capture did not finish', NO_DETAILS: 'No route details loaded', BUDGET: 'Cortex was too slow', STALLED: 'Cortex stopped responding' };

// Driver context (history from the scorecard, stand-ups from today's sign-out sheet), as Grok's onroad-ctx.js builds it.
async function context(sink, st) {
  try {
    const [drivers, settings] = await Promise.all([sink.read(S.SCORECARD_ID, 'Drivers'), sink.read(S.SCORECARD_ID, 'Settings')]);
    let standups = null; try { standups = await sink.read(S.SIGNOUT[st], 'TODAY'); } catch (e) {}
    return S.contextFromSheets(st, { drivers, settings, standups });
  } catch (e) { return {}; }
}

// Same checks as Grok's onroad-post.js. Returns { snap } or { refuse }.
function build(st, cap, ctx, prevRows, { now = Date.now() } = {}) {
  const tz = STATIONS[st].tz, today = parts(now, tz).date, meta = cap.captureMeta || {};
  if (meta.station && meta.station !== st) return { refuse: `capture is for ${meta.station}, not ${st}` };
  const times = Object.values(cap.details || {}).map(d => +d.capturedAt).filter(t => t > 1e11);
  if (!times.length) return { refuse: 'capture has no stop details' };
  const capEnd = Math.max(...times), ageMin = Math.round((now - capEnd) / 60000);
  if (ageMin > 25) return { refuse: `capture is ${ageMin} min old` };
  if (ageMin < -2) return { refuse: 'capture time is in the future' };
  if (parts(capEnd, tz).date !== today) return { refuse: 'capture is not from today' };
  const COV = SL.coverage(cap); if (COV.refuse) return { refuse: COV.refuse };
  const idx = S.findSnapIndex(prevRows, st, today, 'live');
  if (idx > 0) { const pub = Date.parse(String(prevRows[idx][3] || '')); if (isFinite(pub) && capEnd <= pub) return { refuse: 'capture is not newer than the published update' }; }
  const snap = C.buildSnapshot({ station: st, day: today, mode: 'live', pulledAt: capEnd, routes: cap.routes, drivers: cap.drivers, details: cap.details, positions: cap.positions }, ctx || {}, capEnd);
  if (snap.mode !== 'live' || snap.status !== 'ok' || snap.date !== today) return { refuse: `build check failed (${snap.status})` };
  const scored = snap.routes.filter(r => !r.addon), withLive = scored.filter(r => r.live).length;
  if (scored.length && withLive / scored.length < L.MIN_DETAIL_SHARE) return { refuse: `only ${withLive} of ${scored.length} routes have live stop progress` };
  if (!snap.summary.paceRoutes && !L.windowStatus(st, capEnd).earlyNoPace) return { refuse: 'no route has enough completed stops for a pace' };
  return { snap, capEnd };
}

function rowOp(prevRows, snap) {
  const written = S.writeSnapshot(prevRows.length ? prevRows : [S.SNAP_HEAD.slice()], snap);
  const row = written.rows[S.findSnapIndex(written.rows, snap.station, snap.date, snap.mode)];
  return { op: 'upsertRow', tab: 'Snapshots', keyCols: [0, 1, 2], keys: [snap.station, snap.date, snap.mode], row };
}

async function run({ browser, sink, station, trigger = 'auto', log = () => {}, archive, origin }) {
  let prevRows = [S.SNAP_HEAD.slice()];
  try { prevRows = await sink.read(S.SHEET_ID, 'Snapshots'); } catch (e) { log(`late-rts ${station}: could not read Snapshots (${e.message}); treating as empty`); }
  const r = await capture(browser, station, { log, origin });
  const now = Date.now(), tz = STATIONS[station].tz;
  let result;
  if (r.ok) {
    if (archive) archive(`lrts-${station}-live.json`, r.capture);
    const ctx = await context(sink, station);
    result = build(station, r.capture, ctx, prevRows, { now });
  } else result = { refuse: REASONS[r.reason] || r.reason };
  if (result.snap) {
    await sink.write(S.SHEET_ID, [rowOp(prevRows, result.snap)], `late-rts-${station}`);
    const s = result.snap.summary;
    log(`late-rts ${station}: update at ${L.clockTxt(result.capEnd, tz)}: CX ${s.cxRoutes}, high ${s.high}, watch ${s.watch}, pace routes ${s.paceRoutes} (pull ${r.secs} s${r.partial ? ', partial' : ''})`);
    return { snap: result.snap };
  }
  // Failed: like Grok, only note the failure on today's good row (the page keeps showing the last good update).
  const idx = S.findSnapIndex(prevRows, station, parts(now, tz).date, 'live');
  if (idx > 0 && prevRows[idx][4] === 'ok') {
    const failed = { v: 1, station, date: parts(now, tz).date, mode: 'live', status: 'failed', pulledAt: now, reason: result.refuse };
    await sink.write(S.SHEET_ID, [rowOp(prevRows, failed)], `late-rts-${station}-fail`);
  }
  log(`late-rts ${station}: no update: ${result.refuse}`);
  return { refused: result.refuse, signIn: r.reason === 'SIGNIN' };
}

module.exports = { captureScript, capture, build, context, rowOp, run, REASONS, BUDGET_MIN };
