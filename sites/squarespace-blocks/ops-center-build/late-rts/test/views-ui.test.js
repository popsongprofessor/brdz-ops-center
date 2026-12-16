// Dec 13 2026 (t258u-t261u): the simplified page on the REAL Dec 13 snapshots rebuilt by work/recompute.js with the new core
// (they hold driver names, so they stay in ../../work and are not copied here). Pre-loadout: Plan / Plan + pace (default Plan + pace, remembered).
// On the road: no toggle, view 3 before 2 PM / view 4 from 2 PM, labeled. Swaps switch only in pre-loadout with Plan + pace.
// Four risk tiers (t261u): High 60+ over, Watch 20-59 over, Low risk 20 under to 19 over, On track more than 20 to spare.
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const Store = require('../pipeline/sheet-store.js'), C = require('../pipeline/late-rts-core.js');
const W = path.join(__dirname, '..', '..', 'work'), OUT = path.join(W, 'shots'); fs.mkdirSync(OUT, { recursive: true });
const lr = fs.readFileSync(path.join(__dirname, '../late-rts-codeblock.html'), 'utf8');
const LEAF_JS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.js')), LEAF_CSS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.css'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra !== undefined && !ok ? ' :: ' + String(extra).slice(0, 400) : '')); }
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const today = st => new Intl.DateTimeFormat('en-CA', { timeZone: TZ[st], year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
if (!fs.existsSync(path.join(W, 'new-DII5-live.json'))) { console.log('SKIP: run work/recompute.js first'); process.exit(0); }
const localMin = (t, st) => { const p = new Intl.DateTimeFormat('en-US', { timeZone: TZ[st], hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t)); return +p.find(x => x.type === 'hour').value * 60 + +p.find(x => x.type === 'minute').value; };
// the stored live snapshot moved to before 2 PM station time (same data, earlier pulledAt) to exercise the before-2-PM path
function earlyLive(s, st) { const c = JSON.parse(JSON.stringify(s)); const shift = localMin(c.pulledAt, st) - (13 * 60 + 30); c.pulledAt -= shift * 60000; if (c.summary) { c.summary.view = 3; } c.routes.forEach(o => { if (o.view !== 4) return; o.view = 3; const X = C.expandViews(o).views, v = X && X[3]; if (!v || o.addon) return;
    o.margin = v.margin; o.projOut = v.projOut; o.lenMin = v.day; o.dayMin = v.day; o.dayPct = v.pct; if (o.risk !== 'done' && o.margin != null) o.risk = C.riskFor(o.margin); });
  const sc = c.routes.filter(o => !o.addon && o.margin != null); ['high','watch','low','ok'].forEach(k => { c.summary[k] = sc.filter(o => o.risk === k).length; }); return c; }
const snapsFor = (st, o) => (o.legacy ? ['/workspace/late-rts-math-audit/snap-' + st + '-pre.json'] : [path.join(W, 'new-' + st + '-pre.json'), path.join(W, 'new-' + st + '-live.json')])
  .map(f => { let s = JSON.parse(fs.readFileSync(f, 'utf8')); if (o.early && s.mode === 'live') s = earlyLive(s, st); s.date = today(st); return s; });

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  async function open(st, opts) {
    opts = opts || {};
    const rows = [Store.SNAP_HEAD.slice()]; snapsFor(st, opts).forEach(s => Store.writeSnapshot(rows, s));
    const csv = Store.toCsv(rows), hdrStatus = Store.toCsv([Store.STATUS_HEAD.slice()]), hdrReq = Store.toCsv([Store.REQ_HEAD.slice()]);
    const html = '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper">' + lr + '</div></div></body></html>';
    const page = await browser.newPage(), errs = [];
    await page.setViewport(opts.viewport || { width: 1440, height: 1000 });
    await page.evaluateOnNewDocument((st, pre) => { try { if (!sessionStorage.getItem('keep')) { localStorage.clear(); sessionStorage.setItem('keep', '1'); } localStorage.setItem('brdzStation', st); if (pre) localStorage.setItem('lrPrePlan', pre); } catch (e) {} }, st, opts.pre || null);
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
    await setMode(page, opts.mode || 'pre');
    return { page, errs };
  }
  async function setMode(page, m) { await page.evaluate(m => { const b = document.querySelector('[data-lr="mode"] [data-mode="' + m + '"]'); if (b) b.click(); }, m); await sleep(900); }
  async function pickPre(page, v) { await page.evaluate(v => document.querySelector('[data-lr="previews"] [data-pv="' + v + '"]').click(), String(v)); await sleep(700); }
  async function detail(page, code) { await page.click('[data-lr="tb"] tr[data-code="' + code + '"]'); await sleep(500); return page.evaluate(() => document.querySelector('[data-lr="detail"]').innerText); }
  const cards = page => page.evaluate(() => { const t = document.querySelector('[data-lr="cards"]').innerText; const g = re => { const m = t.match(re); return m ? +m[1] : null; }; return { high: g(/HIGH RISK\s*(\d+)/i), watch: g(/\bWATCH\s*(\d+)/i), low: g(/LOW RISK\s*(\d+)/i), ok: g(/ON TRACK\s*(\d+)/i) }; });
  const ui = page => page.evaluate(() => { const q = s => document.querySelector(s), vis = e => !!e && !e.hidden && e.offsetParent !== null;
    const pv = q('[data-lr="previews"]'), sh = q('[data-lr="showing"]');
    return { oldToggle: !!q('[data-lr="views"]'), pre: pv ? [...pv.querySelectorAll('button')].map(b => b.textContent.trim() + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('|') : null, preVis: vis(pv),
      swapVis: vis(q('[data-lr="swap-wrap"]')), showing: sh && !sh.hidden ? sh.innerText.replace(/\n/g, ' / ') : null, top: document.querySelector('.lr-root').innerText.split('CX ROUTES')[0] }; });
  const T = (c, h, w, l, o) => c.high === h && c.watch === w && c.low === l && c.ok === o;

  // ---- DII5 pre-loadout ----
  const A = await open('DII5');
  let u = await ui(A.page);
  check('pre: old Auto/1/2/3/4 toggle gone; Plan | Plan + pace* shown, default Plan + pace', !u.oldToggle && u.preVis && u.pre === 'Plan|Plan + pace*', JSON.stringify(u));
  check('pre Plan + pace: Show recommended swaps switch visible', u.swapVis, JSON.stringify(u));
  check('pre: no before/after 2 PM label', u.showing === null, u.showing);
  check('top has no "View" wording or "Showing View" note', !/\bView\b|\bview [1-4]\b|Showing View/.test(u.top), u.top);
  let c = await cards(A.page); check('DII5 pre Plan + pace: High 14 / Watch 19 / Low 17 / On track 25', T(c, 14, 19, 17, 25), JSON.stringify(c));
  let d = await detail(A.page, 'CX322');
  check('pre CX322 Plan + pace breakdown: 15 + 25 + 521 + 15 + 30 + 39.9 = 645.9 min = 107.7% of 600, out 10:20 PM, 46 min over', /Stand-up\s*15 min/.test(d) && /Loadout\s*25 min/.test(d) && /Cortex route \(departure → planned RTS\)\s*521 min/.test(d) && /Scorecard modifier\s*\+39\.9 min/.test(d) && /Day\s*645\.9 min = 107\.7% of 600/.test(d) && /10:20 PM · 46 min over/.test(d), d);
  check('pre CX322 detail shows its tier (Watch) and lists other projections without "view N"', /\bWatch\b/.test(d) && /Other projections: Plan: 101% \(6 min over\)/.test(d) && !/view \d/.test(d), d);
  check('pre CX322 clock-in 11:35 AM, limit 9:35 PM', /Clock-in\s*11:35 AM/.test(d) && /10-hour limit\s*9:35 PM/.test(d), d);
  await pickPre(A.page, 1); u = await ui(A.page); c = await cards(A.page); d = await detail(A.page, 'CX322');
  check('pre Plan selected', u.pre === 'Plan*|Plan + pace', u.pre);
  check('DII5 pre Plan: High 0 / Watch 0 / Low 19 / On track 56', T(c, 0, 0, 19, 56), JSON.stringify(c));
  check('pre CX322 Plan: 606 min = 101% of 600, out 9:41 PM, 6 min over, no modifier row', /Day\s*606 min = 101% of 600/.test(d) && /9:41 PM · 6 min over/.test(d) && !/Scorecard modifier/.test(d), d);
  check('pre CX322 Plan detail tier Low risk (6 over)', /Low risk/.test(d), d);
  check('pre Plan: swap overlay switch hidden', !u.swapVis);
  check('pre choice remembered (localStorage lrPrePlan = 1)', await A.page.evaluate(() => localStorage.getItem('lrPrePlan')) === '1');
  await A.page.reload({ waitUntil: 'load' }); await sleep(2500); await setMode(A.page, 'pre'); u = await ui(A.page);
  check('after reload pre-loadout still on Plan', u.pre === 'Plan*|Plan + pace', u.pre);
  check('pre: no page errors', A.errs.length === 0, A.errs.join(' | '));
  await A.page.close();

  // ---- DII5 on the road 8:31 PM (after 2 PM) ----
  const B = await open('DII5', { mode: 'live' });
  u = await ui(B.page);
  check('live: no Plan toggle, no old toggle, no swaps switch', !u.oldToggle && !u.preVis && !u.swapVis, JSON.stringify(u));
  check('live after 2 PM label: "After 2 PM: based on current pace" + pulled 8:31 PM ET', /^After 2 PM: based on current pace/.test(u.showing || '') && /8:31 PM ET/.test(u.showing || ''), u.showing);
  c = await cards(B.page); check('DII5 live after 2 PM: High 1 / Watch 5 / Low 9 / On track 2', T(c, 1, 5, 9, 2), JSON.stringify(c));
  d = await detail(B.page, 'CX322');
  check('live CX322 after 2 PM: pace ×1.16 on 7.7 planned min, drive back 66.1 unscaled, route 567.9, break 0.6, 623.5 min = 103.9% of 600, out 9:58 PM, 24 min over',
    /pace ×1\.16 on 7\.7 planned min left; drive back 66\.1 min, not scaled\)\s*567\.9 min/.test(d) && /Break left \(prorated\)\s*0\.6 min/.test(d) && /Projected last stop\s*8:36 PM/.test(d) && /Day\s*623\.5 min = 103\.9% of 600/.test(d) && /9:58 PM · 24 min over/.test(d), d);
  check('live: no page errors', B.errs.length === 0, B.errs.join(' | '));
  await B.page.close();

  // ---- DII5 on the road, same data moved to 1:30 PM (before 2 PM) ----
  const E = await open('DII5', { mode: 'live', early: true });
  u = await ui(E.page); c = await cards(E.page);
  check('live before 2 PM label: "Before 2 PM: based on averages and historical pace"', /^Before 2 PM: based on averages and historical pace/.test(u.showing || ''), u.showing);
  check('DII5 live before 2 PM (= Plan + pace): High 3 / Watch 4 / Low 6 / On track 4', T(c, 3, 4, 6, 4), JSON.stringify(c));
  check('live before 2 PM: no page errors', E.errs.length === 0, E.errs.join(' | '));
  await E.page.close();

  // ---- DII4 ----
  const D = await open('DII4'); c = await cards(D.page);
  check('DII4 pre Plan + pace: High 8 / Watch 4 / Low 2 / On track 10', T(c, 8, 4, 2, 10), JSON.stringify(c));
  await D.page.close();
  const P = await open('DII4', { mode: 'live', viewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } });
  u = await ui(P.page); c = await cards(P.page);
  check('DII4 live on a 390px phone: after-2-PM label, no toggle, no sideways scroll, no errors', /^After 2 PM/.test(u.showing || '') && !u.preVis && await P.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1) && P.errs.length === 0, JSON.stringify(u) + P.errs.join(' | '));
  check('DII4 live after 2 PM: High 0 / Watch 0 / Low 5 / On track 11', T(c, 0, 0, 5, 11), JSON.stringify(c));
  await P.page.close();

  // ---- old-format snapshot (before the rebuild) ----
  const L = await open('DII5', { legacy: true });
  u = await ui(L.page);
  check('old snapshot (no views): renders without errors, no old toggle', !u.oldToggle && await L.page.evaluate(() => document.querySelectorAll('.leaflet-marker-icon .lr-pin').length > 20) && L.errs.length === 0, L.errs.join(' | '));
  await L.page.close();

  await browser.close();
  fs.writeFileSync(path.join(__dirname, 'views-ui-results.json'), JSON.stringify(results, null, 1));
  const bad = results.filter(r => !r.ok).length; console.log(results.length - bad + '/' + results.length + ' passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('Error:', e); process.exit(1); });
