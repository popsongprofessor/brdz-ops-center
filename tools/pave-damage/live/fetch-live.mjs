// Calls the live paveData exactly as the deployed block does (POST, text/plain JSON, redirects followed). URL+key are read from
// the deployed block file at run time and never printed or saved to the output.
import fs from 'node:fs';
const src = fs.readFileSync('/workspace/brdz-ops-center-notes/combined-2026-12-11/phase7-pave-damage-codeblock.html', 'utf8');
const URL_ = src.match(/var PD_URL = '([^']*)'/)[1], KEY = src.match(/var PD_KEY = '([^']*)'/)[1];
console.log('url ok:', /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(URL_), 'key len:', KEY.length, 'placeholder:', KEY.startsWith('PASTE_'));
const t0 = Date.now();
const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'paveData', key: KEY }), redirect: 'follow' });
const body = await r.text();
console.log('status', r.status, 'ct', r.headers.get('content-type'), 'acao', r.headers.get('access-control-allow-origin'), 'bytes', body.length, 'ms', Date.now() - t0, 'final host', new globalThis.URL(r.url).host);
let j; try { j = JSON.parse(body); } catch (e) { console.log('NOT JSON:', body.slice(0, 300)); process.exit(1); }
console.log('ok', j.ok, 'error', j.error, 'sessions', (j.sessions||[]).length, 'reports', Object.keys(j.reports||{}).length, 'fleet', (j.fleet||[]).length, 'newKeys', (j.newKeys||[]).length, 'settings', JSON.stringify(j.settings));
if (j.ok) fs.writeFileSync('/workspace/pave-damage-tool/live/paveData.live.json', body);
