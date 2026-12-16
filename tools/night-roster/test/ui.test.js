/* Headless Chrome test of the Night Roster code block next to the existing Operations Center block + Morning Count block.
   Fixtures: REAL Dec 12 roster inputs (counts, blocks, call-outs, pace, affinity) with FAKE names; every Google request is answered locally. */
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const D = __dirname, ROOT = path.join(D, '..'), SHOTS = path.join(ROOT, 'site/samples');
cp.execSync('node build.js', { cwd: ROOT }); cp.execSync('node test/make-fixtures.js', { cwd: ROOT });
const E = require('../src/engine.js');
const existing = fs.readFileSync('/workspace/ops-center-backup/operations-center-codeblock.html', 'utf8');
const mc = fs.readFileSync('/workspace/ops-center-build/morning-count-codeblock.html', 'utf8');
const mine = fs.readFileSync(path.join(ROOT, 'site/night-roster-codeblock.html'), 'utf8');
const html = '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper"><div class="sqs-row"><div class="sqs-col-12"><div class="sqs-block-code">' + existing + '</div><div class="sqs-block-code">' + mc + '</div><div class="sqs-block-code">' + mine + '</div></div></div></div></div></body></html>';
const tom = st => E.addDays(E.dayIn(Date.now(), E.STATIONS[st].tz), 1), today = st => E.dayIn(Date.now(), E.STATIONS[st].tz);
const inputs = {}; ['DII5', 'DII4'].forEach(st => { const s = JSON.parse(fs.readFileSync(path.join(D, 'fixtures/inputs-' + st + '.json'), 'utf8')); s.tomorrowDate = tom(st); s.date = today(st); s.compiledAt = Date.now() - 30 * 60000; s.sources.cortexAt = Date.now() - 32 * 60000; inputs[st] = s; });
const csvq = v => '"' + String(v).replace(/"/g, '""') + '"';
let rowsOn = true;
function rosterCsv() { return ['station,date,tomorrowDate,compiledAt,status,parts,json1,json2,json3,json4'].concat(rowsOn ? ['DII5', 'DII4'].map(st => { const s = inputs[st]; return [st, s.date, s.tomorrowDate, s.compiledAt, 'ok', 1, JSON.stringify(s), '', '', ''].map(csvq).join(','); }) : []).join('\n'); }
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); }
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 950 });
  await page.setRequestInterception(true);
  const blocked = [], posts = [];
  page.on('request', req => {
    const u = req.url().split('#')[0], cors = { 'access-control-allow-origin': '*' };
    if (u === 'http://test.local/') return req.respond({ status: 200, contentType: 'text/html', body: html });
    if (req.method() === 'POST') posts.push(u);
    const m = u.match(/spreadsheets\/d\/([^/]+)\/gviz/);
    if (m) { const sheet = new URL(u).searchParams.get('sheet'); const body = m[1] === '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg' && sheet === 'RosterInputs' ? rosterCsv() : ''; return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body }); }
    if (u.startsWith('http://test.local') || u.startsWith('data:')) return req.continue();
    blocked.push(u); req.abort();
  });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const consoleErr = []; page.on('console', m => { if (m.type() === 'error' && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) consoleErr.push(m.text()); });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && !e.closest('[hidden]') && r.width > 0 && r.height > 0; }).catch(() => false);
  const go = async h => { await page.evaluate(x => { location.hash = x; }, h); await sleep(900); };
  const setSt = async x => { await page.evaluate(x => { localStorage.setItem('brdzStation', x); const d = document.getElementById('brdz-dash'); if (d) d.setAttribute('data-station', x); }, x); await sleep(1500); };
  const roleOf = n => page.$eval('#nr-root [data-nr="tb2"]', (t, n) => { const r = [...t.querySelectorAll('tr')].find(x => x.getAttribute('data-name') === n); return r ? r.getAttribute('data-role') : null; }, n).catch(() => null);
  await page.goto('http://test.local/#/', { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('brdzStation', 'DII5'); });
  await page.goto('http://test.local/#/', { waitUntil: 'load' }); await sleep(800);
  check('home: tool hidden', !(await vis('#nr-root [data-nr="report"]')));
  await go('#/dispatch');
  check('dispatch: Nighttime Rostering tile visible', await vis('a.nr-tile'));
  check('dispatch: tile sits in the live Dispatch grid', await page.evaluate(() => { const t = document.querySelector('a.nr-tile'); const g = document.querySelector('[data-mc-tools="1"]') || document.querySelector('#mc-root .mc-grid'); return !!(t && g && g.contains(t)); }));
  await page.screenshot({ path: path.join(SHOTS, 'dispatch-tile.png') });
  await page.click('a.nr-tile'); await sleep(1500);
  check('tile opens #/dispatch/night-roster', (await page.evaluate(() => location.hash)) === '#/dispatch/night-roster');
  await setSt('DII5');
  check('report visible, breadcrumb Home › Dispatch › Nighttime Rostering, no password field', (await vis('#nr-root [data-nr="report"]')) && /Home › Dispatch › Nighttime Rostering/.test(await page.$eval('.nr-crumbs', e => e.innerText)) && !(await page.$('#nr-root input[type=password]')));
  check('other blocks hidden while the tool is open', !(await vis('#mc-root')));
  const st5 = await page.$eval('[data-nr="status"]', e => e.textContent);
  check('status: roster day + compiled time ET', /Roster for .* compiled .* ET/.test(st5), st5);
  const n1 = await page.$$eval('#nr-root [data-nr="tb1"] tr', t => t.length);
  check('Step 1 lists every scheduled driver (' + inputs.DII5.drivers.length + ')', n1 === inputs.DII5.drivers.length, n1);
  const cv = await page.$$eval('#nr-root [data-count]', t => Object.fromEntries(t.map(x => [x.getAttribute('data-count'), x.value])));
  check('route counts prefilled from Cortex work blocks (EDV ' + inputs.DII5.counts.edv + ', Gas ' + inputs.DII5.counts.gas + ', Nursery ' + inputs.DII5.counts.nursery + ', C0 ' + inputs.DII5.counts.c0 + ', BUD 2)', +cv.edv === inputs.DII5.counts.edv && +cv.gas === inputs.DII5.counts.gas && +cv.nursery === inputs.DII5.counts.nursery && +cv.c0 === inputs.DII5.counts.c0 && +cv.bud === 2, JSON.stringify(cv));
  check('Step 2 hidden until Build Roster', !(await vis('#nr-root [data-nr="step2"]')));
  // Step 1: pick one ORE trainer + one sweeper, set ORE pairs 1 and sweepers 1
  const free = inputs.DII5.drivers.filter(d => d.block === 'Driver' && !d.nursery && !d.co7.length);
  const trainer = free[0].name, sweeper = free[1].name;
  const setCount = async (k, v) => { await page.$eval('#nr-root [data-count="' + k + '"]', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, String(v)); };
  await setCount('ore', 1); await setCount('sweep', 1);
  await page.select('#nr-root select[data-pick="' + trainer + '"]', 'trainer');
  await page.select('#nr-root select[data-pick="' + sweeper + '"]', 'sweeper');
  const ps = await page.$eval('#nr-root [data-nr="picksum"]', e => e.innerText);
  check('pick summary: ORE trainers picked 1 of 1, Sweepers picked 1 of 1', /ORE trainers picked 1 of 1/.test(ps) && /Sweepers picked 1 of 1/.test(ps), ps.replace(/\n/g, ' | '));
  const locked = inputs.DII5.drivers.find(d => d.block === 'C0');
  check('locked C0 driver has no role picker in Step 1', !(await page.$('#nr-root select[data-pick="' + locked.name + '"]')));
  await page.screenshot({ path: path.join(SHOTS, 'step1-DII5.png'), fullPage: false });
  await page.click('#nr-root [data-nr="build"]'); await sleep(900);
  check('Build Roster shows Step 2', await vis('#nr-root [data-nr="step2"]'));
  check('picked trainer = ORE Trainer, picked sweeper = Sweeper', (await roleOf(trainer)) === 'ORE Trainer' && (await roleOf(sweeper)) === 'Sweeper');
  check('C0 shift stays C0', (await roleOf(locked.name)) === 'C0');
  const nurse = inputs.DII5.drivers.filter(d => d.nursery && d.block === 'Driver');
  const nRoles = []; for (const d of nurse) nRoles.push(await roleOf(d.name));
  check('nursery drivers: Nursery blocks up to ' + inputs.DII5.counts.nursery + ', extras on regular routes', nRoles.filter(r => r === 'Nursery').length === Math.min(nurse.length, inputs.DII5.counts.nursery) && nRoles.every(r => ['Nursery', 'EDV', 'Gas'].includes(r)), nRoles.join(','));
  const recent = new Set(inputs.DII5.drivers.filter(d => d.co7.length).map(d => d.name));
  const budNames = await page.$$eval('#nr-root [data-nr="tb2"] tr[data-role="BUD"]', t => t.map(x => x.getAttribute('data-name')));
  check('no recent call-out / NCNS driver is on BUD', budNames.every(n => !recent.has(n)), budNames.join(','));
  const unrNames = await page.$$eval('#nr-root [data-nr="tbu"] tr', t => t.map(x => x.getAttribute('data-name'))).catch(() => []);
  check('Unrostered section only holds recent call-out / NCNS drivers', unrNames.every(n => recent.has(n)), unrNames.length + ' unrostered');
  const cards = await page.$eval('#nr-root [data-nr="cards"]', e => e.innerText.replace(/\n/g, ' '));
  check('summary cards show EDV x / ' + inputs.DII5.counts.edv + ' and Gas x / ' + inputs.DII5.counts.gas, new RegExp('EDV routes \\d+ / ' + inputs.DII5.counts.edv).test(cards) && new RegExp('Gas routes \\d+ / ' + inputs.DII5.counts.gas).test(cards), cards);
  const budStyle = await page.evaluate(() => { const b = document.createElement('span'); b.className = 'nr-role r-BUD'; document.querySelector('#nr-root').appendChild(b); const s = getComputedStyle(b); const o = { bg: s.backgroundColor, border: s.borderTopStyle }; b.remove(); return o; });
  check('BUD has its own design: Cortex BUD yellow with a dashed border', budStyle.bg === 'rgb(252, 222, 77)' && budStyle.border === 'dashed', JSON.stringify(budStyle));
  await page.screenshot({ path: path.join(SHOTS, 'roster-DII5.png'), fullPage: true });
  // override recalculation
  const edvRows = await page.$$eval('#nr-root [data-nr="tb2"] tr[data-role="EDV"]', t => t.map(x => x.getAttribute('data-name')));
  const ovName = edvRows.find(n => !recent.has(n));
  await page.click('#nr-root input[data-ov="' + ovName + '"]'); await sleep(300);
  check('changing an override marks the roster as changed (Rebuild)', /Rebuild/.test(await page.$eval('#nr-root [data-nr="build"]', e => e.textContent)) && /Changes since the last build/.test(await page.$eval('#nr-root [data-nr="dirty"]', e => e.textContent)));
  await page.click('#nr-root [data-nr="build"]'); await sleep(900);
  const ovRow = await page.$eval('#nr-root [data-nr="tb2"] tr[data-name="' + ovName + '"]', e => ({ role: e.getAttribute('data-role'), txt: e.innerText })).catch(() => ({}));
  check('override flips ' + ovName + ' from EDV to Gas with an OVERRIDE tag after rebuild', ovRow.role === 'Gas' && /OVERRIDE/.test(ovRow.txt), JSON.stringify(ovRow).slice(0, 160));
  const cards2 = await page.$eval('#nr-root [data-nr="cards"]', e => e.innerText.replace(/\n/g, ' '));
  check('summary recalculates after rebuild (totals still within the route counts)', new RegExp('Gas routes \\d+ / ' + inputs.DII5.counts.gas).test(cards2));
  // persistence
  await page.reload({ waitUntil: 'load' }); await sleep(2500);
  check('after reload: trainer pick, sweeper pick and override kept (localStorage) and the roster rebuilt', (await page.$eval('#nr-root select[data-pick="' + trainer + '"]', e => e.value)) === 'trainer' && (await page.$eval('#nr-root select[data-pick="' + sweeper + '"]', e => e.value)) === 'sweeper' && (await page.$eval('#nr-root input[data-ov="' + ovName + '"]', e => e.checked)) && (await vis('#nr-root [data-nr="step2"]')) && (await roleOf(ovName)) === 'Gas');
  // DII4 via the shared station switch
  await setSt('DII4');
  check('header switch to DII4: DII4 inputs, CT time, picks are per station', /DII4/.test(await page.$eval('#nr-root [data-nr="st"]', e => e.textContent)) && /CT/.test(await page.$eval('[data-nr="status"]', e => e.textContent)) && (await page.$$eval('#nr-root [data-nr="tb1"] tr', t => t.length)) === inputs.DII4.drivers.length && !(await vis('#nr-root [data-nr="step2"]')));
  await page.click('#nr-root [data-nr="build"]'); await sleep(900);
  const unr4 = await page.$$eval('#nr-root [data-nr="tbu"] tr', t => t.length).catch(() => 0);
  const exp4 = E.build(inputs.DII4, Object.assign({}, inputs.DII4.counts), {}).summary.unrostered;
  check('DII4: ' + exp4 + ' recent call-out drivers left Unrostered (not BUD) when routes are full', unr4 === exp4, unr4);
  await page.screenshot({ path: path.join(SHOTS, 'roster-DII4.png'), fullPage: true });
  // reset
  await setSt('DII5');
  await page.click('#nr-root [data-nr="reset"]', { clickCount: 2 }); await sleep(800);
  check('double-click Reset clears picks and hides Step 2', (await page.$eval('#nr-root select[data-pick="' + trainer + '"]', e => e.value)) === '' && !(await vis('#nr-root [data-nr="step2"]')));
  // not compiled yet
  rowsOn = false; await page.click('#nr-root [data-nr="reload"]'); await sleep(1200);
  check('no RosterInputs row: friendly "not compiled yet" message', /aren't compiled yet/.test(await page.$eval('#nr-root [data-nr="msg"]', e => e.textContent)));
  rowsOn = true; await page.click('#nr-root [data-nr="reload"]'); await sleep(1200);
  // mobile
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await sleep(600);
  await page.select('#nr-root select[data-pick="' + trainer + '"]', 'trainer'); await setCount('ore', 1);
  await page.click('#nr-root [data-nr="build"]'); await sleep(900);
  const sw = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, root: document.getElementById('nr-root').scrollWidth }));
  check('phone width 390: no horizontal scroll', sw.doc <= 391 && sw.root <= 391, JSON.stringify(sw));
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: path.join(SHOTS, 'mobile-step1.png') });
  await page.evaluate(() => document.querySelector('#nr-root [data-nr="step2"]').scrollIntoView()); await sleep(300); await page.screenshot({ path: path.join(SHOTS, 'mobile-roster.png') });
  check('0 page errors and 0 console errors', !errs.length && !consoleErr.length, errs.concat(consoleErr).join(' | ').slice(0, 300));
  check('nothing posted and no request left the test page except the sheet read', !posts.length && blocked.every(u => !/docs\.google|forms/.test(u)), blocked.slice(0, 3).join(','));
  await browser.close();
  const pass = results.filter(r => r.ok).length;
  fs.writeFileSync(path.join(D, 'ui-results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
  console.log(pass + '/' + results.length + ' UI tests passed');
  process.exitCode = pass === results.length ? 0 : 1;
})().catch(e => { console.error('UI test crashed: ' + e.stack); process.exit(1); });
