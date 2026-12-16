/*ENGINE-START*/
/* BRDZ Van Affinity engine: pure functions, no DOM, no network. Shared by the code block, the tests and the pipeline. */
var VAEngine = (function () {
  'use strict';
  var TYPES = ['EDV', 'XL', 'L', 'CDV'];
  var TYPE_NAME = { EDV: 'EDV', XL: 'Extra large', L: 'Large', CDV: 'CDV' };
  var DEFAULTS = { windowDays: 30, minRuns: 1, nurseryTypes: ['XL', 'L'] };

  function normName(n) {
    return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  /* Van size from any of: Cortex serviceType, sign-out VAN SIZE, a type code. */
  function vanType(s) {
    var t = String(s || '').trim();
    if (!t) return '';
    var u = t.toUpperCase();
    if (u === 'EDV' || /RIVIAN|ELECTRIC/.test(u)) return 'EDV';
    if (u === 'CDV' || /CUSTOM DELIVERY/.test(u)) return 'CDV';
    if (u === 'XL' || /EXTRA LARGE/.test(u)) return 'XL';
    if (u === 'L' || /LARGE VAN/.test(u)) return 'L';
    return '';
  }
  /* Route service type -> {kind, allowed[]}. Nursery and On-Road Experience = nursery (XL or L), Clifford Dec 11 2026. */
  function routeRule(r, cfg) {
    cfg = cfg || DEFAULTS;
    var svc = String(r.svc || '');
    var code = String(r.code || '').toUpperCase();
    if (/^TX/.test(code) || /cycle\s*0/i.test(svc)) return { kind: 'CYCLE0', allowed: [], label: 'Cycle 0 (ignored)' };
    if (+r.nurseryLevel > 0 || /nursery/i.test(svc)) return { kind: 'NURSERY', allowed: cfg.nurseryTypes.slice(), label: 'Nursery' + (+r.nurseryLevel > 0 ? ' L' + (+r.nurseryLevel) : '') };
    if (/on-?road experience/i.test(svc)) return { kind: 'NURSERY', allowed: cfg.nurseryTypes.slice(), label: 'On-Road Experience (nursery)' };
    var t = vanType(svc);
    if (t) return { kind: t, allowed: [t], label: TYPE_NAME[t] + ' route' };
    return { kind: 'UNKNOWN', allowed: [], label: svc || 'Unknown route type' };
  }
  function driverKey(tid, name) { return tid ? 't:' + String(tid).toUpperCase() : 'n:' + normName(name); }
  function addDays(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  /* history rows: {date, tid, name, vin4}. Returns {key: {vin4: {runs, last}}} counting distinct days in [today-windowDays, today-1]. */
  function buildAffinity(history, today, cfg) {
    cfg = cfg || DEFAULTS;
    var from = addDays(today, -cfg.windowDays), aff = {}, seen = {};
    (history || []).forEach(function (h) {
      var d = String(h.date || '').slice(0, 10), v = String(h.vin4 || '').trim();
      if (!d || !v || d < from || d >= today) return;
      var keys = [];
      if (h.tid) keys.push(driverKey(h.tid));
      if (h.name) keys.push(driverKey('', h.name));
      keys.forEach(function (k) {
        var s = k + '|' + v + '|' + d;
        if (seen[s]) return; seen[s] = 1;
        var a = aff[k] || (aff[k] = {}), e = a[v] || (a[v] = { runs: 0, last: '' });
        e.runs++; if (d > e.last) e.last = d;
      });
    });
    return { aff: aff, from: from, to: addDays(today, -1) };
  }
  function histFor(affinity, route) {
    var a = route.tid && affinity[driverKey(route.tid)];
    if (!a || !Object.keys(a).length) a = affinity[driverKey('', route.driver)];
    return a || {};
  }
  /* Driver's vans of a type, best first: runs desc, most recent desc, van name. */
  function ranked(h, fleetByVin, type) {
    return Object.keys(h).filter(function (v) { return fleetByVin[v] && fleetByVin[v].type === type; })
      .map(function (v) { return { vin4: v, runs: h[v].runs, last: h[v].last }; })
      .sort(function (a, b) { return b.runs - a.runs || (b.last > a.last ? 1 : b.last < a.last ? -1 : 0) || String(fleetByVin[a.vin4].name).localeCompare(String(fleetByVin[b.vin4].name)); });
  }
  function vanState(v) { return v.grounded ? 'grounded' : v.unavailable ? 'unavailable' : v.lastResort ? 'lastResort' : 'ok'; }

  /*
   recommend(input) -> {rows, fleet, vanOwner, summary}
   input: { today:'YYYY-MM-DD', routes:[{code, driver, tid, svc, nurseryLevel}], fleet:[{vin4, name, type, grounded, lastResort, unavailable, status}],
            history:[{date, tid, name, vin4}], overrides:[{code, vin4, at}] (vin4 '' = dispatcher chose no van), cfg }
  */
  function recommend(input) {
    var cfg = Object.assign({}, DEFAULTS, input.cfg || {});
    var fleet = (input.fleet || []).filter(function (v) { return v.vin4 && TYPES.indexOf(v.type) >= 0; });
    var byVin = {}; fleet.forEach(function (v) { byVin[v.vin4] = v; });
    var A = buildAffinity(input.history, input.today, cfg);
    var rows = [];
    (input.routes || []).forEach(function (r) {
      var rule = routeRule(r, cfg);
      if (rule.kind === 'CYCLE0') return;
      var h = histFor(A.aff, r), top = {};
      TYPES.forEach(function (t) { top[t] = ranked(h, byVin, t); });
      var cand = [];
      rule.allowed.forEach(function (t) { cand = cand.concat(top[t]); });
      cand.sort(function (a, b) { return b.runs - a.runs || (b.last > a.last ? 1 : b.last < a.last ? -1 : 0); });
      var total = cand.reduce(function (s, c) { return s + c.runs; }, 0);
      rows.push({ code: r.code, driver: r.driver, tid: r.tid || '', svc: r.svc || '', rule: rule, top: top, cand: cand, total: total,
        vin4: '', runs: 0, rank: -1, kind: '', why: '', flag: '', override: false });
    });
    rows.sort(function (a, b) { return String(a.code).localeCompare(String(b.code), 'en', { numeric: true }); });
    var byCode = {}; rows.forEach(function (r) { byCode[r.code] = r; });
    var owner = {};          // vin4 -> code
    function give(row, vin4, kind, rank, runs) { row.vin4 = vin4; row.kind = kind; row.rank = rank; row.runs = runs || 0; owner[vin4] = row.code; }
    function nm(v) { return byVin[v] ? byVin[v].name : v; }

    /* 1. Saved overrides are fixed first (oldest first; a later override of the same van wins). */
    var notes = [], ovs = (input.overrides || []).slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0); }), ovByCode = {};
    ovs.forEach(function (o) { if (byCode[o.code]) ovByCode[o.code] = o; });
    Object.keys(ovByCode).map(function (c) { return ovByCode[c]; }).sort(function (a, b) { return (a.at || 0) - (b.at || 0); }).forEach(function (o) {
      var row = byCode[o.code], v = byVin[o.vin4];
      row.override = true;
      if (!o.vin4) { row.kind = 'manualBlank'; row.why = 'Dispatch chose no van'; return; }
      if (!v) { row.override = false; notes.push(o.code + ': saved override ' + o.vin4 + ' is no longer in the fleet list, so it was dropped.'); return; }
      if (v.grounded || v.unavailable) { row.override = false; notes.push(o.code + ': saved override ' + v.name + ' is now ' + (v.grounded ? 'grounded' : 'unavailable') + ', so it was dropped.'); return; }
      if (row.rule.allowed.indexOf(v.type) < 0) { row.override = false; notes.push(o.code + ': saved override ' + v.name + ' is not service-type compliant, so it was dropped.'); return; }
      if (owner[o.vin4]) { var prev = byCode[owner[o.vin4]]; prev.vin4 = ''; prev.kind = ''; prev.override = false; notes.push(prev.code + ': saved override lost ' + v.name + ' to a later override for ' + o.code + '.'); }
      var hc = row.cand.filter(function (c) { return c.vin4 === o.vin4; })[0];
      give(row, o.vin4, 'override', hc ? row.cand.indexOf(hc) : -1, hc ? hc.runs : 0);
      row.why = 'Set by dispatch' + (v.lastResort ? ' (Last Resort van)' : '');
    });
    var open = function (r) { return !r.vin4 && !r.override && r.rule.allowed.length; };

    /* 2. Affinity match: highest run count first, across the whole station. Last Resort, grounded and unavailable vans are skipped. */
    var pairs = [];
    rows.forEach(function (r) {
      if (!open(r)) return;
      r.cand.forEach(function (c, i) { if (c.runs >= cfg.minRuns && vanState(byVin[c.vin4]) === 'ok') pairs.push({ r: r, c: c, i: i }); });
    });
    pairs.sort(function (a, b) {
      return b.c.runs - a.c.runs || (b.c.runs / (b.r.total || 1)) - (a.c.runs / (a.r.total || 1)) || a.i - b.i ||
        (b.c.last > a.c.last ? 1 : b.c.last < a.c.last ? -1 : 0) || String(a.r.code).localeCompare(String(b.r.code), 'en', { numeric: true });
    });
    pairs.forEach(function (p) { if (!p.r.vin4 && !owner[p.c.vin4]) give(p.r, p.c.vin4, p.i === 0 ? 'top' : 'fallback', p.i, p.c.runs); });

    /* 3. Free non-Last-Resort van of an allowed type (no familiar van left). Nursery: driver's most-driven of XL/L first, else the configured order. */
    function free(types, lr) {
      return fleet.filter(function (v) { return types.indexOf(v.type) >= 0 && !owner[v.vin4] && !v.grounded && !v.unavailable && (!!v.lastResort === lr); })
        .sort(function (a, b) { return types.indexOf(a.type) - types.indexOf(b.type) || String(a.name).localeCompare(String(b.name)); });
    }
    function typeOrder(r) {
      if (r.rule.allowed.length < 2) return r.rule.allowed;
      var sums = {}; r.rule.allowed.forEach(function (t) { sums[t] = r.top[t].reduce(function (s, c) { return s + c.runs; }, 0); });
      return r.rule.allowed.slice().sort(function (a, b) { return sums[b] - sums[a] || r.rule.allowed.indexOf(a) - r.rule.allowed.indexOf(b); });
    }
    /* Routes that can use only one van type are served before flexible ones (nursery / On-Road Experience: XL or L), so a flexible
       route does not take the scarce type while its other type is free. */
    var rigidFirst = rows.filter(function (r) { return r.rule.allowed.length === 1; }).concat(rows.filter(function (r) { return r.rule.allowed.length !== 1; }));
    rigidFirst.forEach(function (r) { if (!open(r)) return; var f = free(typeOrder(r), false); if (f.length) give(r, f[0].vin4, 'pool', -1, 0); });

    /* 3b. Avoid Last Resort by moving a flexible route (nursery / On-Road Experience) off a normal van that a still-open
       single-type route needs, onto a free normal van of its other allowed type. Dispatch overrides are never moved.
       Clifford Dec 11 2026: never recommend a Last Resort van while another compliant van is free. */
    rows.forEach(function (need) {
      if (!open(need) || need.rule.allowed.length !== 1) return;
      var want = need.rule.allowed[0];
      var flex = rows.filter(function (f) {
        if (f === need || !f.vin4 || f.override || f.rule.allowed.length < 2 || f.rule.allowed.indexOf(want) < 0) return false;
        var v = byVin[f.vin4]; return v && v.type === want && !v.lastResort && !v.grounded && !v.unavailable;
      }).sort(function (a, b) { return (a.runs - b.runs) || String(b.code).localeCompare(String(a.code), 'en', { numeric: true }); });
      for (var k = 0; k < flex.length && open(need); k++) {
        var f = flex[k], alts = free(typeOrder(f).filter(function (t) { return t !== want; }), false);
        if (!alts.length) continue;
        var moved = f.vin4;
        delete owner[moved];
        give(f, alts[0].vin4, 'pool', -1, 0);
        f.movedFor = need.code;
        give(need, moved, 'pool', -1, 0);
      }
    });

    /* 4. Last Resort vans, only after every other van of the type is taken: familiar Last Resort vans first, then any. */
    var lrPairs = [];
    rows.forEach(function (r) { if (!open(r)) return; r.cand.forEach(function (c, i) { var v = byVin[c.vin4]; if (v.lastResort && !v.grounded && !v.unavailable) lrPairs.push({ r: r, c: c, i: i }); }); });
    lrPairs.sort(function (a, b) { return b.c.runs - a.c.runs || a.i - b.i; });
    lrPairs.forEach(function (p) { if (!p.r.vin4 && !owner[p.c.vin4]) give(p.r, p.c.vin4, 'lastResort', p.i, p.c.runs); });
    rows.forEach(function (r) { if (!open(r)) return; var f = free(typeOrder(r), true); if (f.length) give(r, f[0].vin4, 'lastResort', -1, 0); });

    /* 5. Explain every row. */
    rows.forEach(function (r) {
      if (r.kind === 'override' || r.kind === 'manualBlank') return;
      if (!r.rule.allowed.length) { r.kind = 'unknownType'; r.flag = 'Unknown route type "' + r.rule.label + '": pick by hand'; return; }
      var skipped = [], lim = r.rank >= 0 ? r.rank : r.cand.length;
      for (var i = 0; i < lim; i++) {
        var c = r.cand[i], v = byVin[c.vin4], s = vanState(v), lab = '#' + (i + 1) + ' ' + v.name;
        if (s === 'grounded') skipped.push(lab + ' grounded');
        else if (s === 'unavailable') skipped.push(lab + ' ' + (v.status || 'not at this station'));
        else if (s === 'lastResort' && r.kind !== 'lastResort') skipped.push(lab + ' Last Resort');
        else if (owner[c.vin4] && owner[c.vin4] !== r.code) {
          var o = byCode[owner[c.vin4]];
          skipped.push(lab + ' taken by ' + o.driver + ' (' + (o.kind === 'override' ? 'set by dispatch' : o.runs + ' vs ' + c.runs) + ')');
        }
      }
      var lead = skipped.length ? skipped.join('; ') + ' \u2192 ' : '';
      if (r.kind === 'top') r.why = 'Top pick';
      else if (r.kind === 'fallback') r.why = lead + 'used #' + (r.rank + 1);
      else if (r.kind === 'pool') r.why = lead + (r.cand.length ? 'no familiar van free: ' : 'no history on this van type: ') + 'free ' + TYPE_NAME[byVin[r.vin4].type] + ' van' +
        (r.movedFor ? ' (moved from ' + TYPE_NAME[r.rule.allowed.filter(function (t) { return t !== byVin[r.vin4].type; })[0]] + ' so ' + r.movedFor + ' does not need a Last Resort van)' : '');
      else if (r.kind === 'lastResort') r.why = lead + 'LAST RESORT van: every other ' + TYPE_NAME[byVin[r.vin4].type] + ' van is taken';
      else {
        r.kind = 'notCompliant';
        r.flag = 'Not service-type compliant: no ' + r.rule.allowed.map(function (t) { return TYPE_NAME[t]; }).join(' or ') + ' van available';
        r.why = lead.replace(/ \u2192 $/, '');
      }
    });
    return { rows: rows, byVin: byVin, owner: owner, notes: notes, window: { from: A.from, to: A.to }, summary: summarize(rows) };
  }
  function summarize(rows) {
    var s = { routes: rows.length, top: 0, fallback: 0, pool: 0, lastResort: 0, notCompliant: 0, override: 0, blank: 0, unknownType: 0 };
    rows.forEach(function (r) {
      if (r.kind === 'override') s.override++;
      else if (r.kind === 'manualBlank' || r.kind === 'conflictBlank') s.blank++;
      else if (s[r.kind] !== undefined) s[r.kind]++;
    });
    return s;
  }
  /*
   Live override between Submits (Clifford rule 5): give vin4 to row `code`. If another row holds that van, that row is blanked
   and flagged so dispatch re-picks. Returns {result, blanked: {code, driver, van} | null}. Mutates result.
  */
  function applyOverride(result, code, vin4) {
    var row = result.rows.filter(function (r) { return r.code === code; })[0];
    if (!row) return { result: result, blanked: null, error: 'Unknown route ' + code };
    var v = vin4 ? result.byVin[vin4] : null;
    if (vin4 && !v) return { result: result, blanked: null, error: 'Unknown van' };
    if (v && (v.grounded || v.unavailable)) return { result: result, blanked: null, error: v.name + ' is ' + (v.grounded ? 'grounded' : 'not available') };
    if (v && row.rule.allowed.indexOf(v.type) < 0) return { result: result, blanked: null, error: v.name + ' is ' + TYPE_NAME[v.type] + ': not service-type compliant for this ' + row.rule.label };
    var blanked = null;
    if (row.vin4 && result.owner[row.vin4] === code) delete result.owner[row.vin4];
    if (vin4 && result.owner[vin4] && result.owner[vin4] !== code) {
      var other = result.rows.filter(function (r) { return r.code === result.owner[vin4]; })[0];
      blanked = { code: other.code, driver: other.driver, van: v.name };
      other.vin4 = ''; other.runs = 0; other.rank = -1; other.kind = 'conflictBlank'; other.override = false;
      other.flag = 'Blanked: ' + v.name + ' was given to ' + row.driver + ' (' + row.code + ') by dispatch. Pick another van.';
      other.why = '';
    }
    row.override = true; row.flag = '';
    if (vin4) {
      var hc = row.cand.filter(function (c) { return c.vin4 === vin4; })[0];
      row.vin4 = vin4; row.kind = 'override'; row.rank = hc ? row.cand.indexOf(hc) : -1; row.runs = hc ? hc.runs : 0;
      row.why = 'Set by dispatch' + (v.lastResort ? ' (Last Resort van)' : '');
      result.owner[vin4] = code;
    } else { row.vin4 = ''; row.kind = 'manualBlank'; row.runs = 0; row.rank = -1; row.why = 'Dispatch chose no van'; }
    result.summary = summarize(result.rows);
    return { result: result, blanked: blanked };
  }
  /* Vans a row may be given by hand: compliant types only; grounded/unavailable listed but disabled. */
  function choicesFor(result, code) {
    var row = result.rows.filter(function (r) { return r.code === code; })[0];
    if (!row) return [];
    var runs = {}; row.cand.forEach(function (c) { runs[c.vin4] = c.runs; });
    return Object.keys(result.byVin).map(function (k) { return result.byVin[k]; })
      .filter(function (v) { return row.rule.allowed.indexOf(v.type) >= 0; })
      .map(function (v) {
        var holder = result.owner[v.vin4] && result.owner[v.vin4] !== code ? result.rows.filter(function (r) { return r.code === result.owner[v.vin4]; })[0] : null;
        return { vin4: v.vin4, name: v.name, type: v.type, runs: runs[v.vin4] || 0, disabled: !!(v.grounded || v.unavailable),
          state: v.grounded ? 'grounded' : v.unavailable ? (v.status || 'unavailable') : v.lastResort ? 'Last Resort' : '', holder: holder ? holder.driver + ' ' + holder.code : '' };
      })
      .sort(function (a, b) { return (a.disabled - b.disabled) || (b.runs - a.runs) || (!!a.holder - !!b.holder) || String(a.name).localeCompare(String(b.name)); });
  }
  /* Fleet tab rows (objects with lower-case headers) -> engine fleet for one station. */
  function fleetFromRows(rows, station) {
    var t = function (x) { return String(x).toUpperCase() === 'TRUE'; };
    return (rows || []).filter(function (r) { return String(r.station).toUpperCase() === station && r.vin4; }).map(function (r) {
      var st = t(r.grounded) ? 'Grounded' + (r.cortex_status === 'GROUNDED' ? ' (Cortex)' : r.signout_status ? ' (sign-out: ' + r.signout_status + ')' : '')
        : t(r.unavailable) ? (r.unavailable_reason || 'Unavailable') : t(r.last_resort) ? 'Last Resort' : (r.signout_status || 'Operational');
      return { vin4: String(r.vin4), name: r.van_name || '#' + r.vin4, type: vanType(r.van_type), grounded: t(r.grounded), lastResort: t(r.last_resort), unavailable: t(r.unavailable), status: st, vin: /^[A-HJ-NPR-Z0-9]{17}$/i.test(String(r.vin || '').trim()) && String(r.vin).trim().slice(-4) === String(r.vin4) ? String(r.vin).trim().toUpperCase() : '', vanNo: /^\d{1,4}$/.test(String(r.van_no || '').trim()) ? String(+String(r.van_no).trim()) : '' };
    });
  }
  /* Late RTS snapshot JSON -> engine routes (TX / Cycle 0 dropped later by routeRule). */
  function routesFromSnapshot(snap) {
    return ((snap && snap.routes) || []).filter(function (r) { return r.code && !/^TX/i.test(r.code); }).map(function (r) {
      return { code: r.code, driver: r.driver || '', tid: (r.transporterIds && r.transporterIds.length === 1) ? r.transporterIds[0] : '', svc: r.svc || r.serviceTypeName || '', nurseryLevel: r.nurseryLevel || 0 };
    });
  }
  return { fleetFromRows: fleetFromRows, routesFromSnapshot: routesFromSnapshot, TYPES: TYPES, TYPE_NAME: TYPE_NAME, DEFAULTS: DEFAULTS, normName: normName, vanType: vanType, routeRule: routeRule,
    driverKey: driverKey, addDays: addDays, buildAffinity: buildAffinity, recommend: recommend, applyOverride: applyOverride, choicesFor: choicesFor, summarize: summarize };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = VAEngine;
/*ENGINE-END*/
