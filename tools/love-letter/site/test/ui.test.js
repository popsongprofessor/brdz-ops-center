/* Headless Chrome UI test for the Dec 14 2026 automated Love Letter Builder.
   Serves the built single-file pages (review page + production block in the same wrapper) and answers every gviz request locally.
   Live data: real Dec 14 DII5 Late RTS capture (CX309 rescue, ids redacted), real Dec 11 Morning Count / DII4 snapshots, synthetic Reminders + LetterStats. */
'use strict';
const puppeteer = require('/workspace/van-affinity-design/site/test/node_modules/puppeteer-core');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const D = __dirname, SITE = path.join(D, '..'), FX = path.join(D, 'fixtures');
const SAMPLES = process.env.LL_SAMPLES || '/workspace/love-letter-design/samples';
cp.execSync('node build.js', { cwd: SITE });
const E = require('../src/engine.js');
const prefix = fs.readFileSync(path.join(SITE, 'wrapper', 'prefix.html'), 'utf8'), suffix = fs.readFileSync(path.join(SITE, 'wrapper', 'suffix.html'), 'utf8');
const pages = { '/ll-next.html': fs.readFileSync(path.join(SITE, 'love-letter-next.html'), 'utf8'), '/ll-prod.html': fs.readFileSync(path.join(SITE, 'love-letter.html'), 'utf8') };
const T = { DII5: E.opsDayFor('DII5'), DII4: E.opsDayFor('DII4') };
const q = s => '"' + String(s).replace(/"/g, '""') + '"';
const csv = (h, rows) => [h.map(q).join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n');
const MC5 = csv(['date', 'update_time_local', 'update_type', 'routes', 'drivers', 'bud', 'lead_da', 'training', 'van_maintenance', 'reductions', 'notes', 'tx', 'ore'],
  [[T.DII5, '7:30', 'routes', '88', '90', '2', '1', '3', '0', '0', '', '14', '1'], [T.DII5, '8:45', 'routes', '90', '92', '2', '1', '3', '0', '0', '', '15', '2']]);
const MC4 = fs.readFileSync(path.join(FX, 'morning-DII4.csv'), 'utf8').split('2026-12-11').join(T.DII4);
const NXT = JSON.parse(fs.readFileSync(path.join(FX, 'snap-DII5-2026-12-14-cx309-next.json'), 'utf8'));
const snapOf = (st, file, mut) => { const s = JSON.parse(fs.readFileSync(path.join(FX, file), 'utf8')); s.date = T[st]; if (mut) mut(s); const j = JSON.stringify(s), h = Math.ceil(j.length / 2); return [st, T[st], s.mode, new Date(s.pulledAt).toISOString(), 'ok', 2, j.slice(0, h), j.slice(h)]; };
const SH = ['station', 'date', 'mode', 'pulledAt', 'status', 'parts', 'json1', 'json2'];
let staleMode = false, fleetMode = false;
const snapCsv = () => csv(SH, [
  snapOf('DII5', 'snap-DII5-2026-12-11-pre.json', s => { s.pulledAt = Date.now() - 6 * 3600e3; }),
  snapOf('DII5', 'snap-DII5-2026-12-14-cx309-next.json', s => { s.pulledAt = Date.now() - (staleMode ? 60 : 10) * 60e3; if (staleMode) { const r = s.routes.find(x => x.code !== 'CX309' && x.live); r.live.finished = false; } }),
  snapOf('DII4', 'snap-DII4-2026-12-11-pre.json'), snapOf('DII4', 'snap-DII4-2026-12-11-live.json')]);
const REM = csv(['station', 'date', 'compiledat', 'status', 'parts', 'json1'], [['DII5', T.DII5, new Date(Date.now() - 4 * 3600e3).toISOString(), 'ok', '1', JSON.stringify({ station: 'DII5', date: T.DII5, compiledAt: Date.now() - 4 * 3600e3, entries: [
  { route: 'CX1', reasons: [{ kind: 'pickup', stop: 4, count: 2 }, { kind: 'hub', stop: 2 }] }, { route: 'CX2', reasons: [{ kind: 'pickup', stop: 7, count: 1 }, { kind: 'hub', stop: 3 }, { kind: 'hub', stop: 5 }] }] })]]);
const LS = csv(['station', 'date', 'metric', 'value', 'total', 'asOf_iso', 'source', 'note'], [['DII5', T.DII5, 'netradyne_events', '12', '', new Date(Date.now() - 20 * 60e3).toISOString(), 'netradyne-capture', ''], ['DII5', T.DII5, 'post_trip_pct', '97', '74', new Date(Date.now() - 30 * 60e3).toISOString(), 'dvic-late', '72 of 74 vans']]);
const LS_FLEET = csv(['station', 'date', 'metric', 'value', 'total', 'asOf_iso', 'source', 'note'], [['DII5', T.DII5, 'fleet_post_trip', '41', '44', new Date(Date.now() - 10 * 60e3).toISOString(), 'fleet-dashboard', ''], ['DII5', T.DII5, 'netradyne_events', '12', '', new Date(Date.now() - 20 * 60e3).toISOString(), 'netradyne-capture', ''], ['DII5', T.DII5, 'rts_packages', '4', '', new Date(Date.now() - 20 * 60e3).toISOString(), 'rts-capture', '']]);
const LS_MISSING = csv(['station', 'date', 'mode', 'pulledAt'], [['x', 'y', 'z', 'w']]); /* gviz answers a missing tab with the first tab */
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x !== undefined ? ' :: ' + String(x).replace(/\s+/g, ' ').slice(0, 220) : '')); }
const ORIGIN = 'https://ops.test';
(async () => {
  fs.mkdirSync(SAMPLES, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  await browser.defaultBrowserContext().overridePermissions(ORIGIN, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  await page.setRequestInterception(true);
  const hits = [], blocked = [], posts = [];
  page.on('request', req => {
    const u = req.url().split('#')[0], cors = { 'access-control-allow-origin': '*' }, pu = new URL(u);
    if (req.method() !== 'GET') posts.push(req.method() + ' ' + u);
    if (pu.origin === ORIGIN && pages[pu.pathname]) return req.respond({ status: 200, contentType: 'text/html', body: pages[pu.pathname] });
    const m = u.match(/spreadsheets\/d\/([^/]+)\/gviz/);
    if (m) {
      const sheet = pu.searchParams.get('sheet'), tq = pu.searchParams.get('tq') || ''; hits.push(sheet + (/'DII4'/.test(tq) ? '@DII4' : /'DII5'/.test(tq) ? '@DII5' : ''));
      let body = '';
      if (m[1] === '1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs') body = sheet === 'DII5' ? MC5 : sheet === 'DII4' ? MC4 : '';
      if (m[1] === '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg') {
        if (sheet === 'Snapshots') body = snapCsv();
        if (sheet === 'Reminders') body = /'DII4'/.test(tq) ? csv(['station', 'date', 'compiledat', 'status', 'parts', 'json1'], []) : REM;
        if (sheet === 'LetterStats') body = /'DII4'/.test(tq) ? LS_MISSING : fleetMode ? LS_FLEET : LS;
      }
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body });
    }
    if (u === ORIGIN + '/favicon.ico') return req.respond({ status: 204, body: '' });
    if (u.startsWith('data:')) return req.continue();
    blocked.push(u); req.abort();
  });
  const errs = [], cerrs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') cerrs.push(m.text()); });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && !e.hidden && r.width > 0 && r.height > 0; }).catch(() => false);
  const waitLive = () => page.waitForFunction(() => { const r = document.getElementById('ll-root'); return r && r.getAttribute('data-ll-live') === '1' && !/Reading/.test(document.querySelector('[data-ll="status"]').textContent); }, { timeout: 15000 });
  const val = f => page.$eval('[data-ll-f="' + f + '"]', e => e.value).catch(() => null);
  const raw = () => page.$eval('[data-ll="raw"]', e => e.value);
  const txt = sel => page.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
  const kindBtn = async k => { await page.click('[data-ll="kindseg"] button[data-kind="' + k + '"]'); await sleep(300); };
  let nav = 0; const open = async (file, st, hash) => { await page.goto(ORIGIN + file + '?station=' + st + '&v=' + (++nav) + '#' + hash, { waitUntil: 'load' }); await waitLive(); await sleep(300); };

  /* ---- seed a production draft (old override format) before the review page ever opens ---- */
  await page.goto(ORIGIN + '/ll-prod.html?station=DII5#/', { waitUntil: 'load' });
  await page.evaluate((d) => { localStorage.clear(); localStorage.setItem('brdzStation', 'DII5'); localStorage.setItem('brdzLoveLetter:DII5:' + d, JSON.stringify({ v: 1, first: { vals: { vto: '0' }, src: {}, lbl: {}, seen: {} }, last: { vals: { ovOn: '1', ovPickups: '8', ovHub: '5', incidents: 'Van swap at 2 PM' }, src: {}, lbl: {}, seen: {} }, copied: {} })); }, T.DII5);

  /* ================= review page, DII5, 1440 ================= */
  await open('/ll-next.html', 'DII5', '/dispatch/love-letter-next');
  check('review: opens at #/dispatch/love-letter-next with the report visible', await vis('#ll-root [data-ll="report"]'));
  check('review: document title "Love Letter (review)"', (await page.title()) === 'Love Letter (review)', await page.title());
  const rootTxt = await txt('#ll-root [data-ll="report"]');
  check('review: REVIEW badge shown', /REVIEW/.test(rootTxt));
  check('no pace calculator anywhere', !(await page.$('[data-ll-calc]')) && !/pace calculator/i.test(await txt('#ll-root')));
  check('no override checkbox or override text', !/override/i.test(await txt('#ll-root')) && !(await page.$('#ll-root input[type=checkbox][data-ll-f^="ov"]')));
  check('reads all four sources by gviz (MC, Snapshots, Reminders, LetterStats)', ['DII5', 'Snapshots@DII5', 'Reminders@DII5', 'LetterStats@DII5'].every(h => hits.includes(h)), hits.join(','));

  await kindBtn('First');
  check('First: C0 = 15 TX routes and first day training = 2 ORE routes from Morning Count', (await val('c0')) === '15' && (await val('fdt')) === '2', (await val('c0')) + '/' + (await val('fdt')));
  check('First: pickups 2 / HUB 3 from Driver Reminders (stops)', (await val('pickups')) === '2' && (await val('hub')) === '3', (await val('pickups')) + '/' + (await val('hub')));
  check('First: routes 90 from the latest routes row', (await val('routes')) === '90');
  check('First: "Run Last Love Letter logic" hidden on the First letter', !(await vis('[data-ll="runlogic"]')));
  const ages = await txt('[data-ll="ages"]');
  check('data-age row lists Morning Count, Driver Reminders, Late RTS and LetterStats', /Morning Count:/.test(ages) && /Driver Reminders:/.test(ages) && /Late RTS:/.test(ages) && /LetterStats:/.test(ages), ages);
  check('fresh Late RTS read (10 min) -> no stale warning', !(await page.$('[data-ll="stalewarn"]')));
  await page.screenshot({ path: path.join(SAMPLES, 'love-letter-next-first-1440.png'), fullPage: true });

  await kindBtn('Last');
  check('Last: Run logic button visible', await vis('[data-ll="runlogic"]'));
  check('Last: draft imported from production; override 8 / 5 became the totals', (await val('pickups')) === '8' && (await val('hub')) === '5', (await val('pickups')) + '/' + (await val('hub')));
  check('Last: changed totals warn "First letter said"', /First letter said 2/.test(await txt('[data-ll="checks"]')));
  check('Last: "Use First letter value" link offered on a changed total', /Use First letter value/.test(await txt('#ll-root [data-ll="form"]')));
  check('Last: Netradyne 12 and POST DVIC 97 from LetterStats', (await val('ney')) === '12' && (await val('dvic')) === '97');
  const LN = E.liveFromSnapshot(NXT), nPoor = LN.poor.length;
  const afTxt = await txt('[data-ll="autofill"]');
  check('Autofill button shows the candidate count (' + nPoor + ')', afTxt === 'Autofill (' + nPoor + ')', afTxt);
  const c309 = NXT.routes.find(r => r.code === 'CX309'), own = E.shortName(E.ownName(c309)), rescuer = E.shortName(c309.driver.split(' + ')[0]);
  check('CX309 candidate names the own driver, not the rescuer', (await txt('[data-ll="cand"] li[data-code="CX309"]')).includes(own) && !(await txt('[data-ll="cand"] li[data-code="CX309"]')).includes(rescuer));
  await page.click('[data-ll="autofill"]'); await sleep(300);
  const pace = await val('pace');
  check('Autofill writes one line per candidate into POOR PACE', pace && pace.split('\n').filter(Boolean).length === nPoor && pace.includes(own) && !pace.includes(rescuer + ' ('), pace);
  check('Autofill message', /added/.test(await txt('[data-ll="automsg"]')), await txt('[data-ll="automsg"]'));
  await page.click('[data-ll="autofill"]'); await sleep(200);
  check('Autofill twice adds nothing', (await val('pace')) === pace && /^0 added/.test(await txt('[data-ll="automsg"]')));
  const det = E.detectCrew(NXT), detTxt = await txt('[data-ll="detected"]');
  check('crew: "Detected so far" line matches the engine', detTxt.startsWith('Detected so far: ' + det.sweepers.length + ' sweeper' + (det.sweepers.length === 1 ? '' : 's') + ', ' + det.rescues.length + ' rescue'), detTxt);

  /* incidents */
  check('incidents: imported production text shows as one entry', (await page.$$('[data-ll="inclist"] li[data-ll-inc]')).length === 1);
  await page.type('[data-ll="incnew"]', 'Driver A pulled off route'); await page.click('[data-ll="incadd"]'); await sleep(200);
  check('incidents: Add appends and leaves a blank box', (await page.$$('[data-ll="inclist"] li[data-ll-inc]')).length === 2 && (await page.$eval('[data-ll="incnew"]', e => e.value)) === '');
  await page.focus('[data-ll="incnew"]'); await page.keyboard.type('Van 12 flat tire'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.type('Towed'); await page.keyboard.press('Enter'); await sleep(200);
  check('incidents: Enter adds, Shift+Enter keeps a new line, box cleared', (await page.$$('[data-ll="inclist"] li[data-ll-inc]')).length === 3 && (await page.$eval('[data-ll="incnew"]', e => e.value)) === '' && /\nVan 12 flat tire\nTowed\n/.test(await raw()));
  await page.click('[data-ll="inclist"] li[data-ll-inc="1"] [data-ll="incedit-btn"]'); await sleep(150);
  await page.$eval('[data-ll="incedit"]', e => { e.value = 'Driver A pulled off route at 3:10 PM'; }); await page.click('[data-ll="incsave"]'); await sleep(150);
  check('incidents: Edit saves', /Driver A pulled off route at 3:10 PM/.test(await raw()));
  await page.click('[data-ll="inclist"] li[data-ll-inc="0"] [data-ll="incrm"]'); await sleep(150);
  check('incidents: Remove', !/Van swap at 2 PM/.test(await raw()) && (await page.$$('[data-ll="inclist"] li[data-ll-inc]')).length === 2);

  await page.click('[data-ll="runlogic"]');
  await page.waitForFunction(() => !/Re-reading/.test(document.querySelector('[data-ll="logicres"]').textContent), { timeout: 15000 }); await sleep(200);
  const lr = await txt('[data-ll="logicres"]');
  check('Run logic: result line lists what was filled and what is missing (Packages RTS)', (await vis('[data-ll="logicres"]')) && /Packages RTS/.test(lr) && /Missing/.test(lr), lr);
  check('letter: POST DVIC and Netradyne lines', /\n12 Netradyne hits/.test(await raw()) && /\n97% POST DVIC completed/.test(await raw()));
  const pend = await txt('[data-ll="pending"]');
  check('Pending note on the Last letter: Packages RTS and the Fleet dashboard post-trip (fallback labelled) and rescue/pipeline wording', (await vis('[data-ll="pending"]')) && /Pending/.test(pend) && /Fleet dashboard POST DVIC/.test(pend) && /computed DVIR % as a labelled fallback/.test(pend) && !/Netradyne hits: not read/.test(pend) && /Packages RTS: not read yet/.test(pend), pend);
  check('POST DVIC fallback: % 97 filled from the computed row, letter prints the % line', (await val('dvic')) === '97' && /\n97% POST DVIC completed/.test(await raw()));
  check('crew: fixture capture has no package counts -> detected line says counted by stops; package counts unavailable (or pipeline pending)', /counted by stops; package counts unavailable|per-rescuer/.test(await txt('[data-ll="detected"]') + ' ' + await txt('[data-ll="crew"]')), await txt('[data-ll="crew"]'));
  await kindBtn('First');
  check('Pending note hidden on the First letter', !(await vis('[data-ll="pending"]')));
  await kindBtn('Last');
  await page.screenshot({ path: path.join(SAMPLES, 'love-letter-next-last-1440.png'), fullPage: true });

  const keys = await page.evaluate(() => Object.keys(localStorage));
  const prodDraft = await page.evaluate(d => JSON.parse(localStorage.getItem('brdzLoveLetter:DII5:' + d)), T.DII5);
  check('storage: review saves under brdzLoveLetterNext:, the production draft is untouched', keys.includes('brdzLoveLetterNext:DII5:' + T.DII5) && prodDraft.last.vals.ovOn === '1' && !prodDraft.last.vals.pace);

  /* ---- 390px ---- */
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await waitLive(); await sleep(400); await kindBtn('Last');
  const ov = await page.evaluate(() => document.documentElement.scrollWidth);
  check('390px: no horizontal overflow', ov <= 390, ov);
  const v390 = [await vis('[data-ll="runlogic"]'), await vis('[data-ll="autofill"]'), await vis('[data-ll="incadd"]')];
  check('390px: Run logic, Autofill and incident Add reachable', v390.every(Boolean), v390.join(','));
  await page.screenshot({ path: path.join(SAMPLES, 'love-letter-next-last-390.png'), fullPage: true });
  await kindBtn('First');
  await page.screenshot({ path: path.join(SAMPLES, 'love-letter-next-first-390.png'), fullPage: true });
  await page.setViewport({ width: 1440, height: 1000 }); await sleep(800);

  /* ---- Fleet dashboard figure present ---- */
  fleetMode = true;
  await open('/ll-next.html', 'DII5', '/dispatch/love-letter-next'); await kindBtn('Last');
  await page.click('[data-ll="runlogic"]');
  await page.waitForFunction(() => !/Re-reading/.test(document.querySelector('[data-ll="logicres"]').textContent), { timeout: 15000 }); await sleep(250);
  check('Fleet figure: Run logic fills post-trip 41 and pre-trip 44, letter prints "41/44 POST DVIC completed (93%)"', (await val('dvicPost')) === '41' && (await val('dvicPre')) === '44' && /\n41\/44 POST DVIC completed \(93%\)/.test(await raw()));
  const pend2 = await txt('[data-ll="pending"]');
  check('Fleet figure + Netradyne + RTS present: Pending note no longer lists them', !/Fleet dashboard POST DVIC|Netradyne hits: not|Packages RTS: not/.test(pend2), pend2);
  fleetMode = false;

  /* ---- stale Late RTS read ---- */
  staleMode = true;
  await open('/ll-next.html', 'DII5', '/dispatch/love-letter-next');
  await kindBtn('Last');
  check('stale: Late RTS 60 min old with a route on the road -> data-age warning', /60 min ago/.test(await txt('[data-ll="stalewarn"]')), await txt('[data-ll="stalewarn"]'));
  check('stale: also shown in the checks', /60 min ago/.test(await txt('[data-ll="checks"]')));
  staleMode = false;

  /* ---- DII4: LetterStats tab missing, no Reminders compile ---- */
  await open('/ll-next.html', 'DII4', '/dispatch/love-letter-next');
  const a4 = await txt('[data-ll="ages"]');
  check('DII4: LetterStats missing degrades to "tab not available yet (no data yet)"', /LetterStats: tab not available yet \(no data yet\)/.test(a4), a4);
  check('DII4: Central time label', (await txt('[data-ll="tz"]')) === 'Central time');
  await kindBtn('Last');
  check('DII4: Netradyne / POST DVIC stay blank and editable', (await val('ney')) === '' && (await val('dvic')) === '');

  /* ---- production block in the same wrapper ---- */
  await open('/ll-prod.html', 'DII5', '/dispatch/love-letter');
  check('production page title is the live wrapper title (unchanged)', (await page.title()) === 'Big Red Operations Center', await page.title());
  check('production: opens at #/dispatch/love-letter, no REVIEW badge, no override, no calculator', (await vis('#ll-root [data-ll="report"]')) && !/REVIEW/.test(await txt('#ll-root [data-ll="report"]')) && !/override|pace calculator/i.test(await txt('#ll-root')));
  await kindBtn('Last');
  check('production: old override draft migrated in place (8 / 5)', (await val('pickups')) === '8' && (await val('hub')) === '5');
  await page.goto(ORIGIN + '/ll-prod.html?station=DII5&v=' + (++nav) + '#/dispatch/love-letter-next', { waitUntil: 'load' }); await sleep(1200);
  check('production block does not answer the review route', !(await vis('#ll-root [data-ll="report"]')));

  check('console clean: no page errors or console errors', !errs.length && !cerrs.length, errs.concat(cerrs).join(' | '));
  check('no POST / non-GET requests and nothing outside the gviz sheets', !posts.length && !blocked.length, posts.concat(blocked).join(' | '));
  await browser.close();
  const fail = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - fail) + '/' + results.length + ' UI tests passed');
  fs.writeFileSync(path.join(D, 'ui-results.json'), JSON.stringify(results, null, 1));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
