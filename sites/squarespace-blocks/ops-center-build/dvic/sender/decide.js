/* ============================================================
   BRDZ DVIC sender: decision core (pure, no network). Lucy's box routine reads Requests from the "BRDZ DVIC Requests" sheet
   and Status / Rows_* / RequestStatus from "BRDZ DVIC Data", calls decide(),
   then does ONLY what it says. This is where the safety rules live, and it is unit-tested.
   Rules (Clifford, Dec 6-7 2026; v2 Dec 14 2026: Quo, personal phone, sweepers included, under-90 only):
     - a text is sent only if its request row exists (a dispatcher pressed Text AND reviewed/edited the draft), the driver is on
       TODAY's latest UNDER-90 list (route driver, or a sweeper with no route), 2 per driver per day,
       at least 30 min apart, request not older than 20 min, signature "- BRDZ Robot"
     - the message is plain text only (control / invisible characters stripped, no links), 10-480 characters including the signature
     - a text that was "sending" and never confirmed is marked failed and is NEVER re-sent
     - failures are never retried by the routine; a dispatcher presses Text again
   input = { now: ms, requests: [ {request_id,type,station,driver_name,route_code,reason,message,requested_by,client_epoch,row} ],
             statuses: [ {request_id,status,status_at_iso,detail} ]   // in sheet order, append-only
             latest: { DII5: {status:<Status row obj>, rows:[<Rows obj>]}, DII4: {...} } }
   output = { actions: [ {request_id, action, ...} ] }  action: send | check | reject | expire | fail-stuck | merge | received
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BRDZ_DVIC_DECIDE = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
  var EXPIRE_MIN = 20, SENDING_STUCK_MIN = 10, RUNNING_STUCK_MIN = 15, MAX_PER_DAY = 2, GAP_MIN = 30, MAX_SENDS_PER_RUN = 10;
  var TERMINAL = { sent: 1, failed: 1, expired: 1, rejected: 1, done: 1, merged: 1 };
  var SIG = 'BRDZ Robot', MAX_MSG = 480, MIN_MSG = 10;

  function today(station, now) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ[station], year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now)); }
  function noRouteDay(iso) {
    var p = iso.split('-'), y = +p[0], m = +p[1], d = +p[2];
    if (m === 7 && d === 4) return 'Independence Day';
    if (m === 12 && d === 25) return 'Christmas Day';
    if (m === 12 && d === 26) return 'the day after Christmas';
    if (m === 1 && d === 1) return "New Year's Day";
    if (m === 11) { var f = new Date(Date.UTC(y, 10, 1)).getUTCDay(); if (d === 1 + ((4 - f + 7) % 7) + 21) return 'Thanksgiving Day'; }
    return '';
  }
  function driverKey(name) {
    var t = String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').split(/\s+/)
      .filter(function (x) { return x && ['jr', 'sr', 'ii', 'iii', 'iv', 'v'].indexOf(x) < 0; });
    return t.length ? t[0] + '|' + t[t.length - 1] : '';
  }
  function isTrue(v) { return /^(true|1|yes)$/i.test(String(v || '')); }
  // plain text only: CRLF -> LF, other control characters and invisible / bidi-override characters removed, edges trimmed
  function cleanMsg(s) {
    return String(s == null ? '' : s).replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/g, '').replace(/^\s+/, '');
  }
  var LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|net|org|io|co|us|info|biz|ly|gl|me|app|xyz|ru|cn)\b)/i;

  function decide(input) {
    var now = input.now, actions = [], latestBy = {}, order = {};
    (input.statuses || []).forEach(function (s) { latestBy[s.request_id] = s; (order[s.request_id] = order[s.request_id] || []).push(s); });
    function firstSeen(id) { var l = order[id] || []; for (var i = 0; i < l.length; i++) if (l[i].status === 'received') return Date.parse(l[i].status_at_iso); return null; }

    // dedupe by request_id (form double submit), keep first row; oldest first
    var seen = {}, reqs = [];
    (input.requests || []).forEach(function (r) { if (!r || !r.request_id || seen[r.request_id]) return; seen[r.request_id] = 1; reqs.push(r); });
    function reqTime(r) {
      var c = Number(r.client_epoch);
      if (isFinite(c) && c > 0 && c <= now + 2 * 60000 && c >= now - 36 * 3600000) return c;   // sane client clock
      return firstSeen(r.request_id);                                                           // else first time the sender saw it
    }
    reqs.sort(function (a, b) { return ((reqTime(a) || now) - (reqTime(b) || now)) || ((a.row || 0) - (b.row || 0)); });

    // text history per driver today (for the 2/day and 30-min rules), from statuses of this sheet
    var sentLog = {};   // station|date|driverKey -> [ms]
    reqs.forEach(function (r) {
      if (r.type !== 'text') return;
      var st = latestBy[r.request_id]; if (!st || (st.status !== 'sent' && st.status !== 'sending')) return;
      var key = String(r.station).toUpperCase() + '|' + driverKey(r.driver_name);
      (sentLog[key] = sentLog[key] || []).push(Date.parse(st.status_at_iso) || reqTime(r) || now);
    });

    var sends = 0, checkPick = {};
    reqs.forEach(function (r) {
      var id = r.request_id, station = String(r.station || '').toUpperCase(), type = r.type, st = latestBy[id], status = st ? st.status : '';
      if (TERMINAL[status]) return;
      var t = reqTime(r);
      if (!TZ[station] || (type !== 'text' && type !== 'check')) { actions.push({ request_id: id, action: 'reject', detail: 'Unknown request' }); return; }
      if (status === 'sending' || status === 'running') {
        var at = Date.parse(st.status_at_iso), lim = status === 'sending' ? SENDING_STUCK_MIN : RUNNING_STUCK_MIN;
        if (isFinite(at) && (now - at) / 60000 > lim) {
          actions.push({ request_id: id, action: 'fail-stuck', detail: status === 'sending' ? 'No confirmation from the sender. Check Quo (Operations inbox) before sending again' : 'The check did not finish' });
        }
        return;   // fresh in-progress item: leave it alone (never double-send)
      }
      if (t === null) { actions.push({ request_id: id, action: 'received' }); return; }
      if ((now - t) / 60000 > EXPIRE_MIN) { actions.push({ request_id: id, action: 'expire', detail: 'Not picked up within ' + EXPIRE_MIN + ' minutes, so it was not sent' }); return; }
      var day = today(station, now), nr = noRouteDay(day);
      if (nr) { actions.push({ request_id: id, action: 'reject', detail: 'No routes today (' + nr + ')' }); return; }

      if (type === 'check') {
        if (checkPick[station]) { actions.push({ request_id: id, action: 'merge', detail: 'Merged into ' + checkPick[station] }); return; }
        var running = reqs.some(function (o) { return o.type === 'check' && String(o.station).toUpperCase() === station && o.request_id !== id && latestBy[o.request_id] && latestBy[o.request_id].status === 'running'; });
        if (running) { actions.push({ request_id: id, action: 'merge', detail: 'A check is already running' }); return; }
        checkPick[station] = id; actions.push({ request_id: id, action: 'check', station: station, date: day }); return;
      }

      // ---- text ----
      if (String(r.reason || '') !== 'under90') { actions.push({ request_id: id, action: 'reject', detail: 'Only under-90-second pre-trips can be texted' }); return; }
      var L = input.latest && input.latest[station];
      var S = L && L.status;
      if (!S || String(S.date) !== day || S.status !== 'ok') { actions.push({ request_id: id, action: 'reject', detail: 'No current check to text from' }); return; }
      var key = driverKey(r.driver_name), hit = null, wantRoute = String(r.route_code || '').trim();
      (L.rows || []).forEach(function (x) {
        if (hit || x.check_id !== S.check_id || x.list !== 'under90') return;
        if (driverKey(x.name) !== key || !key) return;
        // route driver: the route code must match; sweeper (no route): the request carries no route code
        if (isTrue(x.sweeper) ? wantRoute === '' : String(x.route_code) === wantRoute) hit = x;
      });
      if (!hit) { actions.push({ request_id: id, action: 'reject', detail: 'Driver is not on today\'s under-90 list' }); return; }
      var msg = cleanMsg(r.message);
      if (msg.length < MIN_MSG) { actions.push({ request_id: id, action: 'reject', detail: 'Message is empty' }); return; }
      if (LINK_RE.test(msg)) { actions.push({ request_id: id, action: 'reject', detail: 'Links are not allowed in these texts' }); return; }
      if (!/BRDZ Robot$/.test(msg)) msg = msg + ' - ' + SIG;
      if (msg.length > MAX_MSG) { actions.push({ request_id: id, action: 'reject', detail: 'Message is too long (' + MAX_MSG + ' characters at most, with the signature)' }); return; }
      var log = sentLog[station + '|' + key] || [];
      if (log.length >= MAX_PER_DAY) { actions.push({ request_id: id, action: 'reject', detail: 'Already texted ' + MAX_PER_DAY + ' times today' }); return; }
      if (log.some(function (ms) { return (now - ms) / 60000 < GAP_MIN; })) { actions.push({ request_id: id, action: 'reject', detail: 'Texted less than ' + GAP_MIN + ' minutes ago' }); return; }
      if (sends >= MAX_SENDS_PER_RUN) return;      // leave for the next run (still inside its 20 minutes)
      sends++; (sentLog[station + '|' + key] = log).push(now);
      actions.push({ request_id: id, action: 'send', station: station, date: day, driverName: hit.name, routeCode: hit.route_code || '', routeId: hit.route_id || '', sweeper: isTrue(hit.sweeper),
        vin4: hit.vin4 || '', seconds: hit.seconds === undefined ? '' : hit.seconds, requestedBy: String(r.requested_by || '').slice(0, 60), message: msg });
    });
    return { actions: actions };
  }
  return { decide: decide, driverKey: driverKey, cleanMsg: cleanMsg, noRouteDay: noRouteDay, today: today, constants: { EXPIRE_MIN: EXPIRE_MIN, MAX_PER_DAY: MAX_PER_DAY, GAP_MIN: GAP_MIN, MAX_MSG: MAX_MSG } };
});
