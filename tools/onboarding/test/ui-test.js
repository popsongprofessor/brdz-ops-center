// node test/ui-test.js — headless Chrome: existing Ops Center block + the Onboarding Code Block (v1.1.1: Pipeline only, tile marked "Coming soon"),
// with every Apps Script call answered by Code.gs running on in-memory mocks (fake people only).
// Needs puppeteer-core:  NODE_PATH=/workspace/hr-term-dropdown/node_modules node test/ui-test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const puppeteer = require('puppeteer-core');
const { load } = require('./load-backend');
const { grid } = require('./mock-data');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'screenshots');
const LIVE_URL = 'https://script.google.com/macros/s/AKfycbwj_Z2jKDZFZsJjVv86KKS-FjA49gho5bDY9xSJsarwKOta1GHIuo_w3dzlHZsQp__dvg/exec';   // what the Code Block ships with (live endpoint)
const URL = 'https://script.google.com/macros/s/TEST-ONBOARDING/exec';                                                                       // the harness swaps it for this mock
const MAIN = '/workspace/brdz-ops-center-notes/live-main-block-2026-12-07.html';

function backend() {
  const g = load({ checklist: { DII5: grid('DII5'), DII4: grid('DII4') }, now: new Date('2026-12-07T21:00:00-05:00') });
  g.obSeedFromChecklist();
  const tok = g.post({ action: 'login', pin: '2468', who: 'Setup' }).token;
  g.post({ action: 'cortexSnapshot', syncToken: 'sync-secret', station: 'DII5', takenAt: '2026-12-07T06:05:00', associates: [
    { cortexId: 'T1', name: 'Avery Lindqvist', status: 'Active', step: 'Complete', bgc: 'Passed', dtConfirmed: true, idExpiry: '2029-05-01' },
    { cortexId: 'T2', name: 'Bennett Okafor', status: 'Onboarding', step: 'Training', bgc: 'Passed', dtConfirmed: true, idExpiry: '2027-02-01' },
    { cortexId: 'T3', name: 'Carmen Delacroix', status: 'Onboarding', step: 'Background check', bgc: 'Passed', dtConfirmed: true, idExpiry: '2030-01-01' },
    { cortexId: 'T4', name: 'Dmitri Halvorsen', status: 'Onboarding', step: 'Offer letter', bgc: 'Passed', dtConfirmed: true, idExpiry: '2026-11-30' },
    { cortexId: 'T5', name: 'Esme Takahashi', status: 'Onboarding', step: 'Personal information', bgc: 'Not started', dtConfirmed: false },
    { cortexId: 'T6', name: 'Felix Abernathy', status: 'Inactive', step: 'Personal information', bgc: 'Not started' },
    { cortexId: 'T7', name: 'Ines Kowalczyk', status: 'Onboarding', step: 'Training', bgc: 'Passed', dtConfirmed: true },
    { cortexId: 'T9', name: 'Quinn Rasmussen', status: 'Onboarding', step: 'Drug test', bgc: 'In progress' }] });
  const l = g.post({ action: 'list', token: tok, station: 'DII5' }).candidates;
  const id = (n) => l.find(c => c.name === n).id;
  g.post({ action: 'updateStep', token: tok, id: id('Gwen Marchetti'), step: 'dt_scheduled', value: true });
  g.post({ action: 'updateStep', token: tok, id: id('Ines Kowalczyk'), step: 'briefed_on_training', value: true });   // → "Ready for training" lane
  g.post({ action: 'upsertCandidate', token: tok, candidate: { id: id('Carmen Delacroix'), phone: '(574) 555-0142', loginEmail: 'carmen.d@example.com', programType: 'Standard Parcel', role: 'Delivery Associate', qualification: 'Standard Van', contractType: 'DSP Associate', employmentType: 'Full-time', supervisorAlias: 'opsdii5' } });
  g.post({ action: 'checklistCompare', token: tok });
  return g;
}

(async () => {
  const g = backend();
  const raw = fs.readFileSync(path.join(ROOT, 'codeblock/onboarding-codeblock.html'), 'utf8');
  const results = [];
  const check = async (name, fn) => { try { await fn(); results.push('ok  ' + name); } catch (e) { results.push('FAIL ' + name + ': ' + e.message); } };
  await check('Code Block ships with the live OB_URL, and the removed tools are gone from the source', async () => {
    assert(raw.includes("var OB_URL = '" + LIVE_URL + "';"), 'live OB_URL present');
    assert(!/function render(Flags|Intake|Offboard)\b/.test(raw));
    assert(!/data-ob-tile="(flags|intake|offboard)"/.test(raw));
  });
  const block = raw.replace(LIVE_URL, URL);
  assert(block !== raw, 'URL swapped for the test');
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>harness</title></head><body style="margin:0">' +
    '<section class="page-section"><div class="content-wrapper"><div class="sqs-block-code">' + fs.readFileSync(MAIN, 'utf8') + '</div><div class="sqs-block-code">' + block + '</div></div></section></body></html>';
  const harness = path.join(__dirname, 'harness.html'); fs.writeFileSync(harness, html);
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('dialog', d => d.accept());
  await page.setRequestInterception(true);
  const calls = [];
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith(URL)) {
      const body = req.method() === 'POST' ? JSON.parse(req.postData() || '{}') : {};
      calls.push(body.action);
      const out = req.method() === 'POST' ? g.post(body) : JSON.parse(g.doGet({}).getContent());
      return req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(out) });
    }
    if (u.startsWith('file:') || u.startsWith('data:')) return req.continue();
    return req.abort();   // no external network (Squarespace, Google, Quo)
  });
  await page.setViewport({ width: 1440, height: 1000 });
  const go = async (hash) => { await page.goto('file://' + harness + hash); await new Promise(r => setTimeout(r, 400)); };
  const shot = async (name, full = true) => { await page.evaluate(() => document.querySelectorAll('.ob-toast').forEach(x => x.remove())); await page.screenshot({ path: path.join(SHOTS, name), fullPage: full }); };
  const wait = (sel) => page.waitForSelector(sel, { timeout: 5000 });
  const laneOf = (name) => page.evaluate((n) => { const c = [...document.querySelectorAll('.ob-cand')].find(x => x.querySelector('.n').textContent === n); return c ? c.closest('.ob-lane').getAttribute('data-lane') : null; }, name);
  const waitLane = (name, lane) => page.waitForFunction((n, l) => { const c = [...document.querySelectorAll('.ob-cand')].find(x => x.querySelector('.n').textContent === n); return c && c.closest('.ob-lane').getAttribute('data-lane') === l; }, { timeout: 5000 }, name, lane);
  const clickIn = (name, sel) => page.evaluate((n, s) => { const c = [...document.querySelectorAll('.ob-cand')].find(x => x.querySelector('.n').textContent === n); c.querySelector(s).click(); }, name, sel);

  await check('Onboarding page shows ONLY the Pipeline tile (no Flags, New Hire Intake or Offboarding tiles)', async () => {
    await go('#/onboarding'); await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); });
    await go('#/onboarding'); await page.click('#brdz-dash .bd-station[data-station="DII5"]'); await new Promise(r => setTimeout(r, 300));
    const tiles = await page.$$eval('#brdz-dash [data-view="dept"] .bd-grid [data-ob-tile]', a => a.map(x => [x.getAttribute('data-ob-tile'), x.querySelector('.ob-name').textContent, x.getAttribute('href')]));
    assert.deepEqual(tiles.map(t => [t[0], t[2]]), [['board', '#/onboarding/board']]);
    assert(/^Pipeline Board/.test(tiles[0][1]), 'tile is the Pipeline Board');
    const txt = await page.$eval('#brdz-dash [data-view="dept"]', d => d.textContent);
    assert(!/Flags|New Hire Intake|Offboarding/.test(txt), 'no removed tool names on the page');
    const last = await page.$eval('#brdz-dash [data-view="dept"] .bd-grid', g2 => g2.lastElementChild.className);
    assert(/bd-soon/.test(last));
    await shot('01-onboarding-tile.png', false);
  });
  await check('v1.1.1: the Pipeline Board tile shows a "Coming soon" badge but is still a clickable link', async () => {
    await go('#/onboarding');
    const b = await page.evaluate(() => {
      const t = document.querySelector('#brdz-dash [data-view="dept"] .bd-grid [data-ob-tile="board"]'), s = t && t.querySelector('.ob-badge.soon');
      if (!s) return null; const cs = getComputedStyle(s), r = s.getBoundingClientRect(), ct = getComputedStyle(t);
      return { tag: t.tagName, href: t.getAttribute('href'), text: s.textContent.trim(), bg: cs.backgroundColor, visible: r.width > 0 && r.height > 0 && cs.visibility !== 'none', pe: ct.pointerEvents };
    });
    assert(b, 'Coming soon badge present on the Pipeline Board tile');
    assert.equal(b.text, 'Coming soon'); assert.equal(b.tag, 'A'); assert.equal(b.href, '#/onboarding/board');
    assert(b.visible, 'badge visible'); assert.notEqual(b.pe, 'none', 'tile not click-disabled');
    assert.equal(b.bg, 'rgb(156, 163, 175)', 'grey badge like the HR "Soon" badge');
    await shot('01-onboarding-tile.png', false);
  });
  await check('v1.1.1: clicking the Coming soon tile opens the PIN gate; gate says "Coming soon — PIN required"; wrong PIN rejected, right PIN opens the Pipeline', async () => {
    await go('#/onboarding');
    await page.click('#brdz-dash [data-view="dept"] .bd-grid [data-ob-tile="board"]');
    await page.waitForFunction(() => location.hash === '#/onboarding/board', { timeout: 5000 });
    await wait('.js-login');
    assert(!(await page.$('.js-board')), 'no board before the PIN');
    assert.equal(await page.$eval('.ob-soon-note', e => e.textContent.trim()), 'Coming soon — PIN required.');
    await shot('02-pin-gate.png', false);
    await page.$eval('.js-login [name=who]', i => { i.value = ''; }); await page.type('.js-login [name=who]', 'Kate'); await page.type('.js-login [name=pin]', '1111'); await page.click('.js-login button');
    await page.waitForFunction(() => /Wrong PIN/.test((document.querySelector('.js-status') || {}).textContent || ''));
    assert(!(await page.$('.js-board')), 'wrong PIN keeps the gate');
    await shot('02b-pin-gate-wrong.png', false);
    await page.$eval('.js-login [name=pin]', i => { i.value = ''; }); await page.type('.js-login [name=pin]', '2468'); await page.click('.js-login button');
    await wait('.js-board');
    // sign out again so the original PIN-gate test below starts from the gate
    await page.click('.js-out'); await wait('.js-login');
  });
  await check('v1.1.1: the page source holds no PIN (the PIN is only checked by Apps Script)', async () => {
    assert(!/pin\s*[:=]=?\s*['"]\d{4,}/i.test(raw), 'no literal PIN comparison in the page');
    const saved = fs.existsSync('/home/box/secrets/brdz_onboarding_pin') ? fs.readFileSync('/home/box/secrets/brdz_onboarding_pin', 'utf8').trim() : '';
    if (saved) { const hits = raw.split(saved).length - 1; const css = (raw.match(new RegExp('z-index: ' + saved + ';', 'g')) || []).length; assert.equal(hits, css, 'saved PIN does not appear in the page except, if at all, as an unrelated CSS z-index'); }
  });
  await check('PIN gate shows first; wrong PIN rejected; right PIN opens the Pipeline', async () => {
    await go('#/onboarding/board'); await wait('.js-login');
    await shot('02-pin-gate.png', false);
    await page.$eval('.js-login [name=who]', i => { i.value = ''; }); await page.type('.js-login [name=who]', 'Kate'); await page.type('.js-login [name=pin]', '1111'); await page.click('.js-login button');
    await page.waitForFunction(() => /Wrong PIN/.test((document.querySelector('.js-status') || {}).textContent || ''));
    await page.$eval('.js-login [name=pin]', i => { i.value = ''; }); await page.type('.js-login [name=pin]', '2468'); await page.click('.js-login button');
    await wait('.js-board');
  });
  await check('Pipeline: 3 sections / 8 lanes in order; Paperwork = exactly the 4 requested items; last section is "Onboarding"', async () => {
    const secs = await page.$$eval('.ob-sec', s => s.map(x => [x.getAttribute('data-section'), x.querySelector('.ob-sec-h span').textContent, [...x.querySelectorAll('.ob-lane h4 span')].map(h => h.textContent)]));
    assert.deepEqual(secs.map(s => s[1]), ['Tracked in Cortex', 'Paperwork', 'Onboarding']);
    assert.deepEqual(secs[0][2], ['Contact & Cortex invite', 'Drug test', 'Background check']);
    assert.deepEqual(secs[1][2], ['Offer letter signed', 'Social Security number acquired', 'Briefed on training', 'Ready for training']);
    assert.deepEqual(secs[2][2], ['Onboarding']);
    const all = await page.$$eval('.ob-sec-h, .ob-lane h4', hs => hs.map(h => h.textContent).join(' | '));   // section + lane titles (stall chips may legitimately mention I-9 / ADP)
    assert(!/post-hire|ADP|I-9|Flags|Intake|Offboard/i.test(all), 'no old section names on the board');
    assert.equal(await page.$$eval('.ob-lane', l => l.length), 8);
    const links = await page.$$eval('.ob-app a', a => a.map(x => x.getAttribute('href')));
    assert(!links.some(h => /flags|intake|offboard/.test(h || '')), 'no links to removed tools');
  });
  await check('Solid dark line sits between Background check and Paperwork and runs from the section header through every candidate row', async () => {
    const d = await page.evaluate(() => {
      const q = (s) => document.querySelector(s), rect = (e) => e.getBoundingClientRect();
      const pw = q('.ob-sec.sec-paperwork'), cs = getComputedStyle(pw), pr = rect(pw);
      const other = ['cortex', 'onboarding'].map(k => getComputedStyle(q('.ob-sec.sec-' + k)).borderLeftWidth);
      const lanes = [...document.querySelectorAll('.ob-lane')].map(rect);
      const cortexSecHdr = rect(q('.ob-sec.sec-cortex .ob-sec-h')), pwHdr = rect(pw.querySelector('.ob-sec-h'));
      const cards = [...document.querySelectorAll('.ob-cand')].map(c => ({ sec: c.closest('.ob-sec').getAttribute('data-section'), l: rect(c).left, r: rect(c).right }));
      return { w: cs.borderLeftWidth, s: cs.borderLeftStyle, c: cs.borderLeftColor, x: pr.left, top: pr.top, bottom: pr.bottom, bgcRight: rect(q('[data-lane=bgc]')).right, offerLeft: rect(q('[data-lane=offer]')).left,
        maxLaneBottom: Math.max.apply(null, lanes.map(r => r.bottom)), hdrTop: pwHdr.top, cortexHdrTop: cortexSecHdr.top, other, cards };
    });
    assert.equal(d.s, 'solid'); assert.equal(d.w, '3px'); assert.equal(d.c, 'rgb(17, 24, 39)');
    assert(d.bgcRight <= d.x, 'line is right of the Background check lane'); assert(d.x < d.offerLeft, 'line is left of the first Paperwork lane');
    assert(d.top <= d.hdrTop + 0.5 && Math.abs(d.hdrTop - d.cortexHdrTop) < 1, 'line starts at the section header row');
    assert(d.bottom >= d.maxLaneBottom - 0.5, 'line reaches the bottom of the tallest lane');
    assert.deepEqual(d.other, ['0px', '0px'], 'only ONE dark line');
    assert(d.cards.length > 8);
    d.cards.forEach(c => { if (c.sec === 'cortex') assert(c.r <= d.x, 'Cortex card left of the line'); else assert(c.l > d.x, c.sec + ' card right of the line'); });
    await shot('03-pipeline-DII5.png');
  });
  await check('Cards land in the first unfinished step; "Ready for training" keeps its green edge', async () => {
    assert.equal(await laneOf('Hector Villanueva'), 'contact'); assert.equal(await laneOf('Felix Abernathy'), 'drug'); assert.equal(await laneOf('Esme Takahashi'), 'bgc');
    assert.equal(await laneOf('Dmitri Halvorsen'), 'offer'); assert.equal(await laneOf('Nora Ellison'), 'ssn'); assert.equal(await laneOf('Carmen Delacroix'), 'briefed');
    assert.equal(await laneOf('Ines Kowalczyk'), 'training'); assert.equal(await laneOf('Avery Lindqvist'), 'onboarding'); assert.equal(await laneOf('Bennett Okafor'), 'onboarding');
    assert(await page.$('.ob-cand.stalled')); assert(await page.$('.ob-cand.ready'));
    const hidden = await page.$eval('#brdz-dash [data-view="dept"]', e => getComputedStyle(e).display); assert.equal(hidden, 'none');
  });
  await check('Station toggle in the existing header switches to DII4', async () => {
    await page.click('#brdz-dash .bd-station[data-station="DII4"]');
    await page.waitForFunction(() => /Pipeline · DII4/.test((document.querySelector('.ob-h') || {}).textContent || ''));
    await shot('04-pipeline-DII4.png');
    await page.click('#brdz-dash .bd-station[data-station="DII5"]');
    await page.waitForFunction(() => /Pipeline · DII5/.test((document.querySelector('.ob-h') || {}).textContent || ''));
  });
  await check('Old #/onboarding/flags, /intake and /offboard links route cleanly to the Pipeline board', async () => {
    for (const h of ['flags', 'intake', 'offboard', 'offboard?id=x', 'nonsense']) {
      await go('#/onboarding/' + h); await wait('.js-board');
      const hash = await page.evaluate(() => location.hash); assert.equal(hash, '#/onboarding/board', h);
      assert(/Pipeline · /.test(await page.$eval('.ob-h', e => e.textContent)));
    }
  });
  let carmenId;
  await check('Mark Paperwork complete on the board: Offer / SSN / Briefed chips move a person along; setting the training date moves them to Onboarding', async () => {
    await go('#/onboarding/board'); await wait('.js-board');
    assert.equal(await laneOf('Nora Ellison'), 'ssn');
    await clickIn('Nora Ellison', '.ob-pw[data-step="ssn_acquired"]'); await waitLane('Nora Ellison', 'briefed');
    await clickIn('Nora Ellison', '.ob-pw[data-step="briefed_on_training"]'); await waitLane('Nora Ellison', 'training');
    const on = await page.evaluate(() => [...document.querySelectorAll('.ob-cand')].find(x => x.querySelector('.n').textContent === 'Nora Ellison').querySelectorAll('.ob-pw.on').length);
    assert.equal(on, 3, 'all three paperwork chips ticked');
    await shot('05-pipeline-after-marking-paperwork.png');
    // un-tick asks for confirmation (auto-accepted) and moves them back
    await clickIn('Nora Ellison', '.ob-pw[data-step="briefed_on_training"]'); await waitLane('Nora Ellison', 'briefed');
    await clickIn('Nora Ellison', '.ob-pw[data-step="briefed_on_training"]'); await waitLane('Nora Ellison', 'training');
    // training date = "Ready for training" step
    await page.evaluate(() => { const c = [...document.querySelectorAll('.ob-cand')].find(x => x.querySelector('.n').textContent === 'Nora Ellison'); const i = c.querySelector('.ob-td'); i.value = '2026-12-14'; i.dispatchEvent(new Event('change', { bubbles: true })); });
    await waitLane('Nora Ellison', 'onboarding');
    const who = g.post({ action: 'list', token: g.post({ action: 'login', pin: '2468', who: 'T' }).token, station: 'DII5' }).candidates.find(c => c.name === 'Nora Ellison');
    assert.equal(who.ssn_acquired_by, 'Kate'); assert.equal(who.training_date, '2026-12-14'); carmenId = null;
  });
  await check('Onboarding lane: "Mark onboarding complete" removes the person from the list (record kept) and says so', async () => {
    assert.equal(await laneOf('Avery Lindqvist'), 'onboarding');
    const txt = await page.evaluate(() => [...document.querySelectorAll('.ob-cand')].find(x => x.querySelector('.n').textContent === 'Avery Lindqvist').textContent);
    assert(/Onboarding 2 of 14 steps/.test(txt), txt);
    await clickIn('Avery Lindqvist', '.ob-oc');
    await page.waitForFunction(() => ![...document.querySelectorAll('.ob-cand')].some(x => x.querySelector('.n').textContent === 'Avery Lindqvist'), { timeout: 5000 });
    assert(/1 person has finished onboarding and is hidden/.test(await page.$eval('.ob-app', d => d.textContent)));
    const tk = g.post({ action: 'login', pin: '2468', who: 'T' }).token;
    assert(g.books.DATA.sheets.Candidates.data.some(r => r.includes(g.post({ action: 'list', token: tk, station: 'DII5', includeCompleted: true }).candidates.find(c => c.name === 'Avery Lindqvist').id)), 'row kept in the sheet');
    await shot('06-pipeline-after-onboarding-complete.png');
  });
  await check('Profile: sections (Cortex | Paperwork | Onboarding), exactly 4 Paperwork steps, Cortex-locked fields, no Offboard button', async () => {
    carmenId = (g.post({ action: 'list', token: g.post({ action: 'login', pin: '2468', who: 'T' }).token, station: 'DII5' }).candidates.find(c => c.name === 'Carmen Delacroix')).id;
    await go('#/onboarding/person/' + carmenId); await wait('.js-steps [data-step]');
    const sections = await page.evaluate(() => { const out = {}; let cur = null; document.querySelectorAll('.js-steps > .ob-secthead, .js-steps > .ob-step').forEach(e => { if (e.classList.contains('ob-secthead')) { cur = e.firstChild.textContent; out[cur] = []; } else out[cur].push(e.querySelector('.lbl').firstChild.textContent); }); return out; });
    assert.deepEqual(Object.keys(sections), ['Tracked in Cortex', 'Paperwork', 'Onboarding']);
    assert.deepEqual(sections['Paperwork'], ['Offer letter signed', 'Social Security number acquired', 'Briefed on training', 'Ready for training']);
    assert(sections['Onboarding'].includes('Onboarded to ADP') && sections['Onboarding'].includes('I-9 verified'));
    assert(!(await page.$('a[href*="offboard"]')), 'no Offboard button');
    const locked = await page.$eval('[data-step="bgc_passed"]', i => i.disabled); assert(locked);
    const manual = await page.$eval('[data-step="ssn_acquired"]', i => i.disabled); assert(!manual);
    await page.waitForFunction(() => /Hi Carmen/.test((document.querySelector('.js-npreview') || {}).textContent || ''));
    const btn = await page.$eval('.js-nsend', b => [b.disabled, b.textContent]); assert.deepEqual(btn, [true, 'Texting not connected yet']);
    assert(/Carmen/.test(await page.$eval('.ob-copy', t => t.textContent)));
    await shot('07-profile.png');
  });
  await check('Profile: marking Paperwork complete saves name + date, history updates, person advances to Ready for training', async () => {
    await page.click('[data-step="briefed_on_training"]');
    await page.waitForFunction(() => { const i = document.querySelector('[data-step="briefed_on_training"]'); return i && i.checked && /Kate/.test(i.closest('.ob-step').textContent); });
    await page.waitForFunction(() => /Briefed on training/.test((document.querySelector('.ob-hist') || {}).textContent || ''), { timeout: 5000 });
    await go('#/onboarding/board'); await wait('.js-board'); assert.equal(await laneOf('Carmen Delacroix'), 'training');
  });
  await check('Profile: finishing the LAST Onboarding step shows "Onboarding complete" and drops them off the Pipeline', async () => {
    await go('#/onboarding/person/' + carmenId); await wait('.js-oc');
    await page.evaluate(() => { document.querySelector('.js-oc').click(); });
    await page.waitForFunction(() => /Onboarding complete/.test((document.querySelector('.ob-h') || {}).textContent || ''), { timeout: 5000 });
    assert(!(await page.$('.js-oc')), 'button gone once complete');
    await go('#/onboarding/board'); await wait('.js-board'); assert.equal(await laneOf('Carmen Delacroix'), null);
    assert(/2 people have finished onboarding and are hidden/.test(await page.$eval('.ob-app', d => d.textContent)));
  });
  await check('Nudge button enables when QUO_API_KEY is set (no real send: HTTP is mocked)', async () => {
    g.__props.QUO_API_KEY = 'test-key-not-real';
    const tk = g.post({ action: 'login', pin: '2468', who: 'T' }).token;
    const gwen = g.post({ action: 'list', token: tk, station: 'DII5' }).candidates.find(c => c.name === 'Dmitri Halvorsen');
    g.post({ action: 'upsertCandidate', token: tk, candidate: { id: gwen.id, phone: '(574) 555-0177' } });
    await go('#/onboarding/board'); await go('#/onboarding/person/' + gwen.id); await wait('.js-nsend');
    await page.waitForFunction(() => (document.querySelector('.js-nsend') || {}).textContent === 'Send text…', { timeout: 8000 });
    await shot('08-profile-texting-connected.png', false);
    await page.click('.js-nsend');   // confirm dialog auto-accepted
    await page.waitForFunction(() => /Already texted today/.test((document.querySelector('.js-nsend') || {}).textContent || ''), { timeout: 5000 });
    assert.equal(g.__fetches.length, 1); assert.equal(g.__fetches[0].url, 'https://api.openphone.com/v1/messages');
    delete g.__props.QUO_API_KEY;
  });
  await check('Settings (opened from the Pipeline): thresholds + templates editable, link back to the Pipeline', async () => {
    await go('#/onboarding/board'); await wait('.js-board');
    await page.evaluate(() => { [...document.querySelectorAll('.ob-app a')].find(a => a.textContent === 'Settings').click(); });
    await wait('[data-rule]');
    await page.$eval('[data-rule="5"]', i => { i.value = '12'; }); await page.click('.js-set button[type=submit]');
    await page.waitForFunction(() => /Saved/.test((document.querySelector('.js-status') || {}).textContent || ''));
    assert.equal(g.post({ action: 'settings', token: g.post({ action: 'login', pin: '2468', who: 'T' }).token }).settings.stallRules[5].days, 12);
    assert(await page.$('a[href="#/onboarding/board"]'));
    await shot('09-settings.png');
  });
  await check('Mobile Pipeline', async () => {
    await page.setViewport({ width: 390, height: 844 }); await go('#/onboarding/board'); await wait('.js-board');
    const bt = await page.$eval('.ob-sec.sec-paperwork', e => getComputedStyle(e).borderTopWidth); assert.equal(bt, '3px', 'dark line becomes a horizontal rule on phones');
    await shot('10-pipeline-mobile.png', true);
  });
  await check('Leaving onboarding restores the existing block', async () => {
    await page.setViewport({ width: 1440, height: 1000 }); await go('#/planning');
    const v = await page.$eval('#ob-root', r => r.getAttribute('data-ob-view')); assert.equal(v, 'off');
    const d = await page.$eval('#brdz-dash [data-view="dept"]', e => getComputedStyle(e).display); assert.notEqual(d, 'none');
  });
  await check('No page errors; the page never called the removed intake / offboard actions', async () => {
    assert.deepEqual(errors, []);
    assert(!calls.includes('intake') && !calls.includes('offboard'), 'no intake/offboard calls');
  });
  await browser.close();
  console.log(results.join('\n'));
  const fails = results.filter(r => r.startsWith('FAIL')).length;
  console.log('\n' + (results.length - fails) + ' passed, ' + fails + ' failed');
  fs.writeFileSync(path.join(__dirname, 'ui-results.txt'), results.join('\n') + '\n' + (results.length - fails) + ' passed, ' + fails + ' failed\n');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
