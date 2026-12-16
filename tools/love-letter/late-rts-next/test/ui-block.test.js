// Headless Chrome test: existing Operations Center block + Morning Count + DVIC + Late RTS blocks on one page.
// EXAMPLE DATA ONLY ("Sample Driver <Word>", CX9xx codes). The link-shared sheet and Google Form are in-memory fakes.
// Every other outside request is blocked except Leaflet (served from test/vendor) and OpenStreetMap tiles for screenshots.
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const { makeSheet } = require('./sheet-harness.js');
const Store = require('../pipeline/sheet-store.js');
const F = require('./fixtures.js');
const OUT = process.env.LR_OUT || path.join(__dirname, 'screenshots'); fs.mkdirSync(OUT, { recursive: true });
const sheet = makeSheet(); sheet.linkForm();
const FORM_URL = 'https://docs.google.com/forms/d/e/TEST_LATE_RTS_FORM/formResponse';
const LIVE_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSeIeeHbMcmjc2lhjxXbq2MyFAUyp0jqce4I_hfysEZomhgomQ/formResponse';
const existing = fs.readFileSync('/workspace/ops-center-backup/operations-center-codeblock.html', 'utf8');
const mc = fs.readFileSync('/workspace/ops-center-build/morning-count-codeblock.html', 'utf8');
const dv = fs.readFileSync('/workspace/ops-center-build/dvic/dvic-codeblock.html', 'utf8');
const lrRaw = fs.readFileSync(path.join(__dirname, process.env.LR_BLOCK || '../late-rts-codeblock.html'), 'utf8');
if (!lrRaw.includes("var SHEET_ID = '" + Store.SHEET_ID + "'")) throw new Error('data sheet id in block differs from the created sheet');
let lr = lrRaw;
if (/var REQ_SHEET_ID = '/.test(lrRaw)) {
  if (!lrRaw.includes("var REQ_SHEET_ID = '" + Store.REQ_SHEET_ID + "'")) throw new Error('requests sheet id in block differs from the created sheet');
  if (!lrRaw.includes(LIVE_FORM)) throw new Error('live Form URL missing from the block');
  const entryObj = "{ " + Object.keys(sheet.ENTRY_IDS).map(k => k + ": '" + sheet.ENTRY_IDS[k] + "'").join(', ') + " }";
  lr = lrRaw.replace(LIVE_FORM, FORM_URL).replace(/var ENTRY = \{[^}]*\};/, 'var ENTRY = ' + entryObj + ';');
  if (lr === lrRaw || lr.includes(LIVE_FORM) || lr.includes('1354800079')) throw new Error('failed to swap the live Form out of the test page');
}
const lrNoSheet = lr.replace(/var SHEET_ID = '[^']*';/, "var SHEET_ID = '';");
const BANNER = '<div style="position:sticky;top:0;z-index:99999;background:#111;color:#FFD400;font:800 14px Arial;padding:6px 12px;text-align:center">EXAMPLE DATA: made-up drivers and routes for review, not real BRDZ data</div>';
const wrap = (blocks, banner) => `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body>${banner ? BANNER : ''}<div class="page-section"><div class="content-wrapper"><div class="sqs-row"><div class="sqs-col-12">${blocks.map(b => `<div class="sqs-block-code">${b}</div>`).join('')}</div></div></div></div></body></html>`;
const pages = { '/': wrap([existing, mc, dv, lr], true), '/solo-unconfigured': wrap([lrNoSheet]), '/solo': wrap([lr], true) };
const MC_HDR = 'date,update_time_local,update_type,routes,drivers,bud,lead_da,training,van_maintenance,reductions,notes';
const LEAF_JS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.js')), LEAF_CSS = fs.readFileSync(path.join(__dirname, 'vendor/leaflet.css'));

const today = tz => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const d5 = today('America/New_York'), d4 = today('America/Chicago');
const pre5 = F.snap('DII5', 'pre'), live5 = F.snap('DII5', 'live'), pre4 = F.snap('DII4', 'pre');
pre5.date = live5.date = d5; pre4.date = d4;
// an XSS-looking EXAMPLE name, to prove names are shown as text
pre5.routes[0].driver = live5.routes[0].driver = '<img src=x onerror=window.__xss=1> Sample';
sheet.writeSnap(pre4);

const state = { fail: false, hits: [], blocked: [], tiles: 0, liveFormHits: 0 };
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' :: ' + extra : '')); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.setRequestInterception(true);
  const handler = req => {
    const full = req.url(), u = full.split('#')[0], o = new URL(u);
    if (o.host === 'test.local') { const b = pages[o.pathname]; return b ? req.respond({ status: 200, contentType: 'text/html', body: b }) : req.abort(); }
    const cors = { 'access-control-allow-origin': '*' };
    if (u.includes('1FAIpQLSeIeeHbMcmjc2lhjxXbq2MyFAUyp0jqce4I_hfysEZomhgomQ') || u.split('?')[0] === LIVE_FORM) {
      state.liveFormHits++; return req.abort();   // never POST to the live Form in tests
    }
    if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.REQ_SHEET_ID + '/gviz/')) {
      const tab = o.searchParams.get('sheet') || 'Requests'; state.hits.push('GET ' + tab + '@req');
      if (state.fail) return req.respond({ status: 500, headers: cors, body: 'x' });
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: sheet.gviz(tab) });
    }
    if (u.startsWith('https://docs.google.com/spreadsheets/d/' + Store.SHEET_ID + '/gviz/')) {
      const tab = o.searchParams.get('sheet'); state.hits.push('GET ' + tab);
      if (tab === 'Requests') state.hits.push('GET Requests@data-WRONG');
      if (state.fail) return req.respond({ status: 500, headers: cors, body: 'x' });
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: sheet.gviz(tab) });
    }
    if (u === FORM_URL) {
      state.hits.push(req.method() + ' form');
      if (req.method() !== 'POST') return req.abort();
      sheet.formPost(req.postData() || ''); return req.respond({ status: 200, headers: cors, contentType: 'text/html', body: 'ok' });
    }
    if (u === 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js') return req.respond({ status: 200, contentType: 'application/javascript', body: LEAF_JS });
    if (u === 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css') return req.respond({ status: 200, contentType: 'text/css', body: LEAF_CSS });
    if (/^https:\/\/[abc]\.tile\.openstreetmap\.org\//.test(u)) { state.tiles++; return req.continue(); }
    if (u.includes('docs.google.com/spreadsheets/') && u.includes('/gviz/')) return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: MC_HDR + '\n' });
    if (u.startsWith('data:')) return req.continue();
    state.blocked.push(o.origin + o.pathname); req.abort();      // query strings dropped: they can carry other blocks' keys
  };
  page.on('request', handler);
  page.on('dialog', d => d.accept('Sample Dispatcher'));
  const errs = []; page.on('pageerror', e => { errs.push(String(e)); if (process.env.LR_DEBUG) console.log('PAGEERROR', (e.stack || String(e)).slice(0, 600)); });
  const vis = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }).catch(() => false);
  const txt = sel => page.$eval(sel, e => e.innerText).catch(() => null);
  const go = async h => { await page.evaluate(x => { location.hash = x; }, h); await sleep(900); };
  const shot = async name => { await sleep(1500); await page.screenshot({ path: OUT + '/' + name, fullPage: true }); };

  await page.goto('http://test.local/#/', { waitUntil: 'load' }); await sleep(1200);
  check('home: Late RTS hidden', !(await vis('#lr-root [data-lr="report"]')) && !(await vis('a.lr-tile')));
  await go('#/dispatch');
  check('dispatch: Late RTS tile visible', await vis('a.lr-tile'));
  check('dispatch: tile sits in the same grid as the Morning Count + DVIC tiles', await page.$eval('a.lr-tile', a => { const g = a.parentNode; return !!g.querySelector('a.mc-tile') && !!g.querySelector('a.dv-tile'); }));
  check('dispatch: order Morning Count, DVIC, Late RTS, then More tools (if present)', await page.$eval('a.lr-tile', a => { const k = [...a.parentNode.children].map(n => n.matches('a.mc-tile') ? 'mc' : n.matches('a.dv-tile') ? 'dv' : n.matches('a.lr-tile') ? 'lr' : 'other'); const i = k.indexOf('lr'); return k.indexOf('mc') < i && k.indexOf('dv') < i && k.slice(i + 1).every(x => x === 'other'); }));
  const sz = await page.evaluate(() => { const a = document.querySelector('a.mc-tile').getBoundingClientRect(), b = document.querySelector('a.lr-tile').getBoundingClientRect(); return Math.abs(a.width - b.width) < 2 && Math.abs(a.height - b.height) < 2; });
  check('dispatch: same tile size as Morning Count', sz);
  check('dispatch: existing Dispatch page still visible', await vis('#brdz-dash [data-view="dept"]'));
  await shot('01-dispatch-tiles.png');
  await go('#/planning');
  check('planning: Late RTS hidden', !(await vis('a.lr-tile')) && !(await vis('#lr-root [data-lr="report"]')));

  // DII4 (existing block default): pre only, Amazon-plan clock-ins, "not available yet" note
  await go('#/dispatch'); await page.click('a.lr-tile'); await sleep(2500);
  check('tile -> #/dispatch/late-rts', (await page.evaluate(() => location.hash)) === '#/dispatch/late-rts');
  check('report visible; existing body, Morning Count, DVIC hidden', await vis('#lr-root [data-lr="report"]') && !(await vis('#brdz-dash [data-view="dept"]')) && !(await vis('#mc-root [data-mc="report"]')) && !(await vis('#dv-root [data-dv="report"]')));
  check('existing header toggle still visible', await vis('#brdz-dash .bd-toggle'));
  check('title DII4', (await txt('[data-lr="st"]')) === 'DII4');
  if (process.env.LR_DUMP) { console.log('STATUS:', await txt('[data-lr="status"]'), '| MSG:', await txt('[data-lr="msg"]'), '| data hidden:', await page.$eval('[data-lr="data"]', e => e.hidden), '| err:', await page.evaluate(() => window.__lrErr)); }
  check('DII4: no sign-out sheet notes (clock-in is Cortex departure - 40); foot says so', !/sign-out|stand-up|aren't available yet/.test((await txt('[data-lr="notes"]') || '').replace(/Showing View[^\n]*/g, '')) && /Cortex planned departure . 40 min/.test(await txt('[data-lr="foot"]') || ''));
  check('DII4: times shown in CT', /CT/.test(await txt('[data-lr="foot"]') || '') && /11:25 AM/.test(await txt('[data-lr="tb"]') || ''));
  check('DII4: pre-loadout chosen (no on-road data)', await page.$eval('[data-lr="mode"] [data-mode="pre"]', b => b.getAttribute('aria-pressed') === 'true'));
  check('DII4: table rows have no * clock-in marker (all clock-ins are Cortex departure - 40)', !/\*/.test(await txt('[data-lr="tb"]') || '') && (await page.$$eval('[data-lr="tb"] tr', r => r.length)) === 16);
  check('DII4: map drew route dots', (await page.$$('.leaflet-marker-icon .lr-pin')).length >= 16);
  check('reads are gviz GETs (no preflight)', state.hits.length && state.hits.every(h => h.startsWith('GET ')), state.hits.slice(0,8).join(','));
  await shot('02-dii4-pre-loadout.png');
  await page.click('[data-lr="mode"] [data-mode="live"]'); await sleep(500);
  check('DII4 on-road empty message', /No on-the-road data yet today/.test(await txt('[data-lr="msg"]') || ''));

  // DII5 via existing toggle: pre
  sheet.writeSnap(pre5);
  await page.click('#brdz-dash .bd-station[data-station="DII5"]'); await sleep(2500);
  check('title follows toggle to DII5', (await txt('[data-lr="st"]')) === 'DII5');
  check('DII5: no sign-out warning', !/aren't available yet/.test(await txt('[data-lr="notes"]') || ''));
  const cards = await txt('[data-lr="cards"]') || '';
  check('DII5 pre: KPI cards show sample counts', cards.includes('30') && new RegExp('High risk\\s*' + pre5.summary.high).test(cards.replace(/\n/g, ' ').replace(/HIGH RISK/i, 'High risk')), cards.replace(/\n/g, ' | '));
  const recs = await txt('[data-lr="recs"]') || '';
  check('DII5 pre: sweeper areas named by town (same areas as the pipeline)', recs.includes('Sweeper areas') && recs.includes('SWEEPER') && recs.includes(pre5.recs.areas[0].area) && recs.includes('Dispatch decides how many sweepers to send.'));
  check('DII5 pre: swaps section tagged SWAP, sweeper rows and swap rows styled apart', recs.includes('SWAP') && (await page.$$('[data-lr="recs"] .lr-rec[data-kind="swap"] .lr-badge.swap')).length === pre5.recs.swaps.length && (await page.$$('[data-lr="recs"] .lr-rec[data-kind="sweeper"] .lr-badge.sweep')).length === pre5.recs.areas.length);
  check('DII5 pre: card = Avg non-nursery route length / Amazon routed minutes', /Avg non-nursery route length/i.test(cards) && /Amazon routed minutes/.test(cards));
  check('DII5 pre: swap ideas listed', recs.includes(pre5.recs.swaps[0].text));
  check('DII5 pre: zone circle + badge drawn', (await page.$$('.lr-zb')).length === pre5.zones.length && (await page.$$('path.leaflet-interactive, svg path')).length >= 1);
  check('driver names shown as text (no HTML injection)', (await page.evaluate(() => window.__xss)) === undefined && /<img src=x/.test(await txt('[data-lr="tb"]') || ''));
  check('route codes and full driver names in the list', /CX925/.test(await txt('[data-lr="tb"]')) && /Sample Driver Zulu/.test(await txt('[data-lr="tb"]')));
  check('high-risk rows listed first', await page.$eval('[data-lr="tb"] tr', r => /High/.test(r.innerText)));
  await shot('03-dii5-pre-loadout.png');
  await shot('08-dii5-pre-sweeper-areas-EXAMPLE.png');

  // pre-loadout Update (Dec 13 2026): the button is there in pre-loadout too and files mode=pre
  check('pre-loadout: Update button shown (renamed from Refresh)', await vis('[data-lr="refresh"]') && (await txt('[data-lr="refresh"]')) === 'Update');
  {
    const etM = (() => { const x = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()); return +x.find(p => p.type === 'hour').value * 60 + +x.find(p => p.type === 'minute').value; })();
    await page.click('[data-lr="refresh"]'); await sleep(4000);
    if (etM >= 7 * 60 + 30 && etM <= 14 * 60) {
      check('pre-loadout Update files a Form request with mode=pre', sheet.objects('Requests').some(r => r.type === 'refresh' && r.station === 'DII5' && r.mode === 'pre'));
      check('pre-loadout Update pending note shown', /Update requested at/.test(await txt('[data-lr="notes"]') || '') || /Update requested at/.test(await txt('[data-lr="status"]') || ''));
    } else check('pre-loadout Update outside 7:30 AM-2:00 PM: refused in the page, nothing filed', /Update works from 7:30 AM to 2:00 PM/.test(await txt('[data-lr="status"]') || '') && !sheet.objects('Requests').some(r => r.type === 'refresh' && r.mode === 'pre'));
  }

  // detail + shared status
  await page.click('[data-lr="tb"] tr[data-code="CX925"]'); await sleep(600);
  check('detail panel shows route, clock-in source, 10-hour limit', /CX925/.test(await txt('[data-lr="detail"]')) && /Cortex planned departure/.test(await txt('[data-lr="detail"]')) && /10-hour limit/i.test(await txt('[data-lr="detail"]')));
  // (dispatch status buttons were removed from the page Dec 2026: no status/rescuer controls to test)
  await shot('04-dii5-detail-shared-status.png');

  // on the road
  sheet.writeSnap(live5);
  await page.reload({ waitUntil: 'load' }); await sleep(3000);
  check('reload: stays on DII5 + Late RTS', (await txt('[data-lr="st"]')) === 'DII5' && await vis('#lr-root [data-lr="report"]'));
  check('on-road view chosen automatically once live data exists', await page.$eval('[data-lr="mode"] [data-mode="live"]', b => b.getAttribute('aria-pressed') === 'true'));
  check('on-road: pace card', /Pace vs plan/i.test(await txt('[data-lr="cards"]')));
  check('on-road: rescue ideas', /Rescue ideas/.test(await txt('[data-lr="recs"]')) && (await txt('[data-lr="recs"]')).includes(live5.recs.rescues[0].route));
  check('on-road: stalled van in "Problems coming up"', /CX908[\s\S]*No stop completed in \d+ min/.test(await txt('[data-lr="alerts"]') || ''));
  check('on-road: legend says last completed stop', /last completed stop/.test(await txt('#lr-root .lr-legend')));
  await shot('05-dii5-on-the-road.png');

  // on-road Update (was Refresh)
  check('on-road: button reads Update', (await txt('[data-lr="refresh"]')) === 'Update');
  await page.click('[data-lr="refresh"]'); await sleep(4000);
  const etMin = (() => { const x = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()); return +x.find(p => p.type === 'hour').value * 60 + +x.find(p => p.type === 'minute').value; })();
  if (etMin >= 12 * 60 + 15 && etMin <= 22 * 60 + 30) {   // on-road Update works 12:15 PM to 10:30 PM ET: assert the real request path
    check('Update files a Form request for this station + view', sheet.objects('Requests').some(r => r.type === 'refresh' && r.station === 'DII5' && r.mode === 'live'));
    check('Update pending note shown', /Update requested/.test(await txt('[data-lr="notes"]') || ''));
  } else {                                                  // outside those hours the page must refuse and file nothing for live
    check('on-road Update outside on-road hours: refused in the page, nothing filed', /On-the-road Update works from 12:15 PM to 10:30 PM ET/.test(await txt('[data-lr="status"]') || '') && !sheet.objects('Requests').some(r => r.type === 'refresh' && r.mode === 'live'));
  }

  // failed pull keeps last good map
  sheet.writeSnap({ station: 'DII5', date: d5, mode: 'live', status: 'failed', reason: 'Cortex showed a sign-in page', pulledAt: Date.now() });
  await page.reload({ waitUntil: 'load' }); await sleep(3000);
  check('failed pull: banner + last good data still shown', /failed \(Cortex showed a sign-in page\)/.test(await txt('[data-lr="notes"]') || '') && await vis('[data-lr="data"]'));
  // store unreachable
  state.fail = true; await page.click('[data-lr="mode"] [data-mode="pre"]'); await page.evaluate(() => { location.hash = '#/dispatch'; }); await sleep(300); await page.evaluate(() => { location.hash = '#/dispatch/late-rts'; }); await sleep(2500);
  check('store unreachable: clear error, no crash', /Could not/.test((await txt('[data-lr="status"]') || '') + (await txt('[data-lr="msg"]') || '')));
  state.fail = false;
  check('no page errors', errs.length === 0, errs.join(' | '));
  // the existing Operations Center block calls its own Apps Script (blocked here); anything else is unexpected
  const unexpected = state.blocked.filter(u => !/squarespace|typekit|fonts\.g/.test(u) && !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(u));
  check('no unexpected outside requests (Late RTS calls only its own store)', unexpected.length === 0, unexpected.slice(0, 5).map(u => u.replace(/\/s\/[^/]+\//, '/s/<id>/')).join(', '));
  check('no Apps Script or key values in the page text', !(await page.evaluate(() => document.body.innerText)).includes('script.google.com') && !(await page.evaluate(() => document.body.innerText)).includes(FORM_URL));
  check('never requested the live Form', state.liveFormHits === 0);
  check('Requests were read from the requests sheet, not the data sheet', state.hits.some(h => h === 'GET Requests@req') && !state.hits.includes('GET Requests@data-WRONG'), state.hits.filter(h => /Requests/.test(h)).join(','));

  // phone width
  await page.setViewport({ width: 390, height: 844, isMobile: true }); await page.reload({ waitUntil: 'load' }); await sleep(3000);
  check('phone: no sideways scroll on the page', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await shot('06-phone-on-the-road.png');

  // standalone + unconfigured
  const p2 = await browser.newPage(); await p2.setRequestInterception(true); p2.on('request', handler);
  await p2.goto('http://test.local/solo-unconfigured#/dispatch/late-rts', { waitUntil: 'load' }); await sleep(6000);
  check('standalone: own station toggle', await p2.$eval('[data-lr="own"]', e => !e.hidden));
  check('unconfigured: "isn\'t connected yet" message, no requests', /isn't connected yet/.test(await p2.$eval('[data-lr="msg"]', e => e.innerText)));
  await p2.screenshot({ path: OUT + '/07-not-connected.png', fullPage: true });
  await p2.goto('http://test.local/solo#/dispatch', { waitUntil: 'load' }); await sleep(6000);
  check('standalone: own tile shown on #/dispatch when Morning Count block absent', await p2.$eval('a.lr-tile', a => { const r = a.getBoundingClientRect(); return r.width > 0; }));

  await browser.close();
  console.log('tiles loaded from OSM:', state.tiles);
  const pass = results.filter(r => r.ok).length;
  console.log(`\n${pass}/${results.length} passed`);
  fs.writeFileSync(__dirname + '/ui-results.json', JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
