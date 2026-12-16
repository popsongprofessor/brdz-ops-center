// Headless Chrome: existing Operations Center block + Morning Count block + DVIC block on one page.
// SAMPLE DATA ONLY. The data sheet, the Requests sheet, their gviz CSV endpoints and the Google Form are in-memory fakes (sheet-harness.js).
// The live Form is NEVER posted to: the served block is rewritten to a test FORM_URL and test ENTRY ids, and the interceptor aborts the live URL.
// The box routine is simulated by routine-sim.js, which runs the real sender/decide.js and checker code.
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const C = require('../checker/dvic-check.js');
const D = require('../sender/decide.js');
const { build } = require('./sample-data.js');
const { makeSheet } = require('./sheet-harness.js');
const { runRoutine } = require('./routine-sim.js');
const OUT = path.join(__dirname, 'screenshots'); fs.mkdirSync(OUT, { recursive: true });
const SHEET_ID = '1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M';
const REQ_SHEET_ID = '1eCsweIOr1DQ4N7H4viXBizJ_i1W_EcUIZvo65WKaFOs';
const LIVE_FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSerG43-eEKnZXdHNTJPKewS-Yiy4QJXqQGxf77JXBh5H9FmxA/formResponse';
const FORM_URL = 'https://docs.google.com/forms/d/e/TEST_FORM_ID/formResponse';   // mock only — never the live Form
const sheet = makeSheet();
const existing = fs.readFileSync('/workspace/ops-center-backup/operations-center-codeblock.html', 'utf8');
const mc = fs.readFileSync('/workspace/ops-center-build/morning-count-codeblock.html', 'utf8');
const dvRaw = fs.readFileSync(path.join(__dirname, '../dvic-codeblock.html'), 'utf8');
if (!dvRaw.includes("var SHEET_ID = '" + SHEET_ID + "'")) throw new Error('data sheet id in block differs from the created sheet');
if (!dvRaw.includes("var REQ_SHEET_ID = '" + REQ_SHEET_ID + "'")) throw new Error('Requests sheet id missing or wrong in the block');
if (!dvRaw.includes("var FORM_URL = '" + LIVE_FORM_URL + "'")) throw new Error('live FORM_URL missing or wrong in the block');
const entryObj = "{ " + Object.keys(sheet.ENTRY_IDS).map(k => k + ": '" + sheet.ENTRY_IDS[k] + "'").join(', ') + " }";
function scrub(html) {   // serve a mock Form only; never put the live FORM_URL in a test page
  const out = html.replace(/var FORM_URL = '[^']*';/, "var FORM_URL = '" + FORM_URL + "';").replace(/var ENTRY = \{[^}]*\};/, 'var ENTRY = ' + entryObj + ';');
  if (out.includes(LIVE_FORM_URL) || out === html) throw new Error('failed to scrub live FORM_URL / ENTRY from the test page');
  return out;
}
const dvSafe = scrub(dvRaw);
const wrap = blocks => `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper"><div class="sqs-row"><div class="sqs-col-12">${blocks.map(b => `<div class="sqs-block-code">${b}</div>`).join('')}</div></div></div></div></body></html>`;
const pages = { '/': wrap([existing, mc, dvSafe]), '/nowrites': wrap([existing, mc, dvSafe]), '/solo': wrap([dvSafe]) };
const MC_HDR = 'date,update_time_local,update_type,routes,drivers,bud,lead_da,training,van_maintenance,reductions,notes';

// ----- sample world -----
const sNow = Date.parse('2026-12-08T16:00:00Z'), t0 = C.localMidnight(sNow, 'America/New_York'), S = build(sNow);
const baseSnap = C.computeSnapshot({ station: 'DII5', now: sNow, inspectionStats: S.stats, inspectionsByVin: S.byVin(t0), routes: S.routes });
function liveSnap(station, extra) {
  const s = JSON.parse(JSON.stringify(baseSnap)); s.station = station; s.date = C.localParts(Date.now(), station === 'DII5' ? 'America/New_York' : 'America/Chicago').date;
  s.checkedAt = new Date(Date.now() - 5 * 60000).toISOString(); s.checkedLocal = '11:00 AM ' + (station === 'DII5' ? 'ET' : 'CT');
  if (extra) extra(s); return s;
}
const xss = liveSnap('DII5', s => { s.notInspected.push({ name: '<img src=x onerror=window.__xss=1> Sample', routeCode: 'CX907', routeId: 'TEST-R-7' }); s.counts.notInspected++; s.counts.routes++; });
sheet.writeLatest('DII5', C.toSheetRows(xss));      // DII4: nothing yet
// what a manual refresh produces in the simulated routine
const runCheck = (station) => { const s = liveSnap(station, x => { x.trigger = 'manual'; x.checkedLocal = '12:30 PM ET'; x.counts.over90 = 3; x.passed.push({ name: 'Extra Passer', vin4: '0042', seconds: 150, routeCode: 'CX908', routeId: 'TEST-R-8', sweeper: false, startedLocal: '12:20 PM' }); x.counts.preTrips++; }); return s; };

const state = { fail: false, blocked: [] };
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' :: ' + extra : '')); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 30000, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.setRequestInterception(true);
  const hits = [];
  const onReq = req => {
    const u = req.url().split('#')[0], o = new URL(u), cors = { 'access-control-allow-origin': '*' };
    if (o.host === 'test.local') { const b = pages[o.pathname]; return b ? req.respond({ status: 200, contentType: 'text/html', body: b }) : req.abort(); }
    if (u.split('?')[0] === LIVE_FORM_URL || u.includes('1FAIpQLSerG43-eEKnZXdHNTJPKewS-Yiy4QJXqQGxf77JXBh5H9FmxA')) {
      hits.push('BLOCKED LIVE FORM'); return req.abort();   // never submit a test response to the live Form
    }
    if (u.startsWith('https://docs.google.com/spreadsheets/d/' + REQ_SHEET_ID + '/gviz/')) {
      const tab = o.searchParams.get('sheet'); hits.push('GET Requests@' + (tab || ''));
      const body = sheet.gviz(tab, 'req');
      if (body == null) return req.respond({ status: 404, headers: cors, body: 'x' });
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: body });
    }
    if (u.startsWith('https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/')) {
      const tab = o.searchParams.get('sheet'); hits.push('GET ' + tab);
      if (state.fail) return req.respond({ status: 500, headers: cors, body: 'x' });
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: sheet.gviz(tab, 'data') });
    }
    if (u === FORM_URL) {
      hits.push(req.method() + ' form');
      if (req.method() !== 'POST') return req.abort();
      sheet.formPost(req.postData() || ''); return req.respond({ status: 200, headers: cors, contentType: 'text/html', body: 'ok' });
    }
    if (u.includes('/gviz/')) return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: MC_HDR + '\n' });
    if (u.startsWith('data:')) return req.continue();
    state.blocked.push(u); req.abort();
  };
  page.on('request', onReq);
  const errs = []; page.on('pageerror', e => { errs.push(String(e)); console.log('PAGEERROR', String(e).slice(0, 300)); }); page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) console.log('CONSOLE', m.text().slice(0, 200).replace(/key=[^&\s]*/g, 'key=…')); });
  const vis = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }).catch(() => false);
  const txt = sel => page.$eval(sel, e => e.innerText).catch(() => null);
  const go = async h => { await page.evaluate(x => { location.hash = x; }, h); await sleep(900); };
  const refreshClick = async ms => { await page.click('[data-dv="refresh"]'); await sleep(ms || 1800); };

  await page.goto('http://test.local/#/', { waitUntil: 'load' }); await sleep(1200);
  check('home: DVIC hidden', !(await vis('#dv-root')) && !(await vis('a.dv-tile')));
  await go('#/dispatch');
  check('dispatch: Morning Count tile + DVIC tile, same grid, side by side, same size', await page.evaluate(() => { const a = document.querySelector('a.mc-tile'), b = document.querySelector('a.dv-tile'); if (!a || !b || a.parentNode !== b.parentNode) return false; const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); return Math.abs(x.top - y.top) < 2 && y.left > x.right && Math.abs(x.width - y.width) < 2; }));
  check('dispatch: existing Dispatch page still visible', await vis('#brdz-dash [data-view="dept"]'));
  await page.screenshot({ path: OUT + '/dispatch-tiles.png', fullPage: true });
  await go('#/planning');
  check('planning: DVIC hidden', !(await vis('a.dv-tile')) && !(await vis('#dv-root')));

  // ---- Form not linked yet: reads work, text/refresh writes are off safely
  await go('#/dispatch'); await page.click('a.dv-tile'); await sleep(1500);
  check('tile -> #/dispatch/dvic; existing body + Morning Count hidden; header toggle stays', (await page.evaluate(() => location.hash)) === '#/dispatch/dvic' && await vis('#dv-root [data-dv="report"]') && !(await vis('#brdz-dash [data-view="dept"]')) && !(await vis('#mc-root [data-mc="report"]')) && await vis('#brdz-dash .bd-toggle'));
  check('DII4 (no check yet): message with first auto check 11:30 AM CT', /No DVIC check yet today[\s\S]*11:30 AM CT/.test(await txt('[data-dv="msg"]') || ''));
  check('lede lists DII4 auto times 11:30, 12:00, 12:30, 1:00, 1:30 CT', /11:30, 12:00, 12:30, 1:00 and 1:30 CT/.test(await txt('.dv-lede')));
  check('reads only via gviz GET (no writes on load)', hits.every(h => h.startsWith('GET ')), [...new Set(hits)].join(','));
  await page.click('#brdz-dash .bd-station[data-station="DII5"]'); await sleep(1500);
  check('DII5 lede lists 10:30, 11:00, 11:30, 12:00, 12:30 ET', /10:30, 11:00, 11:30, 12:00 and 12:30 ET/.test(await txt('.dv-lede')));
  check('Requests sheet not readable yet: Text buttons disabled ("not connected yet"), report still shows', await page.$eval('[data-dv="l-under"] tr:first-child button', b => b.disabled && /not connected/.test(b.title)));
  check('page reads Requests from the Requests sheet, not the data sheet', hits.some(h => h.startsWith('GET Requests@')) && !hits.includes('GET Requests'), [...new Set(hits)].join(','));
  await page.close();

  // ---- fresh page against the connected build; Form linked to sheet
  sheet.linkForm();
  const p = await browser.newPage(); await p.setViewport({ width: 1280, height: 900 }); await p.setRequestInterception(true);
  p.on('request', onReq);
  const errs2 = []; p.on('pageerror', e => errs2.push(String(e)));
  const vis2 = sel => p.$eval(sel, e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }).catch(() => false);
  const txt2 = sel => p.$eval(sel, e => e.innerText).catch(() => null);
  const go2 = async h => { await p.evaluate(x => { location.hash = x; }, h); await sleep(900); };
  const click2 = async (sel, ms) => { await p.click(sel); await sleep(ms || 1800); };
  await p.goto('http://test.local/#/dispatch', { waitUntil: 'load' }); await sleep(1200);
  await p.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); }); await p.goto('http://test.local/#/dispatch/dvic', { waitUntil: 'load' }); await sleep(2500);
  check('DII5 selected from existing block', (await txt2('[data-dv="st"]')) === 'DII5');
  const cards = await p.$$eval('[data-dv="cards"] .dv-card', cs => cs.map(c => [c.querySelector('.k').textContent, c.querySelector('.v').textContent, c.querySelector('.s').textContent]));
  console.log(JSON.stringify(cards)); const cm = Object.fromEntries(cards.map(c => [c[0], c]));
  const cardCls = await p.$$eval('[data-dv="cards"] .dv-card', cs => Object.fromEntries(cs.map(c => [c.querySelector('.k').textContent, c.className])));
  check('red flag only on Under 90 seconds card; Duration unavailable and Not yet inspected cards are neutral', !/alert/.test(cardCls['Not yet inspected'] || '') && !/alert/.test(cardCls['Duration unavailable'] || '') && /alert/.test(cardCls['Under 90 seconds'] || ''), JSON.stringify(cardCls));
  const notinBad = await p.$$eval('[data-dv="l-notin"] td', tds => tds.filter(td => /\bbad\b/.test(td.className)).length);
  check('not-inspected rows have no red (bad) cells', notinBad === 0, String(notinBad));
  check('headline 2/5 as of 11:00 AM ET', cm['Pre-trips 90s or longer'][1] === '2/5' && cm['Pre-trips 90s or longer'][2] === 'as of 11:00 AM ET');
  check('route drivers 4 of 7 + 1 sweeper; under 2; unavailable 1; not inspected 2', cm['Route drivers inspected'][1] === '4 of 7' && cm['Route drivers inspected'][2] === 'plus 1 sweeper' && cm['Under 90 seconds'][1] === '2' && cm['Duration unavailable'][1] === '1' && cm['Not yet inspected'][1] === '2');
  const rowsOf = async sel => p.$$eval(sel, rs => rs.map(r => [...r.children].map(c => c.textContent)));
  const under = await rowsOf('[data-dv="l-under"] tr');
  check('under-90: full names, VIN last 4, seconds, route', JSON.stringify(under.map(r => r.slice(0, 4))) === JSON.stringify([['Echo Delta', '7777', '89s', 'CX904'], ['Fake Bravo', '2222', '61s', 'CX902']]), JSON.stringify(under));
  const unav = await rowsOf('[data-dv="l-unavail"] tr'); check('duration unavailable list', unav.length === 1 && unav[0][0] === 'Demo Charlie' && unav[0][1] === '3333' && unav[0][3] === 'CX903');
  const notin = await rowsOf('[data-dv="l-notin"] tr'); check('not-inspected list; HTML in a name is shown as text, not run', notin.some(r => r[0] === 'Nobody Inspected') && notin.some(r => r[0].startsWith('<img')) && !(await p.evaluate(() => window.__xss)));
  check('passed list collapsed; sweeper tagged; no full VIN; no phone on page', (await txt2('[data-dv="passed-sum"]')) === 'Passed (90 seconds or longer): 2' && (await p.$eval('[data-dv="l-passed"]', b => b.textContent)).includes('Mock Person (Sweeper)') && !(await p.evaluate(() => document.body.innerText.includes('TESTVIN'))) && !(await p.evaluate(() => /\+1\s?\d{3}|\(\d{3}\)\s?\d{3}-\d{4}/.test(document.getElementById('dv-root').innerText))));
  check('Text buttons enabled with the Form linked', await p.$eval('[data-dv="l-under"] tr:first-child button', b => !b.disabled));
  check('foot: only the latest check, auto times + "After that, press Refresh"', /automatic check at 11:00 AM ET\. Automatic checks: 10:30, 11:00, 11:30, 12:00 and 12:30 ET\. After that, press Refresh/.test(await txt2('[data-dv="foot"]')));
  await p.screenshot({ path: OUT + '/dii5-report.png', fullPage: true });

  // ---- text flow: page -> Form -> Requests tab -> routine -> status back on the page
  await p.click('[data-dv="l-under"] tr:nth-child(2) button'); await sleep(300);
  check('modal for Fake Bravo; default template ends "- BRDZ Robot"', (await txt2('[data-dv="m-name"]')) === 'Fake Bravo' && (await p.$eval('[data-dv="m-text"]', t => t.value)) === 'Hi Fake, your inspection on van 2222 took 61 seconds. Pre-trips need at least 90 seconds. Please choose to change vehicle in the Flex app; then re-login to this van and take at least 90 seconds to do the pre-trip inspection. - BRDZ Robot');
  check('modal: explains personal phone + Operations line + nothing sends until Send; editable textarea; no work-phone / Google Messages wording', await p.$eval('[data-dv="modal"]', m => /personal phone/.test(m.textContent) && /Nothing is sent until you press Send text/.test(m.textContent) && /Operations line \(Quo\)/.test(m.textContent) && !/work phone|Google Messages|Current device/.test(m.textContent) && !m.querySelector('textarea').readOnly && !m.querySelector('textarea').disabled));
  check('only the Under-90 list has Text buttons (unavailable / not inspected: none)', (await p.$$eval('[data-dv="l-under"] button', b => b.length)) >= 2 && (await p.$$eval('[data-dv="l-unavail"] button, [data-dv="l-notin"] button', b => b.length)) === 0);
  await p.click('[data-dv="m-send"]'); await sleep(300);
  check('name required before sending', /Add your name/.test(await txt2('[data-dv="m-err"]')));
  await p.type('[data-dv="m-by"]', 'Test Dispatcher');
  await p.$eval('[data-dv="m-text"]', t => { t.value = 'Hi Fake, edited sample text'; t.dispatchEvent(new Event('input')); });
  await p.screenshot({ path: OUT + '/text-dialog.png' });
  const formBefore = sheet.state.formPosts.length;
  await click2('[data-dv="m-send"]', 4500);
  check('modal closed after the request showed up in the queue', !(await vis2('[data-dv="modal"]')));
  const fp = sheet.state.formPosts[formBefore];
  check('Form got one POST with the edited text + signature appended, sender name, no phone', sheet.state.formPosts.length === formBefore + 1 && fp.type === 'text' && fp.driver_name === 'Fake Bravo' && fp.route_code === 'CX902' && fp.message === 'Hi Fake, edited sample text - BRDZ Robot' && fp.requested_by === 'Test Dispatcher' && fp.reason === 'under90' && !/\+?\d{10}/.test(JSON.stringify(Object.assign({}, fp, { client_epoch: '' }))));
  check('POST is a simple no-cors form post (no preflight)', hits.includes('POST form') && !hits.includes('OPTIONS form'));
  let rowState = await p.$eval('[data-dv="l-under"] tr:nth-child(2) td:last-child', td => ({ dis: td.querySelector('button').disabled, pill: (td.querySelector('.dv-pill') || {}).textContent }));
  check('row shows Queued, button disabled', rowState.dis && rowState.pill === 'Queued', JSON.stringify(rowState));
  const sent = [];
  runRoutine(sheet, { now: Date.now(), sendText: a => { sent.push(a); return { ok: true, phoneLast4: '1234' }; }, runCheck });
  check('routine sent exactly one text, to the route\'s lookup (routeId), with the dispatcher\'s text', sent.length === 1 && sent[0].routeId === 'TEST-R-2' && sent[0].message === 'Hi Fake, edited sample text - BRDZ Robot');
  await click2('[data-dv="refresh"]', 5500);          // Refresh also files a check request
  rowState = await p.$eval('[data-dv="l-under"] tr:nth-child(2) td:last-child', td => ({ dis: td.querySelector('button').disabled, pill: (td.querySelector('.dv-pill') || {}).textContent, title: td.querySelector('button').title }));
  check('row shows Sent hh:mm; second text blocked for 30 min', /^Sent \d/.test(rowState.pill) && rowState.dis && /30 minutes/.test(rowState.title), JSON.stringify(rowState));
  check('Refresh filed a check request via the Form', sheet.objects('Requests').some(r => r.type === 'check' && r.station === 'DII5'));
  check('pending-check note shown', /New check requested at .* It is picked up within about 5 minutes/.test(await txt2('[data-dv="pending"]') || ''));
  const posts = sheet.state.formPosts.length;
  await click2('[data-dv="refresh"]', 1800);
  check('second Refresh while one is pending does not file another', sheet.state.formPosts.length === posts);
  // routine runs the check; page shows the new numbers
  const before = JSON.stringify(sheet.tabs.Status);
  runRoutine(sheet, { now: Date.now(), sendText: () => { throw new Error('no text expected'); }, runCheck });
  check('routine wrote new Rows + Status (latest only; Status still 1 row for DII5)', JSON.stringify(sheet.tabs.Status) !== before && sheet.tabs.Status.filter(r => r[0] === 'DII5').length === 1);
  await click2('[data-dv="refresh"]', 5500);
  const c2 = await p.$$eval('[data-dv="cards"] .dv-card .v', cs => cs.map(c => c.textContent));
  check('page shows the new check (3/6) and its Refresh label; pending note gone', c2[0] === '3/6' && /Refresh check at 12:30 PM ET/.test(await txt2('[data-dv="foot"]')) && !(await vis2('[data-dv="pending"]')));
  check('VIN with leading zero kept (0042)', (await p.$eval('[data-dv="l-passed"]', b => b.textContent)).includes('0042'));
  await p.screenshot({ path: OUT + '/dii5-after-refresh.png', fullPage: true });

  // failed check
  const failedSnap = C.failedSnapshot('DII5', 'Cortex showed a sign-in page', Date.now(), 'auto'); failedSnap.checkedLocal = '12:30 PM ET';
  sheet.writeLatest('DII5', C.toSheetRows(failedSnap));
  await click2('[data-dv="refresh"]', 5500);
  const fm = await txt2('[data-dv="msg"]') || '';
  check('failed check: "The 12:30 PM ET DVIC check failed." + reason, no numbers', /The 12:30 PM ET DVIC check failed\.[\s\S]*sign-in page/.test(fm) && !(await vis2('[data-dv="data"]')), fm);
  await p.screenshot({ path: OUT + '/dii5-check-failed.png', fullPage: true });
  // half-written update (rows don't match row_count) -> never shows a partial list
  sheet.writeLatest('DII5', C.toSheetRows(liveSnap('DII5')));
  sheet.tabs.Rows_DII5.splice(3, 2);
  await click2('[data-dv="refresh"]', 7500);
  check('half-written check is not shown as numbers', /still being saved/.test(await txt2('[data-dv="msg"]') || '') && !(await vis2('[data-dv="data"]')));
  sheet.writeLatest('DII5', C.toSheetRows(liveSnap('DII5')));
  // store unreachable / recovery
  state.fail = true; await click2('[data-dv="refresh"]', 2500);
  check('sheet unreachable: clear error, no numbers', /Could not read the DVIC data/.test(await txt2('[data-dv="msg"]') || '') && !(await vis2('[data-dv="data"]')));
  state.fail = false; await click2('[data-dv="refresh"]', 5000);
  check('recovers; Refresh re-enabled', await vis2('[data-dv="data"]') && !(await p.$eval('[data-dv="refresh"]', b => b.disabled)));
  // sweeper (no route) with an under-90 pre-trip can be texted (Clifford, Dec 14 2026); client-side message checks
  {
    const sw = liveSnap('DII5', x => { x.under90 = x.under90.concat([{ name: 'Swept Under', vin4: '8888', seconds: 44, routeCode: '', routeId: '', sweeper: true, startedLocal: '9:00 AM' }]); x.counts.under90 = x.under90.length; });
    sheet.writeLatest('DII5', C.toSheetRows(sw)); await click2('[data-dv="refresh"]', 5500);
    const rowsU = await p.$$eval('[data-dv="l-under"] tr', trs => trs.map(t => ({ t: t.textContent, dis: (t.querySelector('button') || {}).disabled })));
    const swRow = rowsU.findIndex(x => /Swept Under \(Sweeper\)/.test(x.t));
    check('sweeper row is tagged and its Text button is enabled', swRow >= 0 && rowsU[swRow].dis === false, JSON.stringify(rowsU));
    await p.click('[data-dv="l-under"] tr:nth-child(' + (swRow + 1) + ') button'); await sleep(300);
    check('sweeper modal: "Sweeper · van ending 8888 · 44 seconds", greeting uses the first name', /^Sweeper · van ending 8888 · 44 seconds$/.test(await txt2('[data-dv="m-sub"]')) && /^Hi Swept, your inspection on van 8888 took 44 seconds\./.test(await p.$eval('[data-dv="m-text"]', t => t.value)));
    await p.$eval('[data-dv="m-by"]', i => { i.value = 'Test Dispatcher'; });
    await p.$eval('[data-dv="m-text"]', t => { t.value = 'Hi Swept, details at https://bad.example/x - BRDZ Robot'; t.dispatchEvent(new Event('input')); });
    await p.click('[data-dv="m-send"]'); await sleep(300);
    check('a link in the edited text is refused on the page (nothing posted)', /Links are not allowed/.test(await txt2('[data-dv="m-err"]')) && !sheet.state.formPosts.some(f => f.driver_name === 'Swept Under'));
    await p.$eval('[data-dv="m-text"]', t => { t.value = 'x'.repeat(470); t.dispatchEvent(new Event('input')); });
    check('counter shows the signature will be added', /483 \/ 480 \(with the signature\)/.test(await txt2('[data-dv="m-cnt"]')));
    await p.click('[data-dv="m-send"]'); await sleep(300);
    check('too long with the signature: refused on the page', /Too long: 483 characters/.test(await txt2('[data-dv="m-err"]')) && !sheet.state.formPosts.some(f => f.driver_name === 'Swept Under'));
    await p.$eval('[data-dv="m-text"]', t => { t.value = 'Hi Swept, please redo the pre-trip and take the full 90 seconds.'; t.dispatchEvent(new Event('input')); });
    const fb = sheet.state.formPosts.length; await click2('[data-dv="m-send"]', 4500);
    const sp = sheet.state.formPosts[fb];
    check('sweeper request: route_code blank, reason under90, signature added, nothing else (no phone)', sheet.state.formPosts.length === fb + 1 && sp.driver_name === 'Swept Under' && sp.route_code === '' && sp.reason === 'under90' && sp.message === 'Hi Swept, please redo the pre-trip and take the full 90 seconds. - BRDZ Robot' && !/\d{7}/.test(JSON.stringify(sp).replace(/"client_epoch":"\d+"/, '')));
    sheet.writeLatest('DII5', C.toSheetRows(liveSnap('DII5')));
  }
  // Form submit that never lands in the sheet -> clear message, nothing assumed
  sheet.state.formLinked = false;
  await p.click('[data-dv="l-under"] tr:first-child button'); await sleep(300);
  await p.$eval('[data-dv="m-by"]', i => { i.value = 'Test Dispatcher'; });
  await click2('[data-dv="m-send"]', 28000);
  check('request that never reaches the sheet: error shown, modal stays open, nothing marked queued', /could not be confirmed/.test(await txt2('[data-dv="m-err"]') || '') && await vis2('[data-dv="modal"]'));
  sheet.state.formLinked = true; await p.click('[data-dv="m-cancel"]');
  // station switch to DII4: nothing yet
  await p.evaluate(() => { document.querySelector('#brdz-dash .bd-station[data-station="DII4"]').click(); }); await sleep(2500);
  check('toggle to DII4: its own empty state', (await txt2('[data-dv="st"]')) === 'DII4' && /No DVIC check yet today/.test(await txt2('[data-dv="msg"]') || ''));
  await p.evaluate(() => { document.querySelector('#brdz-dash .bd-station[data-station="DII5"]').click(); }); await sleep(2500);

  // no-route day shown by the page itself
  const RealDate = null;
  await p.evaluate(() => { const D0 = Date, fake = new D0('2026-12-25T17:00:00Z').getTime(), off = fake - D0.now(); window.__D0 = D0; window.Date = class extends D0 { constructor(...a) { if (a.length) super(...a); else super(D0.now() + off); } static now() { return D0.now() + off; } }; });
  await click2('[data-dv="refresh"]', 3500);
  check('no-route day (Dec 25): "No routes today (Christmas Day)"', /No routes today \(Christmas Day\)/.test(await txt2('[data-dv="msg"]') || ''));
  await p.evaluate(() => { window.Date = window.__D0; });

  await go2('#/dispatch/morning-count');
  check('Morning Count report opens; DVIC hidden', await vis2('#mc-root [data-mc="report"]') && !(await vis2('#dv-root')));
  await go2('#/dispatch'); check('back on Dispatch: existing page + both tiles', await vis2('#brdz-dash [data-view="dept"]') && await vis2('a.mc-tile') && await vis2('a.dv-tile'));
  await go2('#/'); check('home intact', await vis2('#brdz-dash [data-view="home"]') && !(await vis2('#dv-root')) && !(await vis2('#mc-root')));
  await p.setViewport({ width: 390, height: 800 }); await go2('#/dispatch/dvic'); await sleep(1500);
  await p.screenshot({ path: OUT + '/mobile-report.png', fullPage: true });
  check('mobile: no horizontal page overflow', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await go2('#/dispatch'); await p.screenshot({ path: OUT + '/mobile-dispatch.png', fullPage: true });

  // standalone (no existing / Morning Count blocks)
  const p2 = await browser.newPage(); await p2.setRequestInterception(true); p2.on('request', onReq);
  await p2.goto('http://test.local/solo#/dispatch', { waitUntil: 'load' }); await sleep(6000);
  check('standalone: own tile + own station toggle', await p2.$eval('a.dv-tile', a => a.getBoundingClientRect().width > 0 && !a.closest('#mc-root')));
  await p2.evaluate(() => { location.hash = '#/dispatch/dvic'; }); await sleep(1500);
  check('standalone: own station toggle shown', await p2.$eval('[data-dv="own"]', e => !e.hidden));

  check('no page errors', errs.length + errs2.length === 0, errs.concat(errs2).join(' | '));
  check('never posted to the live Form', !hits.includes('BLOCKED LIVE FORM'), hits.filter(h => h.includes('FORM') || h.includes('form')).join(','));
  console.log('blocked external hosts (existing block\'s own calls):', [...new Set(state.blocked.map(u => new URL(u).host))].join(', ') || 'none');
  await browser.close();
  const fails = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  fs.writeFileSync(__dirname + '/ui-results.json', JSON.stringify(results, null, 1));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
