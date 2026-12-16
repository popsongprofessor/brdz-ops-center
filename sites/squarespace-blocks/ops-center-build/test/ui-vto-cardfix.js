/* VTO page UI test (puppeteer; run from /workspace/ops-center-build/test so puppeteer-core resolves). All network mocked; nothing leaves the box. */
const puppeteer = require('puppeteer-core'), fs = require('fs');
const block = fs.readFileSync('/workspace/ops-center-build/vto-codeblock.html', 'utf8');
const OUT = '/workspace/vto-tool-design/site/test/shots-cardfix'; fs.mkdirSync(OUT, { recursive: true });
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const MC = 'date,update_time_local,update_type,routes,drivers,bud,lead_da,training,van_maintenance,reductions,notes\n' + day + ',8:45 AM,routes,93,108,0,3,0,1,,\n' + day + ',9:00 AM,reductions,,,,,,,8:59 ET – Snow Tier 1 advisory; Amazon says route length already reduced,\n';
let posted = null, results = [];
const check = (n, ok, x) => { results.push(ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); };
const RES = { v: 1, station: 'DII4', date: day, requestId: 'X', spots: { vto: 3, bud: 2 }, announcement: { author: 'Robert White', time: '9:45:01 AM', text: '' }, closed: { author: 'Robert White', time: '9:46:00 AM' },
  vto: [{ rank: 1, rec: 'Give VTO', name: 'Kyle Higbee', discord: 'Kyle', time: '9:45:05 AM', tier: 1, tierName: 'Eligible', why: [], notes: [] }, { rank: 2, rec: 'Waitlist', name: 'Ana Nurse', discord: 'Ana', time: '9:45:02 AM', tier: 4, tierName: 'Nursery', why: ['Nursery: last route CX9 Dec 13 (Nursery Route Level 1)'], notes: [] }],
  bud: [{ rank: 1, rec: 'Give BUD', name: 'Noah Guardiola', discord: 'Noahmpg', time: '9:45:03 AM', tier: 1, tierName: 'Eligible', why: [], notes: [] }], unmatched: [{ discord: 'father', asks: ['VTO'], time: '9:45:09 AM', reason: 'no Cortex driver with this name is scheduled today' }], sources: {} };
const csv = rows => rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.setViewport({ width: 1280, height: 900 }); await page.setRequestInterception(true);
  page.on('request', req => { const u = req.url();
    if (u.startsWith('https://box.local/')) return req.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div id="brdz-dash" data-station="DII4"></div>' + block + '</body></html>' });
    if (u.includes('/formResponse')) { posted = req.postData(); return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '' }); }
    if (u.includes('1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs/gviz')) return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'text/csv', body: MC });
    if (u.includes('1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg/gviz')) { const id = posted ? decodeURIComponent((/entry\.1354800079=([^&]+)/.exec(posted) || [])[1] || '') : 'none';
      const body = /sheet=RequestStatus/.test(u) ? csv([['request_id', 'type', 'station', 'date', 'status', 'status_at_iso', 'detail'], [id, 'vto', 'DII4', day, 'done', '', 'ok']])
        : csv([['request_id', 'station', 'date', 'builtAt', 'status', 'parts', 'json1', 'json2', 'json3', 'json4'], [id, 'DII4', day, '', 'done', '1', JSON.stringify(RES), '', '', '']]);
      return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'text/csv', body }); }
    return req.abort(); });
  await page.goto('https://box.local/#/dispatch/vto'); await new Promise(r => setTimeout(r, 1500));
  const calc = await page.$eval('[data-mc="calc"]', n => n.innerText);
  check('calc DII4: 49 drivers, 37 routes, 2 BUD wanted -> 10 VTO, 2 BUD', /^10 VTO spots · 2 BUD/.test(calc), calc.split('\n')[0]);
  await page.click('[data-mc="sweep"]', { clickCount: 3 }); await page.keyboard.type('3');
  const calc2 = await page.$eval('[data-mc="calc"]', n => n.innerText);
  check('sweepers added to routes: 3 sweepers -> 7 VTO', /^7 VTO spots/.test(calc2), calc2.split('\n')[1]);
  const ann = await page.$eval('[data-mc="ann"]', n => n.value);
  check('announcement follows the numbers', /7 VTO spots and 2 BUD spots/.test(ann));
  check('no driver names in the counts view', !/Higbee|Guardiola/.test(await page.$eval('#mc-root', n => n.innerText)));
  await page.click('[data-mc="process"]'); await new Promise(r => setTimeout(r, 800));
  const p = new URLSearchParams(posted || '');
  check('Process files type=vto with the spots', p.get('entry.1652042874') === 'vto' && p.get('entry.491494939') === 'DII4' && p.get('entry.899486395') === 'vto=7;bud=2' && p.get('entry.1068644355') === 'vto-page', posted);
  await page.waitForFunction(() => !document.querySelector('[data-mc="results"]').hidden, { timeout: 30000 });
  const rt = await page.$eval('[data-mc="results"]', n => n.innerText);
  check('results show VTO, BUD and unmatched tables', /VTO requests[\s\S]*Give VTO[\s\S]*Kyle Higbee[\s\S]*BUD requests[\s\S]*Noah Guardiola[\s\S]*Not matched[\s\S]*father/.test(rt));
  await page.screenshot({ path: OUT + '/vto-desktop.png', fullPage: true });
  await page.goto('https://box.local/#/dispatch/morning-count'); await new Promise(r => setTimeout(r, 1200));
  check('old #/dispatch/morning-count link still opens the report', await page.$eval('[data-mc="report"]', n => !n.hidden));
  await page.setViewport({ width: 390, height: 844 }); await new Promise(r => setTimeout(r, 500));
  check('mobile: no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await page.screenshot({ path: OUT + '/vto-mobile.png', fullPage: true });
  check('no page errors', !errs.length, errs.join(' | '));
  await browser.close(); console.log(results.filter(Boolean).length + '/' + results.length + ' passed'); process.exit(results.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
