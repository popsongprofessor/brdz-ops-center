/* On-demand EDV refresh: shared logic for edv-charge-request-check.js, edv-charge-prep.js, edv-charge-post.js and edv-refresh-mark.js.
   No sheet writes here (every write is printed as a write_range call for the routine to run).

   How a request travels (same security model as Late RTS "Update now": no Apps Script, no key):
     page button -> anonymous Google Form (the existing "BRDZ Late RTS requests" form, all-text fields) -> row on the "Requests" tab of
     "BRDZ Late RTS Requests" with type "edv-refresh", station DII5|DII4, mode "charge"|"full", client_epoch = click time (ms).
     The Late RTS watcher only looks at type "refresh", so it ignores these rows.
     status/feedback rows are appended by Lucy's watcher to the "RefreshStatus" tab of "BRDZ EDV Data"
     (request_id, station, date, mode, status, status_at_iso, detail). The page reads that tab; the last row per request_id wins.
   Modes:
     charge = Rivian FleetOS only; rewrites today's row's charge + recommend, keeps routes/miles/Cortex data.
     full   = whole morning pipeline (Slack miles file + Cortex + FleetOS + sign-out) -> rebuild today's row, or create it if missing.
              A full request supersedes charge requests for the same station (they are marked "merged"). */
'use strict';
const E = require('./edv-lib.js'), L = E.L, B = require('./edv-snapshot.js'), S = L.S;
const TYPE = 'edv-refresh', MODES = ['charge', 'full'];
const STATUS_TAB = 'RefreshStatus', STATUS_HEAD = ['request_id', 'station', 'date', 'mode', 'status', 'status_at_iso', 'detail'];
const CFG = {
  chargeGapMin: 5,                         // refuse a charge refresh if FleetOS was read less than 5 min before the click
  fullGapMin: 10,                          // refuse a full refresh if the map was (re)built less than 10 min before the click
  expireMin: { charge: 30, full: 45 },     // unanswered this long -> expired
  runningFailMin: { charge: 25, full: 50 } // "running" this long with no new data -> failed
};
const TERMINAL = ['done', 'failed', 'expired', 'merged', 'rejected'];

function topRow(rows, date) {            // newest row for the day: highest revision, then latest builtAt (the page's rule)
  if (!rows || !rows.length || rows[0][0] !== 'date') return null;
  const c = rows.map((r, i) => ({ r, i })).filter(x => x.i > 0 && x.r[0] === date)
    .sort((p, q) => (+q.r[2] || 0) - (+p.r[2] || 0) || String(q.r[1]).localeCompare(String(p.r[1])));
  if (!c.length) return null;
  let snap = null; try { snap = JSON.parse(c[0].r[3]); } catch (e) {}
  return { i: c[0].i, r: c[0].r, snap };
}
function okSnap(top, st, date) { return top && top.snap && top.snap.status === 'ok' && top.snap.station === st && top.snap.date === date ? top.snap : null; }

// Open (non-terminal) edv-refresh requests for a station. status = last RefreshStatus row, else "queued".
function openRequests(reqRows, statRows, st, now) {
  const last = {}; S.objects(statRows).forEach(s => { if (s.request_id) last[s.request_id] = s; });
  const seen = {}, out = [];
  S.objects(reqRows).forEach(r => {
    if (String(r.type).toLowerCase() !== TYPE || !r.request_id || seen[r.request_id]) return; seen[r.request_id] = 1;
    if (String(r.station).toUpperCase() !== st) return;
    const ms = L.reqMs(r); if (!isFinite(ms)) return;
    const s = last[r.request_id], status = s ? String(s.status) : 'queued';
    if (TERMINAL.indexOf(status) >= 0) return;
    const mode = String(r.mode).toLowerCase(), at = s ? Date.parse(s.status_at_iso) : NaN;
    out.push({ id: r.request_id, ms, mode, badMode: MODES.indexOf(mode) < 0, status, statusAt: at, date: L.parts(ms, L.TZ[st]).date });
  });
  return out.sort((a, b) => a.ms - b.ms);
}

// Pure planner (unit-tested). o = { req, stat, tabs:{DII5:rows,DII4:rows}, now, stations? }
// -> { marks:[[id,st,date,mode,status,iso,detail]], run:{DII5:'charge'|'full'}, lines:[...] }
function plan(o) {
  const now = o.now, iso = new Date(now).toISOString(), marks = [], run = {}, lines = [];
  (o.stations || ['DII5', 'DII4']).forEach(st => {
    const tz = L.TZ[st], today = L.parts(now, tz).date, nr = B.noRouteDay(today), clock = ms => L.clockTxt(ms, tz);
    const top = topRow(o.tabs && o.tabs[st], today), snap = okSnap(top, st, today);
    const builtMs = snap ? Date.parse(snap.builtAt) : NaN, chargeMs = snap && snap.charge && snap.charge.readAt ? Date.parse(snap.charge.readAt) : NaN;
    const opens = openRequests(o.req, o.stat, st, now);
    const mark = (q, status, detail) => marks.push([q.id, st, q.date, q.mode, status, iso, detail]);
    const satisfied = q => q.mode === 'full' ? (isFinite(builtMs) && builtMs >= q.ms) : (isFinite(chargeMs) && chargeMs >= q.ms) || (isFinite(builtMs) && builtMs >= q.ms);
    let runningMode = null; const cands = [];
    opens.forEach(q => {
      if (q.badMode) return mark(q, 'rejected', 'unknown refresh mode "' + q.mode + '"');
      if (satisfied(q)) return mark(q, 'done', q.mode === 'full' ? 'answered by the map built ' + clock(builtMs) : 'answered by the FleetOS charge read ' + clock(isFinite(chargeMs) && chargeMs >= q.ms ? chargeMs : builtMs));
      if (q.status === 'running') {
        if (isFinite(q.statusAt) && now - q.statusAt > CFG.runningFailMin[q.mode] * 60000) return mark(q, 'failed', 'the ' + q.mode + ' refresh started ' + clock(q.statusAt) + ' did not finish');
        runningMode = q.mode; lines.push(st + ': ' + q.id + ' (' + q.mode + ') is already running since ' + (isFinite(q.statusAt) ? clock(q.statusAt) : '?') + '; leaving it'); return;
      }
      if ((now - q.ms) / 60000 > CFG.expireMin[q.mode]) return mark(q, 'expired', 'not answered within ' + CFG.expireMin[q.mode] + ' min');
      if (q.date !== today) return mark(q, 'expired', 'requested on an earlier day');
      if (nr) return mark(q, 'rejected', 'no-route day (' + nr + ')');
      cands.push(q);
    });
    if (!cands.length) return;
    if (runningMode) { cands.forEach(q => lines.push(st + ': ' + q.id + ' (' + q.mode + ') waits for the ' + runningMode + ' run in progress')); return; }
    let fulls = cands.filter(q => q.mode === 'full'), charges = cands.filter(q => q.mode === 'charge');
    if (fulls.length) {
      const newest = Math.max.apply(null, fulls.map(q => q.ms));
      if (snap && isFinite(builtMs) && newest >= builtMs && newest - builtMs < CFG.fullGapMin * 60000) {
        const mins = Math.max(0, Math.round((newest - builtMs) / 60000));
        fulls.forEach(q => mark(q, 'rejected', 'the map was built ' + mins + ' min before the request (' + clock(builtMs) + '); Refresh map is allowed from ' + clock(builtMs + CFG.fullGapMin * 60000)));
        fulls = [];
      } else {
        run[st] = 'full';
        fulls.forEach(q => mark(q, 'running', 'full refresh: rebuilding the map and charge now' + (snap ? '' : ' (no map yet today)')));
        charges.forEach(q => mark(q, 'merged', 'covered by the full refresh ' + fulls[fulls.length - 1].id));
        return;
      }
    }
    if (!charges.length) return;
    const newestC = Math.max.apply(null, charges.map(q => q.ms));
    if (!snap) { charges.forEach(q => mark(q, 'rejected', 'no map yet for today: if the scheduled pull failed, use Refresh map')); return; }
    if (!snap.charge || snap.charge.status !== 'ok' || !(snap.charge.vans || []).length) { charges.forEach(q => mark(q, 'rejected', 'the morning build has no charge data to refresh: if the scheduled pull failed, use Refresh map')); return; }
    if (isFinite(chargeMs) && newestC >= chargeMs && newestC - chargeMs < CFG.chargeGapMin * 60000) {
      const mins = Math.max(0, Math.round((newestC - chargeMs) / 60000));
      charges.forEach(q => mark(q, 'rejected', 'FleetOS charge was read ' + mins + ' min before the request (' + clock(chargeMs) + '); try again from ' + clock(chargeMs + CFG.chargeGapMin * 60000)));
      return;
    }
    run[st] = 'charge';
    charges.forEach(q => mark(q, 'running', 'charge refresh: reading Rivian FleetOS now'));
  });
  return { marks, run, lines };
}
// Running requests (last status "running") for a station -> rows to append with a new status.
function runningFor(statRows, st, date) {
  const last = {}; S.objects(statRows).forEach(s => { if (s.request_id) last[s.request_id] = s; });
  return Object.keys(last).map(k => last[k]).filter(s => s.status === 'running' && String(s.station).toUpperCase() === st && (!date || s.date === date));
}
module.exports = { TYPE, MODES, STATUS_TAB, STATUS_HEAD, CFG, TERMINAL, topRow, okSnap, openRequests, plan, runningFor, E, L, B, S };
