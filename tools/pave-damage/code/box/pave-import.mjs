#!/usr/bin/env node
// Box-side helper for Fleet → PAVE Damage. Same parser as the dashboard (shared/pave-core.js), fed by `pdftotext -bbox`.
// No credentials, no cookies: PAVE condition-report PDFs are public by session key (https://reports.paveapi.com/api/report/<KEY>).
//
//   node box/pave-import.mjs parse  <report.pdf ...>  [--out reports.json]
//        Parse condition-report PDFs, print a summary, optionally write the parsed JSON.
//   node box/pave-import.mjs fetch  --csv <pave-export.csv> [--fleet <cortex.csv|.xlsx>] [--dir pdfs] [--latest]
//        Download the PDFs for Completed sessions (only vans whose ownershipType is in scope when --fleet is given;
//        only each van's latest session with --latest). Skips files already in --dir.
//   node box/pave-import.mjs bundle --csv <pave-export.csv> [--fleet <cortex.csv|.xlsx>] [--dir pdfs] [--fetch] [--out bundle.json]
//        Build a pave-bundle JSON {type, csv, fleetCsv, parsed[]} for the dashboard drop zone or the Drive import folder.
//
// Options: --ownership AMAZON_OWNED[,RENTAL]  (default AMAZON_OWNED)   --base-url <url>  (default https://reports.paveapi.com/api/report/)
// Needs: node 18+, pdftotext (poppler-utils); python3 + openpyxl only for .xlsx fleet files.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const C = require(path.join(HERE, '..', 'shared', 'pave-core.js'));

export function parsePdf(file) {
  const html = execFileSync('pdftotext', ['-bbox', file, '-'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  return C.parseReportWords(C.wordsFromBboxHtml(html));
}
export function fleetCsvFrom(file) {
  if (/\.xlsx$/i.test(file)) return execFileSync('python3', [path.join(HERE, 'xlsx-to-csv.py'), file], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  return fs.readFileSync(file, 'utf8');
}
/** Completed sessions to fetch, newest first. */
export function pickSessions(csvText, { fleetCsv, ownership = ['AMAZON_OWNED'], latest = false } = {}) {
  const p = C.parsePaveCsv(csvText);
  if (!p.isPave) throw new Error(p.warnings[0]);
  let list = p.sessions.filter((s) => s.status === 'Completed' && s.vin);
  if (fleetCsv) {
    const t = C.csvObjects(fleetCsv);
    if (!C.isFleetCsv(t.headers)) throw new Error('--fleet is not a Cortex Vehicles export (needs vin and ownershipType)');
    const ok = new Set(C.parseFleetRows(t.rows).vans.filter((v) => ownership.includes(v.ownershipType)).map((v) => v.vin));
    list = list.filter((s) => ok.has(s.vin));
  }
  list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  if (latest) { const seen = new Set(); list = list.filter((s) => (seen.has(s.vin) ? false : (seen.add(s.vin), true))); }
  return list;
}
export async function fetchPdfs(sessions, dir, { baseUrl = 'https://reports.paveapi.com/api/report/', delayMs = 250, log = console.log } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const out = [];
  for (const s of sessions) {
    const file = path.join(dir, s.sessionKey + '.pdf');
    if (fs.existsSync(file) && fs.statSync(file).size > 1000) { out.push(file); continue; }
    try {
      const r = await fetch(baseUrl + encodeURIComponent(s.sessionKey), { credentials: 'omit', redirect: 'follow' });
      const buf = Buffer.from(await r.arrayBuffer());
      if (!r.ok || buf.subarray(0, 5).toString() !== '%PDF-') throw new Error('HTTP ' + r.status + (r.ok ? ' (not a PDF)' : ''));
      fs.writeFileSync(file, buf); out.push(file); log('fetched ' + s.sessionKey + ' (' + buf.length + ' bytes)');
    } catch (e) { log('FAILED ' + s.sessionKey + ': ' + e.message); }
    if (delayMs) await new Promise((res) => setTimeout(res, delayMs));
  }
  return out;
}
export function summary(r) {
  return `${r.sessionKey}  ${r.ymm}  grade ${r.grade} ${r.gradeName}  FCS ${r.fcsTotal} (rows ${r.fcsFromRows})  ${r.damages.length} damages, ` +
    `${r.damages.filter((d) => d.priority).length} priority${r.warnings.length ? '  WARN: ' + r.warnings.join(' | ') : ''}`;
}

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; o[k] = v; } else o._.push(a); }
  return o;
}
async function main() {
  const [cmd, ...rest] = process.argv.slice(2), a = args(rest);
  const ownership = String(a.ownership || 'AMAZON_OWNED').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const baseUrl = a['base-url'] || undefined;
  if (cmd === 'parse') {
    if (!a._.length) throw new Error('give one or more PDF files');
    const reps = a._.map((f) => { const r = parsePdf(f); console.log(summary(r)); return r; });
    if (a.out) { fs.writeFileSync(a.out, JSON.stringify(reps, null, 1)); console.log('wrote ' + a.out); }
    return;
  }
  if (cmd === 'fetch' || cmd === 'bundle') {
    if (!a.csv) throw new Error('--csv <PAVE export> is required');
    const csv = fs.readFileSync(a.csv, 'utf8'), fleetCsv = a.fleet ? fleetCsvFrom(a.fleet) : '';
    const dir = a.dir || 'pave-pdfs';
    const sessions = pickSessions(csv, { fleetCsv, ownership, latest: !!a.latest });
    if (cmd === 'fetch' || a.fetch) await fetchPdfs(sessions, dir, { baseUrl });
    if (cmd === 'fetch') return;
    const want = new Set(sessions.map((s) => s.sessionKey)), parsed = [];
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((f) => /\.pdf$/i.test(f)).sort()) {
      try { const r = parsePdf(path.join(dir, f)); if (want.has(r.sessionKey) || !fleetCsv) { parsed.push(r); console.log(summary(r)); } } catch (e) { console.log('FAILED ' + f + ': ' + e.message); }
    }
    const bundle = { type: 'pave-bundle', version: C.VERSION, createdAt: new Date().toISOString(), csv, fleetCsv: fleetCsv || undefined, parsed };
    const out = a.out || 'pave-bundle.json';
    fs.writeFileSync(out, JSON.stringify(bundle));
    console.log(`wrote ${out}: ${sessions.length} completed in-scope sessions, ${parsed.length} parsed reports`);
    return;
  }
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 16).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exitCode = cmd ? 1 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error('error: ' + e.message); process.exit(1); });
