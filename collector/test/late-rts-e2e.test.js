'use strict';
// Late RTS end to end in a real Chromium against a fake Cortex: route list on load, one route-details response per in-app
// route navigation (as Cortex does). Made-up drivers. The collector must capture every CX route (not TX) and build the
// same Snapshots row Grok's pipeline builds from that capture.
const test = require('node:test'), assert = require('node:assert'), path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }
const { Browser } = require('../src/browser');
const LR = require('../src/jobs/late-rts');
const { COMPANY_ID, LEGACY } = require('../src/config');
const P = path.join(LEGACY, 'late-rts', 'pipeline');
const C = require(path.join(P, 'late-rts-core.js')), S = require(path.join(P, 'sheet-store.js'));

const ST = 'DII4';
function fixtures(now) {
  const dep = now - 3 * 3600000, people = [['T_A', 'Ana', 'Lopez', 1.0], ['T_B', 'Ben', 'Ford', 1.3], ['T_C', 'Cal', 'Reed', 0.9], ['T_D', 'Dee', 'Moss', 1.1]];
  const routes = people.map(([id, f, l], i) => ({ routeId: 'rid' + i, routeCode: 'CX' + (101 + i), routeDuration: 600, companyId: COMPANY_ID, serviceTypeName: 'Standard Parcel',
    progressStatus: 'IN_PROGRESS', plannedDepartureTime: dep, centroid: { latitude: 41.4 + i * 0.01, longitude: -87.3 }, transporters: [{ transporterId: id, firstName: f, lastName: l, blockDurationInMinutes: 600 }] }));
  routes.push({ routeId: 'ridTX', routeCode: 'TX900', routeDuration: 300, companyId: COMPANY_ID, transporters: [{ transporterId: 'T_X', firstName: 'Tex', lastName: 'Ray' }] });
  const details = {};
  people.forEach(([id, , , ratio], i) => {
    const stops = [];
    for (let k = 1; k <= 120; k++) { const pe = dep + k * 4 * 60000, ae = dep + k * 4 * 60000 * ratio, done = ae < now - 60000;
      stops.push({ sequenceNumber: k, status: done ? 'COMPLETE' : 'NOT_STARTED', plannedEndTime: pe, actualEndTime: done ? ae : null, transporterId: id,
        tasks: [{ type: k > 1 ? 'DROP_OFF' : 'PICKUP', transporterId: id }], location: { latitude: 41.4 + k * 0.001, longitude: -87.3 } }); }
    details['rid' + i] = { rmsRouteDetails: { routeCode: 'CX' + (101 + i), routeId: 'rid' + i, plannedDepartureTime: dep, plannedRtsTime: dep + 121 * 4 * 60000, routeStatus: 'IN_PROGRESS', stops } };
  });
  return { routes, details };
}
const PAGE = `<html><body>Routes<script>
  function load() { var m = location.pathname.match(/\\/routes\\/([^/?]+)/);
    if (m) fetch('/operations/execution/api/route-details/' + m[1]).then(function (r) { return r.json(); });
    else fetch('/operations/execution/api/route-summaries?d=1').then(function (r) { return r.json(); }); }
  window.addEventListener('popstate', load); setTimeout(load, 200);
</script></body></html>`;

test('Late RTS: capture every CX route and build the Snapshots row', { skip: !chromium && 'playwright not installed', timeout: 170000 }, async () => {
  const now = Date.now(), fx = fixtures(now), seen = [];
  const b = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] }), ctx = await b.newContext();
  await ctx.route('https://logistics.amazon.com/**', r => {
    const u = new URL(r.request().url()); seen.push(u.pathname);
    if (/route-summaries/.test(u.pathname)) return r.fulfill({ json: { routeSummaries: fx.routes } });
    const m = u.pathname.match(/route-details\/(.+)$/); if (m) return r.fulfill({ json: fx.details[m[1]] || {} });
    if (u.pathname.startsWith('/operations/execution/dv/routes')) return r.fulfill({ contentType: 'text/html', body: PAGE });
    return r.fulfill({ status: 404, body: '' });
  });
  try {
    const r = await LR.capture(new Browser({ contextFactory: async () => ctx }), ST, { pollMs: 500, budgetMs: 150000 });
    assert.ok(r.ok, r.reason);
    assert.deepStrictEqual(Object.keys(r.capture.details).sort(), ['CX101', 'CX102', 'CX103', 'CX104'], 'details for every CX route, not TX');
    assert.ok(!seen.some(p => /route-details\/ridTX/.test(p)), 'TX route not opened');

    const prev = [S.SNAP_HEAD.slice()];
    const out = LR.build(ST, r.capture, {}, prev, { now: Date.now() });
    assert.ok(out.snap, out.refuse);
    assert.strictEqual(out.snap.summary.cxRoutes, 4);
    // same as Grok's build-snapshot.js on the same capture
    const direct = C.buildSnapshot({ station: ST, day: out.snap.date, mode: 'live', pulledAt: out.capEnd, routes: r.capture.routes, drivers: r.capture.drivers, details: r.capture.details, positions: r.capture.positions }, {}, out.capEnd);
    assert.deepStrictEqual(LR.rowOp(prev, out.snap), LR.rowOp(prev, direct));
    const op = LR.rowOp(prev, out.snap);
    assert.deepStrictEqual(op.keys, [ST, out.snap.date, 'live']);
    assert.strictEqual(op.row.length, S.SNAP_HEAD.length);
    // the page can read it back
    const back = S.unpackSnapshot(op.row);
    assert.strictEqual(back.summary.cxRoutes, 4); assert.strictEqual(back.station, ST);
    // a second build from the same capture is refused (not newer than what is published)
    assert.match(LR.build(ST, r.capture, {}, [S.SNAP_HEAD, op.row], { now: Date.now() }).refuse || '', /not newer/);
    // Pace Check row from the same update (Grok's step 6a v2)
    const pc = LR.paceRow(ST, r.capture, out.snap, { standups: [] }, out.capEnd);
    assert.strictEqual(pc.row[0], ST); assert.strictEqual(pc.row.length, 14); assert.ok(Array.isArray(pc.out.rows));
  } finally { await b.close(); }
});
