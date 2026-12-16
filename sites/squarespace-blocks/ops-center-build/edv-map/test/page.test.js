// Page test: existing Operations Center block + Morning Count block + EDV block on one page.
// The "BRDZ EDV Data" sheet is FAKED here as gviz CSV and serves EXAMPLE snapshots only.
// No live site, sheet or script is touched. Map tiles are offline placeholders.
const puppeteer = require('/workspace/ops-center-build/test/node_modules/puppeteer-core');
const fs = require('fs'), path = require('path');
const { make } = require('./sample/make-sample.js');
const OUT = path.join(__dirname, 'screenshots'); fs.mkdirSync(OUT, { recursive: true });
const TILE_PNG = fs.readFileSync(path.join(__dirname, 'vendor', 'test-tile.png'));
const existing = fs.readFileSync('/workspace/ops-center-backup/operations-center-codeblock.html', 'utf8');
const mc = fs.readFileSync('/workspace/ops-center-build/morning-count-codeblock.html', 'utf8');
const dvic = fs.readFileSync('/workspace/ops-center-build/dvic/dvic-codeblock.html', 'utf8');
const lateRts = fs.readFileSync('/workspace/ops-center-build/late-rts/late-rts-codeblock.html', 'utf8');
const edvRaw = fs.readFileSync(path.join(__dirname, '../edv-map-codeblock.html'), 'utf8');
const FAKE_ID = 'TEST_EDV_SHEET_ID_0000000001';
const edv = edvRaw.replace('PASTE_EDV_SHEET_ID_HERE', FAKE_ID).replace('1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw', FAKE_ID)
  .replace('1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk', 'TEST_REQ_SHEET_ID_00000000002').replace(/https:\/\/docs\.google\.com\/forms\/d\/e\/[A-Za-z0-9_-]+\/formResponse/, 'http://forms.test.local/formResponse');   // refresh buttons: Form + Requests sheet are faked too
const wrap = blocks => `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper"><div class="sqs-row"><div class="sqs-col-12">${blocks.map(b => `<div class="sqs-block-code">${b}</div>`).join('')}</div></div></div></div></body></html>`;
const VENDOR = { 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js': ['leaflet.js', 'application/javascript'], 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css': ['leaflet.css', 'text/css'] };
const GVIZ = 'https://docs.google.com/spreadsheets/d/' + FAKE_ID + '/gviz/';
const HDR = 'date,builtAt,revision,json';
function today(tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function csvEscape(s) { s = String(s == null ? '' : s); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function sheetCsv(snap, date) {
  if (!snap) return HDR + '\n';
  return HDR + '\n' + [date || snap.date, snap.builtAt || '', snap.revision || 1, csvEscape(JSON.stringify(snap))].join(',') + '\n';
}
const d5 = today('America/New_York'), d4 = today('America/Chicago');
const state = { mode: 'data', hits: [], blocked: [], snaps: { DII5: make('DII5', d5).snapshot, DII4: make('DII4', d4).snapshot } };
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' :: ' + extra : '')); }
function reply(sheet) {
  const cors = { 'access-control-allow-origin': '*' };
  if (state.mode === 'fail') return { status: 500, headers: cors, body: 'x' };
  if (state.mode === 'html') return { status: 200, headers: cors, contentType: 'text/html', body: '<!doctype html><html>sign-in</html>' };
  const day = sheet === 'DII5' ? d5 : d4;
  let body;
  if (state.mode === 'empty') body = HDR + '\n';
  else if (state.mode === 'stale') body = sheetCsv(Object.assign({}, state.snaps[sheet], { date: '2020-01-01' }), '2020-01-01');
  else if (state.mode === 'nocharge') body = sheetCsv(make(sheet, day, { chargeUnavailable: true, revision: 2 }).snapshot, day);
  else body = sheetCsv(state.snaps[sheet], day);
  return { status: 200, headers: cors, contentType: 'text/csv', body: body };
}
async function setup(page, html) {
  await page.setRequestInterception(true);
  page.on('request', async req => {
    const u = req.url().split('#')[0];
    if (u === 'http://test.local/' || u === 'http://test.local/raw') return req.respond({ status: 200, contentType: 'text/html', body: html });
    if (u === 'http://test.local/favicon.ico') return req.respond({ status: 204, body: '' });
    if (VENDOR[u]) return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: VENDOR[u][1], body: fs.readFileSync(path.join(__dirname, 'vendor', VENDOR[u][0])) });
    if (u.startsWith('https://docs.google.com/spreadsheets/d/TEST_REQ_SHEET_ID_00000000002/gviz/')) return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'text/csv', body: 'Timestamp,request_id,type,station,route_code,status,rescuer,mode,requested_by,client_epoch\n' + (state.formRows || []).join('\n') + '\n' });
    if (u === 'http://forms.test.local/formResponse') { state.formPosts = (state.formPosts || 0) + 1; { const f = new URLSearchParams(req.postData() || ''); (state.formRows = state.formRows || []).push(['x', f.get('entry.1354800079'), f.get('entry.1652042874'), f.get('entry.491494939'), '', '', '', f.get('entry.979747064'), '', f.get('entry.693955874')].join(',')); } return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'text/html', body: 'ok' }); }
    if (u.startsWith(GVIZ)) { const sheet = new URL(u).searchParams.get('sheet'); state.hits.push(sheet); return req.respond(reply(sheet)); }
    if (/^https:\/\/tile\.openstreetmap\.org\//.test(u)) return req.respond({ status: 200, contentType: 'image/png', body: TILE_PNG });
    // The existing block's pullShared / refreshObc call route() on success, which
    // rebuilds the Dispatch grid via innerHTML (~1.5s for the OBC refresh). Stub a
    // successful response so the test can reproduce that wipe. Do not log the URL
    // (it can carry the block's key as a query param).
    if (/^https:\/\/script\.google\.com\//.test(u)) {
      return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: true, data: {}, found: {} }) });
    }
    if (u.startsWith('http://test.local') || u.startsWith('data:')) return req.continue();
    state.blocked.push(u); req.abort();
  });
}
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 });
  await setup(page, wrap([existing, mc, edv]));
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  // Console errors, except the sheet read that section E deliberately fails (mode 'fail') to test the error message.
  const cerrs = []; page.on('console', m => { if (m.type() === 'error' && !(state.mode === 'fail' && /status of 500/.test(m.text()) && /sheet=DII4/.test((m.location() || {}).url || ''))) cerrs.push(m.text()); });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }).catch(() => false);
  const txt = sel => page.$eval(sel, e => e.innerText).catch(() => '');
  const go = async h => { await page.evaluate(x => { location.hash = x; }, h); await sleep(900); };
  const waitTiles = async () => { await page.waitForFunction(() => [...document.querySelectorAll('.leaflet-tile')].every(i => i.complete), { timeout: 20000 }).catch(() => {}); await sleep(600); };

  await page.goto('http://test.local/#/', { waitUntil: 'load' }); await sleep(900);
  check('home: EDV block hidden', !(await vis('#edv-root')));
  await go('#/dispatch');
  check('dispatch: EDV tile visible', await vis('a.edv-tile'));
  check('dispatch: Morning Count tile still visible next to it', await vis('a.mc-tile'));
  const tilePlace = await page.evaluate(() => {
    const t = document.querySelector('a.edv-tile');
    const grid = document.querySelector('[data-mc-tools="1"]') || document.querySelector('#mc-root [data-mc="launch"] .mc-grid');
    const soon = grid && grid.querySelector('.bd-tile.bd-soon');
    const kids = grid ? [...grid.children] : [];
    return {
      inHook: !!(t && grid && grid.contains(t)),
      beforeSoon: !!(soon && t && kids.indexOf(t) >= 0 && kids.indexOf(t) < kids.indexOf(soon)),
      hook: grid ? (grid.getAttribute('data-mc-tools') || 'mc-grid') : null
    };
  });
  check('dispatch: EDV tile is in the shared tools grid, before More tools', tilePlace.inHook && tilePlace.beforeSoon, JSON.stringify(tilePlace));

  await page.screenshot({ path: OUT + '/01-dispatch-tiles.png', fullPage: true });
  await go('#/planning'); check('planning: EDV hidden', !(await vis('#edv-root')));

  // A. empty (no snapshot yet), DII4 default
  state.mode = 'empty'; state.hits = [];
  await go('#/dispatch'); await page.click('a.edv-tile'); await sleep(1200);
  check('tile -> #/dispatch/edv-map', (await page.evaluate(() => location.hash)) === '#/dispatch/edv-map');
  check('report visible; existing header toggle visible; existing bodies hidden; Morning Count hidden',
    await vis('#edv-root [data-edv="report"]') && await vis('#brdz-dash .bd-toggle') && !(await vis('#brdz-dash [data-view="dept"]')) && !(await vis('#mc-root')));
  check('A: "No EDV map yet for today." and no numbers/map', (await txt('[data-edv="empty"]')).startsWith('No EDV map yet for today.') && !(await vis('[data-edv="data"]')));
  check('A: fetched DII4 tab of the EDV sheet', state.hits.includes('DII4'), state.hits.join(','));
  check('A: empty state: first button is the read-only "↻ Reload"', (await txt('[data-edv="refresh"]')).trim() === '↻ Reload', await txt('[data-edv="refresh"]'));
  check('A: empty state: "⟳ Refresh map" + caption "Only if the scheduled pull failed" visible', (await txt('[data-edv="full"]')).trim() === '⟳ Refresh map' && (await vis('[data-edv="failnote"]')) && (await txt('[data-edv="failnote"]')).trim() === 'Only if the scheduled pull failed');
  await page.screenshot({ path: OUT + '/02-empty.png', fullPage: true });

  // B. EXAMPLE data DII4
  state.mode = 'data'; await page.click('[data-edv="refresh"]'); await sleep(2500); await waitTiles();
  const s4 = state.snaps.DII4;
  check('B: data visible + EXAMPLE DATA banner shown', await vis('[data-edv="data"]') && await vis('[data-edv="example"]'));
  check('B: with a map, buttons read "↻ Refresh charge status" and "⟳ Refresh map"', (await txt('[data-edv="refresh"]')).trim() === '↻ Refresh charge status' && (await txt('[data-edv="full"]')).trim() === '⟳ Refresh map', (await txt('[data-edv="refresh"]')) + ' | ' + (await txt('[data-edv="full"]')));
  check('B: Refresh map caption "Only if the scheduled pull failed" is visible and its tooltip matches', (await vis('[data-edv="failnote"]')) && (await txt('[data-edv="failnote"]')).trim() === 'Only if the scheduled pull failed' && /^Only if the scheduled pull failed/.test(await page.$eval('[data-edv="full"]', e => e.title)));
  await page.setViewport({ width: 1440, height: 900 }); await sleep(800);
  check('B: 1440px has no horizontal page overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await page.evaluate(() => document.documentElement.scrollWidth + '/' + window.innerWidth));
  await page.screenshot({ path: OUT + '/03b-example-1440-buttons.png' });
  await page.setViewport({ width: 1280, height: 900 }); await sleep(600);
  const lab = await page.$eval('[data-edv="map"]', e => [e.getAttribute('data-labels'), e.getAttribute('data-overlaps'), e.querySelectorAll('.edv-pill').length]);
  check('B: one pill per EDV route (' + s4.stats.n + '), zero overlaps', +lab[0] === s4.stats.n && lab[1] === '0' && lab[2] === s4.stats.n, JSON.stringify(lab));
  const cards = await page.$$eval('[data-edv="cards"] .edv-card', cs => cs.map(c => c.innerText.replace(/\n/g, ' | ')));
  check('B: cards show routes, range, avg from snapshot', cards[0].includes(String(s4.stats.n)) && cards[1].includes(s4.stats.lo + '–' + s4.stats.hi) && cards[2].includes(s4.stats.avg + ' mi'), JSON.stringify(cards));
  check('B: legend text', (await txt('.edv-legend')).includes('DII4 BRDZ') && (await txt('.edv-legend')).includes('Gas vans not shown'));
  const longLine = await txt('[data-edv="longest"]');
  check('B: 100+ mi line lists every long route (not only top 5)', longLine === 'Routes of 100+ planned miles (' + s4.longRoutes.length + '): ' + s4.longRoutes.map(r => r.code + ' ' + r.miles + ' mi').join(', ') && s4.longRoutes.length >= 6, longLine);
  check('B: mismatches listed (codes only)', /Left off the map/.test(await txt('[data-edv="mis"]')));
  const chips = await page.$$eval('.edv-chip .n', n => n.map(x => +x.textContent));
  check('B: charged / partly / uncharged / no reading chips match snapshot (maintenance vans included)', JSON.stringify(chips) === JSON.stringify([s4.charge.counts.ok, s4.charge.partly, s4.charge.counts.red, s4.charge.counts.noreading]), JSON.stringify(chips));
  const recs = await page.$$eval('[data-edv="charge"] tbody tr', rs => rs.map(r => [...r.children].map(c => c.textContent)));
  check('B: one rec row per 100+ mi route, with van name + VIN last 4', recs.length === s4.recommend.picks.length && recs.every((r, i) => { const p = s4.recommend.picks[i]; return r[0] === p.code && (p.van ? r[2] === p.van.name && r[3] === p.van.last4 : true); }), JSON.stringify(recs));
  check('B: maintenance van is not recommended for a long route', recs.every(r => r[2] !== 'EX-BISON'));
  const chargeTxt = await txt('[data-edv="charge"]');
  check('B: charge groups use existing labels; STC reminder', /Uncharged · Charge first/.test(chargeTxt) && /Short routes only \(avg route today/.test(chargeTxt) && /Keep off the longest routes/.test(chargeTxt) && /No reading/.test(chargeTxt) && /95% or higher/.test(chargeTxt));
  const bison = await page.$$eval('b.edv-van', ns => ns.filter(n => n.textContent === 'EX-BISON').map(n => ({ dot: !!n.querySelector('.edv-dot'), title: (n.querySelector('.edv-dot') || {}).title })));
  check('B: EX-BISON (in maintenance) has a red dot titled "In maintenance"', bison.length === 1 && bison[0].dot && bison[0].title === 'In maintenance', JSON.stringify(bison));
  check('B: maintenance legend is shown', /red dot on a van name means that van is in maintenance/i.test(chargeTxt));
  if (s4.recommend.uncovered) check('B: shortfall banner when not enough charged vans', new RegExp(s4.recommend.uncovered + ' of ' + s4.recommend.long + ' routes of 100\\+ mi').test(chargeTxt), chargeTxt.slice(0, 200));
  check('B: no driver names / full VINs / van GPS on page', !/SAMPLE PERSON|latitude|longitude/i.test(await txt('#edv-root')) && !/\b\d{6}\b/.test(chargeTxt));
  await page.screenshot({ path: OUT + '/03-example-DII4.png', fullPage: true });

  // C. toggle via the existing block's DII5 button
  state.hits = [];
  await page.click('#brdz-dash .bd-station[data-station="DII5"]'); await sleep(2500); await waitTiles();
  const s5 = state.snaps.DII5;
  check('C: follows toggle to DII5 and fetched DII5 tab', (await txt('[data-edv="st"]')) === 'DII5' && state.hits.includes('DII5'));
  const lab5 = await page.$eval('[data-edv="map"]', e => [e.getAttribute('data-labels'), e.getAttribute('data-overlaps')]);
  check('C: DII5 ' + s5.stats.n + ' pills, zero overlaps', +lab5[0] === s5.stats.n && lab5[1] === '0', JSON.stringify(lab5));
  check('C: times shown in ET', /\bET\b/.test(await txt('[data-edv="foot"]')));
  check('C: DII5 lists ' + s5.longRoutes.length + ' routes of 100+ mi and a shortfall of ' + s5.recommend.uncovered,
    /Routes of 100\+ planned miles \(/.test(await txt('[data-edv="longest"]')) && s5.recommend.uncovered > 0 &&
    new RegExp(s5.recommend.uncovered + ' of ' + s5.recommend.long + ' routes of 100\\+ mi').test(await txt('[data-edv="charge"]')));
  const bison5 = await page.$$eval('b.edv-van', ns => ns.filter(n => n.textContent === 'EX-BISON').map(n => !!n.querySelector('.edv-dot')));
  check('C: DII5 maintenance van also has a red dot', bison5[0] === true, JSON.stringify(bison5));
  await page.screenshot({ path: OUT + '/04-example-DII5.png', fullPage: true });
  await page.click('#brdz-dash .bd-station[data-station="DII4"]'); await sleep(1500);

  // D. FleetOS-only failure: map shows, charge panel unavailable
  state.mode = 'nocharge'; await page.click('[data-edv="refresh"]'); await sleep(2000); await waitTiles();
  check('D: map still shown when FleetOS failed', +(await page.$eval('[data-edv="map"]', e => e.getAttribute('data-labels'))) > 0);
  check('D: charge panel says unavailable with reason', /EDV charge check unavailable: Rivian FleetOS showed a sign-in page/.test(await txt('[data-edv="charge"]')));
  check('D: revision note shown', /Update 2/.test(await txt('[data-edv="foot"]')));
  await page.screenshot({ path: OUT + '/05-example-charge-unavailable.png', fullPage: true });

  // E. stale snapshot (yesterday) -> nothing shown; non-CSV reply; fetch failure + recovery
  state.mode = 'stale'; await page.click('[data-edv="refresh"]'); await sleep(1200);
  check('E: other-day snapshot is not shown (current day only)', !(await vis('[data-edv="data"]')) && /No EDV map yet/.test(await txt('[data-edv="empty"]')));
  state.mode = 'html'; await page.click('[data-edv="refresh"]'); await sleep(1200);
  check('E: non-CSV (sign-in HTML) -> error, no numbers', /Could not read the EDV map data/.test(await txt('[data-edv="status"]')) && !(await vis('[data-edv="data"]')));
  state.mode = 'fail'; await page.click('[data-edv="refresh"]'); await sleep(1200);
  check('E: fetch failure -> error, no numbers', /Could not read the EDV map data/.test(await txt('[data-edv="status"]')) && !(await vis('[data-edv="data"]')));
  state.mode = 'data'; await page.click('[data-edv="refresh"]'); await sleep(2000);
  check('E: recovers on Refresh; button re-enabled', await vis('[data-edv="data"]') && !(await page.$eval('[data-edv="refresh"]', b => b.disabled)));

  // F. leaving restores the existing pages
  await go('#/dispatch'); check('F: existing Dispatch page back', await vis('#brdz-dash [data-view="dept"]'));
  await go('#/'); check('F: home back, EDV hidden', await vis('#brdz-dash [data-view="home"]') && !(await vis('#edv-root')));

  // G. mobile
  await page.setViewport({ width: 390, height: 800 }); await go('#/dispatch/edv-map'); await sleep(2000); await waitTiles();
  check('G: mobile has no horizontal page overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check('G: mobile: both buttons and the "Only if the scheduled pull failed" caption are visible', (await vis('[data-edv="refresh"]')) && (await vis('[data-edv="full"]')) && (await vis('[data-edv="failnote"]')));
  check('G: mobile zero label overlaps', (await page.$eval('[data-edv="map"]', e => e.getAttribute('data-overlaps'))) === '0');
  await page.screenshot({ path: OUT + '/06-example-mobile.png', fullPage: true });

  // H1. a block still using the placeholder is unconfigured (no request)
  const unconfigured = edvRaw.replace('1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw', 'PASTE_EDV_SHEET_ID_HERE');
  const p2 = await browser.newPage(); await setup(p2, `<!doctype html><body>${unconfigured}</body>`); state.hits = [];
  await p2.goto('http://test.local/raw#/dispatch/edv-map', { waitUntil: 'load' }); await sleep(6000);
  check('H: unconfigured block says "Not connected yet." and makes no data request', /Not connected yet/.test(await p2.$eval('[data-edv="empty"]', e => e.innerText)) && state.hits.length === 0);
  check('H: standalone shows its own station toggle', await p2.$eval('[data-edv="own"]', e => !e.hidden));
  await p2.close();

  // I. Fresh load at #/dispatch (the live bug): the existing block renders Dispatch,
  // then pullShared and the 1.5s refreshObc call route() → renderDept, which replaces
  // .bd-grid via innerHTML. EDV must still be in the grid, after Morning Count, DVIC
  // and Late RTS, and before "More tools."
  const p3 = await browser.newPage();
  await p3.setViewport({ width: 1280, height: 900 });
  const errs3 = []; p3.on('pageerror', e => errs3.push(String(e)));
  await setup(p3, wrap([existing, mc, dvic, lateRts, edv]));
  await p3.goto('http://test.local/#/dispatch', { waitUntil: 'load' });
  await sleep(700);
  const vis3 = sel => p3.$eval(sel, e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }).catch(() => false);
  const orderOf = () => p3.evaluate(() => {
    const grid = document.querySelector('[data-mc-tools="1"]') || document.querySelector('#mc-root [data-mc="launch"] .mc-grid');
    return (grid ? [...grid.children] : []).map(n => {
      if (n.matches('a.mc-tile, [data-mc="tile"]')) return 'mc';
      if (n.matches('a.dv-tile, [data-dv="tile"]')) return 'dvic';
      if (n.matches('a.lr-tile, [data-lr="tile"]')) return 'lr';
      if (n.matches('a.edv-tile, [data-edv="tile"]')) return 'edv';
      if (n.classList.contains('bd-soon')) return 'soon';
      return (n.className || n.tagName || '').toString().split(' ')[0] || '?';
    });
  });
  check('I: direct #/dispatch load shows the EDV tile', await vis3('a.edv-tile'));
  await sleep(2500); // past the existing block's 1.5s refreshObc → route() rebuild
  const order = await orderOf();
  check('I: EDV tile still visible after the existing block rebuilt the Dispatch grid', await vis3('a.edv-tile'));
  check('I: DVIC and Late RTS tiles also still visible', await vis3('a.dv-tile, [data-dv="tile"]') && await vis3('a.lr-tile, [data-lr="tile"]'));
  check('I: tile order is Morning Count, DVIC, Late RTS, EDV, More tools', order.join(',') === 'mc,dvic,lr,edv,soon', JSON.stringify(order));
  check('I: no page errors on the direct-load page', errs3.length === 0, errs3.join(' | '));
  await p3.screenshot({ path: OUT + '/07-direct-dispatch-after-rebuild.png', fullPage: true });
  await p3.close();

  check('no page errors', errs.length === 0, errs.join(' | '));
  check('no console errors', cerrs.length === 0, cerrs.slice(0, 3).join(' | '));
  console.log('blocked external hosts (existing block\'s own calls, aborted):', [...new Set(state.blocked.map(u => new URL(u).host))].join(', ') || 'none');
  await browser.close();
  const fails = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - fails}/${results.length} page checks passed`);
  fs.writeFileSync(path.join(__dirname, 'page-results.json'), JSON.stringify(results, null, 1));
  process.exit(fails ? 1 : 0);
})();
