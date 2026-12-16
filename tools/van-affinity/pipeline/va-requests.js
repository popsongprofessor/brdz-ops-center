#!/usr/bin/env node
/* Van Affinity Refresh requests (Dec 13 2026, Clifford pt228u). No browser, no Cortex. Connector-only part of the page's Refresh button.

   The page's Refresh button files TWO rows on the Late RTS Requests Form (same Form and sheet the Late RTS Update button uses):
     1. DRIVERS  type=refresh, mode=pre (before 12:15 PM station time) or live (from 12:15 PM), requested_by="van-affinity:<V id>"
                 -> the existing "Late RTS manual Update watcher" handles it unchanged (Cortex pull through the shared browser lock).
     2. VANS     type=va_fleet, request_id="V...", station, requested_by="van-affinity"
                 -> THIS script (step "Van Affinity Fleet refresh" in the same watcher routine). Late RTS code ignores any type but refresh / status.
   The Late RTS watcher answers (1) in RequestStatus; this script answers (2) in RequestStatus, type "va_fleet".

   node pipeline/va-requests.js check [--now ISO]
       gviz reads only (Requests, RequestStatus, Van Affinity Status). Prints a write_range for RequestStatus rows to APPEND, then
         RESULT: FLEET-RUN STATIONS=DII5[,DII4]   exit 0  -> run pipeline/fleet-refresh.js for those stations, then run "check" again (it marks them done)
         RESULT: NOTHING TO RUN (...)              exit 2
   node pipeline/va-requests.js file --station DII5 [--dry-run]
       Files the same two rows from the box (for the scheduled 9:00 / 9:30 / 10:00 (/ 10:30 DII4) routine). Posts to the Form, then confirms the rows on the Requests sheet.
   Statuses: running -> done | failed (running > 15 min) | expired (never answered in 30 min) | rejected (no-route day). Fleet "done" = Status.fleet_updated_at >= the request.
   Env for tests: VA_FAKE_NOW, VA_TEST_DIR (reads <dir>/<Tab>.csv instead of Google), VA_FORM_URL (Form POST target), VA_OUT (work dir). */
'use strict';
const fs = require('fs'), path = require('path');
const LRTS_DATA = '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg', REQ_SHEET = '1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk', VA_SHEET = '1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0';
const FORM_URL = process.env.VA_FORM_URL || 'https://docs.google.com/forms/d/e/1FAIpQLSeIeeHbMcmjc2lhjxXbq2MyFAUyp0jqce4I_hfysEZomhgomQ/formResponse';
const ENTRY = { request_id: '1354800079', type: '1652042874', station: '491494939', route_code: '899486395', status: '92776573', rescuer: '642649876', mode: '979747064', requested_by: '1068644355', client_epoch: '693955874' };
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const ST_LIST = ['DII5', 'DII4'], TYPE = 'va_fleet', EXPIRE_MIN = 30, RUNNING_FAIL_MIN = 15, TERMINAL = ['done', 'failed', 'expired', 'merged', 'rejected'];
const LIVE_FROM = 12 * 60 + 15;   // station-local minute: before = pre-loadout pull, from = on-the-road pull (what the Van Affinity page reads)

function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false; text = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f !== '' || row.length) { row.push(f); rows.push(row); } return rows;
}
function objects(rows) { if (!rows.length) return []; const h = rows[0].map(x => String(x).trim().toLowerCase()); return rows.slice(1).map(r => { const o = {}; h.forEach((k, i) => { o[k] = r[i] === undefined ? '' : String(r[i]); }); return o; }); }
function parts(ms, tz) { const o = {}; new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; }); return { date: o.year + '-' + o.month + '-' + o.day, min: +o.hour * 60 + +o.minute }; }
function clockTxt(ms, tz) { return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)); }
function noRouteDay(date) {
  const [y, m, d] = date.split('-').map(Number);
  if (m === 7 && d === 4) return 'Independence Day'; if (m === 12 && d === 25) return 'Christmas'; if (m === 12 && d === 26) return 'Dec 26'; if (m === 1 && d === 1) return "New Year's Day";
  if (m === 11) { const first = new Date(Date.UTC(y, 10, 1)).getUTCDay(); const th = 1 + ((4 - first + 7) % 7) + 21; if (d === th) return 'Thanksgiving'; }
  return null;
}
function reqMs(r) { const c = Number(r.client_epoch); if (isFinite(c) && c > 1e11) return c; const t = Date.parse(r.timestamp || ''); return isFinite(t) ? t : NaN; }

/* Pure decision: Requests rows + RequestStatus rows + Van Affinity Status rows (arrays of objects, lower-case keys) -> rows to append + stations to run. */
function decide(req, stat, status, now) {
  const iso = new Date(now).toISOString(), last = {}, out = [], run = [], lines = [], seen = {};
  stat.forEach(s => { if (s.request_id) last[s.request_id] = s; });
  ST_LIST.forEach(st => {
    const tz = TZ[st], today = parts(now, tz).date;
    const fleetAt = status.filter(r => String(r.station).toUpperCase() === st && r.date === today).map(r => Date.parse(r.fleet_updated_at)).filter(isFinite).sort((a, b) => b - a)[0];
    const open = [];
    req.forEach(r => {
      if (String(r.type).toLowerCase() !== TYPE || !r.request_id || seen[r.request_id] || String(r.station).toUpperCase() !== st) return; seen[r.request_id] = 1;
      const ms = reqMs(r); if (!isFinite(ms)) return;
      const cur = last[r.request_id] && String(last[r.request_id].status);
      if (cur && TERMINAL.indexOf(cur) >= 0) return;
      open.push({ id: r.request_id, ms, cur, curAt: last[r.request_id] ? Date.parse(last[r.request_id].status_at_iso) : NaN, date: parts(ms, tz).date });
    });
    const mark = (q, s, detail) => out.push([q.id, TYPE, st, q.date, s, iso, detail]);
    const go = [];
    open.forEach(q => {
      const since = q.cur === 'running' && isFinite(q.curAt) ? q.curAt : q.ms;   // once marked running, the box's own clock is the reference (the browser clock may be a few minutes off)
      if (isFinite(fleetAt) && fleetAt >= since) return mark(q, 'done', 'answered by the Fleet rebuild at ' + clockTxt(fleetAt, tz));
      if (q.cur === 'running') {
        if (isFinite(q.curAt) && now - q.curAt > RUNNING_FAIL_MIN * 60000) return mark(q, 'failed', 'the Fleet rebuild started ' + clockTxt(q.curAt, tz) + ' did not update the Fleet tab');
        lines.push(st + ': ' + q.id + ' is already running; leaving it'); return;
      }
      if (now - q.ms > EXPIRE_MIN * 60000) return mark(q, 'expired', 'not answered within ' + EXPIRE_MIN + ' min');
      const nr = noRouteDay(q.date); if (nr) return mark(q, 'rejected', 'no-route day (' + nr + ')');
      go.push(q);
    });
    if (go.length) { run.push(st); go.forEach(q => mark(q, 'running', 'rebuilding Fleet from the sign-out sheet')); }
  });
  return { out, run, lines };
}

async function fetchTab(id, tab) {
  if (process.env.VA_TEST_DIR) { const f = path.join(process.env.VA_TEST_DIR, tab + '.csv'); return fs.existsSync(f) ? parseCsv(fs.readFileSync(f, 'utf8')) : []; }
  const res = await fetch('https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv&headers=1&sheet=' + encodeURIComponent(tab) + '&_=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error(tab + ': HTTP ' + res.status);
  const t = await res.text(); if (/^\s*<(!doctype|html)/i.test(t)) throw new Error(tab + ': not shared'); return parseCsv(t);
}
const nowMs = () => process.env.VA_FAKE_NOW ? Date.parse(process.env.VA_FAKE_NOW) : Date.now();

/* Rows the page would file (page and box share this shape). */
function requestRows(station, now, id, driversMode) {
  const rows = [{ request_id: id, type: TYPE, station, route_code: '', status: '', rescuer: '', mode: '', requested_by: 'van-affinity', client_epoch: now }];
  if (driversMode) rows.push({ request_id: 'R' + id.slice(1) + 'd', type: 'refresh', station, route_code: '', status: '', rescuer: '', mode: driversMode, requested_by: 'van-affinity:' + id, client_epoch: now });
  return rows;
}
async function postRow(fields) {
  const body = new URLSearchParams(); Object.keys(ENTRY).forEach(k => body.append('entry.' + ENTRY[k], fields[k] === undefined ? '' : String(fields[k])));
  const res = await fetch(FORM_URL, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
  if (res.status >= 400) throw new Error('Form POST HTTP ' + res.status);
}

module.exports = { decide, parseCsv, objects, parts, noRouteDay, requestRows, reqMs, TYPE, ENTRY, TZ, LIVE_FROM, EXPIRE_MIN, RUNNING_FAIL_MIN, LRTS_DATA, REQ_SHEET, VA_SHEET };

if (require.main === module) (async () => {
  const cmd = process.argv[2], a = process.argv.slice(3), arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  const now = arg('now') ? Date.parse(arg('now')) : nowMs();
  if (cmd === 'check') {
    const [req, stat, status] = await Promise.all([fetchTab(REQ_SHEET, 'Requests'), fetchTab(LRTS_DATA, 'RequestStatus'), fetchTab(VA_SHEET, 'Status')]);
    if (!stat.length || stat[0][0] !== 'request_id') { console.log('Could not read RequestStatus header; not doing anything.'); process.exit(1); }
    if (!req.length || !req[0].some(h => String(h).trim().toLowerCase() === 'request_id')) { console.log('Could not read the Requests sheet; not doing anything.'); process.exit(1); }
    const d = decide(objects(req), objects(stat), objects(status), now);
    d.lines.forEach(l => console.log(l));
    if (d.out.length) {
      const dir = process.env.VA_OUT || path.join(__dirname, '..', 'runs', parts(now, TZ.DII5).date); fs.mkdirSync(dir, { recursive: true });
      const vals = path.join(dir, 'va-request-check-values.json'); fs.writeFileSync(vals, JSON.stringify(d.out));
      console.log('MARK ' + d.out.length + ' request(s): ' + d.out.map(o => o[2] + ' ' + o[0] + '=' + o[4]).join(', '));
      console.log('write_range  : namespace user-Google-sheets, spreadsheetId ' + LRTS_DATA + ', sheet "RequestStatus", cells "A' + (stat.length + 1) + '", values "$file:' + vals + '", parseInput false');
      console.log('(append only: never edit existing RequestStatus rows)');
    }
    if (d.run.length) { console.log('RESULT: FLEET-RUN STATIONS=' + d.run.join(',')); process.exit(0); }
    console.log('RESULT: NOTHING TO RUN' + (d.lines.length ? ' (see above)' : d.out.length ? ' (only status rows to write)' : ' (no open Van Affinity Refresh requests)')); process.exit(2);
  } else if (cmd === 'file') {
    const st = arg('station'); if (!TZ[st]) { console.error('usage: file --station DII5|DII4 [--dry-run]'); process.exit(2); }
    const p = parts(now, TZ[st]), nr = noRouteDay(p.date); if (nr) { console.log('no-route day (' + nr + '); nothing filed'); process.exit(0); }
    const id = 'V' + now.toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    const rows = requestRows(st, now, id, p.min < LIVE_FROM ? 'pre' : 'live');
    if (a.includes('--dry-run')) { console.log(JSON.stringify(rows, null, 1)); process.exit(0); }
    for (const r of rows) await postRow(r);
    const end = Date.now() + 30000; let ok = false;
    while (Date.now() < end && !ok) { const have = objects(await fetchTab(REQ_SHEET, 'Requests')).map(r => r.request_id); ok = rows.every(r => have.indexOf(r.request_id) >= 0); if (!ok) await new Promise(r => setTimeout(r, 2000)); }
    console.log((ok ? 'FILED ' : 'NOT CONFIRMED ') + rows.map(r => r.type + ' ' + r.request_id + (r.mode ? ' ' + r.mode : '')).join(', ')); process.exit(ok ? 0 : 1);
  } else { console.error('usage: va-requests.js check | file --station DII5|DII4 [--dry-run]'); process.exit(2); }
})().catch(e => { console.error('va-requests failed: ' + e.message); process.exit(1); });
