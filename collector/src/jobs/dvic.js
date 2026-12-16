'use strict';
// DVIC 90-second check. Pull = Grok's tested capture script (pre-installed in a fresh tab, read-only).
// Math = Grok's tested dvic-check.js. Output = the same "BRDZ DVIC Data" rows the site already reads.
const fs = require('fs'), path = require('path');
const { STATIONS, routesUrl, FLEET_URL, LEGACY, SHEETS } = require('../config');
const { localDate } = require('../time');
const C = require(path.join(LEGACY, 'dvic', 'checker', 'dvic-check.js'));
const TEMPLATE = path.join(LEGACY, 'dvic', 'pipeline', 'capture-dvic.template.js');

function captureScript(st, day) {
  const s = STATIONS[st];
  const tpl = fs.readFileSync(TEMPLATE, 'utf8');
  return 'window.__dvicNoDownload = true;\n' + tpl.split('__STATION__').join(st).split('__SA__').join(s.sa).split('__TZ__').join(s.tz)
    .split('__DAY__').join(day).split('__ZONE__').join(s.zone);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Returns { ok: true, capture } or { ok: false, reason }.
async function capture(browser, st, { now = Date.now(), budgetMs = 6 * 60000, pollMs = 2000, noRoutesMs = 35000, maxReloads = 2, log = () => {}, origin } = {}) {
  const day = localDate(now, STATIONS[st].tz);
  let url = routesUrl(st, day), fleetUrl = FLEET_URL;
  if (origin) { url = url.replace('https://logistics.amazon.com', origin); fleetUrl = fleetUrl.replace('https://logistics.amazon.com', origin); }
  const tab = await browser.openTab({ initScript: captureScript(st, day) });
  const t0 = Date.now(); let lastLoad = t0, reloads = 0, fleetTried = false, reason = null;
  try {
    await tab.goto(url); lastLoad = Date.now();
    for (;;) {
      await sleep(pollMs);
      if (tab.signInWall()) { reason = 'SIGNIN'; break; }
      if (!/^https?:/.test(tab.url()) && Date.now() - lastLoad > 20000) {   // page never loaded (Mac offline, network error)
        if (reloads++ < maxReloads) { log(`dvic ${st}: page did not load, retry ${reloads}/${maxReloads}`); await tab.goto(url); lastLoad = Date.now(); continue; }
        reason = 'NET_ERROR'; break;
      }
      if (Date.now() - t0 > budgetMs) { reason = 'BUDGET'; break; }
      let s = null; try { const v = await tab.evaluate('window.__dvicState ? JSON.stringify(window.__dvicState()) : null'); s = v ? JSON.parse(v) : null; } catch (e) {}
      if (!s) continue;
      if (s.done) break;
      if (s.routes === 0 && Date.now() - lastLoad > noRoutesMs) {
        if (reloads++ < maxReloads) { log(`dvic ${st}: no routes yet, reload ${reloads}/${maxReloads}`); await tab.goto(url); lastLoad = Date.now(); continue; }
        reason = 'NOROUTES'; break;
      }
      if (s.waitingFleet && !fleetTried && !/\/fleet-management/.test(s.page)) { fleetTried = true; log(`dvic ${st}: opening Fleet for inspection data`); await tab.goto(fleetUrl); lastLoad = Date.now(); }
    }
    let json = null; try { json = await tab.evaluate('window.__dvicExport ? window.__dvicExport() : null'); } catch (e) {}
    if (reason) return { ok: false, reason };
    if (!json) return { ok: false, reason: 'NO_EXPORT' };
    const cap = JSON.parse(json);
    if (!(cap.routes || []).length) return { ok: false, reason: 'NOROUTES' };
    if (!cap.inspectionStats) return { ok: false, reason: 'NO_INSPECTION_STATS' };
    return { ok: true, capture: cap, secs: Math.round((Date.now() - t0) / 1000) };
  } finally { await tab.close(); }
}

const REASONS = { SIGNIN: 'Cortex sign-in needed', BUDGET: 'Cortex took too long', NOROUTES: 'No routes loaded in Cortex', NO_INSPECTION_STATS: 'Fleet inspection data did not load', NO_EXPORT: 'Capture did not finish', NET_ERROR: 'Cortex did not load (network)' };

// Same checks as Grok's dvic-post.js. Returns the snapshot (ok or failed).
function check(st, cap, { now = Date.now(), trigger = 'auto', maxAgeMin = 20 } = {}) {
  const tz = STATIONS[st].tz, capMs = Date.parse(cap.capturedAt), age = (now - capMs) / 60000;
  const fail = r => C.failedSnapshot(st, r, now, trigger);
  if (cap.station !== st || cap.serviceAreaId !== STATIONS[st].sa) return fail(`Capture is for ${cap.station}, not ${st}`);
  if (!isFinite(capMs) || age > maxAgeMin || age < -2) return fail('Capture time is off');
  if (cap.date !== localDate(capMs, tz) || cap.date !== localDate(now, tz)) return fail('Capture is not from today');
  const nr = C.noRouteDay(cap.date); if (nr) return C.failedSnapshot(st, `No routes today (${nr})`, capMs, trigger);
  let snap;
  if (Array.isArray(cap.vehicles) && cap.vehicles.length)
    snap = C.computeSnapshot({ mode: 'van', station: st, now: capMs, trigger, vehicles: cap.vehicles, drivers: cap.drivers || {}, inspectionStats: cap.inspectionStats, inspectionsByVin: cap.inspectionsByVin || {}, routes: cap.routes });
  else {
    snap = C.computeSnapshot({ station: st, now: capMs, trigger, inspectionStats: cap.inspectionStats, inspectionsByVin: cap.inspectionsByVin || {}, routes: cap.routes });
    snap.notes = ['Legacy check: the capture has no Fleet vehicle list.'].concat(snap.notes || []);
  }
  if (snap.status === 'ok' && !(snap.counts && snap.counts.preTrips > 0)) return fail('0 pre-trips found (capture likely incomplete)');
  return snap;
}

// Sheet operations: Rows_<st> first (only when ok), then the station's Status row. Same order as Grok.
function toOps(snap) {
  const out = C.toSheetRows(snap), ops = [];
  if (snap.status === 'ok') ops.push({ op: 'replaceRows', tab: out.rowsTab, startRow: 2, width: C.ROWS_HEAD.length, values: out.rows });
  ops.push({ op: 'upsertRow', tab: 'Status', keyCol: 0, key: snap.station, row: out.status });
  return { checkId: out.checkId, ops };
}

async function run({ browser, sink, station, trigger = 'auto', log = () => {}, archive, origin }) {
  const r = await capture(browser, station, { log, origin });
  const now = Date.now();
  const snap = r.ok ? check(station, r.capture, { now, trigger }) : C.failedSnapshot(station, REASONS[r.reason] || r.reason, now, trigger);
  if (r.ok && archive) archive(`dvic-${station}-capture.json`, r.capture);
  const { checkId, ops } = toOps(snap);
  await sink.write(SHEETS.dvic, ops, `dvic-${station}`);
  const c = snap.counts || {};
  log(snap.status === 'ok'
    ? `dvic ${station}: ${checkId} at ${snap.checkedLocal}: pre-trips ${c.preTrips}, under 90 s ${c.under90}, unavailable ${c.unavailable}, not inspected ${c.notInspected} (pull ${r.secs} s)`
    : `dvic ${station}: FAILED at ${snap.checkedLocal}: ${snap.reason}`);
  return { snap, checkId, signIn: r.reason === 'SIGNIN' };
}

module.exports = { captureScript, capture, check, toOps, run, REASONS };
