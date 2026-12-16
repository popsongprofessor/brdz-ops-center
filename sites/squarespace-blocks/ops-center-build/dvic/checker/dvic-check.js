/* ============================================================
   BRDZ DVIC 90-Second Compliance: check core (runs in Lucy's signed-in Cortex tab)
   - collectFromCortex(): same-origin GETs on logistics.amazon.com/fleet-management (read-only).
     Endpoint shapes come from the handoff (Task 4) and MUST be re-verified on a live page.
   - computeSnapshot(): pure function, unit-tested with SAMPLE data in ../test.
   - Output = one snapshot per station, turned into sheet rows by toSheetRows() and written by Lucy's routine
     with the Google Sheets connector into "BRDZ DVIC Data" (tabs Status + Rows_<station>).
   Legacy mode: pre-trips only (reportType PRE_TRIP_DVIC). Post-trips are ignored. Newest pre-trip per driver + van.
   GRO-59 van mode (input.mode==='van', the default when the capture has a Fleet vehicle list): per van with a
   pre-trip today; the DVIR inspector is the person; vans with a later post-trip -> closedVan, not OPERATIONAL -> notOperational.
   No Rivian data. Never clicks anything in Cortex.
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BRDZ_DVIC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STATIONS = {
    DII5: { sa: 'ee398185-5f7b-4242-b63b-7defc3651b01', tz: 'America/New_York', zone: 'ET' },
    DII4: { sa: '010acaed-66b1-44e8-983f-2165ee4604e3', tz: 'America/Chicago', zone: 'CT' }
  };
  var THRESHOLD_S = 90;
  // No time-of-day cutoff (Clifford, Dec 7 2026): every pre-trip from station-local midnight up to the moment of the check counts.

  /* ---------- dates ---------- */
  function localParts(ms, tz) {
    var f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    var o = {}; f.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return { date: o.year + '-' + o.month + '-' + o.day, mins: (+o.hour) * 60 + (+o.minute), y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second };
  }
  // epoch ms of local midnight for the station day containing `ms`
  function localMidnight(ms, tz) {
    var p = localParts(ms, tz);
    var guess = Date.UTC(p.y, p.m - 1, p.d);                 // midnight UTC of that date
    for (var k = 0; k < 3; k++) {                            // correct by the zone offset (handles DST)
      var q = localParts(guess, tz);
      var diff = ((q.date === p.date ? 0 : (q.date < p.date ? 1 : -1) * 1440) - (q.h * 60 + q.mi)) * 60000 - q.s * 1000;
      if (!diff) break; guess += diff;
    }
    return guess;
  }
  function noRouteDay(isoDate) {            // July 4, Thanksgiving, Dec 25, Dec 26, Jan 1 (Cliff, Dec 6 2026)
    var p = String(isoDate).split('-'), y = +p[0], m = +p[1], d = +p[2];
    if (m === 7 && d === 4) return 'Independence Day';
    if (m === 12 && d === 25) return 'Christmas Day';
    if (m === 12 && d === 26) return 'the day after Christmas';
    if (m === 1 && d === 1) return "New Year's Day";
    if (m === 11) {
      var first = new Date(Date.UTC(y, 10, 1)).getUTCDay();           // 0=Sun
      var thu1 = 1 + ((4 - first + 7) % 7);
      if (d === thu1 + 21) return 'Thanksgiving Day';
    }
    return '';
  }

  /* ---------- names ---------- */
  var SUFFIX = { jr: 1, sr: 1, ii: 1, iii: 1, iv: 1, v: 1 };
  function tokens(full) {
    return String(full || '').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(function (t) { return t && !SUFFIX[t.toLowerCase()]; });
  }
  function fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, ''); }
  // "Full first name and full last name": first word (+ next word if the first is 1-2 letters, e.g. "D Mon") and the last word.
  function displayName(full) {
    var t = tokens(full); if (!t.length) return '';
    if (t.length === 1) return t[0];
    var first = t[0], i = 1;
    if (t[0].replace(/[^A-Za-z]/g, '').length <= 2 && t.length > 2) { first = t[0] + ' ' + t[1]; i = 2; }
    return first + ' ' + t[t.length - 1];
  }
  function nameKey(full) { var t = tokens(full); return t.length ? fold(t[0]) + '|' + fold(t[t.length - 1]) : ''; }
  function firstName(full) { var n = displayName(full); return n.split(' ')[0] === n ? n : (tokens(full)[0].replace(/[^A-Za-z]/g, '').length <= 2 && tokens(full).length > 2 ? tokens(full).slice(0, 2).join(' ') : tokens(full)[0]); }

  /* ---------- helpers ---------- */
  function toMs(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return v < 1e11 ? v * 1000 : v;          // seconds or ms
    if (/^\d+$/.test(String(v))) return toMs(Number(v));
    var t = Date.parse(v); return isNaN(t) ? null : t;
  }
  function last4(vin) { vin = String(vin || '').replace(/\s/g, ''); return vin.length >= 4 ? vin.slice(-4).toUpperCase() : ''; }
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

  /* ---------- core ---------- */
  /* input = {
       station: 'DII5'|'DII4', now: epoch ms, trigger: 'auto'|'manual',
       inspectionStats: <response of /fleet-management/api/inspection-stats>,
       inspectionsByVin: { VIN: <response of /fleet-management/api/inspections/VIN> },
       routes: [ { routeCode, routeId, driver: 'Full Name' (first-listed), others: ['Full Name', ...] } ],
       aliases: { 'cortex short name': 'inspector name' }   // optional manual matches
     } */
  function computeSnapshot(input) {
    if (input && input.mode === 'van') return computeVanSnapshot(input);   // GRO-59
    var st = STATIONS[input.station]; if (!st) throw new Error('bad station');
    var now = input.now || Date.now(), tz = st.tz, day = localParts(now, tz).date;
    var start = localMidnight(now, tz), notes = [];

    // 1. vehicles with a PRE_TRIP_DVIC at THIS station (other station excluded)
    var vins = {};
    statsVehicles(input.inspectionStats).forEach(function (v) {
      var vin = v.vehicleIdentifier || v.vin; if (!vin) return;
      if (hasPreTripAtStation(v, st.sa)) vins[vin] = 1;
    });

    // 2. newest pre-trip per (inspector, van)
    var best = {};
    Object.keys(vins).forEach(function (vin) {
      var resp = (input.inspectionsByVin || {})[vin];
      var list = arr(resp && (resp.data !== undefined ? resp.data : resp));
      list.forEach(function (x) {
        if (!x || x.reportType !== 'PRE_TRIP_DVIC') return;            // post-trips etc. ignored
        var s = toMs(x.startDate), e = toMs(x.endDate);
        if (s === null) return;
        if (s < start || s > now) return;                              // today (station-local midnight) up to this check only
        var who = String(x.reporterName || '').trim();
        var key = (nameKey(who) || 'unknown') + '#' + vin;
        if (!best[key] || s > best[key].s) best[key] = { s: s, e: e, who: who, vin: vin };
      });
    });

    // 3. route drivers vs sweepers
    var routes = arr(input.routes);
    var aliases = {}; Object.keys(input.aliases || {}).forEach(function (k) { aliases[nameKey(k)] = nameKey(input.aliases[k]); });
    var byInspector = {};
    Object.keys(best).forEach(function (k) { var b = best[k], nk = nameKey(b.who) || ('?' + k); (byInspector[nk] = byInspector[nk] || []).push(b); });
    var driverRoute = {}, routeCount = 0, unassigned = 0;
    routes.forEach(function (r) {
      if (!r || !r.routeCode) return;
      routeCount++;
      var nk = nameKey(r.driver);
      if (!nk) { unassigned++; return; }
      if (aliases[nk]) nk = aliases[nk];
      if (!driverRoute[nk]) driverRoute[nk] = { name: displayName(r.driver), routes: [] };
      driverRoute[nk].routes.push({ routeCode: String(r.routeCode), routeId: r.routeId ? String(r.routeId) : '' });
    });
    // fallback: unique last-name + first-initial match for shortened Cortex names
    Object.keys(driverRoute).forEach(function (nk) {
      if (byInspector[nk]) return;
      var p = nk.split('|'), cands = Object.keys(byInspector).filter(function (ik) {
        var q = ik.split('|'); return q[1] === p[1] && q[0] && p[0] && q[0][0] === p[0][0] && !driverRoute[ik];
      });
      if (cands.length === 1) { byInspector[nk] = byInspector[cands[0]]; delete byInspector[cands[0]]; notes.push('Matched ' + driverRoute[nk].name + ' to inspector ' + displayName(byInspector[nk][0].who) + ' by last name and first initial.'); }
    });

    var under = [], unavail = [], passed = [], notIn = [], sweepers = {}, inspected = 0;
    function rowFor(b, nk, isSweeper) {
      var dur = (b.e !== null && b.e !== undefined && b.e >= b.s) ? Math.round((b.e - b.s) / 1000) : null;
      var dr = driverRoute[nk], rt = dr ? dr.routes[0] : null;
      return { name: dr ? dr.name : displayName(b.who), vin4: last4(b.vin), seconds: dur,
        routeCode: rt ? rt.routeCode : '', routeId: rt ? rt.routeId : '', sweeper: !!isSweeper,
        startedLocal: fmtClock(b.s, tz) };
    }
    Object.keys(byInspector).forEach(function (nk) {
      var isSweeper = !driverRoute[nk];
      if (isSweeper) sweepers[nk] = 1;
      byInspector[nk].forEach(function (b) {
        var r = rowFor(b, nk, isSweeper);
        if (r.seconds === null) unavail.push(r); else if (r.seconds < THRESHOLD_S) under.push(r); else passed.push(r);
      });
    });
    Object.keys(driverRoute).forEach(function (nk) {
      if (byInspector[nk]) { inspected += driverRoute[nk].routes.length; return; }
      driverRoute[nk].routes.forEach(function (rt) { notIn.push({ name: driverRoute[nk].name, routeCode: rt.routeCode, routeId: rt.routeId }); });
    });
    function byName(a, b) { return a.name.localeCompare(b.name) || String(a.routeCode).localeCompare(String(b.routeCode)); }
    [under, unavail, passed, notIn].forEach(function (l) { l.sort(byName); });
    if (unassigned) notes.push(unassigned + ' route' + (unassigned === 1 ? ' has' : 's have') + ' no driver listed yet.');

    return {
      v: 1, station: input.station, date: day, status: 'ok', trigger: input.trigger || 'auto',
      checkedAt: new Date(now).toISOString(), checkedLocal: fmtClock(now, tz) + ' ' + st.zone,
      counts: {
        preTrips: under.length + unavail.length + passed.length, over90: passed.length, under90: under.length,
        unavailable: unavail.length, routes: routeCount, routeDriversInspected: inspected,
        sweepers: Object.keys(sweepers).length, notInspected: notIn.length
      },
      under90: under, unavailable: unavail, notInspected: notIn, passed: passed, notes: notes
    };
  }

  /* ---------- GRO-59 (Dec 14 2026): VAN-BASED check, source of truth = Cortex Fleet DVIRs (Clifford: "look at each van that is operational and
     has a pre-trip but no post-trip, and see if the person who pre-tripped it did the inspection correctly"). The sign-out sheet is not used.
     input = { station, now, trigger, mode: 'van',
       vehicles: [ { vin, name, operationalStatus, stationCode } ]   (Fleet /fleet-management/api/vehicles, slimmed by the capture)
       inspectionStats, inspectionsByVin,                            (same as the legacy check; inspectionsByVin rows include POST_TRIP_DVIC)
       routes: [ { routeCode, routeId, driver, others, transporterIds } ], drivers: { transporterId: name } }
     Per van with a PRE_TRIP_DVIC at this station today: the newest pre-trip decides. state = notOperational (Fleet says not OPERATIONAL),
     closed (a POST_TRIP_DVIC started at/after that pre-trip), else open. Only open vans go to under90 / unavailable / passed.
     The person is the DVIR inspector (Cortex transporter id from inspection-stats when it is unambiguous, else the reporter name).
     notInspected = first-listed Cortex route drivers with no pre-trip at all today under their id or name (any van, any state). ---------- */
  var REPORT_PRE = 'PRE_TRIP_DVIC', REPORT_POST = 'POST_TRIP_DVIC';
  function vehicleList(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    if (v.data && Array.isArray(v.data.vehicles)) return v.data.vehicles;
    if (Array.isArray(v.vehicles)) return v.vehicles;
    return [];
  }
  function slimVehicle(v) {
    var ss = v.serviceStation || {};
    return { vin: String(v.vin || v.vehicleIdentifier || ''), name: String(v.name || v.dspVehicleId || v.vehicleName || ''),
      operationalStatus: String(v.operationalStatus || ''), stationCode: String(v.stationCode || ss.stationCode || '') };
  }
  function vanLabel(name, vin) {   // "#06 DUTCHESS - 1388- EDV" -> "DUTCHESS"; else the last 4
    var n = String(name || '').replace(/^#\s*\d+\s*/, '').split(/\s+-\s+|_|\s-|-\s/)[0].trim();
    return n || last4(vin);
  }
  function computeVanSnapshot(input) {
    var st = STATIONS[input.station]; if (!st) throw new Error('bad station');
    var now = input.now || Date.now(), tz = st.tz, day = localParts(now, tz).date, start = localMidnight(now, tz), notes = [];
    var veh = {}; vehicleList(input.vehicles).forEach(function (v) { var s = slimVehicle(v); if (s.vin) veh[s.vin] = s; });
    var drivers = input.drivers || {};
    // people on routes: by transporter id and by name key (first-listed driver and others)
    var routes = arr(input.routes), byTid = {}, byName = {}, routeCount = 0, unassigned = 0, routeDrivers = [];
    routes.forEach(function (r) {
      if (!r || !r.routeCode) return; routeCount++;
      var rt = { routeCode: String(r.routeCode), routeId: r.routeId ? String(r.routeId) : '' };
      var tids = arr(r.transporterIds).map(String), names = [r.driver].concat(arr(r.others)).filter(Boolean);
      tids.forEach(function (t, i) { if (!byTid[t]) byTid[t] = { rt: rt, name: displayName(drivers[t] || names[i] || ''), first: i === 0 }; });
      names.forEach(function (n, i) { var k = nameKey(n); if (k && !byName[k]) byName[k] = { rt: rt, name: displayName(n), first: i === 0, tid: tids[i] || '' }; });
      if (!nameKey(r.driver)) { unassigned++; return; }
      routeDrivers.push({ rt: rt, name: displayName(r.driver), key: nameKey(r.driver), tid: tids[0] || '' });
    });
    var tidByName = {}; Object.keys(drivers).forEach(function (t) { var k = nameKey(drivers[t]); if (k) tidByName[k] = t; });
    function findPerson(tid, who) {
      if (tid && byTid[tid]) return byTid[tid];
      var k = nameKey(who); if (k && byName[k]) return byName[k];
      if (k) {   // unique last name + first initial (shortened Cortex names), as in the legacy check
        var p = k.split('|'), c = Object.keys(byName).filter(function (q) { var a = q.split('|'); return a[1] === p[1] && a[0] && p[0] && a[0][0] === p[0][0]; });
        if (c.length === 1) { notes.push('Matched inspector ' + displayName(who) + ' to ' + byName[c[0]].name + ' by last name and first initial.'); return byName[c[0]]; }
      }
      return null;
    }
    var vans = [], dvir = [], inspectedTid = {}, inspectedKey = {};
    statsVehicles(input.inspectionStats).forEach(function (sv) {
      var vin = String(sv.vehicleIdentifier || sv.vin || ''); if (!vin || !hasPreTripAtStation(sv, st.sa)) return;
      var preIds = [];
      arr(sv.inspectionStats).forEach(function (s) { if (isPreTrip(s.inspectionType || s.reportType)) arr(s.inspectionDetails).forEach(function (d) { if (detailAtStation(d, st.sa) && d.reporterId && preIds.indexOf(d.reporterId) < 0) preIds.push(String(d.reporterId)); }); });
      var resp = (input.inspectionsByVin || {})[vin], list = arr(resp && (resp.data !== undefined ? resp.data : resp));
      var v = veh[vin] || null, rows = [];
      list.forEach(function (x) {
        if (!x) return; var s = toMs(x.startDate), e = toMs(x.endDate);
        if (s === null || s < start || s > now) return;
        rows.push({ type: String(x.reportType || ''), who: String(x.reporterName || '').trim(), s: s, e: e });
      });
      rows.sort(function (a, b) { return a.s - b.s; });
      var pres = rows.filter(function (x) { return x.type === REPORT_PRE; }), posts = rows.filter(function (x) { return x.type === REPORT_POST; });
      // inspector -> transporter id: the only pre-trip reporter id on this van today, else by name from the Cortex driver list
      pres.forEach(function (p) {
        var k = nameKey(p.who);
        var oneReporter = preIds.length === 1 && pres.every(function (q) { return nameKey(q.who) === k; });
        p.tid = oneReporter ? preIds[0] : (tidByName[k] || '');
        if (p.tid) inspectedTid[p.tid] = 1; if (k) inspectedKey[k] = 1;
      });
      rows.forEach(function (x) {
        dvir.push({ vin4: last4(vin), van: v ? v.name : '', fleetStatus: v ? v.operationalStatus : '', report: x.type, inspector: displayName(x.who) || x.who,
          transporterId: x.tid || '', startedLocal: fmtClock(x.s, tz), endedLocal: x.e ? fmtClock(x.e, tz) : '', seconds: (x.e !== null && x.e >= x.s) ? Math.round((x.e - x.s) / 1000) : null, startMs: x.s });
      });
      if (!pres.length) { notes.push('Van ' + last4(vin) + ' has a pre-trip in inspection-stats but none in its inspection list.'); return; }
      var p = pres[pres.length - 1], postAfter = posts.filter(function (q) { return q.s >= p.s; })[0] || null;
      var state = (v && v.operationalStatus && v.operationalStatus !== 'OPERATIONAL') ? 'notOperational' : (postAfter ? 'closed' : 'open');
      if (!v) notes.push('Van ' + last4(vin) + ' is not in the Fleet vehicle list; treated as operational.');
      var dur = (p.e !== null && p.e !== undefined && p.e >= p.s) ? Math.round((p.e - p.s) / 1000) : null;
      var person = findPerson(p.tid, p.who);
      vans.push({ vin4: last4(vin), van: v ? vanLabel(v.name, vin) : last4(vin), fleetStatus: v ? v.operationalStatus : 'UNKNOWN', state: state,
        name: person ? person.name : displayName(p.who), inspector: displayName(p.who), transporterId: p.tid || '', seconds: dur,
        verdict: dur === null ? 'unavailable' : (dur < THRESHOLD_S ? 'under90' : 'passed'),
        routeCode: person ? person.rt.routeCode : '', routeId: person ? person.rt.routeId : '', sweeper: !person,
        startedLocal: fmtClock(p.s, tz), postTripLocal: postAfter ? fmtClock(postAfter.s, tz) : '', preTripsToday: pres.length });
    });
    var under = [], unavail = [], passed = [], closed = [], notOp = [], sweepers = {};
    vans.forEach(function (x) {
      var r = { name: x.name, vin4: x.vin4, seconds: x.seconds, routeCode: x.routeCode, routeId: x.routeId, sweeper: x.sweeper, startedLocal: x.startedLocal };
      if (x.state === 'closed') return closed.push(r);
      if (x.state === 'notOperational') return notOp.push(r);
      if (x.sweeper) sweepers[nameKey(x.inspector) || x.vin4] = 1;
      (x.verdict === 'under90' ? under : x.verdict === 'unavailable' ? unavail : passed).push(r);
    });
    var notIn = [], inspected = 0;
    routeDrivers.forEach(function (d) {
      var done = (d.tid && inspectedTid[d.tid]) || inspectedKey[d.key];
      if (!done) {   // shortened Cortex name: unique last name + first initial among today's inspectors
        var p = d.key.split('|'), c = Object.keys(inspectedKey).filter(function (q) { var a = q.split('|'); return a[1] === p[1] && a[0] && p[0] && a[0][0] === p[0][0]; });
        if (c.length === 1 && !byName[c[0]]) done = true;
      }
      if (done) inspected++; else notIn.push({ name: d.name, routeCode: d.rt.routeCode, routeId: d.rt.routeId });
    });
    function byNm(a, b) { return a.name.localeCompare(b.name) || String(a.routeCode).localeCompare(String(b.routeCode)); }
    [under, unavail, passed, closed, notOp, notIn].forEach(function (l) { l.sort(byNm); });
    if (unassigned) notes.unshift(unassigned + ' route' + (unassigned === 1 ? ' has' : 's have') + ' no driver listed yet.');
    notes.unshift('Van-based (Cortex Fleet DVIRs): ' + (under.length + unavail.length + passed.length) + ' open van' + (under.length + unavail.length + passed.length === 1 ? '' : 's') + ', ' + closed.length + ' with a post-trip, ' + notOp.length + ' not operational.');
    dvir.sort(function (a, b) { return a.startMs - b.startMs; });
    return {
      v: 2, mode: 'van', station: input.station, date: day, status: 'ok', trigger: input.trigger || 'auto',
      checkedAt: new Date(now).toISOString(), checkedLocal: fmtClock(now, tz) + ' ' + st.zone,
      counts: { preTrips: under.length + unavail.length + passed.length, over90: passed.length, under90: under.length, unavailable: unavail.length,
        routes: routeCount, routeDriversInspected: inspected, sweepers: Object.keys(sweepers).length, notInspected: notIn.length,
        closedVans: closed.length, notOperationalVans: notOp.length },
      under90: under, unavailable: unavail, notInspected: notIn, passed: passed, closedVan: closed, notOperational: notOp,
      vans: vans, dvir: dvir, notes: notes
    };
  }
  function failedSnapshot(station, reason, now, trigger) {
    var st = STATIONS[station]; now = now || Date.now();
    return { v: 1, station: station, date: localParts(now, st.tz).date, status: 'failed', trigger: trigger || 'auto',
      checkedAt: new Date(now).toISOString(), checkedLocal: fmtClock(now, st.tz) + ' ' + st.zone, reason: String(reason || 'Check failed').slice(0, 200) };
  }
  /* ---------- snapshot -> sheet rows (Status row + Rows_<station> rows). All cells are written as literal text/numbers (RAW). ---------- */
  var STATUS_HEAD = ['station', 'date', 'check_id', 'checked_at_iso', 'checked_local', 'status', 'trigger', 'reason', 'pre_trips', 'over90', 'under90', 'unavailable', 'routes', 'route_drivers_inspected', 'sweepers', 'not_inspected', 'row_count', 'notes'];
  var ROWS_HEAD = ['station', 'date', 'check_id', 'list', 'name', 'vin4', 'seconds', 'route_code', 'route_id', 'sweeper', 'started_local'];
  function toSheetRows(snap) {
    var id = snap.station + '-' + Date.parse(snap.checkedAt).toString(36);
    var rows = [];
    [['under90', snap.under90], ['unavailable', snap.unavailable], ['notInspected', snap.notInspected], ['passed', snap.passed], ['closedVan', snap.closedVan], ['notOperational', snap.notOperational]].forEach(function (p) {
      arr(p[1]).forEach(function (r) {
        rows.push([snap.station, snap.date, id, p[0], r.name, r.vin4 || '', r.seconds === null || r.seconds === undefined ? '' : r.seconds,
          r.routeCode || '', r.routeId || '', r.sweeper ? 'TRUE' : 'FALSE', r.startedLocal || '']);
      });
    });
    var c = snap.counts || {};
    var status = [snap.station, snap.date, id, snap.checkedAt, snap.checkedLocal, snap.status, snap.trigger || 'auto', snap.reason || '',
      c.preTrips === undefined ? '' : c.preTrips, c.over90 === undefined ? '' : c.over90, c.under90 === undefined ? '' : c.under90,
      c.unavailable === undefined ? '' : c.unavailable, c.routes === undefined ? '' : c.routes,
      c.routeDriversInspected === undefined ? '' : c.routeDriversInspected, c.sweepers === undefined ? '' : c.sweepers,
      c.notInspected === undefined ? '' : c.notInspected, rows.length, arr(snap.notes).join(' ')];
    return { checkId: id, status: status, rows: rows, rowsTab: 'Rows_' + snap.station };
  }
  function fmtClock(ms, tz) { return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)); }

  /* ---------- browser collection (Cortex Fleet page, same origin). VERIFY LIVE before go-live. ---------- */
  function collectFromCortex(station, now) {
    var st = STATIONS[station]; now = now || Date.now();
    if (location.host !== 'logistics.amazon.com') return Promise.reject(new Error('Not on logistics.amazon.com'));
    var start = localMidnight(now, st.tz);
    function get(u) {
      return fetch(u, { credentials: 'include', headers: { accept: 'application/json' } }).then(function (r) {
        if (r.status === 401 || r.status === 403 || /signin|ap\/signin/.test(r.url)) throw new Error('Cortex sign-in needed');
        if (!r.ok) throw new Error('HTTP ' + r.status + ' on ' + u.split('?')[0]);
        return r.json();
      });
    }
    return get('/fleet-management/api/inspection-stats?startTimestamp=' + start).then(function (stats) {
      var keep = statsVehicles(stats).filter(function (v) { return hasPreTripAtStation(v, st.sa); });
      var out = {}, i = 0;
      function next() {
        if (i >= keep.length) return Promise.resolve({ inspectionStats: stats, inspectionsByVin: out });
        var vin = keep[i++].vehicleIdentifier;
        return get('/fleet-management/api/inspections/' + encodeURIComponent(vin) + '?filterList=&startTimestamp=' + start + '&endTimestamp=' + now)
          .then(function (j) { out[vin] = j; return next(); });
      }
      return next();
    });
  }

  return { STATIONS: STATIONS, THRESHOLD_S: THRESHOLD_S, computeSnapshot: computeSnapshot, computeVanSnapshot: computeVanSnapshot, slimVehicle: slimVehicle, failedSnapshot: failedSnapshot,
    collectFromCortex: collectFromCortex, toSheetRows: toSheetRows, STATUS_HEAD: STATUS_HEAD, ROWS_HEAD: ROWS_HEAD, noRouteDay: noRouteDay, displayName: displayName, nameKey: nameKey,
    statsVehicles: statsVehicles, hasPreTripAtStation: hasPreTripAtStation,
    localMidnight: localMidnight, localParts: localParts, firstName: firstName };
});
