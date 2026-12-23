'use strict';
// Cortex reads for HR Job E (termination rationale PDF). READ ONLY: never press Send / coaching buttons, never write.
// Same pages and data Grok's Emeth used (tools/hr-tools/ROBOT.md "Job E"); shapes from the read-only recon on the Mac mini
// (~/brdz-collector/data/recon/cortex-term-shapes*.md). Associates hold phones/emails: only name, transporter id, provider id and
// status are kept, in memory. Pace pages use signed requests, so their data is read from the page's own responses (hook below).
const { COMPANY_ID, STATIONS, CORTEX } = require('../config');
const { getJson } = require('../cortex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const parseRow = r => { if (typeof r !== 'string') return r; try { return JSON.parse(r); } catch (e) { return null; } };

const ASSOC_PAGE = st => `${CORTEX}/workforce?pageId=da_console_associates&station=${st}&companyId=${COMPANY_ID}&tabId=da-console-associates-tab`;
const ASSOC_API = st => `/workforce/api/v1/fetchDSPAssociates?companyId=${COMPANY_ID}&operationalStatuses=ACTIVE,INACTIVE,OFFBOARDED&station=${st}`;
async function associates(browser, st, { origin = CORTEX } = {}) {
  const tab = await browser.openTab();
  try {
    await tab.goto(ASSOC_PAGE(st).replace(CORTEX, origin));
    if (tab.signInWall()) throw new Error('SIGNIN');
    const j = await getJson(tab, ASSOC_API(st));
    const td = (j && j.tableData) || {}, t = td['dsp-associates-table-data'] || Object.values(td)[0] || {};
    return (t.rows || []).map(parseRow).filter(Boolean).map(r => ({ name: String(r.full_name || r.name || '').replace(/\s+/g, ' ').trim(),
      tid: r.transporter_id || '', providerId: r.provider_id || '', status: r.operational_status || '' })).filter(r => r.name);
  } finally { await tab.close(); }
}

// Weekly scorecard rows (one data set, a week range in one call). Returns raw parsed rows; the job picks the driver by transporter id.
const SCORE_PAGE = (st, wk) => `${CORTEX}/performance?pageId=dsp_dashboard_overview&station=${st}&companyId=${COMPANY_ID}&tabId=overview-dsp-weekly-tab&timeFrame=Weekly&to=${wk}`;
const SCORE_API = (ds, st, from, to) => `/performance/api/v1/getData?dataSetId=${ds}&dsp=BRDZ&station=${st}&from=${from}&to=${to}&timeFrame=Weekly`;
// ranges: [[fromWeek, toWeek], ...] (blocks of 4 weeks; longer ranges are untested). Opens the page once.
async function scorecard(browser, st, ranges, { origin = CORTEX, dataSet = 'da_dsp_station_weekly_performance' } = {}) {
  const tab = await browser.openTab(), rows = [];
  try {
    await tab.goto(SCORE_PAGE(st, ranges[ranges.length - 1][1]).replace(CORTEX, origin));
    if (tab.signInWall()) throw new Error('SIGNIN');
    for (const [from, to] of ranges) {
      const j = await getJson(tab, SCORE_API(dataSet, st, from, to));
      rows.push(...((((j && j.tableData) || {})[dataSet] || {}).rows || []).map(parseRow).filter(Boolean));
    }
    return rows;
  } finally { await tab.close(); }
}

// Keeps the JSON of the page's own pace responses (summaries, route-summaries, route-details), keyed by kind.
const PACE_HOOK = `(() => {
  if (window.__brdzTerm) return; const T = window.__brdzTerm = { summaries: [], routeSummaries: [], routeDetails: [] };
  const take = (u, j) => { u = String(u);
    if (/\\/api\\/route-details\\//.test(u)) T.routeDetails.push(j);
    else if (/\\/api\\/route-summaries/.test(u)) T.routeSummaries.push(j);
    else if (/\\/api\\/summaries/.test(u)) T.summaries.push(j); };
  const of = window.fetch; window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
  const oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
})();`;
const ITIN_PAGE = (st, d) => `${CORTEX}/operations/execution/itineraries?provider=ALL_DRIVERS&selectedDay=${d}&serviceAreaId=${STATIONS[st].sa}`;
const ROUTES_PAGE = (st, d) => `${CORTEX}/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${d}&serviceAreaId=${STATIONS[st].sa}`;
const DETAIL_PAGE = (st, d, id) => `${CORTEX}/operations/execution/dv/routes/${encodeURIComponent(id)}?provider=ALL_DRIVERS&selectedDay=${d}&serviceAreaId=${STATIONS[st].sa}`;

// Opens url with the hook and waits until window.__brdzTerm[kind] has data (and is stable for stableMs). Returns { tab, data }.
async function captured(browser, url, kind, { origin = CORTEX, maxMs = 45000, stableMs = 3000, pollMs = 500 } = {}) {
  const tab = await browser.openTab({ initScript: PACE_HOOK });
  await tab.goto(url.replace(CORTEX, origin));
  const t0 = Date.now(); let n = -1, since = Date.now();
  for (;;) {
    await sleep(pollMs);
    if (tab.signInWall()) { await tab.close(); throw new Error('SIGNIN'); }
    let k = 0; try { k = await tab.evaluate(`(window.__brdzTerm && window.__brdzTerm.${kind}.length) || 0`); } catch (e) {}
    if (k !== n) { n = k; since = Date.now(); }
    if ((k > 0 && Date.now() - since >= stableMs) || Date.now() - t0 > maxMs) {
      const data = k ? JSON.parse(await tab.evaluate(`JSON.stringify(window.__brdzTerm.${kind})`)) : [];
      return { tab, data };
    }
  }
}
const num = v => { const n = Number(v); return v === null || v === undefined || v === '' || !isFinite(n) ? null : n; };

// One day's per-driver pace cards from summaries' itinerarySummaries[]: [{ tid, rate, routes:[{routeId, routeCode}], done, total }].
// rate = stopCompletionRate (the card's "Avg N stops/hour"). Names and phones in the response are not kept.
function paceCards(responses) {
  const out = [];
  for (const j of responses) for (const it of (j && j.itinerarySummaries) || []) {
    const r = num(it.stopCompletionRate); if (r === null || !it.transporterId) continue;
    const sp = it.stopProgress || {};
    out.push({ tid: it.transporterId, rate: r, done: num(sp.completed), total: num(sp.total),
      routes: (it.routes || []).filter(x => x && x.routeId).map(x => ({ routeId: x.routeId, routeCode: x.routeCode || '' })),
      routeCodes: (it.routeCodes || (it.routes || []).map(x => x && x.routeCode)).filter(Boolean) });
  }
  // a driver can show twice in a day with the same data; keep distinct entries only
  const seen = new Set(); return out.filter(c => { const k = c.tid + '|' + c.routeCodes.join(',') + '|' + c.rate; if (seen.has(k)) return false; seen.add(k); return true; });
}
async function paceDay(browser, st, day, opts = {}) {
  let { tab, data } = await captured(browser, ITIN_PAGE(st, day), 'summaries', opts);
  if (!data.length) { await tab.close(); ({ tab, data } = await captured(browser, ITIN_PAGE(st, day), 'summaries', opts)); }   // reload once
  await tab.close();
  return data.length ? paceCards(data) : null;   // null = day missing (not zero)
}
// The driver's routes that day from the route list (rmsRouteSummaries[]): [{ routeId, routeCode, drivers, rescue }].
// rescue = Cortex recorded a rescue action on the route (rescueActions); a second driver alone is not counted as a rescue.
function driverRoutes(responses, tid) {
  const out = new Map();
  for (const j of responses) for (const o of (j && j.rmsRouteSummaries) || []) {
    const ts = (o.transporters || []).filter(t => t && t.transporterId);
    if (!o.routeId || !ts.some(t => t.transporterId === tid)) continue;
    out.set(o.routeId, { routeId: o.routeId, routeCode: o.routeCode || '', drivers: ts.length,
      rescue: ts.some(t => Array.isArray(t.rescueActions) && t.rescueActions.length) });
  }
  return [...out.values()];
}
async function routesOfDay(browser, st, day, tid, opts = {}) {
  const { tab, data } = await captured(browser, ROUTES_PAGE(st, day), 'routeSummaries', { stableMs: 6000, maxMs: 45000, ...opts });
  await tab.close();
  return driverRoutes(data, tid);
}
// Last drop-off of this driver on the route (rmsRouteDetails.stops[], DROP_OFF tasks): planned vs actual end (epoch ms).
// The driver's own stops only (stop transporterId = driver, or blank on a one-driver route). Behind = actual end of their last
// drop-off minus the latest planned end among their drop-offs.
function lastStop(responses, tid, { oneDriver = true } = {}) {
  const stops = []; for (const j of [].concat(responses)) stops.push(...(((j && j.rmsRouteDetails) || {}).stops || []));
  const actualOf = s => num(s.actualEndTime) !== null ? num(s.actualEndTime)
    : Math.max(...(s.tasks || []).map(t => (num(t && t.actualExecutionTime) || 0) * 1000), 0) || null;
  const mine = stops.filter(s => s && (s.tasks || []).some(t => t && t.taskType === 'DROP_OFF'))
    .filter(s => s.transporterId ? s.transporterId === tid : oneDriver)
    .filter(s => num(s.plannedEndTime) !== null && actualOf(s) !== null);
  if (!mine.length) return null;
  const actual = Math.max(...mine.map(actualOf)), planned = Math.max(...mine.map(s => num(s.plannedEndTime)));
  return { planned, actual, behindMin: Math.round((actual - planned) / 60000), stops: mine.length };
}
async function routeDetail(browser, st, day, routeId, tid, { shotPath, oneDriver = true, ...opts } = {}) {
  const { tab, data } = await captured(browser, DETAIL_PAGE(st, day, routeId), 'routeDetails', opts);
  try {
    const r = lastStop(data, tid, { oneDriver });
    if (r && shotPath && tab.screenshot) { await sleep(2000); await tab.screenshot(shotPath); r.shot = shotPath; }
    return r;
  } finally { await tab.close(); }
}

module.exports = { associates, scorecard, paceDay, routesOfDay, routeDetail, paceCards, driverRoutes, lastStop, PACE_HOOK, parseRow, ASSOC_API, SCORE_API };
