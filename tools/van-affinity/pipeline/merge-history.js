#!/usr/bin/env node
/* Merge new VanHistory rows into the existing tab and drop rows older than 35 days. Prints the FULL tab contents
   (header + rows) for the routine to write (clear the tab's data rows, then write; RAW). Writes nothing itself.
   Usage: node merge-history.js --existing VanHistory.read.json --add a.csv[,b.csv] [--today YYYY-MM-DD] [--keep 35] [--out file]
   Duplicate key = date + station + vin4 + (transporter_id or normalized name). A 'dvic' row replaces a 'backfill' row for the same key. */
'use strict';
const L = require('./lib.js');
const a = process.argv.slice(2), arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
function merge(existing, adds, today, keepDays) {
  const from = L.E.addDays(today, -keepDays), by = {};
  const key = r => r.date + '|' + r.station + '|' + r.vin4 + '|' + (r.transporter_id || L.E.normName(r.driver_name));
  existing.concat(adds).forEach(r => {
    if (!r.date || r.date < from || r.date > today || !r.vin4) return;
    const k = key(r), p = by[k];
    if (!p || (p.source !== 'dvic' && r.source === 'dvic') || (!p.transporter_id && r.transporter_id)) by[k] = Object.assign({}, p || {}, r);
  });
  return Object.values(by).sort((p, q) => p.date.localeCompare(q.date) || p.station.localeCompare(q.station) || p.vin4.localeCompare(q.vin4));
}
module.exports = { merge };
if (require.main === module) {
  const ex = arg('existing') ? L.objects(L.readGrid(arg('existing'))) : [];
  const adds = (arg('add') || '').split(',').filter(Boolean).flatMap(f => L.objects(L.readGrid(f)));
  const today = arg('today') || L.dayIn(Date.now(), 'America/New_York');
  const rows = merge(ex, adds, today, +(arg('keep') || 35));
  const csv = L.toCsv(L.HISTORY_HEADER, rows);
  if (arg('out')) L.fs.writeFileSync(arg('out'), csv); else process.stdout.write(csv);
  console.error('VanHistory: ' + ex.length + ' existing + ' + adds.length + ' new -> ' + rows.length + ' rows kept (from ' + L.E.addDays(today, -(+(arg('keep') || 35))) + ')');
}
