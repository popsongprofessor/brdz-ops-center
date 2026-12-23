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
// The report link from Performance > Supplementary Reports > TWF Dashboard (the id is the dashboard's, not a token). Station is a URL setting.
const DASHBOARD_ID = 'd0cc2633-ae5d-49e9-8b4d-514959af1b8e';
const reportUrl = (st, origin = 'https://logistics.amazon.com') => `${origin}/performance/interactive-report?dashboardId=${DASHBOARD_ID}&companyId=BRDZ&station=${st}`;
const COLS = ['dsp_code', 'station_code', 'reporting_year', 'reporting_week', 'amazonemployeeid', 'transporter_id', 'da_name', 'days_since_last_delivery', 'delivery_status', 'driver_status', 'tenure_status', 'week_end'];
const HEAD = ['station', 'transporter_id', 'driver_name', 'lifetime_routes', 'routes_in_week', 'week_end', 'reporting_week', 'tenure_status', 'driver_status', 'pulled_at'];
// Also hook WebSocket inside every frame (the QuickSight iframe included), in case the frames are not visible to page.on('websocket').
const WS_HOOK = `(() => { if (window.__twfFrames) return; window.__twfFrames = []; const W = window.WebSocket; if (!W) return;
  window.WebSocket = function (u, p) { const ws = p === undefined ? new W(u) : new W(u, p);
    ws.addEventListener('message', e => { const d = typeof e.data === 'string' ? e.data : ''; if (d.length > 200 && /lifetime_routes|"group"/.test(d)) window.__twfFrames.push(d); }); return ws; };
  window.WebSocket.prototype = W.prototype; Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }); })();`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// A QuickSight metric can be a number, text ("1,234") or an object wrapping the value under a known key: unwrap to a finite number,
// else NaN (an unknown shape is refused and its key/type outline saved, never guessed).
function num(v, depth = 0) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') { const t = v.replace(/,/g, '').trim(); return t !== '' && isFinite(+t) ? +t : NaN; }
  if (v && typeof v === 'object' && depth < 3) {
    for (const k of ['value', 'v', 'sum', 'number', 'formattedValue', 'raw']) if (k in v) { const n = num(v[k], depth + 1); if (isFinite(n)) return n; }
  }
  return NaN;
}
const shape = v => v === null ? 'null' : Array.isArray(v) ? [shape(v[0])] : typeof v === 'object' ? Object.fromEntries(Object.keys(v).slice(0, 20).map(k => [k, shape(v[k])])) : typeof v;
// rows from any QuickSight frames -> newest week per driver
function reduce(frames, pulledAt) {
  const by = {};
  for (const f of frames) {
    let j; try { j = typeof f === 'string' ? JSON.parse(f) : f; } catch (e) { continue; }
    const rows = j && Array.isArray(j.data) ? j.data : null; if (!rows) continue;
    for (const r of rows) {
      const g = r && r.group, raw = r && r.current && r.current.metrics;
      // QuickSight labels metrics "<field id>.lifetime_routes"; match by the name at the end
      const pick = n => { if (!raw) return null; if (raw[n] != null) return raw[n]; const k = Object.keys(raw).find(x => x.endsWith('.' + n)); return k ? raw[k] : null; };
      const m = { lifetime_routes: pick('lifetime_routes'), routes_in_week: pick('routes_in_week') };
      if (!Array.isArray(g) || g.length !== COLS.length || m.lifetime_routes == null) continue;
      const o = {}; COLS.forEach((k, i) => { o[k] = g[i] == null ? '' : String(g[i]); });
      if (!/^DII[45]$/i.test(o.station_code) || !o.transporter_id) continue;     // column order check
      const k = o.station_code.toUpperCase() + '|' + o.transporter_id, wk = o.week_end || (o.reporting_year + '-W' + o.reporting_week);
      if (by[k] && by[k].wk >= wk) continue;
      by[k] = { wk, sample: raw, row: [o.station_code.toUpperCase(), o.transporter_id, o.da_name.replace(/\s+/g, ' ').trim(), String(num(m.lifetime_routes)), m.routes_in_week == null ? '' : String(num(m.routes_in_week)), o.week_end, o.reporting_year + '-W' + o.reporting_week, o.tenure_status, o.driver_status, pulledAt] };
    }
  }
  const vals = Object.values(by); reduce.lastSample = vals.length ? vals[0].sample : null;
  return vals.map(x => x.row).sort((a, b) => a[0].localeCompare(b[0]) || a[2].localeCompare(b[2]));
}

async function capture(browser, { url, maxMs = 150000, quietMs = 8000 } = {}) {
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
        // the QuickSight sheet tab itself (role=tab); a plain text match can hit a non-clickable label
        const t = fr.getByRole('tab', { name: /Tenured Workforce DAs/i }).first();
        if (await t.count().catch(() => 0)) { const ok = await t.click({ timeout: 10000 }).then(() => true, () => false); if (ok) { clicked = true; last = Date.now(); break; } }
      }
      for (const fr of page.frames()) { const got = await fr.evaluate('(window.__twfFrames || []).splice(0)').catch(() => []); if (got.length) { frames.push(...got); last = Date.now(); } }
      const rows = reduce(frames, '');
      if (clicked && rows.length && Date.now() - last > quietMs) break;
      if (Date.now() - t0 > maxMs) return rows.length ? { frames, partial: true } : { error: clicked ? 'no report rows arrived' : 'report tab not found' };
    }
    return { frames };
  } finally { page.off('websocket', onWs); await tab.close(); }
}

async function run({ browser, sink, log = () => {}, dataDir = env('DATA_DIR', '/tmp'), origin, now = Date.now(), stations = ['DII5', 'DII4'] }) {
  const frames = [], notes = []; let partial = false;
  for (const st of stations) {
    const c = await capture(browser, { url: reportUrl(st, origin) });
    if (c.signIn) { log('lifetime-routes: Cortex sign-in needed'); return { signIn: true }; }
    if (c.error) { notes.push(`${st}: ${c.error}`); continue; }
    frames.push(...c.frames); partial = partial || !!c.partial;
  }
  const rows = reduce(frames, new Date(now).toISOString()).filter(r => stations.includes(r[0]));
  if (!rows.length) {
    if (frames.length) { const f = path.join(dataDir, 'lifetime-routes-unread.json'); fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(frames.slice(0, 3)).slice(0, 400000), { mode: 0o600 }); notes.push(frames.length + ' frame(s) came in but no rows matched; kept in ' + f); }
    log('lifetime-routes: no rows (' + notes.join('; ') + ')'); return { error: notes.join('; ') || 'no rows' };
  }
  const bad = rows.filter(r => !isFinite(+r[3]) || r[3] === '');
  if (bad.length) {   // never write NaN counts; keep one redacted metrics sample (keys and value types only) to see the shape
    const f = path.join(dataDir, 'lifetime-routes-shape.json'); fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(f, JSON.stringify(shape(reduce.lastSample || null)), { mode: 0o600 });
    log(`lifetime-routes: REFUSED, ${bad.length} of ${rows.length} rows have no numeric lifetime routes (metric shape kept in ${f}); nothing written`);
    return { error: 'lifetime routes not numeric' };
  }
  const newest = rows.reduce((w, r) => r[5] > w ? r[5] : w, ''), got = [...new Set(rows.map(r => r[0]))];
  const sf = path.join(dataDir, 'lifetime-routes.json'); let state = {}; try { state = JSON.parse(fs.readFileSync(sf, 'utf8')); } catch (e) {}
  const sig = got.join('+') + '|' + newest + '|' + rows.length;
  if (state.sig === sig) {   // same week as last write: skip, unless the tab is empty (e.g. the last pull was only a dry run)
    let has = true; try { has = (await sink.read(SHEETS.lateRts, 'LifetimeRoutes')).slice(1).some(r => r && r[0]); } catch (e) {}
    if (has) { log(`lifetime-routes: no newer week (${sig})`); return { unchanged: true }; }
    log('lifetime-routes: same week but the LifetimeRoutes tab has no rows, writing again');
  }
  // a station that failed this run keeps its rows from the tab, so one bad read never wipes the other station
  let keep = []; const missing = stations.filter(s => !got.includes(s));
  if (missing.length) { try { keep = (await sink.read(SHEETS.lateRts, 'LifetimeRoutes')).slice(1).filter(r => missing.includes(r[0])); } catch (e) {} }
  await sink.write(SHEETS.lateRts, [{ op: 'replaceRows', tab: 'LifetimeRoutes', startRow: 1, width: HEAD.length, values: [HEAD].concat(rows, keep) }], 'lifetime-routes');
  if (!sink.dryRun) { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(sf, JSON.stringify({ sig }), { mode: 0o600 }); }   // a dry run never marks the week as written
  const per = got.map(s => { const r = rows.filter(x => x[0] === s); return `${s} ${r.length} drivers, ${r.filter(x => +x[3] < 30).length} under 30`; }).join('; ');
  log(`lifetime-routes: ${per}; newest week ending ${newest}${notes.length ? ' (' + notes.join('; ') + ')' : ''}${partial ? ' (report still loading at the time limit)' : ''}`);
  return { rows };
}
module.exports = { run, reduce, capture, reportUrl, COLS, HEAD };
