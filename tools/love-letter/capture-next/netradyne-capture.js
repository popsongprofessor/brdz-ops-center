#!/usr/bin/env node
/* Netradyne events capture for the Last Love Letter (staged skeleton, Dec 14 2026). STATUS: DISCOVERY NEEDED.
   The data source (page URL, response path and the field that holds the day's number) is not mapped yet. After Lucy runs
   discover-sniffer.js netradyne and the mapping is filled into MAP below (and a fixture test added), this prints the LetterStats
   write for metric netradyne_events. Until then it refuses (exit 6) and writes nothing. Read-only; never clicks Save/Submit/Assign/Edit.
   node netradyne-capture.js DII5|DII4 --json <saved response.json> [--date YYYY-MM-DD] [--rows-file tab.json] */
'use strict';
const fs = require('fs'), S = require('./letterstats-lib.js');
const MAP = null; /* DISCOVERY NEEDED: { urlPath: '...', pick: function (json, station, date) { return { value: N, note: '...' }; } } */
function extract(json, st, date, map) {
  const m = map === undefined ? MAP : map;
  if (!m) return { ok: false, discovery: true, reason: 'DISCOVERY NEEDED: Netradyne events source not mapped yet' };
  const got = m.pick(json, st, date); if (!got || !isFinite(+got.value)) return { ok: false, reason: 'no Netradyne events number found in the response' };
  return { ok: true, row: S.makeRow({ station: st, date, metric: 'netradyne_events', value: String(Math.round(+got.value)), asOf: new Date().toISOString(), source: 'netradyne-capture', note: got.note || '' }) };
}
module.exports = { extract, MAP };
if (require.main === module) {
  const a = process.argv.slice(2), st = a.find(x => /^DII[45]$/.test(x)), opt = k => { const i = a.indexOf('--' + k); return i < 0 ? '' : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : ''); };
  if (!st) { console.error('usage: netradyne-capture.js DII5|DII4 --json file'); process.exit(2); }
  const r = extract(opt('json') && fs.existsSync(opt('json')) ? JSON.parse(fs.readFileSync(opt('json'), 'utf8')) : null, st, opt('date'));
  if (!r.ok) { console.log((r.discovery ? 'DISCOVERY NEEDED' : 'REFUSED') + ': ' + r.reason + '. Nothing written.'); process.exit(r.discovery ? 6 : 4); }
  const rows = opt('rows-file') ? JSON.parse(fs.readFileSync(opt('rows-file'), 'utf8')) : [];
  console.log(S.planText(S.planWrite(rows, r.row), st + ' netradyne_events'));
}
