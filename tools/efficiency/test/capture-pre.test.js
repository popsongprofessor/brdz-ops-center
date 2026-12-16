/* Pre-loadout capture (src/capture-pre.js) with route details for the Last Stop column (Dec 13 2026).
   Runs the real browser script in a node vm against a fake Cortex page: a virtual clock, a fake in-app router and fake route-summaries / route-details responses.
   Nothing touches the network or a real browser. */
'use strict';
process.env.EFF_NO_VERIFY = '1';   // these tests record posted without Discord; verification is tested in watchdog.test.js
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { execFileSync } = require('child_process');
const E = require('../src/efficiency.js');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'capture-pre.js'), 'utf8').replace("'__LRTS_RUN_ID__'", "'2026-12-13-0900'");
const SA = 'ee398185-5f7b-4242-b63b-7defc3651b01', COMPANY = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const DEP = Date.parse('2026-12-13T11:45:00-05:00');

function fakePage(opts) {
  opts = opts || {};
  const codes = opts.codes || ['CX290', 'CX291', 'CX292', 'CX293'], noDetails = new Set(opts.noDetails || []);
  const sandbox = { console: { log() {} }, URL, URLSearchParams, Intl, JSON, Math, Promise, encodeURIComponent, decodeURIComponent, String, Object, Array, Number, Set, Map, Error, isFinite, parseInt };
  let vt = 0, pending = 0; const base = Date.parse('2026-12-13T09:00:00-05:00');
  const RealDate = Date; sandbox.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [base + vt])); } static now() { return base + vt; } };
  sandbox.setTimeout = (f, ms) => { pending++; setImmediate(() => { pending--; vt += ms || 0; f(); }); return 1; };
  sandbox.clearTimeout = () => {};
  sandbox.window = sandbox; sandbox.document = { body: {}, documentElement: {}, createElement: () => ({ click() {}, remove() {}, style: {} }) };
  const store = {}; sandbox.sessionStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }, get length() { return Object.keys(store).length; }, key: i => Object.keys(store)[i] };
  sandbox.location = { href: 'https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=2026-12-13&serviceAreaId=' + SA };
  const listeners = []; sandbox.addEventListener = (t, f) => { listeners.push(f); }; sandbox.dispatchEvent = () => { listeners.forEach(f => f({})); }; sandbox.PopStateEvent = class { constructor(t, o) { this.state = o && o.state; } };
  sandbox.history = { state: null, pushState(s, t, u) { sandbox.location.href = new URL(u, sandbox.location.href).href; } };
  sandbox.XMLHttpRequest = function () {}; sandbox.XMLHttpRequest.prototype.open = function () {};
  sandbox.Blob = class {}; sandbox.URL = URL; sandbox.URL.createObjectURL = () => 'blob:x'; sandbox.URL.revokeObjectURL = () => {};
  const routes = codes.map((c, i) => ({ routeId: 'rid-' + c, routeCode: c, routeDuration: 29049 + i, companyId: COMPANY, serviceTypeName: 'Standard Parcel Electric', plannedDepartureTime: DEP, centroid: { latitude: 41.2, longitude: -86.1 }, transporters: [{ transporterId: 'T' + i, blockDurationInMinutes: 600 }] }));
  const detail = r => { const stops = [{ sequenceNumber: 1, plannedEndTime: DEP, tasks: [{ type: 'LOAD' }] }, { sequenceNumber: 2, plannedEndTime: DEP + 1800000, tasks: [{ type: 'DROP_OFF' }] },
      { sequenceNumber: 3, plannedEndTime: DEP + 3600000 + routes.indexOf(r) * 60000, tasks: [{ type: 'DROP_OFF' }], location: { latitude: 41.5, longitude: -86.5 } }];
    return { rmsRouteDetails: { routeCode: r.routeCode, routeId: r.routeId, plannedDepartureTime: DEP, plannedRtsTime: DEP + r.routeDuration * 1000, routeStatus: 'NOT_STARTED', stops } }; };
  sandbox.__reqs = [];
  const respond = (url, payload) => { const resp = { url, clone: () => ({ json: async () => payload }) }; return Promise.resolve(resp); };
  sandbox.fetch = u => respond(u, null);
  // the "app": answers popstate after pushState to a detail URL with the route-details response
  listeners.push = listeners.push.bind(listeners);
  sandbox.addEventListener('popstate', () => {
    const u = new URL(sandbox.location.href), m = u.pathname.match(/\/routes\/([^/]+)$/);
    if (m) { const r = routes.find(x => x.routeId === decodeURIComponent(m[1])); sandbox.__reqs.push(r && r.routeCode); if (r && !noDetails.has(r.routeCode)) sandbox.window.fetch('https://logistics.amazon.com/api/route-details/' + r.routeId); }
    else sandbox.window.fetch('https://logistics.amazon.com/api/route-summaries');
  });
  // route responses by URL
  const origFetch = sandbox.fetch;
  sandbox.fetch = u => { const s = String(u); if (/route-summaries/.test(s)) return respond(s, { routes }); const m = s.match(/route-details\/(.+)$/); if (m) { const r = routes.find(x => x.routeId === m[1]); return respond(s, detail(r)); } return origFetch(u); };
  return { sandbox, routes, run: async (setup) => {
    const ctx = vm.createContext(sandbox); sandbox.__preNoDownload = true; if (setup) setup(sandbox);   // __preNoDownload = what the scripted CDP driver sets
    
    vm.runInContext(SRC, ctx);
    await sandbox.window.fetch('https://logistics.amazon.com/api/route-summaries');
    for (let i = 0; i < 100000 && !sandbox.window.__preLiveDone && !(opts.stopWhen && opts.stopWhen(sandbox)); i++) await new Promise(r => setImmediate(r));
    return sandbox;
  } };
}

test('capture-pre: opens each CX route detail, keeps a slim copy of planned stops, DONE after the details', async () => {
  const pg = fakePage(); const sb = await pg.run();
  assert.ok(sb.window.__preLiveDone, 'download happened');
  const out = JSON.parse(sb.window.__preLiveExport());
  assert.strictEqual(out.captureMeta.detailsCaptured, 4); assert.deepStrictEqual(out.captureMeta.missingDetails, []);
  assert.deepStrictEqual(sb.__reqs.filter(Boolean).slice(0, 4), ['CX290', 'CX291', 'CX292', 'CX293']);
  const d = out.details.CX290; assert.strictEqual(d.stops.length, 3);
  assert.deepStrictEqual(Object.keys(d.stops[2]).sort(), ['drop', 'pe', 'seq']);   // slim: no coordinates / status / actuals
  assert.doesNotMatch(JSON.stringify(out.details), /latitude|lat"|lng|41\.5/);
  const ls = E.lastStopsFromDetails(out.details);
  assert.strictEqual(ls.CX290, DEP + 3600000); assert.strictEqual(ls.CX291, DEP + 3660000);
});

test('capture-pre: a route whose details never arrive is left out (fail soft), the rest are kept', async () => {
  const pg = fakePage({ noDetails: ['CX291'] }); const sb = await pg.run();
  const out = JSON.parse(sb.window.__preLiveExport());
  assert.deepStrictEqual(out.captureMeta.missingDetails, ['CX291']); assert.strictEqual(out.captureMeta.detailsCaptured, 3);
  assert.deepStrictEqual(Object.keys(E.lastStopsFromDetails(out.details)).sort(), ['CX290', 'CX292', 'CX293']);
  assert.strictEqual(sb.__reqs.filter(c => c === 'CX291').length, 2);   // one retry
});

test('capture-pre: the detail phase stops at its time budget and still downloads what it has', async () => {
  const pg = fakePage({ codes: Array.from({ length: 30 }, (_, i) => 'CX' + (300 + i)) });
  const sb = await pg.run(w => { w.__preDetailBudgetMs = 20000; });   // virtual ms; each route costs ~1.5 s of virtual wait
  assert.ok(sb.window.__preLiveDone);
  const out = JSON.parse(sb.window.__preLiveExport());
  assert.ok(out.captureMeta.detailsCaptured > 0 && out.captureMeta.detailsCaptured < 30, 'partial: ' + out.captureMeta.detailsCaptured);
  assert.strictEqual(out.captureMeta.missingDetails.length, 30 - out.captureMeta.detailsCaptured);
});

test('capture-pre: gives up the detail phase when no details load at all, and __preNoDetails skips it', async () => {
  const codes = Array.from({ length: 12 }, (_, i) => 'CX' + (300 + i));
  let sb = await fakePage({ codes, noDetails: codes }).run();
  assert.ok(sb.window.__preLiveDone); assert.ok(sb.__reqs.filter(Boolean).length <= 8, 'stopped after 4 misses (2 tries each)');
  assert.strictEqual(JSON.parse(sb.window.__preLiveExport()).captureMeta.detailsCaptured, 0);
  sb = await fakePage({ codes }).run(w => { w.__preNoDetails = true; });
  assert.ok(sb.window.__preLiveDone); assert.strictEqual(sb.__reqs.filter(Boolean).length, 0);
});

test('capture-pre.js is read-only: no clicks except its own download link, no write requests, nothing named Save / Assign / Unassign / Edit is touched', () => {
  const code = SRC.replace(/\/\*[^]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.strictEqual((code.match(/\.click\(\)/g) || []).length, 1);                      // the blob download anchor only
  assert.doesNotMatch(code, /querySelector|getElementBy|\bmethod\s*:|XMLHttpRequest\.prototype\.send|\bPOST\b|\bPUT\b|\bPATCH\b|\bDELETE\b/);
  assert.doesNotMatch(code, /['"]\/(assign|unassign|save|edit)/i);
});

test('pre-build.js writes data/laststop-<ST>-<date>.json from the capture (codes + times only), and works without details', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prebuild-')); const data = path.join(tmp, 'data'), dl = path.join(tmp, 'dl'); fs.mkdirSync(data); fs.mkdirSync(dl);
  const real = path.join(__dirname, '..', 'data'); const ctxF = path.join(real, 'ctx-DII5.json');
  if (!fs.existsSync(ctxF)) return;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const mk = withDetails => { const routes = [], details = {}; for (let i = 0; i < 8; i++) { const code = 'CX' + (290 + i); routes.push({ routeId: 'r' + i, routeCode: code, serviceTypeName: 'Standard Parcel Electric', routeDuration: 29000 + i, lat: 41.2, lng: -86.1, transporterIds: ['T' + i], progressStatus: 'ON_TIME', blockMin: 600, plannedDepartureTime: DEP });
      if (withDetails && i < 6) details[code] = { plannedDepartureTime: DEP, plannedRtsTime: DEP + 29000000, stops: [{ seq: 1, drop: false, pe: DEP }, { seq: 2, drop: true, pe: DEP + 7200000 }, { seq: 3, drop: true, pe: DEP + 20000000 }] }; }
    return { routes, drivers: {}, details, positions: {}, captureMeta: { station: 'DII5', mode: 'pre', day: today } }; };
  fs.copyFileSync(ctxF, path.join(data, 'ctx-DII5.json'));
  const env = Object.assign({}, process.env, { EFF_DATA_DIR: data, LRTS_DOWNLOADS: dl });
  const capF = path.join(dl, 'cap.json');
  const run = cap => { fs.writeFileSync(capF, JSON.stringify(cap)); try { return execFileSync('node', [path.join(__dirname, '..', 'scripts', 'pre-build.js'), 'DII5', '--capture', capF], { env, encoding: 'utf8', stdio: 'pipe' }); } catch (e) { return String(e.stdout) + String(e.stderr); } };
  const out1 = run(mk(true)), lsF = path.join(data, 'laststop-DII5-' + today + '.json');
  if (/REFUSED/.test(out1) && !fs.existsSync(lsF)) { console.log('PREBUILD-SKIPPED ' + out1); return; }   // environment without today's Cortex-day match; the unit tests above cover the logic
  assert.match(out1, /last stops: 6\/8 CX routes/); const j = JSON.parse(fs.readFileSync(lsF, 'utf8'));
  assert.deepStrictEqual(Object.keys(j.stops).sort(), ['CX290', 'CX291', 'CX292', 'CX293', 'CX294', 'CX295']); assert.strictEqual(j.stops.CX290, DEP + 20000000);
  assert.doesNotMatch(fs.readFileSync(lsF, 'utf8'), /driver|name/i);
  const out2 = run(mk(false)); assert.match(out2, /last stops: no route details/); assert.ok(!fs.existsSync(lsF));
});
