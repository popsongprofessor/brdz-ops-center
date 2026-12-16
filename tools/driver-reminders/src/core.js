/* BRDZ Pickup, First-leg/Hub & High-risk CDF reminders: shared logic (Node pipeline + Operations Center page + tests).
   Pure functions only: no network, no storage, never sends anything. Phone numbers never enter this module except as last-4 digits. */
/*CORE-START*/
var PRCore = (function () {
  'use strict';
  var STATIONS = { DII5: { tz: 'America/New_York', zone: 'ET' }, DII4: { tz: 'America/Chicago', zone: 'CT' } };
  var FROM = { inboxId: 'PNX0ANYmnR', name: 'Operations', number: '+16163334085' };
  var DEFAULT_WORDING = {
    intro: 'BRDZ Dispatch - {route} reminders for today:',
    hub: '- First-leg/hub delivery at stop {stop} ({pkgs}){when}. Do not miss it.',
    pickup: '- Pickup at stop {stop} ({count}{sub}){when}. Make sure every pickup is completed.',
    store: '- Store delivery at stop {stop} ({pkgs}){when}.',
    cdf: '- High-risk CDF at stop {stop} ({pkgs}): handle with care, make sure it goes to the right address, and follow all customer notes while respecting the property.',
    outro: 'Questions? Call dispatch.'
  };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayIn(ms, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
  function clock(ms, tz) { if (ms == null || !isFinite(ms)) return ''; return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)); }

  /* ---------- phones (last 4 only) ---------- */
  function last4(v) { var d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length >= 4 ? d.slice(-4) : ''; }
  function maskPhone(l4) { l4 = last4(l4); return l4 ? '\u2022\u2022\u2022-\u2022\u2022\u2022-' + l4 : ''; }
  /** Any US phone text -> '+1XXXXXXXXXX' or null (rejects short, fake and N11 numbers). Used server-side only. */
  function normalizePhone(v) {
    if (v == null) return null;
    var d = String(v).replace(/(?:ext\.?|x)\s*\d+\s*$/i, '').replace(/\D/g, '');
    if (d.length === 11 && d[0] === '1') d = d.slice(1);
    if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return null;
    if (d.slice(1, 3) === '11' || d.slice(4, 6) === '11') return null;
    return '+1' + d;
  }

  /* ---------- package numbers ---------- */
  /** DII5: last 6 digits (Clifford Dec 11). DII4: the entire TBA number. */
  function tbaDisplay(station, tba) { tba = String(tba || '').trim(); return station === 'DII4' ? tba : tba.replace(/\D/g, '').slice(-6); }
  function pkgText(station, tbas, more) {
    tbas = tbas || []; more = +more || 0;
    if (!tbas.length) return more ? more + ' pkgs' : 'package';
    var shown = tbas.map(function (t) { return tbaDisplay(station, t); }).join(', ');
    var lead = station === 'DII4' ? (tbas.length + more > 1 ? 'pkgs ' : 'pkg ') : (tbas.length + more > 1 ? 'pkgs ending ' : 'pkg ending ');
    return lead + shown + (more ? ' +' + more + ' more' : '');
  }

  /* ---------- Slack: "DII5 BRDZ Co-Leaders EST" webhook posts ---------- */
  /** Splits the Slack connector's channel text into messages: [{ ts, author, botId, text }] */
  function splitSlackMessages(raw) {
    var out = [], parts = String(raw || '').split(/\n(?==== Message from )/);
    parts.forEach(function (p) {
      var h = p.match(/=== Message from ([^\n]*?) at (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) [A-Z]{2,4} ===/); if (!h) return;
      var ts = (p.match(/Message TS: (\d+(?:\.\d+)?)/) || [])[1];
      var bot = (h[1].match(/\((B[0-9A-Z]+)\)/) || [])[1] || '';
      var body = p.split('\n').filter(function (l) { return /^>/.test(l); }).map(function (l) { return l.replace(/^> ?/, ''); }).join('\n');
      out.push({ ts: ts ? +ts : null, author: h[1].replace(/\s*\([^)]*\)\s*$/, '').trim(), botId: bot, text: body });
    });
    return out;
  }
  var LINE_RE = /^\s*((?:CX|TX)\d{1,4})\s*,\s*Stop\s*#?\s*(\d+)\s*\|(.*)$/i;
  /** One poor-delivery-experience post -> [{ route, stop, risk: 'high'|'medium'|'unlabeled', cycle, defects, tbas[], more }] (empty for any other post) */
  function parseCdfPost(text) {
    text = String(text || '');
    if (!/poor delivery experiences/i.test(text)) return [];
    var risk = 'unlabeled', cycle = '', out = [];
    text.split('\n').forEach(function (l) {
      if (/HIGH RISK/i.test(l)) { risk = 'high'; return; }
      if (/MEDIUM RISK/i.test(l)) { risk = 'medium'; return; }
      if (/LOW RISK/i.test(l)) { risk = 'low'; return; }
      var c = l.match(/^\s*(CYCLE_\w+)\s*$/i); if (c) { cycle = c[1].toUpperCase(); return; }
      var m = l.match(LINE_RE); if (!m) return;
      var rest = m[3], tbas = (rest.match(/TBA\d{9,15}/gi) || []).map(function (t) { return t.toUpperCase(); });
      var more = +((rest.match(/and (\d+) more packages?/i) || [])[1] || 0);
      var defects = (rest.match(/Defects:\s*(\d+)/i) || [])[1];
      out.push({ route: m[1].toUpperCase(), stop: +m[2], risk: risk, cycle: cycle, defects: defects == null ? null : +defects, tbas: tbas, more: more });
    });
    return out;
  }
  /** All CDF rows posted on the station-local day: [{...row, postTs}] merged per (route, stop), newest post first wins on duplicates. */
  function cdfForDay(messages, station, date, risks) {
    risks = risks || ['high'];
    var tz = STATIONS[station].tz, by = {}, posts = 0, latest = null;
    messages.slice().sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); }).forEach(function (m) {
      if (!m.ts || dayIn(m.ts * 1000, tz) !== date) return;
      var rows = parseCdfPost(m.text); if (!rows.length) return;
      posts++; latest = Math.max(latest || 0, m.ts * 1000);
      rows.forEach(function (r) {
        if (risks.indexOf(r.risk) < 0) return;
        var k = r.route + '|' + r.stop, o = by[k];
        if (!o) by[k] = o = { route: r.route, stop: r.stop, risk: r.risk, defects: r.defects, tbas: [], more: 0, postTs: m.ts };
        r.tbas.forEach(function (t) { if (o.tbas.indexOf(t) < 0) o.tbas.push(t); });
        o.more = Math.max(o.more, r.more); o.defects = r.defects != null ? r.defects : o.defects; o.postTs = m.ts;
      });
    });
    return { posts: posts, latestPostAt: latest, rows: Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.route < b.route ? -1 : a.route > b.route ? 1 : a.stop - b.stop; }) };
  }

  /* ---------- Cortex stops -> reasons ---------- */
  /** stop from the capture: { seq, pickup, hub, store, sub, pickups, pkgs, pe, done } -> reason objects */
  function stopReasons(s, opts) {
    var out = [];
    if (s.seq === 1) return out;                                  // stop 1 = the station load, never a reminder
    if (s.hub) out.push({ kind: 'hub', stop: s.seq, pkgs: s.pkgs || 0, pe: s.pe || null, done: !!s.done });
    if (s.pickup) out.push({ kind: 'pickup', stop: s.seq, count: s.pickups || 1, sub: s.sub || '', pe: s.pe || null, done: !!s.done });
    if (s.store && opts && opts.includeStore) out.push({ kind: 'store', stop: s.seq, pkgs: s.pkgs || 0, pe: s.pe || null, done: !!s.done });
    return out;
  }
  function reasonKey(r) { return r.kind + ':' + r.stop + (r.kind === 'cdf' ? ':' + (r.tbas || []).join('+') : ''); }
  var ORDER = { hub: 0, pickup: 1, store: 2, cdf: 3 };
  function sortReasons(list) { return list.sort(function (a, b) { return (ORDER[a.kind] - ORDER[b.kind]) || (a.stop - b.stop); }); }

  function fill(t, v) { return String(t).replace(/\{(\w+)\}/g, function (_, k) { return v[k] == null ? '' : String(v[k]); }); }
  function reasonLine(station, r, tz, w) {
    w = w || DEFAULT_WORDING;
    var when = r.pe ? ', planned around ' + clock(r.pe, tz) : '';
    if (r.kind === 'hub') return fill(w.hub, { stop: r.stop, pkgs: r.pkgs === 1 ? '1 pkg' : (r.pkgs || 0) + ' pkgs', when: when });
    if (r.kind === 'store') return fill(w.store, { stop: r.stop, pkgs: r.pkgs === 1 ? '1 pkg' : (r.pkgs || 0) + ' pkgs', when: when });
    if (r.kind === 'pickup') return fill(w.pickup, { stop: r.stop, count: r.count === 1 ? '1 pickup' : r.count + ' pickups', sub: r.sub ? ', ' + r.sub : '', when: when });
    if (r.kind === 'cdf') return fill(w.cdf, { stop: r.stop, pkgs: pkgText(station, r.tbas, r.more) });
    return '';
  }
  /** The one combined text for a driver. Only open reasons not already texted (skipKeys) are included. Returns '' when nothing is left. */
  function buildMessage(station, route, reasons, opts) {
    opts = opts || {}; var w = Object.assign({}, DEFAULT_WORDING, opts.wording || {}), tz = STATIONS[station].tz, skip = opts.skipKeys || {};
    var open = sortReasons(reasons.filter(function (r) { return !r.done && !skip[reasonKey(r)]; }));
    if (!open.length) return '';
    return [fill(w.intro, { route: route })].concat(open.map(function (r) { return reasonLine(station, r, tz, w); })).concat([w.outro]).join('\n');
  }
  var GSM = '@\u00a3$\u00a5\u00e8\u00e9\u00f9\u00ec\u00f2\u00c7\n\u00d8\u00f8\r\u00c5\u00e5\u0394_\u03a6\u0393\u039b\u03a9\u03a0\u03a8\u03a3\u0398\u039e\u00c6\u00e6\u00df\u00c9 !"#\u00a4%&\'()*+,-./0123456789:;<=>?\u00a1ABCDEFGHIJKLMNOPQRSTUVWXYZ\u00c4\u00d6\u00d1\u00dc\u00a7\u00bfabcdefghijklmnopqrstuvwxyz\u00e4\u00f6\u00f1\u00fc\u00e0^{}\\[~]|\u20ac';
  function segments(text) {
    text = String(text || ''); if (!text) return 0;
    var gsm = true; for (var i = 0; i < text.length; i++) if (GSM.indexOf(text[i]) < 0) { gsm = false; break; }
    var one = gsm ? 160 : 70, many = gsm ? 153 : 67;
    return text.length <= one ? 1 : Math.ceil(text.length / many);
  }

  /* ---------- compile (box pipeline, 11:00 AM station time) ---------- */
  /** capture: { routes: [{ code, driver, tid, stopsTotal, stops:[...] }] }  cdf: cdfForDay() result  phones: { tid: last4 }  */
  function compile(o) {
    var st = o.station, date = o.date, settings = o.settings || {}, notes = [], unmatched = [];
    var routes = {}, list = (o.capture && o.capture.routes) || [];
    list.forEach(function (r) { if (/^CX/i.test(r.code)) routes[r.code.toUpperCase()] = r; });
    var entries = {};
    function entry(code) {
      if (entries[code]) return entries[code];
      var r = routes[code] || {}; var l4 = r.tid && o.phones ? last4(o.phones[r.tid]) : '';
      return (entries[code] = { route: code, driver: r.driver || '', tid: r.tid || '', last4: l4 || '', reasons: [] });
    }
    list.forEach(function (r) {
      if (!/^CX/i.test(r.code)) return;
      (r.stops || []).forEach(function (s) { stopReasons(s, settings).forEach(function (x) { entry(r.code.toUpperCase()).reasons.push(x); }); });
    });
    ((o.cdf && o.cdf.rows) || []).forEach(function (c) {
      if (!routes[c.route]) { unmatched.push({ route: c.route, stop: c.stop, why: 'route not in today\'s Cortex CX routes' }); return; }
      var stp = (routes[c.route].stops || []).filter(function (s) { return s.seq === c.stop; })[0];
      if (!stp) { var al = (routes[c.route].all || []).filter(function (x) { return x[0] === c.stop; })[0]; if (al) stp = { seq: al[0], pe: al[1], done: !!al[2] }; }
      entry(c.route).reasons.push({ kind: 'cdf', stop: c.stop, tbas: c.tbas.slice(), more: c.more || 0, defects: c.defects, pe: stp ? stp.pe || null : null, done: !!(stp && stp.done) });
    });
    var out = Object.keys(entries).sort().map(function (code) {
      var e = entries[code]; sortReasons(e.reasons);
      e.message = buildMessage(st, code, e.reasons, { wording: settings.wording });
      e.chars = e.message.length; e.segments = segments(e.message);
      e.open = e.reasons.filter(function (r) { return !r.done; }).length;
      if (!e.driver) notes.push(code + ': no driver found in Cortex.');
      return e;
    });
    var cdfStatus = !o.cdfSource ? 'no-source' : (o.cdf && o.cdf.posts ? 'ok' : 'no-post-yet');
    return {
      v: 1, station: st, date: date, compiledAt: o.now, status: 'ok', mode: settings.mode === 'live' ? 'live' : 'practice',
      sources: {
        cortex: { routes: Object.keys(routes).length, capturedAt: o.capture && o.capture.capturedAt || null },
        cdf: { source: o.cdfSource || null, status: cdfStatus, posts: o.cdf ? o.cdf.posts : 0, latestPostAt: o.cdf ? o.cdf.latestPostAt : null, checkedAt: o.cdfCheckedAt || null },
        phones: { onFile: out.filter(function (e) { return e.last4; }).length, needed: out.length }
      },
      entries: out, unmatchedCdf: unmatched, notes: notes
    };
  }

  /* ---------- send state (page + server agree on these) ---------- */
  var FINAL_OK = ['sent', 'sending'];
  /** ReminderSends rows (objects) -> { route: { status, at, keys:{}, requestId, last4 } } for one station/day. Last row per route wins for status; sent keys accumulate. */
  function sendState(rows, station, date) {
    var out = {};
    (rows || []).forEach(function (r) {
      if (String(r.station).toUpperCase() !== station || r.date !== date || !r.route) return;
      var o = out[r.route] || (out[r.route] = { status: '', at: null, keys: {}, requestId: '', sentAt: null });
      var d = {}; try { d = JSON.parse(r.detail || '{}'); } catch (e) {}
      o.status = String(r.status || ''); o.at = Date.parse(r.status_at_iso) || o.at; o.requestId = r.request_id || o.requestId; o.why = d.why || '';
      o.by = o.by || {};
      if (FINAL_OK.indexOf(o.status) >= 0) { (d.keys || []).forEach(function (k) { o.keys[k] = 1; if (o.status === 'sending' && !o.by[k]) o.by[k] = r.request_id; if (o.status === 'sent') o.by[k] = 'sent'; }); if (o.status === 'sent') o.sentAt = o.at; }
      else if (o.status === 'failed' && r.request_id) { Object.keys(o.by).forEach(function (k) { if (o.by[k] === r.request_id) { delete o.keys[k]; delete o.by[k]; } }); }
    });
    return out;
  }
  /** What a row can do now. pending = { route: ms } from this browser's own recent presses. */
  function rowState(entry, state, pending, now) {
    var s = state || { status: '', keys: {} }, p = pending && pending[entry.route];
    var unsent = entry.reasons.filter(function (r) { return !r.done && !s.keys[reasonKey(r)]; });
    var info = { selectable: false, label: '', tone: '', unsent: unsent.length };
    if (!entry.open) { info.label = 'Already done in Cortex'; info.tone = 'muted'; return info; }
    if (p && now - p < 15 * 60000 && !(s.at && s.at >= p)) { info.label = 'Queued'; info.tone = 'info'; return info; }
    if (s.status === 'sending' && now - s.at < 30 * 60000) { info.label = 'Sending'; info.tone = 'info'; return info; }
    if (!entry.last4) { info.label = 'No phone on file'; info.tone = 'bad'; return info; }
    if (!unsent.length) { info.label = s.status === 'sending' ? 'Unconfirmed: check Quo' : 'Sent'; info.tone = s.status === 'sending' ? 'warn' : 'good'; return info; }
    info.selectable = true;
    if (s.sentAt) { info.label = 'Sent, ' + unsent.length + ' new reason' + (unsent.length > 1 ? 's' : ''); info.tone = 'warn'; }
    else if (s.status === 'failed') { info.label = 'Failed' + (s.why ? ': ' + s.why : ''); info.tone = 'bad'; }
    else if (s.status === 'practice') { info.label = 'Practice (not sent)'; info.tone = 'muted'; }
    else if (s.status === 'expired') { info.label = 'Request expired'; info.tone = 'warn'; }
    else { info.label = 'Ready'; info.tone = ''; }
    return info;
  }
  function selectAll(entries, states, pending, now) { var o = {}; entries.forEach(function (e) { if (rowState(e, states[e.route], pending, now).selectable) o[e.route] = true; }); return o; }

  /* ---------- server: plan a send request (never sends) ---------- */
  /** req: { request_id, routes[] }  snapshot: compile() output  phones: { tid: '+1...' }  state: sendState()  -> { results:[{route,status,why,last4,keys,message}], calls:[{route,to,content,keys,last4}] }
      mode 'practice' never produces calls. */
  function planRequest(req, snapshot, phones, state, mode, wording) {
    var res = [], calls = [], by = {}; (snapshot.entries || []).forEach(function (e) { by[e.route] = e; });
    var seen = {};
    (req.routes || []).forEach(function (code) {
      code = String(code).trim().toUpperCase(); if (!code || seen[code]) return; seen[code] = 1;
      var e = by[code];
      if (!e) { res.push({ route: code, status: 'failed', why: 'not on today\'s reminder list' }); return; }
      var s = state[code] || { keys: {}, status: '' };
      if (s.status === 'sending') { res.push({ route: code, status: 'already_sent', why: 'a text for this driver is already being sent', last4: e.last4 }); return; }
      var msg = buildMessage(snapshot.station, code, e.reasons, { skipKeys: s.keys, wording: wording });
      var keys = e.reasons.filter(function (r) { return !r.done && !s.keys[reasonKey(r)]; }).map(reasonKey);
      if (!msg) { res.push({ route: code, status: 'already_sent', why: e.open ? 'every reason was already texted today' : 'everything is already done in Cortex', last4: e.last4 }); return; }
      var to = e.tid && phones ? normalizePhone(phones[e.tid]) : null;
      if (!to) { res.push({ route: code, status: 'no_phone', why: 'no personal phone on file in Cortex Associates', last4: '' }); return; }
      if (mode !== 'live') { res.push({ route: code, status: 'practice', why: 'texting is in practice mode; nothing was sent', last4: last4(to), keys: keys, message: msg }); return; }
      res.push({ route: code, status: 'sending', last4: last4(to), keys: keys, message: msg });
      calls.push({ route: code, to: to, content: msg, keys: keys, last4: last4(to) });
    });
    return { results: res, calls: calls };
  }

  return { STATIONS: STATIONS, FROM: FROM, DEFAULT_WORDING: DEFAULT_WORDING, dayIn: dayIn, clock: clock, last4: last4, maskPhone: maskPhone, normalizePhone: normalizePhone,
    tbaDisplay: tbaDisplay, pkgText: pkgText, splitSlackMessages: splitSlackMessages, parseCdfPost: parseCdfPost, cdfForDay: cdfForDay, stopReasons: stopReasons,
    reasonKey: reasonKey, reasonLine: reasonLine, buildMessage: buildMessage, segments: segments, compile: compile, sendState: sendState, rowState: rowState,
    selectAll: selectAll, planRequest: planRequest };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PRCore;
/*CORE-END*/
