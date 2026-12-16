/* Live Quo texting helpers for the efficiency pace updates (pure functions, no network, never sends anything).
   Dec 11 2026 (Clifford): pace updates go from the Quo "Operations" number to the phone number ASSIGNED TO EACH DRIVER'S ROUTE in Cortex
   (route page -> Contact -> Current device), NEVER the personal number under the driver's associate record.
   Privacy: phone numbers live ONLY in the transient files of one Late RTS run (the capture's lrts-phones-<ST>.json and the
   lrts-quo-wave-<ST>.json built from it). onroad-cleanup.sh deletes both. State, out/ files, history and sheets only ever hold the last 4 digits. */
'use strict';
const fs = require('fs'), path = require('path');

const QUO = { inboxId: 'PNX0ANYmnR', name: 'Operations', from: '+16163334085' };   // verified with user-Quo list-inboxes on Dec 11 2026
const BULK_MIN = 2, BULK_MAX = 40;                                                   // send-bulk-messages accepts 2-40 recipients; one recipient needs send-message
const LIVE_STATUSES = ['sent', 'sending'];                                           // a text in either state blocks a second one for the same (date, station, slot, route)
const PHONES_MAX_AGE_MIN = 60;

/** Any US/Canada phone text -> '+1XXXXXXXXXX', else null. Rejects fake/short/long numbers and numbers that are not valid NANP (area code/exchange start 2-9). */
function normalizePhone(v) {
  if (v == null) return null;
  let d = String(v).replace(/(?:ext\.?|x)\s*\d+\s*$/i, '').replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return null;
  if (d.slice(1, 3) === '11' || d.slice(4, 6) === '11') return null;   // N11 codes (911, 411...)
  return '+1' + d;
}
const last4 = e164 => String(e164 || '').replace(/\D/g, '').slice(-4);
const mask = e164 => e164 ? '(***) ***-' + last4(e164) : '(unknown)';

/** Texting mode. --practice always wins; then EFF_TEXTING; then config/texting.json; default practice. */
function mode(opts) {
  opts = opts || {};
  if (opts.practiceFlag) return 'practice';
  const env = process.env.EFF_TEXTING; if (env === 'live' || env === 'practice') return env;
  const dir = process.env.EFF_CONFIG_DIR || path.join(__dirname, '..', 'config');
  try { const c = JSON.parse(fs.readFileSync(path.join(dir, 'texting.json'), 'utf8')); if (c.mode === 'live') return 'live'; } catch (e) {}
  return 'practice';
}

function phonesFile(station) {
  const dir = process.env.EFF_PHONES_DIR || process.env.LRTS_DOWNLOADS || '/home/box/Downloads';
  return path.join(dir, 'lrts-phones-' + station + '.json');
}
function quoDir() { return process.env.EFF_QUO_DIR || process.env.EFF_PHONES_DIR || process.env.LRTS_DOWNLOADS || '/home/box/Downloads'; }
/** Dec 12 2026 (Clifford): DII5 and DII4 waves go out as ONE Quo batch: the combined transient send file (phone numbers inside; deleted by onroad-prep.js and onroad-cleanup.sh). */
function quoAllFile() { return path.join(quoDir(), 'lrts-quo-wave-ALL.json'); }
function quoFile(station) {
  return path.join(quoDir(), 'lrts-quo-wave-' + station + '.json');   // deleted by onroad-prep.sh and onroad-cleanup.sh
}

/** Name keys for matching an enrolled driver to Cortex's driver name (Dec 12 2026): lower-case, no accents/punctuation, full name plus first+last (same rule as the capture script). */
function normName(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/[\s'-]+/g, ' ').trim(); }
function nameKeys(n) { const w = normName(n).split(' ').filter(Boolean); if (!w.length) return []; const ks = [w.join(' ')]; if (w.length > 2) ks.push(w[0] + ' ' + w[w.length - 1]); return ks; }
/** One phone-ish value (string or {to|phone}) -> raw string or ''. */
const rawOf = p => typeof p === 'string' ? p : (p && (p.to || p.phone)) || '';
const strMap = m => { const out = {}; if (m && typeof m === 'object' && !Array.isArray(m)) Object.keys(m).forEach(k => { const v = rawOf(m[k]); if (v) out[k] = v; }); return out; };
/** Per-driver maps of one file (transient capture or private day file): byTid {tid: phone}, byRouteTid {'CX123:tid': phone}, byDriver {name key: phone}, tidRoute {tid: route}, routeTids {route: [tid]}, ambiguous [route]. Missing = empty (older files). */
function driverMaps(j) {
  const rt = {}; Object.keys(j.routeTids || {}).forEach(c => { if (Array.isArray(j.routeTids[c])) rt[c] = j.routeTids[c].filter(x => typeof x === 'string'); });
  const tr = {}; Object.keys(j.transporterRoute || {}).forEach(t => { if (typeof j.transporterRoute[t] === 'string') tr[t] = j.transporterRoute[t]; });
  return { byTid: strMap(j.byTransporter), byRouteTid: strMap(j.byRouteTransporter), byDriver: strMap(j.byDriver), tidRoute: tr, routeTids: rt, ambiguous: Array.isArray(j.ambiguous) ? j.ambiguous.slice() : [] };
}

/** Reads the transient route-phone capture and checks station, day and freshness. Returns { map, problem?, maps }. */
function readTransient(station, day, nowMs, file) {
  let j; try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { map: {}, problem: 'no route-phone capture for this run (' + path.basename(file) + ' missing or unreadable)' }; }
  if (!j || typeof j !== 'object') return { map: {}, problem: 'route-phone capture is not valid JSON data' };
  if (j.station !== station) return { map: {}, problem: 'route-phone capture is for ' + j.station + ', not ' + station };
  if (j.day && day && j.day !== day) return { map: {}, problem: 'route-phone capture is for ' + j.day + ', not ' + day };
  const age = (nowMs - (j.capturedAt || 0)) / 60000;
  if (!(age <= PHONES_MAX_AGE_MIN)) return { map: {}, problem: 'route-phone capture is ' + (isFinite(age) ? Math.round(age) + ' min old' : 'undated') + ' (limit ' + PHONES_MAX_AGE_MIN + ')' };
  const map = {}; Object.keys(j.phones || {}).forEach(code => { const p = j.phones[code]; map[code] = typeof p === 'string' ? p : p && (p.to || p.phone); });
  return { map, maps: driverMaps(j) };
}

/** Private daily ROUTE-ASSIGNED phone file (Pace Check, Clifford approved Dec 11 2026): written by every Late RTS capture through
    pace-check/sender/stash-phones.js, deleted at end of day. Folder: EFF_DAY_PHONES_DIR, else PC_PRIVATE; when a test redirects the transient
    folder (EFF_PHONES_DIR / LRTS_DOWNLOADS) the fallback is OFF unless EFF_DAY_PHONES_DIR names a folder, so tests never read the live folder. */
function dayPhonesDir() {
  if (process.env.EFF_DAY_PHONES_DIR) return process.env.EFF_DAY_PHONES_DIR;
  if (process.env.EFF_PHONES_DIR || process.env.LRTS_DOWNLOADS) return null;
  return process.env.PC_PRIVATE || '/home/box/pace-check-private';
}
function dayPhonesFile(station, day) {
  const dir = dayPhonesDir();
  return dir && day ? path.join(dir, 'route-phones-' + station + '-' + day + '.json') : null;
}

/** Reads the private daily route-phone file {station, day, updatedAt, byRoute}. Same station, day and 60-minute checks (age from updatedAt).
    Only used as a fallback; never deleted here (end-of-day cleanup removes it). Returns { map, problem? }. */
function readDayPhones(station, day, nowMs, file) {
  const base = path.basename(file);
  let j; try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { map: {}, problem: base + ' missing or unreadable' }; }
  if (!j || typeof j !== 'object') return { map: {}, problem: base + ' is not valid JSON data' };
  if (j.station !== station) return { map: {}, problem: base + ' is for ' + j.station + ', not ' + station };
  if (j.day !== day) return { map: {}, problem: base + ' is for ' + (j.day || 'no day') + ', not ' + day };
  const ts = typeof j.updatedAt === 'number' ? j.updatedAt : (typeof j.updatedAt === 'string' ? Date.parse(j.updatedAt) : NaN);
  const age = (nowMs - ts) / 60000;
  if (!(age <= PHONES_MAX_AGE_MIN)) return { map: {}, problem: base + ' is ' + (isFinite(age) ? Math.round(age) + ' min old' : 'undated') + ' (limit ' + PHONES_MAX_AGE_MIN + ')' };
  const map = {}; Object.keys(j.byRoute || {}).forEach(code => { const p = j.byRoute[code]; map[code] = typeof p === 'string' ? p : p && (p.to || p.phone); });
  return { map, maps: driverMaps(j) };
}

/** Reads this run's route-phone capture. Returns { map: {CXnnn: '+1...'}, problem?: string, source?: 'transient'|'day-file' }.
    A missing, wrong-day or old file = nobody can be texted.
    Dec 12 2026 (Clifford approved): when the transient lrts-phones-<ST>.json is missing, unreadable, or fails the station/day/freshness checks
    (Late RTS prep deletes it at the start of each run, before the new capture is written), fall back to the private daily route-phone file
    route-phones-<ST>-<day>.json, with the same checks. Route-assigned phones only; personal-phone files are never read. */
function loadRoutePhones(station, day, nowMs, file) {
  file = file || phonesFile(station);
  const primary = readTransient(station, day, nowMs, file);
  const df = dayPhonesFile(station, day);
  const alt = df ? readDayPhones(station, day, nowMs, df) : null;
  // layers = every usable phone source, transient first; phoneForDriver walks them per driver (a driver the transient capture dropped is still found in the day file)
  const layers = [];
  if (!primary.problem) layers.push({ name: 'transient', map: primary.map, maps: primary.maps });
  if (alt && !alt.problem) layers.push({ name: 'day-file', map: alt.map, maps: alt.maps });
  if (!primary.problem) return { map: primary.map, source: 'transient', layers };
  if (!df) return primary;
  if (!alt.problem) return { map: alt.map, source: 'day-file', layers };
  return { map: {}, problem: primary.problem + '; fallback daily route-phone file not usable: ' + alt.problem };
}

/** Phone for one enrolled route (route-assigned only). Returns { to } or { skip }. */
function phoneFor(code, phoneMap) {
  const raw = phoneMap[code];
  if (raw == null || raw === '') return { skip: 'no route-assigned phone captured from Cortex (not falling back to a personal number)' };
  const to = normalizePhone(raw);
  if (!to) return { skip: 'route-assigned phone is not a valid US number' };
  if (to === QUO.from) return { skip: 'route-assigned phone is the Operations number itself' };
  return { to };
}

/** Phone for one ENROLLED DRIVER on a route (Dec 12 2026, Clifford: "it doesn't need to be ambiguous": on a multi-driver / rescued route every driver has their OWN route phone in Cortex).
    e = {code, driver, transporterId}; route = the live snapshot route ({transporterIds}); phones = loadRoutePhones() result. Never uses a personal number.
    Order (transient capture first, then the private day file, PER DRIVER): 1) transporter id (that driver's phone on this route, then the driver's phone for the day),
    2) driver name, 3) the route phone, only when it is this driver's: a route with a single driver, a phone the capture tied to this driver's id, or (transient capture only) a route
    that was not ambiguous. A route phone that belongs to another driver on the route is never used. Returns { to, via } or { skip }. */
function phoneForDriver(e, route, phones) {
  const layers = (phones && phones.layers) || [], code = e.code, tid = e.transporterId || '';
  const NONE = 'no route-assigned phone captured from Cortex (not falling back to a personal number)';
  const cands = [];   // [via, raw]
  layers.forEach(L => {
    const m = L.maps || {};
    if (tid && m.byRouteTid && m.byRouteTid[code + ':' + tid]) cands.push(['transporter-on-route/' + L.name, m.byRouteTid[code + ':' + tid]]);
    if (tid && m.byTid && m.byTid[tid]) { const pin = (m.tidRoute || {})[tid]; if (!pin || pin === code) cands.push(['transporter/' + L.name, m.byTid[tid]]); }
  });
  const keys = nameKeys(e.driver);
  layers.forEach(L => { const m = L.maps || {}; keys.some(k => { if (m.byDriver && m.byDriver[k]) { cands.push(['driver-name/' + L.name, m.byDriver[k]]); return true; } return false; }); });
  const nDrivers = route && Array.isArray(route.transporterIds) ? route.transporterIds.length : 0;
  layers.forEach(L => {
    const raw = (L.map || {})[code]; if (raw == null || raw === '') return;
    const m = L.maps || {}, rt = (m.routeTids || {})[code];
    if ((m.ambiguous || []).indexOf(code) >= 0) return;
    if (rt && rt.length) { if (tid && rt.indexOf(tid) >= 0) cands.push(['route/' + L.name, raw]); return; }   // the capture tied this phone to specific driver(s): only they may use it
    if (nDrivers <= 1 || L.name === 'transient') cands.push(['route/' + L.name, raw]);                       // unattributed: solo route, or a fresh capture that kept the route un-ambiguous
  });
  let invalid = false;
  for (const c of cands) {
    const to = normalizePhone(c[1]);
    if (!to) { invalid = true; continue; }
    if (to === QUO.from) return { skip: 'route-assigned phone is the Operations number itself' };
    return { to, via: c[0] };
  }
  if (invalid) return { skip: 'route-assigned phone is not a valid US number' };
  const hasRoute = layers.some(L => (L.map || {})[code]) || layers.some(L => ((L.maps || {}).ambiguous || []).indexOf(code) >= 0);
  return { skip: hasRoute || nDrivers > 1 ? 'no route-assigned phone could be tied to this driver on a multi-driver route (not falling back to a personal number)' : NONE };
}

/** Has this (date, station) state already texted / claimed this slot+route? state is the per-day, per-station state, so date and station are implied. */
function alreadyClaimed(state, slot, code) {
  return (state.texts || []).some(t => t.code === code && t.slot === slot && LIVE_STATUSES.indexOf(t.status) >= 0);
}
function finalClaimed(state, code) {
  return !!(state.finalTexted || {})[code] || (state.texts || []).some(t => t.code === code && t.final && LIVE_STATUSES.indexOf(t.status) >= 0);
}

/** Ready-to-call user-Quo arguments. 1 recipient -> send-message; 2..40 -> send-bulk-messages (personalized 'messages'); more -> several bulk calls. */
function buildQuoCalls(items) {   // items: {code, to, body, station?}; with a station every call also carries refs ['DII5:CX300', ...] (route codes can repeat across stations)
  const calls = [], from = QUO.from;
  const msgs = items.map(x => ({ to: x.to, content: x.body }));
  if (msgs.length === 0) return calls;
  const mk = (tool, ch, args) => { const c = { tool, codes: ch.map(x => x.code), args }; if (ch.some(x => x.station)) c.refs = ch.map(x => (x.station ? x.station + ':' : '') + x.code); return c; };
  if (msgs.length === 1) return [mk('send-message', [items[0]], { from, to: msgs[0].to, content: msgs[0].content })];
  for (let i = 0; i < msgs.length; i += BULK_MAX) {
    const ch = items.slice(i, i + BULK_MAX), ms = msgs.slice(i, i + BULK_MAX);
    if (ms.length === 1) calls.push(mk('send-message', ch, { from, to: ms[0].to, content: ms[0].content }));
    else calls.push(mk('send-bulk-messages', ch, { from, messages: ms }));
  }
  return calls;
}

/** One per-station Quo send file (what eff.js textwave writes) -> flat items [{station, code, to, body}] in call order. */
function quoItems(q, station) {
  const out = [];
  ((q && q.calls) || []).forEach(c => {
    if (!c || !c.args) return;
    if (c.tool === 'send-message') out.push({ station, code: (c.codes || [])[0], to: c.args.to, body: c.args.content });
    else (c.args.messages || []).forEach((m, i) => out.push({ station, code: (c.codes || [])[i], to: m.to, body: m.content }));
  });
  return out.filter(x => x.code && x.to && x.body);
}

/** Merges the stations' send files into ONE batch. parts = [{station, q}] (q = parsed per-station Quo file). Returns { items, calls, dropped }.
    Items keep station order, then call order. A phone that two different stations' routes would both text is ambiguous: neither is texted
    (dropped, reported; the caller releases the claims). Within one station a phone already appears once (eff.js textwave removes shared phones). */
function combineQuo(parts) {
  const all = []; parts.forEach(p => quoItems(p.q, p.station).forEach(x => all.push(x)));
  const stationsByPhone = {}; all.forEach(x => { (stationsByPhone[x.to] = stationsByPhone[x.to] || {})[x.station] = 1; });
  const items = [], dropped = [];
  all.forEach(x => { if (Object.keys(stationsByPhone[x.to]).length > 1) dropped.push({ station: x.station, code: x.code }); else items.push(x); });
  return { items, calls: buildQuoCalls(items), dropped };
}

/** Cleans up this module's transient files for one station (used by tests; onroad-cleanup.sh does the same by glob). The combined file goes with them. */
function removeTransient(station) { [phonesFile(station), quoFile(station), quoAllFile()].forEach(f => { try { fs.unlinkSync(f); } catch (e) {} }); }

module.exports = { QUO, BULK_MIN, BULK_MAX, LIVE_STATUSES, PHONES_MAX_AGE_MIN, normalizePhone, last4, mask, mode, phonesFile, quoFile, quoAllFile, quoItems, combineQuo, dayPhonesFile, loadRoutePhones, phoneFor, phoneForDriver, normName, nameKeys,
  alreadyClaimed, finalClaimed, buildQuoCalls, removeTransient };
