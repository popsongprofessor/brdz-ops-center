/* Shared helpers for the Van Affinity box pipeline. Node only. Reads local files; never writes to Google Sheets.
   The routine writes the rows these scripts print, with the Google Sheets connector (valueInputOption RAW). */
'use strict';
const fs = require('fs');
const E = require('../src/engine.js');

const STATIONS = { DII5: { tz: 'America/New_York', other: 'DII4' }, DII4: { tz: 'America/Chicago', other: 'DII5' } };
const FLEET_HEADER = ['station', 'vin4', 'van_name', 'van_type', 'cortex_status', 'signout_status', 'grounded', 'last_resort', 'unavailable', 'unavailable_reason', 'cortex_read_at', 'signout_read_at', 'updated_at', 'vin', 'van_no'];
const HISTORY_HEADER = ['date', 'station', 'transporter_id', 'driver_name', 'vin4', 'van_name', 'van_type', 'route_code', 'route_type', 'source', 'inspected_at_iso'];

function dayIn(ms, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  text = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
/* A connector read_range result file, a raw CSV, or a JSON array of arrays -> array of rows (arrays). */
function readGrids(file) {
  let t = fs.readFileSync(file, 'utf8');
  const j0 = t.indexOf('{"spreadsheetId"');
  if (j0 >= 0) {
    t = t.slice(j0, t.lastIndexOf('}') + 1); const j = JSON.parse(t);
    if (j.truncated) throw new Error(file + ': read_range result is truncated; read again with a larger maxChars or a row window');
    return j.ranges.map(r => parseCsv(r.content));
  }
  if (/^\s*\[/.test(t)) return [JSON.parse(t)];
  return [parseCsv(t)];
}
function readGrid(file) { return readGrids(file)[0]; }
function objects(rows) {
  if (!rows.length) return [];
  const h = rows[0].map(x => String(x).trim().toLowerCase());
  return rows.slice(1).map(r => { const o = {}; h.forEach((k, i) => { o[k] = r[i] === undefined ? '' : String(r[i]); }); return o; });
}
function toCsv(header, objs) {
  const esc = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [header.join(',')].concat(objs.map(o => header.map(k => esc(o[k])).join(','))).join('\n') + '\n';
}
/* Sign-out sheet (TODAY tab) -> vans ONLY (van name, VIN last 4, size, operational status).
   Clifford t139u: which driver is on which route comes from Cortex, never the sign-out sheet, so the DA NAME column is not read. Header row is the one containing "VAN NAME"; reading stops at a second "DA NAME" header. */
function signoutVans(grid, station) {
  const hi = grid.findIndex(r => r.some(c => String(c).trim().toUpperCase() === 'VAN NAME'));
  if (hi < 0) throw new Error(station + ' sign-out: no VAN NAME header');
  const H = grid[hi].map(c => String(c).trim().toUpperCase());
  const col = n => H.indexOf(n);
  const out = [];
  for (let i = hi + 1; i < grid.length; i++) {
    const r = grid[i];
    if (r.some((c, k) => k !== col('VAN #') && String(c).trim().toUpperCase() === 'DA NAME')) break;
    if (!/^\d+$/.test(String(r[col('VAN #')] || '').trim())) continue;
    const name = String(r[col('VAN NAME')] || '').trim(), l4 = String(r[col('LAST FOUR OF VIN')] || '').trim().replace(/\D/g, '');
    const type = E.vanType(r[col('VAN SIZE')]);
    const st = String(r[col('OPERATIONAL STATUS')] || '').trim();
    if (!l4 || l4.length !== 4 || !type) continue;          // OPEN rows, blank rows, the "O" (other) van
    out.push({ vin4: l4, name: name || '#' + l4, type, signout: st, vanNo: String(r[col('VAN #')] || '').trim() });   // vanNo: sign-out VAN # (Dec 13 2026)
  }
  return out;
}
module.exports = { E, STATIONS, FLEET_HEADER, HISTORY_HEADER, dayIn, parseCsv, readGrid, readGrids, objects, toCsv, signoutVans, fs };
