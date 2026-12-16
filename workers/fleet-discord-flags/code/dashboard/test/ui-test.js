// Headless-Chrome check of the Vehicle Flags Code Block (v2: In Review / In Progress, ETA dates, overdue, permanent notes history),
// running it next to the REAL live main Ops Center block (read from the 12/8 backup, held in memory only) with a mocked Apps Script
// backend that applies the same rules as VehicleFlags.gs. The browser clock is pinned to Sat 12/12/2026 10:00 AM ET. No network: every other fetch is rejected.
// Run: node test/ui-test.js      (needs puppeteer-core; uses the copy under /workspace/hr-term-dropdown/node_modules)
const fs = require('fs'), path = require('path'), assert = require('assert');
const puppeteer = require('/workspace/hr-term-dropdown/node_modules/puppeteer-core');
const MAIN = '/workspace/brdz-ops-center-notes/live-backup-2026-12-08/block-01-main-dashboard-brdz-dash.html';
const MINE = path.join(__dirname, '..', 'vehicle-flags-codeblock.html');
const SHOTS = path.join(__dirname, 'shots');
const URL_ = 'https://script.google.com/macros/s/TEST/exec', KEY = 'test-dash-key';
const NOW_MS = Date.UTC(2026, 11, 12, 15, 0);   // 12/12/2026 10:00 AM ET

const main = fs.readFileSync(MAIN, 'utf8');
const mine = fs.readFileSync(MINE, 'utf8').replace('PASTE_OPS_CENTER_WEB_APP_URL_HERE', URL_).replace('PASTE_VEHICLE_FLAGS_DASH_KEY_HERE', KEY);
const unconfigured = fs.readFileSync(MINE, 'utf8');
const page_ = (blocks) => '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div class="page-section"><div class="content-wrapper"><div class="sqs-block-code">' + blocks.join('</div><div class="sqs-block-code">') + '</div></div></div></body></html>';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANwAAACUCAIAAAB3M9DXAAAC5ElEQVR4nO3cPW4TURSA0QliWeyABpoUqamziCyBmpoiDTTsgIVRRLIi2zEheMbf8zunTfxz3/08liM5N3f3DwuUvLv0E4B9oiRHlOSIkhxRkiNKckRJjijJESU5oiRHlOSIkhxRkiNKckRJjijJESU5oiRHlOSIkhxRkiNKckRJjijJESU5oiRHlOSIkhxRkiNKckRJjijJESU5oiRHlOSIkhxRkiNKckRJjijJESU5oiRHlOSIkhxRkiNKckRJjijJESU5oiRHlOSIkhxRkiNKckRJjijJESU5oiRHlOS8X++u7+8+rnfnFHz9/muNu3WlJEeU5IiSHFGSI0pyREmOKMkRJTmiJEeU5IiSHFGSI0pyREmOKMkRJTmiJEeU5IiSHFGSI0pyREmOKMkRJTmiJEeU5IiSHFGSI0pyREmOKMkRJTmiJEeU5Kz476W3dHv7+aUfPT7+2PKZbOO65x07yhO7OfydK9jWJPOOGuVr1nP0JoOuaqp5x4vyDes5vPlAq5pt3mW4Dzr/uaGz38/aZpv3yUhRnvdk+3uabd6dYaJc40zLe5pt3ufGiHK902zuabZ59wwQ5drnWNvTbPMeqke5zQl29jTbvEfVo2RC6Si3fEEXLh6zzfuSdJTMqRvl9i/ly148Zpv3hG6UTEuU5Nzc3T9c+jkc8fvnt0s99IdPX7Z/0NnmPc2VkhxRkiNKckRJjijJESU5oiRHlOREo7zUX3Q9bkE0SmYmSnK6UW7/znLZ97LZ5j2hGyXTSke55Uu5cNmYbd6XpKNkTvUot3lBdy4bs817VD3KZf0TrG1otnkPDRDlsuY5Njc027x7xohyWec0yxuabd7nholyOfeZ9jc027w7I0W5nO9kR9nQbPM+iX6b8a/e/PW/sdazM9W8o0b55J9WNeJ69kwy79hR7pzY1ri7OeG6572SKLkmg33QYQaiJEeU5IiSHFGSI0pyREmOKMkRJTmiJEeU5PwB4pCDN7gWVCkAAAAASUVORK5CYII=';
const flag = (o) => Object.assign({ flagId: 'X', flaggedAt: '12/11/2026 06:44', station: 'DII5', vehicle: 'Van 204', issueType: 'Brakes', groundable: 'No', status: 'In Review', etaDate: '', notesHistory: [], handledBy: '', resolutionNotes: '', reviewedAt: '',
  flagger: 'Alex Testdispatcher (@alexd, id 1)', messageAuthor: 'Sam Testdriver (@samtd, id 2)', messageText: 'Brake pedal goes almost to the floor on the first stop.', messageLink: 'https://discord.com/channels/G/1/2', context: 'Server channel #dispatch', note: '', photos: [] }, o);
const FLAGS = () => [
  // In Progress, Fix ETA 12/10 -> overdue (2d past Fix ETA), groundable, 3 notes
  flag({ flagId: 'VFLAG-261210-B7Q2', flaggedAt: '12/10/2026 05:58', vehicle: 'Van 204', groundable: 'Yes', status: 'In Progress', etaDate: '2026-12-10', handledBy: 'Morgan Shop', reviewedAt: '2026-12-11T16:05:00', note: 'Needs to be grounded today, route can swap to a spare.',
    notesHistory: [
      { at: '2026-12-10T13:15:00.000Z', by: 'Casey Fleetlead', status: 'In Review', eta: '2026-12-10', note: 'Reviewed the photos. Taking Van 204 off the road today.' },
      { at: '2026-12-10T16:40:00.000Z', by: 'Morgan Shop', status: 'In Progress', eta: '2026-12-10', note: 'At the shop. Rear pads and rotors are worn.' },
      { at: '2026-12-11T21:05:00.000Z', by: 'Morgan Shop', status: 'In Progress', eta: '2026-12-10', note: 'Parts delayed by the supplier.' }],
    photos: [{ url: 'https://cdn.discordapp.com/a/1.png?ex=1', fileId: 'F0', name: 'VFLAG-261210-B7Q2-1.png' }, { url: 'https://cdn.discordapp.com/a/2.png?ex=1', fileId: '', name: '' }, { url: 'https://cdn.discordapp.com/a/3.pdf', fileId: '', name: '' }] }),
  // In Review, Review by 12/11 -> overdue (1d past Review by) but only 27h old (the 72h rule is not the reason)
  flag({ flagId: 'VFLAG-261210-K3F9', vehicle: 'Van 101', issueType: 'Tires or wheels', groundable: 'Not sure', etaDate: '2026-12-11', handledBy: 'Casey Fleetlead', note: 'Front left low, TPMS light on since yesterday.',
    notesHistory: [{ at: '2026-12-11T12:30:00.000Z', by: 'Casey Fleetlead', status: 'In Review', eta: '2026-12-11', note: 'Will inspect the front left tire before tomorrow.' }] }),
  // In Progress, Fix ETA 12/15 -> on track, 2 notes
  flag({ flagId: 'VFLAG-261209-M4D8', flaggedAt: '12/9/2026 15:20', station: 'DII4', vehicle: 'Van 318', issueType: 'Warning light', status: 'In Progress', etaDate: '2026-12-15', handledBy: 'Jordan Tech', context: 'Group DM',
    notesHistory: [{ at: '2026-12-10T14:10:00.000Z', by: 'Casey Fleetlead', status: 'In Review', eta: '2026-12-10', note: 'Scanned codes: P0420.' }, { at: '2026-12-11T19:25:00.000Z', by: 'Jordan Tech', status: 'In Progress', eta: '2026-12-15', note: 'Dealer appointment Tuesday.' }] }),
  // fresh from Discord (20h old), no ETA yet, no notes -> "Review by date needed", not overdue (Clifford's real flag)
  flag({ flagId: 'VFLAG-261211-TAWV', flaggedAt: '12/11/2026 14:02', station: 'DII4', vehicle: 'Vandoom', issueType: 'Mechanical', groundable: 'No', flagger: 'cliffordstumme (@cliffordstumme, id 31)', messageAuthor: 'Ella (@ella, id 32)', messageText: 'Please reattempt that one', context: 'Server channel #🔴 ASHLEY D Dispatch Chat', note: 'asdfasfd' }),
  // legacy v1 row that still says "New", flagged 4 days ago, no ETA, an old Resolution Notes text shown as the first entry -> overdue by the 72h rule
  flag({ flagId: 'VFLAG-261208-72H0', flaggedAt: '12/8/2026 09:00', vehicle: 'Van 55', issueType: 'Fluids or leak', status: 'New', resolutionNotes: 'Asked driver for photos', handledBy: 'Casey Fleetlead',
    notesHistory: [{ at: '2026-12-09T16:00:00', by: 'Casey Fleetlead', status: 'In Review', eta: '', note: 'Asked driver for photos', legacy: true }] }),
  // both reasons at once (DII4)
  flag({ flagId: 'VFLAG-261207-BOTH', flaggedAt: '12/7/2026 09:00', station: 'DII4', vehicle: 'Van 12', issueType: 'Mechanical', etaDate: '2026-12-10', handledBy: 'Casey Fleetlead' }),
  // 71h old (one hour inside the limit), groundable, Review by tomorrow -> not overdue
  flag({ flagId: 'VFLAG-261209-71H0', flaggedAt: '12/9/2026 11:00', vehicle: 'Van 7', issueType: 'Lights or mirrors', groundable: 'Yes', etaDate: '2026-12-13', handledBy: 'Casey Fleetlead' }),
  // closed: never overdue even though it has an old ETA stored
  flag({ flagId: 'VFLAG-261207-R1X5', flaggedAt: '12/7/2026 09:00', vehicle: 'Van 087', issueType: 'Interior or cleanliness', status: 'Resolved', etaDate: '2026-12-01', handledBy: 'Casey Fleetlead', context: 'DM',
    notesHistory: [{ at: '2026-12-08T15:00:00.000Z', by: 'Casey Fleetlead', status: 'In Review', eta: '2026-12-01', note: 'Booking a clean.' }, { at: '2026-12-08T20:00:00.000Z', by: 'Casey Fleetlead', status: 'Resolved', eta: '', note: 'Cleaned' }] }),
];
const ALL_IDS_OPEN_ORDER = ['VFLAG-261210-B7Q2', 'VFLAG-261208-72H0', 'VFLAG-261207-BOTH', 'VFLAG-261209-71H0', 'VFLAG-261211-TAWV', 'VFLAG-261210-K3F9', 'VFLAG-261209-M4D8'];

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  let fails = 0, passes = 0;
  const ok = (name, fn) => Promise.resolve().then(fn).then(() => { passes++; console.log('ok   ' + name); }, (e) => { fails++; console.log('FAIL ' + name + ': ' + e.message.split('\n').slice(0,3).join(' | ').slice(0,300)); });

  async function open(blocks, setup) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1320, height: 900 });
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => { const u = r.url(); if (u.startsWith('https://broc.test/')) r.respond({ status: 200, contentType: 'text/html', body: page_(blocks) }); else r.abort(); });
    await page.evaluateOnNewDocument((URL_, FLAGSJSON, PNG, mode, NOW) => {
      Date.now = () => NOW;                       // pinned clock: Sat 12/12/2026 10:00 AM ET
      window.__calls = []; const flags = JSON.parse(FLAGSJSON);
      const OPEN = ['In Review', 'In Progress'];
      window.fetch = (url, opts) => {
        if (String(url) !== URL_) return Promise.reject(new Error('blocked ' + url));
        const b = JSON.parse(opts.body); window.__calls.push(b);
        let res = { ok: false, error: 'unknown' };
        if (mode === 'down') return Promise.resolve({ text: () => Promise.resolve('<html>nope</html>') });
        if (mode === 'forbidden') res = { ok: false, error: 'forbidden' };
        else if (b.key !== 'test-dash-key') res = { ok: false, error: 'forbidden' };
        else if (b.action === 'vehicleFlagsList') res = { ok: true, flags: flags.filter((f) => !b.station || f.station === b.station), statuses: ['In Review', 'In Progress', 'Resolved', 'Dismissed'], issueTypes: ['Mechanical', 'Brakes', 'Tires or wheels', 'Warning light', 'Body damage or accident', 'Lights or mirrors', 'Fluids or leak', 'Interior or cleanliness', 'Missing equipment', 'Other'] };
        else if (b.action === 'vehicleFlagsCount') res = { ok: true, counts: { DII4: { open: 3, inReview: 2, inProgress: 1, overdue: 1, groundable: 0, new: 2 }, DII5: { open: 4, inReview: 3, inProgress: 1, overdue: 3, groundable: 2, new: 3 } } };
        else if (b.action === 'vehicleFlagUpdate') {          // same rules as VehicleFlags.gs vfUpdate_
          const f = flags.find((x) => x.flagId === b.id);
          if (!f) res = { ok: false, error: 'Not found' };
          else if (!['In Review', 'In Progress', 'Resolved', 'Dismissed'].includes(b.status)) res = { ok: false, error: 'Unknown status' };
          else if (b.status !== 'In Review' && !String(b.handledBy || '').trim()) res = { ok: false, error: 'Enter your name (Handled by) so the note shows who made the change.' };
          else if (b.status === 'In Progress' && !/^\d{4}-\d\d-\d\d$/.test(b.etaDate || '')) res = { ok: false, error: 'Enter a Fix ETA date for In Progress' };
          else if (b.status === 'In Review' && !String(b.handledBy || '').trim() && !String(b.note || '').trim()) res = { ok: true, flag: f, unchanged: true };
          else {
            const by = String(b.handledBy || '').trim(), eta = b.status === 'In Progress' ? b.etaDate : '';
            f.notesHistory = (f.notesHistory || []).concat([{ at: '2026-12-12T15:05:00.000Z', by: by, status: b.status, eta: eta, note: b.note || '' }]);
            f.status = b.status; if (by) f.handledBy = by; f.etaDate = eta; f.reviewedAt = '2026-12-12T10:05:00'; res = { ok: true, flag: f };
          }
        } else if (b.action === 'vehicleFlagPhoto') res = { ok: true, name: 'p.png', mime: 'image/png', dataUrl: PNG };
        return Promise.resolve({ text: () => Promise.resolve(JSON.stringify(res)) });
      };
    }, URL_, JSON.stringify(FLAGS()), PNG, (setup && setup.mode) || 'ok', NOW_MS);
    await page.goto('https://broc.test/operations-center#/' + ((setup && setup.hash) || ''));
    await page.evaluate((st) => { localStorage.setItem('brdzStation', st); }, (setup && setup.station) || 'DII5');
    await page.reload();
    return { page, errors };
  }
  const text = (page, sel) => page.$eval(sel, (e) => e.innerText).catch(() => null);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ids = (page) => page.$$eval('.vf-item', (n) => n.map((x) => x.getAttribute('data-id')));
  const card = (id) => '.vf-item[data-id="' + id + '"]';
  const pillTexts = (page, id) => page.$$eval(card(id) + ' .vf-pills .vf-pill', (n) => n.map((x) => x.textContent.trim()));
  const setDate = (page, sel, v) => page.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  const calls = (page, action) => page.evaluate((a) => window.__calls.filter((c) => c.action === a), action);

  // ---- 1. Fleet page: tile appears, red badge = open flags (In Review + In Progress) for the station, before "More tools"
  let { page, errors } = await open([main, mine], { hash: 'fleet', station: 'DII5' });
  await page.waitForSelector('[data-view="dept"] .bd-tile.vf-tile', { timeout: 5000 });
  await wait(400);
  await ok('Fleet page shows the Vehicle Flags tile inside the existing grid, before "More tools"', async () => {
    const info = await page.evaluate(() => { const g = document.querySelector('[data-view="dept"] .bd-grid'); return [...g.children].map((c) => c.querySelector('.bd-name').textContent.replace(/\d+$/, '').trim()); });
    assert.deepStrictEqual(info, ['Vehicle Flags', 'More tools']);
    assert.ok(!(await page.$eval('[data-view="dept"] p.bd-lede', (e) => e.offsetParent !== null)), 'the "No tools here yet" line is hidden');
  });
  await ok('red badge counts OPEN flags for the current station (DII5 = 4) and its tooltip mentions overdue', async () => {
    assert.strictEqual(await text(page, '.vf-tile .js-count'), '4');
    const t = await page.$eval('.vf-tile', (e) => e.title); assert.ok(/4 open flags/.test(t) && /3 overdue/.test(t), t);
  });
  await page.screenshot({ path: path.join(SHOTS, '1-fleet-tile.png') });
  await ok('switching to DII4 re-counts (DII4 = 3 open)', async () => { await page.click('.bd-station[data-station="DII4"]'); await wait(600); assert.strictEqual(await text(page, '.vf-tile .js-count'), '3'); await page.click('.bd-station[data-station="DII5"]'); await wait(300); });

  // ---- 2. Review page
  await page.click('.vf-tile'); await page.waitForSelector('.vf-item', { timeout: 5000 });
  await ok('page uses the same crumbs/title style, no PIN screen and no Sign out; the router only claims #/fleet/vehicle-flags', async () => {
    assert.ok((await text(page, '.vf-crumbs')).includes('Fleet'));
    assert.strictEqual(await page.$('input[type=password], .js-out, .js-login'), null);
    assert.ok(!(await page.evaluate(() => JSON.stringify(window.__calls))).includes('pin'));
    const src = fs.readFileSync(MINE, 'utf8');
    assert.ok(src.includes("else if (h[1] === 'vehicle-flags') { view = 'app'; sub = h[1]; } else view = 'other';"));
  });
  await ok('Stations filter defaults to "Both stations" (Clifford 12/11); title says DII4 + DII5', async () => {
    assert.strictEqual(await page.$eval('.js-scope', (e) => e.value), 'both');
    assert.ok((await text(page, '.vf-h')).startsWith('Vehicle Flags · DII4 + DII5'));
  });
  await ok('filter bar: Open, Overdue, In Review, In Progress, Resolved, Dismissed, All (no "New") with counts', async () => {
    const t = (await text(page, '.js-chips')).replace(/\s+/g, ' ');
    assert.strictEqual(t, 'Open (7) Overdue (3) In Review (5) In Progress (2) Resolved (1) Dismissed (0) All (8)');
    assert.ok(!/New/.test(t));
    assert.deepStrictEqual(await page.$$eval('.vf-item:first-child .js-status-sel option', (o) => o.map((x) => x.textContent)), ['In Review', 'In Progress', 'Resolved', 'Dismissed']);
  });
  await ok('default view = Open, sorted: overdue first, then groundable, then newest', async () => {
    assert.deepStrictEqual(await ids(page), ALL_IDS_OPEN_ORDER);
  });
  await ok('overdue badges: In Progress past its Fix ETA; In Review only when more than 72h since it was posted (an old "Review by" date is ignored)', async () => {
    assert.ok((await pillTexts(page, 'VFLAG-261210-B7Q2')).includes('⏰ Overdue · 2d past Fix ETA'));
    const p72 = await pillTexts(page, 'VFLAG-261208-72H0'); assert.ok(p72.includes('⏰ Overdue · >72h in Review'), p72.join('|'));
    assert.ok((await pillTexts(page, 'VFLAG-261207-BOTH')).includes('⏰ Overdue · >72h in Review'));
    assert.ok((await text(page, card('VFLAG-261210-B7Q2') + ' .vf-facts')).includes('12/10/2026 · 2 days overdue'));
    // K3F9 is In Review with a stored Review by of 12/11 (yesterday) but only ~27h old: v2.1 -> NOT overdue
    const k = await pillTexts(page, 'VFLAG-261210-K3F9'); assert.ok(!k.some((t) => /Overdue/.test(t)), k.join('|'));
    assert.ok(!(await page.$eval(card('VFLAG-261210-K3F9'), (e) => e.classList.contains('overdue'))));
    // overdue In Review shows the computed review due (posted + 72h) in red
    const f72 = await text(page, card('VFLAG-261208-72H0') + ' .vf-facts'); assert.ok(f72.includes('REVIEW DUE') && f72.includes('12/11/2026 9:00 AM ET · overdue (>72h)'), f72);
    assert.strictEqual(await page.$eval(card('VFLAG-261208-72H0') + ' .vf-facts .v.eta-bad', (e) => getComputedStyle(e).color), 'rgb(185, 28, 28)');
  });
  await ok('In Review within 72h: automatic Review due = posted + 72h (read-only), neutral "Review due M/D" pill, no "date needed" pill anywhere', async () => {
    for (const id of ['VFLAG-261209-71H0', 'VFLAG-261211-TAWV', 'VFLAG-261210-K3F9', 'VFLAG-261209-M4D8']) {
      assert.ok(!(await pillTexts(page, id)).some((t) => /Overdue/.test(t)), id); assert.ok(!(await page.$eval(card(id), (e) => e.classList.contains('overdue'))), id);
    }
    assert.ok((await pillTexts(page, 'VFLAG-261211-TAWV')).includes('Review due 12/14'), (await pillTexts(page, 'VFLAG-261211-TAWV')).join('|'));
    assert.ok((await pillTexts(page, 'VFLAG-261209-71H0')).includes('Review due 12/12'));
    const tawv = await text(page, card('VFLAG-261211-TAWV') + ' .vf-facts');
    assert.ok(tawv.includes('REVIEW DUE') && tawv.includes('12/14/2026 2:02 PM ET') && /h left/.test(tawv) && tawv.includes('automatic (72h)'), tawv);
    assert.ok(!(await text(page, card('VFLAG-261209-71H0') + ' .vf-facts')).includes('overdue'));
    assert.ok(!/date needed/i.test(await text(page, '.js-list')), 'no "Review by date needed" / "date needed" pill');
    assert.ok(!/Review by/i.test(await text(page, '.js-list')), 'no "Review by" label anywhere');
    assert.strictEqual(await page.$$eval('.vf-facts input, .vf-facts button', (n) => n.length), 0, 'the review due date cannot be edited');
    assert.ok((await pillTexts(page, 'VFLAG-261209-M4D8')).some((t) => /On track · Fix ETA 12\/15/.test(t)));
    assert.ok((await text(page, card('VFLAG-261209-M4D8') + ' .vf-facts')).includes('12/15/2026 · 3 days left'));
  });
  await ok('overdue cards carry the red cue (red left border, tinted background) and the red pill', async () => {
    const st = await page.$eval(card('VFLAG-261210-B7Q2'), (e) => { const c = getComputedStyle(e); return [c.borderLeftColor, c.backgroundColor]; });
    assert.strictEqual(st[0], 'rgb(185, 28, 28)'); assert.notStrictEqual(st[1], 'rgb(255, 255, 255)');
    assert.strictEqual(await page.$eval(card('VFLAG-261210-B7Q2') + ' .vf-pill.overdue', (e) => getComputedStyle(e).backgroundColor), 'rgb(185, 28, 28)');
  });
  await ok('legacy "New" status reads as In Review (pill, status fact, form)', async () => {
    assert.ok((await pillTexts(page, 'VFLAG-261208-72H0')).includes('In Review'));
    assert.strictEqual(await page.$eval(card('VFLAG-261208-72H0') + ' .js-status-sel', (e) => e.value), 'In Review');
    assert.ok(!/\bNew\b/.test(await text(page, card('VFLAG-261208-72H0') + ' .vf-pills')));
    assert.ok((await text(page, card('VFLAG-261208-72H0') + ' .vf-facts')).includes('4d 1h'), 'time in In Review shown');
  });
  await ok('every card shows all details in the view', async () => {
    const t = await text(page, card('VFLAG-261210-B7Q2'));
    for (const want of ['ISSUE TYPE', 'Brakes', 'VEHICLE', 'Van 204', 'STATION', 'DII5', 'GROUNDABLE FOR THIS REASON?', 'FLAGGED BY', 'Alex Testdispatcher (@alexd, id 1)', 'MESSAGE AUTHOR', 'Sam Testdriver (@samtd, id 2)',
      'CHANNEL', '#dispatch', 'FLAGGED AT', 'FLAG ID', 'VFLAG-261210-B7Q2', 'FIX ETA', 'LAST UPDATED', 'MESSAGE', 'Brake pedal goes almost to the floor', 'FLAGGER’S NOTE', 'Needs to be grounded today', 'PHOTOS / ATTACHMENTS', 'Open message in Discord', 'NOTES HISTORY (3)'])
      assert.ok(t.includes(want), 'missing ' + want);
    const tawv = await text(page, card('VFLAG-261211-TAWV'));
    for (const want of ['Vandoom', 'Mechanical', 'DII4', 'cliffordstumme (@cliffordstumme, id 31)', 'Ella (@ella, id 32)', '#🔴 ASHLEY D Dispatch Chat', 'Please reattempt that one', 'asdfasfd', 'VFLAG-261211-TAWV', 'REVIEW DUE']) assert.ok(tawv.includes(want), 'TAWV missing ' + want);
  });
  await ok('red "Groundable" pill only on a Yes flag; "Not sure" is amber', async () => {
    assert.ok((await pillTexts(page, 'VFLAG-261210-B7Q2')).includes('⛔ Groundable'));
    assert.ok((await pillTexts(page, 'VFLAG-261210-K3F9')).includes('Groundable? Not sure'));
    assert.ok(!(await pillTexts(page, 'VFLAG-261209-M4D8')).some((t) => /Groundable/.test(t)));
  });
  await ok('photos: Drive-stored thumbnail loads through the script; expired Discord link falls back; non-image is a link', async () => {
    await wait(500);
    const r = await page.$eval(card('VFLAG-261210-B7Q2'), (c) => [...c.querySelectorAll('.vf-ph')].map((p) => (p.querySelector('img') ? 'img' : 'none') + '|' + p.textContent.trim()));
    assert.strictEqual(r[0], 'img|'); assert.ok(await page.$eval(card('VFLAG-261210-B7Q2') + ' .vf-ph img', (i) => i.complete && i.naturalWidth > 0), 'thumbnail decoded'); assert.ok(r[1].startsWith('none|Photo link expired'), r[1]); assert.ok(r[2].includes('attachment'));
  });
  await page.screenshot({ path: path.join(SHOTS, '2-vehicle-flags.png'), fullPage: true });

  // ---- 3. notes history: permanent, read-only, author + time + status/ETA + text
  await ok('notes history: every card has the permanent log; entries show author, time (Detroit), status/ETA tags and text, oldest first', async () => {
    const h = await page.$eval(card('VFLAG-261210-B7Q2') + ' .vf-hist', (e) => e.innerText);
    assert.ok(h.includes("Permanent record · notes can't be edited or deleted"));
    const order = ['Casey Fleetlead', '12/10/2026 8:15 AM ET', 'Status → In Review', 'Reviewed the photos', 'Morgan Shop', '12/10/2026 11:40 AM ET', 'Status → In Progress', 'Fix ETA 12/10/2026', 'At the shop', '12/11/2026 4:05 PM ET', 'Parts delayed'];
    let at = -1; for (const w of order) { const i = h.indexOf(w, at + 1); assert.ok(i > at, 'out of order / missing: ' + w); at = i; }
    assert.ok((await text(page, card('VFLAG-261211-TAWV') + ' .vf-hist')).includes('No notes yet — add one below'));
    assert.ok((await text(page, card('VFLAG-261208-72H0') + ' .vf-hist')).includes('Earlier note'), 'v1 Resolution Notes text shown as the first entry');
    assert.strictEqual(await page.$$eval('.vf-hist', (n) => n.length), 7);
  });
  await ok('notes history has no edit or delete control at all (no inputs, buttons, textareas, contenteditable, links)', async () => {
    assert.strictEqual(await page.$$eval('.vf-hist input, .vf-hist button, .vf-hist textarea, .vf-hist select, .vf-hist [contenteditable], .vf-hist a', (n) => n.length), 0);
    assert.ok(!/Resolution notes/i.test(await text(page, '.js-list')), 'the old editable Resolution notes box is gone');
  });

  // ---- 4. filters
  await ok('Overdue chip shows exactly the overdue open flags; In Review / In Progress / Resolved / All chips filter', async () => {
    await page.click('[data-filter="overdue"]'); assert.deepStrictEqual(await ids(page), ['VFLAG-261210-B7Q2', 'VFLAG-261208-72H0', 'VFLAG-261207-BOTH']);
    await page.click('[data-filter="In Review"]'); assert.strictEqual((await ids(page)).length, 5);
    await page.click('[data-filter="In Progress"]'); assert.deepStrictEqual((await ids(page)).sort(), ['VFLAG-261209-M4D8', 'VFLAG-261210-B7Q2']);
    await page.click('[data-filter="Resolved"]'); assert.deepStrictEqual(await ids(page), ['VFLAG-261207-R1X5']);
    assert.ok(!(await pillTexts(page, 'VFLAG-261207-R1X5')).some((t) => /Overdue|date needed/.test(t)), 'closed flags are never overdue');
    await page.click('[data-filter="Dismissed"]'); assert.ok((await text(page, '.vf-empty')).includes('Dismissed'));
    await page.click('[data-filter="all"]'); assert.strictEqual((await ids(page)).length, 8);
    assert.strictEqual((await ids(page))[7], 'VFLAG-261207-R1X5', 'closed flags sort after open ones');
  });
  await ok('issue type, groundable and vehicle-search filters work together and keep typing focus', async () => {
    await page.click('[data-filter="all"]');
    await page.select('.js-issue', 'Brakes'); assert.strictEqual((await page.$$('.vf-item')).length, 1);
    await page.select('.js-issue', ''); await page.select('.js-ground', 'Not sure'); assert.strictEqual((await page.$$('.vf-item')).length, 1);
    await page.select('.js-ground', ''); await page.click('.js-q'); await page.keyboard.type('van-318');
    assert.deepStrictEqual(await ids(page), ['VFLAG-261209-M4D8']);
    assert.ok(await page.$eval('.js-q', (e) => document.activeElement === e), 'search keeps focus');
    await page.$eval('.js-q', (e) => { e.value = ''; e.dispatchEvent(new Event('input')); });
    await page.keyboard.type('zzz'); assert.ok((await text(page, '.vf-empty')).includes('match these filters'));
    await page.$eval('.js-q', (e) => { e.value = ''; e.dispatchEvent(new Event('input')); });
  });
  await ok('"This station" narrows to DII5 (open 4, overdue 2), and back to both', async () => {
    await page.select('.js-scope', 'station'); await page.waitForFunction(() => document.querySelector('.vf-h').textContent.includes('· DII5'));
    assert.strictEqual((await text(page, '.js-chips')).replace(/\s+/g, ' '), 'Open (4) Overdue (2) In Review (3) In Progress (1) Resolved (1) Dismissed (0) All (5)');
    await page.select('.js-scope', 'both'); await page.waitForFunction(() => document.querySelector('.vf-h').textContent.includes('DII4 + DII5'));
    await page.click('[data-filter="open"]'); assert.strictEqual((await ids(page)).length, 7);
  });

  // ---- 5. the update form (v2.1)
  const nUpd = (page) => page.evaluate(() => window.__calls.filter((x) => x.action === 'vehicleFlagUpdate').length);
  page.on('console', () => {});
  await ok('form on an In Review card: NO date field at all, "Your name" not required, Add a note + Save update; In Progress card shows the required Fix ETA *', async () => {
    const c = card('VFLAG-261211-TAWV');
    assert.ok(await page.$eval(c + ' .js-eta-wrap', (e) => e.hidden && e.offsetParent === null), 'date field hidden for In Review');
    assert.strictEqual(await page.$eval(c + ' .js-eta', (e) => e.offsetParent), null);
    assert.ok(await page.$eval(c + ' .js-name-req', (e) => e.hidden), 'name not marked required');
    assert.strictEqual(await page.$eval(c + ' .js-handled', (e) => e.placeholder), 'Optional');
    const rev = await text(page, c + ' .vf-rev');
    for (const w of ['Status', 'Your name', 'Add a note', 'Save update']) assert.ok(rev.includes(w), 'missing ' + w);
    assert.ok(!/Fix ETA|Review by/.test(await page.$eval(c + ' .vf-rev', (e) => [...e.querySelectorAll('label, button')].filter((x) => x.offsetParent !== null).map((x) => x.innerText).join(' ')))); assert.ok(rev.includes('automatic: 72 hours'), rev);
    const p = card('VFLAG-261210-B7Q2');
    assert.ok(!(await page.$eval(p + ' .js-eta-wrap', (e) => e.hidden)));
    assert.ok((await text(page, p + ' .js-eta-wrap')).includes('Fix ETA')); assert.ok((await text(page, p + ' .js-eta-wrap')).includes('*'));
    assert.strictEqual(await page.$eval(p + ' .js-eta', (e) => e.value), '2026-12-10');
    assert.ok(!(await page.$eval(p + ' .js-name-req', (e) => e.hidden)), 'name required for In Progress');
  });
  await ok('switching status shows/hides the Fix ETA date and the name requirement: In Review none, In Progress date + name, Resolved/Dismissed no date but name', async () => {
    const c = card('VFLAG-261210-B7Q2');
    const state = () => page.$eval(c, (e) => [e.querySelector('.js-eta-wrap').hidden, e.querySelector('.js-name-req').hidden, e.querySelector('.js-eta').value]);
    await page.select(c + ' .js-status-sel', 'In Review'); assert.deepStrictEqual(await state(), [true, true, '2026-12-10']);
    await page.select(c + ' .js-status-sel', 'In Progress'); assert.deepStrictEqual(await state(), [false, false, '2026-12-10']);
    await page.select(c + ' .js-status-sel', 'Resolved'); assert.deepStrictEqual((await state()).slice(0, 2), [true, false]);
    await page.select(c + ' .js-status-sel', 'Dismissed'); assert.deepStrictEqual((await state()).slice(0, 2), [true, false]);
    await page.select(c + ' .js-status-sel', 'In Progress');
    const t = card('VFLAG-261211-TAWV');
    await page.select(t + ' .js-status-sel', 'In Progress');
    assert.deepStrictEqual(await page.$eval(t, (e) => [e.querySelector('.js-eta-wrap').hidden, e.querySelector('.js-eta').value, e.querySelector('.js-name-req').hidden]), [false, '', false], 'moving to In Progress asks for a new Fix ETA');
    await page.select(t + ' .js-status-sel', 'In Review');
    assert.ok(await page.$eval(t + ' .js-eta-wrap', (e) => e.hidden));
  });
  await ok('client validation: In Progress / Resolved need a name; In Progress needs a Fix ETA; In Review needs neither; nothing is sent', async () => {
    const c = card('VFLAG-261211-TAWV');
    await page.select(c + ' .js-status-sel', 'In Progress'); await page.click(c + ' .js-save');
    assert.ok((await text(page, '.js-status')).includes('Enter your name')); assert.ok(await page.$eval(c + ' .js-handled', (e) => e.classList.contains('bad')));
    await page.type(c + ' .js-handled', 'Casey Fleetlead'); await page.click(c + ' .js-save');
    assert.ok((await text(page, '.js-status')).includes('Enter a Fix ETA date')); assert.ok(await page.$eval(c + ' .js-eta', (e) => e.classList.contains('bad')));
    await page.select(c + ' .js-status-sel', 'Resolved');
    await page.$eval(c + ' .js-handled', (e) => { e.value = ''; }); await page.click(c + ' .js-save');
    assert.ok((await text(page, '.js-status')).includes('Enter your name'), 'Resolved needs a name');
    await page.select(c + ' .js-status-sel', 'In Review');
    assert.strictEqual(await nUpd(page), 0, 'nothing sent');
  });
  await ok('In Review: adding a note with no name saves and appends it (no date sent, no name needed)', async () => {
    const c = card('VFLAG-261211-TAWV');
    await page.type(c + ' .js-notes', 'Will review Monday'); await page.click(c + ' .js-save');
    await page.waitForFunction(() => window.__calls.some((x) => x.action === 'vehicleFlagUpdate'));
    const call = (await calls(page, 'vehicleFlagUpdate'))[0];
    assert.deepStrictEqual([call.id, call.status, call.handledBy, call.etaDate, call.note, call.key], ['VFLAG-261211-TAWV', 'In Review', '', undefined, 'Will review Monday', KEY]);
    assert.ok(!('resolutionNotes' in call));
    await wait(300);
    const h = await text(page, c + ' .vf-hist'); assert.ok(h.includes('NOTES HISTORY (1)') && h.includes('Will review Monday') && h.includes('Status → In Review'), h);
    assert.ok(!h.includes('Review by'), h);
    assert.strictEqual(await page.$eval(c + ' .js-notes', (e) => e.value), '', 'the note box is empty again after saving');
  });
  await ok('a second save adds a second entry and the first stays exactly as it was (append-only); moving to In Progress needs name + Fix ETA', async () => {
    const c = card('VFLAG-261211-TAWV');
    const first = await page.$eval(c + ' .vf-hist li', (e) => e.innerText);
    await page.select(c + ' .js-status-sel', 'In Progress'); await setDate(page, c + ' .js-eta', '2026-12-16'); await page.type(c + ' .js-handled', 'Morgan Shop'); await page.type(c + ' .js-notes', 'Booked the shop'); await page.click(c + ' .js-save');
    await page.waitForFunction(() => window.__calls.filter((x) => x.action === 'vehicleFlagUpdate').length === 2); await wait(300);
    const call = (await calls(page, 'vehicleFlagUpdate'))[1]; assert.deepStrictEqual([call.status, call.handledBy, call.etaDate, call.note], ['In Progress', 'Morgan Shop', '2026-12-16', 'Booked the shop']);
    const lis = await page.$$eval(c + ' .vf-hist li', (n) => n.map((x) => x.innerText));
    assert.strictEqual(lis.length, 2); assert.strictEqual(lis[0], first); assert.ok(lis[1].includes('Booked the shop') && lis[1].includes('Status → In Progress') && lis[1].includes('Fix ETA 12/16/2026'));
    assert.ok(!(await page.$eval(c, (e) => e.classList.contains('overdue'))));
    assert.strictEqual(await page.evaluate(() => localStorage.getItem('brdzVfWho')), 'Morgan Shop');
  });
  await ok('"Your name" is remembered and prefilled on In Progress / Resolved forms (In Review leaves it blank)', async () => {
    assert.strictEqual(await page.$eval(card('VFLAG-261209-M4D8') + ' .js-handled', (e) => e.value), 'Morgan Shop');
    assert.strictEqual(await page.$eval(card('VFLAG-261210-K3F9') + ' .js-handled', (e) => e.value), '');
  });
  await ok('closing a flag: ETA not sent, the closing note is appended, and it leaves the Open list', async () => {
    const c = card('VFLAG-261210-B7Q2');
    await page.select(c + ' .js-status-sel', 'Resolved'); await page.$eval(c + ' .js-handled', (e) => { e.value = ''; }); await page.type(c + ' .js-handled', 'Morgan Shop'); await page.type(c + ' .js-notes', 'Rear brakes replaced, test drive ok'); await page.click(c + ' .js-save');
    await page.waitForFunction(() => window.__calls.filter((x) => x.action === 'vehicleFlagUpdate').length === 3);
    const call = (await calls(page, 'vehicleFlagUpdate'))[2]; assert.deepStrictEqual([call.status, call.etaDate, call.note, call.handledBy], ['Resolved', undefined, 'Rear brakes replaced, test drive ok', 'Morgan Shop']);
    await wait(300); assert.ok(!(await ids(page)).includes('VFLAG-261210-B7Q2'));
    await page.click('[data-filter="Resolved"]'); const h = await text(page, card('VFLAG-261210-B7Q2') + ' .vf-hist'); assert.ok(h.includes('NOTES HISTORY (4)') && h.includes('Parts delayed by the supplier') && h.includes('Rear brakes replaced'));
    assert.ok(!(await pillTexts(page, 'VFLAG-261210-B7Q2')).some((t) => /Overdue/.test(t)));
    await page.click('[data-filter="open"]');
  });

  // ---- 6. Squarespace-safe controls
  const lum = (c) => { const m = c.match(/\d+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const st = (sel) => page.$eval(sel, (e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.color]; });
  await ok('buttons: "Save update" is solid green with white text; Refresh, chips (also Overdue and the pressed one) are readable', async () => {
    const save = await st('.js-save'); assert.deepStrictEqual(save, ['rgb(21, 128, 61)', 'rgb(255, 255, 255)']); assert.ok(ratio(save[0], save[1]) >= 4.5);
    for (const sel of ['.js-refresh', '[data-filter="overdue"]', '[data-filter="Resolved"]', '.vf-filters button[aria-pressed="true"]']) { const c = await st(sel); assert.ok(ratio(c[0], c[1]) >= 4.5, sel + ' ' + c); }
  });
  await ok('hostile theme CSS (white buttons, faint text) cannot turn Save update / chips into white boxes', async () => {
    const h = await page.addStyleTag({ content: 'button, input, select { background: #fff !important; background-color: #fff !important; color: #f4f4f4 !important; border: 0 !important; } .sqs-block button { color: #ffffff !important; }' });
    const c = await st('.js-save'); assert.deepStrictEqual(c, ['rgb(21, 128, 61)', 'rgb(255, 255, 255)']);
    assert.strictEqual(await page.$eval('[data-filter="Resolved"]', (e) => getComputedStyle(e).color), 'rgb(26, 26, 26)');
    assert.strictEqual(await page.$eval('.vf-filters button[aria-pressed="true"]', (e) => getComputedStyle(e).backgroundColor), 'rgb(200, 16, 46)');
    assert.strictEqual(await page.$eval('.js-handled', (e) => getComputedStyle(e).color), 'rgb(26, 26, 26)');
    await h.evaluate((e) => e.remove());
  });
  await ok('every link on a card points only at discord.com or the Discord CDN', async () => {
    assert.strictEqual(await page.$$eval('.vf-item a[href^="http"]', (a) => a.filter((x) => !/^https:\/\/(discord\.com|cdn\.discordapp\.com)\//.test(x.href)).length), 0);
  });
  await ok('no page errors', async () => assert.deepStrictEqual(errors, []));
  await page.setViewport({ width: 390, height: 800 }); await page.screenshot({ path: path.join(SHOTS, '3-vehicle-flags-mobile.png') });
  await page.close();

  // ---- 7. other Fleet routes are not claimed; error states; unconfigured; standalone
  const other = await open([main, mine], { hash: 'fleet/pave-damage' }); await wait(500);
  await ok('#/fleet/pave-damage is left to its own block (Vehicle Flags stays hidden)', async () => {
    assert.notStrictEqual(await other.page.$eval('#vf-root', (e) => e.getAttribute('data-vf-view')), 'app'); assert.strictEqual(await other.page.$$eval('.vf-item', (n) => n.length), 0);
  });
  await other.page.close();
  for (const [mode, expect] of [['forbidden', 'page key does not match'], ['down', 'did not answer properly']]) {
    const r = await open([main, mine], { hash: 'fleet/vehicle-flags', mode });
    await ok('backend ' + mode + ' -> plain message + Try again', async () => { await r.page.waitForSelector('.js-retry', { timeout: 5000 }); assert.ok((await text(r.page, '.vf-status.bad')).includes(expect)); });
    await r.page.close();
  }
  const nc = await open([main, unconfigured], { hash: 'fleet/vehicle-flags' });
  await ok('not configured -> "isn\'t connected yet" note, no network calls', async () => { await nc.page.waitForSelector('.vf-note'); assert.strictEqual(await nc.page.evaluate(() => window.__calls.length), 0); });
  await nc.page.close();
  const alone = await open([mine], { hash: 'fleet' });
  await ok('without the main block, the tile falls back to its own grid', async () => { await alone.page.waitForSelector('.vf-launch:not([hidden]) .vf-tile'); });
  await alone.page.close();

  await browser.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
