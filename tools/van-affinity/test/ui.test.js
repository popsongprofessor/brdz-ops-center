/* Headless Chrome test of the code block next to the existing Operations Center block.
   REAL routes (Late RTS snapshot Dec 10, re-dated to today) and REAL vans (sign-out TODAY); FAKE history (test only).
   Every Google request is answered locally; nothing leaves the box. */
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const D = __dirname, SITE = path.join(D, '..');
cp.execSync('node build.js', { cwd: SITE, env: Object.assign({}, process.env, { VA_SHEET_ID: 'TESTVASHEET', OUT: 'test/van-affinity-codeblock.test.html' }) });
const E = require('../src/engine.js'), L = require('../pipeline/lib.js'), Fleet = require('../pipeline/build-fleet.js');
const existing = fs.readFileSync('/workspace/ops-center-backup/operations-center-codeblock.html', 'utf8');
const mine = fs.readFileSync(path.join(D, 'van-affinity-codeblock.test.html'), 'utf8');
const mc = fs.readFileSync('/workspace/ops-center-build/morning-count-codeblock.html', 'utf8');
const html = `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper"><div class="sqs-row"><div class="sqs-col-12"><div class="sqs-block-code">${existing}</div><div class="sqs-block-code">${mc}</div><div class="sqs-block-code">${mine}</div></div></div></div></div></body></html>`;
const today = st => new Intl.DateTimeFormat('en-CA', { timeZone: L.STATIONS[st].tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/* Snapshots tab: real snapshot JSON, date set to today */
const snapRows = ['DII5', 'DII4'].map(st => { const s = JSON.parse(fs.readFileSync(path.join(D, 'fixtures/snap-' + st + '-2026-12-10-pre.json'), 'utf8')); s.date = today(st); s.pulledAt = Date.now() - 3600e3; return { station: st, date: s.date, mode: 'pre', pulledAt: s.pulledAt, status: 'ok', parts: 1, json1: JSON.stringify(s) }; });
const snapCsv = L.toCsv(['station', 'date', 'mode', 'pulledAt', 'status', 'parts', 'json1'], snapRows);
const fleetRows = ['DII5', 'DII4'].flatMap(st => Fleet.build(st, L.readGrid(path.join(D, 'fixtures/signout-' + st + '-TODAY.read.json')), null, null, Date.now()));
const fleetCsv = L.toCsv(L.FLEET_HEADER, fleetRows);
/* FAKE history (test only) */
let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const hist = [];
snapRows.forEach(sr => {
  const st = sr.station, s = JSON.parse(sr.json1), fl = E.fleetFromRows(fleetRows, st);
  E.routesFromSnapshot(s).forEach(r => {
    const rule = E.routeRule(r), pool = fl.filter(v => rule.allowed.indexOf(v.type) >= 0); if (!pool.length) return;
    for (let j = 0; j < 3; j++) { const v = pool[Math.floor(rnd() * pool.length)]; const n = 6 - j * 2; for (let d = 1; d <= n; d++) hist.push({ date: E.addDays(s.date, -d - j * 7), station: st, transporter_id: r.tid, driver_name: r.driver, vin4: v.vin4, van_name: v.name, van_type: v.type, route_code: r.code, route_type: rule.kind, source: 'test', inspected_at_iso: '' }); }
  });
});
const histCsv = L.toCsv(L.HISTORY_HEADER, hist);
const statusCsv = 'station,date,built_at_iso,history_from,history_to,history_rows,fleet_updated_at,notes\n';
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); }
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.setRequestInterception(true);
  const hits = [], blocked = [];
  page.on('request', req => {
    const u = req.url().split('#')[0], cors = { 'access-control-allow-origin': '*' };
    if (u === 'http://test.local/') return req.respond({ status: 200, contentType: 'text/html', body: html });
    const m = u.match(/spreadsheets\/d\/([^/]+)\/gviz/);
    if (m) {
      const sheet = new URL(u).searchParams.get('sheet'); hits.push(m[1] + '/' + sheet);
      const body = m[1] === '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg' && sheet === 'Snapshots' ? snapCsv : m[1] === 'TESTVASHEET' ? ({ Fleet: fleetCsv, VanHistory: histCsv, Status: statusCsv }[sheet] || '') : '';
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body });
    }
    if (u.startsWith('http://test.local') || u.startsWith('data:')) return req.continue();
    blocked.push(u); req.abort();
  });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', d => d.accept());
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; }).catch(() => false);
  const go = async h => { await page.evaluate(x => { location.hash = x; }, h); await sleep(900); };
  await page.goto('http://test.local/#/', { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); });
  await page.goto('http://test.local/#/', { waitUntil: 'load' }); await sleep(800);
  check('home: tool hidden', !(await vis('#va-root [data-va="report"]')));
  await go('#/dispatch');
  check('dispatch: Van Affinity tile visible', await vis('a.va-tile'));
  const inGrid = await page.evaluate(() => { const t = document.querySelector('a.va-tile'); const g = document.querySelector('[data-mc-tools="1"]'); return !!(t && g && g.contains(t)) ? [...g.children].map(n => n.innerText.split('\n')[0]).join(' | ') : ''; });
  check('dispatch: tile sits in the live Dispatch grid with the other tools', !!inGrid, inGrid);
  await page.screenshot({ path: path.join(D, 'shots/dispatch-tile.png') });
  const setSt = async x => { await page.evaluate(x => { localStorage.setItem('brdzStation', x); const d = document.getElementById('brdz-dash'); if (d) d.setAttribute('data-station', x); }, x); await sleep(1500); };
  await go('#/dispatch/van-affinity'); await setSt('DII5');
  const st = await page.$eval('[data-va="st"]', e => e.textContent);
  check('report opens, no PIN / password field', (await vis('#va-root [data-va="report"]')) && !(await page.$('#va-root input[type=password]')), 'station ' + st);
  const rows = await page.$$eval('#va-root tbody tr[data-code]', t => t.length);
  check('DII5: one row per CX route (74, Cycle 0 left out)', rows === 74, rows + ' rows');
  const cdv = await page.$eval('#va-root tr[data-code="CX409"]', e => e.innerText).catch(() => '');
  const ncFlag = /Not service-type compliant: no CDV van available/.test(cdv);
  check('CX409 (CDV route, only CDV taken/grounded) flagged not compliant', ncFlag, cdv.replace(/\s+/g, ' ').slice(0, 140));
  const nonCompliantOpt = await page.$$eval('#va-root tr[data-code] select', ss => {
    const bad = []; ss.forEach(s => { const tr = s.closest('tr'); const type = tr.children[2].innerText; [...s.options].forEach(o => { if (!o.value) return; const m = o.textContent; if (/EDV route/.test(type) && /\((XL|L|CDV)\)/.test(m)) bad.push(tr.dataset.code + ' ' + m); }); });
    return bad;
  });
  check('van menus list only compliant van types', nonCompliantOpt.length === 0, nonCompliantOpt.slice(0, 3).join('; '));
  const groundedDisabled = await page.$$eval('#va-root select option', os => os.filter(o => /grounded/i.test(o.textContent)).every(o => o.disabled) && os.some(o => /grounded/i.test(o.textContent)));
  check('grounded vans appear disabled in the menus', groundedDisabled);
  await page.screenshot({ path: path.join(D, 'shots/report-DII5.png'), fullPage: false });

  /* override conflict: give the first EDV row the van of the second EDV row */
  const pair = await page.$$eval('#va-root tr[data-code]', trs => { const e = trs.filter(t => /EDV route/.test(t.children[2].innerText) && t.querySelector('select').value); return [e[0].dataset.code, e[1].dataset.code, e[1].querySelector('select').value, e[0].querySelector('select').value]; });
  await page.select('#va-root tr[data-code="' + pair[0] + '"] select', pair[2]); await sleep(400);
  const after = await page.evaluate(p => { const a = document.querySelector('#va-root tr[data-code="' + p[0] + '"]'), b = document.querySelector('#va-root tr[data-code="' + p[1] + '"]'); return { a: a.querySelector('select').value, b: b.querySelector('select').value, bText: b.innerText, bClass: b.className, banner: document.querySelector('#va-root [data-va="notes"]').innerText }; }, pair);
  check('override: picked row gets the van', after.a === pair[2]);
  check('override conflict: other row is blanked, flagged and highlighted', after.b === '' && new RegExp('Blanked: .* was given to .*\\(' + pair[0] + '\\)').test(after.bText) && /blanked/.test(after.bClass) && /hl/.test(after.bClass), after.bText.replace(/\s+/g, ' ').slice(0, 160));
  check('banner names the blanked row and offers a re-pick link', new RegExp(pair[1] + ' .* is now blank').test(after.banner) && /Pick another van for/.test(after.banner), after.banner.split('\n')[0]);
  const freed = await page.$eval('#va-root [data-va="free"]', e => e.innerText);
  check('the overridden driver\'s old van shows in Free vans', freed.length > 0);
  await page.screenshot({ path: path.join(D, 'shots/override-conflict.png') });
  /* re-pick the blanked row with the freed van */
  await page.select('#va-root tr[data-code="' + pair[1] + '"] select', pair[3]); await sleep(300);
  const b2 = await page.$eval('#va-root tr[data-code="' + pair[1] + '"] select', s => s.value);
  check('dispatch re-picks the blanked row', b2 === pair[3]);
  /* Submit regenerates and keeps both overrides */
  await page.click('#va-root [data-va="submit"]'); await sleep(1200);
  const kept = await page.evaluate(p => [document.querySelector('#va-root tr[data-code="' + p[0] + '"] select').value, document.querySelector('#va-root tr[data-code="' + p[1] + '"] select').value], pair);
  check('Submit rebuilds the list and keeps the overrides', kept[0] === pair[2] && kept[1] === pair[3], JSON.stringify(kept));
  await page.reload({ waitUntil: 'load' }); await sleep(1000); await setSt('DII5');
  const kept2 = await page.evaluate(p => { const a = document.querySelector('#va-root tr[data-code="' + p[0] + '"] select'); return a && a.value; }, pair);
  check('overrides survive a page reload (same browser, same day)', kept2 === pair[2]);
  /* top 3 */
  await page.click('#va-root tr[data-code="' + pair[0] + '"] .va-x'); await sleep(300);
  const det = await page.$eval('#va-root tr.detail', e => e.innerText).catch(e => 'ERR ' + e.message);
  console.log('   top3: ' + det.replace(/\s+/g, ' ').slice(0, 200));
  check('Top 3 expands per van type (EDV, Extra large, Large, CDV)', det.length > 0 && /EDV/i.test(det) && /Extra large/i.test(det) && /\bLarge/i.test(det) && /CDV/i.test(det));
  /* reset */
  await page.click('#va-root [data-va="reset"]'); await sleep(1300);
  const ovCount = await page.$$eval('#va-root .va-pill.ov', p => p.length);
  check('Reset overrides clears them', ovCount === 0);
  /* station switch */
  await setSt('DII4');
  const rows4 = await page.$$eval('#va-root tbody tr[data-code]', t => t.length);
  check('DII4: follows the station toggle (25 routes)', rows4 === 25, rows4 + ' rows');
  await page.screenshot({ path: path.join(D, 'shots/report-DII4.png') });
  await page.setViewport({ width: 390, height: 844 }); await sleep(300);
  await page.screenshot({ path: path.join(D, 'shots/mobile.png') });
  /* Last Resort label (Clifford, Dec 11 2026): every driver line that holds a Last Resort van shows "Last Resort" next to the van. */
  await setSt('DII5');
  const lrUi = await page.evaluate(() => {
    const out = { lrRows: [], badTags: [], rowsWithTag: 0 };
    document.querySelectorAll('#va-root tbody tr[data-code]').forEach(tr => {
      const sel = tr.querySelector('select'); if (!sel) return;
      const opt = sel.options[sel.selectedIndex];
      const optLR = !!(sel.value && opt && /Last Resort/.test(opt.textContent));
      const tag = tr.children[3].querySelector('.va-lr');
      if (tag) { out.rowsWithTag++; const vis = tag.getBoundingClientRect().width > 0 && getComputedStyle(tag).display !== 'none'; if (!vis || tag.textContent.trim() !== 'Last Resort') out.badTags.push(tr.dataset.code); }
      if (optLR) out.lrRows.push({ code: tr.dataset.code, tagged: !!tag, pill: /Last Resort/.test(tr.children[5].innerText) });
      if (!optLR && tag) out.badTags.push(tr.dataset.code + ' tagged but not LR');
    });
    out.notes = document.querySelector('#va-root [data-va="notes"]').innerText;
    return out;
  });
  check('Last Resort: every DII5 line holding a Last Resort van shows a visible "Last Resort" label in the Van column (none tagged wrongly)', lrUi.lrRows.every(r => r.tagged) && lrUi.badTags.length === 0, JSON.stringify(lrUi.lrRows) + (lrUi.badTags.length ? ' bad: ' + lrUi.badTags.join(',') : ''));
    /* dispatch override onto a free Last Resort van: the line must still be labeled */
  const pick = await page.evaluate(() => {
    const trs = Array.from(document.querySelectorAll('#va-root tbody tr[data-code]'));
    for (const tr of trs) { const sel = tr.querySelector('select'); if (!sel) continue;
      const cur = sel.options[sel.selectedIndex]; if (sel.value && cur && /Last Resort/.test(cur.textContent)) continue;
      const o = Array.from(sel.options).find(o => o.value && !o.disabled && /Last Resort/.test(o.textContent) && !/now with/.test(o.textContent));
      if (o) return { code: tr.dataset.code, vin: o.value }; }
    return null;
  });
  if (pick) {
    await page.select('#va-root tr[data-code="' + pick.code + '"] select', pick.vin); await sleep(400);
    const ov = await page.evaluate(c => { const tr = document.querySelector('#va-root tr[data-code="' + c + '"]'); const tag = tr.children[3].querySelector('.va-lr'); return { tagged: !!tag && tag.textContent.trim() === 'Last Resort', notes: document.querySelector('#va-root [data-va="notes"]').innerText }; }, pick.code);
    check('Last Resort: dispatch override onto a Last Resort van is labeled "Last Resort" on that line', ov.tagged && /Last Resort van.*set by dispatch/.test(ov.notes), pick.code + ' ' + JSON.stringify(ov).slice(0, 220));
    const after2 = await page.evaluate(() => { let n = 0, bad = 0; document.querySelectorAll('#va-root tbody tr[data-code]').forEach(tr => { const sel = tr.querySelector('select'); if (!sel || !sel.value) return; const o = sel.options[sel.selectedIndex]; if (o && /Last Resort/.test(o.textContent)) { n++; const tag = tr.children[3].querySelector('.va-lr'); if (!tag || tag.textContent.trim() !== 'Last Resort') bad++; } }); return { n, bad }; });
    check('Last Resort: after the override, each line on a Last Resort van carries the label', after2.n > 0 && after2.bad === 0, JSON.stringify(after2));
    await page.screenshot({ path: path.join(D, 'shots/last-resort-DII5.png'), fullPage: true });
    await page.click('#va-root [data-va="reset"]'); await sleep(1300);
  } else check('Last Resort: dispatch override onto a Last Resort van is labeled "Last Resort" on that line', false, 'no free Last Resort van found in DII5 menus');
  check('no page errors', errs.length === 0, errs.join(' | '));
  /* The existing block's own Apps Script calls are blocked by the harness; never print their URLs (they carry its key). */
  check('Van Affinity made only gviz reads of its sheets: its own, Late RTS Data, and (Refresh progress, Dec 13 2026) Late RTS Requests (all mocked)', hits.every(h => /^(TESTVASHEET|1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg|1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk)\//.test(h)) && blocked.filter(u => /docs\.google/.test(u)).length === 0, hits.length + ' gviz reads');
  await browser.close();
  fs.writeFileSync(path.join(D, 'ui-results.json'), JSON.stringify(results, null, 1));
  const f = results.filter(r => !r.ok).length; console.log('\n' + (results.length - f) + ' passed, ' + f + ' failed'); process.exit(f ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
