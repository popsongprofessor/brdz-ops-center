/* ============================================================
   BRDZ VAN AFFINITY: Cortex Fleet capture (paste into the signed-in Cortex tab). READ-ONLY.
   MODE = 'backfill'
     'backfill' : vehicles list + each van's PRE_TRIP_DVIC inspections for the last 30 days (one-time, ~5 min)
     'status'   : vehicles list only (grounded status + service type), one GET (~2 s). Daily, before Submit.
   Only same-origin cookie GETs, the same Fleet endpoints the DVIC capture already uses:
     /fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING
     /fleet-management/api/inspection-stats?startTimestamp=...            (backfill: one call, reporterId per van)
     /fleet-management/api/inspections/{VIN}?filterList=&startTimestamp=...&endTimestamp=...   (backfill: one per van)
   Never clicks anything. Never calls route APIs. Never Save / Assign / Unassign / Edit.

   BROWSER STEPS:
     1. Stay signed in on logistics.amazon.com. Do not click Save, Assign, Unassign or Edit.
     2. Open:  https://logistics.amazon.com/fleet-management?navMenuVariant=external
     3. When the page is up, paste this whole file into DevTools -> Console and press Enter.
     4. Wait. The console prints progress ("VA fleet: inspections 37/153 ...").
        backfill: one van every ~1.5 s, so ~4-5 minutes for ~155 vans. status: a few seconds.
     5. Success: the browser downloads va-fleet-backfill.json and the console ends with "clean".
        Copy that file to /workspace/van-affinity-design/site/runs/<date>/va-fleet-backfill.json on the box.
     6. If it stops (sign-in, network), sign in again, reopen the URL in step 2 and paste again:
        finished vans are kept in sessionStorage and are not fetched twice.
     7. If the console says "unexpected vehicles payload", copy the printed keys into the run notes and stop.
   Output keeps van name, VIN last 6, service type, statuses, station, and for each pre-trip only
   startDate (epoch ms) + reporterName. Full VINs are never written to the file.
   ============================================================ */
(function () {
  'use strict';
  var MODE = 'backfill';
  var DAYS = 30;                 // 30 days back from now
  var CHUNK_DAYS = 7;            // Cortex returned HTTP 400 for a 31-day window (Dec 11); query in 7-day slices
  var GAP_MS = 1500;             // one inspections call at a time, 1.5 s apart (DVIC capture does ~15 per run)
  var RETRY_MS = 10000, MAX_RETRIES = 2;
  var FILENAME = 'va-fleet-backfill.json';
  var STORE = '__vaFleetCap_' + MODE;
  function log(m) { try { console.log('%cVA fleet: ' + m, 'color:#C8102E;font-weight:bold'); } catch (e) {} }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function load() { try { return JSON.parse(sessionStorage.getItem(STORE) || 'null'); } catch (e) { return null; } }
  function save(c) { try { sessionStorage.setItem(STORE, JSON.stringify(c)); } catch (e) { log('sessionStorage full; continuing without resume'); } }
  function getJson(url, tries) {
    tries = tries || 0;
    return fetch(url, { credentials: 'include', headers: { accept: 'application/json' } }).then(function (r) {
      if (r.status === 401 || r.status === 403 || /signin/i.test(r.url)) throw new Error('Cortex sign-in needed');
      if ((r.status === 429 || r.status >= 500) && tries < MAX_RETRIES) { log('HTTP ' + r.status + ', waiting ' + (RETRY_MS / 1000) + ' s'); return sleep(RETRY_MS * (tries + 1)).then(function () { return getJson(url, tries + 1); }); }
      if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + ' on ' + String(url).split('?')[0] + ' :: ' + String(t || '').slice(0, 160)); });
      return r.json();
    });
  }
  function listOf(j) {
    return Array.isArray(j) ? j : (j && j.data && Array.isArray(j.data.vehicles)) ? j.data.vehicles : (j && Array.isArray(j.vehicles)) ? j.vehicles
      : (j && Array.isArray(j.data)) ? j.data : (j && Array.isArray(j.items)) ? j.items : null;
  }
  function stationOf(v) { var s = String(v.stationCode || v.station || v.serviceAreaCode || '').toUpperCase().match(/DII[45]/); return s ? s[0] : ''; }
  function slim(v) {
    var vin = String(v.vin || v.VIN || v.vehicleIdentifier || '');
    return { vin6: vin.slice(-6), vin4: vin.slice(-4), name: String(v.vehicleName || v.dspVehicleId || v.name || ''),
      serviceType: String(v.serviceType || ''), operationalStatus: String(v.operationalStatus || ''), status: String(v.status || v.vehicleStatus || ''),
      statusReasonCode: String(v.statusReasonCode || ''), stationCode: stationOf(v), _vin: vin };
  }
  function download(obj) {
    var blob = new Blob([JSON.stringify(obj)], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = FILENAME; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  async function run() {
    var now = Date.now(), cap = load();
    if (!cap || cap.mode !== MODE || now - cap.startedAt > 6 * 3600e3) cap = { mode: MODE, startedAt: now, toTs: now, fromTs: now - DAYS * 86400e3, vehicles: null, insp: {}, stats: null, errors: [] };
    if (!cap.vehicles) {
      var j = await getJson('/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING');
      var list = listOf(j);
      if (!list) { log('unexpected vehicles payload, keys: ' + Object.keys(j || {}).join(', ')); return 'unexpected vehicles payload'; }
      cap.vehicles = list.map(slim).filter(function (v) { return v.vin4.length === 4; });
      cap.vehicleFieldsSeen = list[0] ? Object.keys(list[0]) : [];
      save(cap); log(cap.vehicles.length + ' vans in the fleet list');
    }
    if (MODE === 'backfill') {
      if (!cap.stats) {
        try {
          var merged = { inspectionsStatList: [] };
          for (var cs = cap.fromTs; cs < cap.toTs; cs += CHUNK_DAYS * 86400e3) {
            var sj = await getJson('/fleet-management/api/inspection-stats?startTimestamp=' + cs + '&endTimestamp=' + Math.min(cap.toTs, cs + CHUNK_DAYS * 86400e3));
            merged.inspectionsStatList = merged.inspectionsStatList.concat((sj && (sj.inspectionsStatList || sj.data)) || []);
            await sleep(GAP_MS);
          }
          cap.stats = merged; save(cap);
        }
        catch (e) { cap.errors.push('inspection-stats: ' + e.message); cap.stats = { failed: true }; }
      }
      for (var i = 0; i < cap.vehicles.length; i++) {
        var v = cap.vehicles[i];
        if (cap.insp[v.vin6]) continue;
        log('inspections ' + (i + 1) + '/' + cap.vehicles.length + ' ' + v.name);
        try {
          var rows = [], metas = [];
          for (var ws = cap.fromTs; ws < cap.toTs; ws += CHUNK_DAYS * 86400e3) {
            var r = await getJson('/fleet-management/api/inspections/' + encodeURIComponent(v._vin) + '?filterList=&startTimestamp=' + ws + '&endTimestamp=' + Math.min(cap.toTs, ws + CHUNK_DAYS * 86400e3));
            rows = rows.concat((r && Array.isArray(r.data)) ? r.data : Array.isArray(r) ? r : []);
            if (r && r.meta) metas.push(r.meta);
            await sleep(400);
          }
          cap.insp[v.vin6] = { n: rows.length, meta: metas.length ? metas[metas.length - 1] : null,
            pre: rows.filter(function (x) { return String(x.reportType || '') === 'PRE_TRIP_DVIC'; })
                     .map(function (x) { return { startDate: x.startDate, reporterName: x.reporterName || '' }; }) };
        } catch (e) {
          if (/sign-in/.test(e.message)) { save(cap); log('STOPPED: ' + e.message + '. Sign in, reopen the Fleet page, paste again to resume.'); return 'stopped: sign-in'; }
          cap.errors.push(v.vin6 + ': ' + e.message); cap.insp[v.vin6] = { error: e.message, pre: [] };
        }
        save(cap);
        await sleep(GAP_MS);
      }
    }
    var reporters = {};      // vin6 -> reporterIds seen in the window (transporter IDs), from inspection-stats
    var sl = cap.stats && (cap.stats.inspectionsStatList || cap.stats.data || []);
    (Array.isArray(sl) ? sl : []).forEach(function (s) {
      var vin = String(s.vehicleIdentifier || s.vin || ''); if (!vin) return;
      var ids = {};
      (s.inspectionStats || []).forEach(function (t) { if (t.inspectionType === 'PRE_TRIP_DVIC') (t.inspectionDetails || []).forEach(function (d) { if (d.reporterId) ids[d.reporterId] = (ids[d.reporterId] || 0) + 1; }); });
      reporters[vin.slice(-6)] = ids;
    });
    var out = { kind: 'van-affinity-fleet', mode: MODE, readAt: new Date().toISOString(), fromTs: cap.fromTs, toTs: cap.toTs,
      vehicles: cap.vehicles.map(function (v) {
        var o = { vin6: v.vin6, vin4: v.vin4, name: v.name, serviceType: v.serviceType, operationalStatus: v.operationalStatus, status: v.status, statusReasonCode: v.statusReasonCode, stationCode: v.stationCode, vin: v._vin };
        if (MODE === 'backfill') { o.inspections = (cap.insp[v.vin6] || {}).pre || []; o.inspectionRows = (cap.insp[v.vin6] || {}).n || 0; o.reporterIds = reporters[v.vin6] || {}; if (cap.insp[v.vin6] && cap.insp[v.vin6].meta) o.pageMeta = cap.insp[v.vin6].meta; }
        return o;
      }),
      meta: { vehicleFieldsSeen: cap.vehicleFieldsSeen, errors: cap.errors, gapMs: GAP_MS, page: location.pathname,
        note: 'inspections/{VIN}: data[].reportType/startDate/reporterName seen live Dec 7 2026 for a 1-day window; whether a 30-day window pages (see pageMeta) is unverified' } };
    download(out);
    log('capture complete: downloaded ' + FILENAME + ' (' + out.vehicles.length + ' vans' + (MODE === 'backfill' ? ', ' + out.vehicles.reduce(function (s, v) { return s + v.inspections.length; }, 0) + ' pre-trips' : '') + (cap.errors.length ? ', ' + cap.errors.length + ' errors' : '') + ')');
    try { sessionStorage.removeItem(STORE); } catch (e) {}
    return 'clean';
  }
  return run().then(function (s) { log(s); return s; }, function (e) { log('FAILED: ' + e.message); return 'failed: ' + e.message; });
})();
