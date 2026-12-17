'use strict';
// Shared Cortex helpers for jobs that only need the route list and same-origin GETs (Morning Count, VTO, ...).
// READ-ONLY. The route list comes from the page's own route-summaries response (the collector never calls signed route APIs);
// other data comes from plain same-origin GETs with the signed-in cookie, the same requests the Cortex pages make.
const { COMPANY_ID, STATIONS, routesUrl } = require('./config');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Installed before the page's code runs: keeps BRDZ route summaries (no names).
const ROUTES_HOOK = `(() => {
  if (window.__brdzRoutes) return; const R = window.__brdzRoutes = { routes: {}, hits: 0 };
  const CO = ${JSON.stringify(COMPANY_ID)};
  const walk = (o, f, d) => { if (!o || typeof o !== 'object' || d > 8) return; f(o); for (const k in o) walk(o[k], f, (d || 0) + 1); };
  const take = (u, j) => { if (!/route-summaries/.test(String(u))) return; R.hits++;
    walk(j, o => { if (o.routeId && o.routeCode && (o.routeDuration != null || o.centroid) && (!o.companyId || o.companyId === CO)) {
      const c = o.centroid || {}, lat = Number(c.latitude), lng = Number(c.longitude);
      R.routes[o.routeCode] = { routeCode: String(o.routeCode), serviceTypeName: o.serviceTypeName || '', progressStatus: o.progressStatus || null,
        plannedDepartureTime: o.plannedDepartureTime || null, drivers: (o.transporters || []).filter(t => t && t.transporterId).length,
        lat: isFinite(lat) && c.latitude != null ? lat : null, lng: isFinite(lng) && c.longitude != null ? lng : null }; } }); };
  const of = window.fetch; window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
  const oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
})();`;

// Opens the station's routes page and waits until the route count has been stable for stableMs.
// Returns { ok, tab, routes, reason }. The caller closes the tab.
async function openRoutes(browser, st, day, { stableMs = 15000, maxMs = 90000, pollMs = 1000, origin } = {}) {
  let url = routesUrl(st, day); if (origin) url = url.replace('https://logistics.amazon.com', origin);
  const tab = await browser.openTab({ initScript: ROUTES_HOOK });
  await tab.goto(url);
  const t0 = Date.now(); let n = -1, since = Date.now(), reloaded = false;
  for (;;) {
    await sleep(pollMs);
    if (tab.signInWall()) return { ok: false, tab, reason: 'SIGNIN' };
    let s = null; try { s = JSON.parse(await tab.evaluate('JSON.stringify(window.__brdzRoutes ? Object.values(window.__brdzRoutes.routes) : null)')); } catch (e) {}
    const k = s ? s.length : 0;
    if (k !== n) { n = k; since = Date.now(); }
    if (k > 0 && Date.now() - since >= stableMs) return { ok: true, tab, routes: s };
    if (!k && !reloaded && Date.now() - t0 > 35000) { reloaded = true; await tab.goto(url); since = Date.now(); continue; }
    if (Date.now() - t0 > maxMs) return k ? { ok: true, tab, routes: s, unstable: true } : { ok: false, tab, reason: 'NOROUTES' };
  }
}

// Same-origin GET inside the signed-in page. Throws 'SIGNIN' when Cortex wants a sign-in.
async function getJson(tab, path) {
  const r = await tab.evaluate(`fetch(${JSON.stringify(path)}, { credentials: 'include', headers: { accept: 'application/json' } })
    .then(async r => ({ status: r.status, url: r.url, body: r.ok ? await r.text() : '' })).catch(e => ({ status: 0, error: String(e) }))`);
  if (r.status === 401 || r.status === 403 || /signin|\/ap\//i.test(r.url || '')) throw new Error('SIGNIN');
  if (r.status !== 200) throw new Error(`HTTP ${r.status} on ${path.split('?')[0]}`);
  return JSON.parse(r.body);
}

const rosterPath = (st, from, to) => `/schedulingV2/home/api/v4/rosters?fromDate=${from}&serviceAreaId=${STATIONS[st].sa}&toDate=${to || from}`;

module.exports = { ROUTES_HOOK, openRoutes, getJson, rosterPath };
