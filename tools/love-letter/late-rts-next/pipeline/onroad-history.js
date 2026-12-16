#!/usr/bin/env node
/* Durable Late RTS refresh history (Clifford, Dec 11 2026: "keep saving driver names").
   Every on-road snapshot that passes onroad-post.js's checks is saved as
     history/<ET date>/<ST>-<HHMM ET of capture end>.json.gz      (gzip JSON, about 100-150 KB per station per run)
   with:
     meta     : station, dates, capturedAt (capture end), builtAt, runId, manual (true for a dispatch Refresh run)
     summary  : the snapshot summary (counts, avg pace)
     routes   : the built snapshot's per-route numbers WITH driver names (risk, margin, projOut, projBasis, clockIn, limit, live pace/behind ...)
     capture  : the Cortex capture in its own shape (routes, drivers, details[code].{capturedAt, plannedDepartureTime, plannedRtsTime,
                routeStatus, stops[{seq, drop, status, pe, ae}]}, positions) - what /workspace/pace-check-design/pace.py reads
   The raw capture in Downloads and runs/<date>/work are still deleted by onroad-cleanup.sh; this folder is NOT touched by cleanup.
   Folders older than 30 days (L.HISTORY_KEEP_DAYS) are deleted by every post run (L.pruneHistory) and by `prune` below.
   CLI:  node pipeline/onroad-history.js list [date]            files and sizes
         node pipeline/onroad-history.js extract <file.json.gz> <out.json> [capture|full]   capture = capture-shaped JSON for pace.py
         node pipeline/onroad-history.js prune                   delete folders older than 30 days */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const L = require('./onroad-lib.js');
const STOP_KEYS = ['seq', 'drop', 'status', 'pe', 'ae', 'tid', 'rc', 'pk', 'hub', 'pkgs'];   // pk / hub = pickup task count / hub flag (Dec 14 2026, Love Letter)   // tid = per-stop driver (Dec 13 2026)
function captureSubset(c0) {
  const details = {};
  Object.keys(c0.details || {}).forEach(code => {
    const d = c0.details[code] || {};
    details[code] = { capturedAt: d.capturedAt, ...(d.stale ? { stale: true } : {}), plannedDepartureTime: d.plannedDepartureTime, plannedRtsTime: d.plannedRtsTime, routeStatus: d.routeStatus,
      stops: (d.stops || []).map(s => { const o = {}; STOP_KEYS.forEach(k => { if (s[k] !== undefined) o[k] = s[k]; }); return o; }) };
  });
  return { routes: c0.routes || [], drivers: c0.drivers || {}, details, positions: c0.positions || {}, captureMeta: c0.captureMeta || {} };
}
function write(opts) {   // { station, capture (parsed), snap (parsed), capEnd, now, runId, manual }
  const st = opts.station, etDay = L.etDate(opts.capEnd), hhmm = L.parts(opts.capEnd, 'America/New_York').min;
  const dir = path.join(L.HISTORY, etDay); fs.mkdirSync(dir, { recursive: true });
  const name = st + '-' + String(Math.floor(hhmm / 60)).padStart(2, '0') + String(hhmm % 60).padStart(2, '0') + '.json.gz';
  const rec = {
    v: 1,
    meta: { station: st, etDate: etDay, stationDate: L.opsDate(st, opts.capEnd), capturedAt: new Date(opts.capEnd).toISOString(),
      builtAt: new Date(opts.now).toISOString(), runId: opts.runId || null, manual: !!opts.manual },
    summary: opts.snap.summary || null,
    routes: opts.snap.routes || [],
    capture: captureSubset(opts.capture)
  };
  const f = path.join(dir, name), tmp = f + '.tmp';
  fs.writeFileSync(tmp, zlib.gzipSync(JSON.stringify(rec))); fs.renameSync(tmp, f);
  return { file: f, bytes: fs.statSync(f).size, pruned: L.pruneHistory(opts.now) };
}
function read(file) { return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8')); }
module.exports = { write, read, captureSubset };
if (require.main === module) {
  const [cmd, a, b, c] = process.argv.slice(2);
  if (cmd === 'list') {
    const days = fs.existsSync(L.HISTORY) ? fs.readdirSync(L.HISTORY).filter(d => !a || d === a).sort() : [];
    days.forEach(d => fs.readdirSync(path.join(L.HISTORY, d)).sort().forEach(f => console.log(d + '/' + f + '  ' + Math.round(fs.statSync(path.join(L.HISTORY, d, f)).size / 1024) + ' KB')));
    if (!days.length) console.log('no history yet in ' + L.HISTORY);
  } else if (cmd === 'extract' && a && b) {
    const r = read(a); fs.writeFileSync(b, JSON.stringify(c === 'full' ? r : r.capture)); console.log('wrote ' + b);
  } else if (cmd === 'prune') { console.log('pruned: ' + (L.pruneHistory().join(', ') || 'nothing')); }
  else { console.error('usage: onroad-history.js list [date] | extract <file.json.gz> <out.json> [capture|full] | prune'); process.exit(2); }
}
