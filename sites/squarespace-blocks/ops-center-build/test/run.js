// Local test harness. SAMPLE DATA ONLY lives here (never in the delivered file).
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname);
const existing = fs.readFileSync('/workspace/ops-center-backup/operations-center-codeblock.html', 'utf8');
const mine = fs.readFileSync('/workspace/ops-center-build/morning-count-codeblock.html', 'utf8');
const page_html = `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div class="page-section"><div class="content-wrapper"><div class="sqs-row"><div class="sqs-col-12"><div class="sqs-block-code">${existing}</div><div class="sqs-block-code">${mine}</div></div></div></div></div></body></html>`;
const HDR = 'date,update_time_local,update_type,routes,drivers,bud,lead_da,training,van_maintenance,reductions,notes';
function today(tz){ return new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }
const state = { csv: {}, fail: false, hits: [], blocked: [] };
const results = [];
function check(name, ok, extra){ results.push({name, ok:!!ok}); console.log((ok?'PASS':'FAIL')+' - '+name+(extra?' :: '+extra:'')); }
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', req => {
    const u = req.url().split('#')[0];
    if (u === 'http://test.local/') return req.respond({ status: 200, contentType: 'text/html', body: page_html });
    if (u.startsWith('https://docs.google.com/spreadsheets/d/1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs/gviz/')) {
      const sheet = new URL(u).searchParams.get('sheet'); state.hits.push(sheet + '|' + u);
      const cors = { 'access-control-allow-origin': '*' };
      if (state.fail) return req.respond({ status: 500, headers: cors, body: 'x' });
      return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body: state.csv[sheet] || HDR + '\n' });
    }
    if (u.startsWith('http://test.local') || u.startsWith('data:')) return req.continue();
    state.blocked.push(u); req.abort();   // everything else (incl. the existing block's Apps Script calls) is blocked
  });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const vis = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return cs.display !== 'none' && r.width > 0 && r.height > 0; }).catch(() => false);
  const txt = sel => page.$eval(sel, e => e.innerText).catch(() => null);
  const go = async hash => { await page.evaluate(h => { location.hash = h; }, hash); await new Promise(r => setTimeout(r, 700)); };
  const tileLayout = () => page.evaluate(() => {
    const a = document.querySelector('a.mc-tile');
    const b = document.querySelector('.bd-tile.bd-soon');
    const grid = document.querySelector('[data-mc-tools="1"]') || document.querySelector('#brdz-dash [data-view="dept"] .bd-grid');
    if (!a || !b || !grid) return { missing: true };
    const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
    const names = [...grid.children].map(n => (n.querySelector('.bd-name, .mc-name') || n).textContent.replace(/\s+/g, ' ').trim());
    return {
      names,
      hook: grid.getAttribute('data-mc-tools'),
      immediatelyBefore: a.nextElementSibling === b,
      inExistingGrid: a.parentElement === grid,
      sameRow: Math.abs(ar.top - br.top) < 2,
      soonToTheRight: br.left > ar.right - 1,
      sameW: Math.abs(ar.width - br.width) < 2,
      sameH: Math.abs(ar.height - br.height) < 2,
      soonUntouched: b.classList.contains('bd-soon') && /More tools/.test(b.textContent) && /Coming soon/.test(b.textContent),
      launchHidden: (() => { const l = document.querySelector('#mc-root [data-mc="launch"]'); return !l || l.hidden || getComputedStyle(l).display === 'none' || l.getBoundingClientRect().height === 0; })()
    };
  });

  await page.goto('http://test.local/#/', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 800));
  check('home: Morning Count hidden', !(await vis('#mc-root')) && !(await vis('a.mc-tile')));
  await go('#/dispatch');
  check('dispatch: tile visible', await vis('a.mc-tile'));
  check('dispatch: report hidden', !(await vis('#mc-root [data-mc="report"]')));
  let lay = await tileLayout();
  check('dispatch: tile sits in the existing Dispatch grid', lay.inExistingGrid && lay.hook === '1', JSON.stringify(lay));
  check('dispatch: Morning Count is first, More tools immediately to its right', lay.names[0] === 'Morning Route & Shift Count' && lay.names[1] === 'More tools' && lay.immediatelyBefore, JSON.stringify(lay.names));
  check('dispatch: same row, matching size', lay.sameRow && lay.soonToTheRight && lay.sameW && lay.sameH, JSON.stringify(lay));
  check('dispatch: More tools tile is untouched', lay.soonUntouched);
  check('dispatch: fallback launch strip is hidden', lay.launchHidden);
  check('dispatch: "No tools here yet." is hidden once our tile is present', await page.evaluate(() => {
    const lede = document.querySelector('#brdz-dash [data-view="dept"] p.bd-lede');
    if (!lede) return false;
    const r = lede.getBoundingClientRect();
    return lede.hidden || getComputedStyle(lede).display === 'none' || r.height === 0;
  }));
  const svg = await page.$eval('a.mc-tile svg', s => s.outerHTML);
  check('icon is not the old chart icon', !/M3 3v18h18/.test(svg));
  check('icon has clipboard clip, checklist and van wheels', /<rect /.test(svg) && (svg.match(/<circle /g) || []).length >= 2 && /M8 4H6/.test(svg) && /M12 20v-5h5/.test(svg));

  // Companion tiles appended to the old .mc-grid hook are relocated before "More tools"
  await page.evaluate(() => {
    const a = document.createElement('a');
    a.className = 'bd-tile'; a.id = 'fake-dvic-tile'; a.href = '#/dispatch/fake';
    a.innerHTML = '<div class="bd-icon"></div><div><div class="bd-name">DVIC Stand-in</div><div class="bd-desc">hook test</div></div>';
    document.querySelector('#mc-root [data-mc="launch"] .mc-grid').appendChild(a);
  });
  await new Promise(r => setTimeout(r, 400));
  lay = await tileLayout();
  check('companion from .mc-grid lands between Morning Count and More tools', JSON.stringify(lay.names) === JSON.stringify(['Morning Route & Shift Count', 'DVIC Stand-in', 'More tools']), JSON.stringify(lay.names));
  await page.evaluate(() => { const n = document.getElementById('fake-dvic-tile'); if (n) n.remove(); });
  await new Promise(r => setTimeout(r, 200));

  await page.screenshot({ path: OUT + '/shot-dispatch-tile.png', fullPage: true });

  // Re-render safety: station toggle rebuilds the dept innerHTML
  await page.click('#brdz-dash .bd-station[data-station="DII5"]'); await new Promise(r => setTimeout(r, 700));
  lay = await tileLayout();
  check('after DII5 toggle: tile still first, More tools to the right', lay.inExistingGrid && lay.immediatelyBefore && lay.names[0] === 'Morning Route & Shift Count' && lay.names[1] === 'More tools', JSON.stringify(lay.names));
  check('after DII5 toggle: empty-state line still hidden', await page.evaluate(() => {
    const lede = document.querySelector('#brdz-dash [data-view="dept"] p.bd-lede');
    return !!(lede && (lede.hidden || getComputedStyle(lede).display === 'none' || lede.getBoundingClientRect().height === 0));
  }));
  await page.click('#brdz-dash .bd-station[data-station="DII4"]'); await new Promise(r => setTimeout(r, 700));

  await go('#/hr');
  check('HR: "No tools here yet." still visible', await page.evaluate(() => {
    const lede = document.querySelector('#brdz-dash [data-view="dept"] p.bd-lede');
    if (!lede) return false;
    const r = lede.getBoundingClientRect();
    return !lede.hidden && getComputedStyle(lede).display !== 'none' && r.height > 0 && /No tools here yet/.test(lede.textContent);
  }));
  check('HR: Morning Count tile is not in the HR grid', await page.evaluate(() => !document.querySelector('#brdz-dash [data-view="dept"] .bd-grid a.mc-tile')));

  await go('#/planning');
  check('planning: Morning Count hidden', !(await vis('#mc-root')) && !(await vis('a.mc-tile')));
  check('planning: tile was not left in the Planning grid', await page.evaluate(() => !document.querySelector('#brdz-dash [data-view="dept"] .bd-grid a.mc-tile')));
  check('planning: "Pick a tool." lede is left alone', await page.evaluate(() => {
    const lede = document.querySelector('#brdz-dash [data-view="dept"] p.bd-lede');
    if (!lede) return false;
    const r = lede.getBoundingClientRect();
    return !lede.hidden && getComputedStyle(lede).display !== 'none' && r.height > 0 && /Pick a tool/.test(lede.textContent);
  }));

  // --- A. header only -> empty state (DII4 default)
  state.hits = [];
  await go('#/dispatch');
  await page.click('a.mc-tile'); await new Promise(r => setTimeout(r, 900));
  check('tile click goes to #/dispatch/morning-count', (await page.evaluate(() => location.hash)) === '#/dispatch/morning-count');
  check('report visible', await vis('#mc-root [data-mc="report"]'));
  check('existing header toggle still visible', await vis('#brdz-dash .bd-toggle'));
  check('existing dispatch body hidden while report open', !(await vis('#brdz-dash [data-view="dept"]')));
  check('A: empty state text', (await txt('[data-mc="empty"]') || '').startsWith('No count recorded yet for today.'));
  check('A: no cards/timeline', !(await vis('[data-mc="data"]')));
  const body = await page.evaluate(() => document.getElementById('mc-root').innerText);
  check('A: no placeholder/"loading" text', !/loading|\b0\b/i.test(body.replace('Refreshing','')), JSON.stringify(body.slice(0,200)));
  check('A: fetched DII4 sheet', state.hits.some(h => h.startsWith('DII4|')));
  await page.screenshot({ path: OUT + '/shot-empty.png', fullPage: true });

  // --- B. only yesterday's rows -> still empty
  state.csv.DII4 = HDR + '\n2020-01-01,8:30,routes,99,99,9,9,9,9,,SAMPLE old day\n';
  await page.click('[data-mc="refresh"]'); await new Promise(r => setTimeout(r, 700));
  check('B: old-day rows only -> empty state', await vis('[data-mc="empty"]') && !(await vis('[data-mc="data"]')));

  // --- C. sample rows for today (DII4 = CT)
  const d4 = today('America/Chicago'), d5 = today('America/New_York');
  state.csv.DII4 = [HDR,
    `${d4},8:30,routes,101,88,5,6,7,2,,SAMPLE row 1`,
    `${d4},8:35,routes,103,90,5,6,7,2,,SAMPLE row 2`,
    `${d4},8:40,reductions,,,,,,,4,SAMPLE reductions`,
    `${d4},08:40,routes,104,91,6,6,8,3,,"SAMPLE, with comma"`,
    `${d4},8:50,reductions,,,,,,,6,SAMPLE`,
    `3/3/2020,8:45,routes,1,1,1,1,1,1,,SAMPLE other day`].join('\n') + '\n';
  state.csv.DII5 = [HDR, `${d5},8:30,routes,55,44,3,2,1,0,,SAMPLE DII5 row`].join('\n') + '\n';
  await page.click('[data-mc="refresh"]'); await new Promise(r => setTimeout(r, 800));
  check('C: data visible, empty hidden', await vis('[data-mc="data"]') && !(await vis('[data-mc="empty"]')));
  const cards = await page.$$eval('[data-mc="cards"] .mc-card', cs => cs.map(c => [c.querySelector('.k').textContent, c.querySelector('.v').textContent, c.querySelector('.s').textContent]));
  console.log(JSON.stringify(cards));
  const cm = Object.fromEntries(cards.map(c => [c[0], c]));
  check('C: latest routes=104 as of 8:40 AM CT (row sorted by time, not file order)', cm['Routes'][1] === '104' && cm['Routes'][2] === 'as of 8:40 AM CT');
  check('C: latest drivers 91, BUD 6, Lead 6, Training 8, VanMaint 3', cm['Drivers'][1]==='91' && cm['BUD'][1]==='6' && cm['Lead DA'][1]==='6' && cm['Training'][1]==='8' && cm['Van Maintenance'][1]==='3');
  check('C: latest reductions 6 as of 8:50 AM CT', cm['Reductions'][1] === '6' && cm['Reductions'][2] === 'as of 8:50 AM CT');
  const rows = await page.$$eval('[data-mc="rows"] tr', rs => rs.map(r => [...r.children].map(c => c.textContent)));
  check('C: timeline has 5 of today\'s updates (other day excluded), newest first', rows.length === 5 && rows[0][0] === '8:50 AM' && rows[4][0] === '8:30 AM', JSON.stringify(rows.map(r=>r[0])));
  check('C: quoted comma note parsed', rows.some(r => r[9] === 'SAMPLE, with comma'));
  check('C: first row highlighted as latest', await page.$eval('[data-mc="rows"] tr:first-child', e => e.classList.contains('latest')));
  await page.screenshot({ path: OUT + '/shot-data-DII4.png', fullPage: true });

  // --- D. toggle via the existing block's DII5 button
  state.hits = [];
  await page.click('#brdz-dash .bd-station[data-station="DII5"]'); await new Promise(r => setTimeout(r, 900));
  check('D: report title follows toggle to DII5', (await txt('[data-mc="st"]')) === 'DII5');
  check('D: fetched DII5 sheet', state.hits.some(h => h.startsWith('DII5|')));
  const c5 = await page.$$eval('[data-mc="cards"] .mc-card', cs => cs.map(c => [c.querySelector('.k').textContent, c.querySelector('.v').textContent, c.querySelector('.s').textContent]));
  check('D: DII5 numbers shown with ET', c5[0][1] === '55' && c5[0][2] === 'as of 8:30 AM ET', JSON.stringify(c5[0]));
  check('D: DII5 reductions card shows dash, not a number', c5[6][1] === '—');
  await page.screenshot({ path: OUT + '/shot-data-DII5.png', fullPage: true });
  await page.click('#brdz-dash .bd-station[data-station="DII4"]'); await new Promise(r => setTimeout(r, 900));
  check('D: back to DII4', (await txt('[data-mc="st"]')) === 'DII4');

  // --- E. fetch failure
  state.fail = true;
  await page.click('[data-mc="refresh"]'); await new Promise(r => setTimeout(r, 800));
  const st = await txt('[data-mc="status"]');
  check('E: error message, no data/numbers shown', /Could not read/.test(st) && !(await vis('[data-mc="data"]')) && !(await vis('[data-mc="empty"]')), st);
  state.fail = false;
  await page.click('[data-mc="refresh"]'); await new Promise(r => setTimeout(r, 800));
  check('E: recovers on Refresh', await vis('[data-mc="data"]'));
  check('E: refresh button re-enabled', !(await page.$eval('[data-mc="refresh"]', b => b.disabled)));

  // --- F. leave report -> existing page returns intact, tile re-inserted
  await go('#/dispatch');
  check('F: back on dispatch: existing dept page visible again', await vis('#brdz-dash [data-view="dept"]'));
  lay = await tileLayout();
  check('F: tile re-inserted first in the Dispatch grid', lay.inExistingGrid && lay.immediatelyBefore && lay.names[0] === 'Morning Route & Shift Count', JSON.stringify(lay.names));
  check('F: empty-state line hidden again after returning to Dispatch', await page.evaluate(() => {
    const lede = document.querySelector('#brdz-dash [data-view="dept"] p.bd-lede');
    return !!(lede && (lede.hidden || getComputedStyle(lede).display === 'none' || lede.getBoundingClientRect().height === 0));
  }));
  await go('#/');
  check('F: home: existing home visible, Morning Count hidden', await vis('#brdz-dash [data-view="home"]') && !(await vis('#mc-root')) && !(await vis('a.mc-tile')));

  // --- G. mobile
  await page.setViewport({ width: 390, height: 800 });
  await go('#/dispatch');
  lay = await tileLayout();
  check('G: mobile dispatch: tile first, More tools to the right, same row', lay.sameRow && lay.immediatelyBefore && lay.soonToTheRight, JSON.stringify(lay));
  await page.screenshot({ path: OUT + '/shot-dispatch-mobile.png', fullPage: true });
  await go('#/dispatch/morning-count');
  await page.screenshot({ path: OUT + '/shot-mobile.png', fullPage: true });
  check('G: mobile: no horizontal page overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  // --- H. Own toggle + own tile grid when the existing block is absent
  const p2 = await browser.newPage();
  await p2.setRequestInterception(true);
  p2.on('request', req => { const u = req.url().split('#')[0];
    if (u === 'http://test.local/solo') return req.respond({ status: 200, contentType: 'text/html', body: `<!doctype html><body>${mine}</body>` });
    if (u.includes('/gviz/')) return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'text/csv', body: HDR + '\n' });
    req.abort(); });
  await p2.goto('http://test.local/solo#/dispatch', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 6000));
  check('H: standalone dispatch: tile visible in own .mc-grid', await p2.evaluate(() => {
    const a = document.querySelector('a.mc-tile');
    const r = a && a.getBoundingClientRect();
    return !!(a && a.closest('#mc-root .mc-grid') && r.width > 0 && r.height > 0);
  }));
  await p2.evaluate(() => { location.hash = '#/dispatch/morning-count'; });
  await new Promise(r => setTimeout(r, 500));
  check('H: standalone: own toggle shown', await p2.$eval('[data-mc="own"]', e => !e.hidden));
  await p2.click('[data-mc="own"] button[data-st="DII5"]'); await new Promise(r => setTimeout(r, 500));
  check('H: own toggle switches station', (await p2.$eval('[data-mc="st"]', e => e.textContent)) === 'DII5');

  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log('blocked external requests (existing block\'s own calls, all aborted):', [...new Set(state.blocked.map(u => new URL(u).host))].join(', '));
  await browser.close();
  const fails = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  fs.writeFileSync(OUT + '/results.json', JSON.stringify(results, null, 1));
  process.exit(fails ? 1 : 0);
})();
