/* Shared helpers for the on-the-road run kit (see ../ONROAD-RUN.md). No secrets, no Cortex access. */
'use strict';
const fs = require('fs'), path = require('path'), https = require('https');
const S = require('./sheet-store.js');

const ROOT = path.resolve(__dirname, '..');
const RUNS = process.env.LRTS_RUNS ? path.resolve(process.env.LRTS_RUNS) : path.join(ROOT, 'runs');   // LRTS_RUNS = other runs root (tests only)
const LOCK = path.join(RUNS, 'LOCK.json');
const DOWNLOADS = process.env.LRTS_DOWNLOADS || '/home/box/Downloads';
const DRYRUN_DIR = '/workspace/ops-center-build/dryrun';
const TZ = S.TZ;
const ST_LIST = ['DII5', 'DII4'];                       // DII5 first: its window closes first (10:30 PM ET = 9:30 PM CT)
// On-road windows, station-local minutes after midnight (inclusive): 12:15 PM to 10:30 PM ET / 11:00 PM CT.
const WINDOW = { DII5: [12 * 60 + 15, 22 * 60 + 30], DII4: [12 * 60 + 15, 23 * 60] };
// Dec 13 2026 (Clifford): the page's Update button also works in pre-loadout, 7:30 AM to 2:00 PM station time (same as late-rts-codeblock.html PRE_WINDOW).
// Dec 14 2026 (Love Letter): after the core window, keep running until every CX route is finished or 1:00 AM station time, whichever is first.
// Runs after midnight belong to the PREVIOUS ops day (opsDate). onroad-prep.js reads the published live row to know "every route finished".
const LATE_TAIL_END_MIN = 60;                           // 1:00 AM station time (minutes after midnight, next calendar day)
const PRE_WINDOW = { DII5: [7 * 60 + 30, 14 * 60], DII4: [7 * 60 + 30, 14 * 60] };
const EARLY_NO_PACE_UNTIL = 14 * 60;                    // Dec 14 2026: before 2:00 PM local (the pace switch, late-rts-core CFG.PACE_SWITCH_LOCAL_MIN) a live row with no pace yet is allowed; history drives it
const RUN_SPACING_MIN = 30;                             // Dec 11 2026: the scheduled routine fires every 30 min (:15 and :45 ET, 12:15 PM to 11:45 PM ET)
const MANUAL_MIN_GAP_MIN = 10;                          // a manual Refresh is refused if a capture finished less than 10 min ago
// Durable per-run history (Clifford, Dec 11 2026: keep saving driver names): history/<ET date>/<ST>-<HHMM>.json, kept 30 days
const HISTORY = process.env.LRTS_HISTORY ? path.resolve(process.env.LRTS_HISTORY) : process.env.LRTS_RUNS ? path.join(RUNS, '_history') : path.join(ROOT, 'history');   // tests (LRTS_RUNS) never write the real history
const HISTORY_KEEP_DAYS = 30;
const MIN_DETAIL_SHARE = 0.9;                           // need stop details for at least 90% of CX routes, else do not publish
const LOCK_STALE_MIN = 25;
const REFRESH_EXPIRE_MIN = S.REFRESH_EXPIRE_MIN;        // 45 (was 20 with 15-min runs; a request must survive one 30-min gap plus a lock wait)
const SHEET_ID = S.SHEET_ID, REQ_SHEET_ID = S.REQ_SHEET_ID;

function nowMs() { const f = process.env.LRTS_FAKE_NOW; if (!f) return Date.now(); const n = Number(f); return isFinite(n) && n > 1e11 ? n : Date.parse(f); }
function parts(ms, tz) {
  const o = {}; new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' })
    .formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; });
  return { date: o.year + '-' + o.month + '-' + o.day, min: (+o.hour) * 60 + (+o.minute), y: +o.year, m: +o.month, d: +o.day, wd: o.weekday };
}
function clockTxt(ms, tz) { return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)); }
// No-route days (ROUTINE.md): Jul 4, Thanksgiving, Christmas, Dec 26, New Year's Day.
function noRouteDay(date) {
  const [y, m, d] = date.split('-').map(Number);
  if (m === 7 && d === 4) return "Independence Day";
  if (m === 12 && d === 25) return 'Christmas';
  if (m === 12 && d === 26) return 'Dec 26';
  if (m === 1 && d === 1) return "New Year's Day";
  if (m === 11) { const first = new Date(Date.UTC(y, 10, 1)).getUTCDay(); const th = 1 + ((4 - first + 7) % 7) + 21; if (d === th) return 'Thanksgiving'; }
  return null;
}
// ops day of a moment: station-local date, except 12:00-12:59 AM belongs to the day before (late tail of the on-road window)
function opsDate(st, ms) { const p = parts(ms, TZ[st]); return p.min < LATE_TAIL_END_MIN ? parts(ms - (p.min + 1) * 60000, TZ[st]).date : p.date; }
// opts.allFinished = the newest published live row for this ops day has every CX route finished (ends the late tail early)
function windowStatus(st, ms, opts) {
  const p = parts(ms, TZ[st]), w = WINDOW[st], d = opsDate(st, ms);
  const nr = noRouteDay(d), core = p.min >= w[0] && p.min <= w[1], tail = !core && (p.min > w[1] || p.min < LATE_TAIL_END_MIN), allDone = !!(opts && opts.allFinished);
  return { station: st, date: d, min: p.min, local: clockTxt(ms, TZ[st]), inWindow: !nr && (core || (tail && !allDone)), lateTail: tail, allFinished: allDone, noRoute: nr,
    earlyNoPace: !tail && p.min < EARLY_NO_PACE_UNTIL, windowTxt: '12:15 PM to ' + (st === 'DII5' ? '10:30 PM ET' : '11:00 PM CT') + ', then until every route is finished or 1:00 AM' };
}
// true when the newest ok live Snapshots row (rows = header + data arrays, as fetchTab returns) for st + date has every CX route finished
function allFinishedFromRows(rows, st, date) {
  if (!rows || rows.length < 2) return false;
  const h = rows[0].map(x => String(x).trim()), ix = k => h.indexOf(k);
  const cand = rows.slice(1).filter(r => r[ix('station')] === st && r[ix('date')] === date && r[ix('mode')] === 'live' && String(r[ix('status')]).toLowerCase() === 'ok')
    .sort((a, b) => (Date.parse(b[ix('pulledAt')]) || 0) - (Date.parse(a[ix('pulledAt')]) || 0));
  if (!cand.length) return false;
  const r = cand[0], n = +r[ix('parts')] || 1; let j = ''; for (let i = 1; i <= n; i++) j += r[ix('json' + i)] || '';
  let s; try { s = JSON.parse(j); } catch (e) { return false; }
  const cx = (s.routes || []).filter(o => !o.addon);
  return cx.length > 0 && cx.every(o => o.live && o.live.finished);
}
function minTxt(m) { const h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + ':' + String(mm).padStart(2, '0') + (h >= 12 ? ' PM' : ' AM'); }
function preWindowStatus(st, ms) {
  const p = parts(ms, TZ[st]), w = PRE_WINDOW[st], nr = noRouteDay(p.date);
  return { station: st, date: p.date, min: p.min, local: clockTxt(ms, TZ[st]), inWindow: !nr && p.min >= w[0] && p.min <= w[1], noRoute: nr,
    windowTxt: minTxt(w[0]) + ' to ' + minTxt(w[1]) + ' ' + (st === 'DII5' ? 'ET' : 'CT') };
}
function parseCsv(text) {
  const rows = []; let row = [], f = '', inQ = false, c;
  text = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    c = text[i];
    if (inQ) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else inQ = false; } else f += c; }
    else if (c === '"') inQ = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function get(url, redirects) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'brdz-lrts-kit' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (redirects || 0) < 5) { res.resume(); return resolve(get(res.headers.location, (redirects || 0) + 1)); }
      let b = ''; res.setEncoding('utf8'); res.on('data', d => b += d); res.on('end', () => res.statusCode === 200 ? resolve(b) : reject(new Error('HTTP ' + res.statusCode)));
    }).on('error', reject).setTimeout(30000, function () { this.destroy(new Error('timeout')); });
  });
}
// Read a link-shared tab with gviz (read-only). LRTS_TEST_DIR=<dir> reads <dir>/<Tab>.csv instead (tests).
async function fetchTab(sheetId, tab) {
  if (process.env.LRTS_TEST_DIR) { const f = path.join(process.env.LRTS_TEST_DIR, tab + '.csv'); return fs.existsSync(f) ? parseCsv(fs.readFileSync(f, 'utf8')) : []; }
  const url = 'https://docs.google.com/spreadsheets/d/' + sheetId + '/gviz/tq?tqx=out:csv&headers=1&sheet=' + encodeURIComponent(tab) + '&_=' + Date.now();
  const text = await get(url);
  if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('gviz returned HTML for ' + tab);
  return parseCsv(text);
}
function readLock() { try { return JSON.parse(fs.readFileSync(LOCK, 'utf8')); } catch (e) { return null; } }
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return false; } }
function lockFresh(l, now) { return !!(l && l.startedAt && now - l.startedAt < LOCK_STALE_MIN * 60000); }
function runDir(date) { const d = path.join(RUNS, date); fs.mkdirSync(d, { recursive: true }); return d; }
function etDate(ms) { return parts(ms, 'America/New_York').date; }
function log(date, obj) { try { fs.appendFileSync(path.join(runDir(date), 'run-log.jsonl'), JSON.stringify(Object.assign({ at: new Date(nowMs()).toISOString() }, obj)) + '\n'); } catch (e) {} }
function reqMs(r) { const c = Number(r.client_epoch); if (isFinite(c) && c > 1e11) return c; const t = Date.parse(r.timestamp || ''); return isFinite(t) ? t : NaN; }
const TERMINAL = ['done', 'failed', 'expired', 'merged', 'rejected'];
// Update (refresh) requests for a station + mode ('live' default, or 'pre' since Dec 13 2026) that are not already terminal in RequestStatus.
// Returns [{id, ms, ageMin, expired, date, mode}]
function liveRequests(reqRows, statRows, st, now, mode) {
  mode = mode === 'pre' ? 'pre' : 'live';
  const by = {}; S.objects(statRows).forEach(s => { if (s.request_id) by[s.request_id] = s; });
  const seen = {}, out = [];
  S.objects(reqRows).forEach(r => {
    if (String(r.type).toLowerCase() !== 'refresh' || !r.request_id || seen[r.request_id]) return; seen[r.request_id] = 1;
    if (String(r.station).toUpperCase() !== st || String(r.mode).toLowerCase() !== mode) return;
    const ms = reqMs(r); if (!isFinite(ms)) return;
    const cur = by[r.request_id] && String(by[r.request_id].status);
    if (cur && TERMINAL.indexOf(cur) >= 0) return;
    out.push({ id: r.request_id, ms, ageMin: Math.round((now - ms) / 60000), expired: now - ms > REFRESH_EXPIRE_MIN * 60000, date: parts(ms, TZ[st]).date, mode });
  });
  return out;
}
// delete history/<date> folders older than HISTORY_KEEP_DAYS (by folder date, ET)
function preRequests(reqRows, statRows, st, now) { return liveRequests(reqRows, statRows, st, now, 'pre'); }
function pruneHistory(now) {
  const cut = etDate((now || nowMs()) - HISTORY_KEEP_DAYS * 86400000), gone = [];
  try { fs.readdirSync(HISTORY).filter(d => /^20\d\d-\d\d-\d\d$/.test(d) && d < cut).forEach(d => { fs.rmSync(path.join(HISTORY, d), { recursive: true, force: true }); gone.push(d); }); } catch (e) {}
  return gone;
}
module.exports = { HISTORY, HISTORY_KEEP_DAYS, RUN_SPACING_MIN, MANUAL_MIN_GAP_MIN, pruneHistory, S, ROOT, RUNS, LOCK, DOWNLOADS, DRYRUN_DIR, TZ, ST_LIST, WINDOW, PRE_WINDOW, preWindowStatus, preRequests, minTxt, MIN_DETAIL_SHARE, EARLY_NO_PACE_UNTIL, LOCK_STALE_MIN, REFRESH_EXPIRE_MIN, SHEET_ID, REQ_SHEET_ID,
  nowMs, parts, clockTxt, noRouteDay, windowStatus, opsDate, allFinishedFromRows, LATE_TAIL_END_MIN, parseCsv, fetchTab, readLock, pidAlive, lockFresh, runDir, etDate, log, reqMs, liveRequests, TERMINAL };
