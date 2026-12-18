#!/usr/bin/env node
/* Read the weekly route numbers from Cortex's Capacity Planning page, for DII4 and DII5, through the box Chrome.
 * READ-ONLY: opens its own tab(s), calls the page's own JSON API from inside the signed-in page and clicks only the
 * week arrows (to read the table rows for the flex-up check). Never clicks Edit/Save, never types, never reads cookies or tokens.
 *   node box/pull-cdp.js [--stations DII5,DII4] [--weeks 20] [--out /workspace/brdz-offer-cortex/out] [--no-dom] [--port 9227] [--dump]
 * ROLLING WINDOW (NEXT, 12/10): scans up to --weeks (default 20) Sunday-start weeks from THIS week's Sunday and keeps only the run of
 * weeks Cortex has actually published (Route Target or Scheduled routes > 0). Weeks after the last published one are dropped, so
 * W11, W12 ... appear on their own as soon as Cortex publishes them. --dump also writes the raw page-table rows (read-only debug).
 * Exit codes: 0 ok, 3 no Chrome with DevTools port found, 4 Cortex is signed out, 5 read failed.
 * Per week it writes:  target (sum of routeTarget over all service types = the table's "Route Target (Okami)" Total),
 *                      scheduled (sum of scheduledRoutes on primary work blocks = the table's "Scheduled routes" Total; blank/- -> null),
 *                      flexUp (Total of any table row whose label contains "flex"; null if no such row), flexLabels (exact row names),
 *                      domCheck (table agrees with API), published (true when target or scheduled > 0).
 *                      ROUND 3 (12/10): peakTarget / peakScheduled / peakFlexUp = the BUSIEST DAY of the week for each of those three rows (Van Planning plans vans for
 *                      the peak day, the Offer Forecast uses weekly totals). Same pulls, nothing extra is clicked.
 * ROUND 4 (12/10): after the routes, ALSO reads Amazon Logistics' Fleet dashboard (read-only, same Chrome): https://logistics.amazon.com/fleet-management/?station=DII5#dashboard
 *                      (and DII4). Per station it opens the dashboard in its own tab, reads the "Registered Vehicles / Total active / Operational / Grounded" tiles from the page text,
 *                      and (once) does the same GET the dashboard itself makes, /fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING, which lists every van of both
 *                      stations with ownership type, vendor, service type, status and activation/end dates. Writes out/fleet-vehicles.json (rows WITHOUT vin, plate or any id) or
 *                      out/fleet-error.json. A fleet failure NEVER changes the exit code of the route pull. --no-fleet skips it.
 * Chrome discovery: DevTools ports of the box browsers change per session, so it scans 127.0.0.1:9222-9260 (or --port / $CORTEX_CDP_PORT)
 * and prefers a browser that already has a logistics.amazon.com tab (that is where the Cortex sign-in lives).
 */
'use strict';
const fs = require('fs'), path = require('path');
const { targets, connect } = require('./cdp-lite');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const IDS = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
const STATIONS = String(opt('stations', 'DII5,DII4')).split(',').map((s) => s.trim()).filter((s) => IDS[s]);
const WEEKS = Math.min(30, Math.max(1, +opt('weeks', 20) || 20)), DUMP = !!opt('dump'), OUT = opt('out', path.join(__dirname, '..', 'out')), USE_DOM = !opt('no-dom');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FLEET_ON = !opt('no-fleet');
const PAST_ON = !opt('no-past');
const log = (...a) => console.error('[pull]', ...a);
/* 12/15 hang fix: a time limit around one step. Rejects with "timed out" so the caller can skip the step; the step's own tab is closed if it registered one. */
const LIMITS = { station: +(opt('station-limit', 360)) * 1000, fleet: +(opt('fleet-limit', 240)) * 1000, past: +(opt('past-limit', 240)) * 1000, total: +(opt('total-limit', 900)) * 1000 };
function withLimit(promise, ms, what) {
  let t; const timer = new Promise((_, no) => { t = setTimeout(() => no(new Error(what + ' timed out after ' + Math.round(ms / 1000) + ' s')), ms); });
  return Promise.race([promise, timer]).finally(() => clearTimeout(t));
}
const OPEN_TABS = new Set();   // tabs this run opened, closed on a timeout or at the end


async function ports() {
  const forced = opt('port', process.env.CORTEX_CDP_PORT);
  const list = forced ? [+forced] : Array.from({ length: 39 }, (_, i) => 9222 + i);
  const found = [];
  await Promise.all(list.map(async (p) => {
    try {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 700);
      const v = await (await fetch(`http://127.0.0.1:${p}/json/version`, { signal: ctl.signal })).json(); clearTimeout(to);
      const ts = await targets(p);
      found.push({ port: p, ws: v.webSocketDebuggerUrl, cortexTabs: ts.filter((t) => t.type === 'page' && /^https:\/\/logistics\.amazon\.com\//.test(t.url)).length });
    } catch (e) {}
  }));
  return found.sort((a, b) => b.cortexTabs - a.cortexTabs || a.port - b.port);
}

const PAGE_FN = `(async (sa, firstSunday, weeks) => {
  const pad = (n) => String(n).padStart(2, '0');
  const out = []; const get = async (u) => { for (let a = 0; a < 3; a++) { try { const r = await fetch(u, { credentials: 'include' }); if (r.status === 401 || r.status === 403) return { auth: r.status }; if (r.ok) return { j: await r.json() }; } catch (e) {} await new Promise((r) => setTimeout(r, 1500 * (a + 1))); } return { err: 1 }; };
  for (let i = 0; i < weeks; i++) {
    const p = firstSunday.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2] + 7 * i, 12);
    const ds = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const r = await get('/scheduling/home/api/v2/weekly-summary?serviceAreaId=' + sa + '&date=' + ds);
    if (r.auth) return { signedOut: r.auth };
    if (!r.j || !r.j.data) { out.push({ date: ds, error: 'no data' }); continue; }
    const dd = r.j.data; let t = null, s = null, types = {}, pt = null, ps = null;
    Object.keys(dd.dailySummaries || {}).forEach((day) => {
      let dt = null, ds2 = null;
      (dd.dailySummaries[day] || []).forEach((e) => {
        if (e.routeTarget != null) { t = (t || 0) + e.routeTarget; dt = (dt || 0) + e.routeTarget; }
        if (e.isPrimaryWorkBlock && e.scheduledRoutes != null) { s = (s || 0) + e.scheduledRoutes; ds2 = (ds2 || 0) + e.scheduledRoutes; }
        if (/flex/i.test(e.serviceTypeName || '')) types[e.serviceTypeName] = 1;
      });
      if (dt != null) pt = Math.max(pt || 0, dt);          // busiest day of the week (Van Planning plans vans for the peak day)
      if (ds2 != null) ps = Math.max(ps || 0, ds2);
    });
    out.push({ date: dd.fromDate, week: dd.week, target: t, scheduled: s, peakTarget: pt, peakScheduled: ps, flexTypes: Object.keys(types) });
  }
  return { weeks: out };
})`;

const DOM_FN = `(async (weeks) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const hdrEl = () => [...document.querySelectorAll('p')].filter((e) => /^Week \\d+: /.test((e.innerText || '').trim()))[1] || [...document.querySelectorAll('p')].filter((e) => /^Week \\d+: /.test((e.innerText || '').trim()))[0];
  const readTable = () => {
    const t = [...document.querySelectorAll('table,[role=table],[role=grid]')].find((x) => /Route Target/i.test(x.innerText));
    if (!t) return null;
    const rows = [...t.querySelectorAll('tr,[role=row]')].map((r) => [...r.querySelectorAll('th,td,[role=cell],[role=gridcell],[role=columnheader],[role=rowheader]')].map((c) => c.innerText.replace(/\\s+/g, ' ').trim()));
    return rows;
  };
  const num = (s) => { const m = String(s || '').replace(/,/g, '').match(/^-?\\d+(\\.\\d+)?/); return m ? +m[0] : null; };
  const out = [];
  for (let i = 0; i < weeks; i++) {
    let rows = null, hdr = '';
    for (let k = 0; k < 40; k++) {                     // wait up to ~12 s for the table of the week we navigated to
      hdr = (hdrEl() || {}).innerText || ''; rows = readTable();
      const first = rows && rows[0] && rows[0][1] || '';
      if (rows && rows.length > 2 && (i === 0 || hdr !== (out[i - 1] || {}).hdr) && first) { await sleep(500); rows = readTable(); break; }
      await sleep(300);
    }
    if (!rows) { out.push({ hdr, error: 'no table' }); break; }
    const labels = {}, daily = {}, peak = {};
    rows.slice(1).forEach((r) => {
      labels[r[0]] = num(r[r.length - 1]);
      const cells = r.slice(1, r.length - 1).map(num).filter((x) => x !== null);   // the 7 day cells ("92 Over max" -> 92)
      daily[r[0]] = cells.length ? cells.reduce((a, b) => a + b, 0) : null;
      peak[r[0]] = cells.length ? Math.max.apply(null, cells) : null;             // busiest day
    });
    out.push({ hdr: hdr.trim(), sun: rows[0][1], labels, daily, peak, rows });
    if (i < weeks - 1) {
      const p = hdrEl(); const box = p && p.parentElement; const btns = box ? [...box.querySelectorAll('button')] : [];
      const idx = btns.findIndex((b) => !!(p.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (idx < 0) { out.push({ error: 'next arrow not found' }); break; }
      btns[idx].click(); await sleep(800);
    }
  }
  return out;
})`;

async function pullStation(br, port, st, firstSunday) {
  const { targetId } = await br.send('Target.createTarget', { url: 'https://logistics.amazon.com/scheduling/planning?serviceAreaId=' + IDS[st] }, 30000); OPEN_TABS.add(targetId);
  let pg;
  try {
    const t = (await targets(port)).find((x) => x.id === targetId);
    pg = await connect(t.webSocketDebuggerUrl);
    await pg.send('Runtime.enable', {}, 30000);
    const ev = async (expr) => { const r = await pg.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 120000 }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
    for (let k = 0; k < 40; k++) { const u = await ev('location.href + " " + document.readyState').catch(() => ''); if (/logistics\.amazon\.com\/scheduling\/planning/.test(u) && /complete|interactive/.test(u)) break; if (/signin|\/ap\/|login/i.test(u)) return { signedOut: true }; await sleep(500); }
    const href = await ev('location.href');
    if (!/^https:\/\/logistics\.amazon\.com\/scheduling\/planning/.test(href)) return { signedOut: true, href: href.split('?')[0] };
    const api = await ev(`(${PAGE_FN})(${JSON.stringify(IDS[st])}, ${JSON.stringify(firstSunday)}, ${WEEKS})`);
    if (api.signedOut) return { signedOut: true };
    let dom = null, domErr = null;
    const domWeeks = publishedCount(api.weeks);
    if (USE_DOM && domWeeks) { try { dom = await ev(`(${DOM_FN})(${domWeeks})`); } catch (e) { domErr = String(e.message || e).slice(0, 200); } }
    return { api: api.weeks, dom, domErr, domWeeks, stationLabel: await ev(`(document.querySelector('[mdn-select-value]')||{}).innerText||''`) };
  } finally { try { if (pg) pg.close(); } catch (e) {} try { await br.send('Target.closeTarget', { targetId }, 10000); } catch (e) {} OPEN_TABS.delete(targetId); }
}

function firstSundayIso() { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - d.getDay()); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

/* Merge API weeks with the DOM walk. Pure, exported for tests. */
function merge(apiWeeks, domRows) {
  const notes = [];
  const out = apiWeeks.map((w, i) => {
    const r = { date: w.date, target: w.target, scheduled: w.scheduled, flexUp: null, peakTarget: w.peakTarget == null ? null : w.peakTarget, peakScheduled: w.peakScheduled == null ? null : w.peakScheduled, peakFlexUp: null, flexLabels: [], domCheck: null, published: isPublished(w) };
    if (w.error) { r.error = w.error; return r; }
    const d = domRows && domRows[i];
    if (d && d.labels) {
      const flexLabels = Object.keys(d.labels).filter((l) => /flex/i.test(l));
      // Cortex shows "Flex-up Route Target" with day values but "-" in its Total column (seen 12/10/26), which used to read as 0.
      // Use the Total when it is a number, otherwise the sum of the day cells. The row is a full target, not an add-on.
      const flexOf = (l) => (d.labels[l] != null ? d.labels[l] : (d.daily && d.daily[l] != null ? d.daily[l] : null));
      if (flexLabels.length) { const pv = flexLabels.map((l) => (d.peak && d.peak[l] != null ? d.peak[l] : null)).filter((x) => x != null); r.peakFlexUp = pv.length ? Math.max.apply(null, pv) : null; }
      if (flexLabels.length) { const vals = flexLabels.map(flexOf).filter((x) => x != null); r.flexUp = vals.length ? vals.reduce((a, b) => a + b, 0) : null; r.flexLabels = flexLabels; }
      const known = /route target|available capacity|scheduled routes|additional associates|completed routes|^total$/i;
      Object.keys(d.labels).filter((l) => l && !known.test(l) && !/flex/i.test(l)).forEach((l) => notes.push(`${w.date}: unexpected table row "${l}"`));
      const tg = Object.keys(d.labels).find((l) => /route target/i.test(l)), sc = Object.keys(d.labels).find((l) => /^scheduled routes/i.test(l));
      const tDom = tg ? d.labels[tg] : null, sDom = sc ? d.labels[sc] : null;
      r.domCheck = (tDom === null ? w.target === null : tDom === w.target) && ((sDom || 0) === (w.scheduled || 0));
      if (!r.domCheck) notes.push(`${w.date}: page table (target ${tDom}, scheduled ${sDom}) differs from API (${w.target}, ${w.scheduled})`);
    }
    if (w.flexTypes && w.flexTypes.length) notes.push(`${w.date}: service type with "flex" in its name: ${w.flexTypes.join(', ')}`);
    return r;
  });
  return { weeks: out, notes };
}
/* A week counts as published by Cortex when it has a Route Target or Scheduled routes above 0. Pure, exported for tests. */
function isPublished(w) { return !!w && !w.error && ((+w.target || 0) > 0 || (+w.scheduled || 0) > 0); }
/* Number of leading weeks to keep: through the LAST published week (a gap inside the run is kept and skipped later by push-routes). */
function publishedCount(weeks) { let n = 0; (weeks || []).forEach((w, i) => { if (isPublished(w)) n = i + 1; }); return n; }
/* ---------- ROUND 4: Fleet dashboard ---------- */
const FLEET_FN = `(async (wantRows) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let text = '';
  for (let k = 0; k < 60; k++) { text = document.body ? document.body.innerText : ''; if (/Registered Vehicles/.test(text) && /Total active/.test(text)) break; await sleep(500); }
  const out = { href: location.href.split('?')[0] + '#' + (location.hash || ''), text };
  if (wantRows) {
    const r = await fetch('/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING', { credentials: 'include' });
    out.status = r.status;
    if (r.ok) { const j = await r.json(); const d = j && j.data || {}; out.continuationKey = d.continuationKey || null; out.vehicles = (d.vehicles || []).map((v) => ({ stationCode: v.serviceStation && v.serviceStation.stationCode, ownershipType: v.vehicleOwnershipType, vehicleProvider: v.vehicleProvider, serviceType: v.serviceType, operationalStatus: v.operationalStatus, status: v.status, ownershipStartDate: v.ownershipStartDate, ownershipEndDate: v.ownershipEndDate })); }
  }
  return out;
})`;
/* The dashboard tiles, from the page text. Numbers sit before their label in "Vehicles by operational status" and after the label in "Registered Vehicles". Pure, exported. */
function parseDashText(text) {
  const t = String(text || '').replace(/\s+/g, ' ');
  const n = (re) => { const m = t.match(re); return m ? +m[1] : null; };
  return { registered: n(/Registered Vehicles (\d+)/), active: n(/(\d+) Total active/), operational: n(/(\d+) Operational Grounded/), grounded: n(/Operational Grounded (\d+)/), branded: n(/Amazon branded (\d+)/), rentals: n(/Rentals (\d+) Amazon Branded Last Mile Rental/), lmr: n(/Amazon Branded Last Mile Rental (\d+)/) };
}
/* Vehicle rows -> the Van List shape the van tool reads. Dates cut to yyyy-mm-dd; service type underscores to spaces; nothing identifying is kept. Pure, exported. */
function fleetRows(vehicles) {
  const ds = (x) => (x ? String(x).slice(0, 10) : '');
  return (vehicles || []).map((v) => ({ stationCode: String(v.stationCode || '').trim(), ownershipType: String(v.ownershipType || ''), vehicleProvider: String(v.vehicleProvider || ''), serviceType: String(v.serviceType || '').replace(/_/g, ' '),
    operationalStatus: String(v.operationalStatus || ''), status: String(v.status || ''), ownershipStartDate: ds(v.ownershipStartDate), ownershipEndDate: ds(v.ownershipEndDate) }));
}
/* Pure, exported: sanity-check one station against its dashboard tiles. Returns notes (empty = agrees). */
function fleetChecks(station, rows, dash) {
  const mine = rows.filter((r) => r.stationCode === station), notes = [];
  if (!mine.length) { notes.push(station + ': no vans in the list'); return notes; }
  if (dash && dash.registered != null && dash.registered !== mine.length) notes.push(`${station}: dashboard says ${dash.registered} registered vans, the list has ${mine.length}`);
  if (dash && dash.grounded != null && dash.grounded !== mine.filter((r) => /^GROUNDED$/i.test(r.operationalStatus)).length) notes.push(`${station}: dashboard grounded ${dash.grounded} differs from the list`);
  if (dash && dash.branded != null && dash.branded !== mine.filter((r) => r.ownershipType === 'AMAZON_OWNED').length) notes.push(`${station}: dashboard branded ${dash.branded} differs from the list`);
  if (!dash || dash.registered == null) notes.push(station + ': dashboard tiles not found on the page (list used without the cross-check)');
  return notes;
}
async function pullFleet(br, port) {
  const res = { capturedAt: new Date().toISOString(), source: 'Fleet dashboard (logistics.amazon.com/fleet-management)', dash: {}, rows: [], notes: [] };
  let first = true;
  for (const st of STATIONS) {
    const { targetId } = await br.send('Target.createTarget', { url: 'https://logistics.amazon.com/fleet-management/?station=' + st + '#dashboard' }, 30000); OPEN_TABS.add(targetId);
    let pg;
    try {
      const t = (await targets(port)).find((x) => x.id === targetId); pg = await connect(t.webSocketDebuggerUrl); await pg.send('Runtime.enable', {}, 30000);
      const here = async () => (await pg.send('Runtime.evaluate', { expression: 'location.href', returnByValue: true }).catch(() => ({ result: {} }))).result.value || '';
      for (let k = 0; k < 40; k++) { const u = await here(); if (/logistics\.amazon\.com\/fleet-management/.test(u) || /signin|\/ap\/|login/i.test(u)) break; await sleep(300); }
      const href = await here();
      if (!/^https:\/\/logistics\.amazon\.com\/fleet-management/.test(href)) { res.signedOut = href.split('?')[0]; return res; }
      const r = await pg.send('Runtime.evaluate', { expression: `(${FLEET_FN})(${first})`, awaitPromise: true, returnByValue: true, timeout: 90000 });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 200));
      const o = r.result.value; res.dash[st] = parseDashText(o.text);
      if (first) {
        if (o.status !== 200 || !o.vehicles) throw new Error('the vehicle list request returned ' + o.status);
        if (o.continuationKey) throw new Error('the vehicle list has a second page (not read), so the counts would be short');
        res.rows = fleetRows(o.vehicles); first = false;
      }
    } finally { try { if (pg) pg.close(); } catch (e) {} try { await br.send('Target.closeTarget', { targetId }, 10000); } catch (e) {} OPEN_TABS.delete(targetId); }
  }
  STATIONS.forEach((st) => fleetChecks(st, res.rows, res.dash[st]).forEach((n) => res.notes.push(n)));
  return res;
}

/* ROUND 5 (12/14): the two weeks that just ended, for Van Planning's "Last 2 weeks" table. Read-only GETs, nothing clicked:
 *   Cortex  /scheduling/home/api/v2/weekly-summary?serviceAreaId&date  -> per day: Route Target (Okami), Scheduled routes, Completed routes (same API the future weeks use)
 *   Fleet   /fleet-management/api/afs-summary?year&weekNo&serviceAreaId -> that week's EFR (totalAFS = planned + allowance + supplemental), type PLANNED|ADJUSTED, max executed routes
 * Cortex does not keep a Flex-up row for a finished week, so flexUp is left empty (the page says "not captured"). Writes out/past-weeks.json or out/past-error.json; never changes the exit code. --no-past skips it. */
const PAST_FN = `(async (sa, sundays) => {
  const out = [];
  for (const sun of sundays) {
    let r; try { r = await fetch('/scheduling/home/api/v2/weekly-summary?serviceAreaId=' + sa + '&date=' + sun, { credentials: 'include' }); } catch (e) { out.push({ date: sun, error: 'fetch failed' }); continue; }
    if (r.status === 401 || r.status === 403) return { signedOut: r.status };
    if (!r.ok) { out.push({ date: sun, error: 'status ' + r.status }); continue; }
    const d = (await r.json()).data || {}, ds = d.dailySummaries || {}, days = Object.keys(ds).sort();
    const sum = (day, f, primary) => (ds[day] || []).reduce((a, e) => a + ((!primary || e.isPrimaryWorkBlock) ? (e[f] || 0) : 0), 0);
    out.push({ date: d.fromDate || sun, week: d.week, days: days, okami: days.map((x) => sum(x, 'routeTarget')), scheduled: days.map((x) => sum(x, 'scheduledRoutes', true)), completed: days.map((x) => sum(x, 'completedRoutes')) });
  }
  return { weeks: out };
})`;
const AFS_FN = `(async (items) => {
  const out = [];
  for (const it of items) {
    try { const r = await fetch('/fleet-management/api/afs-summary?year=' + it.year + '&weekNo=' + it.weekNo + '&serviceAreaId=' + it.sa, { credentials: 'include' });
      if (r.status === 401 || r.status === 403) return { signedOut: r.status };
      if (!r.ok) { out.push({ key: it.key, error: 'status ' + r.status }); continue; }
      const c = (await r.json()).CARGO_VAN || {}, p = c.plannedAFSSummary || {}, a = c.allowanceAFSSummary || {}, u = c.supplementalAFSSummary || {};
      out.push({ key: it.key, efr: c.totalAFS, efrBase: p.plannedAFS, allowance: a.allowanceAFS, supplemental: u.supplementalAFS, efrType: c.type, maxExecuted: u.maxWeeklyExecutedRoutes });
    } catch (e) { out.push({ key: it.key, error: 'fetch failed' }); }
  }
  return { rows: out };
})`;
/* Sundays of the n weeks that ended before `now` (oldest first) and their Amazon week number/year (W1 holds the year's first Thursday). Pure, exported. */
function pastSundays(now, n) {
  const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - d.getDay());
  const out = [], pad = (x) => String(x).padStart(2, '0');
  for (let k = n; k >= 1; k--) {
    const s = new Date(d.getTime()); s.setDate(s.getDate() - 7 * k);
    const thu = new Date(s.getTime()); thu.setDate(thu.getDate() + 4);
    const jan1 = new Date(thu.getFullYear(), 0, 1, 12), ft = new Date(jan1.getTime()); ft.setDate(1 + ((4 - jan1.getDay() + 7) % 7));
    const w1 = new Date(ft.getTime()); w1.setDate(w1.getDate() - w1.getDay());
    out.push({ date: s.getFullYear() + '-' + pad(s.getMonth() + 1) + '-' + pad(s.getDate()), year: thu.getFullYear(), weekNo: Math.round((s - w1) / (7 * 864e5)) + 1 });
  }
  return out;
}
async function pullPast(br, port) {
  const res = { capturedAt: new Date().toISOString(), weeks: [], notes: [] }, sun = pastSundays(new Date(), 2);
  const open = async (url, wait) => { const { targetId } = await br.send('Target.createTarget', { url }, 30000); OPEN_TABS.add(targetId); const t = (await targets(port)).find((x) => x.id === targetId); const pg = await connect(t.webSocketDebuggerUrl); await pg.send('Runtime.enable', {}, 30000); await sleep(wait); return { pg, targetId }; };
  const ev = async (pg, expr) => { const r = await pg.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 90000 }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 200)); return r.result.value; };
  const close = async (h) => { try { h.pg.close(); } catch (e) {} try { await br.send('Target.closeTarget', { targetId: h.targetId }, 10000); } catch (e) {} OPEN_TABS.delete(h.targetId); };
  const cortex = {};
  for (const st of STATIONS) {
    const h = await open('https://logistics.amazon.com/scheduling/planning?serviceAreaId=' + IDS[st], 6000);
    try {
      const href = await ev(h.pg, 'location.href'); if (!/^https:\/\/logistics\.amazon\.com\/scheduling\/planning/.test(href)) { res.signedOut = href.split('?')[0]; return res; }
      const r = await ev(h.pg, `(${PAST_FN})(${JSON.stringify(IDS[st])}, ${JSON.stringify(sun.map((x) => x.date))})`);
      if (r.signedOut) { res.signedOut = 'Cortex ' + r.signedOut; return res; }
      cortex[st] = r.weeks;
    } finally { await close(h); }
  }
  const h = await open('https://logistics.amazon.com/fleet-management/?station=' + STATIONS[0] + '#dashboard', 15000), items = [];
  try {
    const href = await ev(h.pg, 'location.href'); if (!/^https:\/\/logistics\.amazon\.com\/fleet-management/.test(href)) { res.signedOut = href.split('?')[0]; return res; }
    STATIONS.forEach((st) => sun.forEach((w) => items.push({ key: st + '|' + w.date, sa: IDS[st], year: w.year, weekNo: w.weekNo })));
    const r = await ev(h.pg, `(${AFS_FN})(${JSON.stringify(items)})`);
    if (r.signedOut) { res.signedOut = 'Fleet ' + r.signedOut; return res; }
    const efr = {}; r.rows.forEach((x) => { efr[x.key] = x; });
    STATIONS.forEach((st) => sun.forEach((w) => {
      const c = ((cortex[st] || []).find((x) => x.date === w.date)) || {}, e = efr[st + '|' + w.date] || {};
      if (c.error || !c.okami) { res.notes.push(st + ' ' + w.date + ': Cortex weekly summary not read' + (c.error ? ' (' + c.error + ')' : '')); return; }
      if (e.error || e.efr == null) res.notes.push(st + ' ' + w.date + ': EFR not read' + (e.error ? ' (' + e.error + ')' : ''));
      res.weeks.push({ station: st, weekOf: w.date, okami: c.okami, flexUp: [], scheduled: c.scheduled, completed: c.completed, efr: e.efr == null ? null : e.efr, efrBase: e.efrBase == null ? null : e.efrBase, allowance: e.allowance == null ? null : e.allowance, supplemental: e.supplemental == null ? null : e.supplemental, efrType: e.efrType || '', maxExecuted: e.maxExecuted == null ? null : e.maxExecuted });
    }));
  } finally { await close(h); }
  return res;
}
module.exports = { merge, isPublished, publishedCount, parseDashText, fleetRows, fleetChecks, pastSundays, pullPast, firstSundayIso, PAGE_FN, DOM_FN, FLEET_FN, PAST_FN, AFS_FN, IDS };

async function main() {
  const found = await ports();
  if (!found.length) { console.error('No Chrome DevTools port found on 127.0.0.1:9222-9260'); process.exit(3); }
  const pick = found[0];
  log('using Chrome on port', pick.port, '(' + pick.cortexTabs + ' Cortex tab(s) open)');
  const br = await connect(pick.ws);
  const closeLeftovers = async () => { for (const id of [...OPEN_TABS]) { try { await br.send('Target.closeTarget', { targetId: id }, 10000); } catch (e) {} OPEN_TABS.delete(id); } };
  // overall watchdog: the pull always ends, even if a step ignores its own limit
  const watchdog = setTimeout(async () => { console.error('[pull] WATCHDOG: the pull ran longer than ' + Math.round(LIMITS.total / 1000) + ' s and was stopped'); await closeLeftovers(); process.exit(5); }, LIMITS.total);
  watchdog.unref && watchdog.unref();
  fs.mkdirSync(OUT, { recursive: true });
  const first = firstSundayIso(); let bad = 0;
  for (const st of STATIONS) {
    let res;
    try { res = await withLimit(pullStation(br, pick.port, st, first), LIMITS.station, st + ' route read'); }
    catch (e) { console.error('[pull] ' + st + ' route read failed: ' + String(e.message || e).slice(0, 200)); await closeLeftovers(); bad++; continue; }
    if (res.signedOut) { console.error('SIGNED_OUT: Cortex asked for a sign-in (' + (res.href || '') + ')'); process.exit(4); }
    if (res.stationLabel && !new RegExp(st).test(res.stationLabel)) log('WARNING station label on page is "' + res.stationLabel + '", expected ' + st);
    const keep = publishedCount(res.api);
    const m = merge((res.api || []).slice(0, keep), res.dom);
    if (keep && keep === WEEKS) m.notes.push('Cortex has data through the last week scanned (' + WEEKS + '); raise --weeks to look further');
    if (res.domErr) m.notes.push('page-table check not done: ' + res.domErr);
    else if (USE_DOM && (!res.dom || res.dom.length < keep || res.dom.some((x) => x.error))) m.notes.push('page-table (flex-up) check covered only ' + ((res.dom || []).filter((x) => x.labels).length) + ' of ' + keep + ' weeks');
    const file = { station: st, serviceAreaId: IDS[st], capturedAt: new Date().toISOString(), source: 'weekly-summary API + page table check', weeksScanned: WEEKS, weeksPublished: keep, weeks: m.weeks, notes: m.notes };
    if (DUMP) fs.writeFileSync(path.join(OUT, `cortex-dump-${st}.json`), JSON.stringify({ api: res.api, dom: res.dom }, null, 1));
    fs.writeFileSync(path.join(OUT, `cortex-routes-${st}.json`), JSON.stringify(file, null, 1));
    console.log(st + ' (' + keep + ' published of ' + WEEKS + ' scanned): ' + m.weeks.map((w) => `${w.date.slice(5)} ${w.target}/${w.scheduled == null ? '-' : w.scheduled}${w.flexUp != null ? '+flex' + w.flexUp : ''}${w.domCheck === false ? '!' : ''}`).join('  '));
    m.notes.forEach((n) => console.log('  note: ' + n));
    if (!keep || m.weeks.some((w) => w.error)) bad++;
  }
  if (FLEET_ON) {   // ROUND 4: never affects the route pull's exit code
    const ff = path.join(OUT, 'fleet-vehicles.json'), fe = path.join(OUT, 'fleet-error.json');
    try { fs.rmSync(ff, { force: true }); fs.rmSync(fe, { force: true }); } catch (e) {}
    try {
      const f = await withLimit(pullFleet(br, pick.port), LIMITS.fleet, 'Fleet dashboard read');
      if (f.signedOut) { fs.writeFileSync(fe, JSON.stringify({ capturedAt: f.capturedAt, error: 'the Fleet dashboard asked for a sign-in (' + f.signedOut + ')' })); log('FLEET: signed out at', f.signedOut); }
      else { fs.writeFileSync(ff, JSON.stringify(f)); console.log('fleet: ' + STATIONS.map((st) => st + ' ' + f.rows.filter((r) => r.stationCode === st).length + ' vans').join(', ') + (f.notes.length ? ' · ' + f.notes.length + ' note(s)' : '')); f.notes.forEach((n) => console.log('  fleet note: ' + n)); }
    } catch (e) { const msg = String(e.message || e).slice(0, 200); try { fs.writeFileSync(fe, JSON.stringify({ capturedAt: new Date().toISOString(), error: msg })); } catch (x) {} log('FLEET failed (routes unaffected):', msg); await closeLeftovers(); }
  }
  if (PAST_ON) {   // ROUND 5: never affects the route pull's exit code
    const pf = path.join(OUT, 'past-weeks.json'), pe = path.join(OUT, 'past-error.json');
    try { fs.rmSync(pf, { force: true }); fs.rmSync(pe, { force: true }); } catch (e) {}
    try {
      const f = await withLimit(pullPast(br, pick.port), LIMITS.past, 'past-weeks read');
      if (f.signedOut) { fs.writeFileSync(pe, JSON.stringify({ capturedAt: f.capturedAt, error: 'asked for a sign-in (' + f.signedOut + ')' })); log('PAST: signed out at', f.signedOut); }
      else { fs.writeFileSync(pf, JSON.stringify(f)); console.log('past weeks: ' + f.weeks.map((w) => w.station + ' ' + w.weekOf.slice(5) + ' EFR ' + w.efr).join(', ') + (f.notes.length ? ' · ' + f.notes.length + ' note(s)' : '')); f.notes.forEach((n) => console.log('  past note: ' + n)); }
    } catch (e) { const msg = String(e.message || e).slice(0, 200); try { fs.writeFileSync(pe, JSON.stringify({ capturedAt: new Date().toISOString(), error: msg })); } catch (x) {} log('PAST failed (routes unaffected):', msg); await closeLeftovers(); }
  }
  await closeLeftovers();
  try { br.close(); } catch (e) {}
  process.exit(bad ? 5 : 0);
}
if (require.main === module) main().catch((e) => { console.error('pull failed:', e.message || e); process.exit(5); });
