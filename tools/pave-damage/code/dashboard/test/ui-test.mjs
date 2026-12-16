// Headless-Chrome check of the PAVE Damage Code Block, next to the REAL live main Ops Center block (12/8 backup, in memory only)
// and the Vehicle Flags block. The backend is the REAL PaveDamage.gs running in a Node VM with a mock spreadsheet (exposed to the
// page as window.__gas). Network: reports.paveapi.com is served from the two local sample PDFs (other keys 404), the pdf.js /
// SheetJS CDN files from local copies; every other request is aborted. Nothing leaves the box.
// Run: node dashboard/test/ui-test.mjs   (puppeteer-core from /workspace/ops-center-build/test/node_modules)
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { makeEnv } from '../../test/gas-env.mjs';
const require = createRequire(import.meta.url);
const PPT = ['/workspace/ops-center-build/test/node_modules/puppeteer-core', '/workspace/hr-term-dropdown/node_modules/puppeteer-core', '/workspace/van-affinity-design/site/test/node_modules/puppeteer-core']
  .find((p) => fs.existsSync(p));   // whichever copy exists on this box (the first one was removed)
const puppeteer = require(process.env.PUPPETEER_CORE || PPT);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CODE = path.join(HERE, '..', '..');
const MAIN = '/workspace/brdz-ops-center-notes/live-backup-2026-12-08/block-01-main-dashboard-brdz-dash.html';
const VF = '/workspace/fleet-discord-flags/code/dashboard/vehicle-flags-codeblock.html';
const MINE = path.join(CODE, 'dashboard', 'pave-damage-codeblock.html');
const SHOTS = path.join(HERE, 'shots');
const DL = '/home/box/Downloads';
const FILES = { paveCsv: DL + '/vehicles_fleet_2026-12-11T04-04-22.csv', vanList: '/workspace/brdz-planning-notes/cortex/van-list.csv', xlsx: DL + '/VehiclesData.xlsx' };
const PDFS = { 'AMWT-AD6OHD06GT': DL + '/AMWT-AD6OHD06GT_en.pdf', 'AMWT-KONBQAT7IA': DL + '/AMWT-KONBQAT7IA_en.pdf' };
const PDFJS = path.join(CODE, 'test/node_modules/pdfjs-dist/build');
const LOCAL = {
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js': PDFJS + '/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js': PDFJS + '/pdf.worker.min.js',
  'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js': path.join(CODE, 'test/vendor/xlsx.full.min.js'),
};
const URL_ = 'https://script.google.com/macros/s/TEST/exec', KEY = 'test-pave-dash-key';
const main = fs.readFileSync(MAIN, 'utf8');
const mine = fs.readFileSync(MINE, 'utf8').replace('PASTE_OPS_CENTER_WEB_APP_URL_HERE', URL_).replace('PASTE_PAVE_DAMAGE_DASH_KEY_HERE', KEY);
const vfRaw = fs.readFileSync(VF, 'utf8');
// The one-line Vehicle Flags routing fix from HANDOFF.md (so its block ignores other Fleet sub-pages), applied in memory only.
const VF_OLD = "else { view = 'app'; sub = h[1]; }", VF_NEW = "else if (h[1] === 'vehicle-flags') { view = 'app'; sub = h[1]; } else view = 'other';";
// The Vehicle Flags file may already carry the routing fix from HANDOFF.md (it did from 23:32 on 12/10); otherwise apply it in memory.
const vfFixed = vfRaw.includes(VF_NEW) ? vfRaw : vfRaw.replace(VF_OLD, VF_NEW);
const vfUnfixed = vfRaw.includes(VF_NEW) ? vfRaw.replace(VF_NEW, VF_OLD) : vfRaw;
assert.ok(vfFixed.includes(VF_NEW) && vfUnfixed.includes(VF_OLD), 'Vehicle Flags routing line found');
const page_ = (blocks) => '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div class="page-section"><div class="content-wrapper"><div class="sqs-block-code">' + blocks.join('</div><div class="sqs-block-code">') + '</div></div></div></body></html>';

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fails = 0, passes = 0;
const ok = async (name, fn) => { try { await fn(); passes++; console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + String(e.message).split('\n')[0]); } };
const pdfHits = [];

async function open(blocks, { gas, hash = '', station = 'DII5', width = 1320, mode = 'ok' } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width, height: 900 });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    const u = r.url(), cors = { 'Access-Control-Allow-Origin': '*' };
    if (u.startsWith('https://broc.test/')) return r.respond({ status: 200, contentType: 'text/html', body: page_(blocks) });
    if (LOCAL[u]) return r.respond({ status: 200, contentType: 'application/javascript', headers: cors, body: fs.readFileSync(LOCAL[u]) });
    const m = u.match(/^https:\/\/reports\.paveapi\.com\/api\/report\/([A-Z0-9-]+)$/);
    if (m) { pdfHits.push(m[1]); return PDFS[m[1]] ? r.respond({ status: 200, contentType: 'application/pdf', headers: cors, body: fs.readFileSync(PDFS[m[1]]) }) : r.respond({ status: 404, headers: cors, body: 'nope' }); }
    if (u.startsWith('blob:') || u.startsWith('data:')) return r.continue();
    r.abort();
  });
  if (gas) await page.exposeFunction('__gas', (s) => { const b = JSON.parse(s); window_calls.push(b.action); return JSON.stringify(gas.post(b)); });
  await page.evaluateOnNewDocument((URL_, mode) => {
    const real = window.fetch.bind(window);
    window.fetch = (url, opts) => {
      if (String(url) === URL_) {
        if (mode === 'down') return Promise.resolve({ text: () => Promise.resolve('<html>nope</html>') });
        return window.__gas(opts.body).then((t) => ({ text: () => Promise.resolve(t) }));
      }
      return real(url, opts);
    };
  }, URL_, mode);
  await page.goto('https://broc.test/operations-center#/' + hash);
  await page.evaluate((st) => { localStorage.setItem('brdzStation', st); localStorage.setItem('brdzPdWho', 'Casey Fleetlead'); }, station);
  await page.reload();
  await new Promise((r) => setTimeout(r, 300));
  return { page, errors };
}
const window_calls = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
async function upload(page, files) { const inp = await page.$('#pd-root [data-pd="file"]'); await inp.uploadFile(...files); }
async function waitFor(page, fn, arg, ms = 20000) { await page.waitForFunction(fn, { timeout: ms, polling: 100 }, arg); }

const gas = makeEnv({ PAVE_DAMAGE_DASH_KEY: KEY });

await ok('unconfigured block shows the connect note and no errors', async () => {
  const { page, errors } = await open([main, fs.readFileSync(MINE, 'utf8')], { hash: 'fleet/pave-damage' });
  assert.match(await text(page, '#pd-root'), /Not connected yet/);
  assert.deepEqual(errors, []); await page.close();
});

await ok('Fleet page: PAVE Damage tile sits in the live Fleet grid next to Vehicle Flags', async () => {
  const { page, errors } = await open([main, vfFixed, mine], { gas, hash: 'fleet' });
  await page.waitForSelector('#brdz-dash .bd-grid .pd-tile');
  const tiles = await page.$$eval('#brdz-dash .bd-grid .bd-tile', (a) => a.map((t) => t.querySelector('.bd-name') && t.querySelector('.bd-name').textContent.trim()));
  assert.ok(tiles.some((t) => /^PAVE Damage/.test(t)), tiles.join(','));
  assert.ok(tiles.some((t) => /^Vehicle Flags/.test(t)), tiles.join(','));
  assert.equal(await page.$eval('#pd-root', (e) => e.getAttribute('data-pd-view')), 'off');
  await page.screenshot({ path: path.join(SHOTS, '01-fleet-tile.png') });
  assert.deepEqual(errors, []); await page.close();
});

let P;
await ok('import: van list + PAVE export via the drop zone → ownership filter, new PAVEs highlighted, reports read from PAVE', async () => {
  const o = await open([main, vfFixed, mine], { gas, hash: 'fleet/pave-damage' });
  P = o;
  await waitFor(o.page, () => /Import/.test(document.querySelector('#pd-root').innerText));
  await upload(o.page, [FILES.vanList, FILES.paveCsv]);
  await waitFor(o.page, () => /new Completed/.test((document.querySelector('#pd-root .js-msg') || {}).innerText || ''));
  const msg = await text(o.page, '#pd-root .js-msg');
  assert.match(msg, /van-list\.csv: \d+ vehicles \(\d+ in scope\) for DII5, DII4|van-list\.csv: \d+ vehicles \(\d+ in scope\) for DII4, DII5/);
  assert.match(msg, /80 PAVE sessions, 53 new Completed/);
  await waitFor(o.page, () => /Read \d+ condition report|could not be read/.test(document.querySelector('#pd-root').innerText), null, 60000);
  assert.ok(pdfHits.includes('AMWT-AD6OHD06GT'), 'fetched the public PDF for the Poor van');
  const mt = await text(o.page, '#pd-root');
  assert.match(mt, /including \d+ deployed in the last 30 days/); assert.doesNotMatch(mt, /new deployments? \(started within/);
  assert.doesNotMatch(mt, /New deployment · not counted/);
  const cc = gas.post({ action: 'paveData', key: KEY });
  assert.ok(cc.fleet.some((v) => v.startDate >= '2026-11-10'), 'fleet list has recent ownership starts to exercise the label');
  assert.ok(!pdfHits.includes('AMWT-KONBQAT7IA'), 'AMAZON_RENTAL van (KONBQAT7IA) is out of scope, not fetched');
  assert.ok(gas.post({ action: 'paveData', key: KEY }).reports['AMWT-AD6OHD06GT'], 'parsed report saved to the sheet');
  assert.deepEqual(o.errors, []);
});

await ok('dashboard: meter, quarter table, type grid, cheapest path, Poor van card with SOP plan and links', async () => {
  const { page } = P;
  const t = await text(page, '#pd-root');
  assert.match(t, /Fleet at Fair or better/); assert.match(t, /70%/); assert.match(t, /90%/);
  assert.match(t, /Q4 2026: Wear & Tear groundings are paused/);
  assert.match(t, /Quarter comparison/); assert.match(t, /Q4 2026/);
  assert.match(t, /By vehicle type and grade/); assert.match(t, /Rivian EDV 700/);
  assert.doesNotMatch(t, /2-day|14-day|clock/i, 'no repair clocks');
  // the Poor van: open its card
  const card = '#pd-root details.pd-van[data-vin="7FCEHEB28SN030244"]';
  await page.waitForSelector(card);
  await page.$eval(card, (d) => { d.open = true; });
  const c = await text(page, card);
  assert.match(c, /#28 VANCLEEF/); assert.match(c, /New PAVE/); assert.match(c, /Priority damage/); assert.match(c, /2 · Poor/); assert.match(c, /FCS 15/);
  assert.match(c, /Cheapest path to Fair: fix 4 components \(every priority damage first/); assert.match(c, /grade 2 → 4 Good/); assert.match(c, /\$2,100/);
  assert.match(c, /Right Quarter Panel/); assert.match(c, /Center Rear Light/); assert.match(c, /Priority: Major dent over 20 in/);
  const links = await page.$$eval(card + ' .pd-links a', (a) => a.map((x) => [x.textContent, x.href]));
  assert.deepEqual(links.map((l) => l[0]), ['Condition report PDF', 'PAVE results page', 'Previous PDF (July 18, 2026)', 'Dispute in PAVE']);
  assert.equal(links[2][1], 'https://reports.paveapi.com/api/report/AMWT-UO234CUSTN');
  assert.equal(links[0][1], 'https://reports.paveapi.com/api/report/AMWT-AD6OHD06GT');
  assert.equal(links[3][1], 'https://dashboard.paveapi.com/park/AMWT-AD6OHD06GT?dispute_guide=1');
  const fixRows = await page.$$eval(card + ' tr.fix td:first-child b', (a) => a.map((x) => x.textContent));
  assert.deepEqual(fixRows, ['Right Quarter Panel', 'Right Roof Line', 'Front Right Door Body Side Molding', 'Front Right Fender Trim']);
  await page.screenshot({ path: path.join(SHOTS, '02-dashboard-top.png') });
  await page.$eval(card, (d) => d.scrollIntoView({ block: 'start' }));
  const box = await (await page.$(card)).boundingBox();
  await page.screenshot({ path: path.join(SHOTS, '03-poor-van-card.png'), clip: { x: 0, y: box.y + (await page.evaluate(() => window.scrollY)), width: 1320, height: Math.min(box.height, 1400) }, captureBeyondViewport: true });
});

await ok('triage: name required, plan + override + LSC saved through the real Apps Script, cost re-ranks', async () => {
  const { page } = P;
  const card = '#pd-root details.pd-van[data-vin="7FCEHEB28SN030244"]';
  await page.$eval(card, (d) => { d.open = true; });
  await page.select(card + ' [name="bucket"]', 'Repair immediately');
  await page.type(card + ' [name="shop"]', 'Indy Collision');
  await page.type(card + ' [name="notes"]', 'Quarter panel + roof line, trim from Rivian.');
  await page.click(card + ' [name="lscInvoice"]');
  await page.$eval(card + ' [data-ov="right roof line"]', (i) => { i.value = '650'; });
  await page.click(card + ' [data-save]');
  await waitFor(page, () => /Last saved by Casey Fleetlead/.test(document.querySelector('#pd-root details.pd-van[data-vin="7FCEHEB28SN030244"]').innerText));
  const t = gas.post({ action: 'paveData', key: KEY }).triage['7FCEHEB28SN030244'];
  assert.deepEqual([t.bucket, t.shop, t.lscInvoice, t.overrides['right roof line'], t.updatedBy], ['Repair immediately', 'Indy Collision', true, 650, 'Casey Fleetlead']);
  const c = await text(page, card);
  assert.match(c, /\$1,850/, 'override lowers the plan cost (900 + 650 + 150 + 150)');
  assert.match(c, /Repair immediately/);
  // no name → refused in the browser before any call
  await page.evaluate(() => localStorage.removeItem('brdzPdWho'));
  const before = window_calls.length;
  await page.click(card + ' [data-save]');
  await wait(300);
  assert.equal(window_calls.length, before, 'no call without a name');
  assert.ok(await page.$eval('#pd-root .js-who', (i) => i.classList.contains('bad')));
  await page.evaluate(() => localStorage.setItem('brdzPdWho', 'Casey Fleetlead'));
});

await ok('filters, scope, search; Repair never stays counted', async () => {
  const { page } = P;
  await page.click('#pd-root [data-filter="Repair immediately"]');
  let vins = await page.$$eval('#pd-root details.pd-van', (a) => a.map((d) => d.getAttribute('data-vin')));
  assert.deepEqual(vins, ['7FCEHEB28SN030244']);
  const before = await text(page, '#pd-root .pd-kpi');
  gas.post({ action: 'paveSaveTriage', key: KEY, vin: '7FCEHEB28SN030244', by: 'Casey', bucket: 'Repair never' });
  await page.click('#pd-root .js-refresh');
  await waitFor(page, () => !document.querySelector('#pd-root .js-refresh').disabled);
  assert.equal(await text(page, '#pd-root .pd-kpi'), before, 'fair / counted unchanged by Repair never');
  await page.click('#pd-root [data-filter="all"]');
  await page.select('#pd-root .js-scope', 'all');
  const all = await page.$$eval('#pd-root details.pd-van', (a) => a.length);
  await page.select('#pd-root .js-scope', 'station');
  const dii5 = await page.$$eval('#pd-root details.pd-van', (a) => a.length);
  assert.ok(all > dii5 && dii5 > 0, all + ' vs ' + dii5);
  await page.type('#pd-root .js-q', 'VANCLEEF');
  await wait(500);
  vins = await page.$$eval('#pd-root details.pd-van', (a) => a.map((d) => d.getAttribute('data-vin')));
  assert.deepEqual(vins, ['7FCEHEB28SN030244']);
  gas.post({ action: 'paveSaveTriage', key: KEY, vin: '7FCEHEB28SN030244', by: 'Casey', bucket: 'Repair immediately' });
});

await ok('cost table edit saves and changes typical costs', async () => {
  const { page } = P;
  await page.$eval('#pd-root details[data-sec="costs"]', (d) => { d.open = true; });
  await page.$eval('#pd-root [data-cost="Part/trim|Replace"]', (i) => { i.value = '200'; });
  await page.click('#pd-root .js-savecosts');
  await waitFor(page, () => /edited by Casey Fleetlead/.test(document.querySelector('#pd-root details[data-sec="costs"]').innerText));
  assert.equal(gas.post({ action: 'paveData', key: KEY }).costs['Part/trim|Replace'], 200);
  await page.$eval('#pd-root details[data-sec="rules"]', (d) => { d.open = true; });
  const r = await text(page, '#pd-root details[data-sec="rules"]');
  assert.match(r, /Compliant = Fair or better \(FCS ≤ 17\)/); assert.match(r, /hole through the body/);
  const el = await page.$('#pd-root details[data-sec="costs"]');
  await el.screenshot({ path: path.join(SHOTS, '04-costs.png') });
  await (await page.$('#pd-root details[data-sec="rules"]')).screenshot({ path: path.join(SHOTS, '05-rules.png') });
});

await ok('xlsx import (Cortex VehiclesData.xlsx via SheetJS) adds model years', { skip: !fs.existsSync(FILES.xlsx) }.skip ? async () => {} : async () => {
  const { page } = P;
  await upload(page, [FILES.xlsx]);
  await waitFor(page, () => /VehiclesData\.xlsx: \d+ vehicles/.test((document.querySelector('#pd-root .js-msg') || {}).innerText || ''));
  const v = gas.post({ action: 'paveData', key: KEY }).fleet.find((x) => x.vin === '7FCEHEB28SN030244');
  assert.equal(v.year, 2025);
  assert.match(await text(page, '#pd-root details.pd-van[data-vin="7FCEHEB28SN030244"] .meta'), /MY2025/);
  assert.deepEqual(P.errors, []);
});

await ok('re-import of the same export finds no new PAVEs', async () => {
  const { page } = P;
  await upload(page, [FILES.paveCsv]);
  await waitFor(page, () => /80 PAVE sessions, 0 new Completed/.test((document.querySelector('#pd-root .js-msg') || {}).innerText || ''));
  assert.match(await text(page, '#pd-root [data-filter="new"]'), /New PAVEs\s*0/);
  await P.page.close();
});

await ok('default view is never empty: DII4 default opens on both stations with a van list; empty filter offers Show all; per-station line', async () => {
  const { page, errors } = await open([main, vfFixed, mine], { gas, hash: 'fleet/pave-damage', station: 'DII4' });
  await waitFor(page, () => document.querySelectorAll('#pd-root details.pd-van').length > 0);
  const t = await text(page, '#pd-root');
  assert.match(t, /PAVE Damage · DII4 \+ DII5/); assert.match(t, /By station: DII4 \d+ \/ \d+.*DII5 \d+ \/ \d+/);
  // DII4 only has no van below 3: choose it, then "Below 3" is empty and the page says so, with a Show all button
  await page.select('#pd-root .js-scope', 'station');
  await page.click('#pd-root [data-filter="attention"]');
  const e = await text(page, '#pd-root .pd-empty');
  assert.match(e, /No vans below grade 3 in this view/); assert.match(e, /Show all \d+ vans/);
  await page.click('#pd-root .js-showall');
  assert.ok((await page.$$('#pd-root details.pd-van')).length > 0);
  assert.deepEqual(errors, []); await page.close();
});

await ok('backend down: the error shows a Try again button', async () => {
  const { page } = await open([main, mine], { gas, hash: 'fleet/pave-damage', mode: 'down' });
  await waitFor(page, () => /did not answer properly/.test(document.querySelector('#pd-root').innerText));
  assert.ok(await page.$('#pd-root .js-refresh'), 'Try again button');
  await page.close();
});

await ok('route isolation: Vehicle Flags page hides PAVE Damage; unpatched Vehicle Flags block bounces #/fleet/pave-damage (needs the HANDOFF fix)', async () => {
  const a = await open([main, vfFixed, mine], { gas, hash: 'fleet/vehicle-flags' });
  assert.equal(await a.page.$eval('#pd-root', (e) => e.getAttribute('data-pd-view')), 'off');
  await a.page.close();
  const b = await open([main, vfUnfixed, mine], { gas, hash: 'fleet/pave-damage' });
  await wait(300);
  assert.equal(await b.page.evaluate(() => location.hash), '#/fleet', 'documented conflict reproduced');
  await b.page.close();
  const c = await open([main, vfFixed, mine], { gas, hash: 'fleet/pave-damage' });
  await wait(300);
  assert.equal(await c.page.evaluate(() => location.hash), '#/fleet/pave-damage');
  await c.page.close();
});

await ok('mobile layout and DII4 station follow', async () => {
  const { page, errors } = await open([main, vfFixed, mine], { gas, hash: 'fleet/pave-damage', station: 'DII4', width: 390 });
  await waitFor(page, () => /PAVE Damage · DII4/.test(document.querySelector('#pd-root').innerText));
  await page.screenshot({ path: path.join(SHOTS, '06-mobile-dii4.png'), fullPage: false });
  assert.deepEqual(errors, []); await page.close();
});

await ok('backend down shows a clear error', async () => {
  const { page } = await open([main, mine], { gas, hash: 'fleet/pave-damage', mode: 'down' });
  await waitFor(page, () => /did not answer properly/.test(document.querySelector('#pd-root').innerText));
  await page.close();
});

await browser.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
