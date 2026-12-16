/* ============================================================
   BRDZ Discord efficiency: MORNING ROUTE PLAN capture (copy of the Late RTS on-road capture, adapted). Records plannedStartTime and plannedEndTime per stop, ALL routes (TX too). Paste into the DevTools Console of the signed-in Cortex tab. READ-ONLY.
   Watches the page's own route-summaries / route-details responses (never calls the signed APIs itself).
   Opens each CX route's detail view from inside the app (history.pushState + popstate, the method used before),
   in the background, one route at a time, CX routes only (TX routes are left out of Late RTS).
   Downloads lrts-<STATION>-live.json (Blob) when done. Saves progress in sessionStorage (keyed by run id), so if the page reloads,
   paste this file again right away and it continues with the routes still missing.
   Console commands:  __rpLiveStatus()   __rpLiveDownload()   __rpLiveRetry()   __rpLiveStop()   __rpLiveCleanup()
   Never click Save, Assign, Unassign or Edit.
   ============================================================ */
(() => {
  'use strict';
  const COMPANY_ID = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
  const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
  const url0 = new URL(location.href);
  const saParam = url0.searchParams.get('serviceAreaId');
  const STATION = Object.keys(SA).find(k => SA[k] === saParam) || (window.__rpLiveStation || null);
  if (!STATION) { console.warn('LRTS: this is not a DII5/DII4 Cortex routes page. Open the routes URL from the brief first.'); return 'wrong page'; }
  window.__rpLiveStation = STATION;
  // Progress is kept in sessionStorage only for THIS run (run id stamped in by onroad-prep.js), so an accidental reload mid-run continues,
  // but the next run never restores an earlier run's capture (which would republish old data with the old capture time).
  const RUN_ID = '__LRTS_RUN_ID__';
  const RUN_KEY = /^\d{4}-\d\d-\d\d-\d{4}$/.test(RUN_ID) ? RUN_ID : 'norun';
  const STORE = '__brdzRouteplanCap_' + STATION + '_' + RUN_KEY;
  try {   // drop saved progress from other runs (and the old un-keyed store)
    for (let i = sessionStorage.length - 1; i >= 0; i--) { const k = sessionStorage.key(i); if (k && k.indexOf('__brdzRouteplanCap_' + STATION) === 0 && k !== STORE) sessionStorage.removeItem(k); }
  } catch (e) {}
  const FILENAME = 'brdz-routeplan-' + STATION + '.json';
  const LIST_PATH = '/operations/execution/dv/routes';
  const DAY = url0.searchParams.get('selectedDay') || new Intl.DateTimeFormat('en-CA', { timeZone: STATION === 'DII4' ? 'America/Chicago' : 'America/New_York' }).format(new Date());
  const log = (...a) => console.log('BRDZ-RP ' + STATION + ':', ...a);

  // ---------- capture store (persisted) ----------
  let saved = null; try { saved = JSON.parse(sessionStorage.getItem(STORE) || 'null'); } catch (e) {}
  if (window.__rpCap && window.__rpCapRunKey !== STORE) { window.__rpCap = null; }   // in-memory progress from another run: ignore it
  const cap = window.__rpCap = window.__rpCap || saved || { routes: {}, drivers: {}, details: {}, positions: {}, urls: {}, n: 0, tried: {} };
  window.__rpCapRunKey = STORE;
  cap.tried = cap.tried || {};
  const persist = () => { try { sessionStorage.setItem(STORE, JSON.stringify({ routes: cap.routes, drivers: cap.drivers, details: cap.details, positions: cap.positions, urls: cap.urls, n: cap.n, tried: cap.tried })); } catch (e) {} };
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
            status: s.status || (tk[0] && tk[0].status), ps: s.plannedStartTime || null, pe: s.plannedEndTime || null, ae: s.actualEndTime || null,
            lat: g.latitude != null ? g.latitude : g.lat, lng: g.longitude != null ? g.longitude : g.lng }; }) };
    });
    if (/location|position|tracking|transporter-status/i.test(u)) walk(j, o => {
      const id = o.transporterId || o.driverId; const la = o.latitude != null ? o.latitude : o.lat, ln = o.longitude != null ? o.longitude : o.lng;
      if (id && la != null && ln != null) cap.positions[id] = { lat: la, lng: ln, at: o.timestamp || o.lastUpdated || o.time || null };
    });
    persist();
  };

  // ---------- hook (once per page load) ----------
  if (!window.__rpLiveHooked) {
    window.__rpLiveHooked = true;
    const of = window.fetch;
    window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
    const oo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
    log('hook installed' + (saved ? ' (restored this run\'s earlier progress from sessionStorage, run ' + RUN_KEY + ')' : ' (fresh capture, run ' + RUN_KEY + ')'));
  } else log('hook already installed on this page');

  // ---------- helpers ----------
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const isTX = code => false;   // route plan covers every BRDZ route
  const targets = () => Object.values(cap.routes).filter(r => !isTX(r.routeCode))
    .sort((a, b) => a.routeCode.localeCompare(b.routeCode, 'en', { numeric: true }));
  const q = (extra) => 'provider=ALL_DRIVERS&selectedDay=' + DAY + '&serviceAreaId=' + SA[STATION] + (extra || '');
  const listUrl = () => LIST_PATH + '?' + q();
  const detailUrl = r => LIST_PATH + '/' + encodeURIComponent(r.routeId) + '?' + q(r.transporterIds[0] ? '&transporter=' + encodeURIComponent(r.transporterIds[0]) : '');
  const go = u => { history.pushState(history.state, '', u); window.dispatchEvent(new PopStateEvent('popstate', { state: history.state })); };
  const statusCounts = () => {
    const t = targets(), have = t.filter(r => cap.details[r.routeCode]).map(r => r.routeCode), miss = t.filter(r => !cap.details[r.routeCode]).map(r => r.routeCode);
    return { station: STATION, routes: Object.keys(cap.routes).length, cxTargets: t.length, details: have.length, missing: miss, positions: Object.keys(cap.positions).length, running: !!window.__rpLiveRunning };
  };
  function download() {
    const out = { routes: Object.values(cap.routes), drivers: cap.drivers, details: cap.details, positions: cap.positions, responses: cap.n,
      captureMeta: { station: STATION, mode: 'routeplan', day: DAY, downloadedAt: new Date().toISOString(), ...(({ missing, cxTargets, details }) => ({ cxTargets, detailsCaptured: details, missingDetails: missing }))(statusCounts()) } };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
    a.download = FILENAME; a.style.display = 'none';
    (document.body || document.documentElement).appendChild(a); a.click(); a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(a.href); } catch (e) {} }, 2000);
    const s = statusCounts();
    log('downloaded ' + FILENAME + ' (' + out.routes.length + ' routes, details for ' + s.details + '/' + s.cxTargets + ' CX routes' + (s.missing.length ? '; missing: ' + s.missing.join(', ') : '') + ')');
    return FILENAME;
  }
  async function waitFor(fn, maxMs, step) { const end = Date.now() + maxMs; while (Date.now() < end) { if (fn()) return true; await sleep(step || 300); } return !!fn(); }

  // ---------- background loop ----------
  async function run() {
    if (window.__rpLiveRunning) { log('already running'); return; }
    window.__rpLiveRunning = true; window.__rpLiveStopFlag = false;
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
      if (!(saved && Object.keys(saved.routes || {}).length > 0)) { let last = -1; while (true) { const n = Object.keys(cap.routes).length; await sleep(8000); if (Object.keys(cap.routes).length === n && n === last) break; last = n; } }
      let s = statusCounts();
      log('route list: ' + s.routes + ' routes, ' + s.cxTargets + ' CX to open: ' + targets().map(r => r.routeCode).join(', '));

      // 2. details, one CX route at a time
      const queue = targets().filter(r => !cap.details[r.routeCode]);
      let i = 0, consecutiveMiss = 0;
      for (const r of queue) {
        if (window.__rpLiveStopFlag) { log('stopped by __rpLiveStop()'); break; }
        i++;
        go(listUrl()); await sleep(1500);
        go(detailUrl(r));
        let got = await waitFor(() => !!cap.details[r.routeCode], 12000);
        if (!got) { go(listUrl()); await sleep(1500); go(detailUrl(r)); got = await waitFor(() => !!cap.details[r.routeCode], 12000); }
        cap.tried[r.routeCode] = (cap.tried[r.routeCode] || 0) + 1; persist();
        consecutiveMiss = got ? 0 : consecutiveMiss + 1;
        s = statusCounts();
        log('[' + i + '/' + queue.length + '] ' + r.routeCode + (got ? ' ok' : ' no details') + '  (details ' + s.details + '/' + s.cxTargets + ')');
        if (consecutiveMiss >= 3 && s.details === 0) {
          log('The in-app navigation is not loading route details. Fallback: go back to the route list, click the first CX route in the list to open its detail view, wait 3 s, and watch this console. If "details" starts rising when you click routes, open the remaining CX routes by clicking them one at a time (never Save/Assign/Unassign/Edit), then run __rpLiveDownload().');
          break;
        }
      }
      go(listUrl());
      s = statusCounts();
      if (!window.__rpLiveStopFlag && s.missing.length === 0) { download(); log('DONE. All CX routes captured.'); }
      else log('Loop finished. details ' + s.details + '/' + s.cxTargets + (s.missing.length ? '; missing: ' + s.missing.join(', ') + '. Run __rpLiveRetry() to try the missing ones again, or open them by clicking, then __rpLiveDownload().' : ''));
    } finally { window.__rpLiveRunning = false; }
  }

  window.__rpLiveStatus = () => { const s = statusCounts(); log(JSON.stringify(s)); return s; };
  window.__rpLiveDownload = download;
  window.__rpLiveStop = () => { window.__rpLiveStopFlag = true; return 'stopping after the current route'; };
  window.__rpLiveRetry = () => { window.__rpLiveStopFlag = false; run(); return 'retrying missing routes in the background'; };
  window.__rpLiveCleanup = () => { try { sessionStorage.removeItem(STORE); } catch (e) {} delete window.__rpCap; return 'clean'; };
  run();
  return 'BRDZ route-plan capture started for ' + STATION + '. Watch for progress lines; the download ' + FILENAME + ' starts automatically when every CX route is captured.';
})();
