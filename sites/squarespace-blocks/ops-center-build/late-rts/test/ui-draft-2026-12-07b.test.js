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
  check('DII4: sign-out sheet used; bad sheet time called out', !/aren't available yet/.test(await txt('[data-lr="notes"]') || '') && /CX906 11:40 PM/.test(await txt('[data-lr="notes"]') || ''));
  check('DII4: times shown in CT', /CT/.test(await txt('[data-lr="foot"]') || '') && /11:40 AM/.test(await txt('[data-lr="tb"]') || ''));
  check('DII4: pre-loadout chosen (no on-road data)', await page.$eval('[data-lr="mode"] [data-mode="pre"]', b => b.getAttribute('aria-pressed') === 'true'));
  check('DII4: table rows with clock-in marked * (Amazon plan)', /\*/.test(await txt('[data-lr="tb"]') || '') && (await page.$$eval('[data-lr="tb"] tr', r => r.length)) === 16);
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
  check('DII5 pre: possible sweeper areas named by town', recs.includes('Possible sweeper areas') && recs.includes(pre5.recs.areas[0].area) && recs.includes('Dispatch decides how many sweepers to send.'));
  check('DII5 pre: swap ideas listed', recs.includes(pre5.recs.swaps[0].text));
  check('DII5 pre: zone circle + badge drawn', (await page.$$('.lr-zb')).length === pre5.zones.length && (await page.$$('path.leaflet-interactive, svg path')).length >= 1);
  check('driver names shown as text (no HTML injection)', (await page.evaluate(() => window.__xss)) === undefined && /<img src=x/.test(await txt('[data-lr="tb"]') || ''));
  check('route codes and full driver names in the list', /CX925/.test(await txt('[data-lr="tb"]')) && /Sample Driver Zulu/.test(await txt('[data-lr="tb"]')));
  check('high-risk rows listed first', await page.$eval('[data-lr="tb"] tr', r => /High/.test(r.innerText)));
  await shot('03-dii5-pre-loadout.png');
  await shot('08-dii5-pre-sweeper-areas-EXAMPLE.png');

  // detail (draft: no dispatch status controls)
  await page.click('[data-lr="tb"] tr[data-code="CX925"]'); await sleep(600);
  check('detail panel shows route, clock-in source, 10-hour limit', /CX925/.test(await txt('[data-lr="detail"]')) && /stand-up/.test(await txt('[data-lr="detail"]')) && /10-hour limit/i.test(await txt('[data-lr="detail"]')));
  const det = await txt('[data-lr="detail"]') || '';
  check('draft: no dispatch status controls in the detail panel (Watching / Rescue assigned / OK)', (await page.$$('[data-lr="detail"] .lr-sbtns button, [data-lr="detail"] input')).length === 0 && !/DISPATCH STATUS|Watching|Rescue assigned/i.test(det));
  check('draft: no "Dispatch" column and no "Handled by dispatch" card', !/Dispatch/i.test(await txt('[data-lr="th"]') || '') && !/Handled by dispatch/i.test(await txt('[data-lr="cards"]') || ''));
  check('draft: pre-loadout has no Refresh button and no "Updates every 15 minutes" label', (await page.$$('[data-lr="refresh"]')).length === 0 && await page.$eval('[data-lr="updates"]', e => e.hidden));
  await shot('04-dii5-pre-detail.png');

  // on the road
  sheet.writeSnap(live5);
  await page.reload({ waitUntil: 'load' }); await sleep(3000);
  check('reload: stays on DII5 + Late RTS', (await txt('[data-lr="st"]')) === 'DII5' && await vis('#lr-root [data-lr="report"]'));
  check('on-road view chosen automatically once live data exists', await page.$eval('[data-lr="mode"] [data-mode="live"]', b => b.getAttribute('aria-pressed') === 'true'));
  check('on-road: pace card', /Pace vs plan/i.test(await txt('[data-lr="cards"]')));
  check('on-road: rescue ideas', /Rescue ideas/.test(await txt('[data-lr="recs"]')) && (await txt('[data-lr="recs"]')).includes(live5.recs.rescues[0].route));
  check('on-road: stalled van in "Problems coming up"', /CX908[\s\S]*No stop completed in \d+ min/.test(await txt('[data-lr="alerts"]') || ''));
  check('draft: no dispatch status text anywhere (list, rescue ideas, detail)', !/Rescue assigned|Watching|Handled by dispatch/i.test((await txt('[data-lr="tb"]') || '') + (await txt('[data-lr="recs"]') || '') + (await txt('[data-lr="detail"]') || '')));
  const lg = await txt('#lr-root .lr-legend') || '';
  const srcs = (live5.routes || []).map(o => o.pos && o.pos.src);
  const anyPos = srcs.some(x => x === 'gps' || x === 'last stop');
  check('draft: on-road legend matches the dot positions in the data (' + (anyPos ? 'some positioned' : 'all route center') + ')', !/last completed stop/.test(lg) || anyPos, lg.replace(/\n/g, ' | '));
  check('draft: on-road legend says route center when no stop position is available', anyPos || /at each route's center \(no stop positions available\)/.test(lg), lg.replace(/\n/g, ' | '));
  const upd = await txt('[data-lr="updates"]') || '';
  const wantT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(new Date(live5.pulledAt));
  check('draft: "Updates every 15 minutes · last updated <capture time> ET" shown on On the road (' + wantT + ')', await page.$eval('[data-lr="updates"]', e => !e.hidden) && upd.includes('Updates every 15 minutes · last updated ' + wantT + ' ET'), upd);
  check('draft: no Refresh button on On the road', (await page.$$('[data-lr="refresh"]')).length === 0);

  // notice cleanup (Dec 7, final b): notes, status line, staleness threshold measured from the capture time
  {
    const variant = (ageMin) => { const v = JSON.parse(JSON.stringify(live5)); v.pulledAt = Date.now() - ageMin * 60000; v.sources = Object.assign({}, v.sources, { sheetNotes: ['clock-in matched 5 exact + 2 best-guess of 17.', 'Only 7 of 17 drivers were found on the DII5 sign-out sheet\'s TODAY tab. It may not be updated for today yet; unmatched drivers use Amazon\'s plan.'] }); return v; };
    const notesTxt = async () => (await txt('[data-lr="notes"]')) || '';
    sheet.writeSnap(variant(3)); await page.reload({ waitUntil: 'load' }); await sleep(3500);
    let nt = await notesTxt();
    check('notice: old rows\' "clock-in matched X exact + Y best-guess of N" note is not shown', !/clock-in matched|best-guess/i.test(nt), nt.replace(/\n/g, ' | '));
    check('notice: "Only X of N drivers" note kept, ends with the Amazon plan + 15 min before departure wording', /Only 7 of 17 drivers were found on the DII5 sign-out sheet's TODAY tab\. It may not be updated for today yet; unmatched drivers use Amazon's plan, with clock-in set to 15 minutes before departure\.\s*$/m.test(nt) || /Amazon's plan, with clock-in set to 15 minutes before departure\./.test(nt), nt.replace(/\n/g, ' | '));
    check('notice: no staleness note when the data is 3 minutes old', !/minutes old/.test(nt));
    check('notice: status line has no "Updated … Refreshes every minute" text and takes no space', !/Refreshes every minute|Updated \d/.test(await txt('[data-lr="status"]') || '') && !(await vis('[data-lr="status"]')));
    check('notice: only the one "Updates every 15 minutes · last updated" label shows a time', /Updates every 15 minutes · last updated/.test(await txt('[data-lr="updates"]') || '') && !/Updated \d/.test(await txt('#lr-root') || ''));
    sheet.writeSnap(variant(19)); await page.reload({ waitUntil: 'load' }); await sleep(3500);
    check('notice: 19-minute-old capture is not flagged stale', !/minutes old/.test(await notesTxt()));
    sheet.writeSnap(variant(21)); await page.reload({ waitUntil: 'load' }); await sleep(3500);
    check('notice: 21-minute-old capture shows "This on-road data is 21 minutes old." (measured from the capture time)', /This on-road data is 21 minutes old\./.test(await notesTxt()), (await notesTxt()).replace(/\n/g, ' | '));
    sheet.writeSnap(live5); await page.reload({ waitUntil: 'load' }); await sleep(3500);
  }
  check('draft: no Refresh-request note', !/Refresh requested/.test(await txt('[data-lr="notes"]') || ''));
  check('draft: page never calls the Form or reads the Requests / RequestStatus tabs', !state.hits.some(h => /Requests|RequestStatus|formResponse/i.test(h)), state.hits.join(','));
  await shot('05-dii5-on-the-road.png');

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
  check('draft: the page reads only the Snapshots tab (no Requests / RequestStatus reads)', state.hits.length > 0 && state.hits.every(h => h === 'GET Snapshots'), state.hits.join(','));

  // ---- draft 2026-12-07b additions: pre-loadout pace switch, selected route at top, trackpad zoom, desktop map height ----
  await page.setViewport({ width: 1366, height: 900 });
  sheet.writeSnap(pre5);   // make sure pre is available (live failed row may be latest live)
  await page.goto('http://test.local/#/dispatch/late-rts', { waitUntil: 'load' }); await sleep(3500);
  await page.click('[data-lr="mode"] [data-mode="pre"]'); await sleep(1500);
  const paceVisible = await page.$eval('[data-lr="pace-wrap"]', e => !e.hidden && e.getBoundingClientRect().width > 0);
  check('switch: "Adjust for driver pace (scorecard)" shown on pre-loadout, on by default', paceVisible && await page.$eval('[data-lr="pace"]', e => e.checked) && /Adjust for driver pace \(scorecard\)/.test(await txt('[data-lr="pace-wrap"]') || ''));
  const readCounts = async () => { const t = (await txt('[data-lr="cards"]') || '').replace(/\n/g, ' '); const h = /HIGH RISK\s*(\d+)/i.exec(t), w = /WATCH\s*(\d+)/i.exec(t); return { high: h && +h[1], watch: w && +w[1] }; };
  const onC = await readCounts();
  const onAreas = await txt('[data-lr="recs"]') || '';
  await shot('09-dii5-pre-switch-on.png');
  await page.click('[data-lr="pace-wrap"] .sw'); await sleep(1500);
  const offC = await readCounts();
  const offNotes = await txt('[data-lr="notes"]') || '';
  check('switch: turning it off shows "Showing planned route time (no driver-pace adjustment)"', /Showing planned route time \(no driver-pace adjustment\)/.test(offNotes), offNotes.replace(/\n/g, ' | ').slice(0, 200));
  check('switch: off is unchecked', !(await page.$eval('[data-lr="pace"]', e => e.checked)));
  const expOff = {"high":3,"watch":3,"areas":["~5 mi SW of Leesburg"],"swaps":0,"rows":{"CX900":"94 min to spare|On track","CX901":"90 min to spare|On track","CX902":"72 min to spare|On track","CX903":"48 min to spare|On track","CX904":"58 min to spare|On track","CX905":"39 min to spare|On track","CX906":"39 min to spare|On track","CX907":"69 min to spare|On track","CX908":"90 min to spare|On track","CX909":"93 min to spare|On track","CX910":"38 min to spare|On track","CX911":"114 min to spare|On track","CX912":"75 min to spare|On track","CX913":"114 min to spare|On track","CX914":"39 min to spare|On track","CX915":"94 min to spare|On track","CX916":"73 min to spare|On track","CX917":"40 min to spare|On track","CX918":"64 min to spare|On track","CX919":"38 min to spare|On track","CX920":"68 min to spare|On track","CX921":"50 min to spare|On track","CX922":"48 min to spare|On track","CX923":"112 min to spare|On track","CX924":"10 min to spare|Watch","CX925":"22 min over|High","CX926":"4 min to spare|Watch","CX927":"16 min to spare|Watch","CX928":"14 min over|High","CX929":"22 min over|High"},"rowsOn":{"CX900":"100 min to spare|On track","CX901":"98 min to spare|On track","CX902":"12 min to spare|Watch","CX903":"54 min to spare|On track","CX904":"58 min to spare|On track","CX905":"24 min to spare|On track","CX906":"48 min to spare|On track","CX907":"49 min to spare|On track","CX908":"73 min to spare|On track","CX909":"26 min to spare|On track","CX910":"32 min to spare|On track","CX911":"124 min to spare|On track","CX912":"74 min to spare|On track","CX913":"116 min to spare|On track","CX914":"34 min to spare|On track","CX915":"95 min to spare|On track","CX916":"15 min to spare|Watch","CX917":"38 min to spare|On track","CX918":"60 min to spare|On track","CX919":"38 min to spare|On track","CX920":"70 min to spare|On track","CX921":"59 min to spare|On track","CX922":"60 min to spare|On track","CX923":"45 min to spare|On track","CX924":"8 min to spare|Watch","CX925":"42 min over|High","CX926":"14 min to spare|Watch","CX927":"7 min to spare|Watch","CX928":"7 min over|High","CX929":"10 min over|High"}};
  check('switch: High/Watch counts follow the switch (on ' + onC.high + '/' + onC.watch + ', off ' + offC.high + '/' + offC.watch + '; expected off ' + expOff.high + '/' + expOff.watch + ')',
    onC.high === pre5.summary.high && onC.watch === pre5.summary.watch && offC.high === expOff.high && offC.watch === expOff.watch);
  const rowMargins = await page.$$eval('[data-lr="tb"] tr[data-code]', trs => trs.map(tr => tr.getAttribute('data-code') + '=' + tr.cells[tr.cells.length - 2].innerText.trim() + '|' + tr.cells[2].innerText.trim()));
  const mism = rowMargins.filter(x => { const [code, rest] = x.split('='); const e = expOff.rows[code]; return !e || !rest.startsWith(e); });
  check('switch: every pre-loadout row margin and label matches the planned-time recomputation', mism.length === 0, mism.slice(0, 4).join(', '));
  const offAreas = await txt('[data-lr="recs"]') || '';
  check('switch: sweeper areas follow the switch (' + expOff.areas.join(', ') + ')', expOff.areas.every(a => offAreas.includes(a)) && (expOff.swaps === 0 ? /No same-wave swap clearly helps/.test(offAreas) || !pre5.recs.swaps.some(x => offAreas.includes(x.text)) : true), offAreas.replace(/\n/g, ' | ').slice(0, 300));
  await shot('10-dii5-pre-switch-off.png');
  // detail follows switch
  const dcode = Object.keys(expOff.rows).find(c => expOff.rowsOn[c] !== expOff.rows[c]);
  if (dcode) {
    await page.click('[data-lr="tb"] tr[data-code="' + dcode + '"]'); await sleep(800);
    const det = (await txt('[data-lr="detail"]') || '').replace(/\n/g, ' ');
    check('switch: route detail follows the switch (' + dcode + ': ' + expOff.rows[dcode] + ')', det.includes(dcode) && det.includes(expOff.rows[dcode].split('|')[0]), det.slice(0, 200));
  }
  // remembered per browser
  await page.reload({ waitUntil: 'load' }); await sleep(3500);
  await page.click('[data-lr="mode"] [data-mode="pre"]'); await sleep(1200);
  check('switch: choice remembered after reload (localStorage)', !(await page.$eval('[data-lr="pace"]', e => e.checked)) && /no driver-pace adjustment/.test(await txt('[data-lr="notes"]') || ''));
  await page.click('[data-lr="pace-wrap"] .sw'); await sleep(1200);
  check('switch: back on restores the scorecard-adjusted counts', (await readCounts()).high === pre5.summary.high && !/no driver-pace adjustment/.test(await txt('[data-lr="notes"]') || ''));

  // on the road: no switch
  sheet.writeSnap(live5);
  await page.reload({ waitUntil: 'load' }); await sleep(3500);
  await page.click('[data-lr="mode"] [data-mode="live"]'); await sleep(1500);
  check('switch: hidden on the On-the-road view', await page.$eval('[data-lr="pace-wrap"]', e => e.hidden));

  // selected route detail at top of right-hand column
  const sideOrder = () => page.$$eval('.lr-side > .lr-panel', ps => ps.filter(p => !p.hidden).map(p => p.getAttribute('data-lr')));
  const before = await sideOrder();
  await page.click('[data-lr="tb"] tr[data-code="CX925"]'); await sleep(1200);
  const after = await sideOrder();
  const tops = await page.evaluate(() => { const d = document.querySelector('.lr-side [data-lr="detail"]').getBoundingClientRect(); const others = [...document.querySelectorAll('.lr-side > .lr-panel')].filter(p => p.getAttribute('data-lr') !== 'detail' && !p.hidden).map(p => p.getBoundingClientRect().top); return { d: d.top, minOther: Math.min(...others) }; });
  check('detail: selected route\'s detail is at the top of the right-hand column (before ' + before.join('>') + ', after ' + after.join('>') + ')', after[0] === 'detail' && tops.d < tops.minOther);
  await shot('11-dii5-selected-detail-top.png');

  // desktop layout: map fills its box, right column scrolls on its own
  const lay = await page.evaluate(() => {
    const card = document.querySelector('.lr-mapcard').getBoundingClientRect(), m = document.querySelector('[data-lr="map"]').getBoundingClientRect();
    const side = document.querySelector('.lr-side'), sr = side.getBoundingClientRect();
    const lg = document.querySelector('.lr-legend').getBoundingClientRect();
    return { vh: window.innerHeight, cardH: card.height, mapH: m.height, sideH: sr.height, sideScroll: side.scrollHeight, sideOverflow: getComputedStyle(side).overflowY,
      legendInside: lg.left >= m.left && lg.bottom <= m.bottom + 1 && lg.right <= m.right, mapSize: (() => { const mm = document.querySelector('[data-lr="map"]')._lrMap; const s = mm.getSize(); return { x: s.x, y: s.y }; })() };
  });
  check('layout: desktop map fills its box (map ' + Math.round(lay.mapH) + ' px of card ' + Math.round(lay.cardH) + ' px, viewport ' + lay.vh + ')', lay.mapH >= lay.cardH - 3 && lay.mapH > 560 && Math.abs(lay.mapSize.y - lay.mapH) < 3, JSON.stringify(lay));
  check('layout: right-hand column same height as the map and scrolls on its own', Math.abs(lay.sideH - lay.cardH) < 3 && lay.sideOverflow === 'auto');
  check('layout: legend is a compact overlay inside the map', lay.legendInside);
  await shot('12-desktop-map-height.png');

  // trackpad / wheel zoom
  const zoom0 = await page.evaluate(() => document.querySelector('[data-lr="map"]')._lrMap.getZoom());
  await page.evaluate(() => document.querySelector('[data-lr="map"]').scrollIntoView({ block: 'center' })); await sleep(500);
  const mb = await page.evaluate(() => { const r = document.querySelector('[data-lr="map"]').getBoundingClientRect(); const x = r.left + r.width * 0.6, y = r.top + r.height * 0.4; const t = document.elementFromPoint(x, y); return { x, y, inView: r.top >= 0 && r.bottom <= window.innerHeight, target: t ? (t.className && t.className.baseVal !== undefined ? t.className.baseVal : String(t.className)).slice(0, 60) : null }; });
  console.log('WHEEL TARGET', JSON.stringify(mb));
  const pageY0 = await page.evaluate(() => window.scrollY);
  await page.mouse.move(mb.x, mb.y);
  await page.mouse.wheel({ deltaY: -240 }); await sleep(900);
  const zoom1 = await page.evaluate(() => document.querySelector('[data-lr="map"]')._lrMap.getZoom());
  const pageY1 = await page.evaluate(() => window.scrollY);
  check('zoom: wheel / two-finger scroll over the map zooms in (' + zoom0 + ' -> ' + zoom1 + ')', zoom1 > zoom0);
  check('zoom: the page itself does not scroll while the pointer is over the map', pageY1 === pageY0, pageY0 + ' -> ' + pageY1);
  await shot('13-map-zoomed-wheel.png');
  await page.keyboard.down('Control'); await page.mouse.wheel({ deltaY: -120 }); await page.keyboard.up('Control'); await sleep(900);
  const zoom2 = await page.evaluate(() => document.querySelector('[data-lr="map"]')._lrMap.getZoom());
  check('zoom: pinch (ctrl+wheel) zooms in further (' + zoom1 + ' -> ' + zoom2 + ')', zoom2 > zoom1);
  await page.mouse.wheel({ deltaY: 600 }); await sleep(900);
  const zoom3 = await page.evaluate(() => document.querySelector('[data-lr="map"]')._lrMap.getZoom());
  check('zoom: wheel down zooms out (' + zoom2 + ' -> ' + zoom3 + ')', zoom3 < zoom2);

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
