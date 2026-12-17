'use strict';
// Lifetime routes per driver (Dispatch Board flags drivers under 30). Clifford approved a weekly pull, 2026-12-17.
// Source: Cortex Performance > Supplementary Reports > "TWF Dashboard" (/performance/interactive-report), an embedded QuickSight
// dashboard; sheet tab "Tenured Workforce DAs Report". Its table rows arrive as JSON over QuickSight's websocket
// ({ data: [{ group: [12 values], current: { metrics: { lifetime_routes, routes_in_week } } }] }), so the collector just listens.
// Read-only: it opens the report and clicks the report's own sheet tab; nothing is exported, downloaded or changed.
// Keeps, per driver, the newest week: name, transporter id, lifetime routes, routes that week. Never keeps Amazon employee ids.
// Runs daily at 6:15 AM ET but only writes when a newer week shows up (so in practice once a week).
const fs = require('fs'), path = require('path');
const { SHEETS, env } = require('../config');
const URL_ = 'https://logistics.amazon.com/performance/interactive-report';
const COLS = ['dsp_code', 'station_code', 'reporting_year', 'reporting_week', 'amazonemployeeid', 'transporter_id', 'da_name', 'days_since_last_delivery', 'delivery_status', 'driver_status', 'tenure_status', 'week_end'];
const HEAD = ['station', 'transporter_id', 'driver_name', 'lifetime_routes', 'routes_in_week', 'week_end', 'reporting_week', 'tenure_status', 'driver_status', 'pulled_at'];
// Also hook WebSocket inside every frame (the QuickSight iframe included), in case the frames are not visible to page.on('websocket').
const WS_HOOK = `(() => { if (window.__twfFrames) return; window.__twfFrames = []; const W = window.WebSocket; if (!W) return;
  window.WebSocket = function (u, p) { const ws = p === undefined ? new W(u) : new W(u, p);
    ws.addEventListener('message', e => { const d = typeof e.data === 'string' ? e.data : ''; if (d.length > 200 && /lifetime_routes|"group"/.test(d)) window.__twfFrames.push(d); }); return ws; };
  window.WebSocket.prototype = W.prototype; Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }); })();`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// rows from any QuickSight frames -> newest week per driver
function reduce(frames, pulledAt) {
  const by = {};
  for (const f of frames) {
    let j; try { j = typeof f === 'string' ? JSON.parse(f) : f; } catch (e) { continue; }
    const rows = j && Array.isArray(j.data) ? j.data : null; if (!rows) continue;
    for (const r of rows) {
      const g = r && r.group, m = r && r.current && r.current.metrics;
      if (!Array.isArray(g) || g.length !== COLS.length || !m || m.lifetime_routes == null) continue;
      const o = {}; COLS.forEach((k, i) => { o[k] = g[i] == null ? '' : String(g[i]); });
      if (!/^DII[45]$/i.test(o.station_code) || !o.transporter_id) continue;     // column order check
      const k = o.station_code.toUpperCase() + '|' + o.transporter_id, wk = o.week_end || (o.reporting_year + '-W' + o.reporting_week);
      if (by[k] && by[k].wk >= wk) continue;
      by[k] = { wk, row: [o.station_code.toUpperCase(), o.transporter_id, o.da_name.replace(/\s+/g, ' ').trim(), String(+m.lifetime_routes), m.routes_in_week == null ? '' : String(+m.routes_in_week), o.week_end, o.reporting_year + '-W' + o.reporting_week, o.tenure_status, o.driver_status, pulledAt] };
    }
  }
  return Object.values(by).map(x => x.row).sort((a, b) => a[0].localeCompare(b[0]) || a[2].localeCompare(b[2]));
}

async function capture(browser, { url = URL_, maxMs = 120000, quietMs = 8000 } = {}) {
  const tab = await browser.openTab({ initScript: WS_HOOK }), page = tab.page, frames = [];
  let last = Date.now();
  const onWs = ws => ws.on('framereceived', e => { const p = typeof e.payload === 'string' ? e.payload : ''; if (p.length > 200 && /lifetime_routes|"group"/.test(p)) { frames.push(p); last = Date.now(); } });
  page.on('websocket', onWs);
  try {
    await tab.goto(url);
    const t0 = Date.now(); let clicked = false;
    for (;;) {
      await sleep(1000);
      if (tab.signInWall()) return { signIn: true };
      if (!clicked) for (const fr of page.frames()) {
        const t = fr.getByText('Tenured Workforce DAs Report', { exact: false }).first();
        if (await t.count().catch(() => 0)) { await t.click({ timeout: 10000 }).catch(() => {}); clicked = true; last = Date.now(); break; }
      }
      for (const fr of page.frames()) { const got = await fr.evaluate('(window.__twfFrames || []).splice(0)').catch(() => []); if (got.length) { frames.push(...got); last = Date.now(); } }
      const rows = reduce(frames, '');
      if (clicked && rows.length && Date.now() - last > quietMs) break;
      if (Date.now() - t0 > maxMs) return rows.length ? { frames, partial: true } : { error: clicked ? 'no report rows arrived' : 'report tab not found' };
    }
    return { frames };
  } finally { page.off('websocket', onWs); await tab.close(); }
}

async function run({ browser, sink, log = () => {}, dataDir = env('DATA_DIR', '/tmp'), url, now = Date.now() }) {
  const c = await capture(browser, { url });
  if (c.signIn) { log('lifetime-routes: Cortex sign-in needed'); return { signIn: true }; }
  if (c.error) { log('lifetime-routes: ' + c.error); return { error: c.error }; }
  const rows = reduce(c.frames, new Date(now).toISOString());
  const newest = rows.reduce((w, r) => r[5] > w ? r[5] : w, '');
  const sf = path.join(dataDir, 'lifetime-routes.json'); let st = {}; try { st = JSON.parse(fs.readFileSync(sf, 'utf8')); } catch (e) {}
  const stations = [...new Set(rows.map(r => r[0]))].join('+');
  if (st.newest === newest && st.n === rows.length) { log(`lifetime-routes: no newer week (${newest}, ${rows.length} drivers)`); return { unchanged: true }; }
  await sink.write(SHEETS.lateRts, [{ op: 'replaceRows', tab: 'LifetimeRoutes', startRow: 1, width: HEAD.length, values: [HEAD].concat(rows) }], 'lifetime-routes');
  fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(sf, JSON.stringify({ newest, n: rows.length }), { mode: 0o600 });
  log(`lifetime-routes: ${rows.length} drivers (${stations}), newest week ending ${newest}, ${rows.filter(r => +r[3] < 30).length} under 30 lifetime routes${c.partial ? ' (report still loading at the time limit)' : ''}`);
  return { rows };
}
module.exports = { run, reduce, capture, COLS, HEAD };
