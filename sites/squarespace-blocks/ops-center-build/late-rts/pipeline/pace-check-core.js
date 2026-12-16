/* Pace check core (pure: no files, no network, no Cortex). Dec 11 2026, built for Clifford's Dispatch "Pace check" tool.
   Input : one Late RTS history record (history/<ET date>/<ST>-<HHMM>.json.gz) + the sign-out stand-up list from runs/<date>/ctx-<ST>.json.
   Output: per-route pace flags, per-flag draft message text (PRACTICE ONLY: nothing here sends anything), graph series.
   Rules (Clifford, t129u/t139u/t140u/t141u):
   - WHO is on a route comes from Cortex only (capture.routes[].transporterIds + capture.drivers). The sign-out sheet is used ONLY for stand-up times,
     matched to the Cortex drivers by name; a Cortex driver with no sheet match has no stand-up time.
   - Primary driver = whoever has the MOST stops on the route. Others are "Helper". The capture has no per-stop driver field, so primary is
     (1) stops per transporter if a stop carries `tid`, else (2) the only driver, else (3) INFERRED: a driver who also appears on other routes in the same
     capture is a helper/sweeper, and if exactly one driver is left that one is primary, else (4) UNCONFIRMED (all names shown, no stand-up used).
   - Shift start = stand-up (clock-in).
   - Late start (Clifford, Dec 14 2026; was "late departure" = left more than 15 min after stand-up + 40). Refined Dec 15 2026 for drivers who go out of
     order: the driver's EARLIEST actual delivery arrival at ANY stop (min ae among done drops, any sequence) is more than 15 min after the planned time of
     the first stop in Amazon's sequence (drops sorted by seq, drops[0].pe). If no drop is done yet at time T and T is more than 15 min past drops[0].pe,
     it counts as late. Stand-up and planned departure are NOT used for this.
   - "Minutes behind" (Cortex bar) = latest finished stop minus the planned end of the Nth delivery (N = deliveries done).
   - Pace = Amazon planned minutes / actual minutes over the last 90 min of deliveries (>= 12 stops, else since the first delivery), 25+ min gaps = break.
   - Projected clock-out = last stop at that pace + planned drive back + 15 check-in (+30 break if none taken). Limit = stand-up (or planned departure - 15) + 10 h. */
'use strict';
const LR = require('./late-rts-core.js');
const M = 60000;
const CFG = { WINDOW_MIN: 90, MIN_WINDOW_STOPS: 12, MIN_STOPS: 20, MIN_MIN_SINCE_FIRST: 60, SLOW_RATIO: 0.95, LATE_START_GRACE_MIN: 15, PRETRIP_MIN: 15, LOADOUT_MIN: 25,
  BREAK_GAP_MIN: 25, BREAK_MIN: 30, RTS_CHECKIN_MIN: 15, LIMIT_HRS: 10, WATCH_MIN: 30, STANDUP_MAX_BEFORE_MIN: 180, STANDUP_MAX_AFTER_MIN: 5 };
const QUESTION = 'Are you running into a problem out there, and is there either any way that we can help or that you can increase your pace?';
const SIGN = ' - BRDZ Dispatch';   // Clifford, Dec 12 2026: Pace Check texts are signed BRDZ Dispatch
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const REASON_LABEL = { slow: 'Moving too slowly', slowLate: 'Slow + late start', late: 'Started late', earlier: 'Behind from earlier' };

function fmtMin(m) { if (m == null || !isFinite(m)) return ''; const t = Math.round(m); const h = Math.floor(t / 60) % 24, mm = ((t % 60) + 60) % 60; return ((h + 11) % 12 + 1) + ':' + String(mm).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); }
const first = n => String(n || '').trim().split(/\s+/)[0] || '';

/* ---- who is on the route ---- */
function rosterFor(route, drivers, routeCount, stops) {
  const tids = route.transporterIds || [];
  const list = tids.map(id => ({ tid: id, name: drivers[id] || null }));
  const out = list.map(d => ({ tid: d.tid, name: d.name || 'Unknown driver', routes: routeCount[d.tid] || 1, stops: null, role: 'helper', basis: null }));
  if (!out.length) return { drivers: out, primary: null, basis: 'none' };
  if (out.length === 1) { out[0].role = 'primary'; out[0].basis = 'only driver'; return { drivers: out, primary: out[0], basis: 'only driver' }; }
  const withTid = stops.filter(s => s.tid);
  if (withTid.length) {
    const cnt = {}; withTid.forEach(s => { cnt[s.tid] = (cnt[s.tid] || 0) + 1; });
    out.forEach(d => { d.stops = cnt[d.tid] || 0; });
    const best = out.slice().sort((a, b) => b.stops - a.stops)[0], tie = out.filter(d => d.stops === best.stops).length > 1;
    if (!tie) { best.role = 'primary'; best.basis = 'most stops'; return { drivers: out, primary: best, basis: 'most stops' }; }
  }
  const solo = out.filter(d => d.routes <= 1);
  if (solo.length === 1) { solo[0].role = 'primary'; solo[0].basis = 'inferred: the others are on several routes'; return { drivers: out, primary: solo[0], basis: 'inferred' }; }
  out.forEach(d => { d.role = 'unconfirmed'; });
  return { drivers: out, primary: null, basis: 'unconfirmed' };
}

/* ---- stand-up (clock-in) for the primary Cortex driver only ---- */
function standupFor(primary, sidx, date, tz, planDep) {
  if (!primary) return { ms: null, why: 'primary driver unconfirmed' };
  const m = sidx && sidx.lookup ? sidx.lookup(primary.name) : null;
  if (!m) return { ms: null, why: 'no sign-out sheet match for ' + primary.name };
  const t = LR.wallToMs(date, m.s.standup, tz);
  if (!t) return { ms: null, why: 'stand-up not readable' };
  if (planDep && (planDep - t > CFG.STANDUP_MAX_BEFORE_MIN * M || t - planDep > CFG.STANDUP_MAX_AFTER_MIN * M)) return { ms: null, why: 'sheet stand-up ' + m.s.standup + ' does not fit Amazon departure' };
  return { ms: t, txt: m.s.standup, by: m.by, why: null };
}

/* ---- pace math for one route at time T ---- */
function analyze(o) {   // { code, route, detail, T, mid (station midnight ms), standup {ms}, rosterInfo }
  const v = o.detail, T = o.T, mid = o.mid, mins = ms => (ms - mid) / M;
  const stops = (v.stops || []).slice().sort((a, b) => a.seq - b.seq);
  const drops = stops.filter(x => x.drop), total = drops.length;
  const out = { code: o.code, total, done: 0, status: 'tooEarly' };
  if (!total) { out.status = 'noStops'; return out; }
  const pe = drops.map(x => x.pe), depPlan = v.plannedDepartureTime;
  const s0 = stops[0], depAct = s0 && !s0.drop && s0.ae && s0.ae <= T ? s0.ae : null;
  const su = o.standup && o.standup.ms || null;
  const S = su || depPlan - CFG.PRETRIP_MIN * M;                      // shift start (stand-up = clock-in)
  const expDep = su ? su + (CFG.PRETRIP_MIN + CFG.LOADOUT_MIN) * M : depPlan;   // kept in the output for compatibility only; NOT used for late start since Dec 14 2026
  const limit = S + CFG.LIMIT_HRS * 3600000;
  const driveBack = Math.max(0, (v.plannedRtsTime || pe[total - 1]) - pe[total - 1]) / M;
  const done = drops.filter(x => x.ae && x.ae <= T).map(x => x.ae).sort((a, b) => a - b), n = done.length;
  Object.assign(out, { done: n, depPlan: mins(depPlan), depAct: depAct ? mins(depAct) : null, expDep: mins(expDep), expBasis: su ? 'stand-up + 40' : 'planned departure',
    shiftStart: mins(S), shiftSrc: su ? 'sign-out stand-up' : 'planned departure - 15 (no stand-up)', limit: mins(limit), driveBack: Math.round(driveBack) });
  out.leftYet = !!depAct;
  // Late start = earliest actual delivery arrival at ANY stop (out-of-order included) more than 15 min after the planned time of the first stop
  // in Amazon's sequence (Clifford, Dec 15 2026). done[] is sorted by actual time, so done[0] is that earliest arrival.
  const fs0 = drops[0], firstArr = n > 0 ? done[0] : null;
  out.firstStopPlan = fs0.pe ? mins(fs0.pe) : null;                 // planned time of the first stop in Amazon's sequence
  out.firstStopAct = firstArr ? mins(firstArr) : null;              // earliest actual delivery arrival, any stop
  out.firstStopDone = !!firstArr;                                   // any delivery done yet
  out.firstPlannedStopAct = fs0.ae && fs0.ae <= T ? mins(fs0.ae) : null;   // when the planned first stop itself was done (info only)
  if (!fs0.pe) out.lateMin = 0;
  else if (firstArr) out.lateMin = Math.round((firstArr - fs0.pe) / M);
  else out.lateMin = T > fs0.pe ? Math.round((T - fs0.pe) / M) : 0;
  out.lateStart = out.lateMin > CFG.LATE_START_GRACE_MIN;
  out.leftVsPlan = depAct ? Math.round((depAct - depPlan) / M) : null;
  if (n === 0) { out.status = out.total ? 'notStarted' : 'noStops'; return out; }
  const first_ = done[0], last = done[n - 1];
  out.lastAe = mins(last);
  out.behind = Math.round((last - pe[n - 1]) / M);                    // Clifford: latest finish minus planned end of the Nth delivery
  if (n >= total) { out.status = 'done'; return out; }
  if (n < CFG.MIN_STOPS || (T - first_) / M < CFG.MIN_MIN_SINCE_FIRST) { out.status = 'tooEarly'; return out; }
  const gaps = done.slice(1).map((b, i) => (b - done[i]) / M);
  const brkTaken = gaps.some(g => g >= CFG.BREAK_GAP_MIN);
  const ratio = i0 => {
    if (n - 1 - i0 < 1) return [null, 0, 0];
    const planned = (pe[n - 1] - pe[i0]) / M, seg = gaps.slice(i0, n - 1);
    const actual = seg.reduce((s, g) => s + g, 0) - seg.filter(g => g >= CFG.BREAK_GAP_MIN).reduce((s, g) => s + Math.min(g, CFG.BREAK_MIN), 0);
    return [actual > 0 ? planned / actual : null, planned, actual];
  };
  const w0 = T - CFG.WINDOW_MIN * M;
  let i0 = done.findIndex(a => a >= w0); i0 = i0 < 0 ? n - 1 : Math.max(0, i0 - 1);
  const [rWin, pWin, aWin] = ratio(i0), [rAll, pAll, aAll] = ratio(0), winStops = n - 1 - i0;
  const useWin = winStops >= CFG.MIN_WINDOW_STOPS && rWin;
  const rr = useWin ? rWin : rAll;
  if (!rr) { out.status = 'tooEarly'; return out; }
  const remPlan = (pe[total - 1] - pe[n - 1]) / M, nextGap = n < total ? (pe[n] - pe[n - 1]) / M : 0, idle = (T - last) / M;
  const lost = n < total ? Math.max(0, idle - nextGap / rr) : 0, brkAdd = brkTaken ? 0 : CFG.BREAK_MIN, tail = driveBack + CFG.RTS_CHECKIN_MIN + brkAdd;
  const projLast = last + (remPlan / rr + lost) * M, projOut = projLast + tail * M;
  const planOut = last + (remPlan + lost) * M + tail * M;
  const over = Math.round((projOut - limit) / M), overPlan = Math.round((planOut - limit) / M);
  const slow = rr < CFG.SLOW_RATIO;
  const reason = slow && out.lateStart ? 'slowLate' : slow ? 'slow' : out.lateStart ? 'late' : 'earlier';
  const sph = useWin ? (aWin ? winStops / (aWin / 60) : null) : (aAll ? (n - 1) / (aAll / 60) : null);
  const psph = useWin ? (pWin ? winStops / (pWin / 60) : null) : (pAll ? (n - 1) / (pAll / 60) : null);
  Object.assign(out, { status: over > 0 ? 'flag' : over > -CFG.WATCH_MIN ? 'watch' : 'ok', reason, pace: Math.round(rr * 100), paceBasis: useWin ? 'last 90 min' : 'since first delivery',
    winStops, sph: sph ? Math.round(sph * 10) / 10 : null, planSph: psph ? Math.round(psph * 10) / 10 : null, remPlan: Math.round(remPlan), idle: Math.round(idle), brkTaken, brkAdd, tail: Math.round(tail),
    projLast: mins(projLast), projOut: mins(projOut), over, overPlan, paceCost: over - overPlan });
  if (out.status === 'flag' || out.status === 'watch') {
    const step = Math.max(1, Math.floor(total / 40));
    const plan = [[round1(mins(depPlan)), 0]]; for (let k = 0; k < total; k += step) plan.push([round1(mins(pe[k])), k + 1]); plan.push([round1(mins(pe[total - 1])), total]);
    const act = [[round1(mins(depAct || first_)), 0]]; for (let k = 0; k < n; k += step) act.push([round1(mins(done[k])), k + 1]); act.push([round1(mins(last)), n]);
    out.plan = plan; out.act = act;
  }
  return out;
}
const round1 = x => Math.round(x * 10) / 10;

/* ---- draft text (practice only) ---- */
function greeting(row) { return row.primary ? first(row.primary) : row.drivers.map(d => first(d.name)).filter(Boolean).join(' and '); }
function draftMessage(row, asOfTxt) {
  const head = 'Hi ' + greeting(row) + ', pace check on ' + row.code + '. As of ' + asOfTxt + ' you have ' + row.done + ' of ' + row.total + ' stops done. ';
  if (row.over <= 0) return head + "You're projected to clock out around " + fmtMin(row.projOut) + ', only ' + (-row.over) + ' min before your 10 hours. ' + QUESTION + SIGN;
  const out = "you'd clock out around " + fmtMin(row.projOut) + ', about ' + row.over + ' min past your 10 hours.';
  const late = (row.firstStopDone === false ? 'You have not reached a stop yet, about ' : 'You reached your first stop about ') + row.lateMin + " min after Amazon's planned first-stop time";
  if (row.reason === 'slow') return head + 'Over the last 90 minutes you averaged about ' + row.sph + " stops/hr; Amazon's plan for those stops was " + row.planSph + '/hr. At that pace your last stop lands around ' + fmtMin(row.projLast) + ' and ' + out + ' ' + QUESTION + SIGN;
  if (row.reason === 'slowLate') return head + late + ', and over the last 90 minutes you averaged about ' + row.sph + " stops/hr vs Amazon's plan of " + row.planSph + '/hr. At that pace ' + out + ' ' + QUESTION + SIGN;
  if (row.reason === 'late') return head + "Your pace is right on Amazon's plan (" + row.sph + ' stops/hr), thanks! But ' + late.charAt(0).toLowerCase() + late.slice(1) + ', so ' + out + ' Keep it up. ' + QUESTION + SIGN;
  return head + "You're moving at Amazon's planned pace now (" + row.sph + " stops/hr), but you're about " + row.behind + ' min behind from earlier, so ' + out + ' ' + QUESTION + SIGN;
}
function allMessage(station, asOfTxt, flagged) {
  return 'Pace check, ' + station + ' as of ' + asOfTxt + '. Projected past 10 hours at current pace:\n' +
    flagged.map(x => x.code + ' ' + x.name + ': ' + x.done + '/' + x.total + ' stops, clock-out ~' + fmtMin(x.projOut) + ' (+' + x.over + ' min), ' + REASON_LABEL[x.reason].toLowerCase()).join('\n') + '\n' + QUESTION + SIGN;
}

/* ---- whole station ---- */
function compute(opts) {   // { station, rec (history record), standups [{name, standup, wave}], standupsAvailable, T? (override clock, replay), builtAt }
  const st = opts.station, tz = TZ[st], rec = opts.rec, cap = rec.capture, meta = rec.meta || {};
  const date = meta.stationDate || opts.date, mid = LR.wallToMs(date, '12:00 AM', tz);
  const drivers = cap.drivers || {}, routeCount = {};
  (cap.routes || []).forEach(r => { if (cap.details && cap.details[r.routeCode]) (r.transporterIds || []).forEach(t => { routeCount[t] = (routeCount[t] || 0) + 1; }); });
  const allNames = []; Object.keys(routeCount).forEach(t => { if (drivers[t]) allNames.push(drivers[t]); });
  const sidx = LR.standupIndex(opts.standups || [], allNames);
  const rows = [], capEnd = Date.parse(meta.capturedAt) || null, notes = [];
  if (!(opts.standups || []).length) notes.push('No sign-out stand-up list was available, so the 10-hour mark of every route uses planned departure - 15 (late start is based on the first stop, not stand-up).');
  Object.keys(cap.details || {}).sort().forEach(code => {
    const route = (cap.routes || []).find(r => r.routeCode === code), v = cap.details[code]; if (!route || !v) return;
    const T = opts.T || v.capturedAt || capEnd;
    const ros = rosterFor(route, drivers, routeCount, v.stops || []);
    const su = standupFor(ros.primary, sidx, date, tz, v.plannedDepartureTime);
    const a = analyze({ code, route, detail: v, T, mid, standup: su });
    a.drivers = ros.drivers.map(d => ({ name: d.name, tid: d.tid, role: d.role === 'primary' ? 'Primary' : d.role === 'unconfirmed' ? 'Driver (primary unconfirmed)' : 'Helper', basis: d.basis, routes: d.routes, stops: d.stops }));
    a.primary = ros.primary ? ros.primary.name : null; a.primaryBasis = ros.basis;
    a.name = ros.primary ? ros.primary.name : ros.drivers.map(d => d.name).join(' / ');
    a.standup = su.ms ? { txt: su.txt, by: su.by } : null; a.standupWhy = su.ms ? null : su.why;
    a.svc = route.serviceTypeName || null; a.T = T;
    rows.push(a);
  });
  const asOf = opts.T || capEnd, asOfTxt = fmtMin((asOf - mid) / M);
  const live = rows.filter(r => r.status === 'flag' || r.status === 'watch');
  live.forEach(r => { r.msg = draftMessage(r, fmtMin((r.T - mid) / M)); });
  const flagged = rows.filter(r => r.status === 'flag').sort((a, b) => b.over - a.over);
  const count = {}; rows.forEach(r => { count[r.status] = (count[r.status] || 0) + 1; });
  const unconfirmed = rows.filter(r => r.primaryBasis === 'unconfirmed' || r.primaryBasis === 'inferred').length;
  if (unconfirmed) notes.push(unconfirmed + ' route(s) have more than one Cortex driver; the capture has no per-stop driver, so the primary is inferred or unconfirmed (see the Driver column).');
  return { v: 1, station: st, date, tz, pulledAt: meta.capturedAt || null, asOf: new Date(asOf).toISOString(), asOfTxt, source: opts.source || null, standupsAvailable: !!(opts.standups || []).length,
    cfg: { limitHrs: CFG.LIMIT_HRS, watchMin: CFG.WATCH_MIN, slowRatio: CFG.SLOW_RATIO, lateGraceMin: CFG.LATE_START_GRACE_MIN, minStops: CFG.MIN_STOPS }, count, notes,
    allMsg: flagged.length ? allMessage(st, asOfTxt, flagged) : '', rows: rows.map(r => r.status === 'flag' || r.status === 'watch' ? r : stripMin(r)) };
}
function stripMin(r) { const k = ['code', 'name', 'drivers', 'primary', 'primaryBasis', 'status', 'done', 'total', 'pace', 'behind', 'lateMin', 'lateStart', 'standup', 'standupWhy', 'over', 'projOut', 'reason', 'svc']; const o = {}; k.forEach(x => { if (r[x] !== undefined) o[x] = r[x]; }); return o; }

module.exports = { CFG, QUESTION, SIGN, TZ, REASON_LABEL, compute, analyze, rosterFor, standupFor, draftMessage, allMessage, fmtMin };
