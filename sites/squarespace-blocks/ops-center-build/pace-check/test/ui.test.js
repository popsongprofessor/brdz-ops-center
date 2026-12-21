/* Headless Chrome test of the Pace Check v2 code block next to a stand-in Operations Center (#brdz-dash header toggle + #mc-root tile grid).
   Data: REAL replays (Dec 8 DII5 at 3:00 PM ET; Dec 11 DII4 at 9:56 PM CT), re-dated to today. Every Google request is answered locally; the Form
   POSTs are captured, never sent. Run: node test/ui.test.js */
'use strict';
const puppeteer = require('puppeteer-core'), fs = require('fs'), path = require('path'), cp = require('child_process');
const D = __dirname, SITE = path.join(D, '..', 'site'), SHOTS = path.join(D, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const S = require('../src/pc-shared.js');
const ENTRY = { request_id: '101', type: '102', station: '103', route_code: '104', driver_key: '105', phone_type: '106', message: '107', requested_by: '108', client_epoch: '109' };
const FORM = 'https://docs.google.com/forms/d/e/TESTFORM/formResponse';
const b = (env, out) => cp.execSync('node build.js', { cwd: SITE, env: Object.assign({}, process.env, env, { OUT: out }) });
b({ PC_SHEET_ID: 'TESTPC', PC_FORM_URL: FORM, PC_ENTRY: JSON.stringify(ENTRY) }, '../test/out-wired.html');
b({ PC_SHEET_ID: 'TESTPC', PC_FORM_URL: '' }, '../test/out-nosend.html');
b({ PC_SHEET_ID: '' }, '../test/out-empty.html');
const html = { wired: fs.readFileSync(path.join(D, 'out-wired.html'), 'utf8'), nosend: fs.readFileSync(path.join(D, 'out-nosend.html'), 'utf8'), empty: fs.readFileSync(path.join(D, 'out-empty.html'), 'utf8') };
const page = body => '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div id="brdz-dash" data-station="DII5"><div data-view="home">EXISTING DASHBOARD</div></div>' +
  '<div id="mc-root"><div data-mc="launch"><div class="mc-grid"><a class="bd-tile" href="#/dispatch/late-rts">Late RTS tile</a></div></div></div>' + body + '</body></html>';
const today = tz => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const F = n => JSON.parse(fs.readFileSync(path.join(D, 'fixtures', n), 'utf8'));
const d5 = F('DII5-dec8-v2.json'), d4 = F('DII4-dec11-v2.json'), d5v1 = F('DII5-dec8-v1.json');
const q = x => '"' + String(x).replace(/"/g, '""') + '"';
function paceCsv(sets) {
  const head = ['station', 'date', 'pulledAt', 'builtAt', 'status', 'parts', 'json1', 'json2', 'json3', 'json4', 'json5', 'json6', 'json7', 'json8'];
  return head.map(q).join(',') + '\n' + sets.map(([st, data, age]) => {
    const o = JSON.parse(JSON.stringify(data)); o.station = st; o.date = today(S.STATIONS[st].tz); o.pulledAt = new Date(Date.now() - age * 60000).toISOString(); o.builtAt = o.pulledAt;
    const s = JSON.stringify(o), p = []; for (let i = 0; i < s.length; i += 45000) p.push(s.slice(i, i + 45000)); while (p.length < 8) p.push('');
    return [st, o.date, o.pulledAt, o.builtAt, 'ok', p.filter(Boolean).length].concat(p).map(q).join(',');
  }).join('\n') + '\n';
}
const l5 = S.behindList([{ station: 'DII5', data: d5 }]), l4 = S.behindList([{ station: 'DII4', data: d4 }]);
const cooled = l5[2];   // texted 30 min ago per PaceTexts
function textsCsv() { return ['request_id', 'station', 'date', 'route', 'driver_key', 'status', 'status_at_iso', 'detail'].map(q).join(',') + '\n' +
  ['PX1', 'DII5', today('America/New_York'), cooled.code, cooled.key, 'sent', new Date(Date.now() - 30 * 60000).toISOString(), '{"last4":"0142"}'].map(q).join(',') + '\n'; }
const results = []; function check(n, ok, x) { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x !== undefined && !ok ? ' :: ' + String(x).slice(0, 400) : '')); }
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const pg = await browser.newPage(); await pg.setViewport({ width: 1400, height: 950 });
  await pg.setRequestInterception(true);
  let mode = 'normal', dataSets = [['DII5', d5, 8], ['DII4', d4, 12]]; const hits = [], blocked = [], posts = [];
  pg.on('request', req => {
    const u = req.url().split('#')[0], cors = { 'access-control-allow-origin': '*' };
    if (u === 'http://test.local/') return req.respond({ status: 200, contentType: 'text/html', body: page(html.wired) });
    if (u === 'http://test.local/nosend') return req.respond({ status: 200, contentType: 'text/html', body: page(html.nosend) });
    if (u === 'http://test.local/empty') return req.respond({ status: 200, contentType: 'text/html', body: page(html.empty) });
    const m = u.match(/spreadsheets\/d\/([^/]+)\/gviz/);
    if (m) {
      const tab = new URL(u).searchParams.get('sheet'); hits.push(m[1] + '/' + tab);
      if (mode === 'unshared') return req.respond({ status: 401, headers: cors, contentType: 'text/html', body: 'sign in' });
      if (tab === 'PaceTexts') return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: textsCsv() });
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: paceCsv(dataSets) });
    }
    if (u === FORM && req.method() === 'POST') { posts.push(Object.fromEntries(new URLSearchParams(req.postData()))); return req.respond({ status: 200, headers: cors, body: '' }); }
    if (u.startsWith('http://test.local') || u.startsWith('data:')) return req.continue();
    blocked.push(u); req.abort();
  });
  const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = sel => pg.$eval(sel, e => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; }).catch(() => false);
  const txt = sel => pg.$eval(sel, e => e.innerText).catch(() => '');
  const go = async h => { await pg.evaluate(x => { location.hash = x; }, h); await sleep(900); };
  const rowCount = () => pg.$$eval('#pc-root tbody[data-pc="tb"] > tr:not(.detail)', t => t.length);
  const click = async sel => { await pg.$eval(sel, e => e.click()); await sleep(500); };

  await pg.goto('http://test.local/#/', { waitUntil: 'load' }); await sleep(700);
  await pg.evaluate(() => localStorage.clear());
  check('home: tool hidden, existing dashboard untouched', !(await vis('#pc-root [data-pc="report"]')) && (await txt('#brdz-dash')).includes('EXISTING DASHBOARD'));
  await go('#/dispatch');
  check('Dispatch: "Pace Check" tile sits in the existing Dispatch tile grid', await pg.$eval('#mc-root .mc-grid a.pc-tile', e => e.textContent.includes('Pace Check') && e.getAttribute('href') === '#/dispatch/pace-check').catch(() => false));
  await go('#/dispatch/pace-check'); await sleep(500);
  check('opens at #/dispatch/pace-check, dashboard body hidden; reads only PaceCheck + PaceTexts (no Cortex)', await vis('#pc-root [data-pc="report"]') && !(await vis('#brdz-dash [data-view]')) && hits.length >= 2 && hits.every(h => h === 'TESTPC/PaceCheck' || h === 'TESTPC/PaceTexts'), hits.join(','));
  check('station selector shows DII4 / DII5 / Both and follows the header (DII5)', (await txt('#pc-root [data-pc="sel"]')).replace(/\s+/g, ' ').trim() === 'DII4 DII5 Both' && await pg.$eval('#pc-root [data-sel="DII5"]', e => e.getAttribute('aria-pressed') === 'true') && (await txt('#pc-root h2.pc-h')).includes('DII5'));
  check('DII5: lists exactly the ' + l5.length + ' drivers projected MORE than 60 min past 10 h', (await rowCount()) === l5.length, await rowCount());
  const t5 = await txt('#pc-root [data-pc="tb"]');
  check('Dec 8 DII5 list: no "Late start" pill under the Dec 15 rule (CX292 skipped its planned first stop but reached another stop 8 min after the planned first-stop time), and never "Late departure"', !/Late start/.test(t5) && !/Late departure/.test(t5), t5.slice(0, 300));
  check('row shows why (pills), how far (+h min past 10 h, Cortex bar), projected finish with zone, 10-h mark', /CX313[\s\S]*Bryan[\s\S]*Pace too slow[\s\S]*\+3 h 49 min past 10 h[\s\S]*Cortex bar[\s\S]*12:39 AM ET[\s\S]*10-h mark 8:50 PM/.test(t5), t5.slice(0, 600));
  check('cards: Behind 1 h+ / Pace too slow / Long gaps / Late start / 0-60 min not listed / texted in last 2 h', /Behind 1 h\+\s*18[\s\S]*Pace too slow\s*18[\s\S]*Long gaps\s*0[\s\S]*Late start\s*0[\s\S]*0–60 min past 10 h \(not listed\)\s*17[\s\S]*Texted in last 2 h\s*1/.test(await txt('#pc-root [data-pc="cards"]')), await txt('#pc-root [data-pc="cards"]'));
  check('status line: last updated time + zone + age, and "no new Cortex pull"', /DII5 last updated \d{1,2}:\d\d [AP]M ET \(8 min ago\)\. Submit re-reads the newest capture; no new Cortex pull\./.test(await txt('#pc-root [data-pc="status"]')), await txt('#pc-root [data-pc="status"]'));
  const coolTxt = await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr:not(.detail)', (t, c) => { const r = t.find(x => x.innerText.includes(c)); return r ? r.innerText + '|' + r.querySelector('input').checked : ''; }, cooled.code);
  check('2-hour guard: driver texted 30 min ago shows "Texted … Next text allowed after …" and starts unchecked', /Texted \d{1,2}:\d\d [AP]M ET[\s\S]*Next text allowed after \d{1,2}:\d\d [AP]M ET/.test(coolTxt) && /\|false$/.test(coolTxt), coolTxt);
  check('everyone else starts checked; counts on the buttons exclude the cooled driver', /Review & send texts \(17\)/.test(await txt('#pc-root [data-pc="review"]')) && /Discord post \(17\)/.test(await txt('#pc-root [data-pc="discord"]')), await txt('#pc-root .pc-bar'));
  await pg.screenshot({ path: path.join(SHOTS, '01-dii5-list.png'), fullPage: false });

  /* details + graph */
  await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr:not(.detail)', t => { const r = t.find(x => x.innerText.includes('CX313')); r.querySelector('td:last-child button').click(); }); await sleep(500);
  const det = await txt('#pc-root tr.detail');
  check('Details: pace graph + why list + facts + text preview (asks to speed up)', await pg.$('#pc-root tr.detail svg.pc-graph') !== null && /Why behind[\s\S]*Pace too slow:/.test(det) && /Needed from now to make 10 h/.test(det) && /We need you to speed up/.test(det), det.slice(0, 500));
  await pg.screenshot({ path: path.join(SHOTS, '02-details.png') });
  // Dec 15 rule rendering: mark CX313 as a late start whose first arrival (another stop, out of order) was 1:59 PM vs a 1:24 PM planned first-stop time
  const dLate = JSON.parse(JSON.stringify(d5)); const rl = dLate.rows.find(x => x.code === 'CX313');
  Object.assign(rl, { lateStart: true, lateMin: 35, firstStopDone: true, firstStopAct: 13 * 60 + 59, firstStopPlan: 13 * 60 + 24 });
  dataSets = [['DII5', dLate, 8], ['DII4', d4, 12]]; await click('#pc-root [data-pc="submit"]'); await sleep(800);
  const tL = await txt('#pc-root [data-pc="tb"]');
  check('late-start row shows the "Late start" pill; card counts 1 late start', /CX313[\s\S]*?Late start/.test(tL) && /Late start\s*1/.test(await txt('#pc-root [data-pc="cards"]')), tL.slice(0, 300));
  await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr:not(.detail)', t => { const r = t.find(x => x.innerText.includes('CX313')); r.querySelector('td:last-child button').click(); }); await sleep(500);
  const det2 = await txt('#pc-root tr.detail');
  check('late-start Details: "Late start: First stop reached 1:59 PM, 35 min after Amazon\'s planned first-stop time (1:24 PM)", First stop fact = first arrival vs planned first stop, text preview wording', /Late start: First stop reached 1:59 PM, 35 min after Amazon's planned first-stop time \(1:24 PM\)/.test(det2) && /First stop\s*first arrival 1:59 PM · planned first stop 1:24 PM · \+35 min late start/.test(det2) && /you reached your first stop about 35 min after Amazon's planned first-stop time/.test(det2) && !/departure|BRDZ Robot/.test(det2), det2.slice(0, 1500));
  dataSets = [['DII5', d5, 8], ['DII4', d4, 12]]; await click('#pc-root [data-pc="submit"]'); await sleep(800);
  check('page text never says "Late departure" or "stand-up + 40"', !/late departure/i.test(await txt('#pc-root')) && !/stand-up \+ 40/.test(await pg.content()));

  /* station switching */
  await click('#pc-root [data-sel="DII4"]'); await sleep(600);
  check('DII4 selected: title DII4, ' + l4.length + ' rows, times in CT', (await txt('#pc-root h2.pc-h')).includes('DII4') && (await rowCount()) === l4.length && / CT/.test(await txt('#pc-root [data-pc="tb"]')), await rowCount());
  await click('#pc-root [data-sel="BOTH"]'); await sleep(600);
  const tb = await txt('#pc-root [data-pc="tb"]');
  check('Both: ' + (l4.length + l5.length) + ' rows with a Station column showing DII5 and DII4', (await rowCount()) === l4.length + l5.length && /DII5/.test(tb) && /DII4/.test(tb) && (await txt('#pc-root h2.pc-h')).includes('DII4 + DII5'));
  await pg.evaluate(() => document.getElementById('brdz-dash').setAttribute('data-station', 'DII4')); await sleep(500);
  check('header toggle change does not override "Both"', await pg.$eval('#pc-root [data-sel="BOTH"]', e => e.getAttribute('aria-pressed') === 'true') && (await rowCount()) === l4.length + l5.length);
  await click('#pc-root [data-sel="DII5"]'); await sleep(600);
  await pg.evaluate(() => document.getElementById('brdz-dash').setAttribute('data-station', 'DII4')); await sleep(200);
  await pg.evaluate(() => document.getElementById('brdz-dash').setAttribute('data-station', 'DII5')); await sleep(200);
  await pg.evaluate(() => document.getElementById('brdz-dash').setAttribute('data-station', 'DII4')); await sleep(800);
  check('with a single station picked, the page follows the header toggle (-> DII4)', await pg.$eval('#pc-root [data-sel="DII4"]', e => e.getAttribute('aria-pressed') === 'true') && (await rowCount()) === l4.length);
  await click('#pc-root [data-sel="BOTH"]'); await sleep(700);

  /* review + send (Form wired) */
  await pg.$eval('#pc-root input[name="pc-ptype"][value="personal"]', e => e.click()); await sleep(200);
  await click('#pc-root [data-pc="review"]');
  check('review dialog opens with one editable message per selected driver (cooled driver not included)', await vis('#pc-root [data-pc="rvmodal"]') && (await pg.$$eval('#pc-root .pc-rv', x => x.length)) === l4.length + l5.length - 1);
  check('review shows FROM Operations (555) 555-0100 and the phone choice (Personal picked on the page carries over)', /Operations \(616\) 333-4085/.test(await txt('#pc-root [data-pc="rvhint"]')) && await pg.$eval('#pc-root [data-pc="rvptype"] [data-pt="personal"]', e => e.getAttribute('aria-pressed') === 'true'));
  await pg.$$eval('#pc-root .pc-rv', x => { x[1].querySelector('input[type=checkbox]').click(); });
  check('default review text asks about barriers / assistance and is signed - BRDZ Robot', await pg.$$eval('#pc-root .pc-rv textarea', x => x.length > 0 && x.every(t => t.value.endsWith('Are you running into any barriers out there, or could you use any assistance? If so, let us know in your dispatch chat. - BRDZ Robot'))));
  await pg.$$eval('#pc-root .pc-rv textarea', x => { x[0].value = x[0].value + ' Thanks for pushing!'; x[0].dispatchEvent(new Event('input', { bubbles: true })); });
  await pg.$$eval('#pc-root .pc-rv textarea', x => { x[2].value = 'x'.repeat(650); x[2].dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(200);
  check('a too-long message blocks Send and is flagged', await pg.$eval('#pc-root [data-pc="rvsend"]', e => e.disabled) && /too long/.test(await txt('#pc-root [data-pc="rvfoot"]')));
  await pg.$$eval('#pc-root .pc-rv', x => { x[2].querySelector('button').click(); }); await sleep(200);
  const n = l4.length + l5.length - 2;
  check('after Reset text: Send is on and says "Send ' + n + ' texts from Operations"', !(await pg.$eval('#pc-root [data-pc="rvsend"]', e => e.disabled)) && (await txt('#pc-root [data-pc="rvsend"]')) === 'Send ' + n + ' texts from Operations', await txt('#pc-root [data-pc="rvsend"]'));
  await pg.screenshot({ path: path.join(SHOTS, '03-review.png') });
  const firstCode = await pg.$$eval('#pc-root .pc-rv b', x => x[0].textContent.split(' · ')[0]);
  const skipped = await pg.$$eval('#pc-root .pc-rv b', x => x[1].textContent.split(' · ')[0]);
  await click('#pc-root [data-pc="rvsend"]'); await sleep(1500);
  check('one Form request per checked driver (' + n + '), none for the unchecked or cooled driver', posts.length === n && !posts.some(p => p['entry.104'] === skipped) && !posts.some(p => p['entry.104'] === cooled.code), posts.length);
  const p0 = posts.find(p => p['entry.104'] === firstCode);
  check('request fields: type pctext, station, route, driver key, phone_type personal, the EDITED message, client time', p0 && p0['entry.102'] === 'pctext' && /^DII[45]$/.test(p0['entry.103']) && /^DII[45]\|[TR]:/.test(p0['entry.105']) && p0['entry.106'] === 'personal' && / Thanks for pushing!$/.test(p0['entry.107']) && +p0['entry.109'] > 1e12, JSON.stringify(p0));
  check('requests carry no phone number (the page never has one)', posts.every(p => !Object.values(p).some(v => /\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/.test(String(v).replace(/\d{12,}/g, '')))));
  check('dialog confirms the queue', /queued/.test(await txt('#pc-root [data-pc="rverr"]')));
  await click('#pc-root [data-pc="rvcancel"]');
  const req = await txt('#pc-root [data-pc="tb"]');
  check('after sending: those drivers show "Requested … (waiting for sender)" and are locked by the 2-hour guard; the unchecked driver is not', (req.match(/Requested \d{1,2}:\d\d [AP]M \(waiting for sender\)/g) || []).length === n && !new RegExp(skipped + '[\\s\\S]{0,400}?waiting for sender').test(req.split('\n').filter(l => l.includes(skipped)).join(' ')), (req.match(/Requested/g) || []).length);
  await click('#pc-root [data-pc="submit"]'); await sleep(800);
  check('the guard survives a reload of the data (this browser\'s pending requests)', ((await txt('#pc-root [data-pc="tb"]')).match(/waiting for sender/g) || []).length === n);

  /* Discord pop-up */
  await pg.$eval('#pc-root [data-pc="all"]', e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(200);
  await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr:not(.detail) input', x => x.slice(0, 3).forEach(i => { if (!i.checked) i.click(); }));
  await sleep(200);
  await click('#pc-root [data-pc="discord"]'); await sleep(1200);
  const dct = await pg.$eval('#pc-root [data-pc="dctext"]', e => e.value);
  check('Discord pop-up: copyable message (station headers, First L. names, finish + how far + why, speed-up ask)', await vis('#pc-root [data-pc="dcmodal"]') && /\*\*Pace check: DII5\*\*/.test(dct) && /past 10 h\)\. Why: /.test(dct) && /pick up the pace/.test(dct) && !/Brayden [A-Z][a-z]+\*\*/.test(dct), dct.slice(0, 300));
  const im = await pg.$eval('#pc-root [data-pc="dcimg"]', e => ({ src: e.src.slice(0, 22), w: e.naturalWidth, h: e.naturalHeight }));
  check('Discord pop-up: summary image is a PNG (2x scale, one row per driver)', im.src === 'data:image/png;base64,' && im.w === 2000 && im.h > 400, JSON.stringify(im));
  const png = await pg.$eval('#pc-root [data-pc="dcimg"]', e => e.src.split(',')[1]); fs.writeFileSync(path.join(SHOTS, 'discord-summary.png'), Buffer.from(png, 'base64'));
  await click('#pc-root [data-pc="dccopy"]');
  check('Copy message works', /Copied/.test(await txt('#pc-root [data-pc="dccopied"]')), await txt('#pc-root [data-pc="dccopied"]'));
  await click('#pc-root [data-pc="dcimgcopy"]'); await sleep(500);
  const imgCopied = await txt('#pc-root [data-pc="dcimgcopied"]');
  const clip = await pg.evaluate(async () => { try { const it = await navigator.clipboard.read(); return it.map(i => i.types.join(',')).join(';'); } catch (e) { return 'ERR ' + e.message; } });
  check('Copy image puts a PNG on the clipboard (or explains the right-click / Download fallback)', (/Image copied/.test(imgCopied) && /image\/png/.test(clip)) || /Right-click the image/.test(imgCopied), imgCopied + ' / ' + clip);
  check('Download PNG link is the same image', await pg.$eval('#pc-root [data-pc="dcdl"]', e => e.href.startsWith('data:image/png') && /pace-check-DII4-DII5\.png/.test(e.getAttribute('download'))));
  await pg.screenshot({ path: path.join(SHOTS, '04-discord.png') });
  await click('#pc-root [data-pc="dcclose"]');
  await pg.$$eval('#pc-root tbody[data-pc="tb"] > tr:not(.detail)', t => t[0].querySelector('td:last-child button').click()); await sleep(400);
  await pg.$$eval('#pc-root tr.detail button', x => x.find(b => /Discord post for this driver/.test(b.textContent)).click()); await sleep(1200);
  const gi = await pg.$eval('#pc-root [data-pc="dcimg"]', e => ({ w: e.naturalWidth, h: e.naturalHeight, src: e.src }));
  check('per-driver Discord image = the pace graph (projected finish) as PNG', gi.w === 1600 && gi.h === 800 && gi.src.startsWith('data:image/png'), JSON.stringify({ w: gi.w, h: gi.h }));
  fs.writeFileSync(path.join(SHOTS, 'discord-driver-graph.png'), Buffer.from(gi.src.split(',')[1], 'base64'));
  await click('#pc-root [data-pc="dcclose"]');

  /* sending not connected */
  await pg.goto('http://test.local/nosend#/dispatch/pace-check', { waitUntil: 'load' }); await sleep(1500);
  await pg.evaluate(() => localStorage.clear()); await click('#pc-root [data-pc="submit"]'); await sleep(800);
  check('no Form configured: note says text sending isn\'t connected; Review opens but Send stays off', /Text sending isn't connected yet/.test(await txt('#pc-root [data-pc="notes"]')) && (await click('#pc-root [data-pc="review"]'), await pg.$eval('#pc-root [data-pc="rvsend"]', e => e.disabled)));
  await click('#pc-root [data-pc="rvcancel"]');
  /* v1 data still works */
  dataSets = [['DII5', d5v1, 5]]; await click('#pc-root [data-pc="submit"]'); await sleep(800);
  check('v1-built data (before the v2 step is installed) still lists the same >60-min drivers, with a note', (await rowCount()) === l5.length && /older Pace check step/.test(await txt('#pc-root [data-pc="notes"]')));
  /* stale + missing station */
  dataSets = [['DII5', d5, 95]]; await click('#pc-root [data-sel="BOTH"]'); await sleep(900);
  const nt = await txt('#pc-root [data-pc="notes"]');
  check('Both with DII4 missing: shows DII5 rows + a "DII4: no pace data yet" note; stale data warned', (await rowCount()) === l5.length && /DII4: no pace data yet/.test(nt) && /95 minutes old/.test(nt), nt);
  mode = 'unshared'; await click('#pc-root [data-pc="submit"]'); await sleep(800);
  check('sheet not shared (401): clear error, no crash', /Could not read the data/.test(await txt('#pc-root [data-pc="msg"]')));
  mode = 'normal';
  await pg.goto('http://test.local/empty#/dispatch/pace-check', { waitUntil: 'load' }); await sleep(1200);
  check('no sheet id: "Pace Check isn\'t connected yet."', /Pace Check isn't connected yet/.test(await txt('#pc-root [data-pc="msg"]')));
  /* mobile */
  await pg.goto('http://test.local/#/dispatch/pace-check', { waitUntil: 'load' }); await pg.setViewport({ width: 390, height: 844 }); await sleep(1500);
  await pg.screenshot({ path: path.join(SHOTS, '05-mobile.png') });
  check('mobile: page renders (rows present)', (await rowCount()) > 0);
  check('no requests outside test.local / gviz / the Form', blocked.length === 0, blocked.join(','));
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  fs.writeFileSync(path.join(D, 'ui-results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length }));
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
