// Late RTS Risk, Dec 13 2026 release check on the REAL Dec 13 pre-loadout snapshots (DII4 + DII5) saved in /workspace/late-rts-dec13-verify
// (they hold driver names: they stay in that folder and are not copied into the test folder). Loads the real late-rts-codeblock.html in headless
// Chrome with the snapshot as the only Snapshots row (date moved to today so the page shows it). Checks: non-nursery average card, sweeper areas
// (DII4 north + southwest; DII5 plan = Michigan City + La Porte, no South Bend, no isolated southern single), pace-switch reactivity, all-day CX swaps,
// map/side-panel styling, no console/page errors at 1440px and 390px. Screenshots go to LR_OUT (default /workspace/late-rts-dec13-verify).
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const Store = require('../pipeline/sheet-store.js');
const DIR = process.env.LR_DEC13 || '/workspace/late-rts-dec13-verify', OUT = process.env.LR_OUT || DIR;
const lr = fs.readFileSync(path.join(__dirname, '../late-rts-codeblock.html'), 'utf8');
const LEAF_JS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.js')), LEAF_CSS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.css'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra !== undefined && !ok ? ' :: ' + extra : '')); }
const mi = (a, b) => { const R = 3958.8, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r; const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const today = st => new Intl.DateTimeFormat('en-CA', { timeZone: TZ[st], year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const load = st => { const f = path.join(DIR, 'snap-' + st + '-2026-12-13-pre.json'); if (!fs.existsSync(f)) { console.log('missing ' + f); process.exit(1); } return JSON.parse(fs.readFileSync(f, 'utf8')); };
const hm = m => Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  async function open(st, pace, viewport) {
    const snap = load(st); snap.date = today(st);
    const rows = [Store.SNAP_HEAD.slice()]; Store.writeSnapshot(rows, snap);
    const csv = Store.toCsv(rows), hdrStatus = Store.toCsv([Store.STATUS_HEAD.slice()]), hdrReq = Store.toCsv([Store.REQ_HEAD.slice()]);
    const html = '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper">' + lr + '</div></div></body></html>';
    const page = await browser.newPage(), errs = [];
    await page.setViewport(viewport || { width: 1440, height: 1000 });
    await page.evaluateOnNewDocument((st, pace) => { try { localStorage.setItem('brdzStation', st); localStorage.setItem('lrPrePaceAdjust', pace ? 'on' : 'off'); } catch (e) {} }, st, pace);
    await page.setRequestInterception(true);
    page.on('pageerror', e => errs.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 150)); });
    page.on('request', req => {
      const u = req.url().split('#')[0], o = new URL(u), cors = { 'access-control-allow-origin': '*' };
      if (o.host === 'test.local') return req.respond({ status: 200, contentType: 'text/html', body: html });
      if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.REQ_SHEET_ID + '/gviz/')) return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: hdrReq });
      if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.SHEET_ID + '/gviz/')) return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: o.searchParams.get('sheet') === 'Snapshots' ? csv : hdrStatus });
      if (u === 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js') return req.respond({ status: 200, contentType: 'application/javascript', body: LEAF_JS });
      if (u === 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css') return req.respond({ status: 200, contentType: 'text/css', body: LEAF_CSS });
      if (/^https:\/\/[abc]\.tile\.openstreetmap\.org\//.test(u)) return req.continue();
      return req.abort();
    });
    await page.goto('http://test.local/#/dispatch/late-rts', { waitUntil: 'load' }); await sleep(2500);
    await page.evaluate(() => { const b = document.querySelector('[data-lr="mode"] [data-mode="pre"]'); if (b) b.click(); }); await sleep(800);
    await page.waitForNetworkIdle({ idleTime: 1000, timeout: 20000 }).catch(() => {}); await sleep(600);
    return { page, errs, snap };
  }
  const view = page => page.evaluate(() => { const V = window.__lrRecs.current(); return { areas: V.recs.areas.map(a => ({ n: a.n, area: a.area, center: a.center, routes: a.routes })), singles: V.recs.singles, swaps: (V.recs.swaps || []).map(s => ({ swap: s.swap, crossWave: s.crossWave, after: s.after, before: s.before })) }; });
  const dom = page => page.evaluate(() => ({
    card: (document.querySelector('[data-lr="cards"]') || {}).innerText || '',
    rings: document.querySelectorAll('path.lr-sweep-ring').length, lines: document.querySelectorAll('path.lr-swap-line').length,
    sBadges: [...document.querySelectorAll('.lr-zb.sw')].map(b => b.textContent), xBadges: [...document.querySelectorAll('.lr-xb')].map(b => b.textContent),
    ringColor: (document.querySelector('path.lr-sweep-ring') || { getAttribute: () => '' }).getAttribute('stroke'), lineColor: (document.querySelector('path.lr-swap-line') || { getAttribute: () => '' }).getAttribute('stroke'),
    sweepRows: document.querySelectorAll('[data-lr="recs"] .lr-rec[data-kind="sweeper"] .lr-badge.sweep').length, swapRows: document.querySelectorAll('[data-lr="recs"] .lr-rec[data-kind="swap"] .lr-badge.swap').length,
    recs: (document.querySelector('[data-lr="recs"]') || {}).innerText || '', overflow: document.documentElement.scrollWidth > window.innerWidth + 1 }));
  const shot = async (page, name) => { await page.screenshot({ path: path.join(OUT, name), fullPage: false }); };

  for (const st of ['DII4', 'DII5']) {
    for (const pace of [true, false]) {
      const tag = st + ' ' + (pace ? 'driver pace' : 'plan (pace off)');
      const { page, errs, snap } = await open(st, pace);
      const V = await view(page), D = await dom(page);
      const nn = snap.routes.filter(o => !o.addon && !o.nurseryLevel && o.routedMin != null), avg = Math.round(nn.reduce((t, o) => t + o.routedMin, 0) / nn.length);
      check(tag + ': card "Avg non-nursery route length" = ' + hm(avg) + ' + "Amazon routed minutes"', /AVG NON-NURSERY ROUTE LENGTH|Avg non-nursery route length/i.test(D.card) && D.card.includes(hm(avg)) && /Amazon routed minutes/.test(D.card), D.card.replace(/\n/g, ' | '));
      check(tag + ': one amber ring + S badge + side-panel SWEEPER row per area (' + V.areas.length + ')', V.areas.length > 0 && D.rings === V.areas.length && D.sBadges.length === V.areas.length && D.sweepRows === V.areas.length && D.ringColor === '#D97706', JSON.stringify(D));
      if (pace) check(tag + ': one teal line + \u21c4 badge + side-panel SWAP row per swap (' + V.swaps.length + ')', V.swaps.length > 0 && D.lines === V.swaps.length && D.xBadges.length === V.swaps.length && D.swapRows === V.swaps.length && D.lineColor === '#0E7490', JSON.stringify(D));
      else check(tag + ': swaps listed in the side panel (' + V.swaps.length + '), no teal lines on the planned-time map', V.swaps.length > 0 && D.swapRows === V.swaps.length && D.lines === 0, JSON.stringify(D));
      const by = Object.fromEntries(snap.routes.map(o => [o.code, o]));
      check(tag + ': swaps are CX-only, never nursery / On-Road Experience / TX', V.swaps.every(s => s.swap.every(c => /^CX/.test(c) && !by[c].nurseryLevel && !by[c].swapLocked)));
      if (st === 'DII5') check(tag + ': at least one swap crosses waves', V.swaps.some(s => s.crossWave));
      if (!pace) check(tag + ': side panel explains swaps need driver pace', /Swaps use driver pace/.test(D.recs));
      console.log('   ' + tag + ' areas: ' + V.areas.map(a => 'S' + a.n + ' ' + a.area + ' [' + a.routes.join(',') + ']').join(' | '));
      console.log('   ' + tag + ' swaps: ' + V.swaps.map(s => s.swap.join('\u2194') + (s.crossWave ? '*' : '')).join(', ') + '  singles: ' + V.singles.map(s => s.code + ' ' + s.pct + '%').join(', '));
      if (st === 'DII4') {
        const north = V.areas.find(a => a.center.lat > 41.38), sw = V.areas.find(a => a.center.lat < 41.25 && a.center.lng < -87.55);
        check(tag + ': northern sweeper area (St. John / Schererville routes)', north && V.areas.indexOf(north) < 2, JSON.stringify(V.areas.map(a => a.center)));
        check(tag + ': southwest sweeper area (Momence routes)', sw && V.areas.indexOf(sw) < 2, JSON.stringify(V.areas.map(a => a.center)));
      } else if (!pace) {
        const mc = V.areas.find(a => a.center.lng < -86.82 && a.center.lat > 41.6), lp = V.areas.find(a => a.center.lng > -86.80 && a.center.lng < -86.6 && a.center.lat > 41.55 && a.center.lat < 41.68);
        check(tag + ': Michigan City sweeper area', !!mc, JSON.stringify(V.areas));
        check(tag + ': La Porte sweeper area', !!lp, JSON.stringify(V.areas));
        check(tag + ': NO South Bend sweeper area', !V.areas.some(a => mi(a.center, { lat: 41.676, lng: -86.252 }) < 8), JSON.stringify(V.areas.map(a => a.area)));
        check(tag + ': isolated southern long routes (CX356, CX358, CX360) get no sweeper area', !V.areas.some(a => a.routes.some(c => ['CX356', 'CX358', 'CX360'].includes(c))) && !V.areas.some(a => a.center.lat < 41.35));
        // pace switch reactivity in the same page
        await page.evaluate(() => document.querySelector('[data-lr="pace"]').click()); await sleep(1500);
        const V2 = await view(page), D2 = await dom(page);
        check('DII5: turning driver pace ON recomputes the sweeper areas (and the map rings follow)', JSON.stringify(V2.areas.map(a => a.routes)) !== JSON.stringify(V.areas.map(a => a.routes)) && D2.rings === V2.areas.length, JSON.stringify(V2.areas.map(a => a.area)));
        await page.evaluate(() => document.querySelector('[data-lr="swapov"]').click()); await sleep(1500);
        const V3 = await view(page), D3 = await dom(page);
        check('DII5: "Show recommended swaps" recolors and recomputes the sweeper areas', JSON.stringify(V3.areas.map(a => a.routes)) !== JSON.stringify(V2.areas.map(a => a.routes)) && D3.rings === V3.areas.length && /With these swaps: late routes/.test(D3.recs), JSON.stringify(V3.areas.map(a => a.area)));
        console.log('   DII5 pace+swaps areas: ' + V3.areas.map(a => 'S' + a.n + ' ' + a.area).join(' | '));
        await shot(page, 'dii5-dec13-pace-swaps-overlay-1440.png');
        await page.evaluate(() => { document.querySelector('[data-lr="swapov"]').click(); document.querySelector('[data-lr="pace"]').click(); }); await sleep(1200);
      }
      await shot(page, st.toLowerCase() + '-dec13-' + (pace ? 'pace' : 'baseline') + '-1440.png');
      await page.evaluate(() => { const s = document.querySelector('[data-lr="recs"]'); s.scrollIntoView(); }); await sleep(300);
      await page.screenshot({ path: path.join(OUT, st.toLowerCase() + '-dec13-' + (pace ? 'pace' : 'baseline') + '-full-1440.png'), fullPage: true });
      check(tag + ': no console or page errors at 1440px', errs.length === 0, errs.join(' | '));
      await page.close();
      const m = await open(st, pace, { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const Dm = await dom(m.page);
      check(tag + ': 390px phone: no sideways scroll, no errors, rings (+ swap lines with pace) drawn', !Dm.overflow && m.errs.length === 0 && Dm.rings > 0 && (pace ? Dm.lines > 0 : Dm.lines === 0), JSON.stringify({ o: Dm.overflow, e: m.errs, r: Dm.rings, l: Dm.lines }));
      if (st === 'DII5' && !pace) await m.page.screenshot({ path: path.join(OUT, 'dii5-dec13-baseline-phone-390.png'), fullPage: true });
      await m.page.close();
    }
  }
  await browser.close();
  const pass = results.filter(r => r.ok).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  fs.writeFileSync(path.join(__dirname, 'dec13-results.json'), JSON.stringify(results, null, 1));
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
