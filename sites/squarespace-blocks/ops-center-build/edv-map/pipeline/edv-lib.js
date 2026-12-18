/* Shared helpers for edv-prep.js / edv-post.js. No sheet writes here. */
'use strict';
const fs = require('fs'), path = require('path');
const L = require(path.join(__dirname, '..', '..', 'late-rts', 'pipeline', 'onroad-lib.js'));
const ROOT = path.resolve(__dirname, '..');
const RUNS = process.env.EDV_RUNS ? path.resolve(process.env.EDV_RUNS) : path.join(ROOT, 'runs');
const DOWNLOADS = process.env.EDV_DOWNLOADS || L.DOWNLOADS;
const PRE_SNAP_DIR = process.env.EDV_PRE_SNAP_DIR || '/workspace/brdz-discord-efficiency/data';
const SHEET_ID = '1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw';
const REQ_SHEET_ID = L.REQ_SHEET_ID;   // "BRDZ Late RTS Requests" (Form responses; on-demand EDV refresh requests land here too). Read only, never written.
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
const CHANNEL = { DII5: { id: 'C0AF27EULAY', name: '#dii5-brdz' }, DII4: { id: 'C0BHHGLTVSA', name: '#ext-dii4-brdz' } };
const SIGNOUT = { DII5: { id: '1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0', title: 'DII5 Sign Out Sheet' }, DII4: { id: '1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk', title: 'DII4 Sign-Out Sheet' } };
const MAX_JSON = 49000;
function runDir(date) { const d = path.join(RUNS, date); fs.mkdirSync(path.join(d, 'work'), { recursive: true }); return d; }
function etDate(ms) { return L.parts(ms, 'America/New_York').date; }
function stDate(st, ms) { return L.parts(ms, L.TZ[st]).date; }
function readJson(f) { return JSON.parse(fs.readFileSync(f, 'utf8')); }
function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
// Files in Downloads whose name is `base` or `base (n)` + ext, modified at/after sinceMs; newest first.
function downloadsMatching(base, ext, sinceMs) {
  if (!fs.existsSync(DOWNLOADS)) return [];
  const re = new RegExp('^' + esc(base) + '( \\(\\d+\\))?' + esc(ext) + '$');
  return fs.readdirSync(DOWNLOADS).filter(f => re.test(f)).map(f => ({ f: path.join(DOWNLOADS, f), t: fs.statSync(path.join(DOWNLOADS, f)).mtimeMs }))
    .filter(x => x.t >= (sinceMs || 0)).sort((a, b) => b.t - a.t);
}
function downloadsPrefix(prefix, sinceMs) {
  if (!fs.existsSync(DOWNLOADS)) return [];
  return fs.readdirSync(DOWNLOADS).filter(f => f.startsWith(prefix) && /\.json$/.test(f)).map(f => ({ f: path.join(DOWNLOADS, f), t: fs.statSync(path.join(DOWNLOADS, f)).mtimeMs }))
    .filter(x => x.t >= (sinceMs || 0)).sort((a, b) => b.t - a.t);
}
function splitName(name) { const m = String(name).match(/^(.*?)(\.[A-Za-z0-9]+)$/); return m ? { base: m[1], ext: m[2] } : { base: name, ext: '' }; }
// Sign-out TODAY tab: accepts the Sheets connector raw JSON (ranges[].content CSV), a CSV file, or {vans:[...]}.
function parseSignout(text) {
  let csv = text, t = String(text).trim();
  const k = t.indexOf('{"spreadsheetId"'); if (k > 0) t = t.slice(k, t.lastIndexOf('}') + 1);   // connector result file with a wrapper
  if (t.startsWith('{')) { const j = JSON.parse(t); if (Array.isArray(j.vans)) return j.vans; const r = (j.ranges || [])[0]; if (!r) throw new Error('no ranges in sign-out JSON'); if (j.truncated) throw new Error('sign-out read was truncated'); csv = r.content; }
  const rows = L.parseCsv(csv);
  let h = -1, cName = -1, cVin = -1;
  for (let i = 0; i < Math.min(6, rows.length); i++) {
    const up = rows[i].map(c => String(c).trim().toUpperCase());
    const n = up.indexOf('VAN NAME'), v = up.findIndex(c => c.includes('VIN'));
    if (n >= 0 && v >= 0) { h = i; cName = n; cVin = v; break; }
  }
  if (h < 0) throw new Error('VAN NAME / VIN header not found in the first 6 rows');
  const vans = [];
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i], up = r.map(c => String(c).trim().toUpperCase());
    if (up.indexOf('VAN NAME') >= 0 || up.indexOf('DA NAME') >= 0) break;   // second table
    const name = String(r[cName] || '').trim(), l4 = String(r[cVin] || '').replace(/\D/g, '');
    if (name && l4.length >= 4) vans.push({ vanName: name, last4: l4.slice(-4) });
  }
  return vans;   // only van name + last 4; never DA NAME
}
module.exports = { L, ROOT, RUNS, DOWNLOADS, PRE_SNAP_DIR, SHEET_ID, REQ_SHEET_ID, SA, CHANNEL, SIGNOUT, MAX_JSON, runDir, etDate, stDate, readJson, downloadsMatching, downloadsPrefix, splitName, parseSignout };
