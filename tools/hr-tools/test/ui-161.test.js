// node test/ui-161.test.js <codeblock file> — Playwright headless Chrome: Ops Center main block + HR Code Block 1.6.1 (Attendance Write Ups "Approved" tab),
// HR Apps Script calls answered by the live Code.gs 1.6.0 on in-memory mocks (EXAMPLE people only). Browser clock pinned to Mon 12/14/2026 10:30 AM ET.
// Checks 1.6.1: tabs Pending / Approved / Unsigned / History with an Approved count; #/hr/writeups?tab=approved lists Status "Approved" rows with an empty
// "Issued in 9mo (date/time)" (station, driver, incident date, Final Violation/Level with 9mo fallback, decided by/when, Sam's note, next issue time
// = upcoming Tue/Fri 12:00 AM ET); read-only (no buttons); station selection respected (DII4 / DII5 never mixed); issued / declined / pending rows excluded.
// Keeps 1.6.0 / 1.5.0 fixes: no Approve-all, Write Up / Excuse / Hold, first-name "Big Red" default text, no dead white space at the bottom.
// Saves mockups/writeup-v161-approved.png.
const fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright');
const { load } = require('./load-backend');
const { writeupRow } = require('./fixtures');
const BLOCK = process.argv[2] || path.join(__dirname, '..', 'codeblock', 'hr-codeblock-v1.6.1.html');
const URL = 'https://script.google.com/macros/s/TEST-HR/exec';
const MAIN = '/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html';
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const SHOT = path.join(__dirname, '..', 'mockups', 'writeup-v161-approved.png');
const DEF = n => 'Hey ' + String(n).trim().split(/\s+/)[0] + ', it looks like you have a Big Red document that you still need to sign. Please do so as soon as you\'re able. Thank you, - BRDZ Robot';
const T0 = new Date('2026-12-14T10:30:00-05:00');

function backend() {
  const g = load({ now: T0 });
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'writeups', items: [
    // DII5
    writeupRow('DII5', '2026-12-07', 'Example Driver Dill', 'early call out'),          // approve as recommended -> 1-Point Early
    writeupRow('DII5', '2026-12-08', 'Example Driver Quinn', 'no call no show'),         // approve, level reduced to 1-Point
    writeupRow('DII5', '2026-12-06', 'Example Driver Note', 'late call out'),            // approve with a note
    writeupRow('DII5', '2026-12-05', 'Example Driver Legacy', 'early call out'),         // approve, then Final fields blanked (legacy row) -> 9mo fallback
    writeupRow('DII5', '2026-12-04', 'Example Driver Issued', 'early call out'),         // approve, then issued in 9mo -> excluded
    writeupRow('DII5', '2026-12-09', 'Example Driver Excused', 'late call out'),         // declined -> excluded
    writeupRow('DII5', '2026-12-10', 'Example Driver Pending', 'late call out'),         // still pending -> excluded
    // DII4
    writeupRow('DII4', '2026-12-03', 'Example Driver Four', 'early call out'),           // approve
    writeupRow('DII4', '2026-12-04', 'Example Driver FourB', 'late call out'),           // approve
  ] });
  return g;
}
const UNSIGNED = [
  { id: 'U-EXAMPLE-A', station: 'DII5', driver: 'Example Driver A', violation: 'Late Call-out', level: '2-Point Infraction', incidentDate: '2026-12-05', sentAt: '2026-12-08 12:12', daysUnsigned: 4, textCount: 0 },
];
const results = []; let failed = 0;
async function step(name, fn) { try { const x = await fn(); results.push('ok   ' + name + (x ? ' — ' + x : '')); } catch (e) { failed++; results.push('FAIL ' + name + ': ' + e.message.replace(/\n/g, ' | ')); } }

(async () => {
  const g = backend();
  const block = fs.readFileSync(BLOCK, 'utf8').replace(/var HR_URL = '[^']*';/, "var HR_URL = '" + URL + "';");
  const wrap = (h) => '<div class="sqs-block-code">' + h + '</div>';
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>harness</title></head><body style="margin:0">' +
    '<section class="page-section"><div class="content-wrapper">' + wrap(fs.readFileSync(MAIN, 'utf8')) + wrap(block) + '</div></section></body></html>';
  const harness = path.join(__dirname, 'harness-161.html'); fs.writeFileSync(harness, html);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true, deviceScaleFactor: 2 });
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1000 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.clock.install({ time: T0 });
  const errors = [], calls = [], listResp = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  await page.route('**/*', route => {
    const req = route.request(), u = req.url();
    if (u.startsWith(URL)) {
      const body = req.method() === 'POST' ? JSON.parse(req.postData() || '{}') : {};
      if (req.method() === 'POST') calls.push(body);
      const out = req.method() === 'POST' ? g.post(body) : JSON.parse(g.doGet({}).getContent());
      if (body.action === 'list' && body.queue === 'writeups' && out && out.ok) { out.unsigned = UNSIGNED.filter(x => x.station === body.station); listResp.push(JSON.parse(JSON.stringify(out))); }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(out) });
    }
    if (u.startsWith('file:') || u.startsWith('data:')) return route.continue();
    return route.abort();
  });
  const wait = ms => page.waitForTimeout(ms || 500);
  const go = async h => { await page.evaluate(x => { location.hash = x; }, h); await wait(700); };
  const tabs = () => page.$$eval('#hr-root .hr-tabs a', as => as.map(a => a.textContent.trim() + (a.getAttribute('aria-current') === 'true' ? '*' : '')));
  const approvedCards = () => page.$$eval('.wu-approved', cs => cs.map(c => ({ id: c.getAttribute('data-aid'), station: c.getAttribute('data-station'), text: c.innerText,
    controls: c.querySelectorAll('button, input, select, textarea, a, [contenteditable]').length })));
  const setStation = async st => { await page.evaluate(s => { localStorage.setItem('brdzStation', s); const d = document.getElementById('brdz-dash'); if (d) d.setAttribute('data-station', s); }, st); await page.reload(); await wait(900); };
  const idOf = (st, date, name) => { const sh = g.data.sheets.WriteupQueue, hd = sh.data[0]; const r = sh.data.find(r => r[hd.indexOf('Station')] === st && r[hd.indexOf('Incident Date')] === date && r[hd.indexOf('Driver')] === name); return r[hd.indexOf('Log ID')]; };
  const setCell = (id, col, v) => { const sh = g.data.sheets.WriteupQueue, hd = sh.data[0]; const r = sh.data.find(r => r[hd.indexOf('Log ID')] === id); r[hd.indexOf(col)] = v; };
  const cell = (id, col) => { const sh = g.data.sheets.WriteupQueue, hd = sh.data[0]; const r = sh.data.find(r => r[hd.indexOf('Log ID')] === id); return r[hd.indexOf(col)]; };

  await page.goto('file://' + harness + '#/'); await wait();
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); });
  await page.reload(); await wait();

  await step('Write-Ups after PIN: Pending shows 7 DII5 EXAMPLE cards; labels Write Up / Excuse / Hold; no Approve-all', async () => {
    await go('#/hr/writeups');
    await page.fill('.js-login input[name=who]', 'Sam'); await page.fill('.js-login input[name=pin]', '135790'); await page.click('.js-login button[type=submit]'); await wait(900);
    assert.strictEqual(await page.locator('.hr-item[data-id]').count(), 7);
    assert.strictEqual(await page.locator('.js-all').count(), 0);
    const lab = [...new Set(await page.$$eval('.hr-item[data-id] .hr-act button', bs => bs.map(b => b.getAttribute('data-act') + '=' + b.textContent.trim())))];
    assert.deepStrictEqual(lab, ['approve=Write Up', 'decline=Excuse', 'hold=Hold']);
    return (await tabs()).join(' | ');
  });

  // Sam's decisions, made through the same decide action the page uses
  const tok = await page.evaluate(() => sessionStorage.getItem('brdzHrToken'));
  const decide = (id, it) => { const r = g.post(Object.assign({ action: 'decide', token: tok, queue: 'writeups', items: [Object.assign({ id }, it)] })); assert.ok(r.ok, JSON.stringify(r)); };
  decide(idOf('DII5', '2026-12-07', 'Example Driver Dill'), { decision: 'approve' });
  decide(idOf('DII5', '2026-12-08', 'Example Driver Quinn'), { decision: 'approve', level: '1-Point Infraction' });
  decide(idOf('DII5', '2026-12-06', 'Example Driver Note'), { decision: 'approve', note: "Doctor's note provided; reduced to 1-point." });
  decide(idOf('DII5', '2026-12-05', 'Example Driver Legacy'), { decision: 'approve' });
  decide(idOf('DII5', '2026-12-04', 'Example Driver Issued'), { decision: 'approve' });
  decide(idOf('DII5', '2026-12-09', 'Example Driver Excused'), { decision: 'decline' });
  decide(idOf('DII4', '2026-12-03', 'Example Driver Four'), { decision: 'approve' });
  decide(idOf('DII4', '2026-12-04', 'Example Driver FourB'), { decision: 'approve' });
  // legacy row: no Final Violation / Final Level -> must fall back to 9mo Violation / 9mo Level
  setCell(idOf('DII5', '2026-12-05', 'Example Driver Legacy'), 'Final Violation', ''); setCell(idOf('DII5', '2026-12-05', 'Example Driver Legacy'), 'Final Level', '');
  // issued row: robot marks it Issued in 9mo
  const ir = g.post({ action: 'robotMark', robotKey: KEY, queue: 'writeups', id: idOf('DII5', '2026-12-04', 'Example Driver Issued'), status: 'Issued', issuedAt: '2026-12-11T00:12:00' });
  assert.ok(ir.ok, JSON.stringify(ir));

  await step('Backend: existing write-ups list returns the Approved rows (in history) with every field the Approved tab needs; no backend change', async () => {
    await go('#/hr/writeups'); await page.click('#hr-root .js-refresh'); await wait(900);
    const j = listResp[listResp.length - 1];
    const ap = j.history.filter(w => w.Status === 'Approved' && !String(w['Issued in 9mo (date/time)'] || '').trim());
    assert.strictEqual(ap.length, 4, 'approved waiting DII5 = ' + ap.length);
    const need = ['Log ID', 'Station', 'Driver', 'Incident Date', '9mo Violation', '9mo Level', 'Final Violation', 'Final Level', 'Decided By', 'Decided At', "Sam's Note", 'Issued in 9mo (date/time)'];
    ap.forEach(w => need.forEach(k => assert.ok(k in w, 'missing ' + k)));
    assert.ok(j.history.some(w => w.Driver === 'Example Driver Issued' && w['Issued in 9mo (date/time)']), 'issued row present in history with its issued time');
    assert.strictEqual(j.station, 'DII5');
    return 'history fields ok; approved waiting at DII5=' + ap.length + '; backend version ' + JSON.parse(g.doGet({}).getContent()).version;
  });

  await step('Tabs at DII5: Pending (1) | Approved (4) | Unsigned (1) | History', async () => {
    const t = await tabs(); assert.deepStrictEqual(t, ['Pending (1)*', 'Approved (4)', 'Unsigned (1)', 'History']); return t.join(' | ');
  });

  let cards = [];
  await step('Approved tab (#/hr/writeups?tab=approved): 4 DII5 cards, oldest incident first; issued, excused and pending rows excluded', async () => {
    await page.click('#hr-root .hr-tabs a[href="#/hr/writeups?tab=approved"]'); await wait(800);
    assert.match(page.url(), /tab=approved/);
    assert.deepStrictEqual(await tabs(), ['Pending (1)', 'Approved (4)*', 'Unsigned (1)', 'History']);
    cards = await approvedCards();
    assert.deepStrictEqual(cards.map(c => c.id), [idOf('DII5', '2026-12-05', 'Example Driver Legacy'), idOf('DII5', '2026-12-06', 'Example Driver Note'), idOf('DII5', '2026-12-07', 'Example Driver Dill'), idOf('DII5', '2026-12-08', 'Example Driver Quinn')]);
    const all = await page.locator('#hr-root').innerText();
    ['Example Driver Issued', 'Example Driver Excused', 'Example Driver Pending', 'Example Driver Four'].forEach(n => assert.ok(!all.includes(n), n + ' should not be on the Approved tab'));
    return cards.map(c => c.id).join(' ; ');
  });
  await step('Each card: station, driver, incident date, final violation + level (Final, else 9mo), decided by + when, Sam\'s note, next issue time Tue 12/15 12:00 AM ET', async () => {
    const by = n => cards.find(c => c.text.includes(n));
    const d = by('Example Driver Dill');
    assert.ok(/Example Driver Dill – Early Call-out Tue 12\/8|Example Driver Dill – Early Call-out Mon 12\/7/.test(d.text), d.text);
    assert.ok(/DII5 · Incident Mon 12\/7/.test(d.text), d.text); assert.strictEqual(d.station, 'DII5');
    assert.ok(/Final violation\s*\n?\s*Early Call-out/.test(d.text), d.text); assert.ok(/Final level\s*\n?\s*1-Point Infraction/.test(d.text), d.text);
    assert.ok(/Decided by\s*\n?\s*Sam · 12\/14 \d+:\d{2} [AP]M ET/.test(d.text), d.text);
    assert.ok(/Next issue time\s*\n?\s*Tue 12\/15 12:00 AM ET/.test(d.text), d.text);
    assert.ok(/Approved · waiting for 9mo/.test(d.text), d.text);
    const q = by('Example Driver Quinn'); assert.ok(/No-Call-No-Show/.test(q.text) && /Final level\s*\n?\s*1-Point Infraction/.test(q.text), 'Sam\'s reduced level: ' + q.text);
    const n = by('Example Driver Note'); assert.ok(/Sam's note\s*\n?\s*Doctor's note provided; reduced to 1-point\./.test(n.text), n.text);
    assert.ok(!/Sam's note/.test(d.text), 'no note line when Sam left no note');
    const l = by('Example Driver Legacy'); assert.ok(/Final violation\s*\n?\s*Early Call-out/.test(l.text) && /Final level\s*\n?\s*1-Point Infraction/.test(l.text), 'fallback to 9mo: ' + l.text);
    return cards.map(c => c.text.replace(/\s*\n\s*/g, ' / ')).join(' || ');
  });
  await step('Read-only: no buttons, inputs, selects or links on the Approved cards; no Undo', async () => {
    assert.deepStrictEqual(cards.map(c => c.controls), [0, 0, 0, 0]);
    assert.strictEqual(await page.locator('#hr-root [data-act]').count(), 0);
    const before = calls.filter(c => c.action === 'decide').length; assert.strictEqual(before, 0, 'page sent no decisions');
  });
  await step('Screenshot: Approved tab at DII5 (EXAMPLE data)', async () => {
    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); document.querySelectorAll('.hr-toast').forEach(t => t.remove()); });
    await wait(200);
    const box = await page.locator('#hr-root').boundingBox();
    const last = await page.$$eval('.wu-approved', cs => Math.max(...cs.map(c => c.getBoundingClientRect().bottom + window.scrollY)));
    await page.screenshot({ path: SHOT, clip: { x: box.x, y: box.y, width: box.width, height: last - box.y + 28 }, fullPage: true });
    return 'container width=' + Math.round(box.width);
  });
  await step('Refresh on the Approved tab stays on the Approved tab', async () => {
    await page.click('#hr-root .js-refresh'); await wait(900);
    assert.deepStrictEqual(await tabs(), ['Pending (1)', 'Approved (4)*', 'Unsigned (1)', 'History']);
  });
  await step('Next issue time rolls forward: Tue 12/15 12:30 AM ET -> Fri 12/18; Thu 12/17 11 PM -> Fri 12/18; Fri 12/18 12:00 AM exactly -> Fri 12/18; Sat 12/19 -> Tue 12/22', async () => {
    const out = [];
    for (const [iso, want] of [['2026-12-15T00:30:00-05:00', 'Fri 12/18 12:00 AM ET'], ['2026-12-17T23:00:00-05:00', 'Fri 12/18 12:00 AM ET'], ['2026-12-18T00:00:00-05:00', 'Fri 12/18 12:00 AM ET'], ['2026-12-19T09:00:00-05:00', 'Tue 12/22 12:00 AM ET'], ['2026-12-14T10:30:00-05:00', 'Tue 12/15 12:00 AM ET']]) {
      await page.clock.setSystemTime(new Date(iso)); await page.click('#hr-root .js-refresh'); await wait(900);
      const t = await page.locator('.wu-approved').first().innerText(); const m = t.match(/Next issue time\s*\n?\s*([^\n]+)/); assert.strictEqual(m && m[1].trim(), want, iso + ' -> ' + (m && m[1]));
      out.push(iso.slice(5, 16) + '→' + want);
    }
    return out.join(', ');
  });
  await step('Station DII4: Approved (2) shows only the 2 DII4 write-ups, each labelled DII4; no DII5 names', async () => {
    await setStation('DII4'); await go('#/hr/writeups?tab=approved');
    assert.deepStrictEqual(await tabs(), ['Pending (0)', 'Approved (2)*', 'Unsigned', 'History']);
    const c = await approvedCards(); assert.strictEqual(c.length, 2);
    c.forEach(x => { assert.strictEqual(x.station, 'DII4'); assert.ok(/DII4 · Incident/.test(x.text), x.text); assert.ok(!/DII5/.test(x.text), x.text); });
    assert.ok(/Attendance Write Ups · DII4/.test(await page.locator('#hr-root').innerText()));
    const t = c.map(x => x.text).join(' '); assert.ok(/Example Driver Four\b/.test(t) && /Example Driver FourB/.test(t)); assert.ok(!/Dill|Quinn|Legacy|Example Driver Note/.test(t), t);
    const last = listResp[listResp.length - 1]; assert.strictEqual(last.station, 'DII4');
    return c.map(x => x.id).join(' ; ');
  });
  await step('Back to DII5: Approved (4), only DII5 cards', async () => {
    await setStation('DII5'); await go('#/hr/writeups?tab=approved');
    assert.deepStrictEqual(await tabs(), ['Pending (1)', 'Approved (4)*', 'Unsigned (1)', 'History']);
    (await approvedCards()).forEach(x => assert.strictEqual(x.station, 'DII5'));
  });
  await step('Other tabs unchanged: Pending has Write Up / Excuse / Hold; History lists decisions with Undo; Unsigned default text uses first name + "Big Red"', async () => {
    await go('#/hr/writeups');
    const lab = await page.$$eval('.hr-item[data-id] .hr-act button', bs => bs.map(b => b.textContent.trim())); assert.deepStrictEqual(lab, ['Write Up', 'Excuse', 'Hold']);
    await go('#/hr/writeups?tab=history'); assert.ok((await page.locator('[data-act=undo]').count()) >= 1);
    await go('#/hr/writeups?tab=unsigned');
    await page.click('.wu-unsigned .js-open-text'); await wait(200);
    assert.strictEqual(await page.locator('.wu-unsigned textarea.js-text-body').inputValue(), DEF('Example Driver A'));
    return DEF('Example Driver A');
  });
  await step('No dead white space: page bottom is within ~80 px of the last Approved card (no 640px / viewport floor)', async () => {
    await go('#/hr/writeups?tab=approved');
    const m = await page.evaluate(() => { const cs = [...document.querySelectorAll('.wu-approved')]; const last = Math.max(...cs.map(c => c.getBoundingClientRect().bottom + window.scrollY)); return { gap: document.documentElement.scrollHeight - last, vh: window.innerHeight }; });
    assert.ok(m.gap < 80, JSON.stringify(m)); return 'gap below last card=' + Math.round(m.gap) + 'px';
  });
  await step('Approved tab with nothing waiting: "No approved write-ups waiting to be issued in 9mo at DII4." and no count', async () => {
    ['Example Driver Four', 'Example Driver FourB'].forEach(n => { const sh = g.data.sheets.WriteupQueue, hd = sh.data[0]; const r = sh.data.find(r => r[hd.indexOf('Driver')] === n); r[hd.indexOf('Issued in 9mo (date/time)')] = '2026-12-15T00:10:00'; r[hd.indexOf('Status')] = 'Issued'; });
    await setStation('DII4'); await go('#/hr/writeups?tab=approved');
    assert.deepStrictEqual(await tabs(), ['Pending (0)', 'Approved*', 'Unsigned', 'History']);
    assert.ok(/No approved write-ups waiting to be issued in 9mo at DII4\./.test(await page.locator('#hr-root').innerText()));
  });
  await step('0 JS console/page errors', async () => {
    const real = errors.filter(e => !/Failed to load resource: net::ERR_FAILED/.test(e));
    assert.deepStrictEqual(real, []); return 'errors=' + real.length;
  });
  console.log(results.join('\n')); console.log('console errors captured: ' + JSON.stringify(errors));
  console.log(failed ? failed + ' FAILED' : 'ALL PASSED (' + results.length + ')');
  await browser.close(); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exit(2); });
