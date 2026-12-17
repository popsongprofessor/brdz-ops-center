'use strict';
// EDV map: fake Slack (made-up xlsx files built with openpyxl) + fake Cortex routes page in a real Chromium.
// Checks: picks the miles file by content, not name; DII4 TX-only sheet = "not yet"; no browser when no newer file;
// downloads are deleted; a newer file makes revision 2; no driver names in the written row.
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path'), cp = require('child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }
const { Browser } = require('../src/browser');
const EDV = require('../src/jobs/edv');
const { STATIONS, COMPANY_ID } = require('../src/config');
const { parts } = require('../src/time');
const hasPy = (() => { try { cp.execFileSync('python3', ['-c', 'import openpyxl']); return true; } catch (e) { return false; } })();

function xlsx(file, sheet, head, rows) {
  cp.execFileSync('python3', ['-c', `import json,sys,openpyxl
wb=openpyxl.Workbook(); ws=wb.active; ws.title=sys.argv[2]; ws.append(['BRDZ sheet']); ws.append(json.loads(sys.argv[3]))
for r in json.loads(sys.argv[4]): ws.append(r)
wb.save(sys.argv[1])`, file, sheet, JSON.stringify(head), JSON.stringify(rows)]);
  return fs.readFileSync(file);
}
function fakeSlack(files) {
  const calls = [];
  return { calls, filesSince: async (ch, oldest) => { calls.push('history:' + ch); return files.filter(f => f.postedMs >= oldest).sort((a, b) => b.postedMs - a.postedMs); },
    download: async (f, dir) => { calls.push('download:' + f.id); fs.mkdirSync(dir, { recursive: true }); const p = path.join(dir, f.id + '.xlsx'); fs.writeFileSync(p, f.buf); fs.utimesSync(p, new Date(f.postedMs), new Date(f.postedMs)); return p; } };
}
const routes = [['CX1', 'Standard Parcel Electric - Rivian MEDIUM', 41.1, -85.1], ['CX2', 'Standard Parcel Electric - Rivian MEDIUM', 41.2, -85.2], ['CX3', 'Standard Parcel - Large Van', 41.3, -85.3]];
async function fakeCortex(ctx) {
  await ctx.route('https://logistics.amazon.com/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/operations/execution/dv/routes')) return r.fulfill({ contentType: 'text/html', body: '<html><body>Routes<script>setTimeout(()=>fetch("/operations/execution/api/route-summaries?x=1").then(r=>r.json()),200)</script></body></html>' });
    if (u.pathname.includes('route-summaries')) return r.fulfill({ json: { routeSummaries: routes.map(([c, s, la, ln], i) => ({ routeId: 'r' + i, routeCode: c, serviceTypeName: s, routeDuration: 500, companyId: COMPANY_ID, centroid: { latitude: la, longitude: ln }, transporters: [{ transporterId: 'T' + i, firstName: 'Secret' }] })) } });
    if (u.pathname === '/fleet-management/api/vehicles') return r.fulfill({ json: { data: { vehicles: VANS.map(v => ({ vin: v[0], dspVehicleId: 'EX-' + v[1], status: 'ACTIVE', stationCode: 'DII4' })) } } });
    return r.fulfill({ status: 404, body: '' });
  });
  await ctx.route('https://business.rivian.com/**', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><div id="g"></div><button aria-label="Go to next page" id="nx">&gt;</button><script>' +
    'var P=' + JSON.stringify([fleetosHtml(VANS.slice(0, 2)), fleetosHtml(VANS.slice(2))]) + ',p=0;document.getElementById("g").innerHTML=P[0];' +
    'document.getElementById("nx").onclick=function(){if(p+1<P.length){p++;setTimeout(function(){document.getElementById("g").innerHTML=P[p];document.getElementById("nx").disabled=p+1>=P.length;},300);}};</script></body></html>' }));
}
// Rivian FleetOS tracker, Dec 12 2026 MUI layout (same mock as Grok's fleetos-mui.test.js). EXAMPLE DATA.
const lc = new Date(Date.now() - 3600000).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const VANS = [['7FCEHEB78PN006707', '616707', '180 mi', 'Charging Complete', '95%'], ['7FCEHEB21PN006534', '661534', '60 mi', 'Ready to Charge', '20%'], ['7FCEHEB33PN008844', '658844', '-', 'Charging', '47%']];
const COLS = [['name', 'Name'], ['remainingRange', 'Distance to Empty'], ['chargerState', 'Charging Status'], ['charge', 'State of Charge'], ['mileage', 'Mileage'], ['latLon', 'Latitude, Longitude'], ['lastUpdatedAt', 'Last Contact']];
function fleetosHtml(vans) {
  const hdr = (f, l, i) => `<div role="columnheader" aria-colindex="${i}" data-field="${f}"><div>${l}</div></div>`, cell = (f, v, i) => `<div role="cell" aria-colindex="${i}" data-field="${f}">${v}</div>`;
  let h = `<div>Showing ${vans.length} / ${VANS.length} vehicles</div><div>${VANS.indexOf(vans[0]) + 1}\u2013${VANS.indexOf(vans[0]) + vans.length} of ${VANS.length}</div><div role="grid"><div class="pinned-left">${hdr('vin', 'VIN', 1)}</div><div role="row" aria-rowindex="1">${COLS.map((c, k) => hdr(c[0], c[1], k + 2)).join('')}</div>`;
  vans.forEach((v, j) => { const n = VANS.indexOf(v); const vals = { name: v[1], remainingRange: v[2], chargerState: v[3], charge: v[4], mileage: '12,345 mi', latLon: '41.44340133, -87.33089447', lastUpdatedAt: lc };
    h += `<div role="row" aria-rowindex="${n + 2}">${cell('vin', v[0] + '<br><br>' + v[2] + ' / ' + v[4], 1)}</div><div role="row" aria-rowindex="${n + 2}">${COLS.map((c, k) => cell(c[0], vals[c[0]], k + 2)).join('')}</div>`; });
  return h + '</div>';
}
const noRead = { read: async () => { throw new Error('not allowed'); } };

test('EDV DII4: TX-only wave sheet is "not yet"; the later CX sheet (same name) builds the map; then revision 2 on a newer file', { skip: (!chromium && 'playwright not installed') || (!hasPy && 'python3 openpyxl missing'), timeout: 120000 }, async () => {
  const st = 'DII4', tz = STATIONS[st].tz, now = Date.now(), day = parts(now, tz).date, t0 = EDV.localMidnightMs(now, tz);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edv-')), head = ['Route CX', 'Assigned DA', 'Service Type', 'Planned Miles'];
  const tx = { id: 'F0TX', name: 'BRDZ Wave Sheets.xlsx', filetype: 'xlsx', postedMs: t0 + 60000, buf: xlsx(path.join(dir, 'tx.xlsx'), 'BRDZ', head, [['TX1', 'Secret Person', 'Standard Parcel - Large Van', null]]) };
  const cx = { id: 'F0CX', name: 'BRDZ Wave Sheets.xlsx', filetype: 'xlsx', postedMs: t0 + 120000, buf: xlsx(path.join(dir, 'cx.xlsx'), 'BRDZ', head, [['CX1', 'Secret Person', 'Standard Parcel Electric - Rivian MEDIUM', 88], ['CX2', 'Secret Person', 'Standard Parcel Electric - Rivian MEDIUM', 121], ['CX3', 'Secret Person', 'Standard Parcel - Large Van', 70]]) };
  const pdf = { id: 'F0PDF', name: 'BRDZ Route Sheets.pdf', filetype: 'pdf', postedMs: t0 + 130000, buf: Buffer.from('%PDF') };
  const b = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] }), ctx = await b.newContext(); await fakeCortex(ctx);
  const browser = new Browser({ contextFactory: async () => ctx }), dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-')), written = [];
  const sink = Object.assign({ write: async (id, ops) => { written.push(...ops); } }, noRead), routeOpts = { stableMs: 1500, pollMs: 300 };
  try {
    let r = await EDV.run({ browser, sink, station: st, dataDir, slack: fakeSlack([tx]), routeOpts, now });
    assert.ok(r.notYet); assert.strictEqual(written.length, 0);
    const s2 = fakeSlack([tx, cx, pdf]);
    r = await EDV.run({ browser, sink, station: st, dataDir, slack: s2, routeOpts, now });
    assert.ok(r.row, JSON.stringify(r));
    assert.ok(!s2.calls.includes('download:F0PDF'));
    assert.strictEqual(r.snapshot.miles.fileId, 'F0CX'); assert.strictEqual(r.snapshot.revision, 1);
    assert.strictEqual(r.snapshot.stats.n, 2); assert.strictEqual(r.snapshot.longRoutes.length, 1);
    assert.deepStrictEqual(written[0].keys, [day]); assert.strictEqual(written[0].tab, st);
    assert.ok(!/Secret/.test(JSON.stringify(written)), 'no driver names');
    assert.ok(!/41\.44|-87\.33|12,345/.test(JSON.stringify(written)), 'no GPS or mileage');
    const c = r.snapshot.charge; assert.strictEqual(c.status, 'ok', JSON.stringify(c));
    assert.strictEqual(c.vans.length, 3); assert.deepStrictEqual(c.counts, { ok: 1, yellow: 0, orange: 0, red: 1, noreading: 1 });
    assert.deepStrictEqual(fs.readdirSync(path.join(dataDir, 'edv')).filter(f => f.startsWith('dl-')), [], 'downloads deleted');
    // same files again: Slack only, no download, no browser
    const s3 = fakeSlack([tx, cx]); r = await EDV.run({ browser, sink, station: st, dataDir, slack: s3, routeOpts, now });
    assert.ok(!r.row); assert.deepStrictEqual(s3.calls.filter(c => c.startsWith('download')), []);
    // a newer CX file -> revision 2
    const cx2 = Object.assign({}, cx, { id: 'F0CX2', postedMs: t0 + 300000 });
    r = await EDV.run({ browser, sink, station: st, dataDir, slack: fakeSlack([tx, cx, cx2]), routeOpts, now });
    assert.strictEqual(r.snapshot.revision, 2); assert.strictEqual(r.snapshot.miles.fileId, 'F0CX2');
  } finally { await b.close(); }
});

test('EDV DII5: file name does not matter; nothing by 9:15 gives up once', { skip: !hasPy && 'python3 openpyxl missing', timeout: 60000 }, async () => {
  const st = 'DII5', tz = STATIONS[st].tz, dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-'));
  // 9:20 local on a normal day
  const day = '2026-12-15', at = Date.parse(day + 'T14:20:00Z');
  assert.strictEqual(parts(at, tz).date, day);
  const logs = [], log = m => logs.push(m);
  let r = await EDV.run({ browser: null, sink: noRead, station: st, dataDir, slack: fakeSlack([]), now: at, log });
  assert.ok(r.gaveUp);
  r = await EDV.run({ browser: null, sink: noRead, station: st, dataDir, slack: fakeSlack([]), now: at + 600000, log });
  assert.ok(!r.gaveUp && r.waiting);
  assert.strictEqual(logs.filter(l => /NO MILES FILE/.test(l)).length, 1);
  // read_miles.py on an oddly named DII5 sendout picks the "MM.DD Routes" sheet by content
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edv-')), f = path.join(dir, 'whatever-name-today.xlsx');
  xlsx(f, '12.15 Routes', ['Route Code', 'DA Name', 'Service Type', 'Miles Driven'], [['CX1', 'Secret Person', 'Standard Parcel Electric - Rivian MEDIUM', 77]]);
  const m = EDV.readMiles(st, [f], day);
  assert.ok(m.ok, JSON.stringify(m)); assert.deepStrictEqual(m.rows.map(x => x.code + ':' + x.miles), ['CX1:77']);
  assert.ok(!/Secret/.test(JSON.stringify(m.rows)));
});
