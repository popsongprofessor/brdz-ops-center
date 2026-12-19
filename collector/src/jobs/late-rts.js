'use strict';
// Late RTS on-the-road update. Pull = Grok's tested capture-onroad.js (pre-installed in a fresh tab, read-only: it opens each CX
// route inside the app and reads the page's own route-details). Math = Grok's late-rts-core.js. Output = the same packed
// "Snapshots" row in "BRDZ Late RTS Data" that the site already reads.
// Not ported yet (next steps): carrying stale routes from the previous update, the pace texts, the Update-button requests.
const path = require('path');
const { STATIONS, routesUrl, LEGACY, env } = require('../config');
const { parts } = require('../time');
const P = path.join(LEGACY, 'late-rts', 'pipeline');
const C = require(path.join(P, 'late-rts-core.js'));
const S = require(path.join(P, 'sheet-store.js'));
const SL = require(path.join(P, 'onroad-slow.js'));
const L = require(path.join(P, 'onroad-lib.js'));
const fs = require('fs');

const BUDGET_MIN = { DII5: 11, DII4: 7 };   // Grok's per-station browser budgets
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Two captures share one loop: live (on the road, Grok's capture-onroad.js, window.__lrLive*) and pre (pre-loadout route list +
// details within a time budget, Grok's efficiency capture-pre.js, window.__preLive*).
const PRE_SRC = path.join(__dirname, '..', '..', '..', 'tools', 'efficiency', 'src', 'capture-pre.js');
const KIND = { live: { src: path.join(P, 'capture-onroad.js'), g: '__lrLive', flags: () => `window.__lrNoDownload = true; window.__lrRouteCapMs = ${SL.ROUTE_CAP_MS};` },
  pre: { src: PRE_SRC, g: '__preLive', flags: () => 'window.__preNoDownload = true; window.__preDetailBudgetMs = 300000;' } };
function captureScript(now, mode = 'live') {
  const p = parts(now, 'America/New_York'), runId = `${p.date}-${String(p.mins).padStart(4, '0')}`, k = KIND[mode];
  const src = fs.readFileSync(k.src, 'utf8').split('__LRTS_RUN_ID__').join(runId);
  return k.flags() + '\n' + src;
}

// prepend: extra init script run before the capture script (another read-only sniffer); exportExpr: read from the page before cleanup.
async function capture(browser, st, { mode = 'live', prepend = '', exportExpr = null, now = Date.now(), budgetMs = BUDGET_MIN[st] * 60000, pollMs = 2000, noRoutesMs = 35000, stallMs = 90000, maxReloads = 2, log = () => {}, origin } = {}) {
  const day = parts(now, STATIONS[st].tz).date;
  let url = routesUrl(st, day); if (origin) url = url.replace('https://logistics.amazon.com', origin);
  const G = KIND[mode].g;
  const tab = await browser.openTab({ initScript: (prepend ? prepend + '\n' : '') + captureScript(now, mode) });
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
      let s = null; try { const v = await tab.evaluate(`window.${G}State ? JSON.stringify(window.${G}State()) : null`); s = v ? JSON.parse(v) : null; } catch (e) {}
      if (!s) continue;
      const sig = `${s.routes}/${s.details}/${s.attempts || 0}`; if (sig !== last) { last = sig; lastProgress = nowMs; }
      if (s.routes === 0 && nowMs - lastLoad > noRoutesMs) {
        if (reloads++ < maxReloads) { log(`late-rts ${st}: no routes yet, reload ${reloads}/${maxReloads}`); await tab.goto(url); lastLoad = lastProgress = Date.now(); continue; }
        reason = 'NOROUTES'; break;
      }
      if (s.routes > 0 && !s.running) {
        if (mode === 'live' && s.cxTargets > 0 && (s.missing || []).length && retries < 2 && budgetMs - (nowMs - t0) > s.missing.length * (SL.ROUTE_CAP_MS + 3500) + 15000) {
          retries++; log(`late-rts ${st}: ${s.missing.length} route(s) missing, retry ${retries}`); await tab.evaluate(`window.${G}Retry && window.${G}Retry()`).catch(() => {}); lastProgress = Date.now(); continue;
        }
        if (!s.cxTargets) reason = 'NO_CX_ROUTES';
        break;
      }
      if (s.running && s.routes > 0 && nowMs - lastProgress > stallMs) {
        if (reloads++ < maxReloads) { log(`late-rts ${st}: stalled at ${s.details}/${s.cxTargets}, reload (resumes)`); await tab.goto(url); lastLoad = lastProgress = Date.now(); continue; }
        reason = 'STALLED'; break;
      }
    }
    let json = null; try { json = await tab.evaluate(`window.${G}Export ? window.${G}Export() : null`); } catch (e) {}
    let extra = null; if (exportExpr) { try { const v = await tab.evaluate(exportExpr); extra = v ? JSON.parse(v) : null; } catch (e) {} }
    await tab.evaluate(`window.${G}Cleanup ? window.${G}Cleanup() : null`).catch(() => {});   // drops the route phones held in the tab
    if (reason === 'SIGNIN' || reason === 'NET_ERROR' || reason === 'NOROUTES' || reason === 'NO_CX_ROUTES') return { ok: false, reason };
    if (!json) return { ok: false, reason: reason || 'NO_EXPORT' };
    const cap = JSON.parse(json);
    const have = Object.keys(cap.details || {}).length;
    if (!have && mode === 'live') return { ok: false, reason: reason || 'NO_DETAILS' };
    if (mode === 'pre' && !(cap.routes || []).length) return { ok: false, reason: reason || 'NOROUTES' };
    return { ok: true, capture: cap, extra, partial: !!reason, secs: Math.round((Date.now() - t0) / 1000) };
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

// Pace Check (Dispatch page "Pace Check"): Grok's step 6a v2 after every good on-road update. Same inputs: the update's history
// record (built in memory, as onroad-history.js would save it) + today's stand-ups. One row per station on "BRDZ Pace Check Data".
const PACE_SHEET = '1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo', PC_CHUNK = 45000, PC_COLS = 8;
// A route the map shows as finished (Cortex routeStatus COMPLETED, or every drop done) is never "behind": pace-check-core only
// checks done >= total, so a route closed with 1-2 stops left stayed flagged (12/18: 34 of 39 flags). Mark it done here so the
// page shows no Details/Send for it and the sender refuses it (finished=true).
function markFinished(v1, snap) {
  const done = new Set(((snap && snap.routes) || []).filter(r => r.risk === 'done').map(r => r.code));
  if (!done.size) return v1;
  let n = 0;
  v1.rows.forEach(r => { if (done.has(r.code) && r.status !== 'done') { r.status = 'done'; r.finished = true; delete r.plan; delete r.act; delete r.msg; n++; } });
  if (n) { const c = {}; v1.rows.forEach(r => { c[r.status] = (c[r.status] || 0) + 1; }); v1.count = c; }
  return v1;
}
function paceRow(st, cap, snap, ctx, capEnd, now = Date.now()) {
  const H = require(path.join(P, 'onroad-history.js')), PC = require(path.join(P, 'pace-check-core.js'));
  const E = require(path.join(LEGACY, 'pace-check', 'pipeline', 'pc-enrich.js'));
  const rec = { v: 1, meta: { station: st, etDate: parts(capEnd, 'America/New_York').date, stationDate: parts(capEnd, STATIONS[st].tz).date, capturedAt: new Date(capEnd).toISOString(), builtAt: new Date(now).toISOString(), manual: false },
    summary: snap.summary || null, routes: snap.routes || [], capture: H.captureSubset(cap) };
  const standups = ((ctx && ctx.standups) || []).map(x => ({ name: x.name, standup: x.standup, wave: x.wave }));
  const out = E.enrich(markFinished(PC.compute({ station: st, rec, standups, source: 'collector' }), snap), rec);
  out.builtAt = new Date(now).toISOString(); out.standupsFrom = standups.length ? 'sign-out TODAY' : null;
  let j = JSON.stringify(out);
  const shed = [x => x.rows.forEach(r => { if (r.status !== 'flag') { delete r.plan; delete r.act; } }), x => { x.rows = x.rows.filter(r => r.status === 'flag' || r.status === 'watch'); x.notes.push('Routes that are fine were left out to fit the sheet.'); }];
  for (let i = 0; j.length > PC_CHUNK * PC_COLS && i < shed.length; i++) { shed[i](out); j = JSON.stringify(out); }
  if (j.length > PC_CHUNK * PC_COLS) throw new Error('pace check output too large');
  const ch = []; for (let i = 0; i < j.length; i += PC_CHUNK) ch.push(j.slice(i, i + PC_CHUNK));
  const n = ch.length; while (ch.length < PC_COLS) ch.push('');
  return { out, row: [st, out.date, out.pulledAt, out.builtAt, 'ok', String(n)].concat(ch) };
}

function rowOp(prevRows, snap) {
  const written = S.writeSnapshot(prevRows.length ? prevRows : [S.SNAP_HEAD.slice()], snap);
  const row = written.rows[S.findSnapIndex(written.rows, snap.station, snap.date, snap.mode)];
  return { op: 'upsertRow', tab: 'Snapshots', keyCols: [0, 1, 2], keys: [snap.station, snap.date, snap.mode], row };
}

async function run({ browser, sink, station, trigger = 'auto', log = () => {}, archive, origin, dataDir }) {
  let prevRows = [S.SNAP_HEAD.slice()];
  try { prevRows = await sink.read(S.SHEET_ID, 'Snapshots'); } catch (e) { log(`late-rts ${station}: could not read Snapshots (${e.message}); treating as empty`); }
  const r = await capture(browser, station, { log, origin });
  const now = Date.now(), tz = STATIONS[station].tz;
  let result;
  if (r.ok) {
    if (archive) archive(`lrts-${station}-live.json`, r.capture);
    var ctx = await context(sink, station);
    result = build(station, r.capture, ctx, prevRows, { now });
  } else result = { refuse: REASONS[r.reason] || r.reason };
  if (result.snap) {
    await sink.write(S.SHEET_ID, [rowOp(prevRows, result.snap)], `late-rts-${station}`);
    const s = result.snap.summary;
    log(`late-rts ${station}: update at ${L.clockTxt(result.capEnd, tz)}: CX ${s.cxRoutes}, high ${s.high}, watch ${s.watch}, pace routes ${s.paceRoutes} (pull ${r.secs} s${r.partial ? ', partial' : ''})`);
    if (env('PACE_CHECK', '1') !== '0') {   // never lets a Pace Check problem touch the Late RTS update (Grok: step 6a always exits 0)
      try { const pc = paceRow(station, r.capture, result.snap, ctx, result.capEnd);
        if (dataDir) require('../pace-texts').saveData(dataDir, station, pc.out);
        await sink.write(PACE_SHEET, [{ op: 'upsertRow', tab: 'PaceCheck', keyCol: 0, key: station, row: pc.row }], `pace-check-${station}`);
        log(`pace-check ${station}: ${pc.out.count.behind} behind > 60 min, ${pc.out.count.near} within 0-60 min, ${pc.out.rows.length} routes`);
      } catch (e) { log(`pace-check ${station}: not written: ${e.message}`); }
    }
    if (env('EFF_LEADERBOARDS', '1') !== '0') {   // never lets a leaderboard problem touch the Late RTS update
      try { await require('./efficiency').afterLiveUpdate({ station, snap: result.snap, capEnd: result.capEnd, dataDir, log }); }
      catch (e) { log(`efficiency ${station}: leaderboard not posted: ${e.message}`); }
    }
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

// Pre-loadout map (the page's pre-loadout view): today's route list + route details read before loadout, built with the same
// late-rts-core as Grok's pre-build (scorecard pace, stand-ups from today's sign-out). Overwrites today's "pre" row only.
// Grok ran it right after the 8:45 Morning Count reading, and on the pre-loadout Update button (7:30 AM-2:00 PM local).
function buildPre(st, cap, ctx, { now = Date.now() } = {}) {
  const tz = STATIONS[st].tz, today = parts(now, tz).date, meta = cap.captureMeta || {};
  if (meta.station && meta.station !== st) return { refuse: `capture is for ${meta.station}, not ${st}` };
  if (meta.day && meta.day !== today) return { refuse: 'capture is not from today' };
  if (!(cap.routes || []).some(r => !/^TX/i.test(r.routeCode))) return { refuse: 'no CX routes in the capture' };
  const snap = C.buildSnapshot({ station: st, day: today, mode: 'pre', pulledAt: now, routes: cap.routes, drivers: cap.drivers, details: cap.details || {}, positions: {} }, ctx || {}, now);
  if (snap.mode !== 'pre' || snap.status !== 'ok' || snap.date !== today) return { refuse: `build check failed (${snap.status})` };
  return { snap };
}
async function runPre({ browser, sink, station, log = () => {}, archive, origin }) {
  let prevRows = [S.SNAP_HEAD.slice()];
  try { prevRows = await sink.read(S.SHEET_ID, 'Snapshots'); } catch (e) { log(`late-rts-pre ${station}: could not read Snapshots (${e.message}); treating as empty`); }
  const r = await capture(browser, station, { mode: 'pre', budgetMs: 9 * 60000, log, origin });
  const result = r.ok ? buildPre(station, r.capture, await context(sink, station)) : { refuse: REASONS[r.reason] || r.reason };
  if (r.ok && archive) archive(`lrts-${station}-pre.json`, r.capture);
  if (!result.snap) { log(`late-rts-pre ${station}: no pre-loadout map: ${result.refuse}`); return { refused: result.refuse, signIn: r.reason === 'SIGNIN' }; }
  await sink.write(S.SHEET_ID, [rowOp(prevRows, result.snap)], `late-rts-pre-${station}`);
  const s = result.snap.summary || {};
  log(`late-rts-pre ${station}: pre-loadout map: CX ${s.cxRoutes}, high ${s.high}, watch ${s.watch} (details ${Object.keys(r.capture.details || {}).length}, pull ${r.secs} s${r.partial ? ', partial' : ''})`);
  return { snap: result.snap };
}

module.exports = { paceRow, markFinished, PACE_SHEET, captureScript, capture, build, buildPre, context, rowOp, run, runPre, REASONS, BUDGET_MIN };
