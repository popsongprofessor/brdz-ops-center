#!/usr/bin/env node
/* Unpack Late RTS snapshots from a connector read of "BRDZ Late RTS Data" Snapshots (read-only helper; writes only local files).
   Usage: node unpack-snapshots.js --read snapshots.read.json --out-dir runs/<date>/ [--date DII5=YYYY-MM-DD --date DII4=YYYY-MM-DD]
   For each station, writes the newest status=ok snapshot for that station and date (live preferred over pre when pulledAt ties),
   as snap-<ST>.json. The snapshot's route drivers come from the Cortex Routes page (Late RTS capture), never the sign-out sheet.
   Exit 0 = every requested station written; 3 = at least one station has no ok snapshot for its date (named on stderr). */
'use strict';
const L = require('./lib.js'), path = require('path');
const a = process.argv.slice(2), arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
const dates = {};
a.forEach((x, i) => { if (x === '--date' && a[i + 1]) { const [st, d] = a[i + 1].split('='); dates[st] = d; } });
if (!arg('read') || !arg('out-dir')) { console.error('usage: --read snapshots.read.json --out-dir dir [--date DII5=YYYY-MM-DD] [--date DII4=YYYY-MM-DD]'); process.exit(2); }
const rows = L.objects(L.readGrid(arg('read')));
L.fs.mkdirSync(arg('out-dir'), { recursive: true });
let missing = 0;
Object.keys(L.STATIONS).forEach(st => {
  const want = dates[st] || L.dayIn(Date.now(), L.STATIONS[st].tz);
  let best = null;
  rows.forEach(r => {
    if (String(r.station).toUpperCase() !== st || r.date !== want || String(r.status).toLowerCase() !== 'ok') return;
    const parts = +r.parts || 1, ch = [];
    for (let i = 1; i <= parts; i++) ch.push(r['json' + i] || '');
    let s; try { s = JSON.parse(ch.join('')); } catch (e) { return; }
    if (!s.routes || !s.routes.length) return;
    const p = +r.pulledAt || 0, bp = best ? (+best.row.pulledAt || 0) : -1;
    if (!best || p > bp || (p === bp && r.mode === 'live')) best = { row: r, snap: s };
  });
  if (!best) { missing++; console.error(st + ': no ok snapshot for ' + want); return; }
  const f = path.join(arg('out-dir'), 'snap-' + st + '.json');
  L.fs.writeFileSync(f, JSON.stringify(best.snap));
  console.error(st + ': ' + best.row.mode + ' snapshot ' + want + ' -> ' + f + ' (' + best.snap.routes.length + ' routes)');
});
process.exit(missing ? 3 : 0);
