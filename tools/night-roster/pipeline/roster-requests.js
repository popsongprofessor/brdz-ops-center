#!/usr/bin/env node
/* Rostering page "roster-compile" requests (Dec 15 2026). Connector-only check, modeled on va-requests.js / vto-requests.js. No browser, no Cortex here.
   The Rostering page, when RosterInputs for the roster day is missing, files ONE row on the Late RTS Requests Form:
     type=roster-compile, station=DII5|DII4, status=<roster day YYYY-MM-DD>, mode=roster, requested_by=<dispatcher>, request_id=C..., client_epoch=<ms>.
   This script only READS the Requests sheet and RequestStatus (gviz, link-shared). It never writes any sheet: it prints the RequestStatus rows for Lucy to append.

   Roster day (each station on its own clock: DII5 America/New_York, DII4 America/Chicago):
     from 5:00 AM station time until midnight = TOMORROW; from midnight to 4:59 AM = TODAY (the roster that is still open).
     A request whose status field is not the current roster day (at the moment of this check) is answered failed with a detail.

   node pipeline/roster-requests.js check [--now ISO]
       Prints "MARK n request(s)", a write_range that APPENDS the RequestStatus rows (running / failed / expired / done), then one line per compile to run:
         RESULT: ROSTER-RUN {"station":"DII5","day":"2026-12-15","reqs":["C1","C2"]}     (exit 0)
         RESULT: NOTHING TO RUN (...)                                                    (exit 2; there may still be a write_range to make)
       Exit 1 = a sheet could not be read: do nothing, the next 5-minute run retries.
   node pipeline/roster-requests.js done --station DII5 --day 2026-12-15 --reqs C1,C2 [--detail "..."]
   node pipeline/roster-requests.js fail --station DII5 --day 2026-12-15 --reqs C1,C2 --reason "..."
       Print the write_range for the RequestStatus rows (done / failed).
   RequestStatus columns (existing): request_id, type, station, date, status, status_at_iso, detail.  date = the roster day.
   Statuses: running -> done | failed | expired (not answered within 20 min, the page's own limit; running longer than 25 min = failed).
   One compile per station + day at a time: several pending requests for the same station + day run ONCE (all listed in reqs); a request that arrives while
   another compile for the same station + day is running waits; one that arrives while it runs and is still unanswered when it finishes is marked done by the next check.
   Env for tests: RR_FAKE_NOW, RR_TEST_DIR (reads <dir>/<Tab>.csv instead of Google), RR_OUT (work dir). */
'use strict';
const fs = require('fs'), path = require('path');
const LRTS_DATA = '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg', REQ_SHEET = '1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk';
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' }, ST_LIST = ['DII5', 'DII4'];
const TYPE = 'roster-compile', EXPIRE_MIN = 20, RUNNING_FAIL_MIN = 25, CLOSE_MIN = 5 * 60, TERMINAL = ['done', 'failed', 'expired', 'merged', 'rejected'];
const HEAD = ['request_id', 'type', 'station', 'date', 'status', 'status_at_iso', 'detail'];

function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false; text = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f !== '' || row.length) { row.push(f); rows.push(row); } return rows;
}
function objects(rows) { if (!rows.length) return []; const h = rows[0].map(x => String(x).trim().toLowerCase()); return rows.slice(1).map(r => { const o = {}; h.forEach((k, i) => { o[k] = r[i] === undefined ? '' : String(r[i]); }); return o; }); }
function parts(ms, tz) { const o = {}; new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; }); return { date: o.year + '-' + o.month + '-' + o.day, min: +o.hour * 60 + +o.minute }; }
function addDays(d, n) { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function clockTxt(ms, tz) { return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)); }
/* The roster day at instant ms for a station: 5:00 AM station time to midnight = tomorrow; midnight to 4:59 AM = today. */
function rosterDay(st, ms) { const p = parts(ms, TZ[st]); return p.min < CLOSE_MIN ? p.date : addDays(p.date, 1); }
function reqMs(r) { const c = Number(r.client_epoch); if (isFinite(c) && c > 1e11) return c; const t = Date.parse(r.timestamp || ''); return isFinite(t) ? t : NaN; }
const validDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
const clean = s => String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);

/* Pure decision: Requests rows + RequestStatus rows (arrays of objects, lower-case keys) + now -> { out: RequestStatus rows to append, run: [{station, day, reqs}], lines }. */
function decide(req, stat, now) {
  const iso = new Date(now).toISOString(), last = {}, out = [], run = [], lines = [], seen = {};
  stat.forEach(s => { if (s.request_id) last[s.request_id] = s; });
  ST_LIST.forEach(st => {
    const tz = TZ[st], cur = rosterDay(st, now), open = [], runningKey = {};
    const mark = (q, s, detail) => out.push([q.id, TYPE, st, q.day, s, iso, clean(detail)]);
    req.forEach(r => {
      if (String(r.type).trim().toLowerCase() !== TYPE || !r.request_id || seen[r.request_id] || String(r.station).trim().toUpperCase() !== st) return; seen[r.request_id] = 1;
      const ms = reqMs(r); if (!isFinite(ms)) return;
      const s = last[r.request_id], state = s && String(s.status).trim();
      if (state && TERMINAL.indexOf(state) >= 0) return;
      open.push({ id: r.request_id, ms, state, curAt: s ? Date.parse(s.status_at_iso) : NaN, day: String(r.status).trim() });
    });
    open.sort((a, b) => a.ms - b.ms);
    const waiting = [];
    open.forEach(q => {
      if (q.state === 'running') {   // already started (by an earlier check): the box's own clock is the reference
        if (isFinite(q.curAt) && now - q.curAt > RUNNING_FAIL_MIN * 60000) return mark(q, 'failed', 'the compile started ' + clockTxt(q.curAt, tz) + ' did not finish');
        runningKey[q.day] = q.id; lines.push(st + ': ' + q.id + ' (roster day ' + q.day + ') is already running; leaving it'); return;
      }
      if (now - q.ms > EXPIRE_MIN * 60000) return mark(q, 'expired', 'not answered within ' + EXPIRE_MIN + ' min');
      if (!validDay(q.day)) return mark(q, 'failed', 'bad roster day "' + q.day + '" (expected YYYY-MM-DD)');
      if (q.day !== cur) return mark(q, 'failed', 'roster day ' + q.day + ' is not the current ' + st + ' roster day (' + cur + ')');
      // another request for this station + day finished its compile after this one was filed: that compile answers it
      const lead = stat.filter(s => String(s.type).trim() === TYPE && String(s.station).trim() === st && String(s.date).trim() === q.day && last[s.request_id] === s && String(s.status).trim() === 'done' && Date.parse(s.status_at_iso) >= q.ms && s.request_id !== q.id)
        .sort((a, b) => Date.parse(b.status_at_iso) - Date.parse(a.status_at_iso))[0];
      if (lead) return mark(q, 'done', 'answered by the compile finished at ' + clockTxt(Date.parse(lead.status_at_iso), tz) + ' (' + lead.request_id + ')');
      waiting.push(q);
    });
    const byDay = {}; waiting.forEach(q => { (byDay[q.day] = byDay[q.day] || []).push(q); });
    Object.keys(byDay).sort().forEach(day => {
      if (runningKey[day]) { lines.push(st + ': ' + byDay[day].map(q => q.id).join(',') + ' wait for the compile already running (' + runningKey[day] + ') for ' + day); return; }
      byDay[day].forEach(q => mark(q, 'running', 'compiling ' + st + ' roster ' + day + ' (started ' + clockTxt(now, tz) + ' ' + (st === 'DII5' ? 'ET' : 'CT') + ')'));
      run.push({ station: st, day, reqs: byDay[day].map(q => q.id) });
    });
  });
  return { out, run, lines };
}
/* RequestStatus rows for done / failed. */
function finalRows(status, station, day, reqs, detail, now) { return reqs.map(id => [id, TYPE, station, day, status, new Date(now).toISOString(), clean(detail)]); }

async function fetchTab(id, tab) {
  if (process.env.RR_TEST_DIR) { const f = path.join(process.env.RR_TEST_DIR, tab + '.csv'); if (!fs.existsSync(f)) throw new Error(tab + ': missing test file'); return parseCsv(fs.readFileSync(f, 'utf8')); }
  const res = await fetch('https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv&headers=1&sheet=' + encodeURIComponent(tab) + '&_=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error(tab + ': HTTP ' + res.status);
  const t = await res.text(); if (/^\s*<(!doctype|html)/i.test(t)) throw new Error(tab + ': not shared'); return parseCsv(t);
}
const nowMs = () => process.env.RR_FAKE_NOW ? Date.parse(process.env.RR_FAKE_NOW) : Date.now();
async function readStatus() { const stat = await fetchTab(LRTS_DATA, 'RequestStatus'); if (!stat.length || stat[0][0] !== 'request_id') throw new Error('could not read the RequestStatus header'); return stat; }
function writeRange(rowsToWrite, statLen, now, label) {
  const dir = process.env.RR_OUT || path.join(__dirname, '..', 'runs', parts(now, TZ.DII5).date); fs.mkdirSync(dir, { recursive: true });
  const vals = path.join(dir, 'roster-request-' + label + '-values.json'); fs.writeFileSync(vals, JSON.stringify(rowsToWrite));
  return 'write_range  : namespace user-Google-sheets, spreadsheetId ' + LRTS_DATA + ', sheet "RequestStatus", cells "A' + (statLen + 1) + '", values "$file:' + vals + '", parseInput false\n(append only: never edit existing RequestStatus rows)';
}

module.exports = { decide, finalRows, rosterDay, parseCsv, objects, parts, reqMs, validDay, addDays, TYPE, HEAD, TZ, EXPIRE_MIN, RUNNING_FAIL_MIN, LRTS_DATA, REQ_SHEET };

if (require.main === module) (async () => {
  const cmd = process.argv[2], a = process.argv.slice(3), arg = k => { const i = a.indexOf('--' + k); return i >= 0 && a[i + 1] !== undefined ? a[i + 1] : null; };
  const now = arg('now') ? Date.parse(arg('now')) : nowMs();
  if (cmd === 'check') {
    let req, stat;
    try { [req, stat] = await Promise.all([fetchTab(REQ_SHEET, 'Requests'), readStatus()]); } catch (e) { console.log('Could not read the sheets (' + e.message + '); not doing anything.'); process.exit(1); }
    if (!req.length || !req[0].some(h => String(h).trim().toLowerCase() === 'request_id')) { console.log('Could not read the Requests sheet; not doing anything.'); process.exit(1); }
    const d = decide(objects(req), objects(stat), now);
    d.lines.forEach(l => console.log(l));
    if (d.out.length) {
      console.log('MARK ' + d.out.length + ' request(s): ' + d.out.map(o => o[2] + ' ' + o[0] + '=' + o[4]).join(', '));
      console.log(writeRange(d.out, stat.length, now, 'check'));
    }
    if (d.run.length) { d.run.forEach(r => console.log('RESULT: ROSTER-RUN ' + JSON.stringify(r))); process.exit(0); }
    console.log('RESULT: NOTHING TO RUN' + (d.out.length ? ' (only status rows to write)' : d.lines.length ? ' (see above)' : ' (no open roster-compile requests)')); process.exit(2);
  } else if (cmd === 'done' || cmd === 'fail') {
    const st = String(arg('station') || '').toUpperCase(), day = arg('day'), reqs = String(arg('reqs') || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!TZ[st] || !validDay(day || '') || !reqs.length || (cmd === 'fail' && !arg('reason'))) { console.error('usage: ' + cmd + ' --station DII5|DII4 --day YYYY-MM-DD --reqs a,b' + (cmd === 'fail' ? ' --reason "..."' : ' [--detail "..."]')); process.exit(2); }
    let stat; try { stat = await readStatus(); } catch (e) { console.log('Could not read RequestStatus (' + e.message + '); nothing printed. Try again in a minute.'); process.exit(1); }
    const rows = finalRows(cmd === 'done' ? 'done' : 'failed', st, day, reqs, cmd === 'done' ? (arg('detail') || 'RosterInputs row written for ' + st + ' ' + day) : arg('reason'), now);
    console.log('MARK ' + rows.length + ' request(s): ' + rows.map(o => o[2] + ' ' + o[0] + '=' + o[4]).join(', '));
    console.log(writeRange(rows, stat.length, now, cmd + '-' + st + '-' + now.toString(36)));
  } else { console.error('usage: roster-requests.js check [--now ISO] | done|fail --station DII5|DII4 --day YYYY-MM-DD --reqs a,b [--detail|--reason "..."]'); process.exit(2); }
})().catch(e => { console.error('roster-requests failed: ' + e.message); process.exit(1); });
