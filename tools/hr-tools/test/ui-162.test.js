// node test/ui-162.test.js <codeblock file> — Playwright headless Chrome: Ops Center main block + HR Code Block 1.6.2 (Unsigned tab "Dismiss"),
// HR Apps Script calls answered by the real Code.gs 1.6.2 on in-memory mocks (EXAMPLE people only). Browser clock pinned to Mon 12/14/2026 1:30 PM ET.
// Checks: danger Dismiss button on every Unsigned card; confirm names driver + incident date + violation and asks "Dismissed by" (pre-filled, required);
// the card stays marked "Dismissed · deletes from 9MO at Tue 12/15 12:00 AM ET" with Undo; Undo works until the batch claims it; Processing = no Undo;
// Deleted drops off the tab; Failed shows the reason (Dismiss again / Clear); collector sync never wipes or re-shows; station separation; earlier fixes kept.
// Saves mockups/unsigned-v162-dismiss.png (+ -dismissed-mobile.png).
const fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright');
const { load } = require('./load-backend');
const { writeupRow } = require('./fixtures');
const BLOCK = process.argv[2] || path.join(__dirname, '..', 'codeblock', 'hr-codeblock-v1.6.2.html');
const URL = 'https://script.google.com/macros/s/TEST-HR/exec';
const MAIN = '/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html';
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const SHOT = path.join(__dirname, '..', 'mockups', 'unsigned-v162-dismiss.png');
const SHOT_M = path.join(__dirname, '..', 'mockups', 'unsigned-v162-dismissed-mobile.png');
const DEF = n => 'Hey ' + String(n).trim().split(/\s+/)[0] + ', it looks like you have a Big Red document that you still need to sign. Please do so as soon as you\'re able. Thank you, - BRDZ Robot';
const T0 = new Date('2026-12-14T13:30:00-05:00');
const U = (id, driver, violation, level, inc, extra) => Object.assign({ id, driver, violation, level, incidentDate: inc, sentAt: '2026-12-08T12:12:00', source: '9mo' }, extra || {});
const A = U('U5-A', 'Example Driver Alpha', 'Late Call-out', '2-Point Infraction', '2026-12-05');
const B = U('U5-B', 'Example Driver Bravo', 'Early Call-out', '1-Point Infraction', '2026-12-06');
const C = U('U5-C', 'Example Driver Charlie', 'No-Call-No-Show', '2-Point Infraction', '2026-12-07');
const F = U('U4-A', 'Example Driver Foxtrot', 'Late Call-out', '2-Point Infraction', '2026-12-04');
const NEXT = 'Tue 12/15 12:00 AM ET';
const results = []; let failed = 0;
async function step(name, fn) { try { const x = await fn(); results.push('ok   ' + name + (x ? ' — ' + x : '')); } catch (e) { failed++; results.push('FAIL ' + name + ': ' + e.message.replace(/\n/g, ' | ')); } }

(async () => {
  const g = load({ now: T0, props: { WRITEUP_TEXT_WEBHOOK_URL: 'https://hooks.example.test/wutext', WRITEUP_TEXT_WEBHOOK_SECRET: 'wutext-secret-test' } });
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'writeups', items: [writeupRow('DII5', '2026-12-10', 'Example Driver Pending', 'late call out'), writeupRow('DII5', '2026-12-07', 'Example Driver Dill', 'early call out')] });
  const sync = (st, items) => { const r = g.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: st, items }); assert.ok(r.ok, JSON.stringify(r)); return r; };
  sync('DII5', [A, B, C]); sync('DII4', [F]);
  const block = fs.readFileSync(BLOCK, 'utf8').replace(/var HR_URL = '[^']*';/, "var HR_URL = '" + URL + "';");
  const wrap = (h) => '<div class="sqs-block-code">' + h + '</div>';
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>harness</title></head><body style="margin:0">' +
    '<section class="page-section"><div class="content-wrapper">' + wrap(fs.readFileSync(MAIN, 'utf8')) + wrap(block) + '</div></section></body></html>';
  const harness = path.join(__dirname, 'harness-162.html'); fs.writeFileSync(harness, html);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1000 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.clock.install({ time: T0 });
  const errors = [], calls = [], dialogs = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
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
  const go = async h => { await page.evaluate(x => { location.hash = x; }, h); await wait(800); };
  const tabs = () => page.$$eval('#hr-root .hr-tabs a', as => as.map(a => a.textContent.trim() + (a.getAttribute('aria-current') === 'true' ? '*' : '')));
  const cards = () => page.$$eval('.wu-unsigned', cs => cs.map(c => ({ id: c.getAttribute('data-uid'), text: c.innerText, dismissed: c.classList.contains('wu-dismissed'),
    buttons: [...c.querySelectorAll('button')].filter(b => b.offsetParent !== null).map(b => b.textContent.trim()) })));
  const card = id => page.locator('.wu-unsigned[data-uid="' + id + '"]');
  const setStation = async st => { await page.evaluate(s => { localStorage.setItem('brdzStation', s); const d = document.getElementById('brdz-dash'); if (d) d.setAttribute('data-station', s); }, st); await page.reload(); await wait(900); };
  const calledActions = () => calls.map(c => c.action);
  const dbStatus = id => { const sh = g.data.sheets.UnsignedWriteups, hd = sh.data[0], r = sh.data.find(r => r[0] === id); return r ? { status: r[hd.indexOf('Dismiss Status')], by: r[hd.indexOf('Dismissed By')], at: r[hd.indexOf('Dismissed At')], note: r[hd.indexOf('Dismiss Note')] } : null; };

  await page.goto('file://' + harness + '#/'); await wait();
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); });
  await page.reload(); await wait();
  await go('#/hr/writeups?tab=unsigned');
  await page.fill('.js-login input[name=who]', 'Sam Hill'); await page.fill('.js-login input[name=pin]', '135790'); await page.click('.js-login button[type=submit]'); await wait(900);
  await go('#/hr/writeups?tab=unsigned');

  await step('Unsigned tab: 3 DII5 cards; each has Text driver + a red danger "Dismiss" button; no confirm showing; tab count (3)', async () => {
    assert.deepStrictEqual(await tabs(), ['Pending (2)', 'Approved', 'Unsigned (3)*', 'History']);
    const c = await cards(); assert.strictEqual(c.length, 3);
    c.forEach(x => assert.deepStrictEqual(x.buttons, ['Text driver', 'Dismiss'], x.id));
    const st = await page.$$eval('.wu-unsigned .js-open-dismiss', bs => bs.map(b => ({ cls: b.className, bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color })));
    st.forEach(s => { assert.ok(/danger/.test(s.cls)); assert.strictEqual(s.bg, 'rgb(185, 28, 28)'); assert.strictEqual(s.color, 'rgb(255, 255, 255)'); });
    assert.strictEqual(await page.locator('.js-dismiss-panel:visible').count(), 0);
    assert.ok(/Dismiss<\/b> deletes a pending write-up from 9mo at the next batch \(Tue 12\/15 12:00 AM ET\)/.test(await page.locator('#hr-root .hr-hint').first().innerHTML()));
    return 'bg ' + st[0].bg;
  });
  await step('Dismiss opens a confirm naming driver + violation + incident date, the batch time, and a required "Dismissed by" (pre-filled with the signed-in name); no API call yet', async () => {
    const n0 = calls.length; await card('U5-A').locator('.js-open-dismiss').click(); await wait(200);
    const p = card('U5-A').locator('.js-dismiss-panel'); assert.ok(await p.isVisible());
    const t = await p.innerText();
    assert.ok(/Example Driver Alpha/.test(t) && /Late Call-out/.test(t) && /Sat 12\/5/.test(t), t);
    assert.ok(t.includes(NEXT), t); assert.ok(/undo/i.test(t));
    assert.strictEqual(await p.locator('.js-dismiss-by').inputValue(), 'Sam Hill');
    assert.strictEqual(calls.length, n0, 'no call to the web app yet'); assert.deepStrictEqual(dialogs, []);
    return t.replace(/\s+/g, ' ').slice(0, 160);
  });
  await step('Empty "Dismissed by" blocks the click with a message (no API call); Cancel closes the confirm and changes nothing', async () => {
    const n0 = calls.length; const p = card('U5-A').locator('.js-dismiss-panel');
    await p.locator('.js-dismiss-by').fill(''); await p.locator('.js-confirm-dismiss').click(); await wait(200);
    assert.ok(/Type your name/.test(await p.locator('.js-dismiss-hint').innerText())); assert.strictEqual(calls.length, n0);
    await p.locator('.js-cancel-dismiss').click(); await wait(150); assert.ok(!(await p.isVisible()));
    assert.strictEqual(dbStatus('U5-A').status, ''); assert.strictEqual(calls.length, n0);
  });
  await step('Confirm as "Clifford Stumme": dismissUnsigned {id, station, by}; card STAYS, marked "Dismissed · deletes from 9MO at Tue 12/15 12:00 AM ET", by + when, only an Undo button', async () => {
    await card('U5-A').locator('.js-open-dismiss').click(); await wait(150);
    const p = card('U5-A').locator('.js-dismiss-panel'); await p.locator('.js-dismiss-by').fill('Clifford Stumme'); await p.locator('.js-confirm-dismiss').click(); await wait(900);
    const call = calls.filter(c => c.action === 'dismissUnsigned'); assert.strictEqual(call.length, 1);
    assert.deepStrictEqual([call[0].id, call[0].station, call[0].by], ['U5-A', 'DII5', 'Clifford Stumme']);
    const c = await cards(); assert.strictEqual(c.length, 3, 'still 3 cards'); const a = c.find(x => x.id === 'U5-A');
    assert.ok(a.dismissed); assert.ok(a.text.includes('Dismissed · deletes from 9MO at ' + NEXT), a.text); assert.ok(/Dismissed by Clifford Stumme/.test(a.text), a.text);
    assert.deepStrictEqual(a.buttons, ['Undo']);
    assert.deepStrictEqual(c.filter(x => x.id !== 'U5-A').map(x => x.buttons), [['Text driver', 'Dismiss'], ['Text driver', 'Dismiss']]);
    const d = dbStatus('U5-A'); assert.deepStrictEqual([d.status, d.by, d.at], ['Dismissed', 'Clifford Stumme', '2026-12-14T13:30:00']);
    assert.ok(/Example Driver Alpha/.test(a.text)); return a.text.replace(/\s+/g, ' ').slice(0, 200);
  });
  await step('Undo: card goes back to a normal Unsigned card (Text driver + Dismiss) and the backend row is cleared', async () => {
    await card('U5-A').locator('.js-undo-dismiss').click(); await wait(900);
    const a = (await cards()).find(x => x.id === 'U5-A'); assert.ok(!a.dismissed); assert.deepStrictEqual(a.buttons, ['Text driver', 'Dismiss']);
    assert.deepStrictEqual(dbStatus('U5-A'), { status: '', by: '', at: '', note: '' });
    assert.strictEqual(g.post({ action: 'robotListDismissals', robotKey: KEY }).items.length, 0);
  });
  await step('Dismiss A and B again; the dismissed state survives a page reload; the robot sees both for the batch', async () => {
    for (const id of ['U5-A', 'U5-B']) { await card(id).locator('.js-open-dismiss').click(); await wait(100); await card(id).locator('.js-dismiss-by').fill('Clifford Stumme'); await card(id).locator('.js-confirm-dismiss').click(); await wait(800); }
    await page.reload(); await wait(1000);
    const c = await cards(); assert.deepStrictEqual(c.filter(x => x.dismissed).map(x => x.id), ['U5-A', 'U5-B']);
    assert.deepStrictEqual(g.post({ action: 'robotListDismissals', robotKey: KEY }).items.map(x => x.id), ['U5-A', 'U5-B']);
    assert.deepStrictEqual((await tabs())[2], 'Unsigned (3)*');
  });
  await step('Mon 9 AM collector sync (still unsigned in 9mo, then 9mo list missing A): dismissed cards stay dismissed, not duplicated, not wiped, not re-shown as normal', async () => {
    sync('DII5', [A, B, C]); await go('#/hr/writeups?tab=unsigned'); await page.click('#hr-root .js-refresh'); await wait(800);
    let c = await cards(); assert.strictEqual(c.length, 3); assert.deepStrictEqual(c.filter(x => x.dismissed).map(x => x.id), ['U5-A', 'U5-B']);
    const r = sync('DII5', [B, C]); assert.strictEqual(r.removed, 0); assert.strictEqual(r.keptDismissed, 1);
    await page.click('#hr-root .js-refresh'); await wait(800); c = await cards();
    assert.deepStrictEqual(c.map(x => x.id).sort(), ['U5-A', 'U5-B', 'U5-C']); assert.ok(c.find(x => x.id === 'U5-A').dismissed);
    sync('DII5', [A, B, C]);
  });
  await step('Station DII4 is separate: its card is untouched and only DII4 cards show; dismiss there only changes that station', async () => {
    await setStation('DII4'); await go('#/hr/writeups?tab=unsigned');
    const c = await cards(); assert.deepStrictEqual(c.map(x => x.id), ['U4-A']); assert.deepStrictEqual(c[0].buttons, ['Text driver', 'Dismiss']);
    assert.ok(!/Alpha|Bravo|Charlie/.test(await page.locator('#hr-root').innerText()));
    await card('U4-A').locator('.js-open-dismiss').click(); await wait(100); await card('U4-A').locator('.js-confirm-dismiss').click(); await wait(800);   // name pre-filled
    const call = calls.filter(c => c.action === 'dismissUnsigned').pop(); assert.deepStrictEqual([call.id, call.station, call.by], ['U4-A', 'DII4', 'Clifford Stumme']);   // remembered from the last dismiss
    assert.strictEqual(dbStatus('U4-A').status, 'Dismissed'); assert.strictEqual(dbStatus('U5-C').status, '');
    await card('U4-A').locator('.js-undo-dismiss').click(); await wait(700); assert.strictEqual(dbStatus('U4-A').status, '');
    await setStation('DII5'); await go('#/hr/writeups?tab=unsigned');
  });
  await step('Screenshot: A dismissed (Undo), B dismissed, C with the confirm open', async () => {
    await card('U5-C').locator('.js-open-dismiss').click(); await wait(300);
    await page.screenshot({ path: SHOT, clip: await page.evaluate(() => { const r = document.querySelector('#hr-root').getBoundingClientRect(); return { x: 0, y: Math.max(0, r.top + window.scrollY), width: 1080, height: Math.min(1100, r.height + 20) }; }), fullPage: true });
    await card('U5-C').locator('.js-cancel-dismiss').click(); return SHOT;
  });
  await step('Batch claims A (Processing): page shows "deleting it from 9MO now", NO Undo; Undo through the API is refused; a dismissed card cannot be texted', async () => {
    const m = g.post({ action: 'robotMarkDismissal', robotKey: KEY, id: 'U5-A', status: 'Processing' }); assert.ok(m.ok, JSON.stringify(m));
    await page.click('#hr-root .js-refresh'); await wait(800);
    const a = (await cards()).find(x => x.id === 'U5-A'); assert.ok(/deleting it from 9MO now/.test(a.text), a.text); assert.deepStrictEqual(a.buttons, []);
    const tk = await page.evaluate(() => sessionStorage.getItem('brdzHrToken'));
    assert.strictEqual(g.post({ action: 'undoDismissUnsigned', token: tk, id: 'U5-A' }).ok, false);
    assert.strictEqual(g.post({ action: 'queueWriteupText', token: tk, id: 'U5-B', station: 'DII5', driver: 'x', message: 'hi' }).ok, false);
  });
  await step('Undo clicked on a card the batch just claimed: the refusal is shown, no state change, page refreshes to the Processing view', async () => {
    // B is Dismissed on screen; the robot claims it before Sam clicks Undo
    g.post({ action: 'robotMarkDismissal', robotKey: KEY, id: 'U5-B', status: 'Processing' });
    await card('U5-B').locator('.js-undo-dismiss').click(); await wait(900);
    const b = (await cards()).find(x => x.id === 'U5-B'); assert.ok(/deleting it from 9MO now/.test(b.text), b.text); assert.strictEqual(dbStatus('U5-B').status, 'Processing');
  });
  await step('Batch finishes A (Deleted) and fails B (Failed + reason): A drops off the tab and the count; B shows the reason with Dismiss + Clear', async () => {
    assert.ok(g.post({ action: 'robotMarkDismissal', robotKey: KEY, id: 'U5-A', status: 'Deleted', note: 'Deleted and verified gone' }).ok);
    assert.ok(g.post({ action: 'robotMarkDismissal', robotKey: KEY, id: 'U5-B', status: 'Failed', note: 'Two possible matches in 9MO' }).ok);
    await page.click('#hr-root .js-refresh'); await wait(800);
    const c = await cards(); assert.deepStrictEqual(c.map(x => x.id).sort(), ['U5-B', 'U5-C']);
    const b = c.find(x => x.id === 'U5-B'); assert.ok(/Couldn't delete from 9MO: Two possible matches in 9MO/.test(b.text), b.text); assert.deepStrictEqual(b.buttons, ['Text driver', 'Clear', 'Dismiss']);
    assert.deepStrictEqual((await tabs())[2], 'Unsigned (2)*');
    sync('DII5', [A, B, C]); await page.click('#hr-root .js-refresh'); await wait(800);
    assert.deepStrictEqual((await cards()).map(x => x.id).sort(), ['U5-B', 'U5-C'], 'a sync that still lists A does not bring it back');
  });
  await step('Failed card: Clear returns it to normal; Dismiss again re-queues it for the next batch', async () => {
    await card('U5-B').locator('.js-undo-dismiss').click(); await wait(800);
    let b = (await cards()).find(x => x.id === 'U5-B'); assert.deepStrictEqual(b.buttons, ['Text driver', 'Dismiss']); assert.strictEqual(dbStatus('U5-B').status, '');
    await card('U5-B').locator('.js-open-dismiss').click(); await wait(100); await card('U5-B').locator('.js-confirm-dismiss').click(); await wait(800);
    b = (await cards()).find(x => x.id === 'U5-B'); assert.ok(b.dismissed); assert.strictEqual(dbStatus('U5-B').status, 'Dismissed');
  });
  await step('After the Tue 12:00 AM batch time the next batch is Fri 12/18 12:00 AM ET (clock moved to Tue 12:05 AM ET)', async () => {
    await page.clock.setFixedTime(new Date('2026-12-15T00:05:00-05:00')); await page.click('#hr-root .js-refresh'); await wait(800);
    const b = (await cards()).find(x => x.id === 'U5-B'); assert.ok(b.text.includes('Dismissed · deletes from 9MO at Fri 12/18 12:00 AM ET'), b.text);
    await page.clock.setFixedTime(T0); await page.click('#hr-root .js-refresh'); await wait(600);
  });
  await step('Mobile (390 px): dismissed card readable, Undo reachable, no horizontal overflow; screenshot', async () => {
    await page.setViewportSize({ width: 390, height: 900 }); await wait(500);
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(o.sw <= o.cw + 1, JSON.stringify(o));
    await card('U5-B').screenshot({ path: SHOT_M }); await page.setViewportSize({ width: 1080, height: 1000 }); await wait(300); return SHOT_M;
  });
  await step('Earlier features kept: Pending (Write Up / Excuse / Hold, no Approve-all), Approved tab, first-name "Big Red" default text + Text driver queues, History', async () => {
    await go('#/hr/writeups'); const lab = await page.$$eval('.hr-item[data-id] .hr-act button', bs => bs.map(b => b.textContent.trim())); assert.deepStrictEqual([...new Set(lab)], ['Write Up', 'Excuse', 'Hold']); assert.strictEqual(await page.locator('.js-all').count(), 0);
    await go('#/hr/writeups?tab=approved'); assert.ok(/No approved write-ups waiting/.test(await page.locator('#hr-root').innerText()));
    await go('#/hr/writeups?tab=history'); assert.ok(await page.locator('#hr-root .hr-tabs').isVisible());
    await go('#/hr/writeups?tab=unsigned'); await card('U5-C').locator('.js-open-text').click(); await wait(150);
    assert.strictEqual(await card('U5-C').locator('textarea.js-text-body').inputValue(), DEF('Example Driver Charlie'));
    await card('U5-C').locator('.js-send-text').click(); await wait(900);
    const q = calls.filter(c => c.action === 'queueWriteupText').pop(); assert.strictEqual(q.id, 'U5-C'); assert.strictEqual(q.message, DEF('Example Driver Charlie'));
    const c = (await cards()).find(x => x.id === 'U5-C'); assert.ok(/Text queued/.test(c.text));
  });
  await step('No dead white space: the HR block ends within ~80 px of the last card (no 640px / viewport floor)', async () => {
    await page.setViewportSize({ width: 1080, height: 1000 }); await go('#/hr/writeups?tab=unsigned'); await page.click('#hr-root .js-refresh'); await wait(800);
    const m = await page.evaluate(() => { const cs = [...document.querySelectorAll('.wu-unsigned')]; const last = Math.max(...cs.map(c => c.getBoundingClientRect().bottom + window.scrollY)); const rt = document.querySelector('#hr-root').getBoundingClientRect(); return { gap: rt.bottom + window.scrollY - last }; });   // content end vs last card (the document can be shorter than the viewport)
    assert.ok(m.gap < 80, JSON.stringify(m)); return 'gap=' + Math.round(m.gap) + 'px';
  });
  await step('0 JS console/page errors; no browser confirm() dialogs were needed', async () => {
    const real = errors.filter(e => !/Failed to load resource: net::ERR_FAILED/.test(e)); assert.deepStrictEqual(real, []); assert.deepStrictEqual(dialogs, []); return 'errors=' + real.length;
  });
  console.log(results.join('\n')); console.log('console errors captured: ' + JSON.stringify(errors));
  console.log(failed ? failed + ' FAILED' : 'ALL PASSED (' + results.length + ')');
  fs.writeFileSync(path.join(__dirname, 'ui-162-results.txt'), results.join('\n') + '\n' + (failed ? failed + ' FAILED' : 'ALL PASSED (' + results.length + ')') + '\n');
  await browser.close(); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exit(2); });
