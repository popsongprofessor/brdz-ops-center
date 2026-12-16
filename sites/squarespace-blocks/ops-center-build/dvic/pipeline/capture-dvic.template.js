/* ============================================================
   BRDZ DVIC __STATION__ capture (paste into the signed-in Cortex tab). READ-ONLY.
   Hook the page's own XHR/fetch; never call signed route APIs (route-summaries / route-details).
   Fleet inspection APIs are same-origin cookie GETs (same as collectFromCortex / the vehicles collector).

   BROWSER STEPS (__STATION__, __DAY__):
     1. Stay signed in on logistics.amazon.com. Do not click Save, Assign, Unassign or Edit.
     2. Open:
        https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=__DAY__&serviceAreaId=__SA__
     3. The moment the document is up (even if a spinner is still showing), paste this whole file
        into DevTools → Console and press Enter.
     4. Wait. Console should print "DVIC hook installed", then a rising route count, then fleet
        fetch progress, then:  DVIC capture complete: downloaded dvic-__STATION__-capture.json (...)
        and finally return/print "clean".
        Typical wait: 20–90 seconds (15 s of stable route count, then one inspection-stats call
        plus one inspections/{VIN} call per __STATION__ pre-trip van, one at a time).
     5. Success: the browser downloaded dvic-__STATION__-capture.json AND the console ended with "clean".
        Copy that file to this folder as dvic-__STATION__-capture.json.
     6. If routes stay at 0 for ~25 s, the hook missed the first signed request. Reload the same
        URL and paste this file again immediately when the console is ready (or click another day
        and back to Today, with the hook already in place).
     7. If the console says to open Fleet, open:
        https://logistics.amazon.com/fleet-management?navMenuVariant=external
        paste this same file again, and wait for the download + "clean".
        Routes already captured are kept in sessionStorage across that navigation.
   ============================================================ */
(function (root) {
  'use strict';
  var COMPANY_ID = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
  var STATION = '__STATION__';
  var SA = '__SA__';
  var TZ = '__TZ__';
  var FILENAME = 'dvic-__STATION__-capture.json';
  var STORE = '__dvicCap__STATION__';
  var ROUTES_URL = 'https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=__DAY__&serviceAreaId=' + SA;
  var FLEET_URL = 'https://logistics.amazon.com/fleet-management?navMenuVariant=external';
  var STABLE_MS = 15000, MAX_WAIT_MS = 90000, MISS_HINT_MS = 25000;

  function localParts(ms, tz) {
    var f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    var o = {}; f.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return { date: o.year + '-' + o.month + '-' + o.day, y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second };
  }
  function localMidnight(ms, tz) {
    var p = localParts(ms, tz), guess = Date.UTC(p.y, p.m - 1, p.d);
    for (var k = 0; k < 3; k++) {
      var q = localParts(guess, tz);
      var diff = ((q.date === p.date ? 0 : (q.date < p.date ? 1 : -1) * 1440) - (q.h * 60 + q.mi)) * 60000 - q.s * 1000;
      if (!diff) break; guess += diff;
    }
    return guess;
  }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function isPreTrip(type) { return String(type || '') === 'PRE_TRIP_DVIC'; }
  function detailAtStation(d, sa) {
    return !!(d && (d.serviceAreaId === sa || arr(d.serviceAreaIds).indexOf(sa) >= 0));
  }
  // Live (Dec 7 2026): { inspectionsStatList: [{ vehicleIdentifier, inspectionStats: [{ inspectionType, inspectionDetails: [{ serviceAreaId, reporterId }] }] }], providerId }
  // Sample/handoff shape: { data: [{ vehicleIdentifier, inspectionDetails: [{ reportType, serviceAreaId }] }] }
  function statsVehicles(stats) {
    if (!stats) return [];
    if (Array.isArray(stats.inspectionsStatList)) return stats.inspectionsStatList;
    var d = stats.data !== undefined ? stats.data : stats;
    if (Array.isArray(d)) return d;
    if (d && Array.isArray(d.inspectionsStatList)) return d.inspectionsStatList;
    if (d && Array.isArray(d.vehicles)) return d.vehicles;
    if (d && Array.isArray(d.inspectionStats) && d.inspectionStats[0] && (d.inspectionStats[0].vehicleIdentifier || d.inspectionStats[0].vin)) return d.inspectionStats;
    return [];
  }
  function hasPreTripAtStation(v, sa) {
    if (!v) return false;
    if (Array.isArray(v.inspectionStats)) {
      return v.inspectionStats.some(function (s) {
        if (!isPreTrip(s.inspectionType || s.reportType)) return false;
        return arr(s.inspectionDetails).some(function (d) { return detailAtStation(d, sa); });
      });
    }
    return arr(v.inspectionDetails).some(function (d) {
      return d && isPreTrip(d.reportType || d.inspectionType) && detailAtStation(d, sa);
    });
  }
  function nameOf(t) {
    if (!t) return '';
    if (t.firstName || t.lastName) return [t.firstName, t.lastName].filter(Boolean).join(' ');
    return String(t.fullName || t.name || t.transporterName || '').trim();
  }
  function walk(o, f, d) {
    if (!o || typeof o !== 'object' || d > 8) return;
    f(o);
    if (Array.isArray(o)) { o.forEach(function (x) { walk(x, f, (d || 0) + 1); }); return; }
    Object.keys(o).forEach(function (k) { walk(o[k], f, (d || 0) + 1); });
  }
  function isSignedRouteApi(u) { return /route-summaries|route-details/i.test(String(u || '')); }

  function takeRoute(cap, o) {
    if (!(o && o.routeId && o.routeCode && o.routeDuration != null)) return;
    if (o.companyId && o.companyId !== COMPANY_ID) return;
    var t = arr(o.transporters);
    var ids = t.map(function (x) { return x && x.transporterId; }).filter(Boolean);
    cap.routes[o.routeCode] = {
      routeId: String(o.routeId), routeCode: String(o.routeCode),
      companyId: o.companyId || '',
      transporterIds: ids,
      routeDuration: o.routeDuration
    };
    t.forEach(function (x) {
      var n = nameOf(x); if (x && x.transporterId && n) cap.drivers[x.transporterId] = n;
    });
  }
  function takeDriver(cap, o) {
    if (o && o.transporterId && (o.firstName || o.lastName || o.fullName || o.name)) {
      var n = nameOf(o); if (n) cap.drivers[o.transporterId] = n;
    }
  }
  function takeHookedFleet(cap, url, j) {
    var u = String(url);
    if (/inspection-stats/i.test(u) && j && !cap.inspectionStats) cap.inspectionStats = j;
    var m = u.match(/\/inspections\/([^/?#]+)/i);
    if (m) {
      var vin = decodeURIComponent(m[1]);
      if (vin && !cap.inspectionsByVin[vin]) cap.inspectionsByVin[vin] = j;
    }
  }

  function newCap() {
    return { routes: {}, drivers: {}, inspectionStats: null, inspectionsByVin: {}, urls: {}, n: 0, errors: [], hooked: false };
  }
  function loadStore() {
    try { return JSON.parse(sessionStorage.getItem(STORE) || 'null'); } catch (e) { return null; }
  }
  function saveStore(cap) {
    try {
      sessionStorage.setItem(STORE, JSON.stringify({
        routes: cap.routes, drivers: cap.drivers,
        inspectionStats: cap.inspectionStats, inspectionsByVin: cap.inspectionsByVin,
        urls: cap.urls, n: cap.n, errors: cap.errors, savedAt: new Date().toISOString()
      }));
    } catch (e) {}
  }
  function mergeStore(cap) {
    var s = loadStore(); if (!s) return cap;
    Object.keys(s.routes || {}).forEach(function (k) { if (!cap.routes[k]) cap.routes[k] = s.routes[k]; });
    Object.keys(s.drivers || {}).forEach(function (k) { if (!cap.drivers[k]) cap.drivers[k] = s.drivers[k]; });
    if (!cap.inspectionStats && s.inspectionStats) cap.inspectionStats = s.inspectionStats;
    Object.keys(s.inspectionsByVin || {}).forEach(function (k) { if (!cap.inspectionsByVin[k]) cap.inspectionsByVin[k] = s.inspectionsByVin[k]; });
    cap.n += s.n || 0;
    (s.errors || []).forEach(function (e) { cap.errors.push(e); });
    return cap;
  }

  function installHook(cap) {
    if (root.__dvicHooked) { cap.hooked = true; return 'already hooked'; }
    root.__dvicHooked = true;
    cap._fetch = root.fetch;
    cap._xhrOpen = XMLHttpRequest.prototype.open;
    var of = cap._fetch;
    root.fetch = function () {
      var args = arguments;
      return of.apply(this, args).then(function (r) {
        try { var u = r.url; r.clone().json().then(function (j) { ingest(cap, u, j); }).catch(function () {}); } catch (e) {}
        return r;
      });
    };
    var oo = cap._xhrOpen;
    XMLHttpRequest.prototype.open = function (m, u) {
      this.addEventListener('load', function () { try { ingest(cap, u, JSON.parse(this.responseText)); } catch (e) {} });
      return oo.apply(this, arguments);
    };
    cap.hooked = true;
    return 'hooked';
  }
  function ingest(cap, url, j) {
    cap.n++;
    var base = String(url).split('?')[0];
    cap.urls[base] = (cap.urls[base] || 0) + 1;
    if (isSignedRouteApi(url) || /route/i.test(String(url))) {
      walk(j, function (o) { takeRoute(cap, o); takeDriver(cap, o); }, 0);
    }
    takeHookedFleet(cap, url, j);
  }

  function toRoutes(cap) {
    return Object.keys(cap.routes).sort().map(function (code) {
      var r = cap.routes[code], ids = arr(r.transporterIds);
      var names = ids.map(function (id) { return cap.drivers[id] || ''; });
      var driver = names[0] || '';
      var others = names.slice(1).filter(Boolean);
      return { routeCode: r.routeCode, routeId: r.routeId, driver: driver, others: others };
    });
  }

  function keepVins(stats) {
    var out = [];
    statsVehicles(stats).forEach(function (v) {
      var vin = v && (v.vehicleIdentifier || v.vin); if (!vin) return;
      if (hasPreTripAtStation(v, SA)) out.push(String(vin));
    });
    return out;
  }

  function getJson(url) {
    return fetch(url, { credentials: 'include', headers: { accept: 'application/json' } }).then(function (r) {
      if (r.status === 401 || r.status === 403 || /signin|ap\/signin/i.test(r.url)) throw new Error('Cortex sign-in needed');
      if (!r.ok) throw new Error('HTTP ' + r.status + ' on ' + String(url).split('?')[0]);
      if (/signin|ap\/signin/i.test(r.url)) throw new Error('Cortex showed a sign-in page');
      return r.json();
    });
  }

  // Same-origin cookie GETs only. Never used for signed route-summaries / route-details.
  function fetchFleet(cap, now) {
    var start = localMidnight(now, TZ);
    cap.meta = cap.meta || {};
    cap.meta.startTimestamp = start;
    cap.meta.endTimestamp = now;
    function loadStats() {
      if (cap.inspectionStats) return Promise.resolve(cap.inspectionStats);
      return getJson('/fleet-management/api/inspection-stats?startTimestamp=' + start).then(function (j) {
        cap.inspectionStats = j; return j;
      });
    }
    function loadVehicles() {   // GRO-59: Fleet vehicle list (operational status per van), the same GET the Fleet dashboard makes
      if (cap.vehicles) return Promise.resolve(cap.vehicles);
      return getJson('/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING').then(function (j) {
        var l = (j && j.data && Array.isArray(j.data.vehicles)) ? j.data.vehicles : (j && Array.isArray(j.vehicles) ? j.vehicles : []);
        cap.vehicles = l.map(function (v) { var s = v.serviceStation || {}; return { vin: String(v.vin || ''), name: String(v.dspVehicleId || ''), operationalStatus: String(v.operationalStatus || ''), stationCode: String(s.stationCode || '') }; });
        return cap.vehicles;
      }).catch(function (e) { cap.errors.push('vehicles: ' + e.message); cap.vehicles = null; return null; });
    }
    var loadStatsOnly = loadStats; loadStats = function () { return loadVehicles().then(loadStatsOnly); };   // GRO-59: vehicles first, then inspection-stats
    return loadStats().then(function (stats) {
      var vins = keepVins(stats), i = 0;
      function next() {
        if (i >= vins.length) return cap;
        var vin = vins[i++];
        if (cap.inspectionsByVin[vin]) return next();
        log('DVIC fleet: fetching inspections ' + i + '/' + vins.length);
        return getJson('/fleet-management/api/inspections/' + encodeURIComponent(vin) + '?filterList=&startTimestamp=' + start + '&endTimestamp=' + now)
          .then(function (j) { cap.inspectionsByVin[vin] = j; return next(); });
      }
      cap.meta.preTripVinCount = vins.length;
      return next();
    });
  }

  function buildCapture(cap, now, extraMeta) {
    now = now || Date.now();
    var routes = toRoutes(cap);
    routes.forEach(function (r) { var c = cap.routes[r.routeCode]; r.transporterIds = c ? arr(c.transporterIds) : []; });   // GRO-59: Cortex transporter ids per route (person match by id)
    var unassigned = routes.filter(function (r) { return !r.driver; }).length;
    var meta = Object.assign({
      hookResponses: cap.n,
      hookUrls: cap.urls,
      routeCount: routes.length,
      routesUnassigned: unassigned,
      preTripVinCount: cap.meta && cap.meta.preTripVinCount,
      inspectionsFetched: Object.keys(cap.inspectionsByVin).length,
      startTimestamp: cap.meta && cap.meta.startTimestamp,
      endTimestamp: cap.meta && cap.meta.endTimestamp,
      signedRouteApisCalledByScript: false,
      fieldNamesUnverifiedLive: [
        'inspection-stats live: inspectionsStatList[].vehicleIdentifier, inspectionStats[].inspectionType, inspectionDetails[].serviceAreaId (reporterId is not a name)',
        'inspections/{VIN} live (Dec 7): data[].reportType, startDate, endDate (epoch ms), reporterName'
      ]
    }, extraMeta || {});
    if (cap.errors.length) meta.errors = cap.errors.slice();
    return {
      station: STATION,
      companyId: COMPANY_ID,
      serviceAreaId: SA,
      capturedAt: new Date(now).toISOString(),
      capturedLocal: new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(now)) + ' __ZONE__',
      date: localParts(now, TZ).date,
      routes: routes,
      inspectionStats: cap.inspectionStats,
      inspectionsByVin: cap.inspectionsByVin,
      drivers: cap.drivers,   // GRO-59: transporterId -> name (Cortex)
      vehicles: cap.vehicles || null,   // GRO-59: Fleet vehicle list (vin, name, operationalStatus, stationCode)
      meta: meta
    };
  }

  function downloadJson(obj, filename) {
    var text = JSON.stringify(obj);
    if (typeof document === 'undefined' || root.__dvicNoDownload) return text;   // __dvicNoDownload: the scripted CDP driver (dvic-capture.js) reads __dvicExport() instead of a browser download
    var blob = new Blob([text], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || FILENAME;
    a.style.display = 'none';
    (document.body || document.documentElement).appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) {} }, 2000);
    return text;
  }

  function cleanup(cap) {
    try { sessionStorage.removeItem(STORE); } catch (e) {}
    if (cap && cap._fetch) root.fetch = cap._fetch;
    if (cap && cap._xhrOpen) XMLHttpRequest.prototype.open = cap._xhrOpen;
    try { delete root.__dvicHooked; } catch (e) { root.__dvicHooked = false; }
    try { delete root.__dvicCap; } catch (e) { root.__dvicCap = null; }
    return 'clean';
  }

  function log(msg) { try { console.log(msg); } catch (e) {} }

  function waitForRoutes(cap) {
    var t0 = Date.now(), lastN = -1, lastChange = Date.now(), hinted = false;
    return new Promise(function (resolve) {
      (function tick() {
        var n = Object.keys(cap.routes).length, now = Date.now();
        if (n !== lastN) { lastN = n; lastChange = now; if (n) log('DVIC routes hooked: ' + n); }
        if (!n && !hinted && now - t0 >= MISS_HINT_MS) {
          hinted = true;
          // Dec 11 2026: ask the app to re-request its list from inside the page (in-app navigation, no reload, so this hook stays installed)
          try {
            if (typeof history !== 'undefined' && typeof PopStateEvent !== 'undefined') {
              var back = location.pathname + location.search, kick = function (u) { history.pushState(history.state, '', u); window.dispatchEvent(new PopStateEvent('popstate', { state: history.state })); };
              kick('/operations/execution/dv'); setTimeout(function () { try { kick(back); } catch (e) {} }, 1500);
              log('DVIC: asked the app to reload its route list (in-app navigation).');
            }
          } catch (e) {}
          log('DVIC: 0 routes after ' + Math.round((now - t0) / 1000) + 's. The hook may have missed the first signed request. Reload this routes URL and paste the script immediately, or click another day and back to Today.');
        }
        if (n > 0 && now - lastChange >= STABLE_MS) return resolve({ stable: true, n: n, waitedMs: now - t0 });
        if (now - t0 >= MAX_WAIT_MS) return resolve({ stable: n > 0, n: n, waitedMs: now - t0, timedOut: true });
        setTimeout(tick, 1000);
      })();
    });
  }

  function onRoutesPage() { return /\/operations\/execution\/dv\/routes/i.test(location.href); }
  function onFleetPage() { return /\/fleet-management/i.test(location.href) && !/\/operations\//i.test(location.href); }

  function run() {
    if (typeof location === 'undefined' || location.host !== 'logistics.amazon.com') {
      return Promise.reject(new Error('Paste this on logistics.amazon.com (signed in).'));
    }
    var cap = root.__dvicCap || newCap();
    mergeStore(cap);
    root.__dvicCap = cap;
    root.__dvicState = function () { return { routes: Object.keys(cap.routes).length, hasStats: !!cap.inspectionStats, vins: Object.keys(cap.inspectionsByVin).length, done: !!root.__dvicLastCapture, waitingFleet: !!root.__dvicWaitingFleet, page: location.pathname }; };
    root.__dvicExport = function () { return root.__dvicLastCapture ? JSON.stringify(root.__dvicLastCapture) : null; };
    var hookMsg = installHook(cap);
    try { if (root.__brdzTap && root.__brdzTap.byUrl) Object.keys(root.__brdzTap.byUrl).forEach(function (u) { ingest(cap, u, root.__brdzTap.byUrl[u]); }); } catch (e) {}   // optional extension tap: responses seen before this script ran
    log('DVIC hook installed (' + hookMsg + '). Waiting for the page\'s own route-summaries. Never calling signed route APIs.');

    var needRoutes = Object.keys(cap.routes).length === 0;
    var routesP = needRoutes ? waitForRoutes(cap) : Promise.resolve({ stable: true, n: Object.keys(cap.routes).length, waitedMs: 0, fromStore: true });

    return routesP.then(function (rs) {
      cap.meta = cap.meta || {};
      cap.meta.routeWait = rs;
      saveStore(cap);
      log('DVIC routes ready: ' + Object.keys(cap.routes).length + (rs.fromStore ? ' (from earlier paste)' : '') + '. Fetching Fleet inspection-stats / inspections/{VIN} (same-origin, read-only).');
      var now = Date.now();
      return fetchFleet(cap, now).then(function () {
        return { now: now, fleet: 'ok' };
      }).catch(function (e) {
        cap.errors.push(String(e && e.message || e));
        log('DVIC fleet fetch failed: ' + (e && e.message || e));
        return { now: now, fleet: 'failed', error: String(e && e.message || e) };
      });
    }).then(function (res) {
      var hasFleet = !!cap.inspectionStats;
      var extra = { fleetFetch: res.fleet, page: location.pathname };
      if (!hasFleet) {
        extra.openFleetAndRepaste = FLEET_URL;
        log('DVIC: no inspection-stats yet. Open Fleet and paste this same script again:\n  ' + FLEET_URL);
        saveStore(cap);
        if (!onFleetPage() && res.fleet === 'failed') {
          // Keep the hook and stored routes so a second paste on Fleet can finish. Do not download a half file.
          root.__dvicWaitingFleet = true;
          return 'waiting-for-fleet';
        }
      }
      var obj = buildCapture(cap, res.now, extra);
      root.__dvicLastCapture = obj;          // brief handle for tests; cleanup does not need it
      downloadJson(obj, FILENAME);
      log('DVIC capture complete: downloaded ' + FILENAME + ' (' + obj.routes.length + ' routes, ' + Object.keys(obj.inspectionsByVin).length + ' pre-trip vans).');
      var c = cleanup(cap);
      log(c);
      return c;
    });
  }

  var api = {
    STATION: STATION, COMPANY_ID: COMPANY_ID, SA: SA, TZ: TZ, FILENAME: FILENAME,
    ROUTES_URL: ROUTES_URL, FLEET_URL: FLEET_URL,
    localMidnight: localMidnight, localParts: localParts, statsVehicles: statsVehicles, keepVins: keepVins,
    takeRoute: takeRoute, takeDriver: takeDriver, toRoutes: toRoutes, buildCapture: buildCapture,
    ingest: ingest, newCap: newCap, downloadJson: downloadJson, cleanup: cleanup,
    isSignedRouteApi: isSignedRouteApi, run: run
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    return run();
  }
})(typeof self !== 'undefined' ? self : this);
