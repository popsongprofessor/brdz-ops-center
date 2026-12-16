/* ============================================================
   BRDZ Late RTS: ON-THE-ROAD capture (mode=live). Paste into the DevTools Console of the signed-in Cortex tab. READ-ONLY.
   Watches the page's own route-summaries / route-details responses (never calls the signed APIs itself).
   Opens each CX route's detail view from inside the app (history.pushState + popstate, the method used before),
   in the background, one route at a time, CX routes only (TX routes are left out of Late RTS).
   Downloads lrts-<STATION>-live.json (Blob) when done. Saves progress in sessionStorage (keyed by run id), so if the page reloads,
   paste this file again right away and it continues with the routes still missing.
   Console commands:  __lrLiveStatus()   __lrLiveDownload()   __lrLiveRetry()   __lrLiveStop()   __lrLiveCleanup()
   Never click Save, Assign, Unassign or Edit.
   ============================================================ */
(() => {
  'use strict';
  const COMPANY_ID = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
  const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
  const url0 = new URL(location.href);
  const saParam = url0.searchParams.get('serviceAreaId');
  const STATION = Object.keys(SA).find(k => SA[k] === saParam) || (window.__lrLiveStation || null);
  if (!STATION) { console.warn('LRTS: this is not a DII5/DII4 Cortex routes page. Open the routes URL from the brief first.'); return 'wrong page'; }
  window.__lrLiveStation = STATION;
  // Progress is kept in sessionStorage only for THIS run (run id stamped in by onroad-prep.js), so an accidental reload mid-run continues,
  // but the next run never restores an earlier run's capture (which would republish old data with the old capture time).
  const RUN_ID = '__LRTS_RUN_ID__';
  const RUN_KEY = /^\d{4}-\d\d-\d\d-\d{4}$/.test(RUN_ID) ? RUN_ID : 'norun';
  const STORE = '__lrtsLiveCap_' + STATION + '_' + RUN_KEY;
  try {   // drop saved progress from other runs (and the old un-keyed store)
    for (let i = sessionStorage.length - 1; i >= 0; i--) { const k = sessionStorage.key(i); if (k && k.indexOf('__lrtsLiveCap_' + STATION) === 0 && k !== STORE) sessionStorage.removeItem(k); }
  } catch (e) {}
  const FILENAME = 'lrts-' + STATION + '-live.json';
  const LIST_PATH = '/operations/execution/dv/routes';
  const DAY = url0.searchParams.get('selectedDay') || new Intl.DateTimeFormat('en-CA', { timeZone: STATION === 'DII4' ? 'America/Chicago' : 'America/New_York' }).format(new Date());
  const log = (...a) => console.log('LRTS ' + STATION + ':', ...a);

  // ---------- capture store (persisted) ----------
  let saved = null; try { saved = JSON.parse(sessionStorage.getItem(STORE) || 'null'); } catch (e) {}
  if (window.__lrCap && window.__lrCapRunKey !== STORE) { window.__lrCap = null; }   // in-memory progress from another run: ignore it
  const cap = window.__lrCap = window.__lrCap || saved || { routes: {}, drivers: {}, details: {}, positions: {}, urls: {}, n: 0, tried: {}, phones: {}, phonePaths: {}, tphones: {} };
  window.__lrCapRunKey = STORE;
  cap.tried = cap.tried || {};
  cap.slow = cap.slow || {};   // Dec 14 2026: routes whose details did not load within ROUTE_CAP_MS (onroad-post carries them from the previous update, marked stale)
  const persist = () => { try { sessionStorage.setItem(STORE, JSON.stringify({ routes: cap.routes, drivers: cap.drivers, details: cap.details, positions: cap.positions, urls: cap.urls, n: cap.n, tried: cap.tried, slow: cap.slow, phones: cap.phones, phonePaths: cap.phonePaths, tphones: cap.tphones })); } catch (e) {} };

  // ---------- route-assigned phone (Cortex route page -> Contact -> Current device), Dec 11 2026 ----------
  // Looks for phone-like values in the page's OWN responses and keeps one only when (a) its field path/labels say device/work/route/assigned and NOT personal/associate/emergency/home/..., and
  // (b) it can be tied to ONE route (an ancestor object carries that routeId/routeCode, or the request URL contains that route's id). Never calls any API itself.
  // Phones go ONLY to window.__lrLivePhones() (the CDP driver writes lrts-phones-<ST>.json, deleted by onroad-cleanup.sh), never into the live capture JSON/sheet/history.
  // cap.phonePaths = field PATHS (no values) of every phone-like value seen, with accepted/rejected/unattributed, so the exact Cortex field can be confirmed from a run log.
  const PHONE_RE = /^\+?1?[\s().-]*\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}(\s*(x|ext\.?)\s*\d+)?$/i;
  const GOOD_PATH = /device|work|assigned|route.?phone/i, BAD_PATH = /personal|associate|emergency|home|alternate|secondary|email|company|station|support|dispatch|dsp/i;
  const LABEL_KEYS = /^(type|label|kind|category|name|role|usage|title)$/i;
  const redact = p => p.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>').replace(/\d{3,}/g, '<n>');
  const routeByCode = c => (c && cap.routes[c]) ? c : null;
  const routeById = id => { if (!id) return null; const r = Object.values(cap.routes).find(x => x.routeId === id); return r ? r.routeCode : null; };
  // Dec 12 2026 (Clifford): a MULTI-DRIVER / rescued route lists several transporters, each with their OWN workPhoneNumber, so the route-level pick below turns "ambiguous" and nobody on it could be texted.
  // The phone sits on the transporter object itself, so ALSO record it per driver: cap.tphones[transporterId][phone] = {path, deviceLabel, route, name}. The same BAD_PATH / GOOD_PATH / route-attribution rules apply
  // (a phone is only taken per driver when it would also have been accepted for the route), and only the transporter object that directly holds the phone (or its direct parent) names the driver.
  const idOf = o => (typeof o.transporterId === 'string' && o.transporterId) ? o.transporterId : null;
  const nameOf = o => { const f = o.firstName || o.driverFirstName, l = o.lastName || o.driverLastName; const n = (f || l) ? [f, l].filter(x => typeof x === 'string' && x).join(' ') : (o.driverName || o.transporterName || o.daName || ''); return typeof n === 'string' ? n.slice(0, 80) : ''; };
  const normName = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/[\s'-]+/g, ' ').trim();
  const nameKeys = n => { const w = normName(n).split(' ').filter(Boolean); if (!w.length) return []; const ks = [w.join(' ')]; if (w.length > 2) ks.push(w[0] + ' ' + w[w.length - 1]); return ks; };
  const scanPhones = (url, j) => {
    cap.phones = cap.phones || {}; cap.phonePaths = cap.phonePaths || {}; cap.tphones = cap.tphones || {};
    let u = String(url); try { u = decodeURIComponent(u); } catch (e) {}
    const urlRoutes = Object.values(cap.routes).filter(r => r.routeId && u.indexOf(r.routeId) >= 0).map(r => r.routeCode);
    const mark = (p, tag) => { const k = redact(p) + ' [' + tag + ']'; cap.phonePaths[k] = (cap.phonePaths[k] || 0) + 1; };
    const visit = (o, p, ctx, d, ptid) => {
      if (!o || typeof o !== 'object' || d > 9) return;
      if (!Array.isArray(o)) {
        const here = routeByCode(o.routeCode) || routeById(typeof o.routeId === 'string' ? o.routeId : null) || ctx;
        const labels = Object.keys(o).filter(k => typeof o[k] === 'string' && LABEL_KEYS.test(k) && o[k].length < 40).map(k => o[k]).join(' ');
        const own = idOf(o), tid = own || (ptid && ptid.id) || null, tname = own ? nameOf(o) : ((ptid && ptid.name) || nameOf(o));
        for (const k in o) {
          const v = o[k]; if (typeof v !== 'string' || !PHONE_RE.test(v.trim())) continue;
          const path = p + '.' + k, near = (p.split('.').pop() + '.' + k + ' ' + labels), cls = near;   // GOOD only from the field, its parent key and sibling labels (never the whole path: '/route-summaries/...' must not qualify a transporter's personal phone)
          if (!GOOD_PATH.test(near) || BAD_PATH.test(path + ' ' + labels)) { mark(path, 'rejected'); continue; }
          const rc = here || (urlRoutes.length === 1 ? urlRoutes[0] : null);
          if (!rc) { mark(path, 'unattributed'); continue; }
          mark(path, 'accepted'); const c = cap.phones[rc] = cap.phones[rc] || {};
          const dl = /current.?device/i.test(cls);
          c[v.trim()] = { path: redact(path), deviceLabel: dl };
          if (tid) { mark(path, 'by-transporter'); const t = cap.tphones[tid] = cap.tphones[tid] || {}; t[v.trim()] = { path: redact(path), deviceLabel: dl, route: rc, name: tname || '' }; }
          else mark(path, 'no-transporter-id');
        }
        const pass = own ? { id: own, name: nameOf(o) } : null;
        for (const k in o) visit(o[k], p + '.' + k, here, d + 1, pass);
      } else o.forEach(x => visit(x, p + '[]', ctx, d + 1, ptid));
    };
    visit(j, '', null, 0, null);
  };
  // one phone per route: a single distinct value, or (if several) exactly one that sits under a "current device" label; anything else is ambiguous and NOT used
  const normD = v => String(v).replace(/\D/g, '').replace(/^1(\d{10})$/, '$1');
  const uniq = a => Array.from(new Set(a));
  const pickPhones = () => {
    const out = {}, ambiguous = [];
    Object.keys(cap.phones || {}).forEach(code => {
      const vals = Object.keys(cap.phones[code]); if (!vals.length) return;
      let use = uniq(vals.map(normD)).length === 1 ? [vals[0]] : vals.filter(v => cap.phones[code][v].deviceLabel);   // the same number written two ways is ONE phone
      const digits = uniq(use.map(normD));
      if (digits.length === 1) out[code] = { to: use[0], path: cap.phones[code][use[0]].path }; else ambiguous.push(code);
    });
    // Per driver (Dec 12 2026): every transporter that carries its OWN route phone resolves cleanly, even when the route itself is ambiguous (rescue / several drivers).
    //   byRouteTransporter {'CX123:tid': phone}  that driver's phone ON that route (always exact)
    //   byTransporter      {tid: phone}          one phone for the driver across today's routes (left out when the driver shows different phones on different routes); transporterRoute {tid: route} when seen on one route only
    //   byDriver           {normalized name: phone} same thing by name (full name and first+last), only when no two drivers share the name with different phones
    //   routeTids          {route: [tid,...]}    which driver(s) carry the route-level phone in 'phones' (so a consumer never texts the wrong driver with a shared route phone)
    const byTransporter = {}, transporterRoute = {}, byRouteTransporter = {}, byDriver = {}, routeTids = {}, ambiguousTransporters = [], ambiguousDrivers = [], nameOwner = {}, nameBad = {};
    Object.keys(cap.tphones || {}).forEach(tid => {
      const ents = cap.tphones[tid], perRoute = {};
      Object.keys(ents).forEach(v => { const r = ents[v].route || ''; (perRoute[r] = perRoute[r] || []).push(v); });
      const picked = {};
      Object.keys(perRoute).forEach(r => {
        let vals = perRoute[r]; if (vals.length > 1) vals = vals.filter(v => ents[v].deviceLabel);
        if (uniq(vals.map(normD)).length === 1) { picked[r] = vals[0]; byRouteTransporter[r + ':' + tid] = vals[0]; } else ambiguousTransporters.push(r + ':' + tid);
      });
      const rs = Object.keys(picked), ds = uniq(rs.map(r => normD(picked[r])));
      if (ds.length === 1) {
        byTransporter[tid] = picked[rs[0]]; if (rs.length === 1) transporterRoute[tid] = rs[0];
        const nm = cap.drivers[tid] || Object.values(ents).map(e => e.name).filter(Boolean)[0] || '';
        nameKeys(nm).forEach(k => { if (nameOwner[k] && normD(nameOwner[k]) !== ds[0]) nameBad[k] = 1; else nameOwner[k] = picked[rs[0]]; });
      } else if (rs.length > 1) ambiguousTransporters.push(tid);
    });
    Object.keys(nameOwner).forEach(k => { if (nameBad[k]) ambiguousDrivers.push(k); else byDriver[k] = nameOwner[k]; });
    Object.keys(out).forEach(code => { const d = normD(out[code].to), ts = Object.keys(byRouteTransporter).filter(k => k.split(':')[0] === code && normD(byRouteTransporter[k]) === d).map(k => k.split(':')[1]); if (ts.length) routeTids[code] = ts; });
    return { phones: out, ambiguous, byTransporter, transporterRoute, byRouteTransporter, byDriver, routeTids, ambiguousTransporters, ambiguousDrivers };
  };
  const walk = (o, f, d) => { if (!o || typeof o !== 'object' || d > 8) return; f(o); for (const k in o) walk(o[k], f, (d || 0) + 1); };
  const take = (url, j) => {
    const u = String(url); cap.urls[u.split('?')[0]] = (cap.urls[u.split('?')[0]] || 0) + 1; cap.n++;
    if (/route-summaries/.test(u)) walk(j, o => {
      if (o.routeId && o.routeCode && o.routeDuration != null && (!o.companyId || o.companyId === COMPANY_ID)) {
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
      cap.details[code] = { capturedAt: Date.now(), plannedDepartureTime: d.plannedDepartureTime, plannedRtsTime: d.plannedRtsTime, routeStatus: d.routeStatus,
        stops: d.stops.map(s => { const tk = s.tasks || []; const g = s.location || s.address || s.geocode || {};
          return { seq: s.sequenceNumber, drop: tk.length ? tk.some(t => /DROP_OFF/.test(t.type || t.taskType || t)) : true,
            status: s.status || (tk[0] && tk[0].status), pe: s.plannedEndTime || s.plannedStartTime, ae: s.actualEndTime || null, tid: s.transporterId || ((tk.find(t => t && t.transporterId) || {}).transporterId) || null,   rc: s.routeCode || null,   /* Dec 13 2026: per-stop driver (rescues + wrong-route swaps) + the stop's own route code (rescuer rule) */
            pk: (!!(s.customerReturnStopFlag || s.isCustomerReturnStop) || tk.some(t => t && t.customerReturnTaskFlag)) ? Math.max(1, tk.filter(t => t && t.taskType === 'PICK_UP' && (t.customerReturnTaskFlag || !tk.some(x => x && x.customerReturnTaskFlag))).length) : 0,
            pkgs: tk.length ? tk.filter(t => t && /DROP_OFF/.test(t.type || t.taskType || t)).length : null,   /* Dec 14 2026 (Love Letter, rescue threshold in PACKAGES): one DROP_OFF task = one package (each Cortex task has its own dimensions / weight / containerScannableId); null when the stop lists no tasks -> the page falls back to stops */
            hub: (!!(s.firstLegStopFlag || s.deliverToHubStopFlag) || tk.some(t => t && (t.firstLegTaskFlag || t.deliverToHubTaskFlag))) ? 1 : 0,   /* Dec 14 2026 (Love Letter): pickup task count / hub flag, same rule as pickup-cdf-reminder capture-sniffer.js */
            lat: g.latitude != null ? g.latitude : g.lat, lng: g.longitude != null ? g.longitude : g.lng }; }) };
    });
    if (/location|position|tracking|transporter-status/i.test(u)) walk(j, o => {
      const id = o.transporterId || o.driverId; const la = o.latitude != null ? o.latitude : o.lat, ln = o.longitude != null ? o.longitude : o.lng;
      if (id && la != null && ln != null) cap.positions[id] = { lat: la, lng: ln, at: o.timestamp || o.lastUpdated || o.time || null };
    });
    try { scanPhones(url, j); } catch (e) {}
    persist();
  };

  // ---------- hook (once per page load) ----------
  if (!window.__lrLiveHooked) {
    window.__lrLiveHooked = true;
    const of = window.fetch;
    window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
    const oo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
    try { if (window.__brdzTap && window.__brdzTap.byUrl) Object.keys(window.__brdzTap.byUrl).forEach(u => take(u, window.__brdzTap.byUrl[u])); } catch (e) {}   // optional extension tap: responses seen before this script ran
    log('hook installed' + (saved ? ' (restored this run\'s earlier progress from sessionStorage, run ' + RUN_KEY + ')' : ' (fresh capture, run ' + RUN_KEY + ')'));
  } else log('hook already installed on this page');

  // ---------- helpers ----------
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Dec 14 2026 (slow Cortex, run 2026-12-14-0867: route-details p90 29 s, max 48 s; healthy runs max ~5 s): every route gets at most ROUTE_CAP_MS
  // (default 20 s, about 4x the slowest healthy response) from its first navigation. A route over the limit is skipped and listed in captureMeta.slowRoutes;
  // a response that still arrives later is kept by the hook. window.__lrRouteCapMs / __lrSettleMs are set by the CDP driver (and by tests).
  const ROUTE_CAP_MS = Math.max(3000, +window.__lrRouteCapMs || 20000);
  const SETTLE_MS = Math.max(50, +window.__lrSettleMs || 8000);
  const isTX = code => /^TX/i.test(code);
  const targets = () => Object.values(cap.routes).filter(r => !isTX(r.routeCode))
    .sort((a, b) => a.routeCode.localeCompare(b.routeCode, 'en', { numeric: true }));
  const q = (extra) => 'provider=ALL_DRIVERS&selectedDay=' + DAY + '&serviceAreaId=' + SA[STATION] + (extra || '');
  const listUrl = () => LIST_PATH + '?' + q();
  const detailUrl = r => LIST_PATH + '/' + encodeURIComponent(r.routeId) + '?' + q(r.transporterIds[0] ? '&transporter=' + encodeURIComponent(r.transporterIds[0]) : '');
  const go = u => { history.pushState(history.state, '', u); window.dispatchEvent(new PopStateEvent('popstate', { state: history.state })); };
  const statusCounts = () => {
    const t = targets(), have = t.filter(r => cap.details[r.routeCode]).map(r => r.routeCode), miss = t.filter(r => !cap.details[r.routeCode]).map(r => r.routeCode);
    return { station: STATION, routes: Object.keys(cap.routes).length, cxTargets: t.length, details: have.length, missing: miss, positions: Object.keys(cap.positions).length, phones: Object.keys(pickPhones().phones).length, running: !!window.__lrLiveRunning, attempts: window.__lrAttempts || 0, slow: miss.filter(c => cap.slow[c]).length };
  };
  function buildOut() {
    return { routes: Object.values(cap.routes), drivers: cap.drivers, details: cap.details, positions: cap.positions, responses: cap.n,
      captureMeta: { station: STATION, mode: 'live', day: DAY, downloadedAt: new Date().toISOString(), routeCapMs: ROUTE_CAP_MS, ...(({ missing, cxTargets, details }) => ({ cxTargets, detailsCaptured: details, missingDetails: missing, slowRoutes: missing.filter(c => cap.slow[c]) }))(statusCounts()) } };
  }
  function download() {
    const out = buildOut();
    // window.__lrNoDownload (set by the scripted CDP driver, onroad-capture.js) = do not save a browser download; the driver reads __lrLiveExport() instead
    if (!window.__lrNoDownload) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
      a.download = FILENAME; a.style.display = 'none';
      (document.body || document.documentElement).appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(a.href); } catch (e) {} }, 2000);
    }
    if (!window.__lrNoDownload) { try { const pj = window.__lrLivePhones(); if (Object.keys(JSON.parse(pj).phones).length || Object.keys(JSON.parse(pj).byTransporter).length) { const b = document.createElement('a'); b.href = URL.createObjectURL(new Blob([pj], { type: 'application/json' })); b.download = 'lrts-phones-' + STATION + '.json'; b.style.display = 'none'; (document.body || document.documentElement).appendChild(b); b.click(); b.remove(); } } catch (e) {} }   // route phones: separate transient file, deleted by onroad-cleanup.sh
    const s = statusCounts();
    log((window.__lrNoDownload ? 'ready (not downloaded) ' : 'downloaded ') + FILENAME + ' (' + out.routes.length + ' routes, details for ' + s.details + '/' + s.cxTargets + ' CX routes' + (s.missing.length ? '; missing: ' + s.missing.join(', ') : '') + ')');
    return FILENAME;
  }
  async function waitFor(fn, maxMs, step) { const end = Date.now() + maxMs; while (Date.now() < end) { if (fn()) return true; await sleep(step || 300); } return !!fn(); }

  // ---------- background loop ----------
  async function run() {
    if (window.__lrLiveRunning) { log('already running'); return; }
    window.__lrLiveRunning = true; window.__lrLiveStopFlag = false;
    try {
      // 1. route list
      let ok = await waitFor(() => Object.keys(cap.routes).length > 0, 45000);
      if (!ok) {
        log('no route list yet; asking the app to reload the list view (in-app navigation)');
        go('/operations/execution/dv'); await sleep(1500); go(listUrl());
        ok = await waitFor(() => Object.keys(cap.routes).length > 0, 45000);
      }
      if (!ok) { log('STILL NO ROUTES after ~90 s. Reload the routes URL and paste this script again right away.'); return; }
      // after a reload with saved progress, the route list is already complete: skip the settle wait and go straight to the missing routes
      if (!(saved && Object.keys(saved.routes || {}).length > 0)) { let last = -1; while (true) { const n = Object.keys(cap.routes).length; await sleep(SETTLE_MS); if (Object.keys(cap.routes).length === n && n === last) break; last = n; } }
      let s = statusCounts();
      log('route list: ' + s.routes + ' routes, ' + s.cxTargets + ' CX to open: ' + targets().map(r => r.routeCode).join(', '));

      // 2. details, one CX route at a time
      const queue = targets().filter(r => !cap.details[r.routeCode]);
      let i = 0, consecutiveMiss = 0;
      // Adaptive wait (Dec 11 2026): Cortex answered route details in 13+ s on Dec 9 afternoon, longer than the old fixed 12 s wait, so every route timed out and was re-requested.
      // The wait is now 2.5x the recent median response time (12 s minimum, 30 s maximum).
      const lats = [], waitMs = () => { if (lats.length < 3) return 12000; const w = lats.slice(-7).sort((x, y) => x - y); return Math.min(30000, Math.max(12000, Math.round(w[Math.floor(w.length / 2)] * 2.5))); };
      for (const r of queue) {
        if (window.__lrLiveStopFlag) { log('stopped by __lrLiveStop()'); break; }
        i++;
        go(listUrl()); await sleep(1500);
        const wMs = Math.min(waitMs(), ROUTE_CAP_MS), t1 = Date.now();
        go(detailUrl(r));
        let got = await waitFor(() => !!cap.details[r.routeCode], wMs);
        const left = () => ROUTE_CAP_MS - (Date.now() - t1);
        if (!got && left() > 3000) { go(listUrl()); await sleep(1500); go(detailUrl(r)); got = await waitFor(() => !!cap.details[r.routeCode], Math.max(0, left())); }
        if (got) { lats.push(Date.now() - t1); delete cap.slow[r.routeCode]; }
        else cap.slow[r.routeCode] = (cap.slow[r.routeCode] || 0) + 1;   // over the per-route limit: move on (stale carry in onroad-post)
        window.__lrAttempts = (window.__lrAttempts || 0) + 1;
        cap.tried[r.routeCode] = (cap.tried[r.routeCode] || 0) + 1; persist();
        consecutiveMiss = got ? 0 : consecutiveMiss + 1;
        s = statusCounts();
        log('[' + i + '/' + queue.length + '] ' + r.routeCode + (got ? ' ok' : ' no details (over the ' + Math.round(ROUTE_CAP_MS / 1000) + ' s limit)') + '  (details ' + s.details + '/' + s.cxTargets + ')');
        if (consecutiveMiss >= 3 && s.details === 0) {
          log('The in-app navigation is not loading route details. Fallback: go back to the route list, click the first CX route in the list to open its detail view, wait 3 s, and watch this console. If "details" starts rising when you click routes, open the remaining CX routes by clicking them one at a time (never Save/Assign/Unassign/Edit), then run __lrLiveDownload().');
          break;
        }
      }
      go(listUrl());
      s = statusCounts();
      if (!window.__lrLiveStopFlag && s.missing.length === 0) { download(); log('DONE. All CX routes captured.'); }
      else log('Loop finished. details ' + s.details + '/' + s.cxTargets + (s.missing.length ? '; missing: ' + s.missing.join(', ') + '. Run __lrLiveRetry() to try the missing ones again, or open them by clicking, then __lrLiveDownload().' : ''));
    } finally { window.__lrLiveRunning = false; }
  }

  window.__lrLiveStatus = () => { const s = statusCounts(); log(JSON.stringify(s)); return s; };
  window.__lrLiveDownload = download;
  window.__lrLiveState = statusCounts;                     // silent status (no console line), for the CDP driver
  window.__lrLiveExport = () => JSON.stringify(buildOut());   // same JSON the download holds, for the CDP driver
  // route-assigned phones for the texting step: SEPARATE from the capture JSON (which goes to the sheet/history). Transient file lrts-phones-<ST>.json, deleted by onroad-cleanup.sh.
  window.__lrLivePhones = () => { const p = pickPhones(); return JSON.stringify({ station: STATION, day: DAY, capturedAt: Date.now(), phones: p.phones, ambiguous: p.ambiguous, byTransporter: p.byTransporter, transporterRoute: p.transporterRoute, byRouteTransporter: p.byRouteTransporter, byDriver: p.byDriver, routeTids: p.routeTids, ambiguousTransporters: p.ambiguousTransporters, ambiguousDrivers: p.ambiguousDrivers, fieldPaths: Object.keys(cap.phonePaths || {}) }); };
  window.__lrLiveStop = () => { window.__lrLiveStopFlag = true; return 'stopping after the current route'; };
  window.__lrLiveRetry = () => { window.__lrLiveStopFlag = false; run(); return 'retrying missing routes in the background'; };
  window.__lrLiveCleanup = () => { try { sessionStorage.removeItem(STORE); } catch (e) {} delete window.__lrCap; return 'clean'; };   // also drops the route phones kept for this run
  run();
  return 'LRTS on-road capture started for ' + STATION + '. Watch for progress lines; the download ' + FILENAME + ' starts automatically when every CX route is captured.';
})();
