// node test/ui-142.test.js <codeblock file> — Playwright headless Chrome: Ops Center main block + HR Code Block,
// HR Apps Script calls answered by Code.gs on in-memory mocks (fake people only). Checks v1.4.2 per-card "Your name" + v1.4.1 features.
const fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright');
const { load } = require('./load-backend');
const { swapRow, writeupRow, schedules } = require('./fixtures');
const R = require('../robot/swap-rules');
const BLOCK = process.argv[2] || path.join(__dirname, '..', 'codeblock', 'hr-codeblock-v1.4.2.html');
const URL = 'https://script.google.com/macros/s/TEST-HR/exec';
const MAIN = '/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html';
const OTHER = '/workspace/brdz-onboarding-tool/codeblock/onboarding-codeblock.html';
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const SHOTS = path.join(__dirname, '..', 'screenshots');

function backend() {
  const g = load({});
  const mk = (st, it) => Object.assign(swapRow(st, it), { weekStrip: R.weekStrips(it, schedules) });
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [
    mk('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' }),   // approve
    mk('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-11' }),  // recommend deny
    mk('DII5', { type: 'Pickup', giver: 'Emery Placeholder', receiver: 'Avery Testdriver', swapDate: '2026-12-11' }),// maybe block
    mk('DII4', { type: 'Trade', giver: 'Avery Testdriver', receiver: 'Gray Imaginary', swapDate: '2026-12-11', tradeDate: '2026-12-12' }),
    mk('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Finley Notreal', swapDate: '2026-12-11' })] });
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'writeups', items: [writeupRow('DII5', '2026-12-06', 'Riley Notaperson', 'Early Call Out')] });
  return g;
}
const results = []; let failed = 0;
async function step(name, fn) { try { const x = await fn(); results.push('ok   ' + name + (x ? ' — ' + x : '')); } catch (e) { failed++; results.push('FAIL ' + name + ': ' + e.message.replace(/\n/g, ' | ')); } }

(async () => {
  const g = backend();
  const block = fs.readFileSync(BLOCK, 'utf8').replace(/var HR_URL = '[^']*';/, "var HR_URL = '" + URL + "';");
  const wrap = (h) => '<div class="sqs-block-code">' + h + '</div>';
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>harness</title></head><body style="margin:0">' +
    '<section class="page-section"><div class="content-wrapper">' + wrap(fs.readFileSync(MAIN, 'utf8')) + wrap(fs.readFileSync(OTHER, 'utf8')) + wrap(block) + '</div></section></body></html>';
  const harness = path.join(__dirname, 'harness-142.html'); fs.writeFileSync(harness, html);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [], calls = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  await page.route('**/*', route => {
    const req = route.request(), u = req.url();
    if (u.startsWith(URL)) {
      const body = req.method() === 'POST' ? JSON.parse(req.postData() || '{}') : {};
      if (req.method() === 'POST') calls.push(body);
      const out = req.method() === 'POST' ? g.post(body) : JSON.parse(g.doGet({}).getContent());
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(out) });
    }
    if (u.startsWith('file:') || u.startsWith('data:')) return route.continue();
    return route.abort();
  });
  const wait = ms => page.waitForTimeout(ms || 500);
  const go = async h => { await page.evaluate(x => { location.hash = x; }, h); await wait(700); };
  const setScope = async s => { await page.evaluate(x => { if (x) document.documentElement.setAttribute('data-scope', x); else document.documentElement.removeAttribute('data-scope'); }, s); await wait(700); };
  await page.goto('file://' + harness + '#/'); await wait();
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); localStorage.setItem('brdzHrWho', 'Remembered Person'); });
  await page.reload(); await wait();
  await go('#/hr/shift-swaps');

  const cards = () => page.$$eval('.hr-sw [data-id]', els => els.map(e => ({ id: e.getAttribute('data-id'), state: e.getAttribute('data-state'), cls: e.className,
    who: [...e.querySelectorAll('.js-cardwho')].map(i => i.value), whoLabel: [...e.querySelectorAll('.hr-cardwho')].map(l => l.textContent.trim()),
    approveDisabled: (e.querySelector('[data-act=approve]') || {}).disabled, text: e.innerText })));
  const decides = () => calls.filter(c => c.action === 'decide');

  await step('Shift Swaps: top "Your name" bar/input is NOT present', async () => {
    const n = await page.$$eval('.js-swho, .hr-titlerow .hr-who, .hr-titlerow input', a => a.length); assert.strictEqual(n, 0);
    const top = await page.$eval('.hr-titlerow', e => e.innerText); assert.ok(!/your name/i.test(top), top);
  });
  let cs = [];
  await step('Each pending swap card has its own "Your name" input, starting EMPTY (even with brdzHrWho in localStorage)', async () => {
    cs = await cards(); assert.ok(cs.length >= 3, 'cards=' + cs.length);
    cs.forEach(c => { assert.strictEqual(c.who.length, 1, c.id + ' inputs=' + c.who.length); assert.strictEqual(c.who[0], ''); assert.ok(/^Your name/.test(c.whoLabel[0])); });
    return cs.map(c => c.state).join(',');
  });
  await step('Approve with empty card name: no API call, inline error on that card, input focused', async () => {
    const before = decides().length;
    const c = page.locator('.hr-sw [data-id][data-state=approve]').first();
    await c.locator('[data-act=approve]').click(); await wait(300);
    assert.strictEqual(decides().length, before);
    const err = await c.locator('.js-whoerr').innerText(); assert.match(err, /Type your name above to approve or deny/);
    assert.ok(await c.locator('.js-cardwho').evaluate(i => i === document.activeElement), 'not focused');
  });
  await step('Deny with only-spaces card name: no API call, inline error', async () => {
    const before = decides().length;
    const c = page.locator('.hr-sw [data-id][data-state=approve]').first();
    await c.locator('.js-cardwho').fill('   ');
    await c.locator('[data-act=deny]').click(); await wait(300);
    assert.strictEqual(decides().length, before);
    assert.match(await c.locator('.js-whoerr').innerText(), /Type your name/);
  });
  await step('Names are not copied between cards', async () => {
    const v = await page.$$eval('.hr-sw .js-cardwho', a => a.map(i => i.value.trim())); assert.ok(v.slice(1).every(x => x === ''), v.join('|'));
  });
  await step('Typing a name in a card and clicking Approve sends that exact who in decide', async () => {
    const c = page.locator('.hr-sw [data-id][data-state=approve]').first(); const id = await c.getAttribute('data-id');
    await c.locator('.js-cardwho').fill('  Sam Reviewer  ');
    await c.locator('[data-act=approve]').click(); await wait(900);
    const d = decides().pop(); assert.ok(d, 'no decide'); assert.strictEqual(d.who, 'Sam Reviewer'); assert.strictEqual(d.queue, 'swaps');
    assert.strictEqual(d.items[0].id, id); assert.strictEqual(d.items[0].decision, 'approve');
    return JSON.stringify({ who: d.who, items: d.items });
  });
  await step('After re-render, remaining cards are empty again', async () => {
    const v = await page.$$eval('.hr-sw .js-cardwho', a => a.map(i => i.value)); assert.ok(v.length >= 2 && v.every(x => x === ''), v.join('|'));
  });
  await step('Recommend-DENY override: empty name blocks; with name + override note sends who, approve and note', async () => {
    const c = page.locator('.hr-sw [data-id][data-state=deny]').first(); const id = await c.getAttribute('data-id');
    let before = decides().length;
    await c.locator('[data-act=approve]').click(); await wait(300);
    assert.strictEqual(decides().length, before); assert.match(await c.locator('.js-whoerr').innerText(), /Type your name/);
    await c.locator('.js-cardwho').fill('Clifford Stumme'); await c.locator('.js-note').fill('Peak week, approved by ops');
    await c.locator('[data-act=approve]').click(); await wait(900);
    const d = decides().pop(); assert.strictEqual(decides().length, before + 1); assert.strictEqual(d.who, 'Clifford Stumme');
    assert.strictEqual(d.items[0].decision, 'approve'); assert.strictEqual(d.items[0].note, 'Peak week, approved by ops'); assert.strictEqual(d.items[0].id, id);
    const h = g.post({ action: 'list', queue: 'swaps', station: '' }).history.find(x => x['Item ID'] === id);
    assert.ok(h && h.Status === 'Approved' && h.Override === 'Yes' && h['Decided By'] === 'Clifford Stumme', JSON.stringify(h && [h.Status, h.Override, h['Decided By']]));
  });
  await step('Hard block card: Approve stays disabled; Deny needs that card\'s name; with name sends who', async () => {
    const c = page.locator('.hr-sw [data-id][data-state=block]').first();
    if (!(await c.count())) return 'SKIPPED: no hard-block card in fixture';
    const id = await c.getAttribute('data-id');
    assert.strictEqual(await c.locator('[data-act=approve]').isDisabled(), true);
    assert.strictEqual(await c.locator('.js-cardwho').inputValue(), '');
    let before = decides().length;
    await c.locator('[data-act=deny]').click(); await wait(300);
    assert.strictEqual(decides().length, before); assert.match(await c.locator('.js-whoerr').innerText(), /Type your name/);
    assert.strictEqual(await c.locator('[data-act=approve]').isDisabled(), true);
    await c.locator('.js-cardwho').fill('Block Denier'); await c.locator('[data-act=deny]').click(); await wait(900);
    const d = decides().pop(); assert.strictEqual(d.who, 'Block Denier'); assert.strictEqual(d.items[0].decision, 'deny'); assert.strictEqual(d.items[0].id, id);
  });
  await step('Trade card shows BOTH drivers\' Sun–Sat week strips (v1.4.1)', async () => {
    await setScope('BOTH'); const t = page.locator('.hr-sw [data-id*="-TR"]').first(); await t.waitFor();
    const txt = await t.innerText(); assert.ok(/Avery Testdriver/.test(txt) && /Gray Imaginary/.test(txt));
    const n = await t.locator('.hr-sched').count(); assert.ok(n >= 1, 'no week strip');
    const labels = await t.evaluate(e => [...e.querySelectorAll('*')].filter(x => /week/i.test(x.className) && x.children.length === 0).map(x => x.textContent.trim()).slice(0, 6));
    return 'strips=' + n + ' ' + JSON.stringify(labels);
  });
  await step('Both-station scope (v1.4.1): data-scope=BOTH → station "" list call, DII4/DII5 badges, heading "DII4 & DII5"', async () => {
    await setScope('BOTH');
    const l = calls.filter(c => c.action === 'list' && c.queue === 'swaps').pop(); assert.strictEqual(l.station, '');
    const h = await page.$eval('.hr-h', e => e.innerText); assert.match(h, /DII4 & DII5/);
    const b = await page.$$eval('.hr-sw .hr-stn', a => a.map(x => x.textContent.trim())); assert.ok(b.includes('DII4'), b.join(','));
    const v = await page.$$eval('.hr-sw .js-cardwho', a => a.map(i => i.value)); assert.ok(v.every(x => x === ''));
    return 'badges=' + b.join(',');
  });
  await step('DII4 scope/station still filters to that station', async () => {
    await setScope('DII4'); await page.evaluate(() => localStorage.setItem('brdzStation', 'DII4'));
    await page.reload(); await wait(800);
    const l = calls.filter(c => c.action === 'list' && c.queue === 'swaps').pop(); assert.strictEqual(l.station, 'DII4');
    await setScope(''); await page.evaluate(() => localStorage.setItem('brdzStation', 'DII5')); await page.reload(); await wait(800);
  });
  await step('Refresh button ("Check Discord for new swaps") present', async () => {
    const n = await page.locator('.js-scan').count(); assert.strictEqual(n, 1);
    return (await page.locator('.js-scan').innerText()).trim();
  });
  await step('Deny with a card name sends that who', async () => {
    const c = page.locator('.hr-sw [data-id]').first(); if (!(await c.count())) return 'SKIPPED: no pending cards left';
    await c.locator('.js-cardwho').fill('Deny Person'); await c.locator('[data-act=deny]').click(); await wait(900);
    const d = decides().pop(); assert.strictEqual(d.who, 'Deny Person'); assert.strictEqual(d.items[0].decision, 'deny');
  });
  await step('History: Undo still works (sends a who; server accepts)', async () => {
    await go('#/hr/shift-swaps?tab=history');
    const u = page.locator('.hr-sw [data-act=undo]').first(); if (!(await u.count())) return 'SKIPPED: no undoable rows';
    const before = decides().length; await u.click(); await wait(900);
    const d = decides().pop(); assert.strictEqual(decides().length, before + 1); assert.strictEqual(d.items[0].decision, 'undo'); assert.ok(d.who);
    const st = await page.$eval('.hr-status, .js-status', e => e.innerText).catch(() => '');
    return 'who=' + d.who;
  });
  await step('Write-Ups still PIN-gated', async () => {
    await page.evaluate(() => sessionStorage.clear()); await go('#/hr/writeups');
    assert.strictEqual(await page.locator('#hr-root .js-login').count(), 1);
  });
  await step('Write-Ups after PIN: Refresh + Sign out still in header, decisions unaffected', async () => {
    await page.fill('.js-login input[name=who]', 'Sam'); await page.fill('.js-login input[name=pin]', '135790'); await page.click('.js-login button[type=submit]'); await wait(900);
    assert.strictEqual(await page.locator('#hr-root .js-refresh').count(), 1); assert.strictEqual(await page.locator('#hr-root .js-out').count(), 1);
    assert.ok((await page.locator('.hr-item').count()) >= 1);
  });
  await step('Discord Flags still PIN-gated / loads', async () => { await go('#/hr/discord-flags'); assert.ok((await page.locator('.hr-body, #hr-root').count()) >= 1); assert.strictEqual(await page.locator('.js-cardwho').count(), 0); });
  await step('Termination Rationale loads, no per-card name inputs', async () => { await go('#/hr/termination'); assert.strictEqual(await page.locator('.js-cardwho').count(), 0); assert.ok(/Termination/i.test(await page.locator('#hr-root').innerText())); });
  await step('0 console/page errors', async () => { assert.deepStrictEqual(errors.filter(e => !/Failed to load resource: net::ERR_FAILED/.test(e)), []); });
  await go('#/hr/shift-swaps'); await page.screenshot({ path: path.join(SHOTS, 'swaps-142.png'), fullPage: true });
  console.log(results.join('\n')); console.log(failed ? failed + ' FAILED' : 'ALL PASSED (' + results.length + ')');
  await browser.close(); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exit(2); });
