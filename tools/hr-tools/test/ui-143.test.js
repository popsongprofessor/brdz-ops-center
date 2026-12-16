// node test/ui-143.test.js <codeblock file> — Playwright headless Chrome: Ops Center main block + HR Code Block,
// HR Apps Script calls answered by Code.gs on in-memory mocks (EXAMPLE / fake people only). Checks v1.4.3: no "Sign out" anywhere, Refresh kept,
// Write-Ups pending cards render + function. Saves mockups/writeup-pending-example-live.png.
const fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright');
const { load } = require('./load-backend');
const { swapRow, writeupRow, schedules } = require('./fixtures');
const R = require('../robot/swap-rules');
const BLOCK = process.argv[2] || path.join(__dirname, '..', 'codeblock', 'hr-codeblock-v1.4.3.html');
const URL = 'https://script.google.com/macros/s/TEST-HR/exec';
const MAIN = '/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html';
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const SHOT = path.join(__dirname, '..', 'mockups', 'writeup-pending-example-live.png');

function backend() {
  const g = load({});
  const mk = (st, it) => Object.assign(swapRow(st, it), { weekStrip: R.weekStrips(it, schedules) });
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [
    mk('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' }),
    mk('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-11' })] });
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'writeups', items: [
    writeupRow('DII5', '2026-12-10', 'Example Driver A', 'late call out', { 'Prior Attendance Writeups (9mo)': '1', 'Repeat Note': '2nd call-out this week', 'Prior Coaching (6 mo)': '11/14/26 — Early Call-out (1-Point Infraction)' }),
    writeupRow('DII5', '2026-12-11', 'Example Driver B', '', { 'Prior Attendance Writeups (9mo)': '0' }),
  ] });
  return g;
}
const results = []; let failed = 0;
async function step(name, fn) { try { const x = await fn(); results.push('ok   ' + name + (x ? ' — ' + x : '')); } catch (e) { failed++; results.push('FAIL ' + name + ': ' + e.message.replace(/\n/g, ' | ')); } }

(async () => {
  const g = backend();
  const block = fs.readFileSync(BLOCK, 'utf8').replace(/var HR_URL = '[^']*';/, "var HR_URL = '" + URL + "';");
  const wrap = (h) => '<div class="sqs-block-code">' + h + '</div>';
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>harness</title></head><body style="margin:0">' +
    '<section class="page-section"><div class="content-wrapper">' + wrap(fs.readFileSync(MAIN, 'utf8')) + wrap(block) + '</div></section></body></html>';
  const harness = path.join(__dirname, 'harness-143.html'); fs.writeFileSync(harness, html);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true, deviceScaleFactor: 2 });
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1000 }, deviceScaleFactor: 2 });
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
  const signouts = async () => page.evaluate(() => {
    const root = document.getElementById('hr-root');
    const els = [...root.querySelectorAll('a, button, input[type=button], input[type=submit]')].filter(e => /sign\s*out|log\s*out/i.test(e.textContent + ' ' + (e.value || '')));
    return { buttons: els.length, jsOut: root.querySelectorAll('.js-out').length, text: /sign out/i.test(root.innerText) };
  });
  const decides = () => calls.filter(c => c.action === 'decide');
  await page.goto('file://' + harness + '#/'); await wait();
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); });
  await page.reload(); await wait();

  await step('Shift Swaps: 0 Sign out buttons; per-card "Your name" still present (v1.4.2 kept)', async () => {
    await go('#/hr/shift-swaps'); const s = await signouts(); assert.strictEqual(s.buttons + s.jsOut, 0, JSON.stringify(s)); assert.ok(!s.text);
    const n = await page.locator('.hr-sw .js-cardwho').count(); assert.ok(n >= 1, 'no per-card name inputs');
    return 'swap cards with name input=' + n;
  });
  await step('Write-Ups is still PIN-gated (login screen, 0 Sign out)', async () => {
    await page.evaluate(() => sessionStorage.clear()); await go('#/hr/writeups');
    assert.strictEqual(await page.locator('#hr-root .js-login').count(), 1);
    const s = await signouts(); assert.strictEqual(s.buttons + s.jsOut, 0, JSON.stringify(s));
  });
  await step('Write-Ups after PIN: header has Refresh, 0 Sign out', async () => {
    await page.fill('.js-login input[name=who]', 'Sam'); await page.fill('.js-login input[name=pin]', '135790'); await page.click('.js-login button[type=submit]'); await wait(900);
    assert.strictEqual(await page.locator('#hr-root .js-refresh').count(), 1);
    const s = await signouts(); assert.strictEqual(s.buttons + s.jsOut, 0, JSON.stringify(s)); assert.ok(!s.text);
    return 'header: ' + (await page.$eval('.hr-titlerow .hr-row', e => e.innerText.trim() || '(empty)'));
  });
  let cardInfo = [];
  await step('Write-Ups Pending: 2 EXAMPLE cards render; "Approve all 1 with a recommendation"', async () => {
    assert.match(await page.$eval('.hr-h', e => e.innerText), /Write-Ups/);
    const all = (await page.locator('.js-all').innerText()).trim(); assert.strictEqual(all, 'Approve all 1 with a recommendation');
    cardInfo = await page.$$eval('.hr-item[data-id]', cs => cs.map(c => ({ id: c.getAttribute('data-id'), text: c.innerText, pill: (c.querySelector('.hr-pill') || {}).textContent,
      viol: c.querySelector('.js-viol') ? c.querySelector('.js-viol').options[c.querySelector('.js-viol').selectedIndex].text : null,
      level: c.querySelector('.js-level') ? c.querySelector('.js-level').options[c.querySelector('.js-level').selectedIndex].text : null,
      note: !!c.querySelector('.js-note'), btns: [...c.querySelectorAll('[data-act]')].map(b => b.textContent.trim()) })));
    assert.strictEqual(cardInfo.length, 2);
    cardInfo.forEach(c => { assert.ok(c.note); assert.deepStrictEqual(c.btns, ['Approve', 'Decline', 'Hold']); });
    const a = cardInfo.find(c => /Example Driver A/.test(c.text)); assert.strictEqual(a.pill, '2-Point Infraction – Late Call-out');
    assert.strictEqual(a.viol, 'Late Call-out'); assert.strictEqual(a.level, '2-Point Infraction');
    assert.ok(/Points\s*\n?\s*2/.test(a.text) && /2nd call-out this week/.test(a.text) && /11\/14\/26 — Early Call-out \(1-Point Infraction\)/.test(a.text), a.text);
    const b = cardInfo.find(c => /Example Driver B/.test(c.text)); assert.strictEqual(b.pill, 'No recommendation (type unclear)');
    assert.strictEqual(b.viol, 'Violation…'); assert.strictEqual(b.level, 'Level…');
    return cardInfo.map(c => c.pill).join(' | ');
  });
  await step('Screenshot: Write-Ups Pending with 2 EXAMPLE cards (A, B)', async () => {
    const box = await page.locator('#hr-root').boundingBox();
    const last = await page.$$eval('.hr-item[data-id]', cs => { const b = cs.filter(c => /Example Driver B/.test(c.innerText))[0].getBoundingClientRect(); return b.bottom + window.scrollY; });
    await page.screenshot({ path: SHOT, clip: { x: box.x, y: box.y, width: box.width, height: last - box.y + 28 }, fullPage: true });
    return 'container width=' + Math.round(box.width);
  });
  await step('Refresh re-loads the Write-Ups list from the API', async () => {
    const before = calls.filter(c => c.action === 'list' && c.queue === 'writeups').length;
    await page.click('#hr-root .js-refresh'); await wait(900);
    const after = calls.filter(c => c.action === 'list' && c.queue === 'writeups').length; assert.strictEqual(after, before + 1);
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 2);
  });
  await step('Card dropdowns, note and Hold work (sends hold + note)', async () => {
    const b = page.locator('.hr-item[data-id]', { hasText: 'Example Driver B' });
    await b.locator('.js-viol').selectOption('Late Call-out'); await b.locator('.js-level').selectOption('2-Point Infraction');
    await b.locator('.js-note').fill('EXAMPLE note'); const id = await b.getAttribute('data-id');
    await b.locator('[data-act=hold]').click(); await wait(900);
    const d = decides().pop(); assert.strictEqual(d.queue, 'writeups'); assert.strictEqual(d.items[0].id, id); assert.strictEqual(d.items[0].decision, 'hold'); assert.strictEqual(d.items[0].note, 'EXAMPLE note');
    assert.strictEqual(d.items[0].note, 'EXAMPLE note');
    // Held items stay on the Pending list by design (status "Held (no reply)")
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 2);
    const bt = await page.locator('.hr-item[data-id]', { hasText: 'Example Driver B' }).innerText(); assert.ok(/Held \(no reply\)/.test(bt), bt);
    return JSON.stringify(d.items[0]);
  });
  await step('Approve works on Example Driver A (sends violation + level)', async () => {
    const c = page.locator('.hr-item[data-id]', { hasText: 'Example Driver A' }); const id = await c.getAttribute('data-id');
    await c.locator('[data-act=approve]').click(); await wait(900);
    const d = decides().pop(); assert.strictEqual(d.items[0].id, id); assert.strictEqual(d.items[0].decision, 'approve');
    assert.strictEqual(d.items[0].violation, 'Late Call-out'); assert.strictEqual(d.items[0].level, '2-Point Infraction');
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 1);   // held Example Driver B stays pending
    assert.ok(/Example Driver B/.test(await page.locator('.hr-item[data-id]').innerText()));
    return JSON.stringify(d.items[0]);
  });
  await step('History shows Example Driver A as Approved; Undo still offered', async () => {
    await go('#/hr/writeups?tab=history'); const t = await page.locator('#hr-root').innerText();
    assert.ok(/Example Driver A/.test(t) && /Approved/.test(t), t.slice(0, 400));
    const s = await signouts(); assert.strictEqual(s.buttons + s.jsOut, 0, JSON.stringify(s));
    return 'undo buttons=' + (await page.locator('[data-act=undo]').count());
  });
  await step('Decline works (after Undo back to Pending) and "Approve all X with a recommendation" approves only recommended items', async () => {
    for (let i = 0; i < 2; i++) { const u = page.locator('[data-act=undo]').first(); if (!(await u.count())) break; await u.click(); await wait(900); }
    await go('#/hr/writeups');
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 2);
    const b = page.locator('.hr-item[data-id]', { hasText: 'Example Driver B' }); const bid = await b.getAttribute('data-id');
    await b.locator('.js-viol').selectOption('No-Call-No-Show'); await b.locator('[data-act=decline]').click(); await wait(900);
    let d = decides().pop(); assert.strictEqual(d.items[0].id, bid); assert.strictEqual(d.items[0].decision, 'decline');
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 1);
    await go('#/hr/writeups?tab=history'); const u = page.locator('tr[data-id="' + bid + '"] [data-act=undo]'); await u.click(); await wait(900);
    await go('#/hr/writeups');
    const label = (await page.locator('.js-all').innerText()).trim(); assert.strictEqual(label, 'Approve all 1 with a recommendation');
    const before = decides().length; await page.click('.js-all'); await wait(1200);
    const ds = decides().slice(before); assert.strictEqual(ds.length, 1); assert.strictEqual(ds[0].items.length, 1);
    assert.ok(/Driver A/.test(ds[0].items[0].id) && ds[0].items[0].decision === 'approve', JSON.stringify(ds[0].items));
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 1);
    assert.ok(/Example Driver B/.test(await page.locator('.hr-item[data-id]').innerText()));
    return 'declined ' + bid + '; approve-all approved ' + ds[0].items[0].id;
  });
  await step('Discord Flags: loads, Refresh present, 0 Sign out', async () => {
    await go('#/hr/discord-flags'); assert.ok(/Discord Flags/.test(await page.locator('#hr-root').innerText()));
    assert.strictEqual(await page.locator('#hr-root .js-refresh').count(), 1);
    const s = await signouts(); assert.strictEqual(s.buttons + s.jsOut, 0, JSON.stringify(s)); assert.ok(!s.text);
  });
  await step('Termination Rationale: loads, Refresh present, 0 Sign out', async () => {
    await go('#/hr/termination'); assert.ok(/Termination Rationale/.test(await page.locator('#hr-root').innerText()));
    assert.strictEqual(await page.locator('#hr-root .js-refresh').count(), 1);
    const s = await signouts(); assert.strictEqual(s.buttons + s.jsOut, 0, JSON.stringify(s)); assert.ok(!s.text);
  });
  await step('HR PIN session survives view switches (no Sign out needed; session still valid)', async () => {
    await go('#/hr/writeups'); assert.strictEqual(await page.locator('#hr-root .js-login').count(), 0);
  });
  await step('0 JS console/page errors', async () => {
    const real = errors.filter(e => !/Failed to load resource: net::ERR_FAILED/.test(e));
    assert.deepStrictEqual(real, []); return 'errors=' + real.length + (errors.length ? ' (ignored blocked external resources: ' + errors.length + ')' : '');
  });
  console.log(results.join('\n')); console.log('console errors captured: ' + JSON.stringify(errors));
  console.log(failed ? failed + ' FAILED' : 'ALL PASSED (' + results.length + ')');
  await browser.close(); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exit(2); });
