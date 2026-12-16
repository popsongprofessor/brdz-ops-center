/* ============================================================
   BRDZ EDV Mileage Map: snapshot builder (pure, no I/O). Runs in Lucy's morning routine.
   Input  = what the collectors read (miles file rows, Cortex route centers, Cortex vehicles,
            sign-out sheet van names, Rivian FleetOS tracker rows).
   Output = one snapshot per station per day, POSTed to the private EDV Apps Script (action "snapshot").
   Rules are the existing Slack EDV Mileage Map + charge check rules (handoff Task 3, Cliff Nov 7 / Nov 23 2026),
   plus Cliff's Dec 6 2026 answers: portal only, charged/uncharged panel, long-route van recommendations
   by Cortex van name + last four of VIN.
   Privacy: no driver names, no transporter IDs, no van or driver GPS. Only VIN last 4 leaves this module.
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BRDZ_EDV = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STATIONS = {
    DII5: { sa: 'ee398185-5f7b-4242-b63b-7defc3651b01', tz: 'America/New_York', zone: 'ET', file: 'BRDZ Sendout' },
    DII4: { sa: '010acaed-66b1-44e8-983f-2165ee4604e3', tz: 'America/Chicago', zone: 'CT', file: 'Wave Sheet' }
  };
  var CFG = {
    returnBufferMi: 15,      // miles left at return (Cliff, Nov 23 2026)
    extraDriving: 1.10,      // route + 10%
    minSocPct: 25,           // SoC under 25% = charge first
    staleHours: 12,          // Last Contact older than this = no reading
    longRouteMinMi: 100      // long route = 100+ planned miles (Cliff, Dec 7 2026)
  };

  /* ---------- no-route days (Cliff, Dec 6 2026) ---------- */
  function noRouteDay(iso) {
    var p = String(iso).split('-'), y = +p[0], m = +p[1], d = +p[2];
    if (m === 7 && d === 4) return 'Independence Day';
    if (m === 12 && d === 25) return 'Christmas Day';
    if (m === 12 && d === 26) return 'the day after Christmas';
    if (m === 1 && d === 1) return "New Year's Day";
    if (m === 11) { var f = new Date(Date.UTC(y, 10, 1)).getUTCDay(); if (d === 1 + ((4 - f + 7) % 7) + 21) return 'Thanksgiving Day'; }
    return '';
  }

  /* ---------- small helpers ---------- */
  function code(s) {                        // "Route CX13" / "cx013 " -> "CX13"; anything else -> ''
    var m = String(s == null ? '' : s).toUpperCase().match(/\b([A-Z]{2})\s*0*(\d{1,4})\b/);
    return m ? m[1] + m[2] : '';
  }
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v == null ? '' : v).replace(/[,%]|mi(les)?/gi, '').trim();
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
  }
  function isEdv(svc) { return /electric/i.test(String(svc || '')); }
  function digits(s) { return String(s == null ? '' : s).replace(/\.0+$/, '').replace(/\D/g, ''); }
  function last4(s) { var d = digits(s); if (!d) return ''; return ('0000' + d).slice(-4); }
  function placeholder(name) { var n = String(name || '').trim(); return !n || /^\?+$/.test(n) || /^#\d+$/.test(n); }
  function round1(x) { return Math.round(x * 10) / 10; }

  /* ---------- miles + route centers ---------- */
  // milesRows: [{code, miles, svc}] from read_miles.py; cortexRoutes: [{code, lat, lng, svc}] from the Cortex hook.
  function buildRoutes(milesRows, cortexRoutes) {
    var file = {}, cx = {};
    (milesRows || []).forEach(function (r) {
      var c = code(r.code), mi = num(r.miles);
      if (!c || c.indexOf('TX') === 0 || !isEdv(r.svc) || mi === null) return;
      file[c] = { code: c, miles: mi, svc: String(r.svc) };
    });
    (cortexRoutes || []).forEach(function (r) {
      var c = code(r.code);
      if (!c || c.indexOf('TX') === 0 || !isEdv(r.svc)) return;
      if (typeof r.lat !== 'number' || typeof r.lng !== 'number' || !isFinite(r.lat) || !isFinite(r.lng)) return;
      cx[c] = { lat: r.lat, lng: r.lng };
    });
    var routes = [], fileOnly = [], cortexOnly = [];
    Object.keys(file).forEach(function (c) {
      if (cx[c]) routes.push({ code: c, miles: file[c].miles, lat: round5(cx[c].lat), lng: round5(cx[c].lng), svc: file[c].svc });
      else fileOnly.push(c);
    });
    Object.keys(cx).forEach(function (c) { if (!file[c]) cortexOnly.push(c); });
    var byNum = function (a, b) { return (+a.replace(/\D/g, '')) - (+b.replace(/\D/g, '')); };
    routes.sort(function (a, b) { return byNum(a.code, b.code); });
    return { routes: routes, mismatches: { fileOnly: fileOnly.sort(byNum), cortexOnly: cortexOnly.sort(byNum) } };
  }
  function round5(x) { return Math.round(x * 1e5) / 1e5; }
  function stats(routes) {
    if (!routes.length) return null;
    var m = routes.map(function (r) { return r.miles; });
    var lo = Math.min.apply(null, m), hi = Math.max.apply(null, m), sum = m.reduce(function (a, b) { return a + b; }, 0);
    return { n: routes.length, lo: Math.round(lo), hi: Math.round(hi), avg: Math.round(sum / m.length) };
  }
  function longRoutes(routes, minMi) {
    minMi = minMi == null ? CFG.longRouteMinMi : minMi;
    return routes.filter(function (r) { return r.miles >= minMi; })
      .sort(function (a, b) { return b.miles - a.miles || a.code.localeCompare(b.code); })
      .map(function (r) { return { code: r.code, miles: Math.round(r.miles) }; });
  }

  /* ---------- charge check ---------- */
  function safeMiles(dte) { return Math.floor((dte - CFG.returnBufferMi) / CFG.extraDriving); }
  function chargingLabel(s) {
    s = String(s || '').trim().toLowerCase();
    if (s === 'charging') return 'charging';
    if (s === 'charging complete') return '';
    if (s === 'stopped by user') return 'charging stopped';
    return 'not charging';
  }
  function parseWhen(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v < 1e11 ? v * 1000 : v;
    var t = Date.parse(v); return isNaN(t) ? null : t;
  }
  /* Match each FleetOS vehicle to a Cortex van name (preferred) or the sign-out sheet (fallback).
     fleetos:  [{name, vin6?, dte, soc, charging, lastContact}]   name = last 6 of VIN on FleetOS
     vehicles: [{name, vin6, status, station?}]                    Cortex Fleet /vehicles (collector keeps only last 6)
     signout:  [{vanName, last4}]                                  station's TODAY tab (VAN NAME + LAST FOUR OF VIN only)
     Sheet IDs are chosen by live file title, not by remembered IDs:
       DII4 "DII4 Sign-Out Sheet"  1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk
       DII5 "DII5 Sign Out Sheet"  1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0
       Not used: "BRDZ Driver Ranking Scorecard" 1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc
     Station membership: Cortex vehicle's station when Cortex reports one, else presence on the station's sign-out sheet. */
  function matchVans(station, fleetos, vehicles, signout) {
    var by6 = {}, dup6 = {}, by4 = {}, dup4 = {};
    (vehicles || []).forEach(function (v) {
      var k = digits(v.vin6).slice(-6); if (k.length < 4) return;
      if (by6[k]) dup6[k] = 1; by6[k] = v;
      var k4c = last4(k);
      if (k4c.length === 4) { if (by4[k4c]) dup4[k4c] = 1; by4[k4c] = v; }
    });
    var so = {}, dupSo = {};
    (signout || []).forEach(function (r) {
      var k = last4(r.last4); if (!k || k.length !== 4) return;
      if (so[k] && so[k] !== String(r.vanName || '').trim()) dupSo[k] = 1;
      so[k] = String(r.vanName || '').trim();
    });
    var haveSignout = Object.keys(so).length > 0;
    var anyStationInfo = (vehicles || []).some(function (v) { return v.station; });
    var out = [], ambiguous = 0;
    (fleetos || []).forEach(function (f) {
      var k6 = digits(f.vin6 || f.name).slice(-6), k4 = k6.slice(-4);
      if (k4.length !== 4) return;
      // Prefer an exact last-6 match. Live FleetOS "Name" and Cortex vin.slice(-6) can
      // disagree on the first two digits while agreeing on the last four; in that case
      // use a unique last-four Cortex match so the van name and MAINTENANCE/PENDING status still attach.
      var v = (!dup6[k6] && by6[k6]) || (!dup4[k4] && by4[k4]) || null;
      var inStation;
      if (v && v.station) inStation = String(v.station).toUpperCase() === station;
      else if (haveSignout) inStation = so.hasOwnProperty(k4);
      else inStation = false;
      if (!inStation) return;
      if (dup6[k6] && dupSo[k4]) { ambiguous++; return; }
      var name = v && v.name && String(v.name).trim(), by = 'cortex';
      if (!name) { name = !dupSo[k4] ? so[k4] : ''; by = 'signout'; }
      if (placeholder(name)) { name = ''; }
      out.push({ f: f, name: name || ('van ending ' + k4), last4: k4, by: name ? by : 'none',
                 status: v ? String(v.status || '').toUpperCase() : '' });
    });
    return { vans: out, ambiguous: ambiguous, basis: anyStationInfo ? 'cortex' : (haveSignout ? 'signout' : 'none') };
  }

  function chargeCheck(station, st, input, readAtMs) {
    if (!input || input.unavailable) return { status: 'unavailable', reason: (input && input.unavailable) || 'Rivian FleetOS was not read' };
    var m = matchVans(station, input.fleetos, input.vehicles, input.signout);
    if (m.basis === 'none') return { status: 'unavailable', reason: 'could not tell which vans are at ' + station + ' (no Cortex station field and no sign-out sheet)' };
    if (!m.vans.length) return { status: 'unavailable', reason: 'no FleetOS vans matched ' + station + ' vans' };
    var vans = m.vans.map(function (x) {
      var f = x.f, dte = num(f.dte), soc = num(f.soc), lc = parseWhen(f.lastContact);
      var stale = lc === null || (readAtMs - lc) > CFG.staleHours * 3600000;
      var o = { name: x.name, last4: x.last4, matchedBy: x.by, cortexStatus: x.status || '',
                inMaintenance: x.status === 'MAINTENANCE',
                dte: dte, soc: soc, charging: String(f.charging || ''), chargingLabel: chargingLabel(f.charging),
                lastContact: lc === null ? '' : new Date(lc).toISOString() };
      if (dte === null || stale || String(f.dte).trim() === '-') { o.flag = 'noreading'; o.safe = null; return o; }
      o.safe = safeMiles(dte);
      if (o.safe < st.lo || (soc !== null && soc < CFG.minSocPct)) o.flag = 'red';
      else if (o.safe < st.avg) o.flag = 'orange';
      else if (o.safe < st.hi) o.flag = 'yellow';
      else o.flag = 'ok';
      return o;
    });
    var order = { red: 0, orange: 1, yellow: 2, noreading: 3, ok: 4 };
    vans.sort(function (a, b) { return order[a.flag] - order[b.flag] || ((a.dte === null ? 1e9 : a.dte) - (b.dte === null ? 1e9 : b.dte)) || a.name.localeCompare(b.name); });
    var counts = { ok: 0, yellow: 0, orange: 0, red: 0, noreading: 0 };
    vans.forEach(function (v) { counts[v.flag]++; });
    var maintenance = 0; vans.forEach(function (v) { if (v.inMaintenance) maintenance++; });
    return { status: 'ok', readAt: new Date(readAtMs).toISOString(), vans: vans, counts: counts,
             charged: counts.ok, partly: counts.yellow + counts.orange, uncharged: counts.red,
             maintenance: maintenance, ambiguous: m.ambiguous, matchBasis: m.basis };
  }

  /* Long-route recommendations: every EDV route of 100+ planned miles, longest first, each van used once.
     Eligible = has a reading, not red, not in maintenance, not PENDING, and safe miles >= route miles.
     Maintenance vans stay in the charge counts; they are never recommended. */
  function recommend(longList, charge) {
    if (!charge || charge.status !== 'ok') return { status: 'unavailable', picks: [], long: (longList || []).length, covered: 0, uncovered: (longList || []).length };
    var pool = charge.vans.filter(function (v) {
      return v.flag !== 'noreading' && v.flag !== 'red' && v.safe !== null && !v.inMaintenance &&
             v.cortexStatus !== 'MAINTENANCE' && v.cortexStatus !== 'PENDING';
    }).sort(function (a, b) { return b.safe - a.safe || a.name.localeCompare(b.name); });
    var used = {}, left = pool.length;
    var picks = (longList || []).map(function (r) {
      for (var i = 0; i < pool.length; i++) {
        var v = pool[i]; if (used[i]) continue;
        if (v.safe >= r.miles) {
          used[i] = 1; left--;
          return { code: r.code, miles: r.miles, van: { name: v.name, last4: v.last4, safe: v.safe, dte: v.dte, soc: v.soc, chargingLabel: v.chargingLabel }, margin: v.safe - r.miles };
        }
        var note = left ? 'No charged van has enough range for this route' : 'No remaining charged van — all suitable vans are already suggested for longer routes';
        return { code: r.code, miles: r.miles, van: null, note: note };
      }
      return { code: r.code, miles: r.miles, van: null, note: 'No remaining charged van — all suitable vans are already suggested for longer routes' };
    });
    var uncovered = picks.filter(function (p) { return !p.van; }).length;
    return { status: 'ok', picks: picks, long: picks.length, covered: picks.length - uncovered, uncovered: uncovered };
  }

  /* ---------- whole snapshot ---------- */
  /* opts: { station, date, nowMs, miles:{rows, file, postedAt, fileId}, cortex:{routes, readAt}, charge:{fleetos, vehicles, signout, readAt} | {unavailable:'reason'}, revision }
     Returns { ok:true, snapshot } or { ok:false, reason } (nothing goes in the portal on ok:false). */
  function build(opts) {
    var station = String(opts.station || '').toUpperCase(), cfg = STATIONS[station];
    if (!cfg) return { ok: false, reason: 'unknown station' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(opts.date))) return { ok: false, reason: 'bad date' };
    var nr = noRouteDay(opts.date); if (nr) return { ok: false, reason: 'no routes today (' + nr + ')', noRouteDay: nr };
    if (!opts.miles || !opts.miles.rows || !opts.miles.rows.length) return { ok: false, reason: 'miles file missing or empty' };
    if (!opts.cortex || !opts.cortex.routes || !opts.cortex.routes.length) return { ok: false, reason: 'no Cortex route data' };
    var br = buildRoutes(opts.miles.rows, opts.cortex.routes);
    if (!br.routes.length) return { ok: false, reason: 'no EDV routes found in both the miles file and Cortex', mismatches: br.mismatches };
    var st = stats(br.routes), long = longRoutes(br.routes);
    var readAt = parseWhen(opts.charge && opts.charge.readAt) || opts.nowMs || Date.now();
    var charge = chargeCheck(station, st, opts.charge, readAt);
    var snap = {
      v: 1, station: station, date: opts.date, status: 'ok', builtAt: new Date(opts.nowMs || Date.now()).toISOString(),
      revision: opts.revision || 1,
      miles: { file: String(opts.miles.file || ''), kind: cfg.file, postedAt: opts.miles.postedAt || '', fileId: opts.miles.fileId || '' },
      cortexReadAt: opts.cortex.readAt || '',
      routes: br.routes, stats: st, longRoutes: long, mismatches: br.mismatches,
      charge: charge, recommend: recommend(long, charge),
      rules: { margin: 'route +10% +15 mi left at return', safe: 'floor((Distance to Empty - 15) / 1.1)', minSocPct: CFG.minSocPct, staleHours: CFG.staleHours, longRouteMinMi: CFG.longRouteMinMi }
    };
    if (opts.example) snap.example = true;
    return { ok: true, snapshot: snap };
  }

  /* Revision rule (Q7): re-run when a newer miles file is posted than the one the current snapshot used. */
  function isNewerFile(current, candidate) {
    if (!candidate) return false;
    if (!current || !current.miles) return true;
    var a = parseWhen(current.miles.postedAt), b = parseWhen(candidate.postedAt);
    if (a !== null && b !== null) return b > a;
    return !!candidate.fileId && candidate.fileId !== current.miles.fileId;
  }

  return { STATIONS: STATIONS, CFG: CFG, noRouteDay: noRouteDay, code: code, safeMiles: safeMiles, chargingLabel: chargingLabel,
           buildRoutes: buildRoutes, stats: stats, longRoutes: longRoutes, matchVans: matchVans, chargeCheck: chargeCheck,
           recommend: recommend, build: build, isNewerFile: isNewerFile };
});
