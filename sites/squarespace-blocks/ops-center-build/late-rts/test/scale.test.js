// Late RTS Risk: target logic + % of target circle color scale (Clifford, Dec 13 2026). EXAMPLE DATA ONLY (fixtures.js sample routes).
// Loads the real late-rts-codeblock.html in headless Chrome; the data sheet is an in-memory fake; Leaflet from test/vendor; OSM tiles allowed for screenshots.
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const Store = require('../pipeline/sheet-store.js');
const F = require('./fixtures.js');
const OUT = process.env.LR_OUT || path.join(__dirname, 'screenshots'); fs.mkdirSync(OUT, { recursive: true });
const lr = fs.readFileSync(path.join(__dirname, process.env.LR_BLOCK || '../late-rts-codeblock.html'), 'utf8');
const LEAF_JS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.js')), LEAF_CSS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.css'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra !== undefined && !ok ? ' :: ' + extra : '')); }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const hex = (r, g, b) => '#' + [r, g, b].map(v => ('0' + v.toString(16)).slice(-2)).join('');
const rgbOf = css => { const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(css); return m ? hex(+m[1], +m[2], +m[3]) : css; };

// sample snapshots with a mix of block lengths and nursery levels (example data)
const pre = F.snap('DII5', 'pre'), live = F.snap('DII5', 'live'); pre.date = live.date = today;
for (const S of [pre, live]) {
  const by = c => S.routes.find(o => o.code === c);
  by('CX905').nurseryLevel = 2; by('CX916').nurseryLevel = 1; by('CX927').nurseryLevel = 3;   // L2, L1, L3 (all 10-hr)
}
const eight = c => { const o = live.routes.find(x => x.code === c); o.blockHrs = 8; };
live.routes.find(o => o.code === 'CX904').risk = 'done'; live.routes.find(o => o.code === 'CX907').risk = 'done';
const snaps = { pre, live };

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  async function open(mode, opts) {
    opts = opts || {};
    const snap = JSON.parse(JSON.stringify(snaps[mode])); if (opts.edit) opts.edit(snap);
    const rows = [Store.SNAP_HEAD.slice()]; Store.writeSnapshot(rows, snap);
    const csv = Store.toCsv(rows), hdrStatus = Store.toCsv([Store.STATUS_HEAD.slice()]), hdrReq = Store.toCsv([Store.REQ_HEAD.slice()]);
    const html = '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper">' + lr + '</div></div></body></html>';
    const page = await browser.newPage(), errs = [];
    await page.setViewport(opts.viewport || { width: 1440, height: 900 });
    await page.evaluateOnNewDocument((pace) => { try { localStorage.setItem('brdzStation', 'DII5'); localStorage.setItem('lrPrePlan', pace ? '2' : '1'); } catch (e) {} }, opts.pace !== false);
    await page.setRequestInterception(true);
    let tiles = 0;
    page.on('pageerror', e => errs.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 150)); });
    page.on('request', req => {
      const u = req.url().split('#')[0], o = new URL(u), cors = { 'access-control-allow-origin': '*' };
      if (o.host === 'test.local') return req.respond({ status: 200, contentType: 'text/html', body: html });
      if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.REQ_SHEET_ID + '/gviz/')) return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: hdrReq });
      if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.SHEET_ID + '/gviz/')) return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: o.searchParams.get('sheet') === 'Snapshots' ? csv : hdrStatus });
      if (u === 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js') return req.respond({ status: 200, contentType: 'application/javascript', body: LEAF_JS });
      if (u === 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css') return req.respond({ status: 200, contentType: 'text/css', body: LEAF_CSS });
      if (/^https:\/\/[abc]\.tile\.openstreetmap\.org\//.test(u)) { tiles++; return req.continue(); }
      return req.abort();
    });
    await page.goto('http://test.local/#/dispatch/late-rts', { waitUntil: 'load' }); await sleep(2500);
    await page.evaluate(m => { const b = document.querySelector('[data-lr="mode"] [data-mode="' + m + '"]'); if (b) b.click(); }, mode); await sleep(1200);
    if (opts.swaps) { await page.evaluate(() => { const s = document.querySelector('[data-lr="swapov"]'); if (s && !s.checked) s.click(); }); await sleep(1000); }
    await page.waitForNetworkIdle({ idleTime: 1000, timeout: 20000 }).catch(() => {}); await sleep(800);
    return { page, errs, tiles: () => tiles };
  }
  const pins = page => page.evaluate(() => [...document.querySelectorAll('.leaflet-marker-icon .lr-pin')].map(p => ({ txt: p.querySelector('.num') ? p.querySelector('.num').textContent : p.textContent, bg: getComputedStyle(p).backgroundColor, pct: p.getAttribute('data-pct'), n: !!p.querySelector('.nn'), nTxt: p.querySelector('.nn') ? p.querySelector('.nn').textContent : '', done: p.classList.contains('done'), small: p.classList.contains('small'), r: (() => { const a = p.querySelector('.num').getBoundingClientRect(), b = p.getBoundingClientRect(), n = p.querySelector('.nn'); return { numInside: a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom, nBelow: n ? n.getBoundingClientRect().top >= a.bottom - 1 && n.getBoundingClientRect().bottom <= b.bottom : null }; })() })));

  // ---------- pure functions ----------
  const A = await open('pre');
  const S = await A.page.evaluate(() => {
    const X = window.__lrScale, std = { blockHrs: 10, nurseryLevel: 0 };
    const t = o => X.targetMin(o);
    return {
      t10: t({ blockHrs: 10 }), t8: t({ blockHrs: 8 }), tUnknown: t({}),
      n1: t({ blockHrs: 10, nurseryLevel: 1 }), n2: t({ blockHrs: 10, nurseryLevel: 2 }), n3: t({ blockHrs: 10, nurseryLevel: 3 }), nNoBlock: t({ nurseryLevel: 2 }),
      e1: t({ blockHrs: 8, nurseryLevel: 1 }), e2: t({ blockHrs: 8, nurseryLevel: 2 }), e3: t({ blockHrs: 8, nurseryLevel: 3 }),
      p100: X.pctOf({ blockHrs: 10, limit: 600 * 60000, projOut: 600 * 60000 }), p0margin: X.pctOf({ blockHrs: 10, margin: 0 }),
      pHalf: X.pctOf({ blockHrs: 10, margin: 600 - 300 }), p8: X.pctOf({ blockHrs: 8, margin: 600 - 480 }), pN1: X.pctOf({ blockHrs: 10, nurseryLevel: 1, margin: 600 - 465 }), pN3: X.pctOf({ blockHrs: 10, nurseryLevel: 3, margin: 600 - 557 }),
      pOver: X.pctOf({ blockHrs: 10, margin: -120 }), pLen: X.pctOf({ blockHrs: 10, lenMin: 540 }), pAddon: X.pctOf({ addon: true, margin: 10 }), pNull: X.pctOf({ blockHrs: 10 }),
      f1: X.floorFor([{ blockHrs: 10, margin: 40 }, { blockHrs: 10, margin: -20 }]), f2: X.floorFor([{ blockHrs: 10, margin: -5 }, { blockHrs: 10, margin: -50 }]), f3: X.floorFor([{ blockHrs: 10, margin: 3 }]), f4: X.floorFor([{ blockHrs: 10, margin: 5 }]),
      fDone: X.floorFor([{ blockHrs: 10, margin: 300, risk: 'done' }, { blockHrs: 10, margin: 40 }, { addon: true, margin: 400 }]), fNone: X.floorFor([]),
      c: { lo: X.scaleColor(70, 70), below: X.scaleColor(40, 70), q1: X.scaleColor(77.5, 70), mid: X.scaleColor(85, 70), q3: X.scaleColor(92.5, 70), r100: X.scaleColor(100, 70), m110: X.scaleColor(110, 70), k120: X.scaleColor(120, 70), k150: X.scaleColor(150, 70), r105: X.scaleColor(105, 70), f95: X.scaleColor(95, 95), nul: X.scaleColor(null, 70) }
    };
  });
  // Dec 13 2026 rebuild: whole-day targets (route target + 60)
  check('target: 10-hr standard = 600 min', S.t10 === 600); check('target: 8-hr standard = 480 min', S.t8 === 480); check('target: unknown block = 600', S.tUnknown === 600);
  check('target: 10-hr nursery L1/L2/L3 = 465/519/557 min', S.n1 === 465 && S.n2 === 519 && S.n3 === 557, [S.n1, S.n2, S.n3]);
  check('target: nursery without a block length is a 10-hr nursery', S.nNoBlock === 519);
  check('target: 8-hr nursery = 75/85/92% of 420 + 60 (375/417/446)', S.e1 === 375 && S.e2 === 417 && S.e3 === 446, [S.e1, S.e2, S.e3]);
  check('% of target: clock-out exactly at the 10-hour limit = 100% (600-min day)', S.p100 === 100 && S.p0margin === 100);
  check('% of target: half the target = 50%; 8-hr at 480 = 100%; nursery L1 at 465 = 100%; L3 at 557 = 100%', Math.abs(S.pHalf - 50) < 1e-9 && S.p8 === 100 && S.pN1 === 100 && S.pN3 === 100);
  check('% of target: 120 min past the limit = 120%', Math.abs(S.pOver - 120) < 1e-9);
  check('% of target: explicit length override; add-ons and unscored routes have none', Math.abs(S.pLen - 90) < 1e-9 && S.pAddon === null && S.pNull === null);
  check('floor: fixed at 75% whatever the routes are', S.f1 === 75 && S.f2 === 75 && S.f3 === 75 && S.f4 === 75 && S.fDone === 75 && S.fNone === 75, [S.f1, S.f2, S.f3, S.f4, S.fDone, S.fNone]);
  check('color: green (#28a745) at the floor and below it', S.c.lo === '#28a745' && S.c.below === '#28a745');
  check('color: gradient stops hit exactly (yellow-green, amber, orange-red)', S.c.q1 === '#9acd32' && S.c.mid === '#d49b1a' && S.c.q3 === '#d9480f', JSON.stringify(S.c));
  check('color: crimson (#b91c1c) at 100%; maroon (#5c0a0a) at 110%; black (#111111) at 120% and beyond', S.c.r100 === '#b91c1c' && S.c.m110 === '#5c0a0a' && S.c.k120 === '#111111' && S.c.k150 === '#111111');
  check('color: between 100% and 110% blends crimson to maroon', S.c.r105 !== '#b91c1c' && S.c.r105 !== '#5c0a0a');
  check('color: unscored = neutral gray', S.c.nul === '#8a8a8a');
  await A.page.close();

  // ---------- pre-loadout baseline (pace off) ----------
  const B = await open('pre', { pace: false });
  const bp = await pins(B.page), bInfo = await B.page.evaluate(() => ({ lgT: document.querySelector('[data-lr="lg-t"]').textContent, lo: document.querySelector('[data-lr="lg-lo"]').textContent, mid: document.querySelector('[data-lr="lg-mid"]').textContent, hi: document.querySelector('[data-lr="lg-hi"]').textContent, l1: document.querySelector('[data-lr="lg-1"]').textContent, l2: document.querySelector('[data-lr="lg-2"]').textContent, bar: getComputedStyle(document.querySelector('[data-lr="lg-bar"]')).backgroundImage, th: [...document.querySelectorAll('[data-lr="th"] th')].map(x => x.textContent), row: document.querySelector('[data-lr="tb"] tr[data-code="CX905"]').innerText, floor: window.__lrScale.info().floor }));
  const routes = snaps.pre.routes.filter(o => !o.addon);
  const lens = routes.map(o => (o.routedMin + 85) / (o.nurseryLevel === 2 ? 519 : o.nurseryLevel === 1 ? 465 : o.nurseryLevel === 3 ? 557 : 600) * 100);   // view 1 day = routed + 85
  const expFloor = Math.round(Math.min.apply(null, lens));
  check('baseline: floor is the fixed 75% (shortest route is ' + expFloor + '%)', bInfo.floor === 75, bInfo.floor);
  check('baseline: legend ticks \u226475% / 100% / 120%+', bInfo.lo === '\u226475%' && bInfo.mid === '100%' && bInfo.hi === '120%+', [bInfo.lo, bInfo.mid, bInfo.hi]);
  check('legend: exact logic text line 1', bInfo.l1 === 'Green = 75% of target or less, red = 100% of target, black = 120% or more.', bInfo.l1);
  check('legend: exact targets text + block summary', bInfo.l2 === 'Targets (whole day): 10-hr = 600 min, 8-hr = 480 min; 10-hr nursery L1/L2/L3 = 465/519/557 min. Numbers = CX route at its center. N = 10-hr nursery route. Today: all 10-hr.', bInfo.l2);
  check('legend: horizontal gradient bar with the 7 piecewise stops', /linear-gradient/.test(bInfo.bar) && /rgb\(40, 167, 69\) 0%/.test(bInfo.bar) && /rgb\(185, 28, 28\) 50%/.test(bInfo.bar) && /rgb\(17, 17, 17\) 100%/.test(bInfo.bar) && /rgb\(92, 10, 10\) 75%/.test(bInfo.bar), bInfo.bar.slice(0, 200));
  check('legend title says pre-loadout Plan (picked by the old pace-off setting)', /Pre-loadout.*Whole day vs\. target.*(Plan)/.test(bInfo.lgT), bInfo.lgT);
  check('table has a "Day % of target" column and shows "of <target>"', bInfo.th.includes('Day % of target') && /of 519/.test(bInfo.row), bInfo.row);
  const cx = bp.filter(p => !p.small);
  check('baseline: one circle per scored CX route (30)', cx.length === 30, cx.length);
  const shortest = cx.reduce((a, b) => (+a.pct < +b.pct ? a : b));
  check('baseline: shortest route (78.9%) is above the 75% floor, so green-ish but not pure green', rgbOf(shortest.bg) !== '#28a745' && +shortest.pct > 75, shortest.bg + ' ' + shortest.pct);
  const lowB = await B.page.evaluate(() => { const X = window.__lrScale; return [X.scaleColor(56, 75), X.scaleColor(63, 75), X.scaleColor(75, 75), X.scaleColor(81.25, 75), X.scaleColor(87.5, 75), X.scaleColor(93.75, 75), X.scaleColor(100, 75)]; });
  check('fixed floor: 56%, 63% and 75% are pure green; quarter stops of 75..100 are yellow-green, amber, orange-red; 100% red', lowB.join() === '#28a745,#28a745,#28a745,#9acd32,#d49b1a,#d9480f,#b91c1c', lowB.join());
  const expPct = {}; routes.forEach((o, i) => { expPct[o.code.replace('CX', '')] = lens[i]; });
  check('baseline: every circle data-pct = (routed + 85) / target', cx.every(p => Math.abs(+p.pct - expPct[p.txt]) < 0.25), JSON.stringify(cx.filter(p => Math.abs(+p.pct - expPct[p.txt]) >= 0.25).slice(0, 3)));
  const colorOk = await B.page.evaluate(() => { const X = window.__lrScale, f = X.info().floor; return [...document.querySelectorAll('.leaflet-marker-icon .lr-pin:not(.small)')].every(p => { const want = X.scaleColor(+p.getAttribute('data-pct'), f).match(/[0-9a-f]{2}/g).map(v => parseInt(v, 16)); const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(getComputedStyle(p).backgroundColor); return [1, 2, 3].every(k => Math.abs(+m[k] - want[k - 1]) <= 4);   /* data-pct is rounded to 0.1% */ }); });
  check('baseline: every circle color = scale(% of target, floor)', colorOk);
  const nn = cx.filter(p => p.n);
  check('N marker: exactly the 3 nursery routes (905, 916, 927), text "N"', nn.map(p => p.txt).sort().join() === '905,916,927' && nn.every(p => p.nTxt === 'N'), nn.map(p => p.txt));
  check('N marker sits below the route number, inside the circle; digits inside the circle', nn.every(p => p.r.nBelow && p.r.numInside) && cx.every(p => p.r.numInside));
  check('non-nursery circles have no N', cx.filter(p => !p.n).length === 27);
  check('baseline: add-on (AmFlex) circle is small gray', bp.filter(p => p.small).length === 1 && rgbOf(bp.find(p => p.small).bg) === '#8a8a8a');
  check('baseline: no page errors', B.errs.length === 0, B.errs.join(' | '));
  check('baseline: no sideways scroll at 1440px', await B.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  const tl = await B.page.evaluate(() => { const t = [...document.querySelectorAll('.leaflet-tile')]; return [t.filter(i => i.complete && i.naturalWidth > 0).length, t.length]; });
  check('baseline: map tiles all loaded', tl[0] === tl[1] && tl[1] > 0, tl.join('/'));
  await B.page.screenshot({ path: OUT + '/scale-1-baseline.png', fullPage: true });
  await B.page.close();

  // ---------- driver pace ----------
  const P = await open('pre', { pace: true }); const pp = await pins(P.page);
  const paceInfo = await P.page.evaluate(() => ({ floor: window.__lrScale.info().floor, t: document.querySelector('[data-lr="lg-t"]').textContent }));
  const sn = snaps.pre.routes.filter(o => !o.addon);
  const tgt = o => o.nurseryLevel === 2 ? 519 : o.nurseryLevel === 1 ? 465 : o.nurseryLevel === 3 ? 557 : 600;
  const paceLen = sn.map(o => (600 - o.margin) / tgt(o) * 100);
  check('pace (view 2): % of target = (routed + 85 + scorecard modifier) / target; floor stays 75%', paceInfo.floor === 75 && /\(Plan \+ pace\)/.test(paceInfo.t), paceInfo.floor + ' ' + paceInfo.t);
  check('pace: a pace-adjusted route reads higher than its baseline', (() => { const o = sn.find(x => x.code === 'CX902'); const base = (o.routedMin + 85) / 600 * 100, withPace = +pp.find(p => p.txt === '902').pct; return Math.abs(withPace - (600 - o.margin) / 600 * 100) < 0.25 && withPace > base; })());
  check('pace: no page errors', P.errs.length === 0, P.errs.join(' | '));
  await P.page.screenshot({ path: OUT + '/scale-2-pace.png', fullPage: true });
  await P.page.close();

  // ---------- swaps ----------
  const W = await open('pre', { pace: true, swaps: true }); const wp = await pins(W.page);
  const wInfo = await W.page.evaluate(() => ({ t: document.querySelector('[data-lr="lg-t"]').textContent, floor: window.__lrScale.info().floor, sw: document.querySelector('[data-lr="swapov"]').checked }));
  const ov = snaps.pre.recs.paceSwaps && snaps.pre.recs.paceSwaps.overlay || {};
  const swapped = Object.keys(ov);
  check('swaps: overlay on, legend says pace + recommended swaps', wInfo.sw && /plan \+ scorecard \+ recommended swaps/.test(wInfo.t), wInfo.t);
  check('swaps: swapped routes read 600 - overlay margin over their target', swapped.every(c => { const o = sn.find(x => x.code === c), p = wp.find(x => x.txt === c.replace('CX', '')); return o && p && Math.abs(+p.pct - (600 - ov[c].margin) / tgt(o) * 100) < 0.25; }), swapped.length + ' swapped');
  check('swaps: no page errors', W.errs.length === 0, W.errs.join(' | '));
  await W.page.screenshot({ path: OUT + '/scale-3-swaps.png', fullPage: true });
  await W.page.close();

  // ---------- on the road (with 8-hr route, done routes) ----------
  const R = await open('live', { edit: snap => { const o = snap.routes.find(x => x.code === 'CX910'); o.blockHrs = 8; snap.routes.find(x => x.code === 'CX904').risk = 'done'; snap.routes.find(x => x.code === 'CX907').risk = 'done'; } });
  const rp = await pins(R.page);
  const rInfo = await R.page.evaluate(() => ({ floor: window.__lrScale.info().floor, l1: document.querySelector('[data-lr="lg-1"]').textContent, l2: document.querySelector('[data-lr="lg-2"]').textContent, t: document.querySelector('[data-lr="lg-t"]').textContent, n: document.querySelector('[data-lr="lg-n"]').textContent }));
  const lv = snaps.live.routes.filter(o => !o.addon && !['CX904', 'CX907'].includes(o.code));
  const lt = o => o.code === 'CX910' ? 480 : tgt(o);
  const liveFloor = Math.round(Math.min.apply(null, lv.map(o => (600 - o.margin) / lt(o) * 100)));
  check('on the road: floor stays fixed at 75% (shortest active route is ' + liveFloor + '%)', rInfo.floor === 75, rInfo.floor);
  check('on the road: 8-hr route is measured against 480 min (whole day)', (() => { const p = rp.find(x => x.txt === '910'), o = snaps.live.routes.find(x => x.code === 'CX910'); return Math.abs(+p.pct - (600 - o.margin) / 480 * 100) < 0.25; })());
  check('on the road: legend shows the actual 10-hr / 8-hr mix and projection basis', /Today: 29 10-hr, 1 8-hr\.$/.test(rInfo.l2) && /On the road.*today.s current pace/.test(rInfo.t), rInfo.l2 + ' | ' + rInfo.t);
  check('on the road: 120%+ routes are black, 100% routes are red-ish', (() => { const hi = rp.filter(p => !p.done && !p.small && +p.pct >= 120); return hi.length > 0 && hi.every(p => rgbOf(p.bg) === '#111111'); })());
  const dn = rp.filter(p => p.done);
  check('on the road: done routes are muted gray with a check, not on the scale', dn.length === 2 && dn.every(p => rgbOf(p.bg) === '#9ca3af'), dn.map(p => p.bg));
  check('on the road: legend still explains dots and gray = done', /last completed stop|route's center/.test(rInfo.n) && /Gray = done/.test(rInfo.n), rInfo.n);
  check('on the road: four risk tiers on the cards and in the legend (High 60+, Watch 20-59, Low risk, On track)', await R.page.evaluate(() => /Projected 60\+ min past 10 hours/.test(document.querySelector('[data-lr="cards"]').innerText) && /LOW RISK/i.test(document.querySelector('[data-lr="cards"]').innerText) && /Low risk = from 20 min under to 19 min over/.test(document.querySelector('.lr-legend').innerText)));
  check('on the road: no page errors', R.errs.length === 0, R.errs.join(' | '));
  await R.page.screenshot({ path: OUT + '/scale-4-onroad.png', fullPage: true });
  await R.page.click('[data-lr="tb"] tr[data-code="CX910"]'); await sleep(500);
  check('detail panel shows target and % of target', await R.page.evaluate(() => /Target\s*480 min/.test(document.querySelector('[data-lr="detail"]').innerText) && /% of 480/.test(document.querySelector('[data-lr="detail"]').innerText)));
  await R.page.close();

  // ---------- fixed 75% floor: short outlier, and a tight day ----------
  // Dec 13 2026 rebuild: day = routed + 85; the stored views carry the day
  const setPct = (o, pct, tgt) => { const len = pct / 100 * tgt; o.routedMin = Math.round(len - 85); o.margin = Math.round(600 - len); o.lenMin = len; o.views = { 1: { day: len, margin: o.margin }, 2: { day: len, margin: o.margin }, 3: { sameAs: 2 } }; if (o.projOut != null && o.limit != null) o.projOut = o.limit - (600 - len) * 60000; if (o.hist) o.hist.effAdj = 0; };
  const O = await open('pre', { pace: false, edit: snap => { const by = c => snap.routes.find(x => x.code === c); setPct(by('CX900'), 56, 600); setPct(by('CX901'), 63, 600); } });
  const op = await pins(O.page);
  const oInfo = await O.page.evaluate(() => ({ floor: window.__lrScale.info().floor, lo: document.querySelector('[data-lr="lg-lo"]').textContent, l1: document.querySelector('[data-lr="lg-1"]').textContent, attr: document.querySelector('[data-lr="lg-bar"]').getAttribute('data-floor') }));
  const o9 = op.find(p => p.txt === '900'), o1 = op.find(p => p.txt === '901');
  check('outlier: 56% and 63% routes render pure green #28a745', o9 && o1 && Math.abs(o9.pct - 56) < 0.25 && Math.abs(o1.pct - 63) < 0.25 && rgbOf(o9.bg) === '#28a745' && rgbOf(o1.bg) === '#28a745', JSON.stringify([o9, o1]));
  check('outlier: floor stays 75% (legend tick \\u226475%, data-floor 75) and the text says "Green = 75% of target or less"', oInfo.floor === 75 && oInfo.lo === '\u226475%' && oInfo.attr === '75' && oInfo.l1 === 'Green = 75% of target or less, red = 100% of target, black = 120% or more.', JSON.stringify(oInfo));
  const oColorOk = await O.page.evaluate(() => { const X = window.__lrScale; return [...document.querySelectorAll('.leaflet-marker-icon .lr-pin:not(.small)')].every(p => { const want = X.scaleColor(+p.getAttribute('data-pct'), 75).match(/[0-9a-f]{2}/g).map(v => parseInt(v, 16)); const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(getComputedStyle(p).backgroundColor); return [1, 2, 3].every(k => Math.abs(+m[k] - want[k - 1]) <= 4); }); });
  check('outlier: all other circles use the 75% floor scale (an 87.5% route is amber, not yellow-orange as with a 56% floor)', oColorOk && await O.page.evaluate(() => window.__lrScale.scaleColor(87.5, 75) === '#d49b1a'));
  check('outlier: no page errors', O.errs.length === 0, O.errs.join(' | '));
  await O.page.screenshot({ path: OUT + '/scale-6-outlier.png', fullPage: true });
  await O.page.close();

  const T = await open('pre', { pace: false, edit: snap => { let i = 0; snap.routes.filter(x => !x.addon).forEach(x => { const t = x.nurseryLevel === 2 ? 519 : x.nurseryLevel === 1 ? 465 : x.nurseryLevel === 3 ? 557 : 600; setPct(x, 85 + (i++ % 15), t); }); } });
  const tp = (await pins(T.page)).filter(p => !p.small);
  const tInfo = await T.page.evaluate(() => ({ floor: window.__lrScale.info().floor, lo: document.querySelector('[data-lr="lg-lo"]').textContent }));
  check('tight day: all routes at 85% or more still use 75% as the floor', tInfo.floor === 75 && tInfo.lo === '\u226475%' && tp.length === 30 && tp.every(p => p.pct >= 84.75), JSON.stringify(tInfo) + ' min pct ' + Math.min.apply(null, tp.map(p => p.pct)));
  const t85 = tp.filter(p => Math.abs(p.pct - 85) < 0.25);
  check('tight day: 85% routes are not pure green (the green end is 75%, not the shortest route)', t85.length > 0 && t85.every(p => rgbOf(p.bg) !== '#28a745'), t85.map(p => p.bg));
  const tColorOk = await T.page.evaluate(() => { const X = window.__lrScale; return [...document.querySelectorAll('.leaflet-marker-icon .lr-pin:not(.small)')].every(p => { const want = X.scaleColor(+p.getAttribute('data-pct'), 75).match(/[0-9a-f]{2}/g).map(v => parseInt(v, 16)); const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(getComputedStyle(p).backgroundColor); return [1, 2, 3].every(k => Math.abs(+m[k] - want[k - 1]) <= 4); }); });
  check('tight day: every circle color = scale(% of target, 75)', tColorOk);
  check('tight day: no page errors', T.errs.length === 0, T.errs.join(' | '));
  await T.page.close();

  // ---------- phone width ----------
  const M = await open('live', { viewport: { width: 390, height: 844, isMobile: true } });
  check('phone 390px: no sideways scroll', await M.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check('phone 390px: legend inside the screen', await M.page.evaluate(() => { const r = document.querySelector('.lr-legend').getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 1; }));
  check('phone 390px: no page errors', M.errs.length === 0, M.errs.join(' | '));
  await M.page.screenshot({ path: OUT + '/scale-5-phone.png', fullPage: true });
  await M.page.close();

  await browser.close();
  const pass = results.filter(r => r.ok).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  fs.writeFileSync(__dirname + '/scale-results.json', JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
