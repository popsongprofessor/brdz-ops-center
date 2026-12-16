// node test/ui-term.test.js — headless Chrome: main Ops Center block + Onboarding block + HR Code Block v1.3.0 (COPY, not the live file),
// every HR Apps Script call answered by Code.gs 1.3.0 on in-memory mocks (fake people only).
const fs = require('fs'), path = require('path'), assert = require('assert');
const puppeteer = require('puppeteer-core');
const { load } = require('./load-backend');
const { swapRow } = require('./fixtures');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'screenshots');
const URL = 'https://script.google.com/macros/s/TEST-HR/exec';
const MAIN = '/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html';
const OTHER = '/workspace/brdz-onboarding-tool/codeblock/onboarding-codeblock.html';
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const PDF = Buffer.from('%PDF-1.4\n% fake ui test pdf\n%%EOF\n').toString('base64');

const results = []; let failed = 0;
async function step(name, fn) { try { await fn(); results.push('ok  ' + name); } catch (e) { failed++; results.push('FAIL ' + name + ': ' + e.message.split('\n')[0]); } }

(async () => {
  const g = load();
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' })] });
  g.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII5', source: 'test', drivers: [
    { name: 'Avery Testdriver' }, { name: 'Jordan Fakesmith', status: 'Inactive' }, { name: 'Riley Notaperson' }, { name: 'Casey Mockford' }, { name: 'Sky Testcase' }] });
  g.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII4', drivers: [{ name: 'Morgan Dummy' }] });
  const block = fs.readFileSync(path.join(ROOT, 'codeblock/hr-codeblock-v1.3.0.html'), 'utf8').replace(/var HR_URL = '[^']*';/, "var HR_URL = '" + URL + "';");
  if (block.indexOf("var HR_URL = '" + URL + "';") < 0) throw new Error('could not set harness HR_URL');
  const wrap = (h) => '<div class="sqs-block-code">' + h + '</div>';
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>harness</title></head><body style="margin:0">' +
    '<section class="page-section"><div class="content-wrapper">' + wrap(fs.readFileSync(MAIN, 'utf8')) + wrap(fs.readFileSync(OTHER, 'utf8')) + wrap(block) + '</div></section></body></html>';
  const harness = path.join(__dirname, 'harness-v1.3.0.html'); fs.writeFileSync(harness, html);
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('dialog', d => d.accept());
  const apiCalls = [];
  await page.setRequestInterception(true);
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith(URL)) {
      if (req.method() === 'POST') apiCalls.push(JSON.parse(req.postData() || '{}'));
      const out = req.method() === 'POST' ? g.post(JSON.parse(req.postData() || '{}')) : JSON.parse(g.doGet({}).getContent());
      return req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(out) });
    }
    if (u.startsWith('file:') || u.startsWith('data:') || u.startsWith('blob:')) return req.continue();
    return req.abort();
  });
  await page.setViewport({ width: 1440, height: 1000 });
  const wait = (ms) => new Promise(r => setTimeout(r, ms || 350));
  const go = async (hash) => { await page.evaluate(h => { location.hash = h; }, hash); await wait(); };
  await page.goto('file://' + harness + '#/'); await wait();
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); });
  await page.reload(); await wait();
  const text = () => page.$eval('#hr-root', e => e.textContent);

  await step('HR page: 4 tiles (Termination Rationale added) before "More tools"', async () => {
    await go('#/hr');
    const names = await page.$$eval('#brdz-dash [data-view="dept"] .bd-grid > *', a => a.map(x => x.querySelector('.bd-name').textContent.trim()));
    assert.deepStrictEqual(names, ['Shift Swaps', 'Write-Ups', 'Discord Flags', 'Termination Rationale', 'More tools']);
    await page.screenshot({ path: path.join(SHOTS, 'term-01-hr-tiles.png') });
  });
  await step('Termination Rationale is PIN-gated (no API call for data before login)', async () => {
    const before = apiCalls.length; await go('#/hr/termination');
    assert.ok(await page.$('#hr-root .js-login'), 'PIN screen'); assert.strictEqual(apiCalls.length, before);
    assert.ok(/Termination Rationale/.test(await text()));
  });
  await step('Shift Swaps still opens with no PIN (unchanged in the copy)', async () => {
    await go('#/hr/shift-swaps'); await wait(300);
    assert.ok(!(await page.$('#hr-root .js-login')) && await page.$('#hr-root .hr-item'));
  });
  await step('Login opens the form: driver search, 4 reasons, email, note, disabled Generate, empty list', async () => {
    await go('#/hr/termination');
    await page.type('#hr-root input[name=who]', 'Sam Hill'); await page.type('#hr-root input[name=pin]', '135790');
    await page.click('#hr-root .js-login button'); await wait(600);
    assert.ok(await page.$('#hr-root .js-tdriver'), 'driver input');
    assert.deepStrictEqual(await page.$$eval('#hr-root .js-treason', a => a.map(x => x.value)), ['Safety', 'Quality', 'Pace', 'Reliability']);
    assert.ok(await page.$('#hr-root .js-temail')); assert.ok(await page.$('#hr-root .js-tnote'));
    assert.strictEqual(await page.$eval('#hr-root .js-tgo', b => b.disabled), true);
    assert.ok(/5 drivers in the DII5 list/.test(await text()));
    assert.ok(/No termination rationale requests for DII5 yet/.test(await text()));
  });
  await step('Typing a misspelled name shows best-match suggestions; picking one confirms it', async () => {
    await page.type('#hr-root .js-tdriver', 'avry test'); await wait(200);
    const sugg = await page.$$eval('#hr-root .js-tsugg button', a => a.map(x => x.getAttribute('data-name')));
    assert.strictEqual(sugg[0], 'Avery Testdriver', JSON.stringify(sugg));
    await page.screenshot({ path: path.join(SHOTS, 'term-02-suggestions.png') });
    await page.click('#hr-root .js-tsugg button'); await wait(150);
    assert.strictEqual(await page.$eval('#hr-root .js-tdriver', e => e.value), 'Avery Testdriver');
    assert.ok(/✓ Avery Testdriver/.test(await page.$eval('#hr-root .js-tchosen', e => e.textContent)));
    assert.ok(/at least one reason/.test(await page.$eval('#hr-root .js-twhy', e => e.textContent)));
  });
  await step('Former (Inactive) drivers are offered and labelled', async () => {
    const s = await page.evaluate(() => { const i = document.querySelector('#hr-root .js-tdriver'); i.value = 'jordan fak'; i.dispatchEvent(new Event('input')); return Array.from(document.querySelectorAll('#hr-root .js-tsugg button')).map(b => b.textContent); });
    assert.ok(s.some(x => /Jordan Fakesmith/.test(x) && /Inactive/.test(x)), JSON.stringify(s));
    await page.evaluate(() => { const i = document.querySelector('#hr-root .js-tdriver'); i.value = ''; i.dispatchEvent(new Event('input')); });
  });
  await step('Exact name auto-selects; reasons + email enable Generate; request is queued and listed', async () => {
    await page.type('#hr-root .js-tdriver', 'Avery Testdriver'); await wait(150);
    assert.ok(/✓ Avery Testdriver/.test(await page.$eval('#hr-root .js-tchosen', e => e.textContent)));
    await page.click('#hr-root .js-treason[value=Safety]'); await page.click('#hr-root .js-treason[value=Pace]');
    assert.ok(/email/.test(await page.$eval('#hr-root .js-twhy', e => e.textContent)));
    await page.type('#hr-root .js-temail', 'hr.test@example.com'); await page.type('#hr-root .js-tnote', 'Terminated 12/9 (test)');
    assert.strictEqual(await page.$eval('#hr-root .js-tgo', b => b.disabled), false);
    await page.screenshot({ path: path.join(SHOTS, 'term-03-form-filled.png'), fullPage: true });
    await page.click('#hr-root .js-tgo'); await wait(500);
    const call = apiCalls.filter(c => c.action === 'termCreate').pop();
    assert.deepStrictEqual({ d: call.driver, r: call.reasons, e: call.email, s: call.station }, { d: 'Avery Testdriver', r: ['Safety', 'Pace'], e: 'hr.test@example.com', s: 'DII5' });
    assert.ok(call.token, 'sent with the session token');
    assert.ok(/Queued TR-/.test(await page.$eval('#hr-root .js-status', e => e.textContent)));
    const rows = await page.$$eval('#hr-root .hr-treq tbody tr', a => a.map(r => r.textContent));
    assert.strictEqual(rows.length, 1); assert.ok(/Avery Testdriver/.test(rows[0]) && /Queued/.test(rows[0]) && /Safety, Pace/.test(rows[0]));
    assert.strictEqual(await page.$eval('#hr-root .js-tdriver', e => e.value), '', 'form reset');
    assert.strictEqual(await page.evaluate(() => localStorage.getItem('brdzHrTermEmail')), 'hr.test@example.com', 'email remembered');
  });
  await step('Server refusal (duplicate open request) is shown, nothing new queued', async () => {
    await page.type('#hr-root .js-tdriver', 'Avery Testdriver'); await page.click('#hr-root .js-treason[value=Quality]'); await wait(100);
    await page.click('#hr-root .js-tgo'); await wait(400);
    assert.ok(/already Queued/.test(await page.$eval('#hr-root .js-status', e => e.textContent)));
    assert.strictEqual(await page.$$eval('#hr-root .hr-treq tbody tr', a => a.length), 1);
  });
  let id;
  await step('Robot marks Working then uploads: list shows Working, then Ready with Download + emailed note', async () => {
    id = g.post({ action: 'robotTermList', robotKey: KEY }).items[0]['Request ID'];
    g.post({ action: 'robotTermMark', robotKey: KEY, id, status: 'Working', notes: 'Collecting scorecard' });
    await page.click('#hr-root .js-refresh'); await wait(600);
    let row = await page.$eval('#hr-root .hr-treq tbody tr', r => r.textContent); assert.ok(/Working/.test(row) && /Collecting scorecard/.test(row), row);
    const up = g.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: PDF, notes: 'Done' }); assert.ok(up.ok, up.error);
    await page.click('#hr-root .js-refresh'); await wait(600);
    row = await page.$eval('#hr-root .hr-treq tbody tr', r => r.textContent); assert.ok(/Ready/.test(row) && /Emailed/.test(row) && /Open in Drive/.test(row), row);
    await page.screenshot({ path: path.join(SHOTS, 'term-04-ready.png'), fullPage: true });
  });
  await step('Download PDF fetches it through the PIN session and saves a .pdf blob', async () => {
    await page.evaluate(() => { window.__dl = []; const o = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__dl.push(this.download); return; } return o.call(this); }; });
    await page.click('#hr-root .js-tdl'); await wait(400);
    const dl = await page.evaluate(() => window.__dl); assert.strictEqual(dl.length, 1); assert.ok(/^Termination Rationale - Avery Testdriver - DII5 .*\.pdf$/.test(dl[0]), dl[0]);
    assert.strictEqual(apiCalls.filter(c => c.action === 'termDownload').pop().id, id);
  });
  await step('Station switch to DII4 shows the DII4 list and requests only', async () => {
    await page.evaluate(() => { const d = document.getElementById('brdz-dash'); if (d) d.setAttribute('data-station', 'DII4'); localStorage.setItem('brdzStation', 'DII4'); window.dispatchEvent(new StorageEvent('storage', { key: 'brdzStation' })); }); await wait(600);
    assert.ok(/1 driver in the DII4 list/.test(await text())); assert.ok(/No termination rationale requests for DII4 yet/.test(await text()));
    await page.evaluate(() => { const d = document.getElementById('brdz-dash'); if (d) d.setAttribute('data-station', 'DII5'); localStorage.setItem('brdzStation', 'DII5'); window.dispatchEvent(new StorageEvent('storage', { key: 'brdzStation' })); }); await wait(600);
    assert.ok(/5 drivers in the DII5 list/.test(await text()));
  });
  await step('Mobile: no horizontal overflow', async () => {
    await page.setViewport({ width: 390, height: 844, isMobile: true }); await go('#/hr/termination'); await wait(600);
    const w = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(w <= 400, 'scrollWidth ' + w);
    await page.screenshot({ path: path.join(SHOTS, 'term-05-mobile.png'), fullPage: true });
    await page.setViewport({ width: 1440, height: 1000 });
  });
  await step('Sign out returns to the PIN screen', async () => {
    await go('#/hr/termination'); await wait(400); await page.click('#hr-root .js-out'); await wait(400);
    assert.ok(await page.$('#hr-root .js-login'));
  });
  await step('Termination date: sent with the request, shown in the list; blank by default', async () => {
    await go('#/hr/termination'); await wait(300);
    if (await page.$('#hr-root .js-login')) { await page.type('#hr-root input[name=who]', 'Sam Hill'); await page.type('#hr-root input[name=pin]', '135790'); await page.click('#hr-root .js-login button'); await wait(600); }
    assert.ok(await page.$('#hr-root .js-tdate'), 'date field');
    assert.strictEqual(await page.$eval('#hr-root .js-tdate', e => e.value), '');
    await page.type('#hr-root .js-tdriver', 'Riley Notaperson'); await page.click('#hr-root .js-treason[value=Reliability]'); await wait(150);
    await page.$eval('#hr-root .js-tdate', e => { e.value = '2026-11-30'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.screenshot({ path: path.join(SHOTS, 'term-06-termination-date.png'), fullPage: true });
    await page.click('#hr-root .js-tgo'); await wait(500);
    const call = apiCalls.filter(c => c.action === 'termCreate').pop(); assert.strictEqual(call.terminationDate, '2026-11-30');
    const row = await page.$$eval('#hr-root .hr-treq tbody tr', a => a.map(r => r.textContent).find(x => /Riley Notaperson/.test(x)));
    assert.ok(/terminated Mon 11\/30/.test(row), row);
    assert.strictEqual(await page.$eval('#hr-root .js-tdate', e => e.value), '', 'date reset after submit');
    const saved = g.post({ action: 'robotTermList', robotKey: KEY }).items.find(x => x.Driver === 'Riley Notaperson');
    assert.deepStrictEqual([saved['Period From'], saved['Period To']], ['2026-05-30', '2026-11-30']);
  });
  await step('Discord Flags (v1.3.0 copy): solvable/solved badges + why-not box, from columns and from the old note line', async () => {
    const F = 'REPLACE_ME_OTHER_KEY_1';
    const base = { flagger: 'Alex Testflagger', messageAuthor: 'Pat Testauthor', messageText: 'flagged text', messageLink: 'https://discord.com/channels/@me/1/2', context: 'DM', status: 'New' };
    g.post({ action: 'appendDiscordFlag', key: F, flag: Object.assign({ flagId: 'SV-NO' }, base, { reason: 'Behavior', solvableByReporter: 'No', note: 'plain note' }) });
    g.post({ action: 'appendDiscordFlag', key: F, flag: Object.assign({ flagId: 'SV-YESYES' }, base, { reason: 'Complaint', solvableByReporter: 'Yes', solvedByReporter: 'Yes' }) });
    g.post({ action: 'appendDiscordFlag', key: F, flag: Object.assign({ flagId: 'SV-YESNO' }, base, { reason: 'Benefit question', solvableByReporter: 'Yes', solvedByReporter: 'No', whyNotSolved: '<b>Needs</b> payroll' }) });
    g.post({ action: 'appendDiscordFlag', key: F, flag: Object.assign({ flagId: 'SV-OLDNOTE' }, base, { reason: 'Other', note: 'old style\n[Solvable by reporter: Yes · Solved: No · Why not: saved in note]' }) });
    g.post({ action: 'appendDiscordFlag', key: F, flag: Object.assign({ flagId: 'SV-NONE' }, base, { reason: 'Policy question', note: 'just a note' }) });
    await go('#/hr/discord-flags'); await wait(500);
    const card = (id) => page.$eval('#hr-root [data-id="' + id + '"]', c => ({ text: c.textContent, tags: Array.from(c.querySelectorAll('.hr-solv .tag')).map(t => t.textContent + '|' + (t.classList.contains('yes') ? 'yes' : t.classList.contains('no') ? 'no' : '')), why: (c.querySelector('.hr-msg.fwhy') || {}).textContent || '', whyHtml: (c.querySelector('.hr-msg.fwhy') || {}).innerHTML || '' }));
    let c = await card('SV-NO'); assert.deepStrictEqual(c.tags, ['Solvable by reporter: No|no']); assert.strictEqual(c.why, '');
    c = await card('SV-YESYES'); assert.deepStrictEqual(c.tags, ['Solvable by reporter: Yes|yes', 'Solved by reporter: Yes|yes']);
    c = await card('SV-YESNO'); assert.deepStrictEqual(c.tags, ['Solvable by reporter: Yes|yes', 'Solved by reporter: No|no']);
    assert.ok(/Why wasn’t this solved by the reporter\?<b>Needs<\/b> payroll/.test(c.whyHtml.replace(/<\/?span[^>]*>/g, '')) || /Needs/.test(c.why)); assert.ok(c.whyHtml.indexOf('<b>Needs') < 0, 'why escaped');
    c = await card('SV-OLDNOTE'); assert.deepStrictEqual(c.tags, ['Solvable by reporter: Yes|yes', 'Solved by reporter: No|no']); assert.ok(/saved in note/.test(c.why));
    assert.ok(/old style/.test(c.text) && !/\[Solvable by reporter/.test(c.text), 'bracket line hidden: ' + c.text);
    c = await card('SV-NONE'); assert.deepStrictEqual(c.tags, []); assert.ok(/just a note/.test(c.text));
    await page.screenshot({ path: path.join(SHOTS, 'term-07-flags-solvable.png'), fullPage: true });
  });
  await step('No page errors', async () => { assert.deepStrictEqual(errors, []); });
  await browser.close();
  console.log(results.join('\n')); console.log((results.length - failed) + ' pass, ' + failed + ' fail');
  fs.writeFileSync(path.join(__dirname, 'ui-term-results.txt'), results.join('\n') + '\n' + (results.length - failed) + ' pass, ' + failed + ' fail\n');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
