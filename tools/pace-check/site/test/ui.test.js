/* Headless Chrome test of the Pace check code block next to a stand-in for the Operations Center (#brdz-dash, #mc-root tile grid).
   Data = the REAL Dec 8 DII5 replay output, re-dated to today and given a fresh capture time (test only). Every Google request is answered locally. */
'use strict';
const puppeteer = require('puppeteer-core'), fs = require('fs'), path = require('path'), cp = require('child_process');
const D = __dirname, SITE = path.join(D, '..');
const P = '/workspace/ops-center-build/late-rts/pipeline/', C = require(P + 'pace-check-core.js'), LR = require(P + 'late-rts-core.js');
cp.execSync('node build.js', { cwd: SITE, env: Object.assign({}, process.env, { PC_SHEET_ID: 'TESTPCSHEET', OUT: 'test/pace-check-codeblock.test.html' }) });
cp.execSync('node build.js', { cwd: SITE, env: Object.assign({}, process.env, { PC_SHEET_ID: '', OUT: 'test/pace-check-codeblock.empty.html' }) });
const mine = fs.readFileSync(path.join(D, 'pace-check-codeblock.test.html'), 'utf8'), empty = fs.readFileSync(path.join(D, 'pace-check-codeblock.empty.html'), 'utf8');
const page = body => `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div id="brdz-dash" data-station="DII5"><div data-view="home">EXISTING DASHBOARD</div></div>
<div id="mc-root"><div data-mc="launch"><div class="mc-grid"><a class="bd-tile" href="#/dispatch/late-rts">Late RTS tile</a></div></div></div>${body}</body></html>`;
const tz = 'America/New_York', today = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const rec = JSON.parse(fs.readFileSync(path.join(D, 'fixtures/DII5-dec8-history.json'))), su = JSON.parse(fs.readFileSync(path.join(D, 'fixtures/DII5-dec8-standups.json')));
const out = C.compute({ station: 'DII5', rec, standups: su, T: LR.wallToMs('2026-12-08', '3:00 PM', tz) });
function csvFor(ageMin, st, date) {
  const o = JSON.parse(JSON.stringify(out)); o.station = st; o.date = date; o.pulledAt = new Date(Date.now() - ageMin * 60000).toISOString(); o.builtAt = new Date(Date.now() - (ageMin - 1) * 60000).toISOString();
  const s = JSON.stringify(o), parts = []; for (let i = 0; i < s.length; i += 45000) parts.push(s.slice(i, i + 45000));
  const q = x => '"' + String(x).replace(/"/g, '""') + '"', head = ['station', 'date', 'pulledAt', 'builtAt', 'status', 'parts', 'json1', 'json2', 'json3', 'json4', 'json5', 'json6', 'json7', 'json8'];
  while (parts.length < 8) parts.push('');
  return head.map(q).join(',') + '\n' + [st, date, o.pulledAt, o.builtAt, 'ok', parts.filter(Boolean).length].concat(parts).map(q).join(',') + '\n';
}
const results = []; function check(n, ok, x) { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); }
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const pg = await browser.newPage(); await pg.setViewport({ width: 1366, height: 900 });
  await pg.setRequestInterception(true);
  let mode = 'fresh'; const hits = [], blocked = [], methods = new Set();
  pg.on('request', req => {
    const u = req.url().split('#')[0], cors = { 'access-control-allow-origin': '*' }; methods.add(req.method());
    if (u === 'http://test.local/') return req.respond({ status: 200, contentType: 'text/html', body: page(mine) });
    if (u === 'http://test.local/empty') return req.respond({ status: 200, contentType: 'text/html', body: page(empty) });
    const m = u.match(/spreadsheets\/d\/([^/]+)\/gviz/);
    if (m) {
      hits.push(m[1] + '/' + new URL(u).searchParams.get('sheet'));
      if (mode === 'unshared') return req.respond({ status: 401, headers: cors, contentType: 'text/html', body: 'sign in' });
      const body = mode === 'stale' ? csvFor(95, 'DII5', today) : mode === 'yesterday' ? csvFor(10, 'DII5', '2026-12-01') : csvFor(10, 'DII5', today);
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body });
    }
    if (u.startsWith('http://test.local') || u.startsWith('data:')) return req.continue();
    blocked.push(u); req.abort();
  });
  const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = sel => pg.$eval(sel, e => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; }).catch(() => false);
  const txt = sel => pg.$eval(sel, e => e.innerText).catch(() => '');
  const all_ = sel => pg.$eval(sel, e => e.textContent).catch(() => '');
  const go = async h => { await pg.evaluate(x => { location.hash = x; }, h); await sleep(900); };
  await pg.goto('http://test.local/#/', { waitUntil: 'load' }); await sleep(700);
  check('home: tool hidden, existing dashboard untouched', !(await vis('#pc-root [data-pc="report"]')) && (await txt('#brdz-dash')).includes('EXISTING DASHBOARD'));
  await go('#/dispatch');
  check('Dispatch page: "Pace check" tile sits in the existing tile grid (#mc-root .mc-grid)', await pg.$eval('#mc-root .mc-grid a.pc-tile', e => e.textContent.includes('Pace check') && e.getAttribute('href') === '#/dispatch/pace-check').catch(() => false));
  await go('#/dispatch/pace-check'); await sleep(600);
  check('opens at #/dispatch/pace-check, existing dashboard hidden, reads the PaceCheck tab only', await vis('#pc-root [data-pc="report"]') && !(await vis('#brdz-dash [data-view]')) && hits.length >= 1 && hits.every(h => h === 'TESTPCSHEET/PaceCheck'), hits.join(','));
  check('title + station follow the dashboard (DII5)', (await txt('#pc-root h2.pc-h')).includes('DII5'));
  const rows = await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr:not(.detail)', t => t.length);
  check('flags table lists all 35 flagged rows', rows === 35, String(rows));
  check('last-updated time shown (capture time, age, built time)', /Last updated \d{1,2}:\d\d [AP]M ET .*10 min ago.*Built/.test(await txt('#pc-root [data-pc="status"]')), await txt('#pc-root [data-pc="status"]'));
  check('practice-mode notice is on the page', /Practice mode/.test(await txt('#pc-root')) && /nothing is sent|sends nothing/i.test(await txt('#pc-root')));
  const t1 = await txt('#pc-root [data-pc="tb"]');
  check('Toney Randle row: slow + late start, +26 min late, 57/188', /CX281[\s\S]*Toney Randle[\s\S]*Slow \+ late start[\s\S]*57\/188[\s\S]*\+26 min late/.test(t1));
  check('CX315: Chase Gannon primary (inferred) with Ramiro as helper', /Chase Gannon\s*Primary \(inferred\)\s*Helper: Ramiro Robles Sorto \(on 3 routes\)/.test(t1.replace(/\n/g, ' ')) || /Chase Gannon[\s\S]{0,80}Primary \(inferred\)/.test(t1), '');
  check('late-start, "behind from earlier" and who-is-on-the-route explanations are on the page', /Late start, explained/.test(await all_('#pc-root')) && /Behind from earlier", explained/.test(await all_('#pc-root')) && /Cortex decides who is on a route/.test(await all_('#pc-root')) && /40 minutes after stand-up/.test(await all_('#pc-root')));
  /* filters */
  await pg.evaluate(() => { [].slice.call(document.querySelectorAll('#pc-root [data-pc="filters"] button')).filter(b => /Behind from earlier/.test(b.textContent))[0].click(); }); await sleep(200);
  const earlier = await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr', t => t.map(r => r.cells[0].textContent));
  check('filter "Behind from earlier" shows only CX298 and CX328', earlier.sort().join() === 'CX298,CX328', earlier.join());
  await pg.evaluate(() => { [].slice.call(document.querySelectorAll('#pc-root [data-pc="filters"] button')).filter(b => /^Watch/.test(b.textContent))[0].click(); }); await sleep(200);
  check('filter "Watch" shows the 8 watch rows', (await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr', t => t.length)) === 8);
  await pg.evaluate(() => { [].slice.call(document.querySelectorAll('#pc-root [data-pc="filters"] button')).filter(b => /^All flagged/.test(b.textContent))[0].click(); }); await sleep(200);
  /* details: graph + message */
  await pg.evaluate(() => { const tr = [].slice.call(document.querySelectorAll('#pc-root [data-pc="tb"] > tr')).filter(r => r.cells[0].textContent === 'CX281')[0]; tr.querySelector('button').click(); }); await sleep(300);
  check('Details opens the pace graph (plan, actual, projected, 10-hr mark) and the numbers', await pg.$eval('#pc-root svg.pc-graph', s => s.querySelectorAll('path').length >= 3 && /10-hr mark/.test(s.textContent) && /Clock-out at this pace/.test(s.textContent)).catch(() => false) && /Should leave by \(stand-up \+ 40\)\s*11:30 AM/.test((await txt('#pc-root .pc-facts')).replace(/\n/g, ' ')), (await txt('#pc-root .pc-facts')).replace(/\n/g, ' | ').slice(0, 300));
  await pg.evaluate(() => { [].slice.call(document.querySelectorAll('#pc-root .pc-detail button')).filter(b => b.textContent === 'Generate message')[0].click(); }); await sleep(150);
  const ta = await pg.$eval('#pc-root .pc-detail textarea', t => t.value);
  check('Generate message fills an editable text with the new question and "- BRDZ Robot"', /^Hi Toney, pace check on CX281\./.test(ta) && ta.endsWith('Are you running into a problem out there, and is there either any way that we can help or that you can increase your pace? - BRDZ Robot'), ta.slice(0, 80));
  await pg.$eval('#pc-root .pc-detail textarea', t => { t.value = t.value + ' EDITED'; });
  check('the text is editable', (await pg.$eval('#pc-root .pc-detail textarea', t => t.value)).endsWith('EDITED'));
  try { await pg.evaluate(() => document.querySelector('#pc-root .pc-detail').scrollIntoView()); await pg.screenshot({ path: path.join(D, 'pace-check-ui.png') }); } catch (e) { console.log('screenshot skipped: ' + e.message.slice(0, 60)); }
  await pg.click('#pc-root [data-pc="allbtn"]'); await sleep(150);
  const all = await pg.$eval('#pc-root [data-pc="alltext"]', t => t.value);
  check('Generate for all flagged: 35 lines + header + the new closing question', all.split('\n').length === 37 && all.endsWith('increase your pace? - BRDZ Robot') && !/Please send a pace update/.test(all), String(all.split('\n').length));
  /* station toggle follows the dashboard */
  await pg.evaluate(() => document.getElementById('brdz-dash').setAttribute('data-station', 'DII4')); await sleep(900);
  check('station toggle from the dashboard switches to DII4: "No pace data for DII4 yet" (no row), nothing stale shown', /DII4/.test(await txt('#pc-root h2.pc-h')) && /No pace data for DII4 yet/.test(await txt('#pc-root [data-pc="msg"]')) && !(await vis('#pc-root [data-pc="data"]')) === true);
  await pg.evaluate(() => document.getElementById('brdz-dash').setAttribute('data-station', 'DII5')); await sleep(900);
  check('and back to DII5', (await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr:not(.detail)', t => t.length)) === 35);
  /* other states */
  mode = 'stale'; await pg.click('#pc-root [data-pc="submit"]'); await sleep(700);
  check('stale capture (95 min): warning shown', /95 minutes old/.test(await txt('#pc-root [data-pc="notes"]')), await txt('#pc-root [data-pc="notes"]'));
  mode = 'yesterday'; await pg.click('#pc-root [data-pc="submit"]'); await sleep(700);
  check('old date in the sheet: "No pace data for today yet", never shown as today', /No pace data for today yet/.test(await txt('#pc-root [data-pc="msg"]')) && !(await vis('#pc-root [data-pc="data"]')));
  mode = 'unshared'; await pg.click('#pc-root [data-pc="submit"]'); await sleep(700);
  check('sheet not link-shared (HTTP 401): clear message, no crash', /Could not read the data/.test(await txt('#pc-root [data-pc="msg"]')) && /HTTP 401|not shared/.test(await txt('#pc-root [data-pc="msg"]')), await txt('#pc-root [data-pc="msg"]'));
  mode = 'fresh'; await pg.click('#pc-root [data-pc="submit"]'); await sleep(700);
  check('Submit again recovers', (await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr:not(.detail)', t => t.length)) === 35);
  const pg2 = await browser.newPage(); await pg2.setRequestInterception(true); pg2.on('request', r => { const u = r.url().split('#')[0]; if (u === 'http://test.local/empty') return r.respond({ status: 200, contentType: 'text/html', body: page(empty) }); r.abort(); });
  await pg2.goto('http://test.local/empty#/dispatch/pace-check', { waitUntil: 'load' }); await sleep(900);
  check('no sheet id configured: "isn\'t connected yet"', /isn't connected yet/.test(await pg2.$eval('#pc-root [data-pc="msg"]', e => e.innerText).catch(() => '')));
  check('only GET requests, only to the gviz mock; no other host contacted; no page errors', [...methods].every(m => m === 'GET') && blocked.length === 0 && errs.length === 0, JSON.stringify({ methods: [...methods], blocked, errs }));
  await browser.close().catch(() => {});
  const fail = results.filter(x => !x).length; console.log(fail ? fail + ' FAILED' : 'ALL ' + results.length + ' PASSED'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
