'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const { makeSheet } = require('./sheet-harness.js');
const Store = require('../pipeline/sheet-store.js');
const snap = JSON.parse(fs.readFileSync('/workspace/ops-center-build/dryrun/2026-12-07/DII4-pre-snap.json', 'utf8'));
const OUT = __dirname + '/screenshots/dryrun-DII4-pre.png';
const LIVE_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSeIeeHbMcmjc2lhjxXbq2MyFAUyp0jqce4I_hfysEZomhgomQ/formResponse';
const TEST_FORM = 'https://docs.google.com/forms/d/e/TEST_LATE_RTS_FORM/formResponse';
const existing = fs.readFileSync('/workspace/ops-center-backup/operations-center-codeblock.html', 'utf8');
const mc = fs.readFileSync('/workspace/ops-center-build/morning-count-codeblock.html', 'utf8');
const dv = fs.readFileSync('/workspace/ops-center-build/dvic/dvic-codeblock.html', 'utf8');
const lrRaw = fs.readFileSync(__dirname + '/../late-rts-codeblock.html', 'utf8');
const LEAF_JS = fs.readFileSync(__dirname + '/vendor/leaflet.js');
const LEAF_CSS = fs.readFileSync(__dirname + '/vendor/leaflet.css');
const sheet = makeSheet(); sheet.linkForm(); sheet.writeSnap(snap);
const entryObj = "{ " + Object.keys(sheet.ENTRY_IDS).map(k => k + ": '" + sheet.ENTRY_IDS[k] + "'").join(', ') + " }";
const lr = lrRaw.replace(LIVE_FORM, TEST_FORM).replace(/var ENTRY = \{[^}]*\};/, 'var ENTRY = ' + entryObj + ';');
if (lr.includes(LIVE_FORM) || lr.includes('1354800079')) throw new Error('failed to swap live Form');
const html = `<!doctype html><html><head><meta charset=utf-8></head><body>
<div style="position:sticky;top:0;z-index:99999;background:#111;color:#FFD400;font:800 13px Arial;padding:6px 12px;text-align:center">DRY RUN \u00b7 DII4 pre-loadout \u00b7 real data \u00b7 Mon Dec 7, 2026 \u00b7 times in CT</div>
<div class="page-section"><div class="content-wrapper"><div class="sqs-row"><div class="sqs-col-12">${[existing, mc, dv, lr].map(b => `<div class="sqs-block-code">${b}</div>`).join('')}</div></div></div></div>
</body></html>`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.setRequestInterception(true);
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('request', req => {
    const full = req.url(), u = full.split('#')[0], o = new URL(u);
    if (o.host === 'test.local') return req.respond({ status: 200, contentType: 'text/html', body: html });
    const cors = { 'access-control-allow-origin': '*' };
    if (u.includes('1FAIpQLSeIeeHbMcmjc2lhjxXbq2MyFAUyp0jqce4I_hfysEZomhgomQ') || u.split('?')[0] === LIVE_FORM) return req.abort();
    if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.REQ_SHEET_ID + '/gviz/'))
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: sheet.gviz(o.searchParams.get('sheet') || 'Requests') });
    if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.SHEET_ID + '/gviz/'))
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: sheet.gviz(o.searchParams.get('sheet')) });
    if (u === TEST_FORM) return req.respond({ status: 200, headers: cors, contentType: 'text/html', body: 'ok' });
    if (u === 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js') return req.respond({ status: 200, contentType: 'application/javascript', body: LEAF_JS });
    if (u === 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css') return req.respond({ status: 200, contentType: 'text/css', body: LEAF_CSS });
    if (/^https:\/\/[abc]\.tile\.openstreetmap\.org\//.test(u)) return req.continue();
    if (u.includes('docs.google.com/spreadsheets/') && u.includes('/gviz/')) return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: 'date\n' });
    if (u.startsWith('data:')) return req.continue();
    req.abort();
  });
  await page.goto('http://test.local/#/dispatch/late-rts', { waitUntil: 'load' });
  await sleep(800);
  await page.evaluate(() => { try { localStorage.setItem('brdzStation', 'DII4'); } catch (e) {} });
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button, a, span, div')].find(el => el.textContent.trim() === 'DII4');
    if (b) b.click();
  });
  await sleep(2800);
  const title = await page.$eval('#lr-root h2, #lr-root .lr-h', e => e.innerText).catch(() => '');
  const recs = await page.$eval('#lr-root [data-lr="recs"]', e => e.innerText.slice(0, 800)).catch(() => '');
  const foot = await page.$eval('#lr-root [data-lr="foot"], #lr-root .lr-foot', e => e.innerText).catch(() => '');
  const rows = await page.$$eval('#lr-root tbody tr', els => els.length).catch(() => 0);
  console.log(JSON.stringify({ title, rows, errs, recsHead: recs, foot }, null, 2));
  await sleep(800);
  await page.screenshot({ path: OUT, fullPage: true });
  console.log('wrote', OUT, fs.statSync(OUT).size);
  await browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
