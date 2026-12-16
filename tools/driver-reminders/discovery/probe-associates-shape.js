#!/usr/bin/env node
/* READ-ONLY probe of the Cortex Associates response SHAPE (no values kept: every string is masked 9/a). Shared browser lock, released in finally. */
'use strict';
const cp = require('child_process'); const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
const LOCKJS = '/workspace/brdz-discord-efficiency/scripts/browser-lock.js', JOB = 'pickup-cdf-assoc-probe';
const lock = (c, x) => cp.execFileSync('node', [LOCKJS, c, '--job', JOB].concat(x || []), { encoding: 'utf8' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SNIFF = "(() => { const P = window.__pcA = { hits: [] }; const mask = v => (typeof v === 'string' && v[0] === '{') ? (function(){ try { return shape(JSON.parse(v), 3); } catch (e) { return 'badjson'; } })() : typeof v === 'string' ? v.slice(0, 40).replace(/[0-9]/g, '9').replace(/[A-Za-z]/g, 'a') : (v === null ? null : typeof v);" +
 " const shape = (o, d) => { if (Array.isArray(o)) return [o.length, o.length ? shape(o[0], d + 1) : null]; if (o && typeof o === 'object') { if (d > 5) return '{..}'; const r = {}; Object.keys(o).slice(0, 40).forEach(k => r[k] = shape(o[k], d + 1)); return r; } return mask(o); };" +
 " const take = (u, j) => { u = String(u); if (/fetchDSPAssociates/i.test(u)) P.hits.push({ u: u.split('?')[0], shape: shape(j, 0) }); };" +
 " const of = window.fetch; window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };" +
 " const oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); }; })();";
(async () => {
  console.log(lock('acquire', ['--wait-min', '6']).trim()); let br, tab;
  try {
    br = await CDP.connect({}); tab = await br.openTab(); await tab.addInit(SNIFF);
    await tab.navigate('https://logistics.amazon.com/workforce?pageId=da_console_associates&station=ALL&companyId=46b0bb24-be3c-42d9-8fac-125a799bfdd8&tabId=da-console-associates-tab');
    let out = null; for (let i = 0; i < 20; i++) { await sleep(3000); out = await tab.evaluate('JSON.stringify(window.__pcA)', 8000).catch(() => null); if (out && JSON.parse(out).hits.length) { await sleep(4000); out = await tab.evaluate('JSON.stringify(window.__pcA)', 8000); break; } }
    console.log((await tab.url()).split('?')[0]); console.log(out ? out.slice(0, 6000) : 'no capture');
    await tab.evaluate('delete window.__pcA', 5000).catch(() => {});
  } finally { try { if (tab) await tab.close(); } catch (e) {} try { if (br) br.ws.close(); } catch (e) {} console.log(lock('release').trim()); }
})().catch(e => { console.error('probe failed: ' + e.message); process.exitCode = 1; });
