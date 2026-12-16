// node test/ui-150.test.js <codeblock file> — Playwright headless Chrome: Ops Center main block + HR Code Block 1.5.0,
// HR Apps Script calls answered by Code.gs on in-memory mocks; the writeups list response gets a mocked "unsigned" array (EXAMPLE people only).
// Checks v1.5.0: Unsigned tab + editable "Text driver" composer; keeps v1.4.3 (no Sign out, Refresh, Pending/History, Shift Swaps per-card name).
// Saves mockups/writeup-v150-unsigned.png.
const fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright');
const { load } = require('./load-backend');
const { swapRow, writeupRow, schedules } = require('./fixtures');
const R = require('../robot/swap-rules');
const BLOCK = process.argv[2] || path.join(__dirname, '..', 'codeblock', 'hr-codeblock-v1.5.0.html');
const URL = 'https://script.google.com/macros/s/TEST-HR/exec';
const MAIN = '/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html';
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const SHOT = path.join(__dirname, '..', 'mockups', 'writeup-v150-unsigned.png');
const DEF = n => 'Hey ' + n + ', it looks like you have a big red document that you still need to sign. Please do so as soon as you\'re able. Thank you, - BRDZ Robot';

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
// Mocked unsigned 9MO write-ups (EXAMPLE data). Days chosen so the pills read "Unsigned · 4 days" etc.
const UNSIGNED = [
  { id: 'U-EXAMPLE-A', station: 'DII5', driver: 'Example Driver A', violation: 'Late Call-out', level: '2-Point Infraction', incidentDate: '2026-12-05', sentAt: '2026-12-08 12:12', daysUnsigned: 4, textCount: 0 },
  { id: 'U-EXAMPLE-B', station: 'DII5', driver: 'Example Driver B', violation: 'No-Call-No-Show', level: '2-Point Infraction', incidentDate: '2026-12-03', sentAt: '2026-12-07 12:05', daysUnsigned: 5, textCount: 1, lastTextedAt: '2026-12-10 13:15' },
];
const queued = [];
const results = []; let failed = 0;
async function step(name, fn) { try { const x = await fn(); results.push('ok   ' + name + (x ? ' — ' + x : '')); } catch (e) { failed++; results.push('FAIL ' + name + ': ' + e.message.replace(/\n/g, ' | ')); } }

(async () => {
  const g = backend();
  const block = fs.readFileSync(BLOCK, 'utf8').replace(/var HR_URL = '[^']*';/, "var HR_URL = '" + URL + "';");
  const wrap = (h) => '<div class="sqs-block-code">' + h + '</div>';
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>harness</title></head><body style="margin:0">' +
    '<section class="page-section"><div class="content-wrapper">' + wrap(fs.readFileSync(MAIN, 'utf8')) + wrap(block) + '</div></section></body></html>';
  const harness = path.join(__dirname, 'harness-150.html'); fs.writeFileSync(harness, html);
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
      let out;
      if (body.action === 'queueWriteupText') {
        const it = UNSIGNED.find(x => x.id === body.id); if (it) it.textQueued = true; queued.push(body);
        out = { ok: true };
      } else {
        out = req.method() === 'POST' ? g.post(body) : JSON.parse(g.doGet({}).getContent());
        if (body.action === 'list' && body.queue === 'writeups' && out && out.ok) out.unsigned = JSON.parse(JSON.stringify(UNSIGNED));
      }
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
  const noSignout = async where => { const s = await signouts(); assert.strictEqual(s.buttons + s.jsOut, 0, where + ' ' + JSON.stringify(s)); assert.ok(!s.text, where); };
  const tabs = () => page.$$eval('#hr-root .hr-tabs a', as => as.map(a => a.textContent.trim() + (a.getAttribute('aria-current') === 'true' ? '*' : '')));
  const decides = () => calls.filter(c => c.action === 'decide');
  await page.goto('file://' + harness + '#/'); await wait();
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); });
  await page.reload(); await wait();

  await step('Shift Swaps: 0 Sign out; per-card "Your name" kept; tabs unchanged (Pending / History, no Unsigned)', async () => {
    await go('#/hr/shift-swaps'); await noSignout('swaps');
    const n = await page.locator('.hr-sw .js-cardwho').count(); assert.ok(n >= 1, 'no per-card name inputs');
    const t = await tabs(); assert.deepStrictEqual(t, ['Pending (2)*', 'History']);
    return 'name inputs=' + n + '; tabs=' + t.join(' | ');
  });
  await step('Write-Ups after PIN: Refresh present, 0 Sign out', async () => {
    await page.evaluate(() => sessionStorage.clear()); await go('#/hr/writeups');
    assert.strictEqual(await page.locator('#hr-root .js-login').count(), 1); await noSignout('login');
    await page.fill('.js-login input[name=who]', 'Sam'); await page.fill('.js-login input[name=pin]', '135790'); await page.click('.js-login button[type=submit]'); await wait(900);
    assert.strictEqual(await page.locator('#hr-root .js-refresh').count(), 1); await noSignout('writeups');
  });
  await step('Write-Ups lede: approved write-ups go out Mon & Thu after 12:00 AM ET (midnight) with Samantha Hill as Coached By', async () => {
    const l = await page.$eval('.hr-lede', e => e.innerText);
    assert.ok(/Monday & Thursday after 12:00 AM ET with Samantha Hill as Coached By/.test(l), l); assert.ok(!/12:00 PM/.test(l), l); assert.ok(!/that night/.test(l), l);
    return l;
  });
  await step('Tabs: Pending (2) | Unsigned (2) | History; Pending shows 2 EXAMPLE cards', async () => {
    const t = await tabs(); assert.deepStrictEqual(t, ['Pending (2)*', 'Unsigned (2)', 'History']);
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 2);
    return t.join(' | ');
  });
  let cards = [];
  await step('Unsigned tab (#/hr/writeups?tab=unsigned): 2 unsigned cards with driver, violation/level, incident, sent in 9mo, days pill, text summary, Text driver', async () => {
    await page.click('#hr-root .hr-tabs a[href="#/hr/writeups?tab=unsigned"]'); await wait(800);
    assert.match(page.url(), /tab=unsigned/);
    const t = await tabs(); assert.deepStrictEqual(t, ['Pending (2)', 'Unsigned (2)*', 'History']);
    cards = await page.$$eval('.wu-unsigned', cs => cs.map(c => ({ driver: c.getAttribute('data-driver'), text: c.innerText, pill: c.querySelector('.hr-pill').textContent,
      btn: c.querySelector('.js-open-text') && c.querySelector('.js-open-text').textContent.trim(), panelHidden: c.querySelector('.js-text-panel').hidden })));
    assert.strictEqual(cards.length, 2);
    const a = cards.find(c => c.driver === 'Example Driver A'), b = cards.find(c => c.driver === 'Example Driver B');
    assert.ok(/Example Driver A – Late Call-out/.test(a.text), a.text); assert.ok(/2-Point Infraction/.test(a.text)); assert.ok(/Incident Sat 12\/5/.test(a.text), a.text);
    assert.ok(/Sent in 9mo Tue 12\/8 12:12 PM ET/.test(a.text), a.text); assert.strictEqual(a.pill, 'Unsigned · 4 days'); assert.ok(/Not texted yet/.test(a.text));
    assert.strictEqual(b.pill, 'Unsigned · 5 days'); assert.ok(/Texted 1× · last sent Thu 12\/10 1:15 PM ET/.test(b.text), b.text);
    cards.forEach(c => { assert.strictEqual(c.btn, 'Text driver'); assert.strictEqual(c.panelHidden, true); });
    assert.strictEqual(await page.locator('.js-all').count(), 0);
    await noSignout('unsigned');
    return cards.map(c => c.driver + ': ' + c.pill + ' / ' + c.text.split('\n').filter(x => /text/i.test(x) && !/^Text driver$/.test(x)).join(' ')).join(' || ');
  });
  await step('Text driver (A) opens editable textarea pre-filled with the exact default message; label mentions Quo HR (555) 555-0102', async () => {
    const a = page.locator('.wu-unsigned[data-driver="Example Driver A"]');
    await a.locator('.js-open-text').click(); await wait(200);
    assert.strictEqual(await a.locator('.js-text-panel').isVisible(), true);
    const v = await a.locator('textarea.js-text-body').inputValue(); assert.strictEqual(v, DEF('Example Driver A'));
    const lbl = await a.locator('.js-text-panel label').innerText(); assert.strictEqual(lbl, "Text message (editable · sends from Quo HR (555) 555-0102 to driver's personal phone)");
    assert.strictEqual(await a.locator('.js-send-text').innerText(), 'Send text'); assert.strictEqual(await a.locator('.js-cancel-text').innerText(), 'Cancel');
    assert.strictEqual(await a.locator('.js-send-text').isDisabled(), false);
    assert.strictEqual(await page.locator('.wu-unsigned[data-driver="Example Driver B"] .js-text-panel').isVisible(), false);
    const cnt = await a.locator('.js-text-count').innerText();
    // toggle closed and open again
    await a.locator('.js-open-text').click(); await wait(150); assert.strictEqual(await a.locator('.js-text-panel').isVisible(), false);
    await a.locator('.js-open-text').click(); await wait(150); assert.strictEqual(await a.locator('.js-text-panel').isVisible(), true);
    return JSON.stringify(v) + ' · ' + cnt;
  });
  await step('Empty message: Send text disabled with inline hint; Cancel closes the composer', async () => {
    const a = page.locator('.wu-unsigned[data-driver="Example Driver A"]');
    await a.locator('textarea.js-text-body').fill('   '); await wait(100);
    assert.strictEqual(await a.locator('.js-send-text').isDisabled(), true);
    const hint = await a.locator('.js-text-hint').innerText(); assert.ok(/Type a message/.test(hint), hint);
    await a.locator('.js-cancel-text').click(); await wait(100); assert.strictEqual(await a.locator('.js-text-panel').isVisible(), false);
    await a.locator('.js-open-text').click(); await wait(100);
    await a.locator('textarea.js-text-body').fill(DEF('Example Driver A')); await wait(100);
    assert.strictEqual(await a.locator('.js-send-text').isDisabled(), false);
  });
  await step('Screenshot: Unsigned tab, Example Driver A composer open (exact default message + Send text), Example Driver B collapsed (Text driver + Texted 1×)', async () => {
    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); document.querySelectorAll('.hr-toast').forEach(t => t.remove()); });
    await wait(200);
    const box = await page.locator('#hr-root').boundingBox();
    const last = await page.$$eval('.wu-unsigned', cs => Math.max(...cs.map(c => c.getBoundingClientRect().bottom + window.scrollY)));
    await page.screenshot({ path: SHOT, clip: { x: box.x, y: box.y, width: box.width, height: last - box.y + 28 }, fullPage: true });
    return 'container width=' + Math.round(box.width);
  });
  await step('Editing works; Send text posts the edited message to queueWriteupText {id, station, driver, message}', async () => {
    const a = page.locator('.wu-unsigned[data-driver="Example Driver A"]');
    const edited = DEF('Example Driver A') + ' (EXAMPLE edit: please sign by Friday.)';
    await a.locator('textarea.js-text-body').fill(edited); await wait(100);
    assert.strictEqual(await a.locator('textarea.js-text-body').inputValue(), edited);
    await a.locator('.js-send-text').click(); await wait(1000);
    const q = calls.filter(c => c.action === 'queueWriteupText'); assert.strictEqual(q.length, 1);
    const { action, token, ...rest } = q[0]; assert.deepStrictEqual(rest, { id: 'U-EXAMPLE-A', station: 'DII5', driver: 'Example Driver A', message: edited });
    assert.ok(token, 'PIN token sent');
    const at = await page.locator('.wu-unsigned[data-driver="Example Driver A"]').innerText(); assert.ok(/Text queued/.test(at), at);
    return JSON.stringify(rest);
  });
  await step('Refresh re-loads the Unsigned list from the API and stays on the Unsigned tab', async () => {
    const before = calls.filter(c => c.action === 'list' && c.queue === 'writeups').length;
    await page.click('#hr-root .js-refresh'); await wait(900);
    assert.strictEqual(calls.filter(c => c.action === 'list' && c.queue === 'writeups').length, before + 1);
    assert.deepStrictEqual(await tabs(), ['Pending (2)', 'Unsigned (2)*', 'History']);
  });
  await step('Switch back to Pending: 2 EXAMPLE cards, Approve still works', async () => {
    await page.click('#hr-root .hr-tabs a[href="#/hr/writeups"]'); await wait(800);
    assert.deepStrictEqual(await tabs(), ['Pending (2)*', 'Unsigned (2)', 'History']);
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 2);
    const c = page.locator('.hr-item[data-id]', { hasText: 'Example Driver A' }); const id = await c.getAttribute('data-id');
    await c.locator('[data-act=approve]').click(); await wait(900);
    const d = decides().pop(); assert.strictEqual(d.items[0].id, id); assert.strictEqual(d.items[0].decision, 'approve');
    return JSON.stringify(d.items[0]);
  });
  await step('History tab: Example Driver A Approved, "Mon/Thu night after 12 AM" for not-yet-issued; Undo offered', async () => {
    await page.click('#hr-root .hr-tabs a[href="#/hr/writeups?tab=history"]'); await wait(800);
    assert.deepStrictEqual(await tabs(), ['Pending (1)', 'Unsigned (2)', 'History*']);
    const t = await page.locator('#hr-root').innerText(); assert.ok(/Example Driver A/.test(t) && /Approved/.test(t), t.slice(0, 400));
    assert.ok(!/Tonight ~11 PM/.test(t)); await noSignout('history');
    return 'undo buttons=' + (await page.locator('[data-act=undo]').count()) + '; issued col has "Mon/Thu night after 12 AM"=' + /Mon\/Thu night after 12 AM/.test(t);
  });
  await step('Hold + Decline still work on Pending', async () => {
    await go('#/hr/writeups');
    const b = page.locator('.hr-item[data-id]', { hasText: 'Example Driver B' }); const bid = await b.getAttribute('data-id');
    await b.locator('.js-viol').selectOption('Late Call-out'); await b.locator('.js-level').selectOption('2-Point Infraction'); await b.locator('.js-note').fill('EXAMPLE note');
    await b.locator('[data-act=hold]').click(); await wait(900);
    let d = decides().pop(); assert.strictEqual(d.items[0].id, bid); assert.strictEqual(d.items[0].decision, 'hold');
    const b2 = page.locator('.hr-item[data-id]', { hasText: 'Example Driver B' });
    await b2.locator('[data-act=decline]').click(); await wait(900);
    d = decides().pop(); assert.strictEqual(d.items[0].decision, 'decline');
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 0);
  });
  await step('Unsigned tab with no unsigned items shows "No unsigned 9MO write-ups at DII5."', async () => {
    const saved = UNSIGNED.splice(0, UNSIGNED.length);
    await go('#/hr/writeups?tab=unsigned');
    const t = await page.locator('#hr-root').innerText(); assert.ok(/No unsigned 9MO write-ups at DII5\./.test(t), t);
    assert.deepStrictEqual(await tabs(), ['Pending (0)', 'Unsigned*', 'History']);   // count hidden when 0
    UNSIGNED.push(...saved); await go('#/hr/writeups');
  });
  await step('Discord Flags: loads, Refresh present, 0 Sign out', async () => {
    await go('#/hr/discord-flags'); assert.ok(/Discord Flags/.test(await page.locator('#hr-root').innerText()));
    assert.strictEqual(await page.locator('#hr-root .js-refresh').count(), 1); await noSignout('flags');
  });
  await step('Termination Rationale: loads, Refresh present, 0 Sign out', async () => {
    await go('#/hr/termination'); assert.ok(/Termination Rationale/.test(await page.locator('#hr-root').innerText()));
    assert.strictEqual(await page.locator('#hr-root .js-refresh').count(), 1); await noSignout('term');
  });
  await step('0 JS console/page errors', async () => {
    const real = errors.filter(e => !/Failed to load resource: net::ERR_FAILED/.test(e));
    assert.deepStrictEqual(real, []); return 'errors=' + real.length + (errors.length ? ' (ignored blocked external resources: ' + errors.length + ')' : '');
  });
  console.log(results.join('\n')); console.log('console errors captured: ' + JSON.stringify(errors));
  console.log(failed ? failed + ' FAILED' : 'ALL PASSED (' + results.length + ')');
  await browser.close(); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exit(2); });
