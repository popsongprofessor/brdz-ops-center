'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const { makeSheet } = require('./sheet-harness.js');
const Store = require('../pipeline/sheet-store.js');
const snap = JSON.parse(fs.readFileSync('/workspace/ops-center-build/dryrun/2026-12-07/DII5-pre-snap.json', 'utf8'));
const OUT_FULL = __dirname + '/screenshots/dryrun-DII5-pre.png';
const OUT_ZOOM = __dirname + '/screenshots/09-circle-markers.png';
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
<div style="position:sticky;top:0;z-index:99999;background:#111;color:#FFD400;font:800 13px Arial;padding:6px 12px;text-align:center">DRY RUN \u00b7 DII5 pre-loadout \u00b7 real data \u00b7 new block, not yet pasted on the live site</div>
<div class="page-section"><div class="content-wrapper"><div class="sqs-row"><div class="sqs-col-12">${[existing, mc, dv, lr].map(b => `<div class="sqs-block-code">${b}</div>`).join('')}</div></div></div></div>
</body></html>`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function isTransparent(s) {
  const t = String(s).replace(/\s/g, '').toLowerCase();
  return t === 'transparent' || t === 'rgba(0,0,0,0)' || /^rgba\([^)]+,0\)$/.test(t);
}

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
  await page.evaluate(() => { try { localStorage.setItem('brdzStation', 'DII5'); } catch (e) {} });
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button, a, span, div')].find(el => el.textContent.trim() === 'DII5');
    if (b) b.click();
  });
  await sleep(2800);

  const audit = await page.evaluate(() => {
    const markers = [...document.querySelectorAll('.leaflet-marker-icon')];
    return markers.map(el => {
      const cs = getComputedStyle(el);
      const wrap = el.querySelector('.lr-pinwrap');
      const pin = el.querySelector('.lr-pin, .lr-zb');
      const pcs = pin && getComputedStyle(pin);
      const wcs = wrap && getComputedStyle(wrap);
      return {
        iconClass: el.className,
        iconBg: cs.backgroundColor,
        iconBorder: cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor,
        wrapBg: wcs && wcs.backgroundColor,
        kind: pin && pin.classList.contains('lr-zb') ? 'zb' : (pin && pin.classList.contains('small') ? 'small' : (pin && pin.querySelector('.n') ? 'nursery' : 'pin')),
        sel: !!(pin && pin.classList.contains('sel')),
        radius: pcs && pcs.borderRadius,
        border: pcs && (pcs.borderTopWidth + ' ' + pcs.borderTopColor),
        outline: pcs && pcs.outlineStyle
      };
    });
  });
  const badBg = audit.filter(a => {
    const iconOk = !a.iconBg || a.iconBg === 'rgba(0, 0, 0, 0)' || a.iconBg === 'transparent';
    const wrapOk = !a.wrapBg || a.wrapBg === 'rgba(0, 0, 0, 0)' || a.wrapBg === 'transparent';
    const circle = a.radius === '50%' || a.radius === '12px' || a.radius === '9px' || a.radius === '14px';
    return !iconOk || !wrapOk || !circle;
  });
  console.log('AUDIT markers', audit.length, 'zb', audit.filter(a => a.kind === 'zb').length, 'nursery', audit.filter(a => a.kind === 'nursery').length, 'bad', badBg.length);
  if (badBg.length) console.log('BAD', JSON.stringify(badBg.slice(0, 6)));
  const sample = audit.find(a => a.kind === 'pin') || audit[0];
  console.log('sample pin', JSON.stringify(sample));
  console.log('page errors', errs);

  await sleep(800);
  await page.screenshot({ path: OUT_FULL, fullPage: true });
  console.log('wrote', OUT_FULL, fs.statSync(OUT_FULL).size);

  // Zoom the map to CX326 / 334 / 335 and select 334
  const zoomed = await page.evaluate(() => {
    const map = document.querySelector('.lr-map') && document.querySelector('.lr-map')._lrMap;
    if (!map) return { ok: false, reason: 'no _lrMap' };
    map.setView([41.63944, -86.68914], 13);
    return { ok: true, z: map.getZoom() };
  });
  console.log('zoom', zoomed);
  await sleep(1500);
  await page.evaluate(() => {
    const pins = [...document.querySelectorAll('.leaflet-marker-icon')];
    const hit = pins.find(p => /334/.test(p.textContent || '') || /334/.test(p.getAttribute('title') || ''));
    if (hit) hit.click();
  });
  await sleep(1200);
  const mapEl = await page.$('#lr-root .lr-map, .lr-map');
  if (!mapEl) throw new Error('no map to screenshot');
  await mapEl.screenshot({ path: OUT_ZOOM });
  console.log('wrote', OUT_ZOOM, fs.statSync(OUT_ZOOM).size);
  const selAudit = await page.evaluate(() => {
    const pin = document.querySelector('.lr-pin.sel');
    if (!pin) return { sel: false };
    const cs = getComputedStyle(pin);
    const wrap = pin.closest('.lr-pinwrap');
    const icon = pin.closest('.leaflet-marker-icon');
    return {
      sel: true,
      radius: cs.borderRadius,
      outline: cs.outlineStyle + ' ' + cs.outlineColor,
      boxShadow: cs.boxShadow,
      wrapBg: wrap && getComputedStyle(wrap).backgroundColor,
      iconBg: icon && getComputedStyle(icon).backgroundColor,
      border: cs.borderTopWidth + ' ' + cs.borderTopColor
    };
  });
  console.log('selected', JSON.stringify(selAudit));
  await browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
