/* Headless Chrome test of the Refresh button (Dec 13 2026). Same harness idea as ui.test.js: REAL routes/vans fixtures, every Google request answered locally,
   the Form POST captured, the "box" simulated by changing the fake sheets. The page clock is moved to 9:05 AM (station time) so the hours rules are deterministic. */
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const D = __dirname, SITE = path.join(D, '..');
cp.execSync('node build.js', { cwd: SITE, env: Object.assign({}, process.env, { VA_SHEET_ID: 'TESTVASHEET', OUT: 'test/van-affinity-codeblock.test.html' }) });
const L = require('../pipeline/lib.js'), Fleet = require('../pipeline/build-fleet.js');
const existing = fs.readFileSync('/workspace/ops-center-backup/operations-center-codeblock.html', 'utf8'), mc = fs.readFileSync('/workspace/ops-center-build/morning-count-codeblock.html', 'utf8');
/* speed the page's timers up for the test: poll every 0.4 s, snapshots every 2nd poll, give the Form 3 s to show up */
const mine = fs.readFileSync(path.join(D, 'van-affinity-codeblock.test.html'), 'utf8').replace('POLL_MS: 15000', 'POLL_MS: 400').replace('SNAP_EVERY: 4', 'SNAP_EVERY: 2').replace('maxMs) {\n      var end', 'maxMs) {\n      maxMs = Math.min(maxMs, 3000); var end');
if (!/POLL_MS: 400/.test(mine) || !/Math.min\(maxMs, 3000\)/.test(mine)) throw new Error('test speed-up patch did not apply');
const html = '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper"><div class="sqs-row"><div class="sqs-col-12"><div class="sqs-block-code">' + existing + '</div><div class="sqs-block-code">' + mc + '</div><div class="sqs-block-code">' + mine + '</div></div></div></div></div></body></html>';
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const lmin = (t, tz) => { let h = 0, m = 0; new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t)).forEach(x => { if (x.type === 'hour') h = +x.value; if (x.type === 'minute') m = +x.value; }); return h * 60 + m; };
const atLocal = (tz, hh, mm) => { let t = Date.parse(L.dayIn(Date.now(), tz) + 'T' + String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') + ':00Z'); for (let i = 0; i < 3; i++) t += (hh * 60 + mm - lmin(t, tz)) * 60000; return t; };
/* ---- the fake sheets ---- */
const S = { off: 0, snaps: [], fleetAt: {}, status: [], req: [], stat: [], posts: [], failPost: false, hits: {} };
const now = () => Date.now() + S.off, today = st => L.dayIn(now(), TZ[st]);
const signout = { DII5: L.readGrid(path.join(D, 'fixtures/signout-DII5-TODAY.read.json')), DII4: L.readGrid(path.join(D, 'fixtures/signout-DII4-TODAY.read.json')) };
const snapJson = { DII5: JSON.parse(fs.readFileSync(path.join(D, 'fixtures/snap-DII5-2026-12-10-pre.json'), 'utf8')), DII4: JSON.parse(fs.readFileSync(path.join(D, 'fixtures/snap-DII4-2026-12-10-pre.json'), 'utf8')) };
const snapCsv = () => L.toCsv(['station', 'date', 'mode', 'pulledAt', 'status', 'parts', 'json1'], S.snaps.map(x => { const s = Object.assign({}, snapJson[x.station], { date: today(x.station), pulledAt: x.pulled, mode: x.mode }); return { station: x.station, date: s.date, mode: x.mode, pulledAt: x.pulled, status: 'ok', parts: 1, json1: JSON.stringify(s) }; }));
const fleetCsv = () => L.toCsv(L.FLEET_HEADER, ['DII5', 'DII4'].flatMap(st => Fleet.build(st, signout[st], null, null, S.fleetAt[st])));
const statusCsv = () => L.toCsv(['station', 'date', 'built_at_iso', 'fleet_updated_at'], S.status);
const REQH = ['timestamp', 'request_id', 'type', 'station', 'route_code', 'status', 'rescuer', 'mode', 'requested_by', 'client_epoch'];
const reqCsv = () => L.toCsv(REQH, S.req), statCsv = () => L.toCsv(['request_id', 'type', 'station', 'date', 'status', 'status_at_iso', 'detail'], S.stat);
const histCsv = L.toCsv(L.HISTORY_HEADER, []);
function reset(offMs) {
  S.off = offMs; S.req = []; S.stat = []; S.posts = []; S.failPost = false; S.hits = {};
  S.snaps = ['DII5', 'DII4'].map(st => ({ station: st, mode: 'pre', pulled: now() - 60 * 60000 }));
  S.fleetAt = { DII5: now() - 60 * 60000, DII4: now() - 60 * 60000 };
  S.status = ['DII5', 'DII4'].map(st => ({ station: st, date: today(st), built_at_iso: new Date(now() - 3600e3).toISOString(), fleet_updated_at: new Date(S.fleetAt[st]).toISOString() }));
}
const boxRunning = (id, type, st, detail) => S.stat.push({ request_id: id, type, station: st, date: today(st), status: 'running', status_at_iso: new Date(now()).toISOString(), detail: detail || '' });
const boxDone = (id, type, st, detail) => S.stat.push({ request_id: id, type, station: st, date: today(st), status: 'done', status_at_iso: new Date(now()).toISOString(), detail: detail || '' });
const boxFleet = st => { S.fleetAt[st] = now(); S.status.forEach(r => { if (r.station === st) r.fleet_updated_at = new Date(now()).toISOString(); }); };
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage(); await page.setViewport({ width: 1366, height: 900 });
  await page.setRequestInterception(true);
  const blocked = [], errs = [];
  page.on('request', req => {
    const u = req.url().split('#')[0], cors = { 'access-control-allow-origin': '*' };
    if (u === 'http://test.local/') return req.respond({ status: 200, contentType: 'text/html', body: html });
    if (/docs\.google\.com\/forms\/d\/e\/[^/]+\/formResponse/.test(u)) {
      const p = new URLSearchParams(req.postData() || ''), o = { method: req.method() }; ['request_id', 'type', 'station', 'mode', 'requested_by', 'client_epoch'].forEach(k => { o[k] = p.get('entry.' + { request_id: '1354800079', type: '1652042874', station: '491494939', mode: '979747064', requested_by: '1068644355', client_epoch: '693955874' }[k]) || ''; });
      S.posts.push(o); if (!S.failPost) S.req.push(Object.assign({ timestamp: '', route_code: '', status: '', rescuer: '' }, o));
      return req.respond({ status: 200, headers: cors, contentType: 'text/html', body: 'ok' });
    }
    const m = u.match(/spreadsheets\/d\/([^/]+)\/gviz/);
    if (m) {
      const sheet = new URL(u).searchParams.get('sheet'), key = m[1] + '/' + sheet; S.hits[key] = (S.hits[key] || 0) + 1;
      let body = '';
      if (m[1] === '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg') body = sheet === 'Snapshots' ? snapCsv() : sheet === 'RequestStatus' ? statCsv() : '';
      else if (m[1] === '1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk') body = sheet === 'Requests' ? reqCsv() : '';
      else if (m[1] === 'TESTVASHEET') body = { Fleet: fleetCsv, VanHistory: () => histCsv, Status: statusCsv }[sheet] ? { Fleet: fleetCsv, VanHistory: () => histCsv, Status: statusCsv }[sheet]() : '';
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body });
    }
    if (u.startsWith('http://test.local') || u.startsWith('data:')) return req.continue();
    blocked.push(u); req.abort();
  });
  page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  page.on('dialog', d => d.accept());
  /* page clock = real clock + S.off (set once per open; the test moves it with __off) */
  await page.evaluateOnNewDocument(() => { const R = Date; let off = +(sessionStorage.getItem('__off') || 0); window.__setOff = x => { off = x; sessionStorage.setItem('__off', String(x)); }; function F(...a) { if (!(this instanceof F)) return new R(R.now() + off).toString(); return a.length ? new R(...a) : new R(R.now() + off); } F.prototype = R.prototype; F.now = () => R.now() + off; F.parse = R.parse; F.UTC = R.UTC; window.Date = F; });
  const vis = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; }).catch(() => false);
  const txt = sel => page.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
  const R = '#va-root [data-va="rf"]', B = '#va-root [data-va="refresh"]', A = '#va-root [data-va="asof"]';
  async function open(st, offMs) {
    reset(offMs);
    await page.goto('http://test.local/#/', { waitUntil: 'load' });
    await page.evaluate((o, s) => { sessionStorage.setItem('__off', String(o)); localStorage.clear(); localStorage.setItem('brdzStation', s); }, offMs, st);
    await page.reload({ waitUntil: 'load' }); await sleep(500);
    await page.evaluate(() => { location.hash = '#/dispatch/van-affinity'; }); await sleep(1500);
    await page.evaluate(x => { localStorage.setItem('brdzStation', x); const d = document.getElementById('brdz-dash'); if (d) d.setAttribute('data-station', x); }, st); await sleep(1500);
  }
  const waitFor = async (fn, ms) => { const end = Date.now() + (ms || 6000); while (Date.now() < end) { if (await fn()) return true; await sleep(150); } return false; };
  const setClock = async ms => { S.off = ms; await page.evaluate(x => window.__setOff(x), ms); };

  /* ===== DII5 at 9:05 AM ET ===== */
  const off5 = atLocal(TZ.DII5, 9, 5) - Date.now();
  await open('DII5', off5);
  check('DII5: one Refresh button, named for the station', (await vis(B)) && /Refresh DII5/.test(await txt(B)), await txt(B));
  check('"as of" line shows the drivers pull and the vans time', /Data as of .* drivers: 8:05 AM ET \(pre-loadout Cortex pull\) · vans: 8:05 AM ET \(sign-out sheet\)/.test(await txt(A)), await txt(A));
  check('no Refresh panel before anything is asked', !(await vis(R)));
  await page.click(B); await sleep(900);
  const p1 = S.posts.slice();
  check('click files 2 rows on the Late RTS Form: va_fleet + refresh/pre', p1.length === 2 && p1[0].type === 'va_fleet' && p1[1].type === 'refresh' && p1[1].mode === 'pre' && p1.every(x => x.station === 'DII5' && x.method === 'POST'), JSON.stringify(p1.map(x => x.type + '/' + x.mode)));
  check('the drivers row is tied to the vans row (requested_by van-affinity:<V id>) and carries the browser time', p1[1].requested_by === 'van-affinity:' + p1[0].request_id && Math.abs(Number(p1[0].client_epoch) - now()) < 60000 && /^V/.test(p1[0].request_id), p1[1].requested_by);
  check('pending panel is visible, names the station and the ask time, button disabled', (await vis(R)) && /Refreshing DII5… asked at 9:0\d AM ET/.test(await txt(R)) && (await page.$eval(B, e => e.disabled)), await txt(R));
  check('both parts show waiting; says how long it takes', /Drivers \(new Cortex pull\): waiting for the next check/.test(await txt(R)) && /Vans \(sign-out sheet\): waiting for the next check/.test(await txt(R)) && /3 to 8 minutes/.test(await txt(R)));
  await page.screenshot({ path: path.join(D, 'shots/refresh-pending-DII5.png') });
  boxRunning(p1[0].request_id, 'va_fleet', 'DII5', 'rebuilding Fleet from the sign-out sheet'); boxRunning(p1[1].request_id, 'refresh', 'DII5', 'pre-loadout Update: pulling Cortex now');
  check('box marks both running: panel says pulling Cortex / rebuilding', await waitFor(async () => /pulling Cortex now/.test(await txt(R)) && /rebuilding the van list now/.test(await txt(R))), await txt(R));
  const fleetHits0 = S.hits['TESTVASHEET/Fleet'];
  await sleep(200); await setClock(S.off + 90 * 1000); boxFleet('DII5');
  check('vans finish first: vans line shows ready with its time, drivers still pending, list NOT reloaded yet', await waitFor(async () => /Vans \(sign-out sheet\): ready, as of 9:0\d AM ET/.test(await txt(R)) && /Drivers \(new Cortex pull\): pulling Cortex now/.test(await txt(R))) && S.hits['TESTVASHEET/Fleet'] === fleetHits0 && (await page.$eval(B, e => e.disabled)), await txt(R));
  await setClock(S.off + 120 * 1000); S.snaps.push({ station: 'DII5', mode: 'pre', pulled: now() }); boxDone(p1[1].request_id, 'refresh', 'DII5', 'answered by the pre-loadout update');
  check('drivers finish: list reloads by itself (Fleet + Snapshots re-read)', await waitFor(async () => /^Refreshed at/.test(await txt(R)) && S.hits['TESTVASHEET/Fleet'] > fleetHits0, 8000), await txt(R));
  check('result names both times; button is back to Refresh', /Vans as of 9:0\d AM ET\. Drivers as of 9:0\d AM ET\./.test(await txt(R)) && /Refresh DII5/.test(await txt(B)) && !(await page.$eval(B, e => e.disabled)), await txt(R));
  check('"as of" line now shows the new drivers and vans times', await waitFor(async () => /drivers: 9:0\d AM ET .* vans: 9:0\d AM ET/.test(await txt(A))), await txt(A));
  check('the list is still there (74 route rows)', (await page.$$eval('#va-root tbody tr[data-code]', t => t.length)) === 74);
  await page.screenshot({ path: path.join(D, 'shots/refresh-done-DII5.png') });

  /* ===== a second press is allowed after it finished; nothing is filed while one is open ===== */
  const n0 = S.posts.length; await page.click(B); await sleep(900);
  check('second Refresh right after: vans are asked again, drivers are not (that pull is under 10 minutes old)', S.posts.length === n0 + 1 && S.posts[n0].type === 'va_fleet' && /already fresh/.test(await txt(R)), JSON.stringify(S.posts.slice(n0).map(x => x.type)));
  await page.evaluate(() => document.querySelector('#va-root [data-va="refresh"]').click()); await sleep(300);
  check('pressing again while one is open files nothing more', S.posts.length === n0 + 1);

  /* ===== timeout ===== */
  await setClock(S.off + 31 * 60000);
  check('no answer for 30 minutes: panel says it timed out, shows saved data, button re-enabled', await waitFor(async () => /Refresh timed out/.test(await txt(R)) && /did not finish within 30 minutes/.test(await txt(R)) && !(await page.$eval(B, e => e.disabled)), 6000), await txt(R));

  /* ===== DII4 (Central): drivers pulled 3 minutes ago are not asked for again ===== */
  const off4 = atLocal(TZ.DII4, 9, 5) - Date.now();
  await open('DII4', off4);
  check('DII4: button says Refresh DII4', /Refresh DII4/.test(await txt(B)), await txt(B));
  S.snaps.forEach(x => { if (x.station === 'DII4') x.pulled = now() - 3 * 60000; });
  await page.click('#va-root [data-va="submit"]'); await sleep(1200);
  await page.click(B); await sleep(900);
  check('DII4 with a 3-minute-old pull: only the vans row is filed', S.posts.length === 1 && S.posts[0].type === 'va_fleet' && S.posts[0].station === 'DII4', JSON.stringify(S.posts.map(x => x.type)));
  check('panel explains why drivers were not asked', /Drivers: Drivers were pulled 3 min ago \(\d+:\d\d AM CT\), so they are already fresh\./.test(await txt(R)), await txt(R));
  boxRunning(S.posts[0].request_id, 'va_fleet', 'DII4'); boxFleet('DII4'); boxDone(S.posts[0].request_id, 'va_fleet', 'DII4', 'answered');
  check('vans alone finish it: result says vans as of and the drivers note', await waitFor(async () => /^Refreshed at .* AM CT\./.test(await txt(R)) && /Vans as of/.test(await txt(R)) && /already fresh/.test(await txt(R)), 8000), await txt(R));

  /* ===== outside the driver hours: vans only ===== */
  const late5 = atLocal(TZ.DII5, 23, 30) - Date.now();
  await open('DII5', late5);
  await page.click(B); await sleep(900);
  check('11:30 PM ET: only the vans are refreshed, and the panel says why', S.posts.length === 1 && /Driver pulls run 12:15 PM to 10:30 PM ET/.test(await txt(R)), JSON.stringify(S.posts.map(x => x.type)) + ' ' + await txt(R));

  /* ===== a refresh somebody else started is shown (and nothing is filed) ===== */
  await open('DII4', off4);
  const other = { timestamp: '', request_id: 'Vother1', type: 'va_fleet', station: 'DII4', route_code: '', status: '', rescuer: '', mode: '', requested_by: 'van-affinity', client_epoch: String(now() - 3 * 60000) };
  S.req.push(other, { timestamp: '', request_id: 'Rother1', type: 'refresh', station: 'DII4', route_code: '', status: '', rescuer: '', mode: 'pre', requested_by: 'van-affinity:Vother1', client_epoch: String(now() - 3 * 60000) });
  S.stat.push({ request_id: 'Vother1', type: 'va_fleet', station: 'DII4', date: today('DII4'), status: 'running', status_at_iso: new Date(now() - 60000).toISOString(), detail: '' });
  await page.click('#va-root [data-va="submit"]');
  check('open request from another dispatcher/the schedule: panel shows it, button disabled, nothing posted', await waitFor(async () => /Refreshing DII4… asked at/.test(await txt(R)) && (await page.$eval(B, e => e.disabled)), 6000) && S.posts.length === 0, await txt(R));
  boxFleet('DII4'); S.snaps.push({ station: 'DII4', mode: 'pre', pulled: now() });
  check('and it finishes and reloads when the box is done', await waitFor(async () => /^Refreshed at/.test(await txt(R)), 8000), await txt(R));

  /* ===== a drivers pull the box rejects (outside its hours / lock) is reported, vans still land ===== */
  await open('DII5', off5);
  await page.click(B); await sleep(900); const q = S.posts.slice();
  boxFleet('DII5'); boxDone(q[0].request_id, 'va_fleet', 'DII5', 'ok'); S.stat.push({ request_id: q[1].request_id, type: 'refresh', station: 'DII5', date: today('DII5'), status: 'rejected', status_at_iso: new Date(now()).toISOString(), detail: 'no pre-loadout map yet today (it is built from 8:35 AM)' });
  check('drivers rejected by the Late RTS watcher: result is a warning that says so, vans still shown', await waitFor(async () => /Refreshed with a problem/.test(await txt(R)) && /Drivers were not refreshed \(rejected: no pre-loadout map yet today/.test(await txt(R)) && /Vans as of/.test(await txt(R)), 8000), await txt(R));

  /* ===== the Form cannot be reached / row never shows up ===== */
  await open('DII5', off5); S.failPost = true;
  await page.click(B);
  check('request that never reaches the queue: clear error, no pending panel, button usable again', await waitFor(async () => /Could not send the Refresh request/.test(await txt('#va-root [data-va="status"]')) && !(await vis(R)) && !(await page.$eval(B, e => e.disabled)), 9000), await txt('#va-root [data-va="status"]'));

  /* ===== hygiene ===== */
  const src = mine; const phone = /\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/.test(src.replace(/\d{10,}/g, ''));
  check('no phone numbers / tokens / keys added to the page', !phone && !/(api[_-]?key|access[_-]?token|secret|password)\s*[:=]\s*['"]/i.test(src));
  const oursBlocked = blocked.filter(u => !/script\.google\.com/.test(u));   // script.google.com = the existing Operations Center blocks, not this one
  check('no unexpected network from this block (everything outside test.local / gviz / the Form was blocked)', oursBlocked.length === 0, oursBlocked.slice(0, 3).join(' '));
  check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  fs.writeFileSync(path.join(D, 'refresh-ui-results.json'), JSON.stringify(results, null, 1));
  const bad = results.filter(r => !r.ok); console.log(results.length - bad.length + ' passed, ' + bad.length + ' failed'); process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
