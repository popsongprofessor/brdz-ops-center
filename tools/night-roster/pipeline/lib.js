'use strict';
/* Shared helpers for the Night Roster pipeline. No secrets. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const STATIONS = { DII5: { tz: 'America/Detroit', zone: 'ET', sa: 'ee398185-5f7b-4242-b63b-7defc3651b01' }, DII4: { tz: 'America/Chicago', zone: 'CT', sa: '010acaed-66b1-44e8-983f-2165ee4604e3' } };
const LRTS_SHEET_ID = '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg';    // BRDZ Late RTS Data (link-shared): Snapshots (read), RosterInputs + PaceHistory (Night Roster)
const VA_SHEET_ID = '1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0';      // BRDZ Van Affinity Data: VanHistory (read)
function dayIn(ms, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
function addDays(d, n) { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function today(st) { return dayIn(Date.now(), STATIONS[st].tz); }
function tomorrow(st) { return addDays(today(st), 1); }
function runDir(d) { const p = path.join(ROOT, 'runs', d); fs.mkdirSync(p, { recursive: true }); return p; }
function readJson(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }
function writeJson(f, o) { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, f); }
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false; text = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
async function fetchTab(id, sheet, mustHeader) {
  const url = 'https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv&headers=1&sheet=' + encodeURIComponent(sheet) + '&_=' + Date.now();
  const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status + ' reading ' + sheet);
  const t = await r.text(); if (/^\s*<(!doctype|html)/i.test(t)) throw new Error(sheet + ': sheet not link-shared');
  const rows = parseCsv(t);
  // gviz silently returns the FIRST tab for an unknown tab name: check the header
  if (mustHeader && !(rows[0] || []).map(h => String(h).trim().toLowerCase()).includes(mustHeader.toLowerCase())) throw new Error('tab ' + sheet + ' missing (header ' + mustHeader + ' not found)');
  return rows;
}
const CHUNK = 45000;
function packRow(fixed, obj, maxParts) { const s = JSON.stringify(obj), parts = []; for (let i = 0; i < s.length; i += CHUNK) parts.push(s.slice(i, i + CHUNK)); if (parts.length > maxParts) throw new Error('payload too big: ' + parts.length + ' parts'); while (parts.length < maxParts) parts.push(''); return fixed.concat([String(s.length ? Math.ceil(s.length / CHUNK) : 1)], parts); }
module.exports = { ROOT, STATIONS, LRTS_SHEET_ID, VA_SHEET_ID, dayIn, addDays, today, tomorrow, runDir, readJson, writeJson, parseCsv, fetchTab, packRow };
