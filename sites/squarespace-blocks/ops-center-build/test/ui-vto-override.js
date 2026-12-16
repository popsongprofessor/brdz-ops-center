/* VTO override + card layout test (Dec 14 2026). puppeteer; run from /workspace/ops-center-build/test. All network mocked/aborted. */
const puppeteer = require('puppeteer-core'), fs = require('fs');
const block = fs.readFileSync('/workspace/ops-center-build/vto-codeblock.html', 'utf8');
const OUT = '/workspace/vto-tool-design/site/test/shots-override'; fs.mkdirSync(OUT, { recursive: true });
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const MC = 'date,update_time_local,update_type,routes,drivers,bud,lead_da,training,van_maintenance,reductions,notes\n' + day + ',8:45 AM,routes,93,108,0,3,0,1,,\n' + day + ',9:00 AM,reductions,,,,,,,8:59 ET – Snow Tier 1 advisory; Amazon says route length already reduced,\n';
let posted = null, results = [], blockedHosts = new Set();
const check = (n, ok, x) => { results.push(ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x !== undefined ? ' :: ' + x : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MODEL = '@everyone We have 13 VTO spots and 2 BUD spots available today at DII4.\n\nReply VTO or BUD. Spots go in the order replies come in. Drivers still in nursery routes, drivers under 30 routes, and drivers who had VTO in the last 7 days get lower priority.\n\nVTO is never guaranteed until a dispatcher confirms it. If you need to call out, call out. Do not wait on VTO.\n- BRDZ Dispatch';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.setViewport({ width: 1100, height: 900 }); await page.setRequestInterception(true);
  page.on('request', req => { const u = req.url();
    if (u.startsWith('https://box.local/')) return req.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width"></head><body><div id="brdz-dash" data-station="DII4"></div>' + block + '</body></html>' });
    if (u.includes('/formResponse')) { posted = req.postData(); return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '' }); }
    if (u.includes('1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs/gviz')) return req.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'text/csv', body: MC });
    try { blockedHosts.add(new URL(u).host); } catch (e) {}
    return req.abort(); });
  const val = sel => page.$eval(sel, n => n.value);
  const txt = sel => page.$eval(sel, n => n.innerText);
  const hid = sel => page.$eval(sel, n => n.hidden);
  const typeIn = async (sel, v) => { await page.click(sel, { clickCount: 3 }); if (v === '') await page.keyboard.press('Backspace'); else await page.keyboard.type(v); await sleep(150); };
  const cards = () => page.$$eval('[data-mc="cards"] .mc-card', ns => { const g = ns[0].parentNode.getBoundingClientRect(); return ns.map(n => { const r = n.getBoundingClientRect(); return { k: n.querySelector('.k').textContent, txt: n.classList.contains('txt'), x: Math.round(r.x - g.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }); });

  await page.goto('https://box.local/#/dispatch/vto'); await sleep(1500);
  check('default: field shows the calculated 13, no override shown', (await val('[data-mc="vtospots"]')) === '13' && (await hid('[data-mc="ovrtag"]')) && (await hid('[data-mc="vreset"]')), await val('[data-mc="vtospots"]'));
  check('announcement matches Clifford\'s model exactly (13 VTO, 2 BUD, DII4)', (await val('[data-mc="ann"]')) === MODEL, JSON.stringify(await val('[data-mc="ann"]')));
  for (const w of [1000, 1100, 1280, 1440]) {
    await page.setViewport({ width: w, height: 900 }); await sleep(300);
    const c = await cards(), red = c.find(x => x.k === 'Reductions'), num = c.filter(x => !x.txt), rows = new Set(c.map(x => x.y));
    const hs = new Set(num.map(x => x.h));
    check('cards @' + w + 'px: Reductions is a 2-wide text card, number cards within 8px in height, 2 rows', red.txt && Math.abs(red.w - (2 * num[0].w + 14)) <= 2 && Math.max(...hs) - Math.min(...hs) <= 8 && rows.size === 2 && red.h <= num[0].h + 30, JSON.stringify(c.map(x => x.k + ':' + x.w + 'x' + x.h + '@' + x.x + ',' + x.y)));
  }
  await page.setViewport({ width: 1100, height: 900 }); await sleep(300);

  await typeIn('[data-mc="vtospots"]', '6');
  let ann = await val('[data-mc="ann"]');
  check('editing the field to 6 changes the announcement', /We have 6 VTO spots and 2 BUD spots/.test(ann) && ann === MODEL.replace('13 VTO', '6 VTO'), ann.split('\n')[0]);
  check('override is shown: "Override (calculated 13)" + "Use calculated"', !(await hid('[data-mc="ovrtag"]')) && (await txt('[data-mc="ovrtag"]')) === 'Override (calculated 13)' && !(await hid('[data-mc="vreset"]')) && /Awarding 6 VTO spots \(manual override; calculated 13\)/.test(await txt('[data-mc="calc"]')), await txt('[data-mc="ovrtag"]'));
  await page.screenshot({ path: OUT + '/vto-override-desktop-1100.png', fullPage: true });
  await page.click('[data-mc="sweep"]', { clickCount: 3 }); await page.keyboard.type('2'); await sleep(150);
  check('override stays when the calculation changes (2 sweepers -> calculated 11, still awarding 6)', (await val('[data-mc="vtospots"]')) === '6' && (await txt('[data-mc="ovrtag"]')) === 'Override (calculated 11)' && /We have 6 VTO spots/.test(await val('[data-mc="ann"]')), await txt('[data-mc="ovrtag"]'));
  await typeIn('[data-mc="sweep"]', '0');
  await page.reload(); await sleep(1500);
  check('override kept after reload (same station + day)', (await val('[data-mc="vtospots"]')) === '6' && (await txt('[data-mc="ovrtag"]')) === 'Override (calculated 13)', await val('[data-mc="vtospots"]'));
  posted = null; await page.click('[data-mc="process"]'); await sleep(800);
  let p = new URLSearchParams(posted || '');
  check('Process request carries the override (vto=6;bud=2)', p.get('entry.899486395') === 'vto=6;bud=2' && p.get('entry.1652042874') === 'vto', posted);

  await page.evaluate(() => document.getElementById('brdz-dash').setAttribute('data-station', 'DII5')); await sleep(1500);
  check('station change clears the override (DII5 shows its own calculated value)', (await hid('[data-mc="ovrtag"]')) && (await page.$eval('[data-mc="st"]', n => n.textContent)) === 'DII5' && (await val('[data-mc="vtospots"]')) !== '6', (await val('[data-mc="vtospots"]')));
  await page.evaluate(() => document.getElementById('brdz-dash').setAttribute('data-station', 'DII4')); await sleep(1500);
  check('back on DII4: its saved override (6) returns', (await val('[data-mc="vtospots"]')) === '6' && !(await hid('[data-mc="ovrtag"]')), await val('[data-mc="vtospots"]'));

  await page.click('[data-mc="vreset"]'); await sleep(150);
  check('reset restores the calculated 13 and the announcement', (await val('[data-mc="vtospots"]')) === '13' && (await hid('[data-mc="ovrtag"]')) && (await hid('[data-mc="vreset"]')) && (await val('[data-mc="ann"]')) === MODEL, await val('[data-mc="vtospots"]'));
  posted = null; await page.click('[data-mc="process"]'); await sleep(800);
  p = new URLSearchParams(posted || '');
  check('after reset, Process sends the calculated vto=13;bud=2', p.get('entry.899486395') === 'vto=13;bud=2', posted);
  await typeIn('[data-mc="vtospots"]', '13');
  check('typing the calculated number is not an override', await hid('[data-mc="ovrtag"]'));
  await typeIn('[data-mc="vtospots"]', '0');
  check('override to 0 is allowed (no VTO offered)', (await txt('[data-mc="ovrtag"]')) === 'Override (calculated 13)' && /We have 2 BUD spots available/.test(await val('[data-mc="ann"]')) && /Reply BUD\./.test(await val('[data-mc="ann"]')), (await val('[data-mc="ann"]')).split('\n')[0]);
  await typeIn('[data-mc="vtospots"]', '');
  check('clearing the field goes back to calculated', (await hid('[data-mc="ovrtag"]')) && /13 VTO spots/.test(await val('[data-mc="ann"]')));
  await page.evaluate(() => { const el = document.querySelector('[data-mc="vtospots"]'); el.blur(); });

  await page.setViewport({ width: 390, height: 844 }); await sleep(400);
  const m = await cards(), mred = m.find(x => x.k === 'Reductions'), mw = m[0].parentNode ? 0 : 0;
  const gw = await page.$eval('[data-mc="cards"]', n => Math.round(n.getBoundingClientRect().width));
  check('mobile 390px: number cards in 2 columns, Reductions full width', Math.abs(m[0].w * 2 + 14 - gw) <= 2 && Math.abs(mred.w - gw) <= 2 && mred.y > m[5].y, JSON.stringify(m.map(x => x.k + ':' + x.w + 'x' + x.h)));
  await typeIn('[data-mc="vtospots"]', '6');
  check('mobile: override works too', (await txt('[data-mc="ovrtag"]')) === 'Override (calculated 13)' && /We have 6 VTO spots/.test(await val('[data-mc="ann"]')));
  check('mobile: no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await page.screenshot({ path: OUT + '/vto-override-mobile-390.png', fullPage: true });
  check('no page errors', !errs.length, errs.join(' | '));
  console.log('aborted external hosts:', [...blockedHosts].join(', ') || 'none');
  await browser.close(); console.log(results.filter(Boolean).length + '/' + results.length + ' passed'); process.exit(results.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
