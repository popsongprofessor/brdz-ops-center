// Runs Puddleglum's DEPLOYED blocks (read-only copies in brdz-ops-center-notes/combined-2026-12-11) in headless Chrome.
// MODE=saved : fetch to the exec URL is answered from the saved REAL live paveData response (live/paveData.live.json)
// MODE=real  : requests to script.google.com / googleusercontent.com go to the real live endpoint, exactly like the browser does
// Prints console errors, page errors, failed requests, network statuses and DOM facts. URL/key are never printed.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const PPT = ['/workspace/ops-center-build/test/node_modules/puppeteer-core', '/workspace/hr-term-dropdown/node_modules/puppeteer-core', '/workspace/van-affinity-design/site/test/node_modules/puppeteer-core']
  .find((p) => fs.existsSync(p));   // whichever copy exists on this box (the first one was removed)
const puppeteer = require(process.env.PUPPETEER_CORE || PPT);
const D = '/workspace/brdz-ops-center-notes/combined-2026-12-11/';
const PAVE_FILE = process.env.PAVE_FILE || D + 'phase7-pave-damage-codeblock.html';
const MODE = process.env.MODE || 'saved', SHOT = process.env.SHOT || '', HASH = process.env.HASH || 'fleet/pave-damage', ORDER = process.env.ORDER || 'main,vf,pave', STATION = process.env.STATION || 'DII5';
const read = (f) => fs.readFileSync(f, 'utf8');
const blocks = { main: read(D + 'live-block-01.html'), vf: read(D + 'phase7-vehicle-flags-codeblock.html'), pave: read(PAVE_FILE) };
const deployed = blocks.pave;
if (process.env.USE_BUILT === '1') {   // our rebuilt block, wired in memory with the deployed block's exec URL + key
  const dv = (n) => deployed.match(new RegExp('var ' + n + " = '([^']*)'"))[1];
  blocks.pave = read('/workspace/pave-damage-tool/code/dashboard/pave-damage-codeblock.html').replace('PASTE_OPS_CENTER_WEB_APP_URL_HERE', dv('PD_URL')).replace('PASTE_PAVE_DAMAGE_DASH_KEY_HERE', dv('PD_KEY'));
}
const URL_ = blocks.pave.match(/var PD_URL = '([^']*)'/)[1];
const saved = fs.existsSync('/workspace/pave-damage-tool/live/paveData.live.json') ? read('/workspace/pave-damage-tool/live/paveData.live.json') : '';
const redact = (s) => String(s).replace(/key=[A-Za-z0-9_-]+/g, 'key=<k>').split(URL_).join('<EXEC>').replace(/macros\/s\/[A-Za-z0-9_-]+/g, 'macros/s/<id>');
const FULL = process.env.FULL === '1';
function fullPage(bs) {   // the real Squarespace editor snapshot (all 9 live blocks run), with the deployed Fleet blocks added after Onboarding
  let h = read(D + 'live-page-2026-12-11.html');
  let k = h.indexOf('id="ob-root"');
  for (;;) { k = h.indexOf('</script>', k) + 9; if (/^\s*<\/div>/.test(h.slice(k, k + 300))) break; }
  const end = h.indexOf('</div></div>', k) + '</div></div>'.length;
  const wrap = (b) => '<div class="sqs-block website-component-block sqs-block-website-component sqs-block-code"><div class="sqs-block-content"><div class="sqs-code-container">' + b + '</div></div></div>';
  return h.slice(0, end) + bs.map(wrap).join('') + h.slice(end);
}
const simplePage = (bs) => '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div class="page-section"><div class="content-wrapper"><div class="sqs-block-code">' + bs.join('</div><div class="sqs-block-code">') + '</div></div></div></body></html>';
const page_ = (bs) => (FULL ? fullPage(bs) : simplePage(bs));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1320, height: 900 });
const log = [];
page.on('console', (m) => log.push('console.' + m.type() + ': ' + redact(m.text())));
page.on('pageerror', (e) => log.push('PAGEERROR: ' + redact(e.message)));
page.on('requestfailed', (r) => log.push('requestfailed: ' + redact(r.url()).slice(0, 120) + ' ' + (r.failure() || {}).errorText));
page.on('response', (r) => { if (/script\.google|googleusercontent/.test(r.url())) log.push('response ' + r.status() + ' ' + r.request().method() + ' ' + redact(r.url()).slice(0, 100)); });
await page.setRequestInterception(true);
page.on('request', (r) => {
  const u = r.url();
  if (u.startsWith('https://broc.test/')) return r.respond({ status: 200, contentType: 'text/html', body: page_(ORDER.split(',').filter((k) => !FULL || k !== 'main').map((k) => blocks[k])) });
  if (MODE === 'real' && /^https:\/\/(script\.google\.com|script\.googleusercontent\.com|cdnjs\.cloudflare\.com|cdn\.sheetjs\.com)\//.test(u)) return r.continue();
  if (u.startsWith('blob:') || u.startsWith('data:')) return r.continue();
  log.push('aborted: ' + redact(u).slice(0, 100)); r.abort();
});
if (MODE === 'saved') await page.evaluateOnNewDocument((URL_, saved) => {
  const real = window.fetch.bind(window);
  window.fetch = (url, o) => String(url) === URL_ ? Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(saved) }) : real(url, o);
}, URL_, saved);
await page.goto('https://broc.test/operations-center#/' + HASH);
await page.evaluate((st) => localStorage.setItem('brdzStation', st), STATION);
await page.reload();
if (process.env.CLICK_TILE) {   // navigate like a user: Fleet hub, then the tile
  await page.evaluate(() => { location.hash = '#/fleet'; }); await new Promise((r) => setTimeout(r, 800));
  const tiles = await page.$$eval('#brdz-dash .bd-grid .bd-tile', (a) => a.map((t) => (t.querySelector('.bd-name') || {}).textContent));
  log.push('fleet hub tiles: ' + JSON.stringify(tiles));
  const t = await page.$('#brdz-dash .bd-grid .pd-tile'); if (t) await t.click(); else log.push('NO PAVE TILE ON FLEET HUB');
}
await new Promise((r) => setTimeout(r, MODE === 'real' ? 9000 : 3500));
const facts = await page.evaluate(() => {
  const pd = document.getElementById('pd-root'), vf = document.getElementById('vf-root'), dash = document.getElementById('brdz-dash');
  const vis = (e) => { if (!e) return null; const r = e.getBoundingClientRect(), s = getComputedStyle(e); return { display: s.display, visibility: s.visibility, h: Math.round(r.height), w: Math.round(r.width) }; };
  return { hash: location.hash, pdView: pd && pd.getAttribute('data-pd-view'), pdReady: pd && pd.getAttribute('data-pd-ready'), vfView: vf && vf.getAttribute('data-vf-view'), pd: vis(pd), pdApp: vis(pd && pd.querySelector('.pd-app')),
    dash: vis(dash), mainText: pd ? pd.querySelector('[data-pd="main"]').innerText.slice(0, 500) : null, vans: document.querySelectorAll('#pd-root details.pd-van').length, calls: 0 };
});
console.log(JSON.stringify(facts, null, 1));
console.log(log.join('\n') || '(no console/network log)');
if (SHOT) await page.screenshot({ path: SHOT, fullPage: false, ...(process.env.CLIP_H ? { clip: { x: 0, y: +(process.env.CLIP_Y || 0), width: 1320, height: +process.env.CLIP_H }, captureBeyondViewport: true } : {}) });
await browser.close();
