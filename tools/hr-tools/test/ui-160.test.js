// node test/ui-160.test.js <codeblock file> — Playwright headless Chrome: Ops Center main block + HR Code Block 1.6.0 (HR Flags),
// HR Apps Script calls answered by Code.gs 1.6.0 on in-memory mocks (EXAMPLE people only; the server clock is pinned to Sat 12/12/2026 10:30 PM ET for the flags steps).
// Checks v1.6.0: tile/title "HR Flags", statuses New / Reviewing / Investigating / Resolved (no Dismissed, no In Review), overdue pills + alert bars (New >72h,
// Reviewing >48h, Investigating >7d), permanent notes history (Fleet method): save + view, 48h clock restart; keeps 1.5.0 (Attendance Write Ups + Unsigned/Text driver),
// Shift Swaps, Termination Rationale, 0 Sign out. Saves mockups/hr-flags-v160-preview.png (+ writeup-v160-unsigned.png).
const fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright');
const { load } = require('./load-backend');
const { swapRow, writeupRow, schedules } = require('./fixtures');
const R = require('../robot/swap-rules');
const BLOCK = process.argv[2] || path.join(__dirname, '..', 'codeblock', 'hr-codeblock-v1.6.0.html');
const URL = 'https://script.google.com/macros/s/TEST-HR/exec';
const MAIN = '/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html';
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const SHOT = path.join(__dirname, '..', 'mockups', 'writeup-v160-unsigned.png');
const SHOT_FLAGS = path.join(__dirname, '..', 'mockups', 'hr-flags-v160-preview.png');
const DEF = n => 'Hey ' + String(n).trim().split(/\s+/)[0] + ', it looks like you have a Big Red document that you still need to sign. Please do so as soon as you\'re able. Thank you, - BRDZ Robot';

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
  const harness = path.join(__dirname, 'harness-160.html'); fs.writeFileSync(harness, html);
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
  await step('Switch back to Pending: 2 EXAMPLE cards, no Approve-all button, labels Write Up / Excuse / Hold, Write Up still sends decision approve', async () => {
    await page.click('#hr-root .hr-tabs a[href="#/hr/writeups"]'); await wait(800);
    assert.deepStrictEqual(await tabs(), ['Pending (2)*', 'Unsigned (2)', 'History']);
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 2);
    // 1.6.0 Attendance Write Ups tweaks: no bulk approve-all button; Approve -> "Write Up", Decline -> "Excuse" (data-act unchanged), Hold unchanged
    assert.strictEqual(await page.locator('.js-all').count(), 0); assert.ok(!/Approve all|with a recommendation|need a violation and level first/i.test(await page.locator('#hr-root').innerText()), 'bulk approve button/hint still present');
    const lab = await page.$$eval('.hr-item[data-id] .hr-act button', bs => bs.map(b => b.getAttribute('data-act') + '=' + b.textContent.trim()));
    assert.deepStrictEqual(lab, ['approve=Write Up', 'decline=Excuse', 'hold=Hold', 'approve=Write Up', 'decline=Excuse', 'hold=Hold']);
    assert.ok(!/\bApprove\b|\bDecline\b/.test(await page.locator('.hr-item[data-id]').first().innerText()), 'old labels still visible');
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
  await step('Hold + Excuse still work on Pending (decision values hold / decline unchanged)', async () => {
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
  // ================= HR Flags (1.6.0) =================
  const H = 3600000, T0 = new Date('2026-12-12T22:30:00-05:00'), t0 = T0.getTime();
  g.__setNow(T0);
  const ET = ms => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date(ms)); const q = x => p.find(y => y.type === x).value; return q('year') + '-' + q('month') + '-' + q('day') + 'T' + (q('hour') === '24' ? '00' : q('hour')) + ':' + q('minute') + ':' + q('second'); };
  const MDY = ms => { const e = ET(ms); return e.slice(5, 7) + '/' + e.slice(8, 10) + '/' + e.slice(0, 4) + ' ' + e.slice(11, 16); };
  const ISO = ms => new Date(ms).toISOString();
  g.post({ action: 'list', token: await page.evaluate(() => sessionStorage.getItem('brdzHrToken')), queue: 'flags' });   // creates the DiscordFlags tab
  const fsheet = g.data.sheets.DiscordFlags;
  const addFlag = (id, cols, hist) => { const o = Object.assign({ 'Flag ID': id, Flagger: 'Example Flagger (@flagger, id 1111)', 'Message Author': 'Example Driver A (@exa, id 2222)', 'Message Link': 'https://discord.com/channels/@me/555/999', Context: 'Group DM' }, cols); if (hist) o.NotesHistory = JSON.stringify(hist); fsheet.data.push(fsheet.data[0].map(h => (h in o ? o[h] : ''))); };
  addFlag('FLAG-261208-NEWD', { 'Flagged At': MDY(t0 - 99 * H), Reason: 'Conduct or harassment', 'Message Text': 'EXAMPLE: you never do anything right, I am done with this route.', Status: 'New', 'Message Author': 'Example Driver B (@exb, id 3333)', Note: 'EXAMPLE flagger note: this keeps happening at the station.' });
  addFlag('FLAG-261207-REVD', { 'Flagged At': MDY(t0 - 160 * H), Reason: 'Safety concern', 'Message Text': 'EXAMPLE: the van pulled to the left all day and nobody checked it.', Status: 'Reviewing', 'Status Changed At': ET(t0 - 150 * H), 'Reviewed At': ET(t0 - 56 * H), Reviewer: 'Sam Hill' },
    [{ at: ISO(t0 - 150 * H), by: 'Sam Hill', status: 'Reviewing', note: 'Taking this one. Asked Example Driver A for a statement.' }, { at: ISO(t0 - 56 * H), by: 'Sam Hill', status: 'Reviewing', note: 'Driver sent a statement; waiting on the fleet manager to confirm the repair.' }]);
  addFlag('FLAG-261204-INVD', { 'Flagged At': MDY(t0 - 240 * H), Reason: 'Attendance dispute', 'Message Text': 'EXAMPLE: I was marked as a no-call-no-show but I called dispatch at 5:40.', Status: 'Investigating', 'Status Changed At': ET(t0 - 220 * H), 'Reviewed At': ET(t0 - 20 * H), Reviewer: 'Sam Hill', 'Message Author': 'Example Driver C (@exc, id 4444)' },
    [{ at: ISO(t0 - 238 * H), by: 'Sam Hill', status: 'Reviewing', note: 'Pulled the Cortex call-out log for that morning.' }, { at: ISO(t0 - 220 * H), by: 'Sam Hill', status: 'Investigating', note: 'No record of the call. Asking dispatch for the phone log.' }, { at: ISO(t0 - 20 * H), by: 'Sam Hill', status: 'Investigating', note: 'Dispatch is checking the Quo history; will update when they reply.' }]);
  addFlag('FLAG-261212-NEWK', { 'Flagged At': MDY(t0 - 5 * H), Reason: 'Behavior', 'Message Text': 'EXAMPLE: please move my Friday shift, I have a doctor appointment.', Status: 'New' });
  addFlag('FLAG-261211-REVK', { 'Flagged At': MDY(t0 - 40 * H), Reason: 'Behavior', 'Message Text': 'EXAMPLE: a customer said the driver was rude at the door.', Status: 'Reviewing', 'Status Changed At': ET(t0 - 30 * H), 'Reviewed At': ET(t0 - 6 * H), Reviewer: 'Sam Hill' },
    [{ at: ISO(t0 - 30 * H), by: 'Sam Hill', status: 'Reviewing', note: 'Looking into the delivery photos.' }, { at: ISO(t0 - 6 * H), by: 'Sam Hill', status: 'Reviewing', note: 'Photos look fine; contacting the customer.' }]);
  addFlag('FLAG-261201-LEGC', { 'Flagged At': MDY(t0 - 260 * H), Reason: 'Other', 'Message Text': 'EXAMPLE old flag saved by the 1.5.0 page.', Status: 'In Review', Reviewer: 'Old Reviewer', 'Review Notes': 'Called the manager (saved by 1.5.0)', 'Reviewed At': ET(t0 - 8 * H) });
  addFlag('FLAG-261120-RESO', { 'Flagged At': MDY(t0 - 600 * H), Reason: 'Other', 'Message Text': 'EXAMPLE resolved long ago.', Status: 'Resolved', 'Status Changed At': ET(t0 - 500 * H), 'Reviewed At': ET(t0 - 500 * H), Reviewer: 'Sam Hill' }, [{ at: ISO(t0 - 500 * H), by: 'Sam Hill', status: 'Resolved', note: 'Spoke with both drivers; documented.' }]);
  addFlag('FLAG-261110-DISM', { 'Flagged At': MDY(t0 - 900 * H), Reason: 'Other', 'Message Text': 'EXAMPLE dismissed under the old statuses.', Status: 'Dismissed', 'Review Notes': 'Not an HR matter', Reviewer: 'Sam Hill', 'Reviewed At': ET(t0 - 800 * H) });
  const flagsText = () => page.locator('#hr-root').innerText();
  const chips = () => page.$$eval('#hr-root .hr-filters button', bs => bs.map(b => b.textContent.trim() + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')));
  const card = id => page.locator('.hr-item[data-id="' + id + '"]');
  const ids = () => page.$$eval('.hr-item[data-id]', cs => cs.map(c => c.getAttribute('data-id')));
  const reviews = () => calls.filter(c => c.action === 'reviewFlag');

  await step('HR Flags: tile + page title read "HR Flags" (no "Discord Flags" anywhere), route #/hr/discord-flags still works, Refresh present, 0 Sign out', async () => {
    await go('#/hr'); const tile = await page.evaluate(() => { const t = document.querySelector('[data-hr-tile="flags"]'); return t ? t.textContent : ''; });
    assert.ok(/HR Flags/.test(tile) && !/Discord Flags/.test(tile), tile);
    await go('#/hr/discord-flags'); await wait(500);
    const t = await flagsText(); assert.ok(/HR Flags/.test(t), t.slice(0, 200)); assert.ok(!/Discord Flags/i.test(t), 'Discord Flags text still visible');
    assert.strictEqual(await page.locator('#hr-root h2.hr-h').innerText(), 'HR Flags');
    assert.strictEqual(await page.locator('#hr-root .js-refresh').count(), 1); await noSignout('hr flags'); return 'tile="' + tile.replace(/\s+/g, ' ').trim() + '"';
  });
  await step('Filters: Open (6) · Overdue (3) · New (2) · Reviewing (3) · Investigating (1) · Resolved (2) · All (8); legacy In Review counted as Reviewing, Dismissed as Resolved; no Dismissed / In Review anywhere', async () => {
    const c = await chips();
    assert.deepStrictEqual(c, ['Open (6)*', 'Overdue (3)', 'New (2)', 'Reviewing (3)', 'Investigating (1)', 'Resolved (2)', 'All (8)']);
    const t = await flagsText(); assert.ok(!/Dismissed/.test(t), 'Dismissed visible'); assert.ok(!/In Review/.test(t), 'In Review visible');
    const opts = await page.$$eval('.js-fstatus', ss => ss.map(s => [...s.options].map(o => o.textContent).join('|')));
    opts.forEach(o => assert.strictEqual(o, 'New|Reviewing|Investigating|Resolved'));
    const filt = await page.$$eval('.js-fsort option, .js-ftype option', os => os.map(o => o.textContent).join('|')); assert.ok(!/Dismissed|In Review/.test(filt));
    return c.join(' · ');
  });
  await step('Overdue alert strip: "3 flags are overdue" with a Show overdue button', async () => {
    const t = await page.locator('.js-odalert').innerText(); assert.ok(/3 flags are overdue/.test(t), t);
    assert.strictEqual(await page.locator('.js-showod').count(), 1); return t.replace(/\s+/g, ' ');
  });
  await step('Overdue badges: New >72h (4d 3h), Reviewing >48h (2d 8h), Investigating >7d (9d 4h) each show an Overdue pill + red alert bar with the reason; on-time and Resolved cards do not', async () => {
    await page.click('[data-filter=all]'); await wait(400);
    const od = async id => ({ pill: await card(id).locator('.hr-pill.overdue').count(), bar: await card(id).locator('.js-overdue').count(), cls: await card(id).getAttribute('class'), text: await card(id).locator('.js-overdue').count() ? await card(id).locator('.js-overdue').innerText() : '', title: await card(id).locator('.hr-pill.overdue').count() ? await card(id).locator('.hr-pill.overdue').getAttribute('title') : '' });
    const n = await od('FLAG-261208-NEWD'), r = await od('FLAG-261207-REVD'), i = await od('FLAG-261204-INVD');
    assert.ok(n.pill && n.bar && /overdue/.test(n.cls)); assert.ok(/OVERDUE · New for 4d 3h \(limit 3 days\)/.test(n.text), n.text);
    assert.ok(r.pill && r.bar); assert.ok(/OVERDUE · No update in 2d 8h \(limit 48h\)/.test(r.text), r.text);
    assert.ok(i.pill && i.bar); assert.ok(/OVERDUE · Investigating for 9d 4h \(limit 7 days\)/.test(i.text), i.text); assert.strictEqual(i.title, 'Investigating for 9d 4h (limit 7 days)');
    for (const id of ['FLAG-261212-NEWK', 'FLAG-261211-REVK', 'FLAG-261201-LEGC', 'FLAG-261120-RESO', 'FLAG-261110-DISM']) { const x = await od(id); assert.deepStrictEqual([x.pill, x.bar], [0, 0], id); assert.ok(!/overdue/.test(x.cls), id); }
    const clk = await card('FLAG-261212-NEWK').locator('.hr-clock').innerText(); assert.ok(/In New for 5h · limit 3 days/.test(clk), clk);
    return [n.text, r.text, i.text].map(x => x.split('\n')[0]).join(' || ');
  });
  await step('Statuses on cards: New / Reviewing / Investigating / Resolved pills; old "In Review" row shows Reviewing; old "Dismissed" row shows Resolved', async () => {
    await page.click('[data-filter=all]'); await wait(500);
    const pill = async id => (await card(id).locator('.hr-pill:not(.overdue)').first().innerText()).trim();
    assert.deepStrictEqual([await pill('FLAG-261208-NEWD'), await pill('FLAG-261207-REVD'), await pill('FLAG-261204-INVD'), await pill('FLAG-261201-LEGC'), await pill('FLAG-261110-DISM')], ['New', 'Reviewing', 'Investigating', 'Reviewing', 'Resolved']);
    assert.strictEqual(await card('FLAG-261201-LEGC').locator('.js-fstatus').inputValue(), 'Reviewing'); assert.strictEqual(await card('FLAG-261110-DISM').locator('.js-fstatus').inputValue(), 'Resolved');
  });
  await step('Notes history (Fleet method): entries show who / when (ET) / Status tag / note, permanent-record label, no edit or delete controls', async () => {
    const h = card('FLAG-261204-INVD').locator('.hr-hist'); const t = await h.innerText();
    assert.ok(/NOTES HISTORY \(3\)/i.test(t), t); assert.ok(/Permanent record · notes can’t be edited or deleted/.test(t), t);
    assert.ok(/Sam Hill/.test(t) && /Status → Investigating/.test(t) && /Dispatch is checking the Quo history/.test(t) && /Pulled the Cortex call-out log/.test(t), t);
    assert.ok(/12\/\d+\/2026 \d+:\d{2} (AM|PM) ET/.test(t), t);
    assert.strictEqual(await h.locator('button, input, textarea, select, [contenteditable]').count(), 0, 'history must be read-only');
    const lg = await card('FLAG-261201-LEGC').locator('.hr-hist').innerText(); assert.ok(/NOTES HISTORY \(1\)/i.test(lg) && /Earlier note/.test(lg) && /Called the manager \(saved by 1\.5\.0\)/.test(lg), lg);
    const none = await card('FLAG-261212-NEWK').locator('.hr-hist').innerText(); assert.ok(/NOTES HISTORY \(0\)/i.test(none) && /No notes yet — add one below/.test(none), none);
    return 'INVD history entries=3; legacy shown as "Earlier note"';
  });
  await step('Overdue filter shows exactly the 3 overdue flags (Overdue-first sort option works)', async () => {
    await page.click('[data-filter=overdue]'); await wait(500);
    assert.deepStrictEqual((await ids()).sort(), ['FLAG-261204-INVD', 'FLAG-261207-REVD', 'FLAG-261208-NEWD']);
    await page.click('[data-filter=open]'); await wait(400); await page.selectOption('.js-fsort', 'overdue'); await wait(400);
    const o = await ids(); assert.deepStrictEqual(o.slice(0, 3).sort(), ['FLAG-261204-INVD', 'FLAG-261207-REVD', 'FLAG-261208-NEWD']); assert.strictEqual(o.length, 6);
    await page.selectOption('.js-fsort', 'newest'); await wait(300);
  });
  await step('Screenshot: HR Flags (Overdue filter): New overdue, Reviewing overdue, Investigating overdue with alert bars + saved notes history', async () => {
    await page.click('[data-filter=overdue]'); await wait(500);
    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); document.querySelectorAll('.hr-toast').forEach(t => t.remove()); });
    await wait(200);
    const box = await page.locator('#hr-root').boundingBox();
    const last = await page.$$eval('.hr-item[data-id]', cs => Math.max(...cs.map(c => c.getBoundingClientRect().bottom + window.scrollY)));
    await page.screenshot({ path: SHOT_FLAGS, clip: { x: box.x, y: box.y, width: box.width, height: last - box.y + 28 }, fullPage: true });
    return 'container width=' + Math.round(box.width) + ' height=' + Math.round(last - box.y + 28);
  });
  await step('No-op save (nothing changed, no note) is stopped on the page with a hint; no API call', async () => {
    await page.click('[data-filter=all]'); await wait(400);
    const before = reviews().length; const c = card('FLAG-261207-REVD');
    await c.locator('.js-fsave').click(); await wait(300);
    assert.strictEqual(reviews().length, before); assert.ok(/Nothing to save/.test(await c.locator('.js-hint').innerText()));
  });
  await step('Save a review note on the overdue Reviewing flag: sent as reviewNotes (the NEW note), appended to the history with reviewer + time, input cleared, overdue clears (48h clock restarts)', async () => {
    const c = card('FLAG-261207-REVD'); const msg = 'Fleet manager confirmed the repair is done. Closing the loop with the driver tomorrow.';
    await c.locator('.js-freviewer').fill('Sam Hill'); await c.locator('.js-fnotes').fill(msg); await c.locator('.js-fsave').click(); await wait(1100);
    const rv = reviews().pop(); assert.deepStrictEqual([rv.id, rv.status, rv.reviewer, rv.reviewNotes], ['FLAG-261207-REVD', 'Reviewing', 'Sam Hill', msg]);
    const c2 = card('FLAG-261207-REVD'); const t = await c2.locator('.hr-hist').innerText();
    assert.ok(/NOTES HISTORY \(3\)/i.test(t), t); assert.ok(t.includes(msg), t);
    assert.ok(t.indexOf('Taking this one') < t.indexOf('Driver sent a statement') && t.indexOf('Driver sent a statement') < t.indexOf(msg), 'oldest first');
    assert.strictEqual(await c2.locator('.js-fnotes').inputValue(), ''); assert.strictEqual(await c2.locator('.hr-pill.overdue').count(), 0); assert.strictEqual(await c2.locator('.js-overdue').count(), 0);
    assert.ok(/Last update 0h ago/.test(await c2.locator('.hr-clock').innerText()), await c2.locator('.hr-clock').innerText());
    const c3 = await chips(); assert.ok(c3.includes('Overdue (2)'), c3.join(',')); assert.ok(/2 flags are overdue/.test(await page.locator('.js-odalert').innerText()));
    // persisted in the sheet as the append-only JSON array, first entries untouched
    const hd = fsheet.data[0], row = fsheet.data.find(r => r && r[0] === 'FLAG-261207-REVD'); const saved = JSON.parse(row[hd.indexOf('NotesHistory')]);
    assert.strictEqual(saved.length, 3); assert.strictEqual(saved[0].note, 'Taking this one. Asked Example Driver A for a statement.'); assert.strictEqual(saved[2].note, msg); assert.strictEqual(saved[2].by, 'Sam Hill'); assert.strictEqual(saved[2].status, 'Reviewing'); assert.strictEqual(saved[2].at, T0.toISOString());
    assert.strictEqual(row[hd.indexOf('Reviewed At')], ET(t0));
    return 'history=3 entries; Reviewed At=' + row[hd.indexOf('Reviewed At')];
  });
  await step('Refresh keeps the saved note (viewable after reload) and the 48h clock; 47h later still on time, 49h later overdue again', async () => {
    await page.click('#hr-root .js-refresh'); await wait(900); await page.click('[data-filter=all]'); await wait(400);
    assert.ok((await card('FLAG-261207-REVD').locator('.hr-hist').innerText()).includes('Closing the loop with the driver tomorrow.'));
    g.__setNow(new Date(t0 + 47 * H)); await page.click('#hr-root .js-refresh'); await wait(900);
    assert.strictEqual(await card('FLAG-261207-REVD').locator('.hr-pill.overdue').count(), 0);
    g.__setNow(new Date(t0 + 49 * H)); await page.click('#hr-root .js-refresh'); await wait(900);
    assert.strictEqual(await card('FLAG-261207-REVD').locator('.hr-pill.overdue').count(), 1);
    g.__setNow(T0); await page.click('#hr-root .js-refresh'); await wait(900);
  });
  await step('New overdue flag -> Reviewing with a note: leaves overdue, history shows Status → Reviewing; Investigating gets its own 7-day clock; Resolved is never overdue', async () => {
    let c = card('FLAG-261208-NEWD'); await c.locator('.js-fstatus').selectOption('Reviewing'); await c.locator('.js-fnotes').fill('Picked this up; reviewing the thread.'); await c.locator('.js-fsave').click(); await wait(1100);
    c = card('FLAG-261208-NEWD'); assert.strictEqual(await c.locator('.hr-pill.overdue').count(), 0);
    let t = await c.locator('.hr-hist').innerText(); assert.ok(/Status → Reviewing/.test(t) && /Picked this up/.test(t), t);
    await c.locator('.js-fstatus').selectOption('Investigating'); await c.locator('.js-fsave').click(); await wait(1100);   // status change, no note
    c = card('FLAG-261208-NEWD'); t = await c.locator('.hr-hist').innerText(); assert.ok(/NOTES HISTORY \(2\)/i.test(t) && /\(status update, no note\)/.test(t), t);
    assert.ok(/In Investigating for 0h · limit 7 days/.test(await c.locator('.hr-clock').innerText()));
    g.__setNow(new Date(t0 + 169 * H)); await page.click('#hr-root .js-refresh'); await wait(900);
    assert.ok(/OVERDUE · Investigating for 7d 1h \(limit 7 days\)/.test(await card('FLAG-261208-NEWD').locator('.js-overdue').innerText()));
    c = card('FLAG-261208-NEWD'); await c.locator('.js-fstatus').selectOption('Resolved'); await c.locator('.js-fnotes').fill('Closed out.'); await c.locator('.js-fsave').click(); await wait(1100);
    assert.strictEqual(await card('FLAG-261208-NEWD').locator('.hr-pill.overdue').count(), 0);
    g.__setNow(new Date(t0 + 9000 * H)); await page.click('#hr-root .js-refresh'); await wait(900); assert.strictEqual(await card('FLAG-261208-NEWD').locator('.hr-pill.overdue').count(), 0); g.__setNow(T0);
  });
  await step('Legacy "In Review" flag: first save writes Reviewing and copies the old note into the history', async () => {
    await page.click('#hr-root .js-refresh'); await wait(900);
    const c = card('FLAG-261201-LEGC'); await c.locator('.js-fnotes').fill('Followed up with the manager today.'); await c.locator('.js-fsave').click(); await wait(1100);
    const rv = reviews().pop(); assert.strictEqual(rv.status, 'Reviewing');
    const t = await card('FLAG-261201-LEGC').locator('.hr-hist').innerText(); assert.ok(/NOTES HISTORY \(2\)/i.test(t) && /Earlier note/.test(t) && /Followed up with the manager today\./.test(t), t);
    const hd = fsheet.data[0], row = fsheet.data.find(r => r && r[0] === 'FLAG-261201-LEGC'); assert.strictEqual(row[hd.indexOf('Status')], 'Reviewing');
  });
  await step('Dismissed is rejected by the web app (old page / hostile call) and nothing is written', async () => {
    const tok = await page.evaluate(() => sessionStorage.getItem('brdzHrToken'));
    const r1 = g.post({ action: 'reviewFlag', token: tok, id: 'FLAG-261212-NEWK', status: 'Dismissed', reviewNotes: 'x' }); assert.deepStrictEqual([r1.ok, r1.error], [false, 'Unknown status']);
    const hd = fsheet.data[0], row = fsheet.data.find(r => r && r[0] === 'FLAG-261212-NEWK'); assert.strictEqual(row[hd.indexOf('NotesHistory')] || '', '');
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
