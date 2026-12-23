'use strict';
// End to end in a real Chromium: a fake Cortex (same URLs, same JSON shapes, made-up people and VINs) answers the page,
// the collector pulls with Grok's capture script, checks with Grok's dvic-check.js, and the result must equal
// what dvic-check.js gives on the same data directly (i.e. the same output as the old Grok routine).
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }
const { Browser } = require('../src/browser');
const { Sink } = require('../src/sink');
const D = require('../src/jobs/dvic');
const { STATIONS, COMPANY_ID, LEGACY } = require('../src/config');
const C = require(path.join(LEGACY, 'dvic', 'checker', 'dvic-check.js'));

const ST = 'DII4', SA = STATIONS[ST].sa;
function midnight(tz) { const tpl = require(path.join(LEGACY, 'dvic', 'pipeline', 'capture-dvic.template.js')); return tpl.localMidnight(Date.now(), tz); }
function fixtures() {
  const m0 = midnight(STATIONS[ST].tz), at = h => m0 + h * 3600000;
  // keep every inspection before "now" even when the test runs just after midnight
  const base = Math.min(at(8), Date.now() - 4 * 3600000) < m0 ? m0 + 60000 : Math.min(at(8), Date.now() - 4 * 3600000);
  const t = mins => base + mins * 60000;
  const VIN = n => 'TESTVIN0000' + String(n).padStart(6, '0');
  const people = [['T_A', 'Ana', 'Lopez'], ['T_B', 'Ben', 'Ford'], ['T_C', 'Cal', 'Reed'], ['T_D', 'Dee', 'Moss']];
  const routeSummaries = { routeSummaries: people.map(([id, f, l], i) => ({ routeId: 'r' + i, routeCode: 'CX' + (101 + i), routeDuration: 600, companyId: COMPANY_ID, transporters: [{ transporterId: id, firstName: f, lastName: l }] })) };
  const vehicles = { data: { vehicles: [1, 2, 3].map(n => ({ vin: VIN(n), dspVehicleId: `#0${n} VAN${n} - 000${n} - EDV`, operationalStatus: 'OPERATIONAL', serviceStation: { stationCode: ST } })) } };
  const stats = { inspectionsStatList: [['T_A', 1], ['T_B', 2], ['T_C', 3]].map(([id, n]) => ({ vehicleIdentifier: VIN(n), inspectionStats: [{ inspectionType: 'PRE_TRIP_DVIC', inspectionDetails: [{ serviceAreaId: SA, reporterId: id }] }] })) };
  const row = (who, start, secs) => ({ reportType: 'PRE_TRIP_DVIC', reporterName: who, startDate: start, endDate: secs == null ? null : start + secs * 1000 });
  const byVin = { [VIN(1)]: { data: [row('Ana Lopez', t(0), 45)] }, [VIN(2)]: { data: [row('Ben Ford', t(5), 140)] }, [VIN(3)]: { data: [row('Cal Reed', t(9), null)] } };
  return { routeSummaries, vehicles, stats, byVin };
}

async function fakeCortex(ctx, fx, { signIn = false } = {}) {
  const calls = [];

  await ctx.route('https://logistics.amazon.com/**', r => {
    const u = new URL(r.request().url()); calls.push(u.pathname);
    if (u.pathname.startsWith('/ap/')) return r.fulfill({ contentType: 'text/html', body: '<h1>Sign in</h1>' });
    if (signIn) return r.fulfill({ contentType: 'text/html', body: '<script>location.replace("/ap/signin")</script>' });   // Cortex sends signed-out users to the Amazon sign-in page
    if (u.pathname.startsWith('/operations/execution/dv/routes')) return r.fulfill({ contentType: 'text/html', body: '<html><body>Routes<script>setTimeout(()=>fetch("/operations/execution/api/route-summaries?x=1").then(r=>r.json()),300)</script></body></html>' });
    if (u.pathname.includes('route-summaries')) return r.fulfill({ json: fx.routeSummaries });
    if (u.pathname === '/fleet-management/api/vehicles') return r.fulfill({ json: fx.vehicles });
    if (u.pathname === '/fleet-management/api/inspection-stats') return r.fulfill({ json: fx.stats });
    const m = u.pathname.match(/^\/fleet-management\/api\/inspections\/(.+)$/); if (m) return r.fulfill({ json: fx.byVin[decodeURIComponent(m[1])] || { data: [] } });
    return r.fulfill({ status: 404, body: '' });
  });
  return calls;
}

test('DVIC: pull + check gives the same rows as Grok\'s checker on the same data', { skip: !chromium && 'playwright not installed', timeout: 120000 }, async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] }), ctx = await b.newContext(), fx = fixtures();
  const calls = await fakeCortex(ctx, fx);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-'));
  const browser = new Browser({ contextFactory: async () => ctx }), sink = new Sink({ dryRun: true, dataDir });
  try {
    const r = await D.capture(browser, ST, { pollMs: 300 });
    assert.ok(r.ok, 'capture ok: ' + r.reason);
    assert.strictEqual(r.capture.routes.length, 4);
    // the collector never calls the signed route APIs itself: only the page's own one request
    assert.strictEqual(calls.filter(p => /route-summaries/.test(p)).length, 1);

    const snap = D.check(ST, r.capture);
    assert.strictEqual(snap.status, 'ok', snap.reason);
    const direct = C.computeSnapshot({ mode: 'van', station: ST, now: Date.parse(r.capture.capturedAt), trigger: 'auto', vehicles: fx.vehicles.data.vehicles.map(v => ({ vin: v.vin, name: v.dspVehicleId, operationalStatus: v.operationalStatus, stationCode: ST })), drivers: { T_A: 'Ana Lopez', T_B: 'Ben Ford', T_C: 'Cal Reed', T_D: 'Dee Moss' }, inspectionStats: fx.stats, inspectionsByVin: fx.byVin, routes: r.capture.routes });
    assert.deepStrictEqual(C.toSheetRows(snap), C.toSheetRows(direct));
    const names = l => snap[l].map(x => x.name).join(',');
    assert.strictEqual(names('under90'), 'Ana Lopez'); assert.strictEqual(names('unavailable'), 'Cal Reed'); assert.strictEqual(names('notInspected'), 'Dee Moss');

    const { ops } = D.toOps(snap);
    assert.deepStrictEqual(ops.map(o => o.op + ':' + o.tab), ['replaceRows:Rows_DII4', 'upsertRow:Status']);
    assert.ok(ops[0].values.every(row => row.length === C.ROWS_HEAD.length));
    assert.strictEqual(ops[1].row.length, C.STATUS_HEAD.length);
    const w = await sink.write('sheet', ops, 'dvic-DII4');
    assert.ok(w.dryRun && fs.existsSync(w.file));
  } finally { await b.close(); }
});

test('DVIC: a Cortex sign-in page gives a failed Status row saying sign-in is needed', { skip: !chromium && 'playwright not installed', timeout: 60000 }, async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] }), ctx = await b.newContext();
  await fakeCortex(ctx, fixtures(), { signIn: true });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-')), written = [];
  const sink = { write: async (id, ops) => { written.push(...ops); } };
  try {
    const r = await D.run({ browser: new Browser({ contextFactory: async () => ctx }), sink, station: ST });
    assert.ok(r.signIn);
    assert.strictEqual(written.length, 1); assert.strictEqual(written[0].tab, 'Status');
    assert.strictEqual(written[0].row[5], 'failed'); assert.strictEqual(written[0].row[7], 'Cortex sign-in needed');
  } finally { await b.close(); }
});
