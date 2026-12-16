// node test/ui.test.js — headless Chrome: live main Ops Center block copy + Onboarding block + the HR Code Block,
// every HR Apps Script call answered by Code.gs running on in-memory mocks (fake people only).
const fs = require('fs'), path = require('path'), assert = require('assert');
const puppeteer = require('puppeteer-core');
const { load } = require('./load-backend');
const { swapRow, writeupRow } = require('./fixtures');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'screenshots');
const URL = 'https://script.google.com/macros/s/TEST-HR/exec';
const MAIN = '/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html';
const OTHER = '/workspace/brdz-onboarding-tool/codeblock/onboarding-codeblock.html';
const KEY = 'REPLACE_ME_OTHER_KEY_2';

function backend() {
  const g = load({ writeupLog: [['Log ID', 'Station', 'Driver', 'Incident Date', 'Cortex Event', '9mo Violation', '9mo Level', 'Points', 'Prior Attendance Writeups (9mo)', 'Status', 'Sent to Sam (date)', "Sam's Item #", "Sam's Decision", "Sam's Note", 'Issued in 9mo (date/time)'],
    ['DII5-2026-11-20-Old Fakename-ECO', 'DII5', 'Old Fakename', '2026-11-20', 'CALL OUT: Early', 'Early Call-out', '1-Point Infraction', '1', '0', 'Issued', '2026-11-23', '1', 'Approved', '', '2026-11-23 11:07 PM ET']] });
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [
    swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' }),
    swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-11' }),
    swapRow('DII5', { type: 'Pickup', giver: 'Emery Placeholder', receiver: 'Casey Mockford', swapDate: '2026-12-11' }),
    swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Finley Notreal', swapDate: '2026-12-11' }),
    swapRow('DII4', { type: 'Trade', giver: 'Avery Testdriver', receiver: 'Gray Imaginary', swapDate: '2026-12-11', tradeDate: '2026-12-12' })] });
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'writeups', items: [
    writeupRow('DII5', '2026-12-05', 'Jordan Fakesmith', 'late call out', { 'Prior Attendance Writeups (9mo)': '1', 'Repeat Note': '2nd call-out this week' }),
    writeupRow('DII5', '2026-12-06', 'Riley Notaperson', 'Early Call Out'),
    writeupRow('DII5', '2026-12-06', 'Sky Testcase', ''),
    writeupRow('DII4', '2026-12-05', 'Morgan Dummy', 'NCNS')] });
  return g;
}

const results = []; let failed = 0;
async function step(name, fn) { try { await fn(); results.push('ok  ' + name); } catch (e) { failed++; results.push('FAIL ' + name + ': ' + e.message.split('\n')[0]); } }

(async () => {
  const g = backend();
  // The deployed block has the real web app URL in HR_URL; point the harness copy at the mocked TEST-HR URL (source file untouched).
  const block = fs.readFileSync(path.join(ROOT, 'codeblock/hr-codeblock.html'), 'utf8').replace(/var HR_URL = '[^']*';/, "var HR_URL = '" + URL + "';");
  if (block.indexOf("var HR_URL = '" + URL + "';") < 0) throw new Error('could not set harness HR_URL');
  const wrap = (h) => '<div class="sqs-block-code">' + h + '</div>';
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>harness</title></head><body style="margin:0">' +
    '<section class="page-section"><div class="content-wrapper">' + wrap(fs.readFileSync(MAIN, 'utf8')) + wrap(fs.readFileSync(OTHER, 'utf8')) + wrap(block) + '</div></section></body></html>';
  const harness = path.join(__dirname, 'harness.html'); fs.writeFileSync(harness, html);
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
    if (u.startsWith('file:') || u.startsWith('data:')) return req.continue();
    return req.abort();
  });
  await page.setViewport({ width: 1440, height: 1000 });
  const wait = (ms) => new Promise(r => setTimeout(r, ms || 350));
  const go = async (hash) => { await page.evaluate(h => { location.hash = h; }, hash); await wait(); };
  await page.goto('file://' + harness + '#/'); await wait();
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); });
  await page.reload(); await wait();

  await step('Home still shows the 5 department tiles (main block intact)', async () => {
    const n = await page.$$eval('#brdz-dash [data-view="home"] .bd-tile', a => a.length); assert.strictEqual(n, 5);
  });
  await step('HR page: 3 tiles before "More tools", "No tools here yet" hidden', async () => {
    await go('#/hr');
    const names = await page.$$eval('#brdz-dash [data-view="dept"] .bd-grid > *', a => a.map(x => x.querySelector('.bd-name').textContent.trim()));
    assert.deepStrictEqual(names, ['Shift Swaps', 'Write-Ups', 'Discord Flags', 'More tools']);
    const ledeHidden = await page.$eval('#brdz-dash [data-view="dept"] p.bd-lede', p => p.hidden); assert.strictEqual(ledeHidden, true);
    await page.screenshot({ path: path.join(SHOTS, '01-hr-tiles.png') });
  });
  await step('Other departments unaffected (Planning has no HR tiles)', async () => {
    await go('#/planning');
    const hr = await page.$$eval('#brdz-dash [data-view="dept"] [data-hr-tile]', a => a.length); assert.strictEqual(hr, 0);
  });
  await step('Shift Swaps (1.2.0): opens straight to the queue, no PIN screen, "Your name" field instead of Sign out', async () => {
    await page.evaluate(() => { sessionStorage.removeItem('brdzHrToken'); localStorage.removeItem('brdzHrWho'); });
    const before = apiCalls.length;
    await go('#/hr/shift-swaps'); await wait(300);
    assert.ok(!(await page.$('#hr-root .js-login')), 'no PIN screen on swaps');
    assert.ok(await page.$('#hr-root .hr-item'), 'swap cards shown');
    assert.ok(await page.$('#hr-root .js-swho'), 'Your name field');
    assert.ok(!(await page.$('#hr-root .js-out')), 'no Sign out on swaps');
    const calls = apiCalls.slice(before).filter(c => c.action === 'list');
    assert.ok(calls.length && calls.every(c => c.queue === 'swaps' && !c.token), 'list swaps sent without a token: ' + JSON.stringify(calls));
    const mainHidden = await page.$eval('#brdz-dash [data-view="dept"]', e => getComputedStyle(e).display === 'none'); assert.ok(mainHidden, 'main body hidden');
  });
  await step('Shift Swaps: decision without a name is blocked in the page (no request sent)', async () => {
    const before = apiCalls.length;
    await page.$$eval('#hr-root .hr-item', a => a.find(c => /Casey Mockford picks up Avery/.test(c.textContent)).querySelector('[data-act=approve]').click()); await wait(400);
    assert.ok(/Enter your name/.test(await page.$eval('#hr-root .js-status', e => e.textContent)));
    assert.strictEqual(apiCalls.slice(before).filter(c => c.action === 'decide').length, 0);
    assert.strictEqual(await page.$$eval('#hr-root .hr-item', a => a.length), 4);
  });
  await step('Moving between tools: PIN-less user opening Write-Ups or Discord Flags gets the PIN screen', async () => {
    await go('#/hr/writeups'); await wait(300);
    assert.ok(await page.$('#hr-root .js-login'), 'writeups PIN gate');
    await go('#/hr/discord-flags'); await wait(300);
    assert.ok(await page.$('#hr-root .js-login'), 'flags PIN gate');
    await go('#/hr/shift-swaps'); await wait(400);
    assert.ok(!(await page.$('#hr-root .js-login')) && await page.$('#hr-root .hr-item'), 'back to swaps: open');
  });
  await step('Write-Ups PIN gate: wrong PIN rejected; right PIN opens Write-Ups', async () => {
    await go('#/hr/writeups');
    assert.ok(await page.$('#hr-root .js-login'));
    const mainHidden = await page.$eval('#brdz-dash [data-view="dept"]', e => getComputedStyle(e).display === 'none'); assert.ok(mainHidden, 'main body hidden');
    await page.type('#hr-root input[name=who]', 'Sam Hill'); await page.type('#hr-root input[name=pin]', '999999');
    await page.click('#hr-root .js-login button'); await wait();
    assert.ok(/Wrong PIN/.test(await page.$eval('#hr-root .js-status', e => e.textContent)));
    await page.$eval('#hr-root input[name=pin]', e => { e.value = ''; }); await page.type('#hr-root input[name=pin]', '135790');
    await page.click('#hr-root .js-login button'); await wait(500);
    assert.ok(await page.$('#hr-root .hr-item'), 'writeup cards shown');
    assert.ok(await page.$('#hr-root .js-out'), 'Sign out still on writeups');
  });
  await step('Swaps: DII5 pending with recommendations, checks, hard stop disables Approve', async () => {
    await go('#/hr/shift-swaps'); await wait(400);
    const cards = await page.$$eval('#hr-root .hr-item', a => a.map(c => ({ t: c.querySelector('.what').textContent, rec: c.querySelector('.hr-pill').textContent, dis: c.querySelector('[data-act=approve]').disabled })));
    assert.strictEqual(cards.length, 4);
    const blake = cards.find(c => /Blake/.test(c.t)); assert.ok(/DENY/.test(blake.rec)); assert.strictEqual(blake.dis, true);
    const casey = cards.find(c => /Casey Mockford picks up Avery/.test(c.t)); assert.ok(/APPROVE/.test(casey.rec)); assert.strictEqual(casey.dis, false);
    const txt = await page.$eval('#hr-root', e => e.textContent);
    assert.ok(/would have 50 h/.test(txt)); assert.ok(/WORK BLOCK/.test(txt)); assert.ok(/called out/.test(txt));
    await page.screenshot({ path: path.join(SHOTS, '02-swaps-pending.png'), fullPage: true });
  });
  await step('Swaps: approve with note -> moves to history; robot sees it Approved (Decided By = typed name, no token)', async () => {
    await go('#/hr/shift-swaps'); await wait(400);
    assert.strictEqual(await page.$eval('#hr-root .js-swho', e => e.value), 'Sam Hill', 'name remembered from the PIN login');
    await page.$eval('#hr-root .js-swho', e => { e.value = ''; }); await page.type('#hr-root .js-swho', 'Casey Reviewer');
    const before = apiCalls.length;
    const id = await page.$$eval('#hr-root .hr-item', a => a.find(c => /Casey Mockford picks up Avery/.test(c.textContent)).getAttribute('data-id'));
    await page.$$eval('#hr-root .hr-item', (a, id) => { const c = a.find(x => x.getAttribute('data-id') === id); c.querySelector('.js-note').value = 'OK per Sam'; c.querySelector('[data-act=approve]').click(); }, id);
    await wait(500);
    assert.strictEqual(await page.$$eval('#hr-root .hr-item', a => a.length), 3);
    const r = g.post({ action: 'robotList', robotKey: KEY, queue: 'swaps' });
    assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].Note, 'OK per Sam'); assert.strictEqual(r.items[0]['Decided By'], 'Casey Reviewer');
    const d = apiCalls.slice(before).filter(c => c.action === 'decide');
    assert.strictEqual(d.length, 1); assert.strictEqual(d[0].who, 'Casey Reviewer');
    assert.strictEqual(await page.evaluate(() => localStorage.getItem('brdzHrWho')), 'Casey Reviewer', 'name saved for next time');
  });
  await step('Swaps: deny one, history shows both with Undo; undo works', async () => {
    await page.$$eval('#hr-root .hr-item', a => a.find(c => /Finley/.test(c.textContent)).querySelector('[data-act=deny]').click()); await wait(500);
    await go('#/hr/shift-swaps?tab=history'); await wait(300);
    const rows = await page.$$eval('#hr-root .hr-hist tbody tr', a => a.map(r => r.textContent));
    assert.strictEqual(rows.length, 2); assert.ok(rows.some(r => /Approved/.test(r)) && rows.some(r => /Denied/.test(r)));
    await page.screenshot({ path: path.join(SHOTS, '03-swaps-history.png') });
    await page.$$eval('#hr-root .hr-hist tbody tr', a => a.find(r => /Denied/.test(r.textContent)).querySelector('[data-act=undo]').click()); await wait(500);
    assert.strictEqual(await page.$$eval('#hr-root .hr-hist tbody tr', a => a.length), 1);
  });
  await step('Station toggle in the existing header switches to DII4 (trade shown)', async () => {
    await go('#/hr/shift-swaps');
    await page.click('#brdz-dash .bd-station[data-station="DII4"]'); await wait(600);
    const t = await page.$eval('#hr-root .hr-h', e => e.textContent); assert.ok(/DII4/.test(t), t);
    const cards = await page.$$eval('#hr-root .hr-item .what', a => a.map(x => x.textContent));
    assert.deepStrictEqual(cards.length, 1); assert.ok(/↔/.test(cards[0]));
    await page.click('#brdz-dash .bd-station[data-station="DII5"]'); await wait(500);
  });
  await step('Write-ups: pending list, UNK needs violation+level, change level, approve all', async () => {
    await go('#/hr/writeups'); await wait(300);
    const n = await page.$$eval('#hr-root .hr-item', a => a.length); assert.strictEqual(n, 3);
    await page.screenshot({ path: path.join(SHOTS, '04-writeups-pending.png'), fullPage: true });
    // UNK approve without picking -> error
    await page.$$eval('#hr-root .hr-item', a => a.find(c => /Sky Testcase/.test(c.textContent)).querySelector('[data-act=approve]').click()); await wait(400);
    assert.ok(/Pick a violation/.test(await page.$eval('#hr-root .js-status', e => e.textContent)));
    // change Riley's level to Verbal, then approve all recommended
    await page.$$eval('#hr-root .hr-item', a => { const c = a.find(x => /Riley/.test(x.textContent)); c.querySelector('.js-level').value = 'Verbal Coaching'; c.querySelector('.js-note').value = 'first one, verbal'; });
    await page.click('#hr-root .js-all'); await wait(600);
    const left = await page.$$eval('#hr-root .hr-item .what', a => a.map(x => x.textContent)); assert.strictEqual(left.length, 1); assert.ok(/Sky/.test(left[0]));
    const ap = g.post({ action: 'robotList', robotKey: KEY, queue: 'writeups' }).items;
    const riley = ap.find(x => /Riley/.test(x.Driver)); assert.strictEqual(riley['Final Level'], 'Verbal Coaching'); assert.strictEqual(riley["Sam's Note"], 'first one, verbal');
    assert.strictEqual(ap.find(x => /Jordan/.test(x.Driver))['Final Level'], '2-Point Infraction');
  });
  await step('Write-ups: UNK approved after choosing violation + level; hold works on DII4', async () => {
    await page.$$eval('#hr-root .hr-item', a => { const c = a.find(x => /Sky/.test(x.textContent)); c.querySelector('.js-viol').value = 'Early Call-out'; c.querySelector('.js-level').value = '1-Point Infraction'; c.querySelector('[data-act=approve]').click(); });
    await wait(500); assert.ok(await page.$('#hr-root .hr-empty'));
    await page.click('#brdz-dash .bd-station[data-station="DII4"]'); await wait(600);
    await page.$$eval('#hr-root .hr-item', a => a[0].querySelector('[data-act=hold]').click()); await wait(500);
    const tab = await page.$eval('#hr-root .hr-tabs a', e => e.textContent); assert.ok(/Pending \(1\)/.test(tab), tab);   // Held stays in pending
    await page.click('#brdz-dash .bd-station[data-station="DII5"]'); await wait(500);
  });
  await step('Write-ups history + older history from the Writeup Log', async () => {
    await go('#/hr/writeups?tab=history'); await wait(300);
    assert.strictEqual(await page.$$eval('#hr-root .hr-hist tbody tr', a => a.length), 3);
    await page.click('#hr-root .js-older'); await wait(500);
    const txt = await page.$eval('#hr-root', e => e.textContent); assert.ok(/Old Fakename/.test(txt));
    await page.screenshot({ path: path.join(SHOTS, '05-writeups-history.png'), fullPage: true });
  });
  await step('Executed items show the robot result and lose Undo', async () => {
    const id = g.post({ action: 'robotList', robotKey: KEY, queue: 'swaps' }).items[0]['Item ID'];
    g.post({ action: 'robotMark', robotKey: KEY, queue: 'swaps', id, status: 'Done', result: 'Shift moved in Cortex; roster re-checked', discordPostedAt: '2026-12-08T21:10:00' });
    await go('#/hr/shift-swaps?tab=history'); await wait(400);
    const row = await page.$eval('#hr-root .hr-hist tbody tr', r => ({ t: r.textContent, undo: !!r.querySelector('[data-act=undo]') }));
    assert.ok(/Done/.test(row.t) && /Shift moved/.test(row.t) && /Posted 12\/8 9:10 PM ET/.test(row.t), row.t); assert.strictEqual(row.undo, false);
  });
  await step('Discord Flags: PIN-gated, lists flags newest first, filter by status', async () => {
    const FKEY = 'REPLACE_ME_OTHER_KEY_1';
    const fl = (id, reason, when, extra) => Object.assign({ flagId: id, flaggedAt: when, flagger: 'Alex Testflagger (@alext)', messageAuthor: 'Pat Testauthor (@patt)', messageText: 'TEST message ' + id, messageLink: 'https://discord.com/channels/@me/5/9', context: 'DM', reason, note: 'note ' + id, status: 'New' }, extra || {});
    g.post({ action: 'appendDiscordFlag', key: FKEY, flag: fl('FLAG-A', 'Conduct or harassment', '12/07/2026 09:00') });
    g.post({ action: 'appendDiscordFlag', key: FKEY, flag: fl('FLAG-B', 'Safety concern', '12/08/2026 14:05') });
    g.post({ action: 'appendDiscordFlag', key: FKEY, flag: fl('FLAG-C', 'Complaint', '12/06/2026 18:30', { status: 'Resolved' }) });
    await page.evaluate(() => sessionStorage.removeItem('brdzHrToken'));
    await go('#/hr/discord-flags'); await wait(300);
    assert.ok(await page.$('#hr-root .js-login'), 'PIN gate for flags');
    await page.type('#hr-root input[name=pin]', '135790'); await page.click('#hr-root .js-login button'); await wait(600);
    const ids = await page.$$eval('#hr-root .hr-item', a => a.map(c => c.getAttribute('data-id')));
    assert.deepStrictEqual(ids, ['FLAG-B', 'FLAG-A'], 'open flags, newest first');
    const chips = await page.$$eval('#hr-root .hr-filters button', a => a.map(b => b.textContent));
    assert.deepStrictEqual(chips, ['Open (2)', 'New (2)', 'In Review (0)', 'Resolved (1)', 'Dismissed (0)', 'All (3)']);
    await page.click('#hr-root [data-filter="Resolved"]'); await wait(500);
    assert.deepStrictEqual(await page.$$eval('#hr-root .hr-item', a => a.map(c => c.getAttribute('data-id'))), ['FLAG-C']);
    await page.click('#hr-root [data-filter="all"]'); await wait(500);
    assert.strictEqual(await page.$$eval('#hr-root .hr-item', a => a.length), 3);
    await page.screenshot({ path: path.join(SHOTS, '08-flags-all.png'), fullPage: true });
  });
  await step('Discord Flags: set status / reviewer / notes and save', async () => {
    await page.$$eval('#hr-root .hr-item', a => { const c = a.find(x => x.getAttribute('data-id') === 'FLAG-B'); c.querySelector('.js-fstatus').value = 'In Review'; c.querySelector('.js-freviewer').value = 'Sam Hill'; c.querySelector('.js-fnotes').value = 'Checking with dispatch'; c.querySelector('.js-fsave').click(); });
    await wait(700);
    const f = g.post({ action: 'list', token: g.post({ action: 'login', who: 'x', pin: '135790' }).token, queue: 'flags' });
    const b = f.pending.find(x => x['Flag ID'] === 'FLAG-B');
    assert.strictEqual(b.Status, 'In Review'); assert.strictEqual(b.Reviewer, 'Sam Hill'); assert.strictEqual(b['Review Notes'], 'Checking with dispatch');
    const txt = await page.$eval('#hr-root .hr-item[data-id="FLAG-B"]', e => e.textContent);
    assert.ok(/In Review/.test(txt) && /Flagger’s note/.test(txt) && /Open message in Discord/.test(txt), txt.slice(0, 300));
    await page.setViewport({ width: 390, height: 844, isMobile: true }); await wait(300);
    const w = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(w <= 400, 'no horizontal overflow (' + w + ')');
    await page.screenshot({ path: path.join(SHOTS, '09-flags-mobile.png'), fullPage: true });
    await page.setViewport({ width: 1440, height: 1000 });
  });
  await step('Mobile: swaps and writeups readable at 390px', async () => {
    await page.setViewport({ width: 390, height: 844, isMobile: true });
    await go('#/hr/shift-swaps'); await wait(400);
    const w = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(w <= 400, 'no horizontal overflow (' + w + ')');
    await page.screenshot({ path: path.join(SHOTS, '06-swaps-mobile.png'), fullPage: true });
    await go('#/hr'); await page.screenshot({ path: path.join(SHOTS, '07-hr-tiles-mobile.png') });
    await page.setViewport({ width: 1440, height: 1000 });
  });
  await step('Leaving HR restores the existing block; session expiry returns to PIN', async () => {
    await go('#/planning/offers');
    assert.strictEqual(await page.$eval('#hr-root', e => e.getAttribute('data-hr-view')), 'off');
    const shown = await page.$eval('#brdz-dash [data-view="offers"]', e => getComputedStyle(e).display !== 'none'); assert.ok(shown, 'offers view visible');
    await page.evaluate(() => sessionStorage.setItem('brdzHrToken', 'expired-token')); await go('#/hr/writeups'); await wait(400);
    assert.ok(await page.$('#hr-root .js-login'), 'login after expiry: ' + await page.$eval('#hr-root', e => e.textContent.slice(0, 300)));
  });
  await step('Not connected yet: placeholder URL shows setup note', async () => {
    const p2 = await browser.newPage(); const raw = path.join(__dirname, 'harness-raw.html');
    fs.writeFileSync(raw, html.replace(URL, 'PASTE_HR_WEB_APP_URL_HERE'));   // "not connected" note
    await p2.goto('file://' + raw + '#/hr/writeups'); await wait(400);
    assert.ok(/isn.t connected yet/.test(await p2.$eval('#hr-root', e => e.textContent))); await p2.close();
  });
  await step('No page errors', async () => { assert.deepStrictEqual(errors, []); });
  await browser.close();
  console.log(results.join('\n'));
  fs.writeFileSync(path.join(__dirname, 'ui-results.txt'), results.join('\n') + '\n' + (results.length - failed) + ' pass, ' + failed + ' fail\n');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
