process.on('unhandledRejection', e => { console.log('FAIL - unhandled rejection in the capture script: ' + (e && e.message)); process.exit(1); });
// Capture script: sessionStorage progress is keyed by run id. Local mock only (no browser, no Cortex).
const fs = require('fs'), vm = require('vm');
const SRC = fs.readFileSync(process.argv[2] || require('path').join(__dirname, '../../pipeline/capture-onroad.js'), 'utf8');
const results = []; const check = (n, ok, x) => { results.push(ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); };
function mkSession(init) { const m = new Map(Object.entries(init || {})); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, keys: () => [...m.keys()] }; }
function run(session, win, runId) {
  const logs = [];
  const src = SRC.replace("'__LRTS_RUN_ID__'", "'" + runId + "'");
  const ctx = Object.assign({
    sessionStorage: session, console: { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push('WARN ' + a.join(' ')) },
    location: { href: 'https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=2026-12-07&serviceAreaId=ee398185-5f7b-4242-b63b-7defc3651b01' },
    URL: class U extends URL { static createObjectURL() { return 'blob:x'; } static revokeObjectURL() {} }, document: { createElement: () => ({ style: {}, click() {}, remove() {} }), body: { appendChild() {} }, documentElement: { appendChild() {} } }, setTimeout, clearTimeout, Promise, Date, Blob: function () {}, history: { pushState() {} }, XMLHttpRequest: function () {}, Event: function () {}, PopStateEvent: function () {}, dispatchEvent() {},
  }, win || {});
  ctx.window = ctx; ctx.window.fetch = () => new Promise(() => {});
  vm.createContext(ctx);
  try { vm.runInContext(src, ctx); } catch (e) { logs.push('ERR ' + e.message); }
  return { logs, ctx };
}
const oldCap = JSON.stringify({ routes: { CX1: { routeCode: 'CX1' } }, drivers: {}, details: { CX1: { capturedAt: 1, stops: [] } }, positions: {}, urls: {}, n: 5, tried: {} });
// 1. earlier run saved progress under old un-keyed store and under a previous run id
let ss = mkSession({ '__lrtsLiveCap_DII5': oldCap, '__lrtsLiveCap_DII5_2026-12-07-1310': oldCap });
let r = run(ss, {}, '2026-12-07-1410');
check('new run ignores earlier runs\' sessionStorage progress (fresh capture)', r.logs.some(l => /hook installed \(fresh capture, run 2026-12-07-1410\)/.test(l)), r.logs.join(' | '));
check('earlier runs\' saved progress is cleared', !ss.keys().some(k => k !== '__lrtsLiveCap_DII5_2026-12-07-1410' && k.startsWith('__lrtsLiveCap_DII5')), ss.keys().join(','));
// 2. same run reloads: its own progress is restored
ss = mkSession({ '__lrtsLiveCap_DII5_2026-12-07-1410': oldCap });
r = run(ss, {}, '2026-12-07-1410');
check('same run after an accidental reload restores its own progress', r.logs.some(l => /restored this run's earlier progress from sessionStorage, run 2026-12-07-1410/.test(l)), r.logs.join(' | '));
// 3. in-memory progress from another run
ss = mkSession({});
r = run(ss, { __lrCap: JSON.parse(oldCap), __lrCapRunKey: '__lrtsLiveCap_DII5_2026-12-07-1310' }, '2026-12-07-1410');
check('in-memory progress from another run is ignored', r.logs.some(l => /fresh capture, run 2026-12-07-1410/.test(l)) && Object.keys(r.ctx.window.__lrCap.details || {}).length === 0, r.logs.join(' | '));
// 4. unstamped script (placeholder left) -> 'norun' key, still no restore from old un-keyed store
ss = mkSession({ '__lrtsLiveCap_DII5': oldCap });
r = run(ss, {}, '__LRTS_RUN_ID__');
check('unstamped script does not restore the old un-keyed store', r.logs.some(l => /fresh capture, run norun/.test(l)), r.logs.join(' | '));
// 5. reload recovery: re-pasting the script after a reload resumes this run's saved progress fast (no 16 s route-list settle wait) and keeps the keyed store
(async () => {
  const resumeCap = JSON.stringify({ routes: { CX1: { routeCode: 'CX1', routeId: 'a', transporterIds: [] }, CX2: { routeCode: 'CX2', routeId: 'b', transporterIds: [] } }, drivers: {}, details: { CX1: { capturedAt: 1, stops: [] } }, positions: {}, urls: {}, n: 5, tried: {} });
  const ss2 = mkSession({ '__lrtsLiveCap_DII5_2026-12-07-1410': resumeCap });
  const r2 = run(ss2, {}, '2026-12-07-1410');
  await new Promise(res => setTimeout(res, 1500));
  check('reload recovery: re-paste restores this run\'s progress and starts on the missing routes within 1.5 s', r2.logs.some(l => /restored this run's earlier progress/.test(l)) && r2.logs.some(l => /route list: 2 routes, 2 CX to open/.test(l)) && true, r2.logs.join(' | '));
  check('reload recovery: the details already captured this run are kept after the re-paste', r2.logs.some(l => /\[1\/1\]/.test(l)) || r2.ctx.window.__lrCap.details.CX1 !== undefined, '');
  const ss3 = mkSession({ '__lrtsLiveCap_DII5_2026-12-07-1310': resumeCap });
  const r3 = run(ss3, {}, '2026-12-07-1410');
  await new Promise(res => setTimeout(res, 1500));
  check('a NEW run does not skip the settle wait or resume an earlier run (no "route list:" within 1.5 s, empty capture)', !r3.logs.some(l => /route list:/.test(l)) && Object.keys(r3.ctx.window.__lrCap.routes).length === 0, r3.logs.join(' | '));
  const ok = results.filter(Boolean).length; console.log(ok + '/' + results.length + ' passed'); process.exit(ok === results.length ? 0 : 1);
})();
