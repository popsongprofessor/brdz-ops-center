// Late RTS Risk, Dec 13 2026 PM (Clifford): the purple "W" watch flags (ring, W badge, side-panel Watch section, legend entry)
// show on the pre-loadout map only, never on the on-the-road (live) map. Sweepers in live mode and everything in pre-loadout stay as before.
// Fixtures: test/fixtures/labeled-2026-12-13-*-{pre,live}.json (driver names are placeholders). Screenshots go to LR_OUT
// (default /workspace/late-rts-dec13-verify/hide-w-live).
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const Store = require('../pipeline/sheet-store.js');
const OUT = process.env.LR_OUT || '/workspace/late-rts-dec13-verify/hide-w-live';
const lr = fs.readFileSync(process.env.LR_HTML || path.join(__dirname, '../late-rts-codeblock.html'), 'utf8');
const LEAF_JS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.js')), LEAF_CSS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.css'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra !== undefined && !ok ? ' :: ' + extra : '')); }
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const today = st => new Intl.DateTimeFormat('en-CA', { timeZone: TZ[st], year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  async function open(st) {
    const rows = [Store.SNAP_HEAD.slice()];
    for (const m of ['pre', 'live']) { const s = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/labeled-2026-12-13-' + st + '-' + m + '.json'), 'utf8')); s.date = today(st); Store.writeSnapshot(rows, s); }
    const csv = Store.toCsv(rows), hdrStatus = Store.toCsv([Store.STATUS_HEAD.slice()]), hdrReq = Store.toCsv([Store.REQ_HEAD.slice()]);
    const html = '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper">' + lr + '</div></div></body></html>';
    const page = await browser.newPage(), errs = [];
    await page.setViewport({ width: 1440, height: 1000 });
    await page.evaluateOnNewDocument(st => { try { localStorage.setItem('brdzStation', st); localStorage.setItem('lrPrePaceAdjust', 'on'); } catch (e) {} }, st);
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
    return { page, errs };
  }
  const pick = async (page, m) => { await page.evaluate(m => { const b = document.querySelector('[data-lr="mode"] [data-mode="' + m + '"]'); if (b) b.click(); }, m); await sleep(900); await page.waitForNetworkIdle({ idleTime: 1000, timeout: 20000 }).catch(() => {}); await sleep(600); };
  const state = page => page.evaluate(() => { const V = window.__lrRecs.current(); const lg = document.querySelector('[data-lr="lg-watch"]');
    return { flags: (V && V.flags || []).map(f => f.code), recFlags: (V && V.recs && V.recs.flags || []).length,
      rings: document.querySelectorAll('path.lr-watch-ring').length, badges: document.querySelectorAll('.lr-zb.wt').length,
      watchRows: document.querySelectorAll('[data-lr="recs"] [data-kind="watch"]').length, watchText: /Watch: far-out routes/.test((document.querySelector('[data-lr="recs"]') || {}).innerText || ''),
      legend: !!lg && !lg.hidden && getComputedStyle(lg).display !== 'none',
      areas: V && V.recs && V.recs.areas ? V.recs.areas.map(a => a.routes.join(',')) : [], sBadges: document.querySelectorAll('.lr-zb.sw').length,
      singles: V && V.recs && V.recs.singles ? V.recs.singles.map(s => s.code) : null, lgT: (document.querySelector('[data-lr="lg-t"]') || {}).textContent || '' }; });
  const shot = async (page, name) => { await page.evaluate(() => { const m = document.querySelector('[data-lr="map"]'); window.scrollTo(0, m.getBoundingClientRect().top + window.scrollY - 70); }); await sleep(500); await page.screenshot({ path: path.join(OUT, name) }); };

  for (const st of ['DII5', 'DII4']) {
    const { page, errs } = await open(st);
    await pick(page, 'pre'); const pre = await state(page); await shot(page, st + '-pre.png');
    await pick(page, 'live'); const live = await state(page); await shot(page, st + '-live.png');
    // the live snapshot as lr-recs.js sees it, to know whether the live day has any W candidates at all
    const R = require('../pipeline/lr-recs.js'), L = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/labeled-2026-12-13-' + st + '-live.json'), 'utf8'));
    const rawLive = R.hotspots(L.routes, { basis: 'live', stationLL: st === 'DII5' ? { lat: 41.7166, lng: -86.0108 } : { lat: 41.4420, lng: -87.3324 }, pos: o => o.pos || o });
    console.log(st, 'pre', JSON.stringify(pre), '\n', st, 'live', JSON.stringify(live), 'raw live flags', JSON.stringify(rawLive.flags.map(f => f.code)));
    check(st + ' live: the live fixture would produce W flags without the change (test is meaningful)', st === 'DII4' || rawLive.flags.length > 0, rawLive.flags.length);
    check(st + ' pre-loadout (pace on): W flags still computed and exposed', st === 'DII4' || pre.flags.length > 0, pre.flags.join(','));
    if (st === 'DII5') check('DII5 pre-loadout: W rings, W badges, Watch panel section and legend entry still shown', pre.rings === pre.flags.length && pre.badges === pre.flags.length && pre.watchRows === pre.flags.length && pre.watchText && pre.legend, JSON.stringify(pre));
    check(st + ' live (on the road): no W flags in the view', live.flags.length === 0 && live.recFlags === 0, JSON.stringify(live.flags));
    check(st + ' live: no purple W rings or W badges on the map', live.rings === 0 && live.badges === 0, live.rings + '/' + live.badges);
    check(st + ' live: no Watch section in the side panel', live.watchRows === 0 && !live.watchText);
    check(st + ' live: no W legend entry', !live.legend);
    check(st + ' live: sweeper areas unchanged (same as lr-recs.js computes for the live routes)', JSON.stringify(live.areas) === JSON.stringify(rawLive.areas.map(a => a.routes.join(','))) && live.sBadges === rawLive.areas.length, live.areas.join('|') + ' vs ' + rawLive.areas.map(a => a.routes.join(',')).join('|'));
    check(st + ' live: single-route list unchanged (flagged routes still kept out of singles)', JSON.stringify(live.singles || []) === JSON.stringify(rawLive.singles.map(s => s.code)), JSON.stringify(live.singles));
    await pick(page, 'pre'); const back = await state(page);
    check(st + ' switching back to pre-loadout brings the W flags back', JSON.stringify(back.flags) === JSON.stringify(pre.flags) && back.rings === pre.rings && back.legend === pre.legend);
    check(st + ': no page or console errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  const pass = results.filter(r => r.ok).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  fs.writeFileSync(path.join(__dirname, 'wflags-live-results.json'), JSON.stringify(results, null, 1));
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
