// Screenshots for the sweeper/swap retune review: renders LR_HTML (default the current page) with the labeled-day fixtures
// (driver names are placeholders) at 1440px, in the views Clifford labeled, and prints what each view recommends.
// usage: LR_HTML=<file> LR_TAG=before|after LR_OUT=<dir> node test/shot-retune.js
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const Store = require('../pipeline/sheet-store.js');
const OUT = process.env.LR_OUT || '/workspace/late-rts-dec13-verify/retune-v2', TAG = process.env.LR_TAG || 'after';
const lr = fs.readFileSync(process.env.LR_HTML || path.join(__dirname, '../late-rts-codeblock.html'), 'utf8');
const LEAF_JS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.js')), LEAF_CSS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.css'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const today = st => new Intl.DateTimeFormat('en-CA', { timeZone: TZ[st], year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const summary = {};
  for (const [st, views] of [['DII5', [['pace-on', true, false], ['pace-on-swaps', true, true]]], ['DII4', [['pace-off', false, false], ['pace-on', true, false], ['pace-on-swaps', true, true]]]]) {
    for (const [name, pace, swaps] of views) {
      const snap = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/labeled-2026-12-13-' + st + '-pre.json'), 'utf8')); snap.date = today(st);
      const rows = [Store.SNAP_HEAD.slice()]; Store.writeSnapshot(rows, snap);
      const csv = Store.toCsv(rows), hdrStatus = Store.toCsv([Store.STATUS_HEAD.slice()]), hdrReq = Store.toCsv([Store.REQ_HEAD.slice()]);
      const html = '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper">' + lr + '</div></div></body></html>';
      const page = await browser.newPage(), errs = [];
      await page.setViewport({ width: 1440, height: 1000 });
      await page.evaluateOnNewDocument((st, pace) => { try { localStorage.setItem('brdzStation', st); localStorage.setItem('lrPrePaceAdjust', pace ? 'on' : 'off'); } catch (e) {} }, st, pace);
      await page.setRequestInterception(true);
      page.on('pageerror', e => errs.push(String(e)));
      page.on('console', m => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 150)); });
      page.on('request', req => {
        const u = req.url().split('#')[0], o = new URL(u), cors = { 'access-control-allow-origin': '*' };
        if (o.host === 'test.local') return req.respond({ status: 200, contentType: 'text/html', body: html });
        if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.REQ_SHEET_ID + '/gviz/')) return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: hdrReq });
        if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.SHEET_ID + '/gviz/')) return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: o.searchParams.get('sheet') === 'Snapshots' ? csv : hdrStatus });
        if (u.endsWith('leaflet.min.js')) return req.respond({ status: 200, contentType: 'application/javascript', body: LEAF_JS });
        if (u.endsWith('leaflet.min.css')) return req.respond({ status: 200, contentType: 'text/css', body: LEAF_CSS });
        if (/^https:\/\/[abc]\.tile\.openstreetmap\.org\//.test(u)) return req.continue();
        return req.abort();
      });
      await page.goto('http://test.local/#/dispatch/late-rts', { waitUntil: 'load' }); await sleep(2500);
      await page.evaluate(() => { const b = document.querySelector('[data-lr="mode"] [data-mode="pre"]'); if (b) b.click(); }); await sleep(800);
      if (swaps) { await page.evaluate(() => { const c = document.querySelector('[data-lr="swapov"]'); if (c && !c.checked) c.click(); }); await sleep(800); }
      await page.waitForNetworkIdle({ idleTime: 1000, timeout: 20000 }).catch(() => {}); await sleep(800);
      const v = await page.evaluate(() => { const V = window.__lrRecs.current(); return { areas: V.recs.areas.map(a => 'S' + a.n + ' ' + a.area + ' [' + a.routes.join(',') + ']'), flags: (V.recs.flags || []).map(f => 'W' + f.n + ' ' + f.code + ' (' + f.margin + ')'), swaps: (V.recs.swaps || []).map(s => s.swap.join('<>') + ' ' + s.swap.map(c => s.before[c] + '>' + s.after[c]).join('/')), swapApplied: !!V.swapApplied }; });
      await page.evaluate(() => { const m = document.querySelector('[data-lr="map"]'); window.scrollTo(0, m.getBoundingClientRect().top + window.scrollY - 70); }); await sleep(600);
      const f1 = path.join(OUT, TAG + '-' + st + '-' + name + '.png'); await page.screenshot({ path: f1 });
      const recs = await page.$('[data-lr="recs"]'); const f2 = path.join(OUT, TAG + '-' + st + '-' + name + '-panel.png'); if (recs) await recs.screenshot({ path: f2 });
      summary[st + ' ' + name] = Object.assign(v, { errs });
      console.log(st, name, JSON.stringify(v), errs.length ? 'ERRS ' + errs.join(' | ') : '');
      await page.close();
    }
  }
  fs.writeFileSync(path.join(OUT, TAG + '-summary.json'), JSON.stringify(summary, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
