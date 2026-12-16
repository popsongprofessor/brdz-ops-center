// Regression: Dec 12 2026 live FleetOS tracker (MUI DataGrid). The pinned VIN header sits OUTSIDE any [role=row], each vehicle is
// two [role=row] elements sharing data-id (pinned VIN row + scrollable row), and cells carry data-field. The old positional reader
// shifted the columns (Charging Status landed in "soc"), so the map showed "?%". collect-fleetos.js must read cells by data-field.
// Runs the collector (and the wrapped copy that edv-charge-prep.js / edv-prep.js serve) in headless Chrome on mock DOMs. Offline.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const puppeteer = require('/workspace/ops-center-build/test/node_modules/puppeteer-core');
const FIX = require('../pipeline/fix-fleetos-rows.js');
const P = path.resolve(__dirname, '../pipeline');
const collector = fs.readFileSync(path.join(P, 'collect-fleetos.js'), 'utf8');
let pass = 0, fail = 0; const ok = (n, c, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c || extra == null ? '' : '  -> ' + JSON.stringify(extra))); c ? pass++ : fail++; };

// EXAMPLE DATA. Vans: [vin, name, dte, chargerState, soc, lastUpdated]
const VANS = [
  ['7FCEHEB78PN006707', '616707', '111 mi', 'Ready to Charge', '82%', 'Dec 12, 2026 9:28 PM'],
  ['7FCEHEB21PN006534', '661534', '155 mi', 'Charging Complete', '100%', 'Dec 12, 2026 9:27 PM'],
  ['7FCEHEB33PN008844', '658844', '64 mi', 'Charging', '47%', 'Dec 12, 2026 9:26 PM'],
  ['7FCEHEB45PN009173', '079173', '91 mi', 'Charging Complete', '99%', 'Dec 12, 2026 9:20 PM'],
  ['7FCEHEB57PN001122', '661122', '0 mi', 'Charging Error', '3%', 'Dec 12, 2026 8:59 PM'],
];
const GPS = '41.44340133666992, -87.33089447021484';
const COLS = [['name', 'Name'], ['remainingRange', 'Distance to Empty'], ['chargerState', 'Charging Status'], ['charge', 'State of Charge'],
  ['mileage', 'Mileage'], ['model', 'Model'], ['latLon', 'Latitude, Longitude'], ['lastUpdatedAt', 'Last Contact'], ['status', 'Status']];
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function muiHtml(o) {
  o = o || {};
  const df = f => o.noDataField ? '' : ' data-field="' + f + '"';
  const hdr = (f, label, i) => '<div role="columnheader" aria-colindex="' + i + '"' + df(f) + '><div class="MuiDataGrid-columnHeaderTitle">' + label + '</div></div>';
  const cell = (f, v, i) => '<div role="gridcell" aria-colindex="' + i + '"' + df(f) + '>' + v + '</div>';
  let h = '<div>Showing ' + VANS.length + ' vehicles</div><div role="grid" aria-colcount="' + (COLS.length + 1) + '" aria-rowcount="' + (VANS.length + 1) + '">';
  h += '<div class="pinned-left">' + hdr('vin', 'VIN', 1) + '</div>';               // pinned VIN header: outside any [role=row]
  h += '<div role="row" aria-rowindex="1">' + COLS.map((c, k) => hdr(c[0], c[1], k + 2)).join('') + '</div>';
  VANS.forEach((v, n) => {
    const id = '0-' + n, ri = n + 2;
    const pin = '<div role="row" data-id="' + id + '" aria-rowindex="' + ri + '" class="pinned">' + cell('vin', esc(v[0]) + '<br><br>' + esc(v[2]) + ' / ' + esc(v[4]), 1) + '</div>';
    const vals = { name: v[1], remainingRange: v[2], chargerState: v[3], charge: v[4], mileage: '12,345 mi', model: 'EDV 700', latLon: GPS, lastUpdatedAt: v[5], status: 'Active' };
    const main = '<div role="row" data-id="' + id + '" aria-rowindex="' + ri + '">' + COLS.map((c, k) => cell(c[0], esc(vals[c[0]]), k + 2)).join('') + '</div>';
    h += o.mainFirst ? main + pin : pin + main;
  });
  return h + '</div>';
}
// Older layout (Dec 7 style): header row holds every column incl. VIN; no data-field / aria-colindex anywhere; pinned + main rows share aria-rowindex.
function legacyHtml() {
  const H = ['VIN', 'Name', 'Distance to Empty', 'State of Charge', 'Charging Status', 'Last Contact'];
  let h = '<div>Showing 2 / 2 vehicles</div><div role="row" aria-rowindex="1">' + H.map(x => '<div role="columnheader">' + x + '</div>').join('') + '</div>';
  [['7FCEHEB78PN006707', '616707', '111 mi', '82%', 'Ready to Charge', 'Dec 7, 2026 3:40 PM'], ['7FCEHEB21PN006534', '661534', '155 mi', '100%', 'Charging Complete', 'Dec 7, 2026 3:41 PM']].forEach((v, n) => {
    h += '<div role="row" aria-rowindex="' + (n + 2) + '"><div role="gridcell">' + v[0] + '</div><div role="gridcell">' + v[1] + '</div></div>';
    h += '<div role="row" aria-rowindex="' + (n + 2) + '">' + v.slice(1).map(x => '<div role="gridcell">' + x + '</div>').join('') + '</div>';
  });
  return h;
}
const noGps = o => !/41\.44|-87\.33|12,345/.test(JSON.stringify(o));
const expectRow = (r, v) => !!r && r.name === v[1] && r.vin6 === v[0].slice(-6) && r.dte === v[2] && r.soc === v[4] && r.charging === v[3] && r.lastContact === v[5];

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const run = async (html, src) => { const p = await browser.newPage(); await p.setContent('<!doctype html><html><body>' + html + '</body></html>'); const out = await p.evaluate(src || collector); await p.close(); return JSON.parse(out); };
  try {
    // 0. the old collector reproduces the bug on this DOM (documents why the change was needed)
    const oldSrc = '/workspace/edv-fleetos-fix/backup/collect-fleetos.js.orig';
    if (fs.existsSync(oldSrc)) { const old = await run(muiHtml(), fs.readFileSync(oldSrc, 'utf8')); console.log('INFO old collector output row 1: ' + JSON.stringify(old.rows && old.rows[0] || old)); }

    // 1. exact live structure, pinned row first
    let o = await run(muiHtml());
    ok('MUI: 5 vehicles -> 5 rows (split rows merged by data-id, not doubled)', o.rows && o.rows.length === 5, o);
    ok('MUI: showing = 5', o.showing === 5);
    ok('MUI: readAt is ISO', !isNaN(Date.parse(o.readAt)));
    VANS.forEach((v, i) => ok('MUI: row ' + (i + 1) + ' name/vin6/dte/soc/charging/lastContact exact (soc ' + v[4] + ')', expectRow(o.rows && o.rows[i], v), o.rows && o.rows[i]));
    ok('MUI: every soc is a real "<n>%"', !!o.rows && o.rows.every(r => /^\d{1,3}%$/.test(r.soc)));
    ok('MUI: no GPS / mileage leaked', noGps(o));
    ok('MUI: output keys are readAt, showing, rows', JSON.stringify(Object.keys(o).sort()) === JSON.stringify(['readAt', 'rows', 'showing']));
    const fx = FIX.fix(o);
    ok('fix-fleetos-rows: unshifted rows pass through (shiftedRowsFixed 0)', fx.meta.shiftedRowsFixed === 0, fx.meta);
    ok('fix-fleetos-rows: socMissing 0', fx.meta.socMissing === 0, fx.meta);
    ok('fix-fleetos-rows: rows unchanged', JSON.stringify(fx.rows) === JSON.stringify(o.rows), fx.rows);

    // 2. scrollable row before pinned row in the DOM
    o = await run(muiHtml({ mainFirst: true }));
    ok('MUI (scrollable row first): still 5 correct rows', !!o.rows && o.rows.length === 5 && VANS.every((v, i) => expectRow(o.rows[i], v)), o.rows);

    // 3. data-field absent on cells/headers -> aria-colindex lookup
    o = await run(muiHtml({ noDataField: true }));
    ok('MUI without data-field: aria-colindex lookup gives 5 correct rows', !!o.rows && o.rows.length === 5 && VANS.every((v, i) => expectRow(o.rows[i], v)), o);
    ok('MUI without data-field: no GPS / mileage leaked', noGps(o));

    // 4. wrapped script served by edv-charge-prep.js / edv-prep.js downloads the same rows
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'edv-fleetos-wrap-'));
    fs.mkdirSync(tmp + '/dl', { recursive: true });
    for (const f of ['edv-charge-prep.js', 'edv-prep.js']) {
      const s = fs.readFileSync(path.join(P, f), 'utf8');
      ok(f + ' reads collect-fleetos.js and wraps it as an awaited expression + download', s.includes("'collect-fleetos.js'") && /var out=await \(/.test(s) && s.includes('function __dl'));
    }
    const DL = "function __dl(o,n){var b=new Blob([typeof o==='string'?o:JSON.stringify(o)],{type:'application/json'});var u=URL.createObjectURL(b),x=document.createElement('a');x.href=u;x.download=n;document.body.appendChild(x);x.click();x.remove();setTimeout(function(){URL.revokeObjectURL(u)},5000);}\n";
    const wrapped = DL + "(async function(){var out=await (\n" + collector.replace(/\s*;?\s*$/, '') + "\n);var o;try{o=JSON.parse(out)}catch(e){o={error:'not JSON'}}\n" +
      "__dl(out,'edv-fleetos-'+Date.now()+'.json');console.log('EDV FleetOS page DONE: '+(o&&o.error?('ERROR '+o.error):((o.rows||[]).length+' rows, showing '+o.showing))+' (file downloaded)');})();\n";
    fs.writeFileSync(tmp + '/wrapped.js', wrapped);
    ok('wrapped collector parses (node --check)', cp.spawnSync('node', ['--check', tmp + '/wrapped.js']).status === 0);
    const p = await browser.newPage(); const logs = []; p.on('console', m => logs.push(m.text()));
    const cdp = await p.target().createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: tmp + '/dl' }).catch(() => {});
    await p.setContent('<!doctype html><html><body>' + muiHtml() + '</body></html>');
    await p.evaluate(wrapped); await new Promise(r => setTimeout(r, 1500)); await p.close();
    const dl = fs.readdirSync(tmp + '/dl').filter(f => /^edv-fleetos-\d+\.json$/.test(f));
    ok('wrapped collector: DONE line "5 rows, showing 5" and one download', logs.some(l => /EDV FleetOS page DONE: 5 rows, showing 5/.test(l)) && dl.length === 1, { logs, dl });
    if (dl.length) { const d = JSON.parse(fs.readFileSync(path.join(tmp + '/dl', dl[0]), 'utf8')); ok('wrapped collector: downloaded rows correct', d.rows.length === 5 && VANS.every((v, i) => expectRow(d.rows[i], v)), d); }
    fs.rmSync(tmp, { recursive: true, force: true });

    // 5. legacy non-MUI layout keeps working
    o = await run(legacyHtml());
    ok('legacy layout: 2 rows, soc read', !!o.rows && o.rows.length === 2 && o.rows[0].soc === '82%' && o.rows[1].soc === '100%' && o.rows[0].dte === '111 mi', o);
    ok('legacy layout: showing 2', o.showing === 2);

    // 6. sign-in / empty page -> error
    o = await run('<div>Sign in</div>');
    ok('no grid -> error', !!o.error);
  } finally { await browser.close(); }
  console.log('RESULT: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
