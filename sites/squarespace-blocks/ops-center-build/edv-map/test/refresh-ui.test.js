// Headless Chrome test of the EDV block's two on-demand refresh buttons (Refresh charge status + Refresh map fail-safe).
// EDV block alone on a page. EVERYTHING external is faked: the "BRDZ EDV Data" gviz sheet (incl. RefreshStatus), the Requests sheet, the
// Google Form POST and the map tiles. The fake "watcher" is played by this test (it edits the fake sheets). No live site, sheet, Form, Slack,
// Cortex or FleetOS is contacted; anything else is aborted and reported.
const puppeteer = require('/workspace/ops-center-build/test/node_modules/puppeteer-core');
const fs = require('fs'), path = require('path');
const { make } = require('./sample/make-sample.js');
const OUT = path.join(__dirname, 'screenshots'); fs.mkdirSync(OUT, { recursive: true });
const TILE_PNG = fs.readFileSync(path.join(__dirname, 'vendor', 'test-tile.png'));
const raw = fs.readFileSync(path.join(__dirname, '../edv-map-codeblock.html'), 'utf8');
const FAKE_ID = 'TEST_EDV_SHEET_ID_0000000001', FAKE_REQ = 'TEST_REQ_SHEET_ID_00000000002', FAKE_FORM = 'http://forms.test.local/formResponse';
function variant(o) {
  let h = raw.replace('1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw', FAKE_ID).replace('1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk', FAKE_REQ)
    .replace(/https:\/\/docs\.google\.com\/forms\/d\/e\/[A-Za-z0-9_-]+\/formResponse/, FAKE_FORM);
  h = h.replace('POLL_MS = 20000', 'POLL_MS = ' + (o.poll || 700));
  if (o.auto) h = h.replace('AUTO_MS = 300000', 'AUTO_MS = ' + o.auto);
  if (o.timeout) h = h.replace('TIMEOUT_MS = { charge: 12 * 60000, full: 25 * 60000 }', 'TIMEOUT_MS = { charge: ' + o.timeout + ', full: ' + o.timeout + ' }');
  return h;
}
const ENTRY = { request_id: '1354800079', type: '1652042874', station: '491494939', route_code: '899486395', status: '92776573', rescuer: '642649876', mode: '979747064', requested_by: '1068644355', client_epoch: '693955874' };
const wrap = html => '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper">' + html + '</div></div></body></html>';
const VENDOR = { 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js': ['leaflet.js', 'application/javascript'], 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css': ['leaflet.css', 'text/css'] };
const HDR = 'date,builtAt,revision,json';
const csvEscape = s => { s = String(s == null ? '' : s); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const today = tz => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const d5 = today('America/New_York');
const results = []; const check = (n, ok, x) => { results.push({ name: n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (!ok && x ? ' :: ' + x : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function freshState() {
  const base = make('DII5', d5).snapshot;
  return { snap: { DII5: base, DII4: null }, reqRows: [], statRows: [], posts: [], gv: [], blocked: [], formMode: 'ok', original: base };
}
let state = freshState();
const sheetCsv = s => HDR + '\n' + (s ? [s.date, s.builtAt || '', s.revision || 1, csvEscape(JSON.stringify(s))].join(',') + '\n' : '');
async function setup(page) {
  await page.setRequestInterception(true);
  page.on('request', async req => {
    const u = req.url().split('#')[0], cors = { 'access-control-allow-origin': '*' };
    if (u === 'http://test.local/') return req.respond({ status: 200, contentType: 'text/html', body: state.html });
    if (VENDOR[u]) return req.respond({ status: 200, headers: cors, contentType: VENDOR[u][1], body: fs.readFileSync(path.join(__dirname, 'vendor', VENDOR[u][0])) });
    if (u.startsWith('https://docs.google.com/spreadsheets/d/' + FAKE_ID + '/gviz/')) {
      const tab = new URL(u).searchParams.get('sheet'); state.gv.push(tab);
      if (tab === 'RefreshStatus') return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: 'request_id,station,date,mode,status,status_at_iso,detail\n' + state.statRows.map(r => r.map(csvEscape).join(',')).join('\n') + '\n' });
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: sheetCsv(state.snap[tab]) });
    }
    if (u.startsWith('https://docs.google.com/spreadsheets/d/' + FAKE_REQ + '/gviz/')) {
      state.gv.push('Requests');
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: 'Timestamp,request_id,type,station,route_code,status,rescuer,mode,requested_by,client_epoch\n' + state.reqRows.map(r => r.map(csvEscape).join(',')).join('\n') + '\n' });
    }
    if (u === FAKE_FORM && req.method() === 'POST') {
      if (state.formMode === 'fail') return req.abort();
      const f = new URLSearchParams(req.postData() || ''), o = {}; Object.keys(ENTRY).forEach(k => { o[k] = f.get('entry.' + ENTRY[k]); });
      state.posts.push(o);
      state.reqRows.push([new Date().toISOString(), o.request_id, o.type, o.station, o.route_code, o.status, o.rescuer, o.mode, o.requested_by, o.client_epoch]);
      return req.respond({ status: 200, headers: cors, contentType: 'text/html', body: 'ok' });
    }
    if (/^https:\/\/tile\.openstreetmap\.org\//.test(u)) return req.respond({ status: 200, contentType: 'image/png', body: TILE_PNG });
    if (u === 'http://test.local/favicon.ico') return req.respond({ status: 204, body: '' });
    if (u.startsWith('http://test.local') || u.startsWith('data:')) return req.continue();
    state.blocked.push(u.replace(/\?.*$/, '')); req.abort();
  });
}
const hits = tab => state.gv.filter(x => x === tab).length;
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const errs = [], newPage = async (o, st) => {
    state = Object.assign(freshState(), st || {}); state.html = wrap(variant(o || {}));
    const ctx = await (browser.createBrowserContext ? browser.createBrowserContext() : browser.createIncognitoBrowserContext()); const page = await ctx.newPage(); await page.setViewport({ width: 1280, height: 1000 });
    page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !(state.formMode === 'fail' && /Failed to load resource/.test(m.text()))) errs.push('console: ' + m.text()); });
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('brdzStation', 'DII5'); } catch (e) {} });
    await setup(page); await page.goto('http://test.local/#/dispatch/edv-map', { waitUntil: 'load' }); await sleep(1500);
    return page;
  };
  const txt = (page, sel) => page.$eval(sel, e => e.innerText).catch(() => '');
  const vis = (page, sel) => page.$eval(sel, e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }).catch(() => false);
  const chip = (page, c) => txt(page, '.edv-chip.' + c + ' .n');
  const waitFor = async (fn, ms) => { const end = Date.now() + (ms || 6000); while (Date.now() < end) { if (await fn()) return true; await sleep(150); } return false; };

  // ---- A: labels, two clearly different times, two distinct buttons ----
  let page = await newPage({});
  const st0 = await txt(page, '[data-edv="status"]'), ch0 = state.snap.DII5.charge.readAt;
  check('A: status line separates "Sheet loaded <now>" from "FleetOS charge <read time>"', /^Sheet loaded \d{1,2}:\d{2} (AM|PM) ET · FleetOS charge 8:58 AM ET$/.test(st0), st0);
  check('A: the old misleading "Checked <time>" wording is gone', !/Checked/.test(st0 + await txt(page, '[data-edv="report"]')));
  const b1 = await txt(page, '[data-edv="refresh"]'), b2 = await txt(page, '[data-edv="full"]');
  check('A: two clearly labeled, different buttons (Refresh charge status / Refresh map)', b1.trim() === '↻ Refresh charge status' && b2.trim() === '⟳ Refresh map' && b1 !== b2, b1 + ' | ' + b2);
  check('A: both buttons visible and enabled', (await vis(page, '[data-edv="refresh"]')) && (await vis(page, '[data-edv="full"]')) && !(await page.$eval('[data-edv="refresh"]', b => b.disabled)) && !(await page.$eval('[data-edv="full"]', b => b.disabled)));
  check('A: Refresh map has the visible caption "Only if the scheduled pull failed"', (await vis(page, '[data-edv="failnote"]')) && (await txt(page, '[data-edv="failnote"]')).trim() === 'Only if the scheduled pull failed', await txt(page, '[data-edv="failnote"]'));
  check('A: Refresh map tooltip says "Only if the scheduled pull failed"', /^Only if the scheduled pull failed/.test(await page.$eval('[data-edv="full"]', e => e.title)), await page.$eval('[data-edv="full"]', e => e.title));
  check('A: help line explains the difference', /Refresh charge status:.*Refresh map: only if the scheduled pull failed at the time it was supposed to run/.test((await txt(page, '[data-edv="help"]')).replace(/\n/g, ' ')));
  check('A: footer/charge panel say "FleetOS read 8:58 AM ET"', /Rivian FleetOS read 8:58 AM ET/.test(await txt(page, '[data-edv="charge"]')));
  check('A: loading the page sent no request', state.posts.length === 0);
  const okBefore = await chip(page, 'ok'), redBefore = await chip(page, 'red');
  const overflow = () => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, right: Math.max(...[...document.querySelectorAll('.edv-actions button, [data-edv="failnote"]')].map(e => e.getBoundingClientRect().right)) }));
  for (const w of [1440, 390]) {
    await page.setViewport({ width: w, height: 900 }); await sleep(700);
    const o = await overflow();
    check('A: ' + w + 'px: no horizontal overflow, buttons + caption inside the viewport', o.sw <= o.iw + 1 && o.right <= o.iw + 1 && (await vis(page, '[data-edv="refresh"]')) && (await vis(page, '[data-edv="full"]')) && (await vis(page, '[data-edv="failnote"]')), JSON.stringify(o));
    await page.screenshot({ path: path.join(OUT, 'refresh-buttons-' + w + '.png'), clip: { x: 0, y: 0, width: w, height: 420 } });
  }
  await page.setViewport({ width: 1280, height: 1000 }); await sleep(500);

  // ---- B: Refresh charge ----
  const gv0 = hits('DII5');
  await page.click('[data-edv="refresh"]'); await waitFor(async () => state.posts.length === 1, 4000);
  check('B: click sends exactly one Form request: type edv-refresh, mode charge, station DII5', state.posts.length === 1 && state.posts[0].type === 'edv-refresh' && state.posts[0].mode === 'charge' && state.posts[0].station === 'DII5' && /^edv[a-z0-9]+$/.test(state.posts[0].request_id) && Math.abs(+state.posts[0].client_epoch - Date.now()) < 20000, JSON.stringify(state.posts));
  check('B: no secret/extra fields in the request (only the 9 form fields, empty status/rescuer/route_code)', Object.keys(state.posts[0] || {}).length === 9 && !state.posts[0].status && !state.posts[0].rescuer && !state.posts[0].route_code);
  await waitFor(async () => /Charge refresh requested/.test(await txt(page, '[data-edv="req"]')), 6000);
  const rq = await txt(page, '[data-edv="req"]');
  check('B: feedback "Charge refresh requested <time> ET — usually updates in 2–5 min."', /^Charge refresh requested \d{1,2}:\d{2} (AM|PM) ET — usually updates in 2–5 min\.$/.test(rq), rq);
  check('B: the click also reloaded the sheet', hits('DII5') > gv0);
  await page.screenshot({ path: path.join(OUT, 'refresh-charge-requested.png') });
  const posts1 = state.posts.length; await page.click('[data-edv="refresh"]'); await sleep(900);
  check('B: pressing again while waiting does NOT send a second request', state.posts.length === posts1 && /Charge refresh requested .*Already requested — still waiting\./.test(await txt(page, '[data-edv="req"]')), await txt(page, '[data-edv="req"]'));
  state.statRows.push([state.posts[0].request_id, 'DII5', d5, 'charge', 'running', new Date().toISOString(), 'charge refresh: reading Rivian FleetOS now']);
  check('B: running status shows "reading Rivian FleetOS now"', await waitFor(async () => /reading Rivian FleetOS now/.test(await txt(page, '[data-edv="req"]')), 5000), await txt(page, '[data-edv="req"]'));
  // watcher answers: new charge numbers (one red van becomes charged), newer readAt
  const nxt = JSON.parse(JSON.stringify(state.snap.DII5)), newRead = new Date(Date.now() - 60000).toISOString();
  const red = nxt.charge.vans.find(v => v.flag === 'red'); red.flag = 'ok'; red.dte = 140; red.soc = 90; red.safe = 113;
  nxt.charge.counts.red--; nxt.charge.counts.ok++; nxt.charge.uncharged--; nxt.charge.charged++; nxt.charge.readAt = newRead; nxt.chargeRefresh = { n: 1, at: new Date().toISOString(), mode: 'charge' };
  state.snap.DII5 = nxt;
  check('B: when a newer charge.readAt arrives the page says "Charge updated — FleetOS read <new time>" (good style)', await waitFor(async () => /^Charge updated — FleetOS read \d{1,2}:\d{2} (AM|PM) ET\.$/.test(await txt(page, '[data-edv="req"]')), 6000), await txt(page, '[data-edv="req"]'));
  const okAfter = await chip(page, 'ok'), redAfter = await chip(page, 'red');
  check('B: charge numbers on the page changed (charged +1, uncharged -1)', +okAfter === +okBefore + 1 && +redAfter === +redBefore - 1, [okBefore, okAfter, redBefore, redAfter].join(','));
  const st1 = await txt(page, '[data-edv="status"]'), expectT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(new Date(newRead));
  check('B: status line now shows the NEW FleetOS time, not just "checked now"', st1.includes('FleetOS charge ' + expectT + ' ET') && !st1.includes('8:58 AM'), st1);
  check('B: footer says "Charge refreshed on request"', /Charge refreshed on request/.test(await txt(page, '[data-edv="foot"]')));
  check('B: routes/map still shown after the charge refresh', await vis(page, '[data-edv="map"]') && (await page.$$('.edv-pill')).length > 0);
  await sleep(300); const hA = hits('DII5'), sA = hits('RefreshStatus'); await sleep(2200);
  check('B: polling stops once the new data arrived', hits('DII5') === hA && hits('RefreshStatus') === sA, hits('DII5') + ' vs ' + hA);
  check('B: still exactly one request total (polling never requests)', state.posts.length === 1);
  await page.screenshot({ path: path.join(OUT, 'refresh-charge-done.png') });

  // ---- C: rejected / failed feedback and the fail-safe pointer ----
  await page.click('[data-edv="refresh"]'); await waitFor(async () => state.posts.length === 2, 4000); await sleep(600);
  state.statRows.push([state.posts[1].request_id, 'DII5', d5, 'charge', 'rejected', new Date().toISOString(), 'FleetOS charge was read 2 min before the request (8:58 AM); try again from 9:03 AM']);
  check('C: a rejected request shows the reason and points to Refresh map', await waitFor(async () => /Charge refresh did not go through: FleetOS charge was read 2 min before.*If the scheduled pull failed, press Refresh map/.test(await txt(page, '[data-edv="req"]')), 6000), await txt(page, '[data-edv="req"]'));
  check('C: failure style (bad) and buttons usable again', (await page.$eval('[data-edv="req"]', e => e.classList.contains('bad'))) && !(await page.$eval('[data-edv="refresh"]', b => b.disabled)));

  // ---- D: fail-safe Refresh map, with a row, supersedes a charge wait ----
  await page.click('[data-edv="refresh"]'); await waitFor(async () => state.posts.length === 3, 4000); await sleep(500);
  await page.click('[data-edv="full"]'); await waitFor(async () => state.posts.length === 4, 6000);
  check('D: Refresh map sends its own request (mode full) even while a charge refresh waits', state.posts.length === 4 && state.posts[3].mode === 'full' && state.posts[3].station === 'DII5' && state.posts[3].type === 'edv-refresh', JSON.stringify(state.posts.map(p => p.mode)));
  await waitFor(async () => /Refresh map requested/.test(await txt(page, '[data-edv="req"]')), 5000);
  check('D: feedback says Refresh map requested, 5–15 min', /^Refresh map requested .* ET — rebuilding the map and charge usually takes 5–15 min\.$/.test(await txt(page, '[data-edv="req"]')), await txt(page, '[data-edv="req"]'));
  state.statRows.push([state.posts[2].request_id, 'DII5', d5, 'charge', 'merged', new Date().toISOString(), 'covered by the full refresh']);
  state.statRows.push([state.posts[3].request_id, 'DII5', d5, 'full', 'running', new Date().toISOString(), 'full refresh: rebuilding the map and charge now']);
  check('D: running status says rebuilding the map and charge', await waitFor(async () => /Refresh map running: rebuilding the map and charge now/.test(await txt(page, '[data-edv="req"]')), 5000), await txt(page, '[data-edv="req"]'));
  const full = make('DII5', d5, { revision: 2 }).snapshot; full.builtAt = new Date().toISOString(); full.charge.readAt = new Date().toISOString(); full.stats.n; state.snap.DII5 = full;
  check('D: a rebuilt map (newer builtAt) ends the wait: "Refresh map finished — map built … FleetOS charge …"', await waitFor(async () => /^Refresh map finished — map built \d{1,2}:\d{2} (AM|PM) ET, FleetOS charge \d{1,2}:\d{2} (AM|PM) ET\.$/.test(await txt(page, '[data-edv="req"]')), 7000), await txt(page, '[data-edv="req"]'));
  check('D: page shows the rebuilt map (Update 2 note)', /Update 2/.test(await txt(page, '[data-edv="foot"]')));
  await page.close();

  // ---- E: empty state: Refresh map is available and builds today's map ----
  page = await newPage({}, { snap: { DII5: null, DII4: null } });
  check('E: empty state shows "No EDV map yet for today."', /No EDV map yet for today\./.test(await txt(page, '[data-edv="empty"]')));
  check('E: empty state: Refresh map is visible and mentioned as only if the scheduled pull failed', (await vis(page, '[data-edv="full"]')) && (await vis(page, '[data-edv="failnote"]')) && /If the scheduled pull failed, you can press Refresh map to build it now/.test(await txt(page, '[data-edv="empty"]')));
  check('E: empty state: the first button is a plain "Reload" (no charge to refresh yet)', /Reload/.test(await txt(page, '[data-edv="refresh"]')) && !/Refresh charge status/.test(await txt(page, '[data-edv="refresh"]')));
  await page.screenshot({ path: path.join(OUT, 'refresh-empty-state.png') });
  await page.click('[data-edv="refresh"]'); await sleep(900);
  check('E: Reload on an empty map only re-reads the sheet (no request)', state.posts.length === 0);
  await page.click('[data-edv="full"]'); await waitFor(async () => state.posts.length === 1, 6000);
  check('E: Refresh map from the empty state sends mode full for DII5', state.posts.length === 1 && state.posts[0].mode === 'full' && state.posts[0].station === 'DII5', JSON.stringify(state.posts));
  await waitFor(async () => /Refresh map requested/.test(await txt(page, '[data-edv="req"]')), 5000);
  check('E: it keeps waiting while the map is still missing', /Refresh map requested/.test(await txt(page, '[data-edv="req"]')) && !(await vis(page, '[data-edv="data"]')));
  const built = make('DII5', d5).snapshot; built.builtAt = new Date().toISOString(); state.snap.DII5 = built;
  check('E: when the row appears: "Refresh map finished", map + charge shown', await waitFor(async () => /^Refresh map finished/.test(await txt(page, '[data-edv="req"]')) && await vis(page, '[data-edv="data"]'), 7000), await txt(page, '[data-edv="req"]'));
  check('E: first button becomes "Refresh charge status" once a map exists', /Refresh charge status/.test(await txt(page, '[data-edv="refresh"]')));
  await page.close();

  // ---- F: failed Refresh map (e.g. Amazon file not posted) ----
  page = await newPage({}, { snap: { DII5: null, DII4: null } });
  await page.click('[data-edv="full"]'); await waitFor(async () => state.posts.length === 1, 6000); await sleep(600);
  state.statRows.push([state.posts[0].request_id, 'DII5', d5, 'full', 'failed', new Date().toISOString(), "Amazon has not posted today's miles file yet"]);
  check('F: a failed Refresh map shows the reason and says to try again', await waitFor(async () => /Refresh map did not go through: Amazon has not posted today's miles file yet\. Try again in a few minutes\./.test(await txt(page, '[data-edv="req"]')), 6000), await txt(page, '[data-edv="req"]'));
  await page.close();

  // ---- G: resume after a page reload; station switch clears it ----
  page = await newPage({});
  await page.click('[data-edv="refresh"]'); await waitFor(async () => state.posts.length === 1, 5000); await sleep(900);
  await page.reload({ waitUntil: 'load' }); await sleep(2200);
  check('G: after a page reload the pending request is picked up again (no new request)', /Charge refresh requested/.test(await txt(page, '[data-edv="req"]')) && state.posts.length === 1, await txt(page, '[data-edv="req"]'));
  await page.evaluate(() => { document.querySelector('[data-edv="own"]').hidden = false; });
  await page.click('[data-edv="own"] button[data-st="DII4"]'); await sleep(900);
  check('G: switching station clears the other station\'s request note', (await txt(page, '[data-edv="req"]')) === '' && state.posts.length === 1);
  await page.close();

  // ---- H: Form unreachable ----
  page = await newPage({}, { formMode: 'fail' });
  await page.click('[data-edv="refresh"]'); await sleep(2500);
  check('H: if the request cannot be sent, the page says so and keeps the old data visible', /Charge refresh could not be sent/.test(await txt(page, '[data-edv="req"]')) && await vis(page, '[data-edv="data"]'), await txt(page, '[data-edv="req"]'));
  check('H: buttons usable again after a failed send', !(await page.$eval('[data-edv="refresh"]', b => b.disabled)) && !(await page.$eval('[data-edv="full"]', b => b.disabled)));
  await page.close();

  // ---- I: timeout ----
  page = await newPage({ timeout: 3000 });
  await page.click('[data-edv="refresh"]'); await waitFor(async () => state.posts.length === 1, 5000);
  check('I: no answer = stops cleanly with a fail-safe hint (no endless polling)', await waitFor(async () => /No update yet after .*If the scheduled pull failed, press Refresh map\./.test(await txt(page, '[data-edv="req"]')), 9000), await txt(page, '[data-edv="req"]'));
  const hT = hits('RefreshStatus'); await sleep(2200);
  check('I: polling stopped after the timeout', hits('RefreshStatus') === hT);
  await page.close();

  // ---- J: passive 5-minute auto-reload is read-only and ONLY while waiting for today's first report ----
  page = await newPage({ auto: 1200 });
  const g0 = hits('DII5'); await sleep(4300);
  check("J: once today's report is loaded, the auto-recheck STOPS (no sheet re-reads)", hits('DII5') === g0, hits('DII5') - g0);
  check('J: the loaded report stays on screen', await vis(page, '[data-edv="data"]'));
  await page.close();

  page = await newPage({ auto: 1200 }, { snap: { DII5: null, DII4: null } });
  const e0 = hits('DII5'); await sleep(4300);
  check("J: while today's report is missing, the auto-recheck keeps re-reading the sheet", hits('DII5') >= e0 + 3, hits('DII5') - e0);
  const appear = make('DII5', d5).snapshot; appear.builtAt = new Date().toISOString(); state.snap.DII5 = appear;
  check("J: the auto-recheck picks up today's report when it appears (no click)", await waitFor(async () => await vis(page, '[data-edv="data"]'), 5000));
  await sleep(600); const a0 = hits('DII5'); await sleep(4300);
  check('J: after that first report loads, the auto-recheck stops again', hits('DII5') === a0, hits('DII5') - a0);
  check('J: auto-reload NEVER sends a refresh request (no Form POST, no Requests read)', state.posts.length === 0 && hits('Requests') === 0 && hits('RefreshStatus') === 0, JSON.stringify({ posts: state.posts.length, req: hits('Requests'), st: hits('RefreshStatus') }));
  await page.close();

  check('zero page/console errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  check('no external hosts contacted (everything faked)', state.blocked.length === 0, state.blocked.join(','));
  await browser.close();
  const failed = results.filter(x => !x.ok).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' refresh UI checks passed');
  fs.writeFileSync(path.join(__dirname, 'refresh-ui-results.json'), JSON.stringify({ total: results.length, failed, results }, null, 1));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('refresh-ui test crashed:', e); process.exit(2); });
