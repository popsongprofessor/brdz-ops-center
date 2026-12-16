/* ============================================================
   Page scripts Lucy runs in her signed-in Cortex tab (logistics.amazon.com). READ-ONLY.
   Cortex route APIs are signed: never call them. We only watch the page's own responses.
   Usage (browser run):
     1. navigate to ROUTES_URL(station, day) and IMMEDIATELY run HOOK (same action sequence).
     2. poll READ until routes.length is stable twice >= 60 s apart (routes load gradually from ~8:35 local).
     3. On-road mode: open each route's detail view (Cortex fetches route-details for it) and keep polling READ.
     4. DISCOVER lists the URLs seen (no bodies) so a live run can find a driver-location endpoint.
     5. CLEANUP deletes the page variables. Never click Save/Assign/Unassign or anything that changes Cortex.
   ============================================================ */
const COMPANY_ID = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
const ROUTES_URL = (st, day) => `https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${day}&serviceAreaId=${SA[st]}`;

const HOOK = `(() => {
  if (window.__lrCap) return 'already hooked';
  const cap = window.__lrCap = { routes: {}, drivers: {}, details: {}, positions: {}, urls: {}, n: 0 };
  const CO = ${JSON.stringify(COMPANY_ID)};
  const walk = (o, f, d) => { if (!o || typeof o !== 'object' || d > 8) return; f(o); for (const k in o) walk(o[k], f, (d || 0) + 1); };
  const take = (url, j) => {
    const u = String(url); cap.urls[u.split('?')[0]] = (cap.urls[u.split('?')[0]] || 0) + 1; cap.n++;
    if (/route-summaries/.test(u)) walk(j, o => {
      if (o.routeId && o.routeCode && o.routeDuration != null && (!o.companyId || o.companyId === CO)) {
        const t = o.transporters || [];
        cap.routes[o.routeCode] = { routeId: o.routeId, routeCode: o.routeCode, serviceTypeName: o.serviceTypeName || '',
          routeDuration: o.routeDuration, lat: o.centroid && o.centroid.latitude, lng: o.centroid && o.centroid.longitude,
          transporterIds: t.map(x => x.transporterId).filter(Boolean), progressStatus: o.progressStatus || null,
          blockMin: (t[0] && t[0].blockDurationInMinutes) || null, plannedDepartureTime: o.plannedDepartureTime || null };
      }
      if (o.transporterId && (o.firstName || o.lastName)) cap.drivers[o.transporterId] = [o.firstName, o.lastName].filter(Boolean).join(' ');
    });
    if (/route-details/.test(u)) walk(j, o => {
      const d = o.rmsRouteDetails || (o.stops && o.plannedRtsTime !== undefined ? o : null); if (!d || !d.stops) return;
      const code = d.routeCode || (Object.values(cap.routes).find(r => r.routeId === d.routeId) || {}).routeCode; if (!code) return;
      cap.details[code] = { plannedDepartureTime: d.plannedDepartureTime, plannedRtsTime: d.plannedRtsTime, routeStatus: d.routeStatus,
        stops: d.stops.map(s => { const tk = s.tasks || []; const g = s.location || s.address || s.geocode || {};
          return { seq: s.sequenceNumber, drop: tk.length ? tk.some(t => /DROP_OFF/.test(t.type || t.taskType || t)) : true,
            status: s.status || (tk[0] && tk[0].status), pe: s.plannedEndTime || s.plannedStartTime, ae: s.actualEndTime || null, tid: s.transporterId || ((tk.find(t => t && t.transporterId) || {}).transporterId) || null,   rc: s.routeCode || null,   /* Dec 13 2026: per-stop driver (rescues + wrong-route swaps) + the stop's own route code (rescuer rule) */
            lat: g.latitude != null ? g.latitude : g.lat, lng: g.longitude != null ? g.longitude : g.lng }; }) };
    });
    // candidate live-position payloads (endpoint unconfirmed; see LIVE-CHECKS.md)
    if (/location|position|tracking|transporter-status/i.test(u)) walk(j, o => {
      const id = o.transporterId || o.driverId; const la = o.latitude != null ? o.latitude : o.lat, ln = o.longitude != null ? o.longitude : o.lng;
      if (id && la != null && ln != null) cap.positions[id] = { lat: la, lng: ln, at: o.timestamp || o.lastUpdated || o.time || null };
    });
  };
  const of = window.fetch;
  window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
  const oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
  return 'hooked';
})()`;

// returns the capture as JSON text (drivers are names, allowed by Clifford for this private tool)
const READ = `JSON.stringify((() => { const c = window.__lrCap || {}; return { routes: Object.values(c.routes || {}), drivers: c.drivers || {}, details: c.details || {}, positions: c.positions || {}, responses: c.n || 0 }; })())`;
const DISCOVER = `JSON.stringify(Object.entries((window.__lrCap || {}).urls || {}).map(([u, n]) => u + ' x' + n))`;
const CLEANUP = `(() => { delete window.__lrCap; return 'clean'; })()`;

module.exports = { COMPANY_ID, SA, ROUTES_URL, HOOK, READ, DISCOVER, CLEANUP };
