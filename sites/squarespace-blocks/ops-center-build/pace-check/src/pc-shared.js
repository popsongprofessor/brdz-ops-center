/* Pace Check shared logic (v2, Dec 12 2026). Pure functions: no network, no storage, never sends anything.
   Used by BOTH the Operations Center code block (inlined at build) and the box sender (require()).
   Clifford's rules (t9u, Dec 11 2026):
   - Behind = current pace projects a clock-out MORE THAN 60 MIN past the 10-hour mark (stand-up + 10 h).
   - Why: pace not keeping up with what is required, long gaps between stops, late start (else: lost time earlier).
   - Late start (Clifford, Dec 14 2026; refined Dec 15 2026): the driver's earliest actual delivery arrival at ANY stop (any order) was more than 15 min
     after the planned time of the first stop in Amazon's sequence (or no stop is done yet more than 15 min after it). Computed by
     late-rts/pipeline/pace-check-core.js (lateStart / lateMin).
   - Texts: from Quo Operations (+16163334085) to the route-assigned OR personal phone (dispatcher picks), reviewed first,
     never more than one Pace Check text per driver every 2 hours.
   Phone numbers never enter this module on the page; the sender only passes them through planSend() and keeps last 4 digits. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PCShared = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var CFG = { BEHIND_MIN: 60, COOLDOWN_MIN: 120, SLOW_RATIO: 0.95, GAP_EXCESS_MIN: 15, GAP_REASON_MIN: 20, LATE_GRACE_MIN: 15, MSG_MAX: 600, MSG_MIN: 20, REQUEST_EXPIRE_MIN: 30 };
  var FROM = { inboxId: 'PNX0ANYmnR', name: 'Operations', number: '+16163334085', display: '(555) 555-0100' };
  var STATIONS = { DII5: { tz: 'America/New_York', zone: 'ET' }, DII4: { tz: 'America/Chicago', zone: 'CT' } };
  var SIGN = ' - BRDZ Robot';   // Clifford, Dec 21 2026 (was BRDZ Dispatch)
  var BARRIER_Q = 'Are you running into any barriers out there, or could you use any assistance? If so, let us know in your dispatch chat.';
  var PHONE_TYPES = { route: 'Route-assigned phone (Cortex)', personal: 'Personal phone (Cortex Associates)' };

  function fmtMin(m) { if (m === null || m === undefined || !isFinite(m)) return ''; var t = Math.round(m), h = Math.floor(t / 60) % 24, mm = ((t % 60) + 60) % 60; return ((h + 11) % 12 + 1) + ':' + (mm < 10 ? '0' : '') + mm + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function fmtDur(min) { min = Math.round(Math.abs(min)); var h = Math.floor(min / 60), m = min % 60; return h ? h + ' h' + (m ? ' ' + m + ' min' : '') : m + ' min'; }
  function first(n) { return String(n || '').trim().split(/\s+/)[0] || ''; }
  function shortName(n) { var p = String(n || '').trim().split(/\s+/).filter(function (x) { return !/^(jr|sr|ii|iii|iv)\.?$/i.test(x); }); return p.length < 2 ? (p[0] || '') : p[0] + ' ' + p[p.length - 1][0].toUpperCase() + '.'; }
  function round1(x) { return Math.round(x * 10) / 10; }

  /* ---------- who is behind ---------- */
  function projectable(r) { return r && (r.status === 'flag' || r.status === 'watch' || r.status === 'ok') && isFinite(r.over) && isFinite(r.projOut); }
  function isBehind(r, cfg) { cfg = cfg || CFG; return projectable(r) && r.over > cfg.BEHIND_MIN; }
  function isNear(r, cfg) { cfg = cfg || CFG; return projectable(r) && r.over > 0 && r.over <= cfg.BEHIND_MIN; }

  /* ---------- why (auto-detected) ---------- */
  function reasonsFor(r, cfg) {
    cfg = cfg || CFG; var out = [];
    var slow = isFinite(r.pace) && r.pace < cfg.SLOW_RATIO * 100;
    if (slow) out.push({ key: 'pace', label: 'Pace too slow', detail: 'Averaging ' + (r.sph != null ? r.sph + ' stops/hr' : r.pace + '% of plan') + (r.planSph != null ? " vs Amazon's plan of " + r.planSph + '/hr' : '') + (r.needSph ? '; needs about ' + r.needSph + '/hr from here to make 10 hours' : '') + ' (' + (r.paceBasis || 'recent stops') + ')' });
    var g = r.gaps;
    if (g && g.lostMin >= cfg.GAP_REASON_MIN) out.push({ key: 'gaps', label: 'Long gaps between stops', detail: g.count + ' long gap' + (g.count === 1 ? '' : 's') + ' (' + g.lostMin + ' min more than planned' + (g.longestMin ? '; longest ' + g.longestMin + ' min after ' + fmtMin(g.longestAt) : '') + ')' + (g.stalledMin ? '; no stop for the last ' + g.stalledMin + ' min' : '') });
    if (r.lateStart) out.push({ key: 'late', label: 'Late start', detail: r.firstStopPlan !== undefined
      ? (r.firstStopDone === false ? 'No stop reached yet, ' + r.lateMin + " min after Amazon's planned first-stop time (" + fmtMin(r.firstStopPlan) + ')'
        : 'First stop reached ' + fmtMin(r.firstStopAct) + ", " + r.lateMin + " min after Amazon's planned first-stop time (" + fmtMin(r.firstStopPlan) + ')')
      : "First stop reached more than 15 min after Amazon's planned first-stop time (" + r.lateMin + ' min)' });   // label "Late start" since Dec 14 2026 (was "Late departure")
    if (!out.length) out.push({ key: 'earlier', label: 'Lost time earlier', detail: 'Moving at about plan pace now but still ' + (r.behind > 0 ? r.behind + ' min behind plan' : 'behind') + ' from earlier in the route' });
    return out;
  }

  /* ---------- list for one or both stations ---------- */
  function behindList(datasets, cfg) {   // datasets: [{station, data}] -> rows sorted worst first
    cfg = cfg || CFG; var out = [];
    (datasets || []).forEach(function (ds) {
      var d = ds.data; if (!d || !d.rows) return;
      d.rows.forEach(function (r) {
        if (!isBehind(r, cfg)) return;
        var o = {}; for (var k in r) o[k] = r[k];
        o.station = ds.station; o.tz = STATIONS[ds.station].tz; o.zone = STATIONS[ds.station].zone; o.date = d.date;
        o.asOfTxt = d.asOfTxt || ''; o.reasons = reasonsFor(r, cfg);
        o.key = driverKey(o);
        out.push(o);
      });
    });
    return out.sort(function (a, b) { return b.over - a.over; });
  }
  function primaryTid(r) { var p = (r.drivers || []).filter(function (d) { return d.role === 'Primary'; })[0]; return p && p.tid ? p.tid : ((r.drivers || []).length === 1 && r.drivers[0].tid ? r.drivers[0].tid : ''); }
  function driverKey(r) { var t = primaryTid(r); return r.station + '|' + (t ? 'T:' + t : 'R:' + r.code); }
  function displayName(r) { return r.primary || r.name || ''; }

  /* ---------- message text ---------- */
  function driverText(r, opts) {
    opts = opts || {}; var zone = r.zone || (STATIONS[r.station] || {}).zone || '';
    var hi = 'Hi ' + (first(displayName(r)) || 'there') + ', BRDZ Dispatch pace check on ' + r.code + (opts.asOfTxt ? ' (' + opts.asOfTxt + ' ' + zone + ')' : '') + ': ' + r.done + ' of ' + r.total + ' stops done. ';
    var where = "At your current pace you'd finish around " + fmtMin(r.projOut) + ' ' + zone + ', ' + fmtDur(r.over) + ' past your 10-hour mark (' + fmtMin(r.limit) + '). ';
    var why = [], rs = r.reasons || reasonsFor(r);
    rs.forEach(function (x) {
      if (x.key === 'pace') why.push('your pace is ' + (r.sph != null ? r.sph + ' stops/hr' : r.pace + '% of plan') + (r.planSph != null ? " vs Amazon's plan of " + r.planSph + '/hr' : ''));
      if (x.key === 'gaps') {
        var older = r.gaps.count - (r.gaps.stalledMin ? 1 : 0);
        if (older > 0) why.push((older === 1 ? 'a long gap' : older + ' long gaps') + ' between stops');
        if (r.gaps.stalledMin) why.push('no stop has been completed since ' + fmtMin(r.lastAe) + ' (' + fmtDur(r.gaps.stalledMin) + ')');
        if (older <= 0 && !r.gaps.stalledMin) why.push('long gaps between stops');
      }
      if (x.key === 'late') why.push(r.firstStopDone === false ? 'you have not reached a stop yet, about ' + r.lateMin + " min after Amazon's planned first-stop time" : 'you reached your first stop about ' + r.lateMin + " min after Amazon's planned first-stop time");
      if (x.key === 'earlier') why.push('time was lost earlier in the route and has not been made back');
    });
    var whyTxt = why.length ? 'Why: ' + joinAnd(why) + '. ' : '';
    var ask = 'We need you to speed up' + (r.needSph ? ' to about ' + r.needSph + ' stops/hr' : '') + ' to finish within 10 hours. ' + BARRIER_Q;
    return hi + where + whyTxt + ask + SIGN;
  }
  function joinAnd(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function discordText(rows, meta) {   // meta: {asOf: {DII5:'3:00 PM', DII4:'2:00 PM'}}
    meta = meta || {}; var by = {}; rows.forEach(function (r) { (by[r.station] = by[r.station] || []).push(r); });
    var parts = [];
    ['DII5', 'DII4'].forEach(function (st) {
      var list = by[st]; if (!list || !list.length) return;
      var z = STATIONS[st].zone;
      var lines = list.map(function (r) {
        return '- **' + r.code + ' ' + shortName(displayName(r)) + '**: ' + r.done + '/' + r.total + ' stops, projected finish **' + fmtMin(r.projOut) + ' ' + z + '** (' + fmtDur(r.over) + ' past 10 h). Why: ' + (r.reasons || reasonsFor(r)).map(function (x) { return x.label.toLowerCase(); }).join(', ') + '.';
      });
      parts.push('**Pace check: ' + st + '**' + (meta.asOf && meta.asOf[st] ? ' (as of ' + meta.asOf[st] + ' ' + z + ')' : '') + '\n' + list.length + ' driver' + (list.length === 1 ? ' is' : 's are') + ' projected more than 1 hour past their 10-hour mark at current pace:\n' + lines.join('\n'));
    });
    if (!parts.length) return '';
    return parts.join('\n\n') + '\n\nIf you are on this list, we need you to pick up the pace. Running into any barriers or could use some assistance? Reach out to dispatch and let us know.';
  }

  /* ---------- 2-hour guard ---------- */
  /** log: [{key, status, at (ms), kind?}] (Pace Check sends from the PaceTexts tab + this browser's pending presses). Only Pace Check texts count:
      an entry with a kind other than 'pace' (e.g. the hourly efficiency pace texts) is ignored (Clifford, Dec 11 2026). Returns {blocked, last, untilMs, status}. */
  function cooldown(log, key, now, cfg) {
    cfg = cfg || CFG; var last = null;
    (log || []).forEach(function (e) { if (e.key !== key) return; if (e.kind && e.kind !== 'pace') return; if (['sent', 'sending', 'requested', 'practice'].indexOf(e.status) < 0) return; if (!last || e.at > last.at) last = e; });
    if (!last) return { blocked: false };
    var until = last.at + cfg.COOLDOWN_MIN * 60000;
    if (last.status === 'practice') return { blocked: false, last: last, untilMs: until, status: last.status };
    return { blocked: now < until, last: last, untilMs: until, status: last.status };
  }
  /** PaceTexts rows (objects from gviz) -> log entries */
  function logFromRows(rows, date) {
    return (rows || []).filter(function (r) { return !date || r.date === date; }).map(function (r) { return { key: r.driver_key, route: r.route, status: String(r.status || '').toLowerCase(), at: Date.parse(r.status_at_iso) || 0, request_id: r.request_id }; });
  }

  /* ---------- phones (sender only) ---------- */
  function normalizePhone(v) {
    if (v == null) return null;
    var d = String(v).replace(/(?:ext\.?|x)\s*\d+\s*$/i, '').replace(/\D/g, '');
    if (d.length === 11 && d[0] === '1') d = d.slice(1);
    if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return null;
    if (d.slice(1, 3) === '11' || d.slice(4, 6) === '11') return null;
    return '+1' + d;
  }
  function last4(p) { return String(p || '').replace(/\D/g, '').slice(-4); }

  /* ---------- sender: plan one request (never sends) ----------
     req   : {request_id, station, route_code, driver_key, phone_type, message, ms}
     ctx   : {data (today's pace data for the station), log (cooldown log), phones: {route: {CX: '+1..'}, personal: {tid: '+1..'}}, mode, now}
     return: {status, why, last4?, call?: {route, to, content}} -- status: sending | practice | blocked | no_phone | failed | expired */
  function planSend(req, ctx, cfg) {
    cfg = cfg || CFG; var now = ctx.now;
    if (now - req.ms > cfg.REQUEST_EXPIRE_MIN * 60000) return { status: 'expired', why: 'not handled within ' + cfg.REQUEST_EXPIRE_MIN + ' min; review and send again' };
    var code = String(req.route_code || '').trim().toUpperCase();
    var row = ctx.data && (ctx.data.rows || []).filter(function (r) { return r.code === code; })[0];
    if (!row) return { status: 'failed', why: code + ' is not in today\'s pace data for ' + req.station };
    var r = {}; for (var k in row) r[k] = row[k]; r.station = req.station;
    if (row.finished || row.status === 'done') return { status: 'failed', why: code + ' is finished in Cortex; no pace text needed' };
    var key = driverKey(r);
    if (req.driver_key && req.driver_key !== key) return { status: 'failed', why: 'driver on ' + code + ' changed since the page was loaded; press Submit and review again' };
    var cd = cooldown(ctx.log, key, now, cfg);
    if (cd.blocked) return { status: 'blocked', why: 'already texted at ' + new Date(cd.last.at).toISOString() + '; next Pace Check text allowed after ' + new Date(cd.untilMs).toISOString() };
    var msg = String(req.message || '').replace(/\s+$/, '');
    if (msg.length < cfg.MSG_MIN) return { status: 'failed', why: 'message is empty or too short' };
    if (msg.length > cfg.MSG_MAX) return { status: 'failed', why: 'message is longer than ' + cfg.MSG_MAX + ' characters' };
    var type = req.phone_type === 'personal' ? 'personal' : req.phone_type === 'route' ? 'route' : null;
    if (!type) return { status: 'failed', why: 'unknown phone type' };
    var ptid = primaryTid(r), raw;
    if (type === 'route') {   // Dec 12 2026: the driver's OWN route phone first (works on multi-driver / rescued routes where the route-level phone is ambiguous), then the route phone as before
      var rp = ctx.phones || {}, pin = ptid && (rp.routeByTidRoute || {})[ptid];
      raw = (ptid && (rp.routeByRouteTid || {})[code + ':' + ptid]) || (ptid && (!pin || pin === code) && (rp.routeByTid || {})[ptid]) || (rp.route || {})[code];
    } else raw = (ctx.phones.personal || {})[primaryTid(r)];
    var to = normalizePhone(raw);
    if (!to) return { status: 'no_phone', why: type === 'route' ? 'no route-assigned phone captured for ' + code + ' (not falling back to personal)' : 'no personal phone on file for this driver (not falling back to the route phone)' };
    if (to === FROM.number) return { status: 'no_phone', why: 'that phone is the Operations number itself' };
    if (ctx.mode !== 'live') return { status: 'practice', why: 'Pace Check texting is in practice mode; nothing was sent', last4: last4(to), key: key, message: msg };
    return { status: 'sending', last4: last4(to), key: key, call: { route: code, to: to, content: msg } };
  }

  return { CFG: CFG, FROM: FROM, STATIONS: STATIONS, SIGN: SIGN, BARRIER_Q: BARRIER_Q, PHONE_TYPES: PHONE_TYPES, fmtMin: fmtMin, fmtDur: fmtDur, first: first, shortName: shortName, round1: round1,
    isBehind: isBehind, isNear: isNear, reasonsFor: reasonsFor, behindList: behindList, primaryTid: primaryTid, driverKey: driverKey, displayName: displayName,
    driverText: driverText, discordText: discordText, cooldown: cooldown, logFromRows: logFromRows, normalizePhone: normalizePhone, last4: last4, planSend: planSend, joinAnd: joinAnd };
});
