#!/usr/bin/env node
/* Daily private phone files for Pace Check (Clifford approved Dec 11 2026: box-only, deleted every night at EOD).
     node sender/stash-phones.js route    <DII5|DII4> <lrts-phones-<ST>.json>   merge the Late RTS capture's ROUTE-ASSIGNED phones (by route code)
     node sender/stash-phones.js personal <DII5|DII4> <file.json>               merge Cortex Associates PERSONAL phones (by transporter id)
   Input formats accepted: route = {station, day?, capturedAt?, phones: {CX123: '+1..' | {to|phone}}};
                           personal = {byTid: {tid: phone}} or the Associates sniffer output {phones: {tid: phone}}.
   Dec 12 2026: route input may ALSO carry per-driver maps (multi-driver / rescued routes are ambiguous by route, never by driver): byTransporter {tid: phone}, byRouteTransporter {'CX123:tid': phone},
   byDriver {normalized name: phone}, transporterRoute {tid: route}, routeTids {route: [tid]}; they are merged next to byRoute the same way (newer replaces older, others kept).
   Output (mode 0600, dir 0700): /home/box/pace-check-private/route-phones-<ST>-<station date>.json  {station, day, updatedAt, byRoute, byTransporter?, byRouteTransporter?, byDriver?, transporterRoute?, routeTids?}
                                 /home/box/pace-check-private/personal-phones-<ST>-<station date>.json {station, day, updatedAt, byTid}
   Newer numbers replace older ones for the same route / driver; others are kept for the rest of the day. Prints COUNTS ONLY, never a number.
   Exit 0 always on bad input (prints STASH SKIP) so it can never break the Late RTS run. */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js'), S = L.S;
const [kind, st, file] = process.argv.slice(2);
try {
  if (!['route', 'personal'].includes(kind) || !S.STATIONS[st] || !file) { console.log('STASH SKIP: usage stash-phones.js route|personal DII5|DII4 <file>'); process.exit(0); }
  const set = L.settings(), now = +process.env.PC_NOW || Date.now(), day = L.today(st, now);
  const j = L.readJson(file, null); if (!j) { console.log('STASH SKIP ' + kind + ' ' + st + ': ' + path.basename(file) + ' missing or unreadable'); process.exit(0); }
  if (kind === 'route' && j.station && j.station !== st) { console.log('STASH SKIP route ' + st + ': file is for ' + j.station); process.exit(0); }
  if (kind === 'route' && j.day && j.day !== day) { console.log('STASH SKIP route ' + st + ': file is for ' + j.day + ', not ' + day); process.exit(0); }
  const src = kind === 'route' ? (j.phones || j.byRoute || {}) : (j.byTid || j.phones || {});
  const name = (kind === 'route' ? 'route-phones-' : 'personal-phones-') + st + '-' + day + '.json', field = kind === 'route' ? 'byRoute' : 'byTid';
  const dir = L.privateDir(set), out = L.readJson(path.join(dir, name), null) || { station: st, day, [field]: {} };
  let added = 0, bad = 0;
  Object.keys(src).forEach(k => { const v = src[k], raw = typeof v === 'string' ? v : v && (v.to || v.phone); const p = S.normalizePhone(raw); if (!p) { bad++; return; } out[field][kind === 'route' ? k.toUpperCase() : k] = p; added++; });
  let extra = 0;
  if (kind === 'route') {   // per-driver maps (additive; a capture without them leaves the file exactly as before)
    const put = (field, keyFn) => { const m = j[field]; if (!m || typeof m !== 'object') return; out[field] = out[field] || {}; Object.keys(m).forEach(k => { const v = m[k], raw = typeof v === 'string' ? v : v && (v.to || v.phone), p = S.normalizePhone(raw); if (!p) { bad++; return; } out[field][keyFn(k)] = p; extra++; }); };
    put('byTransporter', k => k); put('byRouteTransporter', k => { const i = k.indexOf(':'); return i < 0 ? k : k.slice(0, i).toUpperCase() + k.slice(i); }); put('byDriver', k => k);
    const copy = (field, ok) => { const m = j[field]; if (!m || typeof m !== 'object') return; out[field] = out[field] || {}; Object.keys(m).forEach(k => { if (ok(m[k])) out[field][field === 'routeTids' ? k.toUpperCase() : k] = m[k]; }); };
    copy('transporterRoute', v => typeof v === 'string' && /^[A-Za-z0-9-]{1,20}$/.test(v)); copy('routeTids', v => Array.isArray(v) && v.every(x => typeof x === 'string'));
    if (out.routeTids) Object.keys(src).forEach(k => { if (!(j.routeTids || {})[k] && !(j.routeTids || {})[k.toUpperCase()]) delete out.routeTids[k.toUpperCase()]; });   // a newer route phone without driver attribution drops the old attribution
    // a driver whose phone is no longer pinned to one route today must not keep an old pin
    if (out.transporterRoute && out.byTransporter) Object.keys(out.transporterRoute).forEach(t => { if (!(t in out.byTransporter)) delete out.transporterRoute[t]; });
    if (out.transporterRoute && j.byTransporter) Object.keys(j.byTransporter).forEach(t => { if (!(j.transporterRoute || {})[t]) delete out.transporterRoute[t]; });
  }
  out.updatedAt = now;
  L.writePrivate(set, name, out);
  console.log('STASH ' + kind + ' ' + st + ' ' + day + ': ' + added + ' number(s) merged' + (bad ? ', ' + bad + ' unusable ignored' : '') + '; ' + Object.keys(out[field]).length + ' on file' + (extra ? '; ' + extra + ' per-driver number(s) merged (' + Object.keys(out.byTransporter || {}).length + ' driver(s) on file)' : '') + ' (' + name + ', 0600)');
} catch (e) { console.log('STASH SKIP ' + (kind || '') + ' ' + (st || '') + ': ' + e.message); }
process.exit(0);
