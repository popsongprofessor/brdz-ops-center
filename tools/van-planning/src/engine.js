/*ENGINE-START*/
/* Van Planning engine: pure functions, no DOM. Tested in Node (test/engine.test.js). */
var VP = (function () {
  'use strict';
  var WK = 7 / 30;                                   // monthly → weekly
  var PARAMS = {
    sweeperPct: 5, spares: 2, shop: 6, lookahead: 4, keepPaid: true,
    cost: { Merchants: 312.51, Budget: 319.95, LMR: 188.45, leaseMerchants: 312.51, leaseBudget: 319.95 },
    pcs: { rivian: 730, std: 670, cdv: 650, lmr: 1550, rentalBranded: 2070, rentalUnbranded: 1200, dspLease: 1200, dspOwned: 1200 },
    rentalLine: 'branded', dropOrder: ['Budget', 'Merchants', 'LMR'],
    insurancePerDay: 12.38, includeInsurance: true, acquireVendor: 'Merchants', acquireLeadDays: 7, merchantsNoticeBizDays: 2
  };
  var SHOP = { DII5: 6, DII4: 3 };
  /* Amazon PCS per van per month by station. PARAMS.pcs = DII4 PCS (printed 9/28/2026); DII5 = DII5 PCS (printed 9/9/2026). */
  var PCS_STATION = {
    DII5: { rivian: 600, std: 550, cdv: 525, lmr: 1400, rentalBranded: 1950, rentalUnbranded: 1125, dspLease: 1125, dspOwned: 1125 }
  };
  var PCS_CARD = { DII5: 'DII5 card, 9/9/2026', DII4: 'DII4 card, 9/28/2026' };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }
  function isObj(o) { return o && typeof o === 'object' && !Array.isArray(o); }
  function deepMerge(a, b) {
    var out = clone(a);
    if (!isObj(b)) return out;
    Object.keys(b).forEach(function (k) {
      if (b[k] === null || b[k] === undefined || b[k] === '') return;
      out[k] = isObj(b[k]) && isObj(out[k]) ? deepMerge(out[k], b[k]) : clone(b[k]);
    });
    return out;
  }
  function d0(s) { var p = String(s).slice(0, 10).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function addDays(s, n) { var d = d0(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  function minusBizDays(s, n) { var d = d0(s); while (n > 0) { d.setUTCDate(d.getUTCDate() - 1); var w = d.getUTCDay(); if (w !== 0 && w !== 6) n--; } return iso(d); }
  function md(s) { if (!s) return ''; var d = d0(s); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); }
  function normVendor(v) { v = String(v || '').trim().toLowerCase(); return v === 'merchants' ? 'Merchants' : v === 'budget' ? 'Budget' : v === 'lmr' ? 'LMR' : v ? v.charAt(0).toUpperCase() + v.slice(1) : ''; }

  /* Fleet from Cortex Vehicles export rows (van-list.csv / "Van List" tab). Vendor column is the source of truth, not the van name. */
  function fleetFromRows(rows, station) {
    var f = { branded: { rivian: 0, std: 0, cdv: 0 }, owned: 0, grounded: 0, total: 0, cohorts: [] }, key = {};
    rows.forEach(function (r) {
      if (String(r.stationCode).trim() !== station) return;
      f.total++;
      if (String(r.operationalStatus).toUpperCase() === 'GROUNDED') f.grounded++;
      var ot = String(r.ownershipType || '').toUpperCase(), kind = null, vendor = normVendor(r.vehicleProvider);
      if (ot === 'AMAZON_OWNED') {
        var s = String(r.serviceType || '');
        if (/rivian/i.test(s)) f.branded.rivian++; else if (/custom delivery/i.test(s)) f.branded.cdv++; else f.branded.std++;
        return;
      }
      if (ot === 'SELF_OWNED') { f.owned++; return; }
      if (ot === 'AMAZON_RENTAL') { kind = 'lmr'; vendor = 'LMR'; }
      else if (ot === 'LEASE') kind = 'lease';
      else kind = 'rental';
      var end = String(r.ownershipEndDate || '').slice(0, 10), k = vendor + '|' + kind + '|' + end;
      if (!key[k]) { key[k] = { vendor: vendor, kind: kind, end: end, count: 0, starts: [] }; f.cohorts.push(key[k]); }
      key[k].count++; key[k].starts.push(String(r.ownershipStartDate || '').slice(0, 10));   // activation date, one per van
    });
    var ko = { rental: 0, lease: 1, lmr: 2 };
    f.cohorts.forEach(function (c) { c.starts.sort(); });
    f.cohorts.sort(function (a, b) { return ko[a.kind] - ko[b.kind] || (a.vendor < b.vendor ? -1 : a.vendor > b.vendor ? 1 : 0) || (a.end < b.end ? -1 : a.end > b.end ? 1 : 0); });
    return f;
  }

  /* Amazon week code (Sunday start; W1 holds the year's first Thursday: 12/28/25 = W1, 12/6/26 = W50, 12/27/26 = W53, 1/3/27 = W1). Same rule as the Offer Forecast. */
  function weekCode(s) {
    var sun = d0(s); sun.setUTCDate(sun.getUTCDate() - sun.getUTCDay());
    var thu = new Date(sun.getTime()); thu.setUTCDate(thu.getUTCDate() + 4);
    var jan1 = new Date(Date.UTC(thu.getUTCFullYear(), 0, 1)), ft = new Date(jan1.getTime()); ft.setUTCDate(1 + ((4 - jan1.getUTCDay() + 7) % 7));
    var w1 = new Date(ft.getTime()); w1.setUTCDate(w1.getUTCDate() - w1.getUTCDay());
    var n = Math.round((sun - w1) / (7 * 864e5)) + 1; return 'W' + (n < 10 ? '0' : '') + n;
  }
  function sundayOf(s) { var d = d0(s); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return iso(d); }
  function blank(v) { return v === undefined || v === null || v === '' || (typeof v === 'number' && !isFinite(v)); }

  /* Live route commitments for one station keyed by Sunday date. Rows come from the Route Commitments tab (filled by the Cortex pull, or typed by hand).
     A row has a "Week of" date, or only a week code (W50…) that is mapped to a date through the embedded snapshot weeks. */
  function liveByDate(D, live, station) {
    var byDate = {}, codeToStart = {};
    D.weeks.forEach(function (w) { codeToStart[w.code] = w.start; });
    ((live && live.commitments) || []).forEach(function (c) {
      if (c.station !== station) return;
      var d = /^\d{4}-\d{2}-\d{2}$/.test(String(c.weekOf || '')) ? String(c.weekOf) : codeToStart[String(c.week || '').toUpperCase()];
      if (d) byDate[d] = c;
    });
    return byDate;
  }
  /* The rolling window both stations share: this week's Sunday (when `today` is given) through the last week any live row or the snapshot covers. */
  function windowOf(D, live, today) {
    var first = D.weeks[0].start, last = D.weeks[D.weeks.length - 1].start;
    ['DII5', 'DII4'].forEach(function (st) { Object.keys(liveByDate(D, live, st)).forEach(function (d) { if (d > last && !blank(liveByDate(D, live, st)[d].routes)) last = d; }); });
    var from = today ? sundayOf(today) : first;
    if (from > last) from = last;                       // never an empty window
    var out = []; for (var d = from; d <= last; d = addDays(d, 7)) out.push({ code: weekCode(d), start: d });
    return out;
  }

  /* Default inputs for a station: embedded snapshot, refreshed by live sheet data when present.
     live.today ('yyyy-mm-dd', Detroit) turns on the rolling window: finished weeks drop off, weeks Cortex has published since the snapshot are added. */
  function defaults(D, station, live) {
    live = live || {};
    var S = D.stations[station] || {}, weeks = [];
    var snapIx = {}; D.weeks.forEach(function (w, i) { snapIx[w.start] = i; });
    var com = liveByDate(D, live, station);
    var wr = {};
    (live.weeklyRoutes || []).forEach(function (r) { if (r.station === station) wr[String(r.weekOf).slice(0, 10)] = r.routes; });
    var lastR = null, lastA = null, win = windowOf(D, live, live.today), liveRoutes = 0;
    // carry-forward starts from the last snapshot week BEFORE the window so a rolled window never starts empty
    D.weeks.forEach(function (w, i) { if (w.start < win[0].start) { if (S.routes && !blank(S.routes[i])) lastR = num(S.routes[i], lastR); if (S.authorized && !blank(S.authorized[i])) lastA = num(S.authorized[i], lastA); } });
    win.forEach(function (w) {
      var i = snapIx[w.start], c = com[w.start] || {};
      var sr = i !== undefined && S.routes ? S.routes[i] : null, sa = i !== undefined && S.authorized ? S.authorized[i] : null;
      var r = blank(c.routes) ? num(sr, null) : num(c.routes, null), a = blank(c.authorized) ? num(sa, null) : num(c.authorized, null), carried = false, fromLive = !blank(c.routes);
      if (r === null || r === undefined) { r = lastR; carried = true; }
      if (a === null || a === undefined) { a = lastA !== null ? lastA : r; if (blank(c.authorized) && blank(sa)) carried = true; }
      lastR = r; lastA = a; if (fromLive) liveRoutes++;
      weeks.push({ code: i !== undefined ? D.weeks[i].code : w.code, start: w.start, routes: r, authorized: a, allowance: num(c.allowance, S.efrAllowance || 0), supplemental: num(c.supplemental, 0), carried: carried, routesLive: fromLive, weeklyRoutes: wr[w.start] !== undefined ? wr[w.start] : null });
    });
    var vl = (live.vanList || []).filter(function (r) { return r.stationCode === station; });
    var fleet = vl.length ? fleetFromRows(vl, station) : { branded: clone(S.branded), owned: S.owned, grounded: S.grounded, total: S.total, cohorts: clone(S.cohorts) };
    var p = clone(PARAMS); p.shop = SHOP[station] !== undefined ? SHOP[station] : PARAMS.shop;
    if (PCS_STATION[station]) p.pcs = deepMerge(p.pcs, PCS_STATION[station]);
        return { station: station, weeks: weeks, fleet: fleet, params: p, fleetSource: vl.length ? 'live' : 'snapshot', fleetAsOf: vl.length && vl[0].asOf ? String(vl[0].asOf) : '', fleetVans: vl.length || 0, routesSource: liveRoutes ? 'cortex' : 'snapshot', liveRouteWeeks: liveRoutes };
  }

  /* Apply a station's saved overrides: {params:{…}, weeks:{W50:{routes:…}}, fleet:{…}|null} */
  function merge(def, ov) {
    var inp = clone(def); ov = ov || {};
    inp.params = deepMerge(inp.params, ov.params || {});
    delete inp.params.insuranceFreeDays;                                  // older saves may carry it; free days are no longer used
    if (ov.params && Array.isArray(ov.params.dropOrder)) inp.params.dropOrder = ov.params.dropOrder.slice();
    inp.weeks.forEach(function (w) {
      var o = (ov.weeks || {})[w.code]; if (!o) return;
      ['routes', 'authorized', 'allowance', 'supplemental'].forEach(function (k) { if (o[k] !== undefined && o[k] !== null && o[k] !== '') { w[k] = num(o[k], w[k]); w.edited = true; } });
      if (o.spares !== undefined && o.spares !== null && o.spares !== '') w.sparesOv = Math.max(0, num(o.spares, 0));   // per-week spares override
    });
    if (ov.fleet) { inp.fleet = deepMerge(inp.fleet, ov.fleet); if (ov.fleet.cohorts) inp.fleet.cohorts = clone(ov.fleet.cohorts); inp.fleetEdited = true; }
    return inp;
  }

  function rentalRate(P) { return P.rentalLine === 'unbranded' ? P.pcs.rentalUnbranded : P.pcs.rentalBranded; }
  function unitCost(u, P) {
    if (u.kind === 'lmr') return P.cost.LMR;
    if (u.kind === 'lease') return num(P.cost['lease' + u.vendor], num(P.cost[u.vendor], P.cost.Merchants));
    return num(P.cost[u.vendor], P.cost.Merchants);
  }
  /* What Amazon pays for a week: EFR slots filled branded → LMR → DSP owned → rentals (Clifford 12/10).
     DSP leased is ignored as its own category: vendor-leased vans stay in the fleet count and are filled and paid with the rentals. */
  function payWeek(comp, efr, P) {
    var slots = Math.max(0, Math.min(efr, comp.total)), pay = 0, paid = {};
    function fill(name, n, monthly) { var k = Math.max(0, Math.min(n, slots)); slots -= k; paid[name] = k; pay += k * monthly * WK; }
    fill('rivian', comp.rivian, P.pcs.rivian); fill('std', comp.std, P.pcs.std); fill('cdv', comp.cdv, P.pcs.cdv);
    fill('lmr', comp.lmr, P.pcs.lmr); fill('owned', comp.owned, P.pcs.dspOwned);
    fill('rental', comp.rental + comp.lease, rentalRate(P));
    paid.lease = 0;                                   // no separate DSP-leased slot any more
    paid.leasedInRentals = Math.max(0, Math.min(comp.lease, paid.rental));   // leased vans that got a rental slot (informational)
    paid.total = Math.min(efr, comp.total);
    return { pay: pay, paid: paid };
  }
  function compOf(F, units) {
    var c = { rivian: F.branded.rivian, std: F.branded.std, cdv: F.branded.cdv, owned: F.owned, lmr: 0, lease: 0, rental: 0, Budget: 0, Merchants: 0 };
    units.forEach(function (u) { c[u.kind]++; if (u.kind === 'rental') c[u.vendor] = (c[u.vendor] || 0) + 1; });
    c.branded = c.rivian + c.std + c.cdv; c.total = c.branded + c.owned + units.length; return c;
  }
  function insWk(P) { return num(P.insurancePerDay, 0) * 7; }             // full-week insurance for one van
  /* Insurance is a flat $12.38 per van per day for every van in the fleet that week (Clifford 12/10: no free first 30 days). */
  function insOf(u, wStart, P) { return P.includeInsurance ? 7 * num(P.insurancePerDay, 0) : 0; }
  function costWeek(F, units, wStart, P) {
    var rent = 0, ins = 0; units.forEach(function (u) { rent += unitCost(u, P); ins += insOf(u, wStart, P); });
    if (P.includeInsurance) ins += (F.branded.rivian + F.branded.std + F.branded.cdv + F.owned) * 7 * num(P.insurancePerDay, 0);   // branded + owned: activated long ago
    return { rent: rent, ins: ins, total: rent + ins };
  }

  function compute(inp) {
    var P = inp.params, F = inp.fleet, W = inp.weeks, n = W.length;
    var brandedN = F.branded.rivian + F.branded.std + F.branded.cdv, id = 0;
    var units = [];
    F.cohorts.forEach(function (c) { for (var i = 0; i < num(c.count, 0); i++) units.push({ id: ++id, vendor: c.vendor, kind: c.kind, end: c.end || '', start: (c.starts && c.starts[i]) || '' }); });
    var start = units.slice();
    // spares: the station's box (default 2), or a per-week number typed in the Spares column
    var needs = W.map(function (w) { var r = num(w.routes, 0), sp = w.sparesOv !== undefined ? num(w.sparesOv, num(P.spares, 0)) : num(P.spares, 0); return { routes: r, sweepers: Math.ceil(r * Math.max(0, num(P.sweeperPct, 0)) / 100), spares: Math.max(0, sp), shop: num(P.shop, 0), sparesEdited: w.sparesOv !== undefined }; });
    needs.forEach(function (x) { x.need = x.routes + x.sweepers + x.spares + x.shop; });
    var efrs = W.map(function (w) { return Math.max(num(w.authorized, 0), brandedN) + num(w.allowance, 0) + num(w.supplemental, 0); });
    var rows = [], returns = [], acquires = [];
    var tot = { pay: 0, rent: 0, ins: 0, cost: 0, net: 0, holdPay: 0, holdRent: 0, holdIns: 0, holdNet: 0, buffer: 0, returned: 0, added: 0, returnedPaid: 0 };
    var holdComp = compOf(F, start);
    for (var i = 0; i < n; i++) {
      var w = W[i], need = needs[i].need, wEnd = addDays(w.start, 6), efr = efrs[i];
      var look = 0, lookEfr = 0;
      for (var j = i; j < Math.min(n, i + Math.max(1, P.lookahead)); j++) { look = Math.max(look, needs[j].need); lookEfr = Math.max(lookEfr, efrs[j]); }
      // keepPaid: never return a van Amazon is paying for -> fleet floor is max(van need, EFR) over the look-ahead window
      var target = P.keepPaid ? Math.max(look, lookEfr) : look;
      var cand = [];
      P.dropOrder.forEach(function (v, rank) {
        units.forEach(function (u) {
          var vend = u.kind === 'lmr' ? 'LMR' : u.vendor;
          if (vend !== v) return;
          if (u.kind === 'lease' && !(u.end && u.end <= wEnd)) return;          // leases only at/after their end date
          cand.push({ u: u, rank: rank });
        });
      });
      cand.sort(function (a, b) { return a.rank - b.rank || (a.u.end < b.u.end ? -1 : a.u.end > b.u.end ? 1 : 0); });   // earliest end date first; blank (short-term adds) first
      var before = compOf(F, units).total, onHand = before, ret = [];
      var preUnits = units.slice();
      while (onHand > target && cand.length) { var c = cand.shift(); ret.push(c.u); units.splice(units.indexOf(c.u), 1); onHand--; }
      var add = 0;
      if (onHand < need) {
        add = need - onHand;
        for (var a = 0; a < add; a++) units.push({ id: ++id, vendor: P.acquireVendor, kind: 'rental', end: '', start: w.start, added: w.code });
        acquires.push({ week: w.code, start: w.start, count: add, vendor: P.acquireVendor, orderBy: addDays(w.start, -P.acquireLeadDays), need: need, fleet: onHand });
        onHand += add;
      }
      if (ret.length) {
        var grp = {}, order = [];
        ret.forEach(function (u) {
          var label = u.kind === 'lmr' ? 'LMR' : u.vendor + (u.kind === 'lease' ? ' lease' : '');
          var g = grp[label] || (grp[label] = { label: label, vendor: u.kind === 'lmr' ? 'LMR' : u.vendor, kind: u.kind, count: 0, ends: [], units: [] });
          if (order.indexOf(label) < 0) order.push(label);
          g.count++; g.units.push(u); if (u.end) g.ends.push(u.end); if (u.added) g.adds = (g.adds || 0) + 1;
        });
        var tmp = preUnits.slice(), payNow = payWeek(compOf(F, tmp), efr, P).pay;
        order.forEach(function (k) {
          var g = grp[k], merch = g.vendor === 'Merchants';
          g.units.forEach(function (u) { tmp.splice(tmp.indexOf(u), 1); });
          var payAfter = payWeek(compOf(F, tmp), efr, P).pay;
          g.week = w.code; g.start = w.start;
          g.rentSaved = g.units.reduce(function (sum, u) { return sum + unitCost(u, P); }, 0);                        // vendor cost no longer paid, per week
          g.insSaved = g.units.reduce(function (sum, u) { return sum + insOf(u, w.start, P); }, 0);   // insurance no longer paid
          g.payLost = payNow - payAfter; payNow = payAfter;                                                                // PCS revenue lost, per week
          g.netSaved = g.rentSaved + g.insSaved - g.payLost;
          g.notice = merch ? 'Call Merchants by ' + md(minusBizDays(w.start, P.merchantsNoticeBizDays)) + ' (' + P.merchantsNoticeBizDays + ' business days) + PAVE audit' : 'Day-of return';
          g.callBy = merch ? minusBizDays(w.start, P.merchantsNoticeBizDays) : w.start;
          g.ends.sort();
          if (g.kind === 'lease') g.notice += ' · lease ended ' + g.ends.map(md).join(', ');
          delete g.units; returns.push(g);
        });
      }
      var comp = compOf(F, units), pw = payWeek(comp, efr, P), cw = costWeek(F, units, w.start, P);
      var thirdParty = units.filter(function (u) { return u.kind === 'rental' || u.kind === 'lease'; });
      var marginal = thirdParty.length ? thirdParty.reduce(function (sum, u) { return sum + unitCost(u, P); }, 0) / thirdParty.length : P.cost.Merchants;
      var bufferVans = Math.max(0, Math.min(need, onHand) - efr);
      var bufferCost = bufferVans * (marginal + (P.includeInsurance ? insWk(P) : 0));
      var hp = payWeek(holdComp, efr, P), hc = costWeek(F, start, w.start, P), holdNet = hp.pay - hc.total, net = pw.pay - cw.total;
      var row = {
        code: w.code, start: w.start, end: wEnd, routes: needs[i].routes, authorized: w.authorized, allowance: w.allowance, supplemental: w.supplemental,
        carried: !!w.carried, edited: !!w.edited, weeklyRoutes: w.weeklyRoutes,
        efr: efr, need: need, needParts: needs[i], target: target, onHand: onHand, gap: onHand - need, returned: ret.length, added: add,
        comp: comp, paid: pw.paid, paidRentals: pw.paid.rental, efrPaysRentals: pw.paid.rental > 0,
        paidReturned: Math.max(0, Math.min(efr, before) - Math.max(onHand - add, 0)),
        unpaid: Math.max(0, onHand - efr),
        bufferVans: bufferVans, extraVans: bufferVans, bufferCost: bufferCost,
        fleetBefore: before, action: add - ret.length, fleetAfter: onHand,             // fleet at the station this week, the action, the fleet after it
        sweepers: needs[i].sweepers, spares: needs[i].spares, shop: needs[i].shop, leases: comp.lease, pay: pw.pay, rent: cw.rent, ins: cw.ins, cost: cw.total, net: net,
        holdPay: hp.pay, holdRent: hc.rent, holdIns: hc.ins, holdNet: holdNet, vsHold: net - holdNet
      };
      rows.push(row);
      tot.pay += pw.pay; tot.rent += cw.rent; tot.ins += cw.ins; tot.cost += cw.total; tot.net += net;
      tot.holdPay += hp.pay; tot.holdRent += hc.rent; tot.holdIns += hc.ins; tot.holdNet += holdNet;
      tot.buffer += bufferCost; tot.returned += ret.length; tot.added += add; tot.returnedPaid += row.paidReturned;
    }
    // savings = change in net profit vs keeping today's fleet = lost PCS pay (negative) + rent saved + insurance saved
    tot.vsHold = tot.net - tot.holdNet;
    tot.payDelta = tot.pay - tot.holdPay; tot.rentSaved = tot.holdRent - tot.rent; tot.insSaved = tot.holdIns - tot.ins;
    var last = rows[rows.length - 1];
    tot.steadyWeekly = last ? last.vsHold : 0;
    return { station: inp.station, brandedN: brandedN, startFleet: holdComp, rows: rows, returns: returns, acquires: acquires, totals: tot, rentalRateWeekly: rentalRate(P) * WK, insWeekly: insWk(P) };
  }

  /* ===== Fleet history (new 12/10): what the fleet really did in a week that has ended, priced with the same rate card as the forecast. =====
     Tracking starts with the week of 12/13/2026. A history row (Van History tab) holds the week's counts; money is computed here, never stored. */
  var HISTORY_START = '2026-12-13';
  /* Vans the tool holds in the week that starts on `weekOf`: activated by the end of that week and not past their end date before it began.
     Returns the Van History counts. Reference version of what VanTool.gs records (the tests compare the two). */
  function onHandWeek(F, weekOf, all) {   // all = true: every van in F, no date filter (a dashboard capture)
    var wEnd = all ? '' : addDays(weekOf, 6), c = { rivian: num(F.branded.rivian, 0), std: num(F.branded.std, 0), cdv: num(F.branded.cdv, 0), lmr: 0, owned: num(F.owned, 0), budget: 0, merchants: 0, other: 0, leasedBudget: 0, leasedMerchants: 0 };
    (F.cohorts || []).forEach(function (co) {
      for (var i = 0; i < num(co.count, 0); i++) {
        var st = (co.starts && co.starts[i]) || '';
        if (!all && st && st > wEnd) continue;
        if (!all && co.end && co.end < weekOf) continue;
        if (co.kind === 'lmr') c.lmr++;
        else if (co.kind === 'lease') { if (co.vendor === 'Budget') c.leasedBudget++; else c.leasedMerchants++; }
        else if (co.vendor === 'Budget') c.budget++; else if (co.vendor === 'Merchants') c.merchants++; else c.other++;
      }
    });
    return c;
  }
  /* Past weeks for ONE station from history rows (any order). Rows: {code, weekOf, routes, authorized, allowance, supplemental, efr, rivian, std, cdv, lmr, owned, budget, merchants, other, leasedBudget, leasedMerchants}. */
  function history(rows, P) {
    return (rows || []).slice().sort(function (a, b) { return a.weekOf < b.weekOf ? -1 : a.weekOf > b.weekOf ? 1 : 0; }).map(function (r) {
      var rental = num(r.budget, 0) + num(r.merchants, 0) + num(r.other, 0), lease = num(r.leasedBudget, 0) + num(r.leasedMerchants, 0);
      var comp = { rivian: num(r.rivian, 0), std: num(r.std, 0), cdv: num(r.cdv, 0), lmr: num(r.lmr, 0), owned: num(r.owned, 0), rental: rental, lease: lease };
      comp.total = comp.rivian + comp.std + comp.cdv + comp.lmr + comp.owned + rental + lease;
      comp.vBudget = num(r.budget, 0) + num(r.leasedBudget, 0); comp.vMerch = num(r.merchants, 0) + num(r.other, 0) + num(r.leasedMerchants, 0);   // rentals + vendor-leased by vendor, for the table
      var efr = num(r.efr, 0), pw = payWeek(comp, efr, P);
      var rent = num(r.budget, 0) * P.cost.Budget + (num(r.merchants, 0) + num(r.other, 0)) * P.cost.Merchants + num(r.lmr, 0) * P.cost.LMR
               + num(r.leasedBudget, 0) * num(P.cost.leaseBudget, P.cost.Budget) + num(r.leasedMerchants, 0) * num(P.cost.leaseMerchants, P.cost.Merchants);
      var ins = P.includeInsurance ? comp.total * insWk(P) : 0;
      return { station: r.station, code: r.code, weekOf: r.weekOf, routes: r.routes, efr: efr, vans: comp.total, comp: comp, paid: pw.paid.total, paidRentals: pw.paid.rental, pay: pw.pay, rent: rent, ins: ins, cost: rent + ins, net: pw.pay - rent - ins, source: r.source || '' };
    });
  }
  /* Both stations: sum by week (a week only one station recorded is shown with stations = 1 so the view can say so). */
  function combineHistory(lists) {
    var by = {}, order = [];
    lists.forEach(function (rows) { (rows || []).forEach(function (p) {
      var c = by[p.weekOf]; if (!c) { c = by[p.weekOf] = { code: p.code, weekOf: p.weekOf, routes: 0, efr: 0, vans: 0, paid: 0, paidRentals: 0, pay: 0, rent: 0, ins: 0, cost: 0, net: 0, stations: 0, comp: { rivian: 0, std: 0, cdv: 0, lmr: 0, owned: 0, rental: 0, lease: 0, vBudget: 0, vMerch: 0 } }; order.push(p.weekOf); }
      ['routes', 'efr', 'vans', 'paid', 'paidRentals', 'pay', 'rent', 'ins', 'cost', 'net'].forEach(function (k) { c[k] += num(p[k], 0); }); c.stations++;
      Object.keys(c.comp).forEach(function (k) { c.comp[k] += num(p.comp && p.comp[k], 0); });
    }); });
    return order.sort().map(function (k) { return by[k]; });
  }
  /* Running total of net, week by week (rows already in week order). */
  function runningTotal(rows) { var t = 0; return (rows || []).map(function (r) { t += r.net; return Object.assign({}, r, { running: t }); }); }

  /* ===== Look back (new 12/14, Clifford): the two weeks that have just ended, read-only. =====
     Per week and station: the busiest day across Route Target (Okami), Flex-up Route Target and the routes actually completed, the same van-need
     formula as the plan (routes + sweepers + spares + shop), Amazon's real EFR for that week, and "paid vans" = max(EFR, the most routes actually
     completed on one day, sweepers not counted). The money is priced exactly like Fleet history (current rate card, paid vans in place of EFR).
     Inputs are real reads only: live.weekActuals (the "Week Actuals" tab the Cortex pull writes) or D.pastWeeks (the 12/14 read embedded in the page),
     and the fleet from live.fleetCounts (a dashboard capture made that week), live.history (Van History) or the embedded Cortex Vehicles export when
     it was taken within a week after the week ended. A missing piece is reported as missing, never filled in. */
  var DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function numList(v) {
    if (Array.isArray(v)) return v.map(function (x) { return blank(x) || x === '-' ? null : num(x, null); });
    if (blank(v)) return null;
    return String(v).split(/[,;|]/).map(function (x) { x = x.trim(); return x === '' || x === '-' ? null : num(x, null); });
  }
  function actualsFor(D, live, st, weekOf) {
    var hit = null;
    ((live && live.weekActuals) || []).forEach(function (r) { if (r.station === st && String(r.weekOf).slice(0, 10) === weekOf && (!hit || String(r.asOf) > String(hit.asOf))) hit = r; });
    if (hit) return Object.assign({ from: 'live' }, hit);
    var seed = null; (D.pastWeeks || []).forEach(function (r) { if (r.station === st && r.weekOf === weekOf) seed = r; });
    return seed ? Object.assign({ from: 'embedded' }, seed) : null;
  }
  var COUNT_KEYS = ['rivian', 'std', 'cdv', 'lmr', 'owned', 'budget', 'merchants', 'other', 'leasedBudget', 'leasedMerchants'];
  function etDay(t) { var d = new Date(t); if (isNaN(d)) return String(t).slice(0, 10); return d.toLocaleDateString('en-CA', { timeZone: 'America/Detroit' }); }
  function fleetForWeek(D, live, st, weekOf) {
    var wEnd = addDays(weekOf, 6), cap = null;
    ((live && live.fleetCounts) || []).forEach(function (r) {
      if (r.station !== st || String(r.weekOf).slice(0, 10) !== weekOf || ['ok', 'list only'].indexOf(String(r.check || '').toLowerCase()) < 0) return;
      if (!cap || String(r.asOf) > String(cap.asOf)) cap = r;
    });
    if (cap) { var c = {}; COUNT_KEYS.forEach(function (k) { c[k] = num(cap.counts && cap.counts[k], 0); }); return { counts: c, grounded: blank(cap.grounded) ? null : num(cap.grounded, null), source: 'Fleet dashboard capture ' + md(etDay(cap.asOf)) + ' (during the week)' }; }
    var h = null; ((live && live.history) || []).forEach(function (r) { if (r.station === st && String(r.weekOf).slice(0, 10) === weekOf) h = r; });
    if (h) { var c2 = {}; COUNT_KEYS.forEach(function (k) { c2[k] = num(h[k], 0); }); return { counts: c2, grounded: null, source: 'Van History: ' + (h.source || 'recorded week') }; }
    var S = D.stations && D.stations[st], snap = String(D.asOf || '').slice(0, 10);
    if (S && snap > wEnd && snap <= addDays(wEnd, 7)) {
      var F = { branded: S.branded, owned: S.owned, cohorts: S.cohorts };
      return { counts: onHandWeek(F, weekOf), grounded: null, source: 'Cortex Vehicles export ' + md(snap) + ' (vans activated by ' + md(wEnd) + ')' };
    }
    return null;
  }
  function lookbackWeek(D, live, st, P, weekOf) {
    var code = weekCode(weekOf), a = actualsFor(D, live, st, weekOf), fl = fleetForWeek(D, live, st, weekOf), missing = [];
    var row = { station: st, code: code, weekOf: weekOf, end: addDays(weekOf, 6), actuals: a, fleetSource: fl ? fl.source : '', missing: missing };
    var ok = [], fx = [], dn = [];
    if (a) { ok = numList(a.okami) || []; fx = numList(a.flexUp) || []; dn = numList(a.completed) || []; }
    var days = [], peak = null, maxDone = null;
    for (var i = 0; i < 7; i++) {
      var d = { date: addDays(weekOf, i), day: DAY[i], okami: blank(ok[i]) ? null : ok[i], flexUp: blank(fx[i]) ? null : fx[i], completed: blank(dn[i]) ? null : dn[i] };
      d.scheduled = a ? ((numList(a.scheduled) || [])[i]) : null; if (blank(d.scheduled)) d.scheduled = null;
      days.push(d);
      [['okami', 'Okami'], ['flexUp', 'Flex-up'], ['completed', 'Actual']].forEach(function (k) { if (d[k[0]] !== null && (peak === null || d[k[0]] > peak)) peak = d[k[0]]; });
      if (d.completed !== null && (maxDone === null || d.completed > maxDone)) maxDone = d.completed;
    }
    row.days = days;
    if (!a) missing.push('routes (no Cortex read of this week)');
    if (a && peak === null) missing.push('routes (the Cortex read has no day values)');
    // which source(s) and day(s) hit the peak
    var hits = [];
    days.forEach(function (d) { [['okami', 'Okami'], ['flexUp', 'Flex-up'], ['completed', 'Actual']].forEach(function (k) { if (peak !== null && d[k[0]] === peak) hits.push({ src: k[1], day: d.day, date: d.date }); }); });
    row.peak = peak; row.peakHits = hits;
    row.peakSources = hits.map(function (h) { return h.src; }).filter(function (x, i, arr) { return arr.indexOf(x) === i; });
    row.peakDays = hits.map(function (h) { return h.date; }).filter(function (x, i, arr) { return arr.indexOf(x) === i; });
    row.flexPublished = fx.some(function (x) { return !blank(x); });
    row.okamiPeak = ok.length ? Math.max.apply(null, ok.filter(function (x) { return !blank(x); }).concat([0])) : null;
    row.flexPeak = row.flexPublished ? Math.max.apply(null, fx.filter(function (x) { return !blank(x); })) : null;
    row.actualPeak = maxDone;
    if (maxDone === null && a && !blank(a.maxExecuted)) { maxDone = num(a.maxExecuted, null); row.actualPeak = maxDone; row.actualFromAmazon = true; }
    var schedVals = days.map(function (d) { return d.scheduled; }).filter(function (x) { return x !== null; });
    row.scheduledPeak = schedVals.length ? Math.max.apply(null, schedVals) : null;
    // van need: the plan's formula, current boxes
    var r = peak === null ? null : peak;
    row.sweepers = r === null ? null : Math.ceil(r * Math.max(0, num(P.sweeperPct, 0)) / 100);
    row.spares = Math.max(0, num(P.spares, 0)); row.shop = num(P.shop, 0);
    row.need = r === null ? null : r + row.sweepers + row.spares + row.shop;
    // EFR (Amazon's own number for the week) and paid vans
    row.efr = a && !blank(a.efr) ? num(a.efr, null) : null;
    row.efrBase = a && !blank(a.efrBase) ? num(a.efrBase, null) : null; row.allowance = a && !blank(a.allowance) ? num(a.allowance, null) : null; row.supplemental = a && !blank(a.supplemental) ? num(a.supplemental, null) : null;
    row.efrType = a ? String(a.efrType || '') : '';
    if (row.efr === null) missing.push('EFR (not read for this week)');
    row.paidVans = row.efr === null ? null : Math.max(row.efr, maxDone === null ? 0 : maxDone);
    row.overridden = row.efr !== null && maxDone !== null && maxDone > row.efr;
    // fleet and money
    if (!fl) missing.push('fleet on hand (no dashboard capture, Van History row or van export for this week)');
    if (fl) {
      var c = fl.counts;
      row.counts = c; row.grounded = fl.grounded;
      row.vans = COUNT_KEYS.reduce(function (s, k) { return s + num(c[k], 0); }, 0);
      row.gap = row.need === null ? null : row.vans - row.need;
    }
    if (fl && row.paidVans !== null) {
      var h = history([Object.assign({ station: st, code: code, weekOf: weekOf, routes: peak, efr: row.paidVans }, fl.counts)], P)[0];
      row.comp = h.comp; row.paid = h.paid; row.paidRentals = h.paidRentals; row.unpaid = Math.max(0, h.vans - h.paid);
      row.pay = h.pay; row.rent = h.rent; row.ins = h.ins; row.cost = h.cost; row.net = h.net;
      // the same week at Amazon's EFR alone, to show what the override was worth
      var h0 = history([Object.assign({ station: st, code: code, weekOf: weekOf, routes: peak, efr: row.efr }, fl.counts)], P)[0];
      row.netAtEfr = h0.net; row.overrideWorth = h.net - h0.net;
    }
    row.complete = row.net !== undefined && peak !== null;
    return row;
  }
  /* The `n` (default 2) weeks that ended before today's week, oldest first. */
  function lookback(D, st, live, P, today, n) {
    n = n || 2; var sun = sundayOf(today), out = [];
    for (var k = n; k >= 1; k--) out.push(lookbackWeek(D, live, st, P, addDays(sun, -7 * k)));
    return out;
  }
  /* Both stations: per week, sums (only when both stations have the piece; otherwise flagged). */
  var LB_SUM = ['peak', 'sweepers', 'spares', 'shop', 'need', 'efr', 'paidVans', 'vans', 'paid', 'unpaid', 'pay', 'rent', 'ins', 'cost', 'net', 'netAtEfr', 'overrideWorth'];
  function combineLookback(lists) {
    return lists[0].map(function (r0, i) {
      var row = { code: r0.code, weekOf: r0.weekOf, end: r0.end, by: {}, overridden: false, missing: [], complete: true };
      LB_SUM.forEach(function (k) { row[k] = 0; });
      lists.forEach(function (l) {
        var r = l[i]; row.by[r.station] = r; row.overridden = row.overridden || r.overridden; if (!r.complete) row.complete = false;
        r.missing.forEach(function (m) { row.missing.push(r.station + ': ' + m); });
        LB_SUM.forEach(function (k) { if (r[k] === null || r[k] === undefined) row[k] = null; else if (row[k] !== null) row[k] += r[k]; });
      });
      return row;
    });
  }

  /* Per-van weekly economics: what one more Amazon-paid or unpaid van does to profit. */
  function perVan(P) {
    var ins = P.includeInsurance ? insWk(P) : 0, out = [];
    [['Merchants rental', 'Merchants', rentalRate(P) * WK], ['Budget rental', 'Budget', rentalRate(P) * WK], ['LMR', 'LMR', P.pcs.lmr * WK]].forEach(function (x) {
      var cost = num(P.cost[x[1]], 0);
      out.push({ label: x[0], paid: x[2], cost: cost, ins: ins, netPaid: x[2] - cost - ins, netUnpaid: -(cost + ins) });
    });
    return out;
  }

  /* Repair vs return for a damaged 3P van. weeklyCost should include the van's weekly insurance. */
  function repair(o) {
    var bill = num(o.bill, 0), rc = num(o.repairCost, 0), wks = num(o.shopWeeks, 0), wc = num(o.weeklyCost, 0), swap = num(o.swapFee, 0);
    var onSched = !!o.onSchedule;
    var repairTotal = rc + (onSched ? wks * wc : 0);
    var returnTotal = bill + (onSched ? 0 : swap);
    var why = onSched
      ? 'This van is on the return schedule, so every week it sits in the shop is rent plus insurance you would not otherwise pay (' + wks + ' wk × $' + wc.toFixed(2) + ').'
      : 'This van is still needed, so its rent and insurance are paid either way; returning it means taking a replacement' + (swap ? ' (swap fee $' + swap.toFixed(2) + ')' : '') + '.';
    var rec = repairTotal < returnTotal ? 'repair' : 'return';
    var breakEvenWeeks = onSched && wc > 0 ? Math.max(0, (bill - rc) / wc) : null;
    return { repairTotal: repairTotal, returnTotal: returnTotal, recommend: rec, saves: Math.abs(returnTotal - repairTotal), why: why, breakEvenWeeks: breakEvenWeeks, noSelfRepair: o.vendor === 'LMR' };
  }

  /* Both stations, week by week. Read-only roll-up of two per-station results: every dollar is the SUM of what each station's own PCS card,
     vendor cost and insurance produced (nothing is re-priced with one card). Vans stay at the station they are at: returns and adds are
     tagged with their station, and `cross` only flags where one site's spare or returning vans could cover another site's adds. */
  var SUM_ROW = ['routes', 'sweepers', 'spares', 'shop', 'authorized', 'allowance', 'supplemental', 'efr', 'need', 'onHand', 'fleetBefore', 'action', 'fleetAfter', 'leases', 'extraVans', 'gap', 'returned', 'added', 'paidRentals', 'paidReturned', 'unpaid', 'bufferVans', 'bufferCost', 'pay', 'rent', 'ins', 'cost', 'net', 'holdPay', 'holdRent', 'holdIns', 'holdNet', 'vsHold'];
  function combine(list) {
    var first = list[0], rows = [], returns = [], acquires = [];
    first.rows.forEach(function (r0, i) {
      var by = {}, row = { code: r0.code, start: r0.start, end: r0.end, by: by, carried: false, edited: false, efrPaysRentals: false, paidTotal: 0, needParts: { routes: 0, sweepers: 0, spares: 0, shop: 0 }, cross: [] };
      SUM_ROW.forEach(function (k) { row[k] = 0; });
      list.forEach(function (res) {
        var r = null; res.rows.forEach(function (x) { if (x.code === r0.code) r = x; }); if (!r) r = res.rows[i]; by[res.station] = r;
        SUM_ROW.forEach(function (k) { row[k] += num(r[k], 0); });
        ['routes', 'sweepers', 'spares', 'shop'].forEach(function (k) { row.needParts[k] += num(r.needParts[k], 0); });
        row.paidTotal += r.paid.total; row.carried = row.carried || r.carried; row.edited = row.edited || r.edited; row.efrPaysRentals = row.efrPaysRentals || r.efrPaysRentals;
      });
      // where could one site's spare / returning vans cover another site's adds (needs the vendor's and Amazon's OK to move a van)
      list.forEach(function (a) {
        var ra = by[a.station]; if (!ra.added) return;
        list.forEach(function (b) {
          if (b.station === a.station) return;
          var rb = by[b.station], spare = Math.max(0, rb.gap), back = rb.returned, cover = Math.min(ra.added, spare + back);
          if (cover > 0) row.cross.push({ to: a.station, from: b.station, short: ra.added, spare: spare, returning: back, cover: cover, paidSpare: Math.max(0, spare - Math.max(0, rb.unpaid)) });
        });
      });
      rows.push(row);
    });
    list.forEach(function (res) {
      res.returns.forEach(function (g) { var c = clone(g); c.station = res.station; returns.push(c); });
      res.acquires.forEach(function (g) { var c = clone(g); c.station = res.station; acquires.push(c); });
    });
    var order = {}; list.forEach(function (res, i) { order[res.station] = i; });
    returns.sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : order[a.station] - order[b.station]; });
    acquires.sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : order[a.station] - order[b.station]; });
    var tot = {}; Object.keys(first.totals).forEach(function (k) { tot[k] = 0; list.forEach(function (res) { tot[k] += num(res.totals[k], 0); }); });
    var sf = {}; Object.keys(first.startFleet).forEach(function (k) { sf[k] = 0; list.forEach(function (res) { sf[k] += num(res.startFleet[k], 0); }); });
    var by2 = {}; list.forEach(function (res) { by2[res.station] = res; });
    return { station: 'BOTH', stations: list.map(function (r) { return r.station; }), by: by2, brandedN: list.reduce(function (s, r) { return s + r.brandedN; }, 0), startFleet: sf, rows: rows, returns: returns, acquires: acquires, totals: tot };
  }

  /* Version guard used by the client before overwriting (mirrors the server check). */
  function canSave(localBase, serverVersion) { return (localBase || 0) === (serverVersion || 0); }

  return { weekCode: weekCode, sundayOf: sundayOf, windowOf: windowOf, PARAMS: PARAMS, SHOP: SHOP, PCS_STATION: PCS_STATION, PCS_CARD: PCS_CARD, WK: WK, defaults: defaults, merge: merge, compute: compute, history: history, combineHistory: combineHistory, runningTotal: runningTotal, onHandWeek: onHandWeek, HISTORY_START: HISTORY_START, lookback: lookback, lookbackWeek: lookbackWeek, combineLookback: combineLookback, fleetForWeek: fleetForWeek, numList: numList, repair: repair, perVan: perVan, insWk: insWk, fleetFromRows: fleetFromRows, canSave: canSave, combine: combine,  md: md, addDays: addDays, minusBizDays: minusBizDays, deepMerge: deepMerge };
})();
/*ENGINE-END*/
