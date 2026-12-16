/* Mock box Chrome for the slow-Cortex tests (Dec 14 2026). Same interface as /workspace/ops-center-build/cdp/cdp-lib.js (connect -> openTab ->
   addInit / navigate / evaluate / url / reload / close, tab.console, tab.loads, tab.crashed). Each "page" is a vm context that runs the injected capture
   script and fakes Cortex: the route list (route-summaries) and one route-details response per detail navigation, after a per-route latency.
   Scenario JSON (env LRTS_MOCK_SCENARIO): { station, day, cx, tx, scale, listMs, latencyMs: {CODE: ms} | defaultMs, navFail, abortOnNav, logFile }
   Time inside the page runs SCALE x faster (virtual clock) so a 10-minute capture replays in seconds. Synthetic data only (no Cortex, no names). */
'use strict';
const fs = require('fs'), vm = require('vm');
const SC = JSON.parse(fs.readFileSync(process.env.LRTS_MOCK_SCENARIO, 'utf8'));
const SCALE = SC.scale || 1, SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
let navFailsLeft = SC.navFail || 0;
const stats = { navCalls: 0, navFailures: 0, detailRequests: 0 }, reqN = {};
function note() { if (SC.logFile) fs.writeFileSync(SC.logFile, JSON.stringify(stats)); }
function routesFor(st) {
  const out = []; const n = SC.cx || 10, tx = SC.tx || 0, base = Date.parse(SC.day + 'T15:00:00Z');
  for (let i = 0; i < n + tx; i++) { const code = (i < n ? 'CX' : 'TX') + (100 + i);
    out.push({ routeId: 'rid-' + st + '-' + code, routeCode: code, routeDuration: 30000, centroid: { latitude: 41.6 + i * 0.001, longitude: -86.2 }, serviceTypeName: 'Standard Parcel',
      transporters: [{ transporterId: 'T' + i, firstName: 'Mock', lastName: 'Driver' + i, blockDurationInMinutes: 600 }], progressStatus: 'IN_PROGRESS', plannedDepartureTime: base }); }
  return out;
}
function makePage(tab, url, session) {
  const t0 = Date.now(), v0 = Date.now();
  const vnow = () => v0 + (Date.now() - t0) * SCALE;
  class VDate extends Date { constructor(...a) { if (a.length) super(...a); else super(vnow()); } static now() { return vnow(); } }
  const timers = new Set();
  const vset = (f, ms) => { const h = setTimeout(() => { timers.delete(h); f(); }, Math.max(0, (ms || 0) / SCALE)); timers.add(h); return h; };
  const pending = new Set();
  const ctx = { console: { log: (...a) => tab.console.push({ t: Date.now(), text: a.join(' ') }), warn: (...a) => tab.console.push({ t: Date.now(), text: a.join(' ') }) },
    sessionStorage: session, setTimeout: vset, clearTimeout: h => { clearTimeout(h); timers.delete(h); }, Date: VDate, Promise, JSON, Math, Object, Array, String, Number, Set, Map, Intl, encodeURIComponent, decodeURIComponent,
    URL, Blob: function () {}, document: { createElement: () => ({ style: {}, click() {}, remove() {} }), body: { appendChild() {} }, documentElement: { appendChild() {} } },
    performance: { setResourceTimingBufferSize() {}, getEntriesByType: () => [] }, XMLHttpRequest: function () {}, PopStateEvent: function (t) { this.type = t; } };
  ctx.window = ctx; ctx.location = { href: url };
  const st = Object.keys(SA).find(k => url.indexOf(SA[k]) >= 0) || 'DII5', routes = routesFor(st);
  const respond = (u, body, ms, cancelOnNav) => { const h = vset(() => { pending.delete(h); ctx.fetch(u); }, ms); if (cancelOnNav) pending.add(h); ctx.__bodies[u] = body; };
  ctx.__bodies = {};
  ctx.fetch = u => Promise.resolve({ url: u, clone: () => ({ json: () => Promise.resolve(ctx.__bodies[u]) }) });
  const route = () => { const href = ctx.location.href;
    if (SC.abortOnNav) { pending.forEach(h => { clearTimeout(h); timers.delete(h); }); pending.clear(); }
    const m = /\/dv\/routes\/([^?]+)/.exec(href);
    if (!m) { respond('https://mock/route-summaries?x=' + Date.now(), { routes }, SC.listMs || 800, false); return; }
    const r = routes.find(x => x.routeId === decodeURIComponent(m[1])); if (!r) return;
    stats.detailRequests++; note();
    reqN[r.routeCode] = (reqN[r.routeCode] || 0) + 1;
    let lat = (SC.latencyMs && SC.latencyMs[r.routeCode] != null) ? SC.latencyMs[r.routeCode] : (SC.defaultMs || 1000);
    if (Array.isArray(lat)) lat = lat[Math.min(reqN[r.routeCode] - 1, lat.length - 1)];   // per request: [first, second, ...]
    const dep = Date.parse(SC.day + 'T15:00:00Z');
    const stops = []; for (let i = 1; i <= 20; i++) stops.push({ sequenceNumber: i, status: i < 8 ? 'COMPLETED' : 'NOT_STARTED', plannedEndTime: dep + i * 240000, actualEndTime: i < 8 ? dep + i * 250000 : null, tasks: [{ type: 'DROP_OFF' }] });
    respond('https://mock/route-details/' + r.routeId + '?x=' + Date.now(), { rmsRouteDetails: { routeCode: r.routeCode, routeId: r.routeId, plannedDepartureTime: dep, plannedRtsTime: dep + 6 * 3600000, routeStatus: 'IN_PROGRESS', stops } }, lat, true);
  };
  ctx.history = { state: null, pushState: (s, t, u) => { ctx.location.href = new URL(u, 'https://logistics.amazon.com').href; } };
  ctx.dispatchEvent = () => { route(); return true; };
  vm.createContext(ctx);
  return { ctx, kill: () => { timers.forEach(h => clearTimeout(h)); timers.clear(); }, start: () => { if (tab.init) vm.runInContext(tab.init, ctx); route(); } };
}
function mkSession() { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } }; }
class Tab {
  constructor(b) { this.b = b; this.console = []; this.crashed = false; this.loads = 0; this.page = null; this.session = mkSession(); this.lastUrl = null; }
  async addInit(src) { this.init = src; return 'init1'; }
  async navigate(url) { stats.navCalls++; note();
    if (navFailsLeft > 0) { navFailsLeft--; stats.navFailures++; note(); throw new Error('navigate failed: net::ERR_TIMED_OUT'); }
    if (this.page) this.page.kill(); this.lastUrl = url; this.page = makePage(this, url, this.session); this.loads++; this.page.start(); return {}; }
  async reload() { return this.navigate(this.lastUrl); }
  async evaluate(expr) { if (!this.page) throw new Error('no page'); let v = vm.runInContext(expr, this.page.ctx); if (v && typeof v.then === 'function') v = await v; return v; }
  async url() { return this.page ? this.page.ctx.location.href : null; }
  async close() { if (this.page) this.page.kill(); this.page = null; }
}
async function connect() { const b = { version: 'mock-chrome', port: 0, tabs: [], async openTab() { const t = new Tab(b); b.tabs.push(t); return t; }, async close() { for (const t of b.tabs) await t.close(); } }; return b; }
module.exports = { connect, sweepStale: async () => [], stats };
