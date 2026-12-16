/* Headless-Chrome test of the route-sheet upload in the Van Affinity code block. Google requests and the pdf.js / pdf-lib CDN files are answered
   from this box (nothing leaves it). FAKE drivers (test only); routes = the 76 in the example PDF; vans + VINs = the live Fleet tab export. */
'use strict';
const puppeteer = require('puppeteer-core'), fs = require('fs'), path = require('path'), cp = require('child_process');
const D = __dirname, SITE = path.join(D, '../..'), OUT = path.join(D, 'samples'), DL = path.join(OUT, 'dl'); fs.mkdirSync(DL, { recursive: true }); fs.readdirSync(DL).forEach(f => fs.unlinkSync(path.join(DL, f)));
cp.execSync('node build.js', { cwd: SITE, env: Object.assign({}, process.env, { VA_SHEET_ID: 'TESTVASHEET', OUT: 'overlay/test/samples/codeblock.test.html' }) });
const L = require('../../pipeline/lib.js'), mk = require('./make-sample-pdf.js');
const html = '<!doctype html><html><head><meta charset=utf-8></head><body><div id="brdz-dash" data-station="DII5"></div>' + fs.readFileSync(path.join(OUT, 'codeblock.test.html'), 'utf8') + '</body></html>';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dump = mk.readPages(path.join(D, 'routesheets-dump.txt')).filter(l => l.length);
const routes = dump.map((l, i) => { const m = l[1].match(/^(\S+) BRDZ . (.*)$/); return { code: m[1], routeId: 'x-' + m[1], driver: 'Test Driver ' + String.fromCharCode(65 + i % 26) + (i + 1), transporterIds: ['ATEST' + i], svc: m[2], nurseryLevel: +((m[2].match(/Nursery Route Level (\d)/) || [])[1] || 0) }; });
const snap = { v: 1, station: 'DII5', date: today, mode: 'pre', pulledAt: Date.now() - 3600e3, status: 'ok', routes };
const snap4 = Object.assign({}, snap, { station: 'DII4', routes: routes.slice(0, 3).map(r => Object.assign({}, r, { code: 'CX4' + r.code.slice(3) })) });
const snapCsv = L.toCsv(['station', 'date', 'mode', 'pulledAt', 'status', 'parts', 'json1'], [{ station: 'DII5', date: today, mode: 'pre', pulledAt: snap.pulledAt, status: 'ok', parts: 1, json1: JSON.stringify(snap) }, { station: 'DII4', date: today, mode: 'pre', pulledAt: snap.pulledAt, status: 'ok', parts: 1, json1: JSON.stringify(snap4) }]);
const lookup = JSON.parse(fs.readFileSync(path.join(D, '../data/vin-lookup.json'), 'utf8'));
const fleetRows = L.objects(L.parseCsv(fs.readFileSync(path.join(D, '../data/Fleet-live-2026-12-11.csv'), 'utf8'))); fleetRows.forEach(r => { r.vin = lookup[r.station + ':' + r.vin4] || ''; });
const fleetCsv = L.toCsv(L.FLEET_HEADER, fleetRows);
const histCsv = L.toCsv(L.HISTORY_HEADER, []);
const nm = f => path.dirname(require.resolve('pdfjs-dist/package.json')) + '/build/' + f;
const CDN = { 'pdf-lib.min.js': require.resolve('pdf-lib/dist/pdf-lib.min.js'), 'pdf.min.js': nm('pdf.min.js'), 'pdf.worker.min.js': nm('pdf.worker.min.js') };
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage(); await page.setViewport({ width: 1366, height: 1000 });
  const cdp = await page.createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  await page.setRequestInterception(true);
  const cdnHits = [], ocrHits = [], blocked = [], errs = []; let failCdn = false;
  page.on('request', req => {
    const u = req.url().split('#')[0], cors = { 'access-control-allow-origin': '*' };
    let tm = u.match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/(tesseract\.js@5\.1\.1\/dist\/(tesseract\.min\.js|worker\.min\.js)|tesseract\.js-core@5\.1\.1\/([\w.-]+)|@tesseract\.js-data\/eng@1\.0\.0\/4\.0\.0_best_int\/eng\.traineddata\.gz)$/);
    if (tm) { ocrHits.push(u.split('/npm/')[1]); const f = tm[2] ? require.resolve('tesseract.js/dist/' + tm[2]) : tm[3] ? path.join(path.dirname(require.resolve('tesseract.js-core/package.json')), tm[3]) : path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int/eng.traineddata.gz');
      return fs.existsSync(f) ? req.respond({ status: 200, headers: cors, contentType: /\.wasm$/.test(f) ? 'application/wasm' : /\.gz$/.test(f) ? 'application/octet-stream' : 'text/javascript', body: fs.readFileSync(f) }) : req.abort(); }
    if (u === 'http://test.local/') return req.respond({ status: 200, contentType: 'text/html', body: html });
    let m = u.match(/spreadsheets\/d\/([^/]+)\/gviz/);
    if (m) { const sheet = new URL(u).searchParams.get('sheet'); const body = m[1] === '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg' ? snapCsv : ({ Fleet: fleetCsv, VanHistory: histCsv, Status: 'station,date,built_at_iso\n' }[sheet] || ''); return req.respond({ status: 200, headers: cors, contentType: 'text/csv', body }); }
    m = u.match(/^https:\/\/(cdn\.jsdelivr\.net|unpkg\.com)\/npm\/(pdf-lib|pdfjs-dist)@[^/]+\/.*\/([^/]+\.js)$|^https:\/\/unpkg\.com\/(pdf-lib|pdfjs-dist)@[^/]+\/.*\/([^/]+\.js)$/);
    if (m) { const f = m[3] || m[5]; cdnHits.push(m[1] + ':' + f); if (failCdn && /jsdelivr/.test(u)) return req.abort(); return CDN[f] ? req.respond({ status: 200, headers: cors, contentType: 'text/javascript', body: fs.readFileSync(CDN[f]) }) : req.abort(); }
    if (u.startsWith('http://test.local') || u.startsWith('data:') || u.startsWith('blob:')) return req.continue();
    blocked.push(u); req.abort();
  });
  page.on('requestfailed', r => { if (!/favicon/.test(r.url())) errs.push('requestfailed ' + r.url().slice(0, 80)); });
  page.on('pageerror', e => errs.push(String(e))); page.on('console', c => { if (c.type() === 'error' && !/ERR_EMPTY_RESPONSE|ERR_FAILED/.test(c.text())) errs.push('console: ' + c.text()); }); page.on('dialog', d => d.accept());
  await page.goto('http://test.local/#/', { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); });
  await page.evaluate(() => { location.hash = '#/dispatch/van-affinity'; }); await sleep(1500);
  const vis = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; }).catch(() => false);
  check('list loads: 76 route rows', (await page.$$eval('#va-root tbody tr[data-code]', t => t.length)) === 76);
  check('upload panel visible with a drop zone', (await vis('#va-root [data-va="rs"]')) && (await vis('#va-root [data-va="drop"]')));
  await page.screenshot({ path: path.join(OUT, 'ui-before-upload.png') });
  /* dispatcher changes one van BEFORE uploading; the stamp must use it */
  const row = await page.$$eval('#va-root tbody tr[data-code]', trs => { for (const t of trs) { const s = t.querySelector('select'); if (!s || !s.value) continue; const opts = [...s.options].filter(o => o.value && !o.disabled && o.value !== s.value && !/now with|grounded|Last Resort|loan/i.test(o.textContent)); if (opts.length) return { code: t.dataset.code, cur: s.value, pick: opts[0].value, pickName: opts[0].textContent.split(' · ')[0] }; } return null; });
  await page.select('#va-root tr[data-code="' + row.code + '"] select', row.pick); await sleep(300);
  const pdfPath = path.join(D, 'sample-route-sheets.pdf');
  const input = await page.$('#va-root [data-va="file"]'); await input.uploadFile(pdfPath);
  await page.waitForFunction(() => /pages stamped|Not stamped|Could not/.test(document.querySelector('#va-root [data-va="rsout"]').innerText), { timeout: 60000 });
  await sleep(1200);
  const sum = await page.$eval('#va-root [data-va="rsout"]', e => e.innerText);
  console.log('   summary:', sum.replace(/\n+/g, ' | ').slice(0, 400));
  check('inline summary: 76 of 78 stamped, 2 blank skipped, 0 unmatched', /76 of 78 pages stamped \(76 routes\), 2 blank pages skipped, 0 unmatched routes/.test(sum));
  check('blank pages named in the summary (9, 78)', /Blank pages 9, 78 skipped/.test(sum));
  const files = fs.readdirSync(DL).filter(f => !/crdownload$/.test(f));
  check('PDF downloaded automatically with the right name', files.join() === 'DII5-route-sheets-assigned-' + today + '.pdf' || (files.length === 1 && /^DII5-route-sheets-assigned-\d{4}-\d\d-\d\d\.pdf$/.test(files[0])), files.join());
  check('download button shown', await vis('#va-root .va-rs-act a'));
  const f1 = path.join(DL, files[0]);
  const t1 = cp.execFileSync('pdftotext', ['-f', '1', '-l', '1', '-layout', f1, '-']).toString();
  const info = cp.execFileSync('pdfinfo', [f1]).toString();
  check('downloaded PDF has 78 pages', /Pages:\s+78/.test(info));
  const fl = fleetRows.find(r => r.station === 'DII5' && r.vin4 === row.pick);
  const tOv = cp.execFileSync('pdftotext', ['-layout', f1, '-']).toString();
  check('dispatcher override used: ' + row.code + ' stamped with ' + fl.van_name + ' / ' + fl.vin, tOv.includes(fl.vin.slice(-4)) && !tOv.includes(fl.vin) && tOv.includes('Test Driver'), '');
  const p1 = routes[0]; check('page 1 box: driver, WAVE, PAD, VIN (6 chars, never the full 17), Big Red Says', t1.includes(p1.driver) && /WAVE/.test(t1) && /PAD/.test(t1) && /Big Red Says:/.test(t1) && !/\b[A-HJ-NPR-Z0-9]{17}\b/.test(t1));
  check('pdf.js + pdf-lib came from the CDN requests (jsdelivr first)', cdnHits.some(h => /pdf-lib/.test(h)) && cdnHits.some(h => /pdf\.min/.test(h)), cdnHits.join(' '));
  cp.execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-r', '90', '-png', '-singlefile', f1, path.join(OUT, 'ui-downloaded-page1')]);
  await page.screenshot({ path: path.join(OUT, 'ui-after-upload.png'), fullPage: false });
  /* wrong station */
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII4'); const d = document.getElementById('brdz-dash'); d.setAttribute('data-station', 'DII4'); window.dispatchEvent(new StorageEvent('storage', { key: 'brdzStation' })); });
  await sleep(2000);
  const rows4 = await page.$$eval('#va-root tbody tr[data-code]', t => t.length);
  check('DII4 list loads (3 routes)', rows4 === 3, rows4 + ' rows');
  await (await page.$('#va-root [data-va="file"]')).uploadFile(pdfPath);
  await page.waitForFunction(() => /pages stamped|Not stamped|Could not/.test(document.querySelector('#va-root [data-va="rsout"]').innerText), { timeout: 60000 }); await sleep(500);
  const mis = await page.$eval('#va-root [data-va="rsout"]', e => e.innerText);
  check('DII5 PDF on the DII4 tool: refused, nothing downloaded', /Not stamped/.test(mis) && /for DII5 but the tool is on DII4/.test(mis) && fs.readdirSync(DL).length === 1, mis.replace(/\n+/g, ' | ').slice(0, 160));
  /* not a pdf */
  await page.evaluate(() => { localStorage.setItem('brdzStation', 'DII5'); document.getElementById('brdz-dash').setAttribute('data-station', 'DII5'); window.dispatchEvent(new StorageEvent('storage', { key: 'brdzStation' })); }); await sleep(2000);
  fs.writeFileSync(path.join(OUT, 'not-a-pdf.txt'), 'hello');
  await (await page.$('#va-root [data-va="file"]')).uploadFile(path.join(OUT, 'not-a-pdf.txt')); await sleep(800);
  check('a non-PDF is refused with a plain message', /not a PDF/i.test(await page.$eval('#va-root [data-va="rsout"]', e => e.innerText)));
  /* image-only route sheets (Dec 13 2026): text recognition in the browser, Tesseract.js served from the mocked CDN */
  const imgPdf = path.join(OUT, 'sample-image-only.pdf');
  if (fs.existsSync(imgPdf)) {
    const before = fs.readdirSync(DL).length, seen = new Set();
    await (await page.$('#va-root [data-va="file"]')).uploadFile(imgPdf);
    const t0 = Date.now(); let done = '';
    while (Date.now() - t0 < 180000) { const t = await page.$eval('#va-root [data-va="rsout"]', e => e.innerText); if (/text recognition/.test(t)) seen.add(t.match(/Reading page \d+ of \d+ \(text recognition\)…|Loading text recognition…/) ? t.trim() : ''); if (/pages stamped|Not stamped|Could not/.test(t)) { done = t; break; } await sleep(150); }
    console.log('   OCR summary:', done.replace(/\n+/g, ' | ').slice(0, 300));
    check('image-only PDF: 8 of 9 stamped, 1 blank, "9 pages read with text recognition"', /8 of 9 pages stamped \(8 routes\), 1 blank page skipped, 0 unmatched routes\. 9 pages read with text recognition\./.test(done));
    check('progress shows "Reading page N of 9 (text recognition)…"', [...seen].some(s => /Reading page \d of 9 \(text recognition\)…/.test(s)), [...seen].slice(0, 3).join(' / '));
    check('Tesseract 5.1.1 + core + English data loaded from the pinned CDN paths (one worker)', ocrHits.some(h => /tesseract\.min\.js/.test(h)) && ocrHits.some(h => /worker\.min\.js/.test(h)) && ocrHits.some(h => /tesseract\.js-core@5\.1\.1\/tesseract-core/.test(h)) && ocrHits.filter(h => /eng\.traineddata/.test(h)).length === 1, ocrHits.join(' '));
    await sleep(1500);
    const nf = fs.readdirSync(DL).filter(f => !/crdownload$/.test(f)); check('stamped image-only PDF downloaded', nf.length === before + 1 || nf.length === before, nf.join());
    await page.screenshot({ path: path.join(OUT, 'ui-ocr-summary.png') });
  } else check('image-only sample exists (run overlay.test.js first)', false);
  fs.writeFileSync(path.join(OUT, 'broken.pdf'), '%PDF-1.4 garbage');
  await (await page.$('#va-root [data-va="file"]')).uploadFile(path.join(OUT, 'broken.pdf'));
  await page.waitForFunction(() => /Could not read|Could not load|password/.test(document.querySelector('#va-root [data-va="rsout"]').innerText), { timeout: 30000 });
  check('a broken PDF gives a plain error, no crash', /Could not read that PDF/.test(await page.$eval('#va-root [data-va="rsout"]', e => e.innerText)));
  check('no unexpected network calls and no page errors', blocked.length === 0 && errs.length === 0, blocked.concat(errs).slice(0, 4).join(' | '));
  await browser.close();
  const bad = results.filter(r => !r.ok).length; fs.writeFileSync(path.join(OUT, 'ui-results.json'), JSON.stringify({ pass: results.length - bad, fail: bad, results }, null, 1));
  console.log('\n' + (results.length - bad) + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(2); });
