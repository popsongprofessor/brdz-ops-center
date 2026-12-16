/* LetterStats row helper (Love Letter automation, staged Dec 14 2026).
   Tab "LetterStats" in the Late RTS Data sheet (link-shared Viewer, read by the Love Letter page with gviz CSV).
   Header (row 1, exactly): station | date | metric | value | total | asOf_iso | source | note
   One row per station + date + metric: an existing row is UPDATED in place, otherwise the row is APPENDED.
   Never writes to any sheet itself: planWrite() returns the exact range + values for the Sheets connector (valueInputOption RAW).
   No names, phones, transporter ids or secrets may go in a row: makeRow() refuses them. */
'use strict';
const SHEET_ID = '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg', TAB = 'LetterStats';
const HEADER = ['station', 'date', 'metric', 'value', 'total', 'asOf_iso', 'source', 'note'];
const METRICS = ['netradyne_events', 'rts_packages', 'post_trip_pct', 'fleet_post_trip'];   // fleet_post_trip: value = Fleet dashboard post-trip DVIC count, total = pre-trip DVIC count; post_trip_pct = computed-from-DVIRs FALLBACK only
const PHONE = /(\+?1[-. ]?)?\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/, TID = /\bA[0-9A-Z]{12,13}\b/, SECRETISH = /token|bearer|apikey|api_key|password|secret/i;
function str(v) { return v === undefined || v === null ? '' : String(v).trim(); }
function makeRow(o) {
  const r = { station: str(o.station).toUpperCase(), date: str(o.date), metric: str(o.metric), value: str(o.value), total: str(o.total), asOf: str(o.asOf || new Date().toISOString()), source: str(o.source), note: str(o.note) };
  if (r.station !== 'DII4' && r.station !== 'DII5') throw new Error('station must be DII4 or DII5');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw new Error('date must be YYYY-MM-DD (station ops date)');
  if (METRICS.indexOf(r.metric) < 0) throw new Error('metric must be one of ' + METRICS.join(', '));
  if (!/^\d+(\.\d+)?$/.test(r.value)) throw new Error('value must be a non-negative number');
  if (r.total && !/^\d+$/.test(r.total)) throw new Error('total must be a whole number');
  if (r.metric === 'fleet_post_trip') { if (!/^\d+$/.test(r.value) || !/^\d+$/.test(r.total)) throw new Error('fleet_post_trip needs whole-number value (post-trip count) and total (pre-trip count)'); if (+r.value > +r.total) throw new Error('post-trip count is more than the pre-trip count: refusing'); }
  if (r.metric === 'post_trip_pct' && +r.value > 100) throw new Error('post_trip_pct cannot be over 100');
  if (!isFinite(Date.parse(r.asOf)) || !/T.*(Z|[+-]\d\d:?\d\d)$/.test(r.asOf)) throw new Error('asOf must be an ISO time with a zone');
  [r.note, r.source].forEach(t => { if (PHONE.test(t) || TID.test(t) || SECRETISH.test(t)) throw new Error('note/source looks like a phone, transporter id or secret: refused'); });
  if (r.note.length > 200) throw new Error('note too long (200 max)');
  return [r.station, r.date, r.metric, r.value, r.total, r.asOf, r.source, r.note];
}
/* rows: the tab as arrays (header first) or [] when the tab is empty. Returns { action, range, values, valueInputOption }. */
function planWrite(rows, row) {
  rows = (rows || []).filter(r => r && r.some(c => str(c) !== ''));
  if (!rows.length) return { action: 'create', range: TAB + '!A1:H2', values: [HEADER, row], valueInputOption: 'RAW' };
  const h = rows[0].map(c => str(c).toLowerCase());
  if (HEADER.some((k, i) => h[i] !== k.toLowerCase())) throw new Error('LetterStats header is not ' + HEADER.join(' | ') + ': refusing to guess a row');
  for (let i = 1; i < rows.length; i++) if (str(rows[i][0]) === row[0] && str(rows[i][1]) === row[1] && str(rows[i][2]) === row[2]) return { action: 'update', range: TAB + '!A' + (i + 1) + ':H' + (i + 1), values: [row], valueInputOption: 'RAW' };
  const n = rows.length + 1;
  return { action: 'append', range: TAB + '!A' + n + ':H' + n, values: [row], valueInputOption: 'RAW' };
}
function parseCsv(text) {
  const out = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; } else cur += c; }
  if (cur !== '' || row.length) { row.push(cur); out.push(row); }
  return out;
}
/* Read the tab (read-only gviz CSV). A missing tab makes gviz answer with the FIRST tab: detected by the header. */
async function fetchRows(fetchImpl) {
  const f = fetchImpl || fetch, url = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?tqx=out:csv&headers=1&sheet=' + encodeURIComponent(TAB) + '&_=' + Date.now();
  const res = await f(url); if (!res.ok) throw new Error('HTTP ' + res.status);
  const text = await res.text(); if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('sheet not shared');
  const rows = parseCsv(text);
  if (!rows.length) return { missing: false, rows: [] };
  if (str(rows[0][2]).toLowerCase() !== 'metric') return { missing: true, rows: [] };
  return { missing: false, rows };
}
function planText(plan, label) {
  return 'LETTERSTATS ' + plan.action.toUpperCase() + (label ? ' (' + label + ')' : '') + '\n' +
    'Sheets connector write_range: spreadsheet ' + SHEET_ID + ', range ' + plan.range + ', valueInputOption RAW, values ' + JSON.stringify(plan.values);
}
module.exports = { SHEET_ID, TAB, HEADER, METRICS, makeRow, planWrite, parseCsv, fetchRows, planText };
