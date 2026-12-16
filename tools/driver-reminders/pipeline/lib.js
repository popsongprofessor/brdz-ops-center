/* Node helpers for the reminder pipeline. */
'use strict';
const fs = require('fs'), path = require('path');
const C = require('../src/core.js');
const ROOT = path.join(__dirname, '..');
const RUNS = process.env.PR_RUNS || path.join(ROOT, 'runs');
const PRIVATE = process.env.PR_PRIVATE || '/home/box/pickup-cdf-private';   // phones + Quo wave files only. Never link-shared, never in /workspace.
const SETTINGS_FILE = process.env.PR_SETTINGS || path.join(ROOT, 'config', 'settings.json');
function settings() { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); }
function today(st, ms) { return C.dayIn(ms == null ? Date.now() : ms, C.STATIONS[st].tz); }
function runDir(date) { const d = path.join(RUNS, date); fs.mkdirSync(d, { recursive: true }); return d; }
function privDir() { fs.mkdirSync(PRIVATE, { recursive: true, mode: 0o700 }); try { fs.chmodSync(PRIVATE, 0o700); } catch (e) {} return PRIVATE; }
function writePrivate(name, obj) { const f = path.join(privDir(), name), tmp = f + '.tmp' + process.pid; fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 }); fs.renameSync(tmp, f); return f; }
function readJson(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false; text = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function objects(rows) { if (!rows.length) return []; const h = rows[0].map(x => String(x).trim().toLowerCase()); return rows.slice(1).map(r => { const o = {}; h.forEach((k, i) => o[k] = r[i] === undefined ? '' : r[i]); return o; }); }
async function fetchTab(id, tab) {
  if (process.env.PR_FIXTURE_DIR) { const f = path.join(process.env.PR_FIXTURE_DIR, id + '-' + tab + '.csv'); return fs.existsSync(f) ? parseCsv(fs.readFileSync(f, 'utf8')) : []; }
  const u = 'https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv&headers=1&sheet=' + encodeURIComponent(tab) + '&_=' + Date.now();
  const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error('gviz ' + tab + ' HTTP ' + r.status);
  const t = await r.text(); if (/^\s*<(!doctype|html)/i.test(t)) throw new Error('gviz ' + tab + ': not shared');
  return parseCsv(t);
}
const CHUNK = 45000, JSON_COLS = 4;
const REM_HEAD = ['station', 'date', 'compiledAt', 'status', 'parts', 'json1', 'json2', 'json3', 'json4'];
const SENDS_HEAD = ['request_id', 'station', 'date', 'route', 'status', 'status_at_iso', 'detail'];
function packRow(snap) {
  const j = JSON.stringify(snap), parts = []; for (let i = 0; i < j.length; i += CHUNK) parts.push(j.slice(i, i + CHUNK));
  if (parts.length > JSON_COLS) throw new Error('snapshot too large (' + j.length + ' chars)');
  while (parts.length < JSON_COLS) parts.push('');
  return [snap.station, snap.date, String(snap.compiledAt), snap.status, String(parts.filter(Boolean).length)].concat(parts);
}
function log(date, obj) { try { fs.appendFileSync(path.join(runDir(date), 'run-log.jsonl'), JSON.stringify(Object.assign({ at: new Date().toISOString() }, obj)) + '\n'); } catch (e) {} }
module.exports = { C, ROOT, RUNS, PRIVATE, settings, today, runDir, privDir, writePrivate, readJson, parseCsv, objects, fetchTab, packRow, REM_HEAD, SENDS_HEAD, log };
