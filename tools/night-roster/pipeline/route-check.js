#!/usr/bin/env node
/* Night Roster round 4: did Amazon re-run the routes? READ-ONLY, offline: it reads files on the box, never Cortex and never a sheet.
     node pipeline/route-check.js DII5|DII4 [--day YYYY-MM-DD] [--capture file] [--last file | --last-fp HEX] [--save] [--json]
   --capture  the Cortex capture to judge (default runs/<day>/cortex-<ST>.json; the 10-minute check writes a quick capture to runs/<day>/route-check-<ST>.json).
   --last     baseline: a state file from --save, or --last-fp HEX (the fingerprint printed by an earlier check or stored in RosterInputs routes.fp; no diff then).
              Default baseline order: state/route-fp-<ST>-<day>.json (written by --save), then runs/<day>/roster-<ST>.json (the last compile's routes block).
   --save     write state/route-fp-<ST>-<day>.json (box file) from this capture. Run it ONLY after the RosterInputs write succeeded.
   Fingerprint = stable hash of every Cortex work bucket: service type, position, start, primary/rescue, routes offered (NOT "assigned", which moves as people are scheduled).
   The roster fingerprint (who is scheduled that day and on which shifts / blocks) is checked too: inputs use it.
   Exit 0 nothing changed. 10 changed (recompile). 11 no baseline (recompile if RosterInputs for the day is missing, otherwise run with --save to start tracking). 3 no capture. */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js'), E = require('../src/engine.js');
function check(cap, last, day) {
  const set = E.routeSet(cap.buckets), fp = E.routesFingerprint(cap.buckets), rfp = E.rosterFingerprint(cap.people, day);
  const out = { fp, rosterFp: rfp, total: Object.keys(set).reduce((n, k) => n + set[k].offered, 0), buckets: Object.keys(set).length, status: 'first', routesChanged: false, rosterChanged: false, prevFp: last && last.fp || '', diff: { added: [], removed: [], modified: [], changed: false }, diffAvailable: false };
  if (!cap.buckets) { out.status = 'nobuckets'; return out; }
  if (!last || !last.fp) return out;
  out.routesChanged = last.fp !== fp; out.rosterChanged = !!last.rosterFp && last.rosterFp !== rfp;
  if (out.routesChanged && last.set) { out.diff = E.diffRoutes(E.setFromRows(last.set), set); out.diffAvailable = true; }
  out.status = out.routesChanged || out.rosterChanged ? 'changed' : 'same';
  return out;
}
function lines(o) {
  const t = x => x.type + ' ' + x.startLabel + (x.rescue ? ' (rescue)' : '');
  const L2 = ['ROUTES ' + (o.status === 'changed' ? 'CHANGED' : o.status === 'same' ? 'UNCHANGED' : o.status === 'first' ? 'NO BASELINE' : 'NO BUCKETS') + '  fp ' + o.fp + (o.prevFp ? ' (was ' + o.prevFp + ')' : '') + '  ' + o.total + ' routes in ' + o.buckets + ' work blocks'];
  if (o.routesChanged) L2.push('routes changed' + (o.diffAvailable ? '' : ' (no previous snapshot: no per-route diff)'));
  if (o.rosterChanged) L2.push('roster changed: the set of scheduled people / shifts for the day is different (routes ' + (o.routesChanged ? 'also changed' : 'unchanged') + ')');
  o.diff.added.forEach(x => L2.push('  added    ' + t(x) + ' x' + x.offered)); o.diff.removed.forEach(x => L2.push('  removed  ' + t(x) + ' x' + x.offered)); o.diff.modified.forEach(x => L2.push('  modified ' + t(x) + ' ' + x.from + ' -> ' + x.to));
  L2.push('RECOMPILE ' + (o.status === 'changed' ? 'yes' : o.status === 'first' ? 'only if RosterInputs for the day is missing' : 'no'));
  return L2;
}
if (require.main === module) {
  const a = process.argv.slice(2), st = a[0], opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
  if (!L.STATIONS[st]) { console.error('usage: route-check.js DII5|DII4 [--day D] [--capture f] [--last f|--last-fp HEX] [--save] [--json]'); process.exit(2); }
  const day = opt('day', L.tomorrow(st)), dir = L.runDir(day);
  const cap = L.readJson(String(opt('capture', path.join(dir, 'cortex-' + st + '.json'))), null);
  if (!cap) { console.error('NO CAPTURE for ' + st + ' ' + day); process.exit(3); }
  const stateF = path.join(L.ROOT, 'state', 'route-fp-' + st + '-' + day + '.json');
  let last = null;
  if (opt('last-fp', false)) last = { fp: String(opt('last-fp', '')) };
  else if (opt('last', false)) last = L.readJson(String(opt('last', '')), null);
  else { last = L.readJson(stateF, null); if (!last) { const r = L.readJson(path.join(dir, 'roster-' + st + '.json'), null); if (r && r.routes) last = r.routes; } }
  const o = check(cap, last, day);
  if (opt('save', false) && cap.buckets) L.writeJson(stateF, { fp: o.fp, rosterFp: o.rosterFp, at: Date.now(), station: st, day, set: (E.buildRoutesBlock(cap.buckets, cap.people, day, Date.now(), null) || {}).set });
  if (opt('json', false)) console.log(JSON.stringify(o)); else console.log(lines(o).join('\n'));
  process.exit(o.status === 'changed' ? 10 : o.status === 'first' ? 11 : o.status === 'nobuckets' ? 3 : 0);
}
module.exports = { check, lines };
