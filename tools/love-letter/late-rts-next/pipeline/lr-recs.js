/* Late RTS Risk: sweeper hotspots + all-day CX driver swaps (Clifford, Dec 13 2026).
   ONE copy of this logic is used by the pipeline (require('./lr-recs.js')) and pasted, byte for byte, into late-rts-codeblock.html
   between the LR-RECS:BEGIN / LR-RECS:END markers (pipeline/sync-recs.js does the paste; test/recs.test.js checks they match).
   No city names, no dates: everything comes from each route's length vs its target, its position, and the station's position.

   SWEEPER HOTSPOTS  lrHotspots(routes, opt)
     A route is "elevated" when its projected day is above THR% of its day target (plan 88%, driver pace / on the road 95%; Dec 13 2026 rebuild:
     day = clock-in to clock-out, target = route target + 60, e.g. 600 for a 10-hr route).
     Its weight = minutes above that line (nursery routes count NURSERY_W = half: their targets are already cut to 75-92% of a full
     route, so they still have lots of room before the 10-hour limit).
     An area = 2+ elevated routes within R_MI of a weighted center (an isolated long route is never a sweeper area; it is listed as a
     single route to watch / swap instead).
     Score = (minutes above the line - HELP_SHARE x spare minutes of short regular routes within HELP_MI) x remoteness,
     remoteness = REMOTE_FLOOR at the station rising to 1 at REMOTE_FULL_MI+ (a far-out cluster can't be helped from the station;
     a cluster next to the station can). Areas are picked greedily (best first, members removed), up to MAX, while score >= MIN_SCORE.
   DRIVER SWAPS  lrSwapPairs(routes, opt)
     Any CX route with any other CX route, any wave (TX never in the snapshot; AmFlex add-ons, done routes, 2-driver routes, nursery and
     On-Road Experience routes stay put; same block length only). A driver's 10-hour limit follows the driver, so driver d on route x
     has margin = d.margin + d.routedMin - x.routedMin (clock-in cancels out). Greedy best pair while the pair cuts
     (minutes over + 30 per late route + 0.25 per minute inside the 20-min Watch band) by at least MIN_GAIN. Needs driver pace:
     with planned time only every driver takes the same time, so a swap can't change anything. */
/* LR-RECS:BEGIN */
var LR_RECS_CFG = {
  // sweeper hotspots (retune v2, Dec 13 2026 PM: Clifford's DII5 + DII4 labels)
  R_MI: 5, HELP_MI: 8, HELP_SHARE: 1, NURSERY_W: 0.5, LATE_W: 1, REMOTE_FLOOR: 0.35, REMOTE_FULL_MI: 35, MIN_SCORE: { plan: 90, pace: 40, live: 40 }, AREA_NEED_MARGIN: 30, MAX_AREAS: 5,
  THR: { plan: 88, pace: 95, live: 95 }, HELP_PCT: { plan: 84, pace: 90, live: 90 }, SINGLE_PCT: { plan: 95, pace: 100, live: 100 }, MAX_SINGLES: 6,
  // remote single routes: far from the station, no close neighbours, thin margin -> "watch / strong driver"
  FLAG_MARGIN: 30, FLAG_STATION_MI: 20, ISO_MI: 8, MAX_FLAGS: 6,
  // swaps
  SWAP_MIN_GAIN: 8, SWAP_LATE_PENALTY: 30, SWAP_WATCH_MIN: 30, SWAP_WATCH_W: 0.5, SWAP_MAX: 15, SWAP_REMOTE_W: 1, SWAP_ISO_W: 1,
  SWAP_KEEP_MIN: 30, SWAP_KEEP_REMOTE: 40, SWAP_KEEP_ISO: 10, SWAP_KEEP_HOT: 20, SWAP_KEEP_LONE: 60, HOT_MI: 5, HOT_MARGIN: 20, HOT_COUNT: 2, SWAP_SLACK: 2, REMOTE_FROM_MI: 10, ISO_FROM_MI: 4, ISO_TO_MI: 10,
  // Dec 13 2026 rebuild (Clifford): a route's size = its projected WHOLE DAY (clock-in to clock-out: 15 stand-up + 25 loadout + route + 15 RTS + break)
  // over its day target = route target + 60: 10-hr 540+60 = 600, 8-hr 420+60 = 480, 10-hr nursery L1/L2/L3 405/459/497 + 60 = 465/519/557
  // (an 8-hr nursery, if one ever appears, = round(420 x 75/85/92%) + 60). NET_LIMIT_MIN 600: day = 600 - margin on a 10-hour limit.
  NET_LIMIT_MIN: 600, TARGET_10: 600, TARGET_8: 480, ROUTE_TARGET_8: 420, DAY_ALLOWANCE: 60, NURSERY_10: { 1: 465, 2: 519, 3: 557 }, NURSERY_FRAC: { 1: 0.75, 2: 0.85, 3: 0.92 }
};
function lrRecsMiles(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  var R = 3958.8, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
  var x = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) * Math.sin(dg / 2);
  return 2 * R * Math.asin(Math.sqrt(x));
}
function lrRecsTarget(o) {
  var C = LR_RECS_CFG, lvl = +o.nurseryLevel || 0, h = +o.blockHrs;
  if (lvl && C.NURSERY_FRAC[lvl]) return h === 8 ? Math.round(C.ROUTE_TARGET_8 * C.NURSERY_FRAC[lvl]) + C.DAY_ALLOWANCE : C.NURSERY_10[lvl];
  return h === 8 ? C.TARGET_8 : C.TARGET_10;
}
function lrRecsFull(o) { return +o.blockHrs === 8 ? LR_RECS_CFG.TARGET_8 : LR_RECS_CFG.TARGET_10; }
function lrRecsLen(o) {
  if (!o || o.addon) return null;
  if (o.lenMin != null) return o.lenMin;
  if (o.limit != null && o.projOut != null) return LR_RECS_CFG.NET_LIMIT_MIN - (o.limit - o.projOut) / 60000;
  if (o.margin != null) return LR_RECS_CFG.NET_LIMIT_MIN - o.margin;
  return null;
}
// remoteness 0..1 (0 within REMOTE_FROM_MI of the station, 1 at REMOTE_FULL_MI+) and isolation 0..1 (distance to the 2nd-nearest other route)
function lrRecsPlace(list, stationLL, P) {
  var C = LR_RECS_CFG, out = {};
  list.forEach(function (o) {
    var p = P(o); if (!p || p.lat == null) return;
    var d = stationLL ? lrRecsMiles(p, stationLL) : null, nn = [];
    list.forEach(function (x) { if (x === o) return; var q = P(x); if (q && q.lat != null) nn.push(lrRecsMiles(p, q)); });
    nn.sort(function (a, b) { return a - b; });
    var n2 = nn.length > 1 ? nn[1] : nn.length ? nn[0] : 99;
    out[o.code] = { stationMi: d, remote: d == null ? 0 : Math.max(0, Math.min(1, (d - C.REMOTE_FROM_MI) / (C.REMOTE_FULL_MI - C.REMOTE_FROM_MI))),
      n2Mi: n2, iso: Math.max(0, Math.min(1, (n2 - C.ISO_FROM_MI) / (C.ISO_TO_MI - C.ISO_FROM_MI))) };
  });
  return out;
}
function lrHotspots(routes, opt) {
  opt = opt || {};
  var C = LR_RECS_CFG, basis = opt.basis === 'plan' ? 'plan' : opt.basis === 'live' ? 'live' : 'pace';
  var thr = C.THR[basis], hp = C.HELP_PCT[basis], st = opt.stationLL || null;
  var P = opt.pos || function (o) { return o; };
  var rs = [], act = [];
  (routes || []).forEach(function (o) {
    if (o.addon || o.risk === 'done') return;
    var len = lrRecsLen(o), p = P(o); if (len == null || !p || p.lat == null) return;
    var tgt = lrRecsTarget(o), nur = +o.nurseryLevel || 0, pct = 100 * len / tgt, full = lrRecsFull(o);
    var ex = (Math.max(0, len - thr / 100 * tgt) + C.LATE_W * Math.max(0, len - tgt)) * (nur ? C.NURSERY_W : 1);
    rs.push({ o: o, code: o.code, lat: p.lat, lng: p.lng, len: len, tgt: tgt, pct: pct, nur: nur, margin: full - len, ex: ex,
      sup: ex > 0 ? 0 : Math.max(0, hp / 100 * full - len) * (nur ? C.NURSERY_W : 1) });   // spare minutes vs a full route (nursery / On-Road Experience count too, nursery at half)
    act.push(o);
  });
  var place = lrRecsPlace(act, st, P);
  var el = rs.filter(function (x) { return x.ex > 0; }), taken = {}, areas = [];
  function within(c, list, mi) { return list.filter(function (x) { return lrRecsMiles(c, x) <= mi; }); }
  for (var k = 0; k < C.MAX_AREAS; k++) {
    var free = el.filter(function (x) { return !taken[x.code]; }), best = null;
    free.forEach(function (c) {
      var mem = within(c, free, C.R_MI); if (mem.length < 2) return;
      var w = mem.reduce(function (s, x) { return s + x.ex; }, 0);
      var cen = { lat: mem.reduce(function (s, x) { return s + x.lat * x.ex; }, 0) / w, lng: mem.reduce(function (s, x) { return s + x.lng * x.ex; }, 0) / w };
      mem = within(cen, free, C.R_MI); if (mem.length < 2) return;
      if (!mem.some(function (x) { return x.margin < C.AREA_NEED_MARGIN; })) return;   // someone in the group must be near the 10-hour limit (an all-nursery group with lots of clock time is not a rescue area)
      var dem = mem.reduce(function (s, x) { return s + x.ex; }, 0);
      var helpers = within(cen, rs.filter(function (x) { return x.sup > 0; }), C.HELP_MI);
      var sup = helpers.reduce(function (s, x) { return s + x.sup; }, 0);
      var d = st ? lrRecsMiles(cen, st) : null, f = d == null ? 1 : C.REMOTE_FLOOR + (1 - C.REMOTE_FLOOR) * Math.min(1, d / C.REMOTE_FULL_MI);
      var score = Math.max(0, dem - C.HELP_SHARE * sup) * f;
      if (!best || score > best.score + 1e-9) best = { cen: cen, mem: mem, dem: dem, sup: sup, helpers: helpers, d: d, f: f, score: score };
    });
    if (!best || best.score < (typeof C.MIN_SCORE === 'object' ? C.MIN_SCORE[basis] : C.MIN_SCORE)) break;
    best.mem.forEach(function (x) { taken[x.code] = 1; });
    best.mem.sort(function (a, b) { return b.pct - a.pct; });
    var rad = Math.max.apply(null, best.mem.map(function (x) { return lrRecsMiles(best.cen, x); })) + 1.5;
    var pcts = best.mem.map(function (x) { return x.pct; });
    areas.push({ n: areas.length + 1, kind: 'sweeper', basis: basis, center: { lat: Math.round(best.cen.lat * 1e4) / 1e4, lng: Math.round(best.cen.lng * 1e4) / 1e4 },
      radiusMi: Math.round(rad * 10) / 10, area: opt.name ? opt.name(best.cen) : '', routes: best.mem.map(function (x) { return x.code; }),
      maxPct: Math.round(Math.max.apply(null, pcts)), minPct: Math.round(Math.min.apply(null, pcts)), avgPct: Math.round(pcts.reduce(function (s, v) { return s + v; }, 0) / pcts.length),
      over100: best.mem.filter(function (x) { return x.pct >= 100; }).length, minutesAbove: Math.round(best.dem), helperMin: Math.round(best.sup),
      helpers: best.helpers.sort(function (a, b) { return a.pct - b.pct; }).slice(0, 5).map(function (x) { return x.code; }), helperCount: best.helpers.length,
      stationMi: best.d == null ? null : Math.round(best.d), score: Math.round(best.score), thrPct: thr });
  }
  // remote single routes with a thin margin: far from the station, no close neighbours -> watch / put a strong driver there
  var flags = rs.filter(function (x) {
    var pl = place[x.code]; return !taken[x.code] && !x.nur && pl && pl.stationMi != null && pl.stationMi >= C.FLAG_STATION_MI && pl.n2Mi >= C.ISO_MI && x.margin <= C.FLAG_MARGIN;
  }).sort(function (a, b) { return a.margin - b.margin; }).slice(0, C.MAX_FLAGS).map(function (x, i) {
    var pl = place[x.code];
    return { n: i + 1, kind: 'watch', code: x.code, driver: x.o.driver || '', margin: Math.round(x.margin), pct: Math.round(x.pct), lat: x.lat, lng: x.lng,
      stationMi: Math.round(pl.stationMi), nearMi: Math.round(pl.n2Mi * 10) / 10,
      why: (x.margin < 0 ? Math.round(-x.margin) + ' min past' : Math.round(x.margin) + ' min before') + ' the 10-hour limit, ' + Math.round(pl.stationMi) + ' mi from the station and alone (2nd-nearest route ' + Math.round(pl.n2Mi) + ' mi away): put a strong driver here or plan a rescue.' };
  });
  var flagged = {}; flags.forEach(function (f) { flagged[f.code] = 1; });
  var singles = el.filter(function (x) { return !taken[x.code] && !flagged[x.code] && x.pct >= C.SINGLE_PCT[basis]; }).sort(function (a, b) { return b.pct - a.pct; }).slice(0, C.MAX_SINGLES)
    .map(function (x) { return { code: x.code, driver: x.o.driver || '', pct: Math.round(x.pct), nursery: x.nur }; });
  areas.forEach(function (a) {
    a.why = a.routes.length + ' routes at ' + a.minPct + '\u2013' + a.maxPct + '% of target (avg ' + a.avgPct + '%' + (a.over100 ? ', ' + a.over100 + ' at 100%+' : '') + '), about ' + a.minutesAbove +
      ' min of risk above the ' + thr + '% line. ' + (a.helperCount ? a.helperCount + ' shorter route' + (a.helperCount === 1 ? '' : 's') + ' nearby (about ' + a.helperMin + ' spare min).' : 'No shorter routes nearby to help.') +
      (a.stationMi != null ? ' ' + a.stationMi + ' mi from the station.' : '');
  });
  return { areas: areas, flags: flags, singles: singles, basis: basis, thrPct: thr };
}
/* Swaps (retune v2): margin of driver d on route x = d.margin + d.routedMin - x.routedMin. Each route carries a weight
   w = 1 + SWAP_REMOTE_W x remoteness + SWAP_ISO_W x isolation, and a cushion keep = 30 + 40 x remoteness + 10 x isolation + 60 x remoteness x isolation (+20 if it is the spare-time helper of a nearby hot spot); the extra cushion is waived when both routes are within HOT_MI of each other.
   cost(m) = w x (minutes over + 30 if late + 0.5 per minute inside the 30-min watch band). A pair is allowed only if neither route ends
   below min(its old margin, its cushion) - 2, i.e. a remote / lonely route is never made thinner to help a city route; the worst margin of the pair must improve; best gain first. */
function lrSwapPairs(routes, opt) {
  opt = opt || {};
  var C = LR_RECS_CFG, max = opt.max || C.SWAP_MAX, P = opt.pos || function (o) { return o; };
  var act = (routes || []).filter(function (o) { return !o.addon && o.risk !== 'done' && P(o) && P(o).lat != null; });
  var place = lrRecsPlace(act, opt.stationLL || null, P);
  var pool = (routes || []).filter(function (o) {
    return !o.addon && !/^TX/i.test(String(o.code)) && !(+o.nurseryLevel) && !o.swapLocked && o.risk !== 'done' && o.margin != null && o.routedMin != null &&
      (!o.transporterIds || o.transporterIds.length === 1);
  });
  var W = {}, K = {};
  pool.forEach(function (o) {
    var pl = place[o.code] || { remote: 0, iso: 0 }, p = P(o);
    var hot = act.filter(function (x) { return x !== o && x.margin != null && x.margin < C.HOT_MARGIN && lrRecsMiles(p, P(x)) <= C.HOT_MI; }).length >= C.HOT_COUNT;   // o is the local helper of a hot spot
    W[o.code] = 1 + C.SWAP_REMOTE_W * pl.remote + C.SWAP_ISO_W * pl.iso;
    K[o.code] = C.SWAP_KEEP_MIN + C.SWAP_KEEP_REMOTE * pl.remote + C.SWAP_KEEP_ISO * pl.iso + C.SWAP_KEEP_LONE * pl.remote * pl.iso + (hot ? C.SWAP_KEEP_HOT : 0);
  });
  var cost = function (m, w) { return w * (Math.max(0, -m) + (m < 0 ? C.SWAP_LATE_PENALTY : 0) + C.SWAP_WATCH_W * Math.max(0, C.SWAP_WATCH_MIN - Math.max(m, 0))); };
  var used = {}, out = [];
  for (var k = 0; k < max; k++) {
    var best = null;
    for (var i = 0; i < pool.length; i++) {
      var a = pool[i]; if (used[a.code]) continue;
      for (var j = i + 1; j < pool.length; j++) {
        var b = pool[j]; if (used[b.code] || (a.blockHrs || null) !== (b.blockHrs || null)) continue;
        var aOnB = a.margin + a.routedMin - b.routedMin, bOnA = b.margin + b.routedMin - a.routedMin;   // a's driver on route b, b's driver on route a
        var near = lrRecsMiles(P(a), P(b)) <= C.HOT_MI, kA = near ? C.SWAP_KEEP_MIN : K[a.code], kB = near ? C.SWAP_KEEP_MIN : K[b.code];   // a swap inside one neighbourhood keeps the spare time local, so only the base cushion applies
        if (aOnB < Math.min(b.margin, kB) - C.SWAP_SLACK || bOnA < Math.min(a.margin, kA) - C.SWAP_SLACK) continue;
        if (Math.min(aOnB, bOnA) <= Math.min(a.margin, b.margin)) continue;   // the worse route must end better off
        var gain = cost(a.margin, W[a.code]) + cost(b.margin, W[b.code]) - cost(bOnA, W[a.code]) - cost(aOnB, W[b.code]);
        if (gain >= C.SWAP_MIN_GAIN && (!best || gain > best.gain)) best = { a: a, b: b, aOnB: Math.round(aOnB), bOnA: Math.round(bOnA), gain: gain };
      }
    }
    if (!best) break;
    used[best.a.code] = used[best.b.code] = 1;
    var A = best.a, B = best.b, x = A.margin <= B.margin ? A : B, y = x === A ? B : A;   // x = the worse route before the swap
    var lateB = (A.margin < 0 ? 1 : 0) + (B.margin < 0 ? 1 : 0), lateA = (best.aOnB < 0 ? 1 : 0) + (best.bOnA < 0 ? 1 : 0);
    var before = {}, after = {}; before[A.code] = A.margin; before[B.code] = B.margin; after[B.code] = best.aOnB; after[A.code] = best.bOnA;
    var oldMin = Math.min(A.margin, B.margin), newMin = Math.min(best.aOnB, best.bOnA), px = place[x.code] || {};
    out.push({ n: out.length + 1, kind: 'swap', swap: [x.code, y.code], drivers: [x.driver || '', y.driver || ''], before: before, after: after, gain: Math.round(best.gain),
      crossWave: !!(A.dep && B.dep && Math.abs(A.dep - B.dep) > 5 * 60000), remote: (px.remote || 0) >= 0.5 || (px.iso || 0) >= 0.5,
      text: (x.driver || x.code) + ' \u2192 ' + y.code + ' and ' + (y.driver || y.code) + ' \u2192 ' + x.code,
      why: 'Worst margin ' + oldMin + ' \u2192 ' + newMin + ' min before the 10-hour limit' + (lateB !== lateA ? '; late routes ' + lateB + ' \u2192 ' + lateA : '') + ' (scorecard pace)' +
        ((px.remote || 0) >= 0.5 || (px.iso || 0) >= 0.5 ? '; puts the stronger driver on the far-out route' : '') + '.',
      driverNotes: [] });
  }
  return out;
}
function lrApplySwaps(routes, pairs) {     // the routes as if every pair were swapped (driver, margin, projected clock-out follow the driver)
  var by = {}, ov = {};
  (routes || []).forEach(function (o) { by[o.code] = o; });
  (pairs || []).forEach(function (p) {
    var a = by[p.swap[0]], b = by[p.swap[1]]; if (!a || !b) return;
    ov[a.code] = { driver: b.driver, margin: p.after[a.code], from: b.code }; ov[b.code] = { driver: a.driver, margin: p.after[b.code], from: a.code };
  });
  return ov;
}
/* LR-RECS:END */
if (typeof module !== 'undefined' && module.exports) module.exports = { CFG: LR_RECS_CFG, hotspots: lrHotspots, swapPairs: lrSwapPairs, applySwaps: lrApplySwaps, target: lrRecsTarget, len: lrRecsLen, miles: lrRecsMiles };
