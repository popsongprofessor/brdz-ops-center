#!/usr/bin/env node
/* Van Affinity Fleet refresh (Dec 13 2026): connector-only rebuild of the Fleet tab for the stations a Refresh request asked for. No browser, no Cortex.
   node pipeline/fleet-refresh.js --d <YYYY-MM-DD> --stations DII5[,DII4] [--now ISO]
   Reads (files the routine saved from connector read_range, all read-only):
     runs/<d>/so-<ST>.read.json     sign-out TODAY tab for each station asked for
     runs/<d>/fleet-now.read.json   the current Fleet tab   (keeps this morning's Cortex status via --prev, and the OTHER station's rows untouched)
     runs/<d>/status.read.json      the current Status tab
   Writes: runs/<d>/Fleet.values.json (header + rows, A1:O) and runs/<d>/Status.values.json (whole Status tab, A1), both arrays of strings.
   Then the routine: write_range Fleet A1 <Fleet.values.json>, write_range Status A1 <Status.values.json> (parseInput false), then clear_range Fleet A<new rows + 1>:O<old rows> ONLY when the old tab was longer (this order never leaves the page an empty Fleet tab).
   Safety: refuses (exit 3, writes nothing) when a rebuilt station has under half of the vans it had before; exit 1 on an unreadable sign-out sheet. */
'use strict';
const L = require('./lib.js'), Fleet = require('./build-fleet.js'), path = require('path');
function toRow(o, header) { return header.map(k => (o[k] == null ? '' : String(o[k]))); }
/* pure: grids in, values out. prevGrid = Fleet tab rows (arrays), statusGrid = Status tab rows (arrays), signouts = { DII5: grid, ... } */
function refresh(stations, signouts, prevGrid, statusGrid, now, lookup) {
  const iso = new Date(now).toISOString(), prev = L.objects(prevGrid), out = {}, notes = [];
  ['DII5', 'DII4'].forEach(st => {
    const before = prev.filter(p => p.station === st);
    if (stations.indexOf(st) < 0) { out[st] = before; return; }
    const rows = Fleet.build(st, signouts[st], null, before, now, lookup);
    if (before.length >= 10 && rows.length < before.length / 2) throw Object.assign(new Error(st + ': rebuilt ' + rows.length + ' vans but the Fleet tab has ' + before.length + '; not writing'), { code: 3 });
    out[st] = rows; notes.push(st + ' ' + rows.length + ' vans (was ' + before.length + ')');
  });
  const fleetValues = [L.FLEET_HEADER].concat(['DII5', 'DII4'].flatMap(st => out[st].map(o => toRow(o, L.FLEET_HEADER))));
  /* Status: update (station, local today) fleet_updated_at; add the row when the morning run has not made one yet */
  const sh = statusGrid.length ? statusGrid[0].map(x => String(x).trim()) : ['station', 'date', 'built_at_iso', 'history_from', 'history_to', 'history_rows', 'history_days', 'backfill_done', 'fleet_updated_at', 'cortex_read_at', 'notes'];
  const srows = L.objects(statusGrid.length ? statusGrid : [sh]);
  stations.forEach(st => {
    const today = L.dayIn(now, L.STATIONS[st].tz), tag = 'fleet refreshed from sign-out ' + iso.slice(0, 16) + 'Z';
    let row = srows.find(r => r.station === st && r.date === today);
    const cortexAt = out[st].map(r => r.cortex_read_at).filter(Boolean).sort().pop() || '';
    if (!row) {
      const lastRow = srows.filter(r => r.station === st).sort((x, y) => (x.date < y.date ? 1 : -1))[0] || {};
      row = { station: st, date: today, built_at_iso: iso, history_from: lastRow.history_from || '', history_to: lastRow.history_to || '', history_rows: lastRow.history_rows || '', history_days: lastRow.history_days || '', backfill_done: lastRow.backfill_done || '', cortex_read_at: cortexAt, notes: '' };
      srows.push(row);
    }
    row.fleet_updated_at = iso; if (cortexAt) row.cortex_read_at = cortexAt;
    row.notes = String(row.notes || '').replace(/;?\s*fleet refreshed from sign-out [^;]*$/, '').trim(); row.notes = (row.notes ? row.notes + '; ' : '') + tag;
  });
  const statusValues = [sh].concat(srows.map(o => toRow(o, sh.map(h => h.toLowerCase()))));
  return { fleetValues, statusValues, notes, prevRows: prevGrid.length };
}
module.exports = { refresh };
if (require.main === module) {
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  const d = arg('d'), stations = String(arg('stations') || '').split(',').filter(Boolean), now = arg('now') ? Date.parse(arg('now')) : Date.now();
  if (!d || !stations.length || stations.some(s => !L.STATIONS[s])) { console.error('usage: --d YYYY-MM-DD --stations DII5[,DII4]'); process.exit(2); }
  const dir = path.join(__dirname, '..', 'runs', d), lkFile = path.join(__dirname, '..', 'overlay', 'data', 'vin-lookup.json');
  try {
    const signouts = {}; stations.forEach(st => { signouts[st] = L.readGrid(path.join(dir, 'so-' + st + '.read.json')); });
    const r = refresh(stations, signouts, L.readGrid(path.join(dir, 'fleet-now.read.json')), L.readGrid(path.join(dir, 'status.read.json')), now, L.fs.existsSync(lkFile) ? JSON.parse(L.fs.readFileSync(lkFile, 'utf8')) : null);
    L.fs.writeFileSync(path.join(dir, 'Fleet.values.json'), JSON.stringify(r.fleetValues)); L.fs.writeFileSync(path.join(dir, 'Status.values.json'), JSON.stringify(r.statusValues));
    console.log('Fleet ' + (r.fleetValues.length - 1) + ' rows (' + r.notes.join('; ') + '); Status ' + (r.statusValues.length - 1) + ' rows');
    const fv = path.join(dir, 'Fleet.values.json'), sv = path.join(dir, 'Status.values.json');
    console.log('NEXT (connector user-Google-sheets, spreadsheetId 1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0, parseInput false, values via $file:):');
    console.log('  1. write_range sheet "Fleet" cells "A1" values "$file:' + fv + '"');
    console.log('  2. write_range sheet "Status" cells "A1" values "$file:' + sv + '"');
    console.log(r.prevRows > r.fleetValues.length ? '  3. clear_range sheet "Fleet" cells "A' + (r.fleetValues.length + 1) + ':O' + r.prevRows + '" (the old tab was longer)' : '  3. (no clear_range needed: the new Fleet is not shorter than the old one)');
  } catch (e) { console.error('fleet-refresh failed: ' + e.message); process.exit(e.code === 3 ? 3 : 1); }
}
