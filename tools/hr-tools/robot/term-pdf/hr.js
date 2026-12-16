#!/usr/bin/env node
/* BRDZ HR Tools: robot call helper for Job E (Termination Rationale).
 *   node hr.js <action> ['<json body>'] [--pdf <file.pdf>] [--job term-rationale]
 * Adds robotKey from the key FILE (never printed, never on the command line) and POSTs to the web app with node fetch
 * (follows the Apps Script 302 correctly, unlike curl -X POST). --pdf adds pdfBase64 for robotTermUpload.
 * Env: HR_URL (default: the live /exec URL in DEPLOYED.md), HR_ROBOT_KEY_FILE (default /workspace/brdz-hr-tools/.robot-key).
 * Output: the JSON response, with any pdfBase64/base64 fields shortened. */
'use strict';
const fs = require('fs');
const DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbzjoLNOBGM5tiRp1xvzSoYh4blPQwnDGWFsE68QMEoVQ_RdlQUuPnamwOA0trKDLoxwxQ/exec';
const ALLOWED = ['robotDriversUpsert', 'robotTermList', 'robotTermMark', 'robotTermUpload'];
async function main() {
  const a = process.argv.slice(2), action = a[0];
  if (!action || ALLOWED.indexOf(action) < 0) { console.error('usage: node hr.js <' + ALLOWED.join('|') + '> [\'{json}\'] [--pdf file.pdf] [--job name]'); process.exit(2); }
  let body = {}; if (a[1] && !a[1].startsWith('--')) body = JSON.parse(a[1]);
  const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  const keyFile = process.env.HR_ROBOT_KEY_FILE || '/workspace/brdz-hr-tools/.robot-key';
  const robotKey = fs.readFileSync(keyFile, 'utf8').trim();
  if (!robotKey) throw new Error('robot key file is empty: ' + keyFile);
  if (opt('pdf')) body.pdfBase64 = fs.readFileSync(opt('pdf')).toString('base64');
  const payload = Object.assign({}, body, { action, robotKey, job: opt('job') || body.job || 'term-rationale' });
  const r = await fetch(process.env.HR_URL || DEFAULT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), redirect: 'follow' });
  const txt = await r.text(); let j;
  try { j = JSON.parse(txt); } catch (e) { console.error('Non-JSON reply (HTTP ' + r.status + '): ' + txt.slice(0, 300)); process.exit(1); }
  console.log(JSON.stringify(j, (k, v) => (k === 'pdfBase64' || k === 'base64') && typeof v === 'string' ? '[' + v.length + ' chars]' : v, 2));
  process.exit(j.ok ? 0 : 1);
}
main().catch((e) => { console.error(String(e && e.message || e).replace(/robotKey[^,}]*/g, 'robotKey:[hidden]')); process.exit(1); });
