// Tests for the v5 (round 3) Driver Performance backend (next/DriverTool.NEXT.gs + next/Code.NEXT.gs).
// Uses the 12/10/2026 snapshot of the real scorecard (test/fixtures). Nothing touches Google, Asana or Squarespace.
// Run: TZ=America/Detroit node test/driver-next.test.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..');
let pass = 0, fail = 0;
const check = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 600))); };
const SRC = fs.readFileSync(path.join(dir, 'next/DriverTool.NEXT.gs'), 'utf8');
const m = { exports: {} }; new Function('module', SRC)(m); const M = m.exports;
const tabs = require('./fixtures/load.js')();
const R = M.dtRulesFromSettings(tabs.settings);

/* ---------- 1. severity rules ---------- */
check('cuts read from scorecard Settings', JSON.stringify([R.pace.green, R.pace.yellow, R.reliability.warn, R.reliability.bad, R.awareness.warn, R.awareness.bad, R.nine.yellowBelow, R.nine.redBelow]) === '[60,100,0.25,0.5,1,2,11,5]', R);
const sev = o => M.dtSeverity(Object.assign({ pace: 0, routeDays: 20, recentDays: 5, reliability: 0, awareness: 0, nineRating: 'High', nineScore: 20 }, o), R);
check('clean driver → severity 0', sev({}).severity === 0);
check('one yellow only → 0 (not listed)', sev({ pace: 80 }).severity === 0);
check('two yellows → 1', sev({ pace: 80, reliability: 0.4 }).severity === 1);
check('three yellows, no red → 2 (v9, Clifford 12/13)', sev({ pace: 80, reliability: 0.4, awareness: 2 }).severity === 2);
check('exactly two yellows, no red → 1; four yellows, no red → 2', sev({ pace: 80, reliability: 0.4 }).severity === 1 && sev({ pace: 80, reliability: 0.4, awareness: 2, nineScore: 8, nineRating: 'Normal 2' }).severity === 2);
check('one red → 2', sev({ pace: 101 }).severity === 2);
check('one red + one yellow → 2 (v8)', sev({ pace: 101, reliability: 0.4 }).severity === 2);
check('one red + two yellows → 3 (v8, Clifford 12/13)', sev({ pace: 101, reliability: 0.4, awareness: 2 }).severity === 3);
check('one red + three or four yellows → 3; one red alone → 2; no red + two yellows → 1; no red + one yellow → not listed', sev({ pace: 101, reliability: 0.4, awareness: 2, nineScore: 8, nineRating: 'Normal 2' }).severity === 3 && sev({ pace: 101 }).severity === 2 && sev({ pace: 80, reliability: 0.4 }).severity === 1 && sev({ pace: 80 }).severity === 0);
check('v9 full table: 2+ reds 3 · 1 red + 2+ yellows 3 · 1 red + 0-1 yellow 2 · 0 red + 3+ yellows 2 · 0 red + exactly 2 yellows 1 · 0 red + 0-1 yellow not listed', (function () { var tab = [[2, 0, 3], [3, 2, 3], [1, 2, 3], [1, 3, 3], [1, 1, 2], [1, 0, 2], [0, 5, 2], [0, 4, 2], [0, 3, 2], [0, 2, 1], [0, 1, 0], [0, 0, 0]], bad = []; tab.forEach(function (t) { var d = { pace: 0, routeDays: 20, recentDays: 5, reliability: 0, awareness: 0, nineRating: 'High', nineScore: 20, comm: 4 }, k = 0; var reds = [['pace', 101], ['reliability', 0.6], ['awareness', 3]], ys = [['pace', 80], ['reliability', 0.4], ['awareness', 2], ['comm', 2.5], ['nineScore', 8]]; var used = {}; for (var i = 0; i < t[0]; i++) { d[reds[i][0]] = reds[i][1]; used[reds[i][0]] = 1; } var j = 0; for (var y = 0; y < t[1]; y++) { while (used[ys[j][0]]) j++; d[ys[j][0]] = ys[j][1]; if (ys[j][0] === 'nineScore') d.nineRating = 'Normal 2'; used[ys[j][0]] = 1; j++; } var got = M.dtSeverity(d, R).severity; if (got !== t[2]) bad.push([t, got]); }); return bad.length === 0 ? true : bad; })() === true);
check('v8 yellows are counted across all five categories, Communication included', M.dtSeverity({ pace: 101, routeDays: 20, recentDays: 5, reliability: 0.4, awareness: 0, nineRating: 'High', nineScore: 20, comm: 2.5 }, R).severity === 3 && M.dtSeverity({ pace: 101, routeDays: 20, recentDays: 5, reliability: 0, awareness: 0, nineRating: 'High', nineScore: 20, comm: 2.5 }, R).severity === 2);
check('two reds → 3', sev({ pace: 101, reliability: 0.6 }).severity === 3);
check('four reds → 3', sev({ pace: 150, reliability: 1, awareness: 3, nineScore: 2, nineRating: 'Low' }).severity === 3);
check('boundaries: eff +60 ok, +60.1 yellow, +100 yellow, +100.1 red', sev({ pace: 60 }).cats.eff === 'ok' && sev({ pace: 60.1 }).cats.eff === 'yellow' && sev({ pace: 100 }).cats.eff === 'yellow' && sev({ pace: 100.1 }).cats.eff === 'red');
check('boundaries: reliability 0.25 ok, 0.5 yellow, 0.51 red', sev({ reliability: 0.25 }).cats.rel === 'ok' && sev({ reliability: 0.5 }).cats.rel === 'yellow' && sev({ reliability: 0.51 }).cats.rel === 'red');
check('boundaries: awareness 1 ok, 2 yellow, 3 red', sev({ awareness: 1 }).cats.aw === 'ok' && sev({ awareness: 2 }).cats.aw === 'yellow' && sev({ awareness: 3 }).cats.aw === 'red');
check('9mo by score: 11 ok, 10 yellow, 5 yellow, 4 red', sev({ nineScore: 11 }).cats.nine === 'ok' && sev({ nineScore: 10 }).cats.nine === 'yellow' && sev({ nineScore: 5 }).cats.nine === 'yellow' && sev({ nineScore: 4 }).cats.nine === 'red');
check('9mo by label when no score: Low red, Normal 2 yellow, blank = no data', sev({ nineScore: null, nineRating: 'Low' }).cats.nine === 'red' && sev({ nineScore: null, nineRating: 'Normal 2' }).cats.nine === 'yellow' && sev({ nineScore: null, nineRating: '' }).cats.nine === 'none');
check('efficiency on < 3 route days is not counted', sev({ pace: 200, routeDays: 2 }).cats.eff === 'few' && sev({ pace: 200, routeDays: 2 }).severity === 0);
check('no-recent-routes note, but severity still shown', sev({ pace: 150, reliability: 1, recentDays: 0 }).severity === 3 && /still driving/.test(sev({ pace: 150, reliability: 1, recentDays: 0 }).notes.join()));

/* ---------- 2. real snapshot (W44–W49) ---------- */
const res = M.dtCompute(tabs, { now: new Date('2026-12-10T22:00:00-05:00') });
const n = s => res.drivers.filter(d => d.severity === s).length;
check('window is 10/25 – 12/5, last week 11/29', res.window.start === '2026-10-25' && res.window.end === '2026-12-05' && res.window.lastWeek === '2026-11-29', res.window);
check('214 active ranked drivers', res.drivers.length === 214, res.drivers.length);
check('severity counts on 12/10 data with the v9 rules (Communication graded, cap ±300, 1 red + 2 yellows = 3, 3+ yellows = 2): 3→7, 2→37, 1→25 (69 listed; round 4b was 1/31/23 = 55); round 6 (yellow efficiency + rescued > 25% = at least Severity 1): 1→44 (88 listed)', n(3) === 7 && n(2) === 37 && n(1) === 44, [n(3), n(2), n(1)]);
check('listed per station (round 6) DII5 69 / DII4 19', res.listed.DII5 === 69 && res.listed.DII4 === 19, res.listed);
check('every listed driver obeys the rule', res.drivers.every(d => { const v9 = (d.reds.length >= 2 ? 3 : d.reds.length === 1 ? (d.yellows.length >= 2 ? 3 : 2) : d.yellows.length >= 3 ? 2 : d.yellows.length === 2 ? 1 : 0); const r6 = d.cats.eff === 'yellow' && d.rescuedPct !== null && d.rescuedPct !== undefined && d.rescuedPct > 0.25 + 1e-9; return d.severity === (r6 ? Math.max(v9, 1) : v9); }));
const bad = /termination|improvement plan|downgrade|coach|monitor|\bPIP\b/i;
check('no action wording in any driver output (reasons, notes, summary)', res.drivers.every(d => !bad.test(d.reasons.join(' ') + d.notes.join(' ') + d.summary)));
check('no action wording in the rules object', !bad.test(JSON.stringify(res.rules)));
check('sorted by severity', res.drivers.every((d, i, a) => !i || a[i - 1].severity >= d.severity));
check('Haley Jones: severity 2 (reliability red; efficiency not counted, only 1 route day after AT routes are ignored) with no-recent-routes note', (d => d && d.severity === 2 && /still driving/.test(d.notes.join())) (res.drivers.find(d => d.driver === 'Haley Jones')), res.drivers.find(d => d.driver === 'Haley Jones'));

/* ---------- 3. saved list: ops never wipe ---------- */
const saved = JSON.parse(JSON.stringify(require('./fixtures/state-2026-12-10.json')));
const t = '2026-12-10T22:00:00.000Z';
let st = M.dtApplyOps(JSON.parse(JSON.stringify(saved)), [{ op: 'upsert', id: 'A12BZT7DNCF3YE', fields: { owner: 'Gerardo' } }], 'test', t);
check('owner change touches only that row; the other 19 saved rows are unchanged', Object.keys(st.rows).length === 20 && st.rows.A12BZT7DNCF3YE.owner === 'Gerardo' && JSON.stringify(st.rows.A1AT7ZZOTF8J5D) === JSON.stringify(saved.rows.A1AT7ZZOTF8J5D));
st = M.dtApplyOps(st, [{ op: 'dismiss', id: 'A1AT7ZZOTF8J5D', window: '2026-10-25' }], 'x', t);
check('dismiss parks the row (owner Drew, due 12/16 kept)', !st.rows.A1AT7ZZOTF8J5D && st.parked.A1AT7ZZOTF8J5D.owner === 'Drew' && st.parked.A1AT7ZZOTF8J5D.due_on === '2026-12-16');
st = M.dtApplyOps(st, [{ op: 'undismiss', id: 'A1AT7ZZOTF8J5D' }], 'x', t);
check('undo restores owner and due date', st.rows.A1AT7ZZOTF8J5D.owner === 'Drew' && st.rows.A1AT7ZZOTF8J5D.due_on === '2026-12-16' && !st.dismissed.A1AT7ZZOTF8J5D);
st = M.dtApplyOps(st, [{ op: 'upsert', id: 'X1', fields: { sentUrl: 'https://app.asana.com/1/1/project/2/task/1234567890123' } }, { op: 'upsert', id: 'X1', fields: { sentUrl: '' } }], 'x', t);
check('a sent link can never be cleared', /1234567890123/.test(st.rows.X1.sentUrl));
st = M.dtApplyOps(st, [{ op: 'dismiss', id: 'X1', window: 'w' }], 'x', t);
check('round 4b: a sent row can be removed (Remove is the only way off the list)', !st.rows.X1 && /1234567890123/.test(st.parked.X1.sentUrl));
st = M.dtApplyOps(st, [{ op: 'undismiss', id: 'X1' }], 'x', t);
check('round 4b: Undo brings the removed sent row back with its Asana link', !!st.rows.X1 && /1234567890123/.test(st.rows.X1.sentUrl));
const cOld = M.dtApplyOps({ rows: { C1: { driver: 'Old Closed', closed: { on: '2026-12-01', reason: 'x' } }, C2: {} } }, [{ op: 'upsert', id: 'C1', fields: { note: 'n' } }, { op: 'dismiss', id: 'C1', window: 'w' }], 'x', t);
check('round 4b: a row closed in an earlier version is handled without errors (can be removed)', !cOld.rows.C1 && !!cOld.rows.C2);
check('round 8: version string', /2026-12-13-round8/.test(require('fs').readFileSync(require('path').join(__dirname, '../next/DriverTool.NEXT.gs'), 'utf8')));
st = M.dtApplyOps(st, [{ op: 'upsert', id: 'X2', fields: { evil: 1, owner: 'Sam' } }], 'x', t);
check('unknown fields ignored', st.rows.X2.owner === 'Sam' && st.rows.X2.evil === undefined);
// populate for a NEW data week (old block wiped rows here): ops only add
const st2 = M.dtApplyOps(JSON.parse(JSON.stringify(saved)), [{ op: 'upsert', id: 'NEWDRIVER', fields: { driver: 'N', addedWindow: '2026-11-01' } }], 'x', t);
check('Populate in a new data week adds rows and keeps all 20 earlier rows', Object.keys(st2.rows).length === 21 && st2.rows.A1AT7ZZOTF8J5D.owner === 'Drew');
// legacy (pre-v4 block) full-state save: merged, never replaces
const legacy = { rows: { A12BZT7DNCF3YE: { actions: ['Coach'], owner: 'Sam' } }, dismissed: {}, window: { start: '2026-11-01' } };
const st3 = M.dtMergeLegacy(JSON.parse(JSON.stringify(saved)), legacy);
check('old block posting a 1-row list (its new-week reset) no longer wipes the other 19 rows', Object.keys(st3.rows).length === 20 && st3.rows.A12BZT7DNCF3YE.owner === 'Sam' && st3.rows.A1AT7ZZOTF8J5D.due_on === '2026-12-16');
check('legacy merge keeps the 3 saved dismissals', Object.keys(st3.dismissed).length === 3);

/* ---------- 4. history ---------- */
const hw = M.dtHistoryRowsForWeek(res, saved);
check('this week\'s history rows: 88 qualifying (live); saved rows that no longer qualify are NOT recorded unless added by hand', hw.filter(r => r[8] === 'live').length === 88 && hw.filter(r => r[8] === 'added by hand').length === 0, hw.length);
const old = [['2026-11-22', '2026-10-18', 'A', 'a', 'DII5', 2, 'Efficiency', '', 'live', 'x'], ['2026-11-29', '2026-10-25', 'A', 'a', 'DII5', 1, '', 'x', 'live', 'x']];
const mg = M.dtHistoryMerge(old, [['2026-11-29', '2026-10-25', 'A', 'a', 'DII5', 3, 'x', '', 'live', 'y']], '2026-11-29');
check('history merge replaces only the current week; earlier weeks kept as-is', mg.changed && mg.rows.length === 2 && mg.rows[0] === old[0] && mg.rows[1][5] === 3);
check('history merge with no change does not rewrite', M.dtHistoryMerge(old, [old[1].slice()], '2026-11-29').changed === false);
check('history merge with zero new rows never deletes earlier weeks', M.dtHistoryMerge(old, [], '2026-11-29').rows.length === 1);
const hs = M.dtHistorySummary([['2026-11-01', '', 'A', '', '', 2, '', '', 'backfill (no 9mo)'], ['2026-11-08', '', 'A', '', '', 3, '', '', 'backfill (no 9mo)'], ['2026-11-22', '', 'A', '', '', 1, '', '', 'live'], ['2026-11-29', '', 'A', '', '', 2, '', '', 'live'], ['2026-11-29', '', 'B', '', '', 1, '', '', 'live']]).A;
check('summary: 2 stays (W45–W46, W48–W49), 4 weeks, max severity per stay, end date = Saturday', hs.times === 2 && hs.weeks === 4 && hs.stays[0].from === '2026-11-01' && hs.stays[0].to === '2026-11-08' && hs.stays[0].maxSeverity === 3 && hs.stays[1].weeks === 2 && hs.stays[1].endDate === '2026-12-05', hs);

/* ---------- 5. backfill ---------- */
const bf = M.dtBackfill(tabs);
const weeks = [...new Set(bf.map(r => r[0]))].sort();
check('backfill covers W45–W48 (window ends 11/1, 11/8, 11/15, 11/22); never the live week', JSON.stringify(weeks) === '["2026-11-01","2026-11-08","2026-11-15","2026-11-22"]', weeks);
check('backfill rows are marked "backfill (S&Q for 9mo)"', bf.every(r => r[8] === 'backfill (S&Q for 9mo)'));
const S2 = JSON.parse(JSON.stringify(tabs.settings)); S2[1][1] = '12/6/2026';
const recon = M.dtBackfill(Object.assign({}, tabs, { settings: S2 })).filter(r => r[0] === '2026-11-29');
const live = {}; res.drivers.forEach(d => { const x = M.dtSeverity(Object.assign({}, d, { nineRating: '', nineScore: null, comm: null }), R); if (x.severity) live[d.driverId] = x.severity; });
const rmap = {}; recon.forEach(r => rmap[r[2]] = r[5]);
check('backfill engine reproduces the live W49 result exactly for every active ranked driver (9MO and Communication left out of both: neither has weekly history)', Object.keys(live).every(id => rmap[id] === live[id]) && res.drivers.every(d => !rmap[d.driverId] || live[d.driverId] === rmap[d.driverId]), Object.keys(live).filter(id => rmap[id] !== live[id]));

/* ---------- 5b. backfill start dates (days-on-list basis) ---------- */
const fsx = fs;
function parseCsv(t) { const rows = []; let r = [], f = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i];
  if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
  else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; } else if (c === '\n') { r.push(f); rows.push(r); r = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || r.length) { r.push(f); rows.push(r); } return rows; }
const csvRows = parseCsv(fsx.readFileSync(path.join(dir, 'next/history-backfill-preview.csv'), 'utf8')).slice(1).filter(r => r[2]);
const k9 = r => r.slice(0, 9).map(String).join('|');
check('history-backfill-preview.csv is exactly what dtBackfill builds (356 rows, W45–W48; round 6 adds rows)', csvRows.length === 356 && csvRows.map(k9).sort().join('\n') === bf.map(k9).sort().join('\n'));
const isSunday = w => new Date(w + 'T12:00:00Z').getUTCDay() === 0;
const minus = (w, n) => new Date(Date.parse(w + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10);
check('backfill: every Week is a Sunday and Window start = Week − 5 weeks', bf.every(r => isSunday(r[0]) && r[1] === minus(r[0], 35)));
check('backfill: no duplicate driver-week rows', new Set(bf.map(r => r[0] + '|' + r[2])).size === bf.length);
const fullHist = bf.concat(M.dtHistoryRowsForWeek(res, saved));
const HS = M.dtHistorySummary(fullHist);
const span = st => Math.round((Date.parse(st.to) - Date.parse(st.from)) / 864e5 / 7) + 1;
check('stays: weeks = consecutive Sundays spanned, stays ordered, separated by a gap', Object.values(HS).every(h => h.stays.every(st => st.weeks === span(st)) && h.stays.every((st, i) => !i || st.from > h.stays[i - 1].to) && h.times === h.stays.length));
check('saved rows: Ashley Dill current stretch starts 11/29 (1 wk); John Vega 11/1 (5 wk, capped at history start); Anthony Williamson back since 11/22 (2nd stay)',
  HS.A1AT7ZZOTF8J5D.stays.slice(-1)[0].from === '2026-11-29' && HS.A3C8GW0YZ2NENS.stays.slice(-1)[0].from === '2026-11-01' && HS.A3C8GW0YZ2NENS.stays.slice(-1)[0].weeks === 5 &&
  HS.AE1S1LZ2D4PFA.times === 2 && HS.AE1S1LZ2D4PFA.stays.slice(-1)[0].from === '2026-11-22', [HS.A1AT7ZZOTF8J5D, HS.AE1S1LZ2D4PFA]);

/* ---------- 6. Asana ---------- */
const realTasks = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/asana-tasks-2026-12-10.json'), 'utf8'));
const shp = M.dtAsanaShape(realTasks, tabs.drivers, {}, '1220749872866861');
check('real project: 8 tasks grouped under 4 assignees (Sam, Kate, Jared, Drew)', shp.tasks.length === 8 && Object.keys(shp.byAssignee).length === 4, Object.keys(shp.byAssignee));
check('real project: no task names a driver today (0 driver links)', Object.keys(shp.byDriver).length === 0, shp.byDriver);
const fake = [{ gid: '11', name: 'Ride-along with Ashley Dill', assignee: { name: 'Drew Myers' } }, { gid: '12', name: 'Talk to Sam about routes', notes: 'Samuel?', assignee: { name: 'Samantha Hill' } },
  { gid: '13', name: 'Follow up', notes: 'driver A12BZT7DNCF3YE', assignee: null }, { gid: '14', name: 'Driver review · Severity 2: X (DII5)', assignee: { name: 'Clifford Stumme' } }];
const s2 = M.dtAsanaShape(fake, tabs.drivers, { '14': 'A3C8GW0YZ2NENS' }, 'p');
check('links by full name, by Driver ID, and by tasks the tool created', s2.byDriver.A1AT7ZZOTF8J5D[0] === '11' && s2.byDriver.A12BZT7DNCF3YE[0] === '13' && s2.byDriver.A3C8GW0YZ2NENS[0] === '14');
check('no false link from a first name only ("Sam" ≠ Samuel Pinedo)', !s2.byDriver.AYRPU2QXW1U05);
check('unassigned tasks grouped under "Unassigned"', s2.byAssignee.Unassigned[0] === '13');
check('task title has no action words', M.dtTaskLabel({ severity: 2 }) === 'Driver review · Severity 2' && !bad.test(M.dtTaskLabel({ severity: 3 })));

/* ---------- 7. combined project: Code.NEXT.gs + DriverTool.NEXT.gs (+ VanTool, CortexPull) in one scope ---------- */
const KEY = 'test-key-123', props = { API_KEY: KEY, ASANA_PAT: 'pat-secret' };
const writes = [], fetched = [];
const store = {};   // Ops Center Data tabs: name → 2D array
function mkSheet(name, values) {
  return { getName: () => name, getLastRow: () => values.filter(r => r.some(x => x !== '')).length, getLastColumn: () => (values[0] || []).length,
    getDataRange: () => ({ getValues: () => values.map(r => r.slice()) }),
    getRange: (a, c, nr, nc) => {
      if (typeof a === 'string') { const col = a === 'A1' ? 0 : 1; return { getValue: () => (values[0] && values[0][col]) || '', setValue: v => { writes.push(name + '!' + a); values[0] = values[0] || []; values[0][col] = v; } }; }
      return { setValues: vs => { writes.push(name + ' setValues'); vs.forEach((r, i) => { values[a - 1 + i] = r.slice(); }); }, clearContent: () => { for (let i = 0; i < nr; i++) values[a - 1 + i] = new Array(nc).fill(''); } };
    },
    appendRow: r => { writes.push(name + ' append'); values.push(r); } };
}
const SC = '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc', DATA = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY', PL = '1jFe8slxvjPXwp_EZowukr8WZPdswbl1pZQ32hfMnCCs';
const sandbox = {
  console, Logger: { log: () => {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ text: s, setMimeType() { return this; } }) },
  Session: { getScriptTimeZone: () => 'America/Detroit' }, CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
  UrlFetchApp: { fetch: (u, o) => { fetched.push({ u, o }); if (/\/tasks\?/.test(u)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ data: realTasks, next_page: null }) };
    if (/\/sections/.test(u)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ data: [{ gid: '1221265387769592', name: 'Drew' }, { gid: '1220749872866864', name: 'Sam' }] }) };
    return { getResponseCode: () => 201, getContentText: () => JSON.stringify({ data: { gid: '999', permalink_url: 'https://app.asana.com/1/1/project/1220749872866861/task/9999999999999' } }) }; } },
  SpreadsheetApp: { openById: id => {
    if (id === SC) { const m_ = { Drivers: T2.drivers, 'Route Days': T2.routeDays, Settings: T2.settings, '9mo Detail': T2.nineDetail, 'Reliability Log': T2.reliabilityLog, 'Awareness Log': T2.awarenessLog, 'Safety & Quality': T2.sqWeekly }; return { getSheetByName: n => m_[n] ? mkSheet(n, m_[n]) : null }; }
    if (id === DATA) return { getSheetByName: n => store[n] ? mkSheet(n, store[n]) : null, insertSheet: n => { store[n] = []; return mkSheet(n, store[n]); } };
    if (id === PL) return { getSheetByName: () => null };
    throw new Error('No access to ' + id); } }
};
vm.createContext(sandbox);
const stabs = require('./fixtures/load.js')(vm.runInContext('Date', sandbox));
const T2 = stabs;
const files = ['next/Code.NEXT.gs', 'next/DriverTool.NEXT.gs', 'VanTool.gs', 'CortexPull.gs'];
for (const f of files) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sandbox, { filename: f });
check('Code.NEXT + DriverTool.NEXT + VanTool + CortexPull load together', typeof sandbox.doGet === 'function' && typeof sandbox.driverToolAsanaTasksGet_ === 'function');
const J = r => JSON.parse(r.text);
const get = p => J(sandbox.doGet({ parameter: Object.assign({ key: KEY }, p) }));
const post = b => J(sandbox.doPost({ postData: { contents: JSON.stringify(Object.assign({ key: KEY }, b)) } }));
check('driversAsanaTasks needs the key', J(sandbox.doGet({ parameter: { action: 'driversAsanaTasks' } })).error === 'Unauthorized');
store['Driver Tool'] = [[JSON.stringify(saved)]];
const dr = get({ action: 'drivers' });
check('GET drivers works and records this week\'s history', dr.ok && store['Driver Tool History'] && store['Driver Tool History'].filter(r => r[0] === '2026-11-29').length === hw.length, dr.error || (store['Driver Tool History'] || []).length);
check('GET drivers attaches history to each driver', dr.data.drivers.every(d => d.history && typeof d.history.times === 'number') && dr.data.historyAvailable === true);
// backfill then reload: earlier weeks survive, current week rewritten in place only
sandbox.driverToolHistoryBackfill();
const hb = store['Driver Tool History'].slice(1).filter(r => r[2]).length;
check('backfill appends W45–W48 rows (current week untouched)', hb === hw.length + bf.length, [hb, hw.length, bf.length]);
sandbox.driverToolHistoryBackfill();
check('running backfill twice adds nothing', store['Driver Tool History'].slice(1).filter(r => r[2]).length === hb);
get({ action: 'drivers' }); get({ action: 'drivers' });
check('reloading (Populate) keeps every history row', store['Driver Tool History'].slice(1).filter(r => r[2]).length === hb);
const dr2 = get({ action: 'drivers' });
const cd = dr2.data.drivers.find(d => d.driverId === 'A1AT7ZZOTF8J5D');
check('history shows past stays for a driver (Ashley Dill)', cd.history.times >= 1 && cd.history.stays.length === cd.history.times, cd.history);
// state ops through doPost
const r1 = post({ type: 'driversState', ops: [{ op: 'upsert', id: 'A12HVUUJZ72NMN', fields: { owner: 'Sam', due_on: '2026-12-11' } }] });
const after = JSON.parse(store['Driver Tool'][0][0]);
check('POST ops saves and returns merged state; other rows intact', r1.ok && Object.keys(after.rows).length === 20 && after.rows.A12HVUUJZ72NMN.owner === 'Sam' && after.rows.A1AT7ZZOTF8J5D.owner === 'Drew');
check('previous state kept in B1 as a one-step backup', !!store['Driver Tool'][0][1]);
const r2 = post({ type: 'driversState', data: { rows: {}, dismissed: {} } });
check('legacy POST with an EMPTY list wipes nothing', r2.ok && Object.keys(JSON.parse(store['Driver Tool'][0][0]).rows).length === 20);
store['Driver Tool'][0][0] = '{broken';
const r3 = post({ type: 'driversState', ops: [{ op: 'upsert', id: 'Z', fields: { owner: 'Sam' } }] });
check('unreadable saved state → save refused (no overwrite)', r3.ok === false && store['Driver Tool'][0][0] === '{broken');
store['Driver Tool'][0][0] = JSON.stringify(saved);
const at = get({ action: 'driversAsanaTasks' });
check('GET driversAsanaTasks is read-only (GET only, no Asana writes) and private: no by-person grouping, unlinked tasks hidden', at.ok && Object.keys(at.data.byAssignee || {}).length === 0 && at.data.privateView === true && at.data.tasks.length === 0 && fetched.every(f => !f.o || !f.o.method || f.o.method === 'get'));
check('PAT never appears in any response', !JSON.stringify([dr, at, r1]).includes('pat-secret'));
fetched.length = 0;
const ap = post({ type: 'driversAsana', by: 'test', rows: [{ driverId: 'A1AT7ZZOTF8J5D', driver: 'Ashley Dill', station: 'DII5', severity: 2, owner: 'Drew', note: 'decide at staff mtg', summary: 's', windowStart: '2026-10-25' }, { driverId: 'B', driver: 'B', station: 'DII5', severity: 1, owner: '' }] });
const sentTask = fetched.filter(f => /\/tasks$/.test(f.u)).map(f => JSON.parse(f.o.payload).data)[0];
check('Send to Asana: title "Ashley Dill – Severity 2 – decide at staff mtg", note in notes, Drew section', sentTask && sentTask.name === 'Ashley Dill – Severity 2 – decide at staff mtg' && /decide at staff mtg/.test(sentTask.notes) && sentTask.memberships[0].section === '1221265387769592', sentTask);
check('row without owner is refused', ap.results[1].ok === false);
const ap2 = post({ type: 'driversAsana', by: 'test', rows: [{ driverId: 'A1AT7ZZOTF8J5D', driver: 'Ashley Dill', station: 'DII5', severity: 2, owner: 'Drew', windowStart: '2026-10-25' }] });
check('re-send same driver/severity/owner/window is skipped (no duplicate task)', ap2.results[0].skipped === true);
const sv = J(sandbox.doGet({ parameter: { action: 'ping' } }));
check('ping still works', sv.ok === true);

/* ======================= round 3 (v5) ======================= */
const byName = n => res.drivers.find(d => d.driver === n);

/* ---------- 8. station rule ---------- */
check('S&Q cutoffs read from Settings: Blue 94 / Green 90 / Yellow 80', R.sq.blue === 94 && R.sq.green === 90 && R.sq.yellow === 80, R.sq);
check('station rule: >= 75% of counted route days at DII4 → DII4', M.dtAssignStation_({ DII4: 8, DII5: 2 }, 'DII5').station === 'DII4' && M.dtAssignStation_({ DII4: 3, DII5: 1 }, 'DII5').station === 'DII4');
check('station rule: mostly DII5 → DII5', M.dtAssignStation_({ DII4: 1, DII5: 16 }, 'DII4').station === 'DII5');
check('station rule: mixed (under 75% either way) → DII5', M.dtAssignStation_({ DII4: 7, DII5: 3 }, 'DII4').station === 'DII5' && M.dtAssignStation_({ DII4: 5, DII5: 5 }, 'DII4').station === 'DII5');
check('station rule: no counted route days → keeps the scorecard label', M.dtAssignStation_({}, 'DII4').station === 'DII4');
const seven = ['Montana Cates', 'Shelby Fredenburg', 'David Myers', 'Jaymin Velez', 'Jeison Hernandez Padilla', 'Rodney Mitchell Jr', 'Masha Nolte'];
check('the 7 drivers labelled DII4 who drive mostly at DII5 are assigned DII5', seven.every(n => byName(n) && byName(n).station === 'DII5' && byName(n).stationLabel === 'DII4'), seven.map(n => byName(n) && [n, byName(n).station]));
check('exactly those 7 change station; nobody moves to DII4', res.stationChanges.length === 7 && res.stationChanges.every(c => c.to === 'DII5' && seven.includes(c.driver)), res.stationChanges);
check('DII5 drivers who sometimes go to DII4 stay DII5', ['Kawonna Harris', 'Davontae Grace', 'Carson Sult'].every(n => byName(n).station === 'DII5'));

/* ---------- 9. missing 9mo rating → Safety & Quality average ---------- */
const sq = o => M.dtSeverity(Object.assign({ pace: 0, routeDays: 20, recentDays: 5, reliability: 0, awareness: 0, nineRating: '', nineScore: null }, o), R);
check('no 9mo rating: S&Q 95 → ok (blue), 91 → ok (green), 85 → yellow, 79 → red', sq({ sqAvg: 95 }).cats.nine === 'ok' && sq({ sqAvg: 91 }).cats.nine === 'ok' && sq({ sqAvg: 85 }).cats.nine === 'yellow' && sq({ sqAvg: 79 }).cats.nine === 'red');
check('S&Q boundaries: 90 ok, 89.9 yellow, 80 yellow, 79.9 red', sq({ sqAvg: 90 }).cats.nine === 'ok' && sq({ sqAvg: 89.9 }).cats.nine === 'yellow' && sq({ sqAvg: 80 }).cats.nine === 'yellow' && sq({ sqAvg: 79.9 }).cats.nine === 'red');
check('no 9mo rating and no S&Q average → neutral (none), no effect on severity', sq({ sqAvg: null }).cats.nine === 'none' && sq({ sqAvg: null, pace: 80 }).severity === 0);
check('a real 9mo rating still wins over S&Q', sq({ nineRating: 'Low', nineScore: 3, sqAvg: 99 }).cats.nine === 'red' && sq({ nineRating: 'High', nineScore: 20, sqAvg: 50 }).cats.nine === 'ok');
check('no 9mo rating is never counted against a driver: a yellow S&Q alone does not list them; with another yellow → severity 1', sq({ sqAvg: 85 }).severity === 0 && sq({ sqAvg: 85, pace: 80 }).severity === 1);
const noNine = res.drivers.filter(d => d.nineBasis !== 'rating');
check('12/10 data: 22 drivers have no 9mo rating; all 22 have an S&Q average (none left neutral)', noNine.length === 22 && noNine.every(d => d.nineBasis === 'sq' && d.sqAvg !== null), noNine.length);
check('S&Q tier colours for those 22: 13 blue, 5 green, 4 yellow, 0 red', JSON.stringify(['blue', 'green', 'yellow', 'red'].map(t => noNine.filter(d => d.sqTier === t).length)) === '[13,5,4,0]');
check('no "pending" wording anywhere in the driver output', res.drivers.every(d => !/pending/i.test(d.reasons.join(' ') + d.notes.join(' ') + d.summary)));
check('drivers without a 9mo rating show "S&Q nn.n% (no 9MO rating)" in the reason when it is yellow/red', noNine.filter(d => d.cats.nine === 'yellow' || d.cats.nine === 'red').every(d => /S&Q \d+\.\d% \(no 9MO rating\)/.test(d.reasons.join(' '))));

/* ---------- 10. efficiency rules: AT, floor, cap, out-of-order fix ---------- */
const E = M.DT_EFF_RULES;
const rec = o => Object.assign({ counts: true, route: 'CX1', planned: 400, over: 0, fix: null }, o);
check('rules in force: floor -300, cap ±300, all AT routes ignored, station share 75%', E.floor === -300 && E.cap === 300 && E.atIgnoreAll === true && E.stationMinShare === 0.75, E);
check('AT route ignored, full-size (AT28, +515) and small (AT3, planned 80 min)', M.dtEffValue_(rec({ route: 'AT28', over: 515.5, planned: 380 }), E).use === false && M.dtEffValue_(rec({ route: 'AT3', over: 20, planned: 80 }), E).use === false && M.dtEffValue_(rec({ route: 'AT28' }), E).rule === 'AT route');
check('routes named like CX/AV are not treated as AT', M.dtEffValue_(rec({ route: 'CX28', over: 20 }), E).use === true && M.dtEffValue_(rec({ route: 'AV2', over: 20 }), E).use === true);
check('impossible value -744 is dropped (below the -300 floor)', (v => v.use === false && v.rule === 'impossible')(M.dtEffValue_(rec({ over: -744.4 }), E)));
check('floor boundary: -300 is kept (then capped to -150), -300.1 is dropped', M.dtEffValue_(rec({ over: -300 }), E).use === true && M.dtEffValue_(rec({ over: -300.1 }), E).use === false);
check('cap: +372.8 → +300, -299 stays -299, +243 stays +243 (no longer capped), +300 stays +300, +49 unchanged', M.dtEffValue_(rec({ over: 372.8 }), E).v === 300 && M.dtEffValue_(rec({ over: -299 }), E).v === -299 && M.dtEffValue_(rec({ over: 243.1 }), E).v === 243.1 && M.dtEffValue_(rec({ over: 300 }), E).v === 300 && M.dtEffValue_(rec({ over: 49 }), E).v === 49);
check('out-of-order fix replaces the sheet value: +413 → +12', (v => v.use && v.v === 12 && v.rule === 'out of order')(M.dtEffValue_(rec({ over: 413, fix: { over: 12 } }), E)));
check('route days not counted for efficiency stay out', M.dtEffValue_(rec({ counts: false, over: 10 }), E).use === false);
check('Dakota fix is the built-in one-off: CX296 on 11/23 → +12', M.DT_ROUTE_FIXES.length === 1 && M.DT_ROUTE_FIXES[0].driverId === 'AYL7MFF8FMAEG' && M.DT_ROUTE_FIXES[0].over === 12 && M.DT_ROUTE_FIXES[0].date === '2026-11-23');
const jw = byName('Jonathon Wise'), bc = byName('Brianne Clayton'), dm = byName('Dakota Mendez');
check('Jonathon Wise: AT28 on 11/15 (+515.5) ignored → efficiency +66.5 (yellow, one yellow only), 6 route days, severity 0', jw.severity === 0 && jw.pace === 66.5 && jw.routeDays === 6 && jw.adjusted.some(a => a.rule === 'AT route' && a.route === 'AT28'), [jw.severity, jw.pace, jw.routeDays]);
check('Brianne Clayton: -744.4 on CX296 11/23 dropped → efficiency +21.6, 19 route days, severity 0', bc.severity === 0 && bc.pace === 21.6 && bc.routeDays === 19 && bc.adjusted.some(a => a.rule === 'impossible' && Math.round(a.was) === -744), [bc.severity, bc.pace, bc.routeDays]);
check('Dakota Mendez: out-of-order CX296 11/23 counted as +12 → efficiency +118.5, still severity 2', dm.severity === 2 && dm.pace === 118.5 && dm.adjusted.some(a => a.rule === 'out of order' && a.now === 12), [dm.severity, dm.pace]);
const noFix = M.dtCompute(tabs, { now: new Date('2026-12-10T22:00:00-05:00'), fixes: [] });
check('without the Dakota fix his efficiency is higher (the sheet value is used)', noFix.drivers.find(d => d.driver === 'Dakota Mendez').pace > dm.pace, noFix.drivers.find(d => d.driver === 'Dakota Mendez').pace);
const ooo = JSON.parse(JSON.stringify(tabs.routeDays));
const H0 = ooo[0]; const iOO = H0.length;
ooo[0] = H0.concat(['Out Of Order', 'Last Stop Actual', 'Last Stop Planned']);
const dk = ooo.findIndex((r, i) => i > 0 && r[H0.indexOf('Driver ID')] === 'AYL7MFF8FMAEG' && String(r[H0.indexOf('Route')]) === 'CX296' && M.dtDay_ ? false : false);
// optional columns: flag a route out of order with last-stop times 6:48 PM vs 6:36 PM → +12
const tgt = ooo.findIndex((r, i) => i > 0 && r[H0.indexOf('Driver ID')] === 'A2FBBE34XZ1TTV' && r[H0.indexOf('Route')] === 'CX63');   // 11/1, inside the window
ooo[tgt] = ooo[tgt].concat(['TRUE', '6:48 PM', '6:36 PM']);
const withCols = M.dtCompute(Object.assign({}, tabs, { routeDays: ooo }), { now: new Date('2026-12-10T22:00:00-05:00') });
check('optional Route Days columns (Out Of Order + last-stop times 6:48 vs 6:36) give +12', withCols.drivers.find(d => d.driverId === 'A2FBBE34XZ1TTV').adjusted.some(a => a.rule === 'out of order' && a.now === 12), withCols.drivers.find(d => d.driverId === 'A2FBBE34XZ1TTV').adjusted);
check('time parser: "6:48 PM" and "18:48" are both 1128 minutes', M.dtTimeMin_('6:48 PM') === 1128 && M.dtTimeMin_('18:48') === 1128);
const adjCount = {}; res.adjustments.forEach(a => adjCount[a.rule] = (adjCount[a.rule] || 0) + 1);
check('adjustments in the 6-week window: 76 AT ignored, 4 impossible dropped, 8 days capped at ±300, 1 out-of-order fix', adjCount['AT route'] === 76 && adjCount.impossible === 4 && adjCount.capped === 8 && adjCount['out of order'] === 1, adjCount);

/* ---------- 11. names ---------- */
const ctxN = M.dtBuildCtx_(tabs, {}), people = ctxN.people;
const rn = n => M.dtResolveName_(n, people);
check('"Shawn Colter" (Awareness Log) → Shawn Regenos, fuzzy match', rn('Shawn Colter').id === 'A3A0BIB6ATOM8C' && /fuzzy/.test(rn('Shawn Colter').method), rn('Shawn Colter'));
check('"Brandon Johnson" with no Jr/Sr is shared by the two Brandon Johnsons → not guessed, flagged with both candidates', rn('Brandon Johnson').id === null && rn('Brandon Johnson').candidates.length === 2, rn('Brandon Johnson'));
check('"Brandon Johnson Sr." → Brandon Alexander Johnson (A9X93ZST4EURY), exact via other names', rn('Brandon Johnson Sr.').id === 'A9X93ZST4EURY', rn('Brandon Johnson Sr.'));
check('"Brandon Johnson Jr" is not assigned to the Sr driver (flagged instead)', rn('Brandon Johnson Jr').id !== 'A9X93ZST4EURY', rn('Brandon Johnson Jr'));
check('the two Brandon Johnsons stay separate by Driver ID in the computed list', res.drivers.filter(d => /Brandon (Alexander|Damarco) Johnson/.test(d.driver)).length === 2);
check('a single first name or unknown name is not matched', rn('Ashley').id === null && rn('Nobody Here').id === null);
check('name variants (spelled differently across tabs) are listed and matched by Driver ID', ['DeWayne Jr', 'Jeremy Lopez', 'Trinity Beasley', 'Shawn Regenos'].every(n => res.nameReport.variants.some(v => v.tabName === n && v.matchedBy === 'Driver ID')) && res.nameReport.variants.filter(v => /Johnson/.test(v.tabName)).length === 2, res.nameReport.variants.map(v => v.tabName));
check('Awareness "Shawn Colter" reported as matched; no unmatched Awareness names', res.nameReport.awareness.length === 1 && res.nameReport.awareness[0].matchedTo === 'Shawn Regenos' && res.nameReport.unmatchedAwareness.length === 0, res.nameReport.awareness);
const extraN = [];
[['routeDays', 'Driver'], ['sqWeekly', 'Name on Scorecard']].forEach(([tb, cn]) => { const h = tabs[tb][0]; tabs[tb].slice(1).forEach(r => { if (r[h.indexOf('Driver ID')] && r[h.indexOf(cn)]) extraN.push({ id: String(r[h.indexOf('Driver ID')]), name: String(r[h.indexOf(cn)]) }); }); });
const shpB = M.dtAsanaShape([{ gid: '21', name: 'Talk to Brandon Johnson about routes', assignee: { name: 'Drew Myers' } }, { gid: '22', name: 'Check on Shawn Colter Regenos', assignee: { name: 'Sam' } }, { gid: '23', name: 'Ride along: Trinity Beasley', assignee: { name: 'Sam' } }, { gid: '24', name: 'Talk to Shawn Colter', assignee: { name: 'Sam' } }], tabs.drivers, {}, 'p', extraN);
check('Asana: partial spelling "Shawn Colter" links to Shawn Regenos', shpB.byDriver.A3A0BIB6ATOM8C && shpB.byDriver.A3A0BIB6ATOM8C.includes('24'), shpB.byDriver);
check('Asana: a task that only says "Brandon Johnson" is not linked to either Brandon (listed as ambiguous)', !shpB.byDriver.A9X93ZST4EURY && !shpB.byDriver.AKPDWXEKOHHNQ && shpB.ambiguous.length === 1 && shpB.ambiguous[0].candidates.length === 2, shpB.ambiguous);
check('Asana: name variants link through the other spellings (Shawn Colter Regenos, Trinity … Beasley)', shpB.byDriver.A3A0BIB6ATOM8C && shpB.byDriver.A3A0BIB6ATOM8C[0] === '22' && shpB.byDriver.A27M5BOUOVPJMQ && shpB.byDriver.A27M5BOUOVPJMQ[0] === '23', shpB.byDriver);

/* ---------- 12. trends ---------- */
check('trend direction, lower is better (efficiency/reliability/awareness): drop = better, rise = worse, within tolerance = flat', M.dtTrendDir_(10, 20, true, 5) === 'better' && M.dtTrendDir_(30, 20, true, 5) === 'worse' && M.dtTrendDir_(23, 20, true, 5) === 'flat');
check('trend direction, higher is better (S&Q): rise = better, drop = worse', M.dtTrendDir_(95, 90, false, 1) === 'better' && M.dtTrendDir_(85, 90, false, 1) === 'worse' && M.dtTrendDir_(90.5, 90, false, 1) === 'flat');
check('trend with missing data → null', M.dtTrendDir_(null, 1, true, 0) === null && M.dtTrendDir_(1, null, true, 0) === null);
check('every driver has per-category trends (eff, rel, aw, nine)', res.drivers.every(d => d.trend && ['eff', 'rel', 'aw', 'nine'].every(k => d.trend[k] && 'dir' in d.trend[k])));
check('trend arrows agree with the numbers: efficiency up by more than 5 → worse, down by more than 5 → better', res.drivers.every(d => { const t = d.trend.eff; if (t.cur === null || t.prev === null) return t.dir === null; const dd = t.cur - t.prev; return Math.abs(dd) <= 5 ? t.dir === 'flat' : dd > 0 ? t.dir === 'worse' : t.dir === 'better'; }));
check('S&Q trend: up by more than 1 point → better', res.drivers.every(d => { const t = d.trend.nine; if (t.cur === null || t.prev === null) return t.dir === null; const dd = t.cur - t.prev; return Math.abs(dd) <= 1 ? t.dir === 'flat' : dd > 0 ? t.dir === 'better' : t.dir === 'worse'; }));
check('prior window is the 6 weeks ending one week earlier (10/18 – 11/28)', res.priorWindow.start === '2026-10-18' && res.priorWindow.lastWeek === '2026-11-22', res.priorWindow);
const trHist = [['2026-11-22', '', 'T1', '', '', 3, '', '', 'live'], ['2026-11-29', '', 'T1', '', '', 1, '', '', 'live'], ['2026-11-22', '', 'T2', '', '', 1, '', '', 'live']];
const trData = { window: { lastWeek: '2026-11-29' }, drivers: [{ driverId: 'T1', severity: 1 }, { driverId: 'T2', severity: 2 }, { driverId: 'T3', severity: 0 }] };
M.dtAttachHistory(trData, trHist);
check('overall severity trend vs last recorded week: 3 → 1 better, 1 → 2 worse, not listed either week → flat', trData.drivers[0].severityTrend.dir === 'better' && trData.drivers[1].severityTrend.dir === 'worse' && trData.drivers[2].severityTrend.dir === 'flat', trData.drivers.map(d => d.severityTrend));
const trData2 = { window: { lastWeek: '2026-11-29' }, drivers: [{ driverId: 'T1', severity: 1 }] };
M.dtAttachHistory(trData2, [['2026-11-29', '', 'T1', '', '', 1, '', '', 'live']]);
check('no recorded previous week → severity trend unknown (null), no arrow', trData2.drivers[0].severityTrend.dir === null);

/* ---------- 13. Populate ops: grey / ungrey / never removes; Remove, Close, Reopen ---------- */
const T0 = '2026-12-10T22:00:00.000Z';
const base = { rows: {
  Q1: { driver: 'Qualifies', owner: 'Sam', note: 'keep me' },
  N1: { driver: 'No longer qualifies', owner: 'Drew', due_on: '2026-12-16' },
  G1: { driver: 'Left the data' },
  M1: { driver: 'Added by hand', manual: true },
  C1: { driver: 'Closed one', closed: { on: '2026-12-01', reason: 'done' } },
  GR: { driver: 'Greyed earlier', greyed: '2026-12-03T10:00:00Z', greyReason: 'No longer severity 1–3' }
}, dismissed: {} };
let ps = M.dtApplyOps(JSON.parse(JSON.stringify(base)), [
  { op: 'grey', id: 'N1', window: 'w', reason: 'No longer severity 1–3' },
  { op: 'grey', id: 'G1', window: 'w', reason: 'Not in the data' },
  { op: 'grey', id: 'M1', window: 'w', reason: 'x' },
  { op: 'grey', id: 'C1', window: 'w', reason: 'x' }
], 'x', T0);
check('Populate grey: a driver who no longer qualifies is greyed but stays on the list with owner and due date', ps.rows.N1.greyed && ps.rows.N1.owner === 'Drew' && ps.rows.N1.due_on === '2026-12-16' && ps.rows.N1.greyReason === 'No longer severity 1–3');
check('Populate grey: a driver who left the data is greyed, not removed', !!ps.rows.G1.greyed);
check('Populate never greys a driver added by hand', !ps.rows.M1.greyed);
check('Populate never greys or changes a closed driver', ps.rows.C1.closed.on === '2026-12-01' && !ps.rows.C1.greyed);
check('Populate never removes: all 6 rows still present', Object.keys(ps.rows).length === 6);
check('qualifying driver untouched by grey ops on others', ps.rows.Q1.note === 'keep me' && !ps.rows.Q1.greyed);
const ev = [];
ps = M.dtApplyOps(ps, [{ op: 'ungrey', id: 'GR', window: 'w', week: '2026-11-29', severity: 2 }, { op: 'ungrey', id: 'Q1' }], 'x', '2026-12-11T15:00:00.000Z', ev);
check('greyed driver qualifies again → active again, added date reset (new stay), stays counted', !ps.rows.GR.greyed && ps.rows.GR.added === '2026-12-11T15:00:00.000Z' && ps.rows.GR.stays === 2 && ps.rows.GR.severityAtAdd === 2, ps.rows.GR);
check('reactivation records a "reactivated" history event for the data week', ev.length === 1 && ev[0].kind === 'reactivated' && ev[0].id === 'GR' && ev[0].week === '2026-11-29', ev);
check('ungrey on a row that is not greyed does nothing', !ps.rows.Q1.reactivatedAt);
// Remove
let rs = M.dtApplyOps(JSON.parse(JSON.stringify(base)), [{ op: 'dismiss', id: 'N1', window: '2026-10-25' }], 'x', T0);
check('Remove (per-row) takes that one driver off; the others stay', !rs.rows.N1 && Object.keys(rs.rows).length === 5 && rs.dismissed.N1 === '2026-10-25');
rs = M.dtApplyOps(rs, [{ op: 'undismiss', id: 'N1' }], 'x', T0);
check('Remove can be undone with the saved owner and due date', rs.rows.N1.owner === 'Drew' && rs.rows.N1.due_on === '2026-12-16');
// Close / reopen
const cev = [];
let cs = M.dtApplyOps(JSON.parse(JSON.stringify(base)), [{ op: 'close', id: 'Q1', on: '2026-12-09', week: '2026-11-29', reason: 'improved', source: 'manual' }], 'Cliff', T0, cev);
check('Close records the closed date, reason and who closed it; the row stays in the saved list', cs.rows.Q1.closed.on === '2026-12-09' && cs.rows.Q1.closed.reason === 'improved' && cs.rows.Q1.closed.by === 'Cliff' && cs.rows.Q1.note === 'keep me', cs.rows.Q1.closed);
check('Close writes a "closed" history event with the closed date and reason', cev.length === 1 && cev[0].kind === 'closed' && cev[0].on === '2026-12-09' && cev[0].reason === 'improved', cev);
let cs2 = M.dtApplyOps(JSON.parse(JSON.stringify(base)), [{ op: 'close', id: 'Q1', on: 'garbage', reason: '' }], 'x', '2026-12-11T03:30:00.000Z');
check('Close without a valid date uses today in Detroit (12/11 03:30 UTC = 12/10 in Detroit)', cs2.rows.Q1.closed.on === '2026-12-10', cs2.rows.Q1.closed);
let cs3 = M.dtApplyOps(JSON.parse(JSON.stringify(base)), [{ op: 'close', id: 'N1', on: '2026-12-08', reason: 'Asana task completed 12/8', source: 'asana', asanaGid: '777' }], 'x', T0);
check('Close from the Asana completion date is marked source "asana" with the task gid', cs3.rows.N1.closed.source === 'asana' && cs3.rows.N1.closed.asanaGid === '777' && cs3.rows.N1.closed.on === '2026-12-08');
cs = M.dtApplyOps(cs, [{ op: 'grey', id: 'Q1' }, { op: 'ungrey', id: 'Q1' }], 'x', T0);
check('Populate ops leave a closed driver closed', cs.rows.Q1.closed.on === '2026-12-09' && !cs.rows.Q1.greyed);
cs = M.dtApplyOps(cs, [{ op: 'reopen', id: 'Q1' }], 'x', T0);
check('Reopen clears the close and keeps a log of the earlier close', !cs.rows.Q1.closed && cs.rows.Q1.closedLog.length === 1 && cs.rows.Q1.closedLog[0].reason === 'improved');
check('Close/grey fields cannot be set through a plain upsert', (u => !u.rows.Q1.closed && !u.rows.Q1.greyed)(M.dtApplyOps(JSON.parse(JSON.stringify(base)), [{ op: 'upsert', id: 'Q1', fields: { closed: { on: 'x' }, greyed: 'x' } }], 'x', T0)));

/* ---------- 14. history: closed ends a stay, reactivated starts a new one ---------- */
const hr = [
  ['2026-11-08', '', 'H1', '', '', 2, '', '', 'live'], ['2026-11-15', '', 'H1', '', '', 2, '', '', 'live'], ['2026-11-22', '', 'H1', '', '', 2, '', '', 'live'],
  ['2026-11-15', '2026-11-18', 'H1', '', '', 0, 'improved', '', 'closed'],
  ['2026-11-22', '', 'H2', '', '', 1, '', '', 'live'], ['2026-11-29', '', 'H2', '', '', 2, '', '', 'live'],
  ['2026-11-29', '2026-12-02', 'H2', '', '', 2, '', '', 'reactivated']
];
const HS2 = M.dtHistorySummary(hr);
check('closed event ends the stay on the closed date and keeps the reason', HS2.H1.stays[0].closedOn === '2026-11-18' && HS2.H1.stays[0].endDate === '2026-11-18' && HS2.H1.stays[0].closeReason === 'improved', HS2.H1);
check('closed row is not counted as a week on the list', HS2.H1.weeks === 3);
check('reactivated event splits consecutive weeks into a new stay', HS2.H2.times === 2 && HS2.H2.stays[1].reactivated === true && HS2.H2.stays[0].weeks === 1, HS2.H2);
const mOld = [['2026-11-29', '', 'A', '', '', 1, '', '', 'live'], ['2026-11-29', '2026-12-01', 'B', '', '', 0, 'why', '', 'closed'], ['2026-11-22', '', 'A', '', '', 1, '', '', 'live']];
const mNew = M.dtHistoryMerge(mOld, [['2026-11-29', '', 'A', '', '', 3, '', '', 'live']], '2026-11-29');
check('refreshing this week\'s history keeps the closed event row of this week', mNew.rows.some(r => r[8] === 'closed') && mNew.rows.filter(r => r[2] === 'A' && r[0] === '2026-11-29')[0][5] === 3, mNew.rows);
const handSt = { rows: { MH: { manual: true }, GH: { greyed: 'x' }, CH: { manual: true, closed: { on: '2026-12-01' } }, NH: {} } };
const handRows = M.dtHistoryRowsForWeek(res, handSt);
check('history "added by hand" only for hand-added rows that are active (not greyed, not closed)', handRows.filter(r => r[8] === 'added by hand').map(r => r[2]).join() === 'MH', handRows.filter(r => r[8] === 'added by hand'));

/* ---------- 15. Asana title and deep link ---------- */
check('Asana title "<Driver> – <Issue> – <Action>"', M.dtAsanaTitle({ driver: 'Ashley Dill', severity: 2, reds: ['eff'], note: 'Ride along\nsecond line' }) === 'Ashley Dill – Severity 2 (Efficiency) – Ride along');
check('Asana title defaults the action to "Review" when there is no note', M.dtAsanaTitle({ driver: 'X Y', severity: 1, reds: [] }) === 'X Y – Severity 1 – Review');
check('Asana body links back to the tool and deep-links to the driver', /#\/planning\/drivers\?driver=ABC/.test(M.dtAsanaNotes({ driverId: 'ABC', summary: 'S' }, 'me')) && /operations-center#\/planning\/drivers\n/.test(M.dtAsanaNotes({ driverId: 'ABC', summary: 'S' }, 'me')));

/* ---------- 16. Round 4: chosen actions + Asana privacy ---------- */
{
  const t4 = '2026-12-11T12:00:00Z';
  let a = M.dtApplyOps({ rows: { D1: { driver: 'Jane Doe', actions: ['Downgrade', 'Termination Review'] } } }, [], 'x', t4);
  check('round 4: an old saved suggestion (actions without actionsSet) is not a chosen action', M.dtRowActions_(a.rows.D1).length === 0);
  a = M.dtApplyOps(a, [{ op: 'upsert', id: 'D1', fields: { actions: ['Downgrade', 'Required Improvement Plan', 'Bogus', 'Downgrade'], actionsSet: false } }], 'x', t4);
  check('round 4: picked actions are saved via upsert, cleaned and in severity order', JSON.stringify(a.rows.D1.actions) === '["Required Improvement Plan","Downgrade"]' && a.rows.D1.actionsSet === true, a.rows.D1);
  a = M.dtApplyOps(a, [{ op: 'upsert', id: 'D1', fields: { owner: 'Sam' } }], 'x', t4);
  check('round 4: another field change keeps the chosen actions', M.dtRowActions_(a.rows.D1).join('|') === 'Required Improvement Plan|Downgrade');
  a = M.dtApplyOps(a, [{ op: 'upsert', id: 'D1', fields: { actions: [] } }], 'x', t4);
  check('round 4: unticking every action saves an empty list', a.rows.D1.actions.length === 0 && a.rows.D1.actionsSet === true);
  const base = { driverId: 'D1', driver: 'Jane Doe', severity: 3, reds: ['nine', 'eff'], note: 'Ride along Friday' };
  check('round 4: Asana title with chosen actions "<Driver> – <Issue> – <Actions>"', M.dtAsanaTitle(Object.assign({}, base, { actions: ['Downgrade', 'Required Improvement Plan'] })) === 'Jane Doe – Severity 3 (9MO, Efficiency) – Required Improvement Plan + Downgrade', M.dtAsanaTitle(Object.assign({}, base, { actions: ['Downgrade', 'Required Improvement Plan'] })));
  check('round 4: no action chosen → note, then "Review"', /– Ride along Friday$/.test(M.dtAsanaTitle(base)) && /– Review$/.test(M.dtAsanaTitle(Object.assign({}, base, { note: '' }))));
  const body = M.dtAsanaNotes(Object.assign({}, base, { actions: ['Required Improvement Plan', 'Downgrade'], summary: 'S' }), 'Cliff');
  check('round 4: Asana body lists the chosen actions and keeps note, metrics and the deep link', /^Actions chosen: Required Improvement Plan \+ Downgrade\n/.test(body) && /Note: Ride along Friday/.test(body) && /S/.test(body) && /driver=D1/.test(body), body);
  check('round 4: Asana body without chosen actions has no "chosen" line', !/chosen/.test(M.dtAsanaNotes(Object.assign({}, base, { summary: 'S' }))));
  const shaped = { tasks: [{ gid: '1' }, { gid: '2' }, { gid: '3' }], byDriver: { D1: ['2'] }, byAssignee: { Sam: ['1', '2'], Drew: ['3'] }, ambiguous: [{ gid: '3' }] };
  const priv = M.dtAsanaPrivate_(JSON.parse(JSON.stringify(shaped)), { '1': 'D1' });
  check('round 4: Asana read keeps only tool-sent tasks and driver-linked tasks', priv.tasks.map(t => t.gid).sort().join(',') === '1,2' && priv.tasks.find(t => t.gid === '1').sentByTool === true && priv.tasks.find(t => t.gid === '2').sentByTool === false);
  check('round 4: by-person grouping and unlinked ambiguous entries are removed', Object.keys(priv.byAssignee).length === 0 && priv.ambiguous.length === 0 && M.dtAsanaPrivate_(JSON.parse(JSON.stringify(Object.assign({}, shaped, { ambiguous: [{ gid: '2' }] }))), {}).ambiguous.length === 1 && priv.byDriver.D1[0] === '2');
}

/* ---------- 12. round 5 (Clifford 12/13): Communication is the fifth category, cap ±300, 9MO wording, last-week Asana line ---------- */
check('Communication cuts read from the scorecard Settings tab: Blue 4.0, Green 3.0, Yellow 2.0', JSON.stringify(R.comm) === '{"blue":4,"green":3,"yellow":2}', R.comm);
check('five graded categories, 9MO first, Communication last', JSON.stringify(res.categories) === '["nine","eff","rel","aw","comm"]', res.categories);
const cm = o => M.dtSeverity(Object.assign({ pace: 0, routeDays: 20, recentDays: 5, reliability: 0, awareness: 0, nineRating: 'High', nineScore: 20, comm: 4 }, o), R);
check('Communication boundaries: 4 ok, 3 ok, 2.99 yellow, 2 yellow, 1.99 red', cm({ comm: 4 }).cats.comm === 'ok' && cm({ comm: 3 }).cats.comm === 'ok' && cm({ comm: 2.99 }).cats.comm === 'yellow' && cm({ comm: 2 }).cats.comm === 'yellow' && cm({ comm: 1.99 }).cats.comm === 'red');
check('no Communication value → neutral, no effect on severity', cm({ comm: null }).cats.comm === 'none' && cm({ comm: undefined, pace: 80 }).severity === 0);
check('Communication yellow + another yellow → severity 1; one yellow alone → not listed', cm({ comm: 2.5, pace: 80 }).severity === 1 && cm({ comm: 2.5 }).severity === 0);
check('Communication red alone → 2; red + yellow → 2 (one red is always 2); red + another red → 3', cm({ comm: 1.5 }).severity === 2 && cm({ comm: 1.5, pace: 80 }).severity === 2 && cm({ comm: 1.5, reliability: 0.6 }).severity === 3);
check('Communication shows in the reasons and in the Asana issue label', /communication 1\.50/.test(cm({ comm: 1.5 }).reasons.join(' ')) && M.dtAsanaTitle({ driver: 'X', severity: 2, reds: ['comm'], actions: [] }).indexOf('(Communication)') > -1, cm({ comm: 1.5 }).reasons);
check('9MO wording: the label is "9MO" in reasons, notes and summaries', res.categoryLabels.nine === '9MO' && !/9mo/.test(res.drivers.map(d => d.reasons.join(' ') + d.notes.join(' ') + d.summary).join(' ')));
const gd = n => res.drivers.find(d => d.driver === n);
check('James Jones: efficiency +61.5 (yellow) + reliability 0.33 (yellow) → severity 1', gd('James Jones').severity === 1 && gd('James Jones').cats.eff === 'yellow' && gd('James Jones').cats.rel === 'yellow' && gd('James Jones').pace === 61.5, [gd('James Jones').severity, gd('James Jones').pace]);
check('Haley Jones: still severity 2 (AT routes ignored leave 1 day, efficiency not graded; reliability red)', gd('Haley Jones').severity === 2 && gd('Haley Jones').cats.eff === 'few' && gd('Haley Jones').cats.rel === 'red');
check('Kawonna Harris: efficiency red + Communication red (1.86) → severity 3', gd('Kawonna Harris').severity === 3 && gd('Kawonna Harris').cats.comm === 'red' && gd('Kawonna Harris').comm === 1.86, [gd('Kawonna Harris').severity, gd('Kawonna Harris').comm]);
{
  const H = tabs.drivers[0], ix = n => H.indexOf(n), sv = (r, y) => r >= 2 ? 3 : r === 1 ? (y >= 2 ? 3 : 2) : y >= 3 ? 2 : y === 2 ? 1 : 0, diff = [];
  tabs.drivers.slice(1).forEach(row => {
    if (String(row[ix('In Rankings')]).toUpperCase() !== 'TRUE') return;
    const d = gd(row[ix('Driver')]); if (!d) return;
    const t = ['Eff Tier', 'Rel Tier', 'Aw Tier', 'Comm Tier', '9mo Tier'].map(n => row[ix(n)] === '' ? null : Number(row[ix(n)]));
    if (t[4] === null) t[4] = { red: 4, yellow: 3, ok: 2 }[d.cats.nine] || null;
    if (sv(t.filter(x => x === 4).length, t.filter(x => x === 3).length) !== d.severity) diff.push(d.driver);
  });
  check('12/10 vs scorecard colours incl. Communication: exactly the 8 drivers from the kept efficiency rules (AT ignored, under 3 days, day cap ±300, +100 rounding) plus the 19 drivers that round 6 lists for yellow efficiency + rescued > 25%',
    JSON.stringify(diff.sort()) === JSON.stringify(['Brian Horton Jr', 'Bryan Benitez', 'Carson Sult', 'Chaylin Janesheski', 'Chloe Hampton', 'Damien Fowler', 'Dayton William Quinn', 'Dennis Lawson', 'Evan Brown', 'Haley Jones', 'Jacob Figueroa', 'Jacob Williams', 'Jason Gayosso', 'Jeremy Lopez', 'Jonathon Wise', 'Jordan Stevens', 'Kayla Musch', 'Khaliyah Stewart', 'Luke Wilson', 'Marcus Manda', 'Michael Brown', 'Noah Guardiola', 'Preston Shannon', 'Samuel Pinedo', 'Terrel Harris', 'Tihesha Gary', 'Tyrone Campbell'].sort()), diff);
}
check('Asana summary (sent in the task body) has last week, never "last 2 wk" / 2-week efficiency', res.drivers.every(d => /Efficiency \(6 wk\): \S+ · last week: \S+\n/.test(d.summary) && !/last 2 wk|latest wk/.test(d.summary)));
check('Asana body carries the last-week efficiency and Communication', /last week:/.test(M.dtAsanaNotes({ driverId: 'ABC', summary: gd('Kawonna Harris').summary }, 'me')) && /Communication: 1\.86/.test(M.dtAsanaNotes({ driverId: 'ABC', summary: gd('Kawonna Harris').summary }, 'me')));
check('rules payload carries the Communication cuts and the cap of 300', res.rules.comm.yellow === 2 && res.dataRules.cap === 300);

/* ---------- round 6: yellow efficiency + rescued > 25% = at least Severity 1 ---------- */
{
  const R6 = res.rules;
  check('round 6: separate setting rescuedSev1 = 0.25; the bold rescued display threshold stays 0.40', R6.rescuedSev1 === 0.25 && R6.rescued === 0.40, [R6.rescuedSev1, R6.rescued]);
  const mk = o => M.dtSeverity(Object.assign({ pace: 80, routeDays: 20, recentDays: 5, reliability: 0, awareness: 0, nineRating: 'High', nineScore: 20, comm: 4, rescuedPct: 0 }, o), R6);
  check('yellow efficiency alone (no rescued) is not listed', mk({}).cats.eff === 'yellow' && mk({}).severity === 0);
  check('yellow efficiency + rescued 25.1% → Severity 1', mk({ rescuedPct: 0.251 }).severity === 1 && mk({ rescuedPct: 0.251 }).rescuedSev1 === true);
  check('yellow efficiency + rescued exactly 25% → NOT listed by this rule', mk({ rescuedPct: 0.25 }).severity === 0 && mk({ rescuedPct: 0.25 }).rescuedSev1 === false);
  check('yellow efficiency + rescued 24.9% → not listed', mk({ rescuedPct: 0.249 }).severity === 0);
  check('yellow efficiency + rescued 33% → Severity 1, reason "Yellow efficiency + rescued 33%" in reasons and notes (i tooltip)', (() => { const d = mk({ rescuedPct: 1 / 3 }); return d.severity === 1 && d.reasons.indexOf('Yellow efficiency + rescued 33%') >= 0 && d.notes.indexOf('Yellow efficiency + rescued 33%') >= 0; })());
  check('yellow efficiency + rescued 26% → Severity 1', mk({ rescuedPct: 0.26 }).severity === 1);
  check('red efficiency + rescued 60% is NOT affected by this rule: one red alone stays Severity 2', mk({ pace: 120, rescuedPct: 0.6 }).cats.eff === 'red' && mk({ pace: 120, rescuedPct: 0.6 }).severity === 2 && mk({ pace: 120, rescuedPct: 0.6 }).rescuedSev1 === false);
  check('red efficiency alone with rescued 0 stays Severity 2', mk({ pace: 120 }).severity === 2);
  check('green efficiency + rescued 60% → not listed', mk({ pace: 40, rescuedPct: 0.6 }).severity === 0);
  check('efficiency not graded (fewer than 3 route days) + rescued 60% → not listed', mk({ routeDays: 2, rescuedPct: 0.6 }).cats.eff === 'few' && mk({ routeDays: 2, rescuedPct: 0.6 }).severity === 0);
  check('no rescued data → not listed', mk({ rescuedPct: null }).severity === 0);
  check('yellow efficiency + one other yellow is Severity 1 already; the rule keeps 1', mk({ reliability: 0.3, rescuedPct: 0.5 }).severity === 1);
  check('yellow efficiency + two other yellows (no red, 3 yellows) stays Severity 2', mk({ reliability: 0.3, awareness: 2, rescuedPct: 0.5 }).severity === 2);
  check('yellow efficiency + one red stays Severity 2 (higher value kept)', mk({ reliability: 0.6, rescuedPct: 0.5 }).severity === 2);
  check('yellow efficiency + two reds stays Severity 3 (higher value kept)', mk({ reliability: 0.6, awareness: 3, rescuedPct: 0.5 }).severity === 3);
  check('a custom rescuedSev1 setting is honoured', M.dtSeverity({ pace: 80, routeDays: 20, recentDays: 5, reliability: 0, awareness: 0, nineRating: 'High', nineScore: 20, comm: 4, rescuedPct: 0.3 }, Object.assign({}, R6, { rescuedSev1: 0.35 })).severity === 0);
  const dq = gd('Dayton William Quinn');
  check('12/10 data: Dayton William Quinn (yellow efficiency, rescued 41.7%) is now Severity 1', dq.severity === 1 && dq.cats.eff === 'yellow' && Math.abs(dq.rescuedPct - 0.417) < 0.002 && dq.reasons.indexOf('Yellow efficiency + rescued 42%') >= 0, [dq.severity, dq.rescuedPct]);
  check('12/10 data: Toney Randle (yellow efficiency, rescued exactly 25%) is not listed', gd('Toney Randle').severity === 0 && Math.abs(gd('Toney Randle').rescuedPct - 0.25) < 1e-9, [gd('Toney Randle').severity, gd('Toney Randle').rescuedPct]);
  const newly = res.drivers.filter(d => d.rescuedSev1 && d.reds.length === 0 && d.yellows.length <= 1);
  check('12/10 data: 19 drivers newly listed at Severity 1 by the round 6 rule, all Severity 1 with yellow efficiency', newly.length === 19 && newly.every(d => d.severity === 1 && d.cats.eff === 'yellow'), newly.length);
  check('12/10 data: 26 tool-yellow-efficiency drivers are rescued more than 25% (matches the rescue analysis)', res.drivers.filter(d => d.cats.eff === 'yellow' && d.rescuedPct > 0.25 + 1e-9).length === 26);
  check('12/10 data: red-efficiency drivers are never flagged by the round 6 rule', res.drivers.filter(d => d.cats.eff === 'red').every(d => d.rescuedSev1 === false));
  check('12/10 data: the Asana summary of Dayton William Quinn carries the reason', /Yellow efficiency \+ rescued 42%/.test(dq.summary));
  check('James Jones, Haley Jones and Kawonna Harris are unchanged by round 6 (1, 2, 3)', gd('James Jones').severity === 1 && gd('Haley Jones').severity === 2 && gd('Kawonna Harris').severity === 3);
}


/* ---------- round 8: New task, prevTasks, completing the old Asana task, per-driver task log ---------- */
{
  const clone = o => JSON.parse(JSON.stringify(o));
  // --- minimal Apps Script mocks (only what the handlers touch) ---
  function mkEnv(opt) {
    opt = opt || {};
    const sheets = {}, calls = []; let seq = 7000000000000;
    const sheet = name => ({
      rows: [],
      getDataRange() { const s = this; return { getValues: () => clone(s.rows).map(r => r.slice()) }; },
      appendRow(r) { this.rows.push(r.slice()); },
      getLastRow() { return this.rows.length; },
      getRange(a, b, c, d) {
        const s = this;
        if (typeof a === 'string') { const col = a.charCodeAt(0) - 65, row = Number(a.slice(1)) - 1; return { getValue: () => (s.rows[row] || [])[col] || '', setValue: v => { s.rows[row] = s.rows[row] || []; s.rows[row][col] = v; } }; }
        return { setValues: vv => { vv.forEach((r, i) => { s.rows[a - 1 + i] = r.slice(); }); }, clearContent() {} };
      }
    });
    const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
    globalThis.SpreadsheetApp = { openById: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = sheet(n)) }) };
    globalThis.PropertiesService = { getScriptProperties: () => ({ getProperty: k => (k === 'ASANA_PAT' ? 'PAT-TEST' : null) }) };
    globalThis.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
    globalThis.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: s => ({ s, setMimeType() { return this; } }) };
    globalThis.UrlFetchApp = { fetch(url, o) {
      o = o || {}; const call = { url, method: (o.method || 'get').toLowerCase(), payload: o.payload ? JSON.parse(o.payload) : null, auth: o.headers && o.headers.Authorization }; calls.push(call);
      if (/\/sections/.test(url)) return resp(200, { data: [{ gid: '1100000000001', name: 'Drew' }, { gid: '1100000000002', name: 'Sam' }] });
      if (call.method === 'post' && /\/tasks$/.test(url)) { if (opt.createFails) return resp(500, { errors: [{ message: 'boom' }] }); const g = String(++seq); return resp(201, { data: { gid: g, permalink_url: 'https://app.asana.com/0/1220749872866861/' + g } }); }
      if (call.method === 'post' && /\/stories$/.test(url)) return resp(201, { data: {} });
      if (call.method === 'put' && /\/tasks\/\d+$/.test(url)) { if (opt.putThrows) throw new Error('network down'); return opt.putFails ? resp(403, { errors: [{ message: 'You do not have permission' }] }) : resp(200, { data: { completed: true } }); }
      return resp(404, {});
    } };
    return { sheets, calls };
  }
  const post = body => JSON.parse(M.driverToolAsanaPost_(body).s);
  const rowFor = (extra) => Object.assign({ driverId: 'DRV1', driver: 'Pat Driver', station: 'DII5', severity: 3, reds: ['eff'], yellows: [], owner: 'Drew', due_on: '2026-12-18', note: 'Start the plan', actions: ['Required Improvement Plan'], summary: 'sum', windowStart: '2026-11-29' }, extra || {});
  const t0 = '2026-12-11T15:00:00.000Z', t1 = '2026-12-14T15:00:00.000Z';

  // 1. first send: a normal task, nothing is completed
  let env = mkEnv();
  const a1 = post({ by: 'Ops', rows: [rowFor()] }).results[0];
  check('r8: first send creates a task and completes nothing', a1.ok && /\/\d{13}$/.test(a1.url) && env.calls.filter(c => c.method === 'put').length === 0 && env.calls.filter(c => /\/stories$/.test(c.url)).length === 0 && a1.closed === undefined, a1);
  check('r8: the task log tab has the task with actions, owner, due date, severity', env.sheets['Driver Tool Tasks'].rows.length === 2 && env.sheets['Driver Tool Tasks'].rows[1][4] === a1.gid && env.sheets['Driver Tool Tasks'].rows[1][6] === 'Required Improvement Plan' && env.sheets['Driver Tool Tasks'].rows[1][7] === 'Drew' && env.sheets['Driver Tool Tasks'].rows[1][8] === '2026-12-18' && env.sheets['Driver Tool Tasks'].rows[1][10] === 3, env.sheets['Driver Tool Tasks'].rows);
  check('r8: the task log header matches DT_TASKS_HEADER and each row has the same width', JSON.stringify(env.sheets['Driver Tool Tasks'].rows[0]) === JSON.stringify(M.DT_TASKS_HEADER) && env.sheets['Driver Tool Tasks'].rows[1].length === M.DT_TASKS_HEADER.length);
  const a1again = post({ by: 'Ops', rows: [rowFor()] }).results[0];
  check('r8: sending the same row again (same owner) is still skipped, no new task', a1again.skipped === true && a1again.url === a1.url && env.calls.filter(c => c.method === 'post' && /\/tasks$/.test(c.url)).length === 1);

  // 2. state: sent row → New task → archived, unlocked
  let st = { rows: { DRV1: { driver: 'Pat Driver', station: 'DII5', owner: 'Drew', due_on: '2026-12-18', note: 'Start the plan', actions: ['Required Improvement Plan'], actionsSet: true } }, dismissed: {} };
  st = M.dtApplyOps(st, [{ op: 'upsert', id: 'DRV1', fields: { sentUrl: a1.url, sentGid: a1.gid, error: null } }], 'x', t0);
  check('r8: sentAt is stamped when a row is first sent', st.rows.DRV1.sentAt === t0);
  const beforeNew = clone(st.rows.DRV1);
  st = M.dtApplyOps(st, [{ op: 'newtask', id: 'DRV1' }], 'x', t1);
  const R1 = st.rows.DRV1;
  check('r8: newtask archives the sent task in prevTasks (url, gid, actions, owner, due date, note, sent date)', R1.prevTasks.length === 1 && R1.prevTasks[0].url === a1.url && R1.prevTasks[0].gid === a1.gid && JSON.stringify(R1.prevTasks[0].actions) === '["Required Improvement Plan"]' && R1.prevTasks[0].owner === 'Drew' && R1.prevTasks[0].due_on === '2026-12-18' && R1.prevTasks[0].note === 'Start the plan' && R1.prevTasks[0].sentAt === t0, R1.prevTasks);
  check('r8: newtask unlocks the row: no sent link, empty owner / due date / note / actions, and remembers what it replaces', !R1.sentUrl && !R1.sentGid && !R1.owner && !R1.due_on && !R1.note && !R1.actions && !R1.actionsSet && R1.replacing.gid === a1.gid && R1.replacing.url === a1.url, R1);
  check('r8: the driver, station and added date are kept', R1.driver === 'Pat Driver' && R1.station === 'DII5' && R1.added === beforeNew.added);
  st = M.dtApplyOps(st, [{ op: 'newtask', id: 'DRV1' }], 'x', t1);
  check('r8: newtask on an unlocked row does nothing (no double archive)', st.rows.DRV1.prevTasks.length === 1);
  check('r8: newtask on a row that was never sent does nothing', (() => { const s2 = M.dtApplyOps({ rows: { Z: { owner: 'Sam' } } }, [{ op: 'newtask', id: 'Z' }], 'x', t1); return s2.rows.Z.owner === 'Sam' && !s2.rows.Z.prevTasks && !s2.rows.Z.replacing; })());

  // 3. Cancel returns to the locked sent state, unchanged
  const cancelled = M.dtApplyOps(clone(st), [{ op: 'upsert', id: 'DRV1', fields: { owner: 'Sam', note: 'half typed', actions: ['Termination Review'] } }, { op: 'cancelnewtask', id: 'DRV1' }], 'x', t1).rows.DRV1;
  const strip = r => { const c = clone(r); delete c.updatedAt; delete c.updatedBy; return Object.keys(c).sort().reduce((o, k) => (o[k] = c[k], o), {}); };
  check('r8: Cancel restores the sent row exactly (link, gid, sent date, owner, due date, note, actions) and drops the half-typed edits', JSON.stringify(strip(cancelled)) === JSON.stringify(strip(beforeNew)), [strip(cancelled), strip(beforeNew)]);
  check('r8: Cancel on a row that is not in the new-task state does nothing', JSON.stringify(strip(M.dtApplyOps(clone(globalThis.__st0 = { rows: { Q: { sentUrl: 'https://app.asana.com/0/1/1234567890123', owner: 'Sam' } } }), [{ op: 'cancelnewtask', id: 'Q' }], 'x', t1).rows.Q)) === JSON.stringify(strip(globalThis.__st0.rows.Q)));

  // 4. the new send replaces the old task: key allows the same owner, old task is completed (comment first), new task kept
  st = M.dtApplyOps(st, [{ op: 'upsert', id: 'DRV1', fields: { owner: 'Drew', due_on: '2026-12-21', actions: ['Termination Review'], note: 'Final step' } }], 'x', t1);
  env.calls.length = 0;
  const b1 = post({ by: 'Ops', rows: [rowFor({ actions: ['Termination Review'], due_on: '2026-12-21', note: 'Final step', replacesGid: st.rows.DRV1.replacing.gid, replacesUrl: st.rows.DRV1.replacing.url })] }).results[0];
  const cc = env.calls.filter(c => !/\/sections/.test(c.url));
  check('r8: a replacement for the same owner is NOT skipped: a new task is created first', b1.ok && !b1.skipped && b1.gid !== a1.gid && cc[0].method === 'post' && /\/tasks$/.test(cc[0].url), cc.map(c => c.method + ' ' + c.url));
  check('r8: then the OLD task gets a "Superseded by" comment (POST /tasks/<oldGid>/stories) and is completed (PUT /tasks/<oldGid> {data:{completed:true}}) with the Asana token', cc.length === 3 && cc[1].method === 'post' && cc[1].url.endsWith('/tasks/' + a1.gid + '/stories') && cc[1].payload.data.text.indexOf(b1.url) > -1 && cc[2].method === 'put' && cc[2].url.endsWith('/tasks/' + a1.gid) && JSON.stringify(cc[2].payload) === '{"data":{"completed":true}}' && cc[2].auth === 'Bearer PAT-TEST', cc.map(c => [c.method, c.url, c.payload]));
  check('r8: result reports closed:true, commented:true and the replaced gid', b1.closed === true && b1.commented === true && b1.replacedGid === a1.gid && !b1.closeError, b1);
  check('r8: nothing is deleted or edited on the old task (only POST stories + PUT completed; no DELETE, no other PUT payload)', env.calls.every(c => c.method !== 'delete') && env.calls.filter(c => c.method === 'put').length === 1);
  const taskRows = env.sheets['Driver Tool Tasks'].rows;
  check('r8: the task log row for the new task records what it replaces and that the old one was completed', taskRows.length === 3 && taskRows[2][12] === a1.gid && taskRows[2][13] === 'yes' && taskRows[2][6] === 'Termination Review' && taskRows[2][8] === '2026-12-21', taskRows[2]);
  st = M.dtApplyOps(st, [{ op: 'upsert', id: 'DRV1', fields: { sentUrl: b1.url, sentGid: b1.gid, error: null, closeWarning: null } }], 'x', t1);
  const R2 = st.rows.DRV1;
  check('r8: the row now points at the NEW task; the old one stays in prevTasks, linked to its replacement and marked closed', R2.sentUrl === b1.url && R2.sentGid === b1.gid && R2.prevTasks.length === 1 && R2.prevTasks[0].url === a1.url && R2.prevTasks[0].supersededBy.url === b1.url && R2.prevTasks[0].closed === true && !R2.replacing && !R2.closeWarning && R2.sentAt === t1, R2);

  // 5. guards: the sent link is replaced ONLY through the new-task flow
  const g1 = M.dtApplyOps(clone(st), [{ op: 'upsert', id: 'DRV1', fields: { sentUrl: a1.url, sentGid: a1.gid, sentAt: t0 } }], 'x', t1).rows.DRV1;
  check('r8: a plain upsert cannot swap the sent link back (url, gid and date stay)', g1.sentUrl === b1.url && g1.sentGid === b1.gid && g1.sentAt === t1);
  check('r8: a plain upsert still cannot clear the sent link', M.dtApplyOps(clone(st), [{ op: 'upsert', id: 'DRV1', fields: { sentUrl: null } }], 'x', t1).rows.DRV1.sentUrl === b1.url && M.dtApplyOps(clone(st), [{ op: 'upsert', id: 'DRV1', fields: { sentUrl: '' } }], 'x', t1).rows.DRV1.sentUrl === b1.url);
  const lg = M.dtMergeLegacy(clone(st), { rows: { DRV1: { sentUrl: a1.url, sentGid: a1.gid, owner: 'Gerardo', prevTasks: [], replacing: { gid: '1' } } } }).rows.DRV1;
  check('r8: the legacy merge cannot swap the link, clear it, or overwrite prevTasks / replacing', lg.sentUrl === b1.url && lg.sentGid === b1.gid && lg.prevTasks.length === 1 && !lg.replacing && lg.owner === 'Gerardo' && M.dtMergeLegacy(clone(st), { rows: { DRV1: { sentUrl: '' } } }).rows.DRV1.sentUrl === b1.url);
  check('r8: prevTasks / replacing cannot be written through an upsert', !M.dtApplyOps({ rows: {} }, [{ op: 'upsert', id: 'N1', fields: { prevTasks: [{ url: 'x' }], replacing: { gid: '1' }, owner: 'Sam' } }], 'x', t1).rows.N1.prevTasks);
  check('r8: sentGid/sentAt alone can still be updated on a sent row (same link)', M.dtApplyOps(clone(st), [{ op: 'upsert', id: 'DRV1', fields: { sentUrl: b1.url, sentGid: '99' } }], 'x', t1).rows.DRV1.sentGid === '99');

  // 6. second New task: both earlier tasks are kept
  let st2 = M.dtApplyOps(clone(st), [{ op: 'newtask', id: 'DRV1' }], 'x', '2026-12-16T12:00:00.000Z');
  check('r8: a second New task keeps both earlier tasks in prevTasks, in order', st2.rows.DRV1.prevTasks.length === 2 && st2.rows.DRV1.prevTasks[0].url === a1.url && st2.rows.DRV1.prevTasks[1].url === b1.url && st2.rows.DRV1.replacing.url === b1.url);
  check('r8: a driver with a row removed (dismiss) and undone keeps prevTasks', (() => { let s3 = M.dtApplyOps(clone(st), [{ op: 'dismiss', id: 'DRV1', window: 'w' }, { op: 'undismiss', id: 'DRV1' }], 'x', t1); return s3.rows.DRV1.prevTasks.length === 1; })());

  // 7. failure paths: the new task is kept and the result says the old one could not be closed
  for (const mode of ['putFails', 'putThrows']) {
    const e2 = mkEnv({ [mode]: true });
    const f1 = post({ by: 'Ops', rows: [rowFor()] }).results[0];
    const f2 = post({ by: 'Ops', rows: [rowFor({ actions: ['Termination Review'], replacesGid: f1.gid, replacesUrl: f1.url })] }).results[0];
    check('r8: failure path (' + mode + '): the new task is created and kept, ok:true, closed:false with the reason', f2.ok === true && !f2.skipped && !!f2.url && f2.closed === false && /403|network down/.test(f2.closeError) && f2.replacedGid === f1.gid, f2);
    check('r8: failure path (' + mode + '): the task log records the new task with "Old task completed" = no', e2.sheets['Driver Tool Tasks'].rows[2][13] === 'no' && e2.sheets['Driver Tool Tasks'].rows[2][12] === f1.gid);
    let s4 = { rows: { DRV1: { sentUrl: f1.url, sentGid: f1.gid, owner: 'Drew', actions: ['Required Improvement Plan'], actionsSet: true } }, dismissed: {} };
    s4 = M.dtApplyOps(s4, [{ op: 'newtask', id: 'DRV1' }, { op: 'upsert', id: 'DRV1', fields: { sentUrl: f2.url, sentGid: f2.gid, closeWarning: "Couldn't close the old task in Asana" } }], 'x', t1);
    check('r8: failure path (' + mode + '): the row keeps the new link and the warning; the old task is in prevTasks with closed:false', s4.rows.DRV1.sentUrl === f2.url && s4.rows.DRV1.closeWarning === "Couldn't close the old task in Asana" && s4.rows.DRV1.prevTasks[0].closed === false);
    check('r8: a later New task clears the old warning', !M.dtApplyOps(clone(s4), [{ op: 'newtask', id: 'DRV1' }], 'x', t1).rows.DRV1.closeWarning);
  }
  const efl = mkEnv({ createFails: true });
  const cf = post({ by: 'Ops', rows: [rowFor({ replacesGid: a1.gid })] }).results[0];
  check('r8: if the NEW task cannot be created, the old one is not touched (no PUT at all)', cf.ok === false && /500/.test(cf.error) && efl.calls.filter(c => c.method === 'put' || /stories/.test(c.url)).length === 0 && efl.sheets['Driver Tool Tasks'] === undefined);
  env = mkEnv();
  const un = post({ by: 'Ops', rows: [rowFor({ replacesUrl: 'https://app.asana.com/0/1/notanid' })] }).results[0];
  check('r8: an unknown earlier task id: the new task is created, nothing is completed, the result says why', un.ok && un.closed === false && /unknown/.test(un.closeError) && env.calls.filter(c => c.method === 'put').length === 0, un);
  env = mkEnv();
  const o1 = post({ by: 'Ops', rows: [rowFor()] }).results[0];
  const o2 = post({ by: 'Ops', rows: [rowFor({ actions: ['Termination Review'], replacesGid: o1.gid, replacesUrl: o1.url })] }).results[0];
  const nPosts = () => env.calls.filter(c => c.method === 'post' && /\/tasks$/.test(c.url)).length;
  const before = nPosts();
  const o3 = post({ by: 'Ops', rows: [rowFor({ actions: ['Termination Review'], replacesGid: o1.gid, replacesUrl: o1.url })] }).results[0];
  check('r8: repeating the same replacement send creates no second task (skipped) but re-asks Asana to complete the old one (safe to repeat)', o3.skipped === true && o3.url === o2.url && o3.gid === o2.gid && nPosts() === before && env.calls.filter(c => c.method === 'put').length === 2 && o3.closed === true);
  check('r8: dtGidFromUrl_ reads the id from /task/<gid>, /<gid> and /<gid>/f links', M.dtGidFromUrl_('https://app.asana.com/0/123/1234567890123') === '1234567890123' && M.dtGidFromUrl_('https://app.asana.com/0/123/1234567890123/f') === '1234567890123' && M.dtGidFromUrl_('https://app.asana.com/') === '');

  // 8. the per-driver task log survives Remove and re-add (rows live in their own tab, not on the saved list row)
  env = mkEnv();
  const sheetSt = () => env.sheets['Driver Tool'].rows[0] && env.sheets['Driver Tool'].rows[0][0];
  env.sheets['Driver Tool'] = (() => { const s = globalThis.SpreadsheetApp.openById().insertSheet('Driver Tool'); return s; })();
  const statePost = ops => JSON.parse(M.driverToolStatePost_({ ops, by: 'Ops' }).s);
  const p1 = post({ by: 'Ops', rows: [rowFor()] }).results[0];
  statePost([{ op: 'upsert', id: 'DRV1', fields: { driver: 'Pat Driver', station: 'DII5', owner: 'Drew', due_on: '2026-12-18', actions: ['Required Improvement Plan'], sentUrl: p1.url, sentGid: p1.gid } }]);
  const p2res = (() => { statePost([{ op: 'newtask', id: 'DRV1' }, { op: 'upsert', id: 'DRV1', fields: { owner: 'Sam', due_on: '2026-12-22', actions: ['Termination Review'] } }]); return post({ by: 'Ops', rows: [rowFor({ owner: 'Sam', due_on: '2026-12-22', actions: ['Termination Review'], replacesGid: p1.gid, replacesUrl: p1.url })] }).results[0]; })();
  statePost([{ op: 'upsert', id: 'DRV1', fields: { sentUrl: p2res.url, sentGid: p2res.gid } }]);
  const afterSend = statePost([{ op: 'upsert', id: 'DRV1', fields: { note: 'x' } }]).data.rows.DRV1;
  check('r8: through the real save handler: the row ends with the new link and prevTasks holds the first task', afterSend.sentUrl === p2res.url && afterSend.prevTasks.length === 1 && afterSend.prevTasks[0].gid === p1.gid, afterSend);
  const removed = statePost([{ op: 'remove', id: 'DRV1' }]).data;
  check('r8: Remove deletes the row (and its prevTasks) from the saved list', !removed.rows.DRV1);
  statePost([{ op: 'upsert', id: 'DRV1', fields: { driver: 'Pat Driver', station: 'DII5', manual: true } }]);   // the driver comes back weeks later
  const rows2 = env.sheets['Driver Tool Tasks'].rows.slice(1), log2 = env.sheets['Driver Tool Log'].rows.slice(1);
  const data = { drivers: [] }; M.dtAttachTasks(data, rows2, log2);
  const tl = data.taskLog.DRV1;
  check('r8: after Remove and re-add the task log still has BOTH tasks for the driver, newest first', tl.length === 2 && tl[0].gid === p2res.gid && tl[1].gid === p1.gid, tl.map(t => t.gid));
  check('r8: each logged task keeps actions, owner, due date, sent date and note', tl[1].actions.join() === 'Required Improvement Plan' && tl[1].owner === 'Drew' && tl[1].due_on === '2026-12-18' && /^\d{4}-\d\d-\d\dT/.test(tl[1].sentAt) && tl[1].note === 'Start the plan' && tl[0].actions.join() === 'Termination Review' && tl[0].owner === 'Sam' && tl[0].due_on === '2026-12-22', tl);
  check('r8: the older task is linked to the one that replaced it (replacedBy), the newer one is not', tl[1].replacedByGid === p2res.gid && tl[1].replacedByUrl === p2res.url && !tl[0].replacedByGid && tl[0].oldClosed === 'yes' && tl[0].replacesGid === p1.gid);
  check('r8: the re-added row starts clean (no old prevTasks) but the log is untouched', !statePost([{ op: 'upsert', id: 'DRV1', fields: { note: 'again' } }]).data.rows.DRV1.prevTasks && env.sheets['Driver Tool Tasks'].rows.length === 3);
  const sentLog = [[new Date('2026-10-02T14:00:00Z'), 'k', 'DRV1', 'DII5', 'Driver review · Severity 2', 'Gerardo', 'https://app.asana.com/0/1220749872866861/5550000000777', 'Ops', 'Gerardo', '2026-09-27'], [new Date(), 'k2', 'DRV1', 'DII5', 'x', 'Drew', p1.url, 'Ops', 'Drew', '']];
  const dl = M.dtTasksByDriver(rows2, sentLog).DRV1;
  check('r8: older sends that exist only in the Driver Tool Log are included (flagged legacy, no actions) and never duplicated', dl.length === 3 && dl[2].legacy === true && dl[2].gid === '5550000000777' && dl[2].owner === 'Gerardo' && dl[2].actions.length === 0 && dl.filter(t => t.gid === p1.gid).length === 1 && dl[2].sentAt.indexOf('2026-10-02') === 0, dl.map(t => [t.gid, t.legacy]));
  const dateRows = [[new Date('2026-12-11T15:00:00Z'), 'D9', 'Nina', 'DII4', '7000000000099', 'https://app.asana.com/0/1/7000000000099', 'Coach + Monitor', 'Sam', new Date(2026, 11, 20, 0, 0, 0), 'n', 2, 'Ops', '', '', '']];
  const dr = M.dtTasksByDriver(dateRows, []).D9[0];
  check('r8: cells that Sheets turned into dates still read back (sent time ISO, due date yyyy-mm-dd, actions in order)', /^2026-12-11T15:00:00/.test(dr.sentAt) && dr.due_on === '2026-12-20' && dr.actions.join() === 'Coach,Monitor', dr);
  check('r8: the saved-list state never grows with the task log (prevTasks is capped at 20)', (() => { let s5 = { rows: { C: { sentUrl: 'https://app.asana.com/0/1/1000000000001', owner: 'Sam' } } }; for (let i = 0; i < 25; i++) { s5 = M.dtApplyOps(s5, [{ op: 'newtask', id: 'C' }, { op: 'upsert', id: 'C', fields: { owner: 'Sam', sentUrl: 'https://app.asana.com/0/1/20000000000' + (10 + i) } }], 'x', t1); } return s5.rows.C.prevTasks.length === 20; })());
  delete globalThis.UrlFetchApp; delete globalThis.SpreadsheetApp; delete globalThis.PropertiesService; delete globalThis.LockService; delete globalThis.ContentService;
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
