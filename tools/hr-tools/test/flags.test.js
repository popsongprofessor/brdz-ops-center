// Discord Flags: Worker -> appendDiscordFlag, dashboard list + reviewFlag. Fake people only.
const assert = require('assert'); const { load } = require('./load-backend');
const FKEY = 'REPLACE_ME_OTHER_KEY_1', RKEY = 'REPLACE_ME_OTHER_KEY_2';
const out = []; let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; out.push('ok  ' + name); } catch (e) { fail++; out.push('FAIL ' + name + ': ' + e.message.split('\n')[0]); } }
const g = load({});
// pre-create the tab exactly as the live sheet has it today (no Note column yet)
const live = g.data.insertSheet('DiscordFlags');
live.data[0] = ['Flag ID', 'Flagged At', 'Flagger', 'Message Author', 'Message Text', 'Message Link', 'Context', 'Reason', 'Status', 'Reviewer', 'Review Notes', 'Reviewed At'];
const flag = (id, extra) => Object.assign({ flagId: id, flaggedAt: '12/08/2026 14:05', flaggedAtIso: '2026-12-08T19:05:11.000Z',
  flagger: 'Alex Testflagger (@alext, id 1111)', messageAuthor: 'Pat Testauthor (@patt, id 2222)', messageText: 'full text...\n[attachments] https://cdn.discordapp.com/x.png',
  messageLink: 'https://discord.com/channels/@me/555/999', context: 'DM', reason: 'Conduct or harassment', note: 'he keeps messaging me', status: 'New', reviewer: '', reviewNotes: '' }, extra || {});
const post = (b) => g.post(b);

t('Worker key required: wrong key, missing key, robot key all rejected', () => {
  assert.deepStrictEqual(post({ action: 'appendDiscordFlag', key: 'nope', flag: flag('F1') }), { ok: false, error: 'forbidden' });
  assert.strictEqual(post({ action: 'appendDiscordFlag', flag: flag('F1') }).error, 'forbidden');
  assert.strictEqual(post({ action: 'appendDiscordFlag', key: RKEY, flag: flag('F1') }).error, 'forbidden');
});
t('Property not set -> rejected', () => {
  const g2 = load({ props: { DISCORD_FLAGS_KEY: '' } });
  assert.strictEqual(g2.post({ action: 'appendDiscordFlag', key: '', flag: flag('F1') }).error, 'forbidden');
});
t('Missing flagId -> error', () => { assert.strictEqual(post({ action: 'appendDiscordFlag', key: FKEY, flag: {} }).error, 'missing flagId'); });
let row1;
t('Valid flag appended; Note written by header name (solvable columns appended after Note)', () => {
  const r = post({ action: 'appendDiscordFlag', key: FKEY, tab: 'DiscordFlags', flag: flag('FLAG-261208-K3F9') });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.flagId, 'FLAG-261208-K3F9'); row1 = r.row;
  const head = live.data[0], row = live.data[row1 - 1];
  const o = {}; head.forEach((h, j) => o[h] = row[j]);
  assert.strictEqual(o['Status'], 'New'); assert.strictEqual(o['Note'], 'he keeps messaging me'); assert.strictEqual(o['Reason'], 'Conduct or harassment');
  assert.strictEqual(o['Flagged At'], '12/08/2026 14:05'); // 1.3.0 follow-up: Note keeps its position; the 3 solvable columns are appended after it
  assert.deepStrictEqual(head.slice(-6), ['Note', 'Solvable By Reporter', 'Solved By Reporter', 'Why Not Solved', 'Status Changed At', 'NotesHistory']);   // 1.6.0: two more columns appended
});
t('Retry with same flagId -> duplicate, not added twice', () => {
  const r = post({ action: 'appendDiscordFlag', key: FKEY, flag: flag('FLAG-261208-K3F9') });
  assert.deepStrictEqual(r, { ok: true, flagId: 'FLAG-261208-K3F9', duplicate: true, row: row1 });
  assert.strictEqual(live.data.filter(r => r && r[0]).length - 1, 1);
});
t('Formula-looking message text stored inert; long text capped', () => {
  post({ action: 'appendDiscordFlag', key: FKEY, flag: flag('F2', { messageText: '=IMPORTXML("x")', note: '+cmd', status: 'weird' }) });
  const head = live.data[0], row = live.data.find(r => r && r[0] === 'F2');
  const o = {}; head.forEach((h, j) => o[h] = row[j]);
  assert.ok(String(o['Message Text']).startsWith("'="), o['Message Text']); assert.ok(String(o['Note']).startsWith("'+")); assert.strictEqual(o.Status, 'New');
});
const tok = post({ action: 'login', who: 'HR Reviewer', pin: '135790' }).token;
t('Dashboard list: flags in pending (New/Reviewing/Investigating), statuses + reviewers returned, no station filter', () => {
  const l = post({ action: 'list', token: tok, queue: 'flags', station: 'DII4' });
  assert.strictEqual(l.ok, true); assert.strictEqual(l.pending.length, 2); assert.strictEqual(l.history.length, 0);
  assert.deepStrictEqual(l.flagStatuses, ['New', 'Reviewing', 'Investigating', 'Resolved']);   // 1.6.0: no Dismissed
  assert.strictEqual(l.pending[0].Note, 'he keeps messaging me');
});
t('reviewFlag needs a PIN session (robot key / flags key rejected)', () => {
  assert.strictEqual(post({ action: 'reviewFlag', robotKey: RKEY, id: 'F2', status: 'Reviewing' }).error, 'auth');
  assert.strictEqual(post({ action: 'reviewFlag', key: FKEY, id: 'F2', status: 'Resolved' }).error, 'auth');
});
t('reviewFlag: Reviewing, reviewer defaults to the signed-in name', () => {
  const r = post({ action: 'reviewFlag', token: tok, id: 'F2', status: 'Reviewing' });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.item.Status, 'Reviewing'); assert.strictEqual(r.item.Reviewer, 'HR Reviewer'); assert.ok(r.item['Reviewed At']);
});
t('reviewFlag: Resolved with reviewer + review notes', () => {
  const r = post({ action: 'reviewFlag', token: tok, id: 'FLAG-261208-K3F9', status: 'Resolved', reviewer: 'Sam Hill', reviewNotes: 'Spoke with both; documented.' });
  assert.strictEqual(r.item.Status, 'Resolved'); assert.strictEqual(r.item.Reviewer, 'Sam Hill'); assert.strictEqual(r.item.notesHistory.length, 1); assert.strictEqual(r.item.notesHistory[0].note, 'Spoke with both; documented.'); assert.strictEqual(r.item.notesHistory[0].by, 'Sam Hill');   // 1.6.0: notes are an append-only history
  const l = post({ action: 'list', token: tok, queue: 'flags' });
  assert.strictEqual(l.history.length, 1); assert.deepStrictEqual(l.reviewers, ['HR Reviewer', 'Sam Hill']);
});
t('reviewFlag: bad status / unknown id rejected', () => {
  assert.strictEqual(post({ action: 'reviewFlag', token: tok, id: 'F2', status: 'Closed' }).error, 'Unknown status');
  assert.strictEqual(post({ action: 'reviewFlag', token: tok, id: 'NOPE', status: 'New' }).error, 'Not found');
});
t('Audit log records the worker write and the review', () => {
  const log = g.data.getSheetByName('Log').data.map(r => r.join('|')).join('\n');
  assert.ok(/Discord Flag for HR\|appendDiscordFlag/.test(log)); assert.ok(/HR Reviewer\|reviewFlag\|flags\|FLAG-261208-K3F9/.test(log));
});
console.log(out.join('\n')); console.log(pass + ' pass, ' + fail + ' fail');
require('fs').writeFileSync(__dirname + '/flags-results.txt', out.join('\n') + '\n' + pass + ' pass, ' + fail + ' fail\n');

/* ---------- 1.3.0 follow-up: Solvable / Solved / Why not (Worker v22611b33) ---------- */
const cellOf = (id) => { const head = live.data[0], row = live.data.find(r => r && r[0] === id); const o = {}; head.forEach((h, j) => o[h] = row[j]); return o; };
t('Solvable/solved answers stored in their own columns (case-insensitive Yes/No); columns appended without moving existing ones', () => {
  const before = live.data[0].slice(0, 13);
  assert.strictEqual(post({ action: 'appendDiscordFlag', key: FKEY, flag: flag('S1', { reason: 'Behavior', solvableByReporter: 'yes', solvedByReporter: 'No', whyNotSolved: 'Manager was unavailable' }) }).ok, true);
  const o = cellOf('S1');
  assert.deepStrictEqual([o['Solvable By Reporter'], o['Solved By Reporter'], o['Why Not Solved']], ['Yes', 'No', 'Manager was unavailable']);
  assert.deepStrictEqual(live.data[0].slice(0, 13), before);
  post({ action: 'appendDiscordFlag', key: FKEY, flag: flag('S2', { solvableByReporter: 'No' }) });
  const o2 = cellOf('S2'); assert.deepStrictEqual([o2['Solvable By Reporter'], o2['Solved By Reporter'] || '', o2['Why Not Solved'] || ''], ['No', '', '']);
});
t('Old Worker payload (no answers) -> three columns blank; junk values stored blank', () => {
  post({ action: 'appendDiscordFlag', key: FKEY, flag: flag('S3') });
  const o = cellOf('S3'); assert.deepStrictEqual([o['Solvable By Reporter'] || '', o['Solved By Reporter'] || '', o['Why Not Solved'] || ''], ['', '', '']);
  post({ action: 'appendDiscordFlag', key: FKEY, flag: flag('S4', { solvableByReporter: 'maybe', solvedByReporter: true }) });
  const o4 = cellOf('S4'); assert.deepStrictEqual([o4['Solvable By Reporter'] || '', o4['Solved By Reporter'] || ''], ['', '']);
});
t('Formula-looking Why Not Solved stored inert; duplicate retry does not change the answers', () => {
  post({ action: 'appendDiscordFlag', key: FKEY, flag: flag('S5', { solvableByReporter: 'Yes', solvedByReporter: 'No', whyNotSolved: '=HYPERLINK("x")' }) });
  assert.ok(String(cellOf('S5')['Why Not Solved']).startsWith("'="));
  const d = post({ action: 'appendDiscordFlag', key: FKEY, flag: flag('S1', { solvableByReporter: 'No' }) });
  assert.strictEqual(d.duplicate, true); assert.strictEqual(cellOf('S1')['Solvable By Reporter'], 'Yes');
});
t('Dashboard list returns the new columns; reviewFlag keeps them', () => {
  const l = post({ action: 'list', token: tok, queue: 'flags' });
  const f = l.pending.concat(l.history).find(x => x['Flag ID'] === 'S1');
  assert.strictEqual(f['Solved By Reporter'], 'No'); assert.strictEqual(f['Why Not Solved'], 'Manager was unavailable');
  assert.strictEqual(post({ action: 'reviewFlag', token: tok, id: 'S1', status: 'Resolved', reviewNotes: 'done' }).ok, true);
  const o = cellOf('S1'); assert.deepStrictEqual([o['Solvable By Reporter'], o['Solved By Reporter'], o['Why Not Solved'], o.Status], ['Yes', 'No', 'Manager was unavailable', 'Resolved']);
});
t('Log line records the solvable/solved answers', () => {
  const rows = g.data.sheets.Log.data.filter(r => r && r[4] === 'S1' && r[2] === 'appendDiscordFlag');
  assert.ok(/solvable: Yes · solved: No/.test(rows[0][5]), rows[0] && rows[0][5]);
});

/* ---------- 1.6.0 HR Flags: statuses, overdue thresholds, review notes (Fleet Vehicle Flags method) ---------- */
const H = 3600000, NOW = new Date('2026-12-12T22:00:00-05:00'), nowMs = NOW.getTime();
const ETs = (ms) => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date(ms)); const q = (x) => p.find(y => y.type === x).value; return q('year') + '-' + q('month') + '-' + q('day') + 'T' + (q('hour') === '24' ? '00' : q('hour')) + ':' + q('minute') + ':' + q('second'); };
const mdy = (ms) => { const e = ETs(ms); return e.slice(5, 7) + '/' + e.slice(8, 10) + '/' + e.slice(0, 4) + ' ' + e.slice(11, 16); };
const g2 = load({ now: NOW });
const sh = g2.data.insertSheet('DiscordFlags');
sh.data[0] = ['Flag ID', 'Flagged At', 'Flagger', 'Message Author', 'Message Text', 'Message Link', 'Context', 'Reason', 'Status', 'Reviewer', 'Review Notes', 'Reviewed At', 'Note', 'Solvable By Reporter', 'Solved By Reporter', 'Why Not Solved'];   // a pre-1.6.0 tab
const put = (id, cols) => { const o = Object.assign({ 'Flag ID': id, 'Flagger': 'Alex Testflagger', 'Message Author': 'Pat Testauthor', 'Message Text': 'x', Reason: 'Behavior' }, cols); sh.data.push(sh.data[0].map(h => (h in o ? o[h] : ''))); };
const p2 = (b) => g2.post(b);
const tok2 = p2({ action: 'login', who: 'Sam Hill', pin: '135790' }).token;
const listAll = () => { const l = p2({ action: 'list', token: tok2, queue: 'flags' }); return { l, all: l.pending.concat(l.history), byId: (id) => l.pending.concat(l.history).find(x => x['Flag ID'] === id) }; };
const cell2 = (id, h) => { const hd = sh.data[0], row = sh.data.find(r => r && r[0] === id); const v = row[hd.indexOf(h)]; return v === undefined ? '' : v; };

t('1.6.0 legacy rows: In Review reads as Reviewing, Dismissed reads as Resolved, blank/unknown as New; nothing is lost', () => {
  put('L-INREVIEW', { 'Flagged At': mdy(nowMs - 5 * H), Status: 'In Review', Reviewer: 'Old Reviewer', 'Review Notes': 'Called the manager', 'Reviewed At': ETs(nowMs - 2 * H) });
  put('L-DISMISSED', { 'Flagged At': mdy(nowMs - 400 * H), Status: 'Dismissed', 'Review Notes': 'Not an issue', 'Reviewed At': ETs(nowMs - 300 * H) });
  put('L-BLANK', { 'Flagged At': mdy(nowMs - 1 * H), Status: '' });
  const { l, byId } = listAll();
  assert.strictEqual(byId('L-INREVIEW').Status, 'Reviewing'); assert.ok(l.pending.some(x => x['Flag ID'] === 'L-INREVIEW'));
  assert.strictEqual(byId('L-DISMISSED').Status, 'Resolved'); assert.ok(l.history.some(x => x['Flag ID'] === 'L-DISMISSED'));
  assert.strictEqual(byId('L-BLANK').Status, 'New');
  assert.strictEqual(byId('L-DISMISSED').overdue, false);
  assert.deepStrictEqual(l.flagStatuses, ['New', 'Reviewing', 'Investigating', 'Resolved']); assert.ok(!JSON.stringify(l.flagStatuses).includes('Dismissed') && !JSON.stringify(l.flagStatuses).includes('In Review'));
  assert.deepStrictEqual(l.flagLimitHours, { New: 72, Reviewing: 48, Investigating: 168 });
});
t('1.6.0 status input: Dismissed rejected; In Review (older open page) accepted as Reviewing; Investigating accepted', () => {
  assert.strictEqual(p2({ action: 'reviewFlag', token: tok2, id: 'L-BLANK', status: 'Dismissed' }).error, 'Unknown status');
  assert.strictEqual(p2({ action: 'reviewFlag', token: tok2, id: 'L-BLANK', status: 'Closed' }).error, 'Unknown status');
  assert.strictEqual(cell2('L-BLANK', 'Status'), '', 'a rejected save writes nothing');
  assert.strictEqual(p2({ action: 'appendDiscordFlag', key: FKEY, flag: flag('W-DISM', { status: 'Dismissed' }) }).ok, true);
  assert.strictEqual(cell2('W-DISM', 'Status'), 'New', 'the Worker cannot create a Dismissed flag');
  const r = p2({ action: 'reviewFlag', token: tok2, id: 'L-BLANK', status: 'In Review', reviewNotes: 'old page save' });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.item.Status, 'Reviewing'); assert.strictEqual(cell2('L-BLANK', 'Status'), 'Reviewing');
  assert.strictEqual(p2({ action: 'reviewFlag', token: tok2, id: 'L-BLANK', status: 'Investigating' }).item.Status, 'Investigating');
});
t('1.6.0 columns Status Changed At + NotesHistory are appended to an old tab without moving anything', () => {
  assert.deepStrictEqual(sh.data[0].slice(0, 16), ['Flag ID', 'Flagged At', 'Flagger', 'Message Author', 'Message Text', 'Message Link', 'Context', 'Reason', 'Status', 'Reviewer', 'Review Notes', 'Reviewed At', 'Note', 'Solvable By Reporter', 'Solved By Reporter', 'Why Not Solved']);
  assert.deepStrictEqual(sh.data[0].slice(16), ['Status Changed At', 'NotesHistory']);
});
// ---- thresholds (each flag is built straight in the sheet, the clock is pinned to NOW) ----
const od = (id) => { const f = listAll().byId(id); return f.overdue; };
t('Overdue NEW: > 72h since flagged is overdue; 71h / exactly 72h are not', () => {
  put('N-71', { 'Flagged At': mdy(nowMs - 71 * H), Status: 'New' }); put('N-72', { 'Flagged At': mdy(nowMs - 72 * H), Status: 'New' }); put('N-73', { 'Flagged At': mdy(nowMs - 73 * H), Status: 'New' }); put('N-30D', { 'Flagged At': mdy(nowMs - 720 * H), Status: 'New' });
  assert.strictEqual(od('N-71'), false); assert.strictEqual(od('N-72'), false); assert.strictEqual(od('N-73'), true); assert.strictEqual(od('N-30D'), true);
  const f = listAll().byId('N-73'); assert.strictEqual(f.limitHours, 72); assert.ok(/^New for 3d 1h \(limit 3 days\)$/.test(f.overdueReason), f.overdueReason); assert.strictEqual(f.ageHours, 73);
});
t('Overdue NEW: Status Changed At wins over Flagged At (a flag put back to New starts a new 72h)', () => {
  put('N-BACK', { 'Flagged At': mdy(nowMs - 400 * H), Status: 'New', 'Status Changed At': ETs(nowMs - 10 * H) });
  assert.strictEqual(od('N-BACK'), false);
  put('N-BACK2', { 'Flagged At': mdy(nowMs - 10 * H), Status: 'New', 'Status Changed At': ETs(nowMs - 80 * H) });
  assert.strictEqual(od('N-BACK2'), true);
});
t('Overdue REVIEWING: > 48h with no response/update is overdue; 47h / exactly 48h are not; clock runs from the last update, not from when it was flagged', () => {
  put('R-47', { 'Flagged At': mdy(nowMs - 500 * H), Status: 'Reviewing', 'Status Changed At': ETs(nowMs - 47 * H), 'Reviewed At': ETs(nowMs - 47 * H) });
  put('R-48', { 'Flagged At': mdy(nowMs - 500 * H), Status: 'Reviewing', 'Status Changed At': ETs(nowMs - 48 * H), 'Reviewed At': ETs(nowMs - 48 * H) });
  put('R-49', { 'Flagged At': mdy(nowMs - 500 * H), Status: 'Reviewing', 'Status Changed At': ETs(nowMs - 49 * H), 'Reviewed At': ETs(nowMs - 49 * H) });
  put('R-UPD', { 'Flagged At': mdy(nowMs - 500 * H), Status: 'Reviewing', 'Status Changed At': ETs(nowMs - 200 * H), 'Reviewed At': ETs(nowMs - 3 * H) });   // entered long ago, but answered 3h ago
  put('R-LEGACY', { 'Flagged At': mdy(nowMs - 60 * H), Status: 'In Review' });   // no Reviewed At, no Status Changed At: falls back to Flagged At
  put('R-LEGACY2', { 'Flagged At': mdy(nowMs - 60 * H), Status: 'In Review', 'Reviewed At': ETs(nowMs - 5 * H) });   // falls back to Updated (Reviewed At)
  assert.strictEqual(od('R-47'), false); assert.strictEqual(od('R-48'), false); assert.strictEqual(od('R-49'), true);
  assert.strictEqual(od('R-UPD'), false); assert.strictEqual(od('R-LEGACY'), true); assert.strictEqual(od('R-LEGACY2'), false);
  const f = listAll().byId('R-49'); assert.strictEqual(f.limitHours, 48); assert.strictEqual(f.clockBasis, 'update'); assert.ok(/^No update in 2d 1h \(limit 48h\)$/.test(f.overdueReason), f.overdueReason);
});
t('Overdue INVESTIGATING: > 7 days (168h) in that status is overdue; 167h / exactly 168h are not; notes do not restart it', () => {
  put('I-167', { 'Flagged At': mdy(nowMs - 500 * H), Status: 'Investigating', 'Status Changed At': ETs(nowMs - 167 * H) });
  put('I-168', { 'Flagged At': mdy(nowMs - 500 * H), Status: 'Investigating', 'Status Changed At': ETs(nowMs - 168 * H) });
  put('I-169', { 'Flagged At': mdy(nowMs - 500 * H), Status: 'Investigating', 'Status Changed At': ETs(nowMs - 169 * H) });
  put('I-NOTED', { 'Flagged At': mdy(nowMs - 500 * H), Status: 'Investigating', 'Status Changed At': ETs(nowMs - 200 * H), 'Reviewed At': ETs(nowMs - 1 * H) });   // a note an hour ago does not reset the 7 days
  assert.strictEqual(od('I-167'), false); assert.strictEqual(od('I-168'), false); assert.strictEqual(od('I-169'), true); assert.strictEqual(od('I-NOTED'), true);
  const f = listAll().byId('I-169'); assert.strictEqual(f.limitHours, 168); assert.ok(/^Investigating for 7d 1h \(limit 7 days\)$/.test(f.overdueReason), f.overdueReason);
});
t('Overdue: Resolved is never overdue however old; overdueCount counts only open overdue flags', () => {
  put('X-OLD', { 'Flagged At': mdy(nowMs - 9000 * H), Status: 'Resolved', 'Status Changed At': ETs(nowMs - 8000 * H) });
  assert.strictEqual(od('X-OLD'), false); assert.strictEqual(listAll().byId('X-OLD').overdueReason, '');
  const { l } = listAll(); assert.strictEqual(l.overdueCount, l.pending.filter(x => x.overdue).length); assert.ok(l.overdueCount >= 6);
  assert.ok(l.pending.every(x => ['New', 'Reviewing', 'Investigating'].includes(x.Status)));
});
t('Overdue handles DST: a flag from before the November change is measured in real hours (Detroit wall clock)', () => {
  const g3 = load({ now: new Date('2026-11-02T12:00:00-05:00') }); const s3 = g3.data.insertSheet('DiscordFlags'); s3.data[0] = sh.data[0].slice(0, 16);
  const row = (id, at) => s3.data.push(s3.data[0].map(h => h === 'Flag ID' ? id : h === 'Flagged At' ? at : h === 'Status' ? 'New' : ''));
  row('D1', '10/30/2026 12:00'); row('D2', '10/30/2026 11:00');   // Fri noon EDT (UTC-4) = 16:00Z; now Mon 12:00 EST = 17:00Z -> exactly 73h -> overdue; D2 = 74h
  row('D3', '10/30/2026 13:30');   // 71.5h... 10/30 13:30 EDT = 17:30Z; now 17:00Z on 11/02 = 71.5h -> not overdue
  const tk = g3.post({ action: 'login', who: 'Sam', pin: '135790' }).token; const l = g3.post({ action: 'list', token: tk, queue: 'flags' });
  const by = (id) => l.pending.find(x => x['Flag ID'] === id);
  assert.strictEqual(by('D1').overdue, true); assert.strictEqual(by('D2').overdue, true); assert.strictEqual(by('D3').overdue, false);
});
// ---- review notes: the Fleet method (append-only NotesHistory) ----
t('Review notes: every save appends {at, by, status, note}; earlier entries stay byte-identical; list returns them', () => {
  put('RN-1', { 'Flagged At': mdy(nowMs - 10 * H), Status: 'New' });
  const r1 = p2({ action: 'reviewFlag', token: tok2, id: 'RN-1', status: 'Reviewing', reviewer: 'Sam Hill', reviewNotes: 'Called the driver, left a voicemail.' });
  assert.strictEqual(r1.ok, true); assert.strictEqual(r1.item.notesHistory.length, 1);
  const raw1 = cell2('RN-1', 'NotesHistory'); const e1 = JSON.parse(raw1)[0];
  assert.deepStrictEqual(Object.keys(e1).sort(), ['at', 'by', 'note', 'status']); assert.strictEqual(e1.by, 'Sam Hill'); assert.strictEqual(e1.status, 'Reviewing'); assert.strictEqual(e1.at, NOW.toISOString());
  const r2 = p2({ action: 'reviewFlag', token: tok2, id: 'RN-1', reviewNotes: 'Driver called back; scheduling a meeting.' });
  assert.strictEqual(r2.item.notesHistory.length, 2);
  const raw2 = cell2('RN-1', 'NotesHistory'); assert.strictEqual(JSON.stringify(JSON.parse(raw2)[0]), JSON.stringify(e1), 'the first entry is untouched');
  assert.deepStrictEqual(listAll().byId('RN-1').notesHistory.map(n => n.note), ['Called the driver, left a voicemail.', 'Driver called back; scheduling a meeting.']);
  assert.strictEqual(listAll().byId('RN-1').NotesHistory, undefined, 'the raw JSON cell is not sent to the page');
});
t('Review notes: persisted in the sheet (survive a fresh read), status change stamps Status Changed At, save stamps Reviewed At', () => {
  assert.strictEqual(cell2('RN-1', 'Status'), 'Reviewing'); assert.strictEqual(cell2('RN-1', 'Status Changed At'), ETs(nowMs)); assert.strictEqual(cell2('RN-1', 'Reviewed At'), ETs(nowMs));
  assert.strictEqual(cell2('RN-1', 'Reviewer'), 'Sam Hill');
  const again = load({ now: NOW }); // a different script instance reading the same cells would see the same JSON
  assert.strictEqual(JSON.parse(cell2('RN-1', 'NotesHistory')).length, 2); assert.ok(again);
});
t('Review notes: a Reviewing flag\'s 48h clock restarts when someone saves a note; a no-op save does not', () => {
  put('RN-2', { 'Flagged At': mdy(nowMs - 300 * H), Status: 'Reviewing', 'Status Changed At': ETs(nowMs - 100 * H), 'Reviewed At': ETs(nowMs - 100 * H) });
  assert.strictEqual(od('RN-2'), true);
  const noop = p2({ action: 'reviewFlag', token: tok2, id: 'RN-2', status: 'Reviewing', reviewNotes: '   ' });
  assert.strictEqual(noop.ok, true); assert.strictEqual(noop.unchanged, true); assert.strictEqual(cell2('RN-2', 'NotesHistory'), ''); assert.strictEqual(cell2('RN-2', 'Reviewed At'), ETs(nowMs - 100 * H)); assert.strictEqual(od('RN-2'), true);
  const saved = p2({ action: 'reviewFlag', token: tok2, id: 'RN-2', reviewNotes: 'Spoke with the manager today.' });
  assert.strictEqual(saved.ok, true); assert.strictEqual(saved.item.overdue, false); assert.strictEqual(od('RN-2'), false);
  g2.__setNow(new Date(nowMs + 47 * H)); assert.strictEqual(od('RN-2'), false); g2.__setNow(new Date(nowMs + 49 * H)); assert.strictEqual(od('RN-2'), true); g2.__setNow(NOW);
});
t('Review notes: a status change without a note is still recorded; moving to Investigating starts its own 7-day clock; Resolved ends it', () => {
  put('RN-3', { 'Flagged At': mdy(nowMs - 200 * H), Status: 'New' });
  assert.strictEqual(od('RN-3'), true);
  const r = p2({ action: 'reviewFlag', token: tok2, id: 'RN-3', status: 'Investigating' });
  assert.strictEqual(r.item.Status, 'Investigating'); assert.strictEqual(r.item.overdue, false); assert.strictEqual(r.item.notesHistory.length, 1); assert.strictEqual(r.item.notesHistory[0].note, ''); assert.strictEqual(r.item.notesHistory[0].status, 'Investigating');
  g2.__setNow(new Date(nowMs + 169 * H)); assert.strictEqual(od('RN-3'), true);
  g2.__setNow(new Date(nowMs + 170 * H)); assert.strictEqual(p2({ action: 'reviewFlag', token: tok2, id: 'RN-3', status: 'Resolved', reviewNotes: 'Closed out.' }).item.overdue, false);
  g2.__setNow(new Date(nowMs + 9000 * H)); assert.strictEqual(od('RN-3'), false); g2.__setNow(NOW);
});
t('Review notes: a pre-1.6.0 flag\'s old Review Notes text is shown as the first "Earlier note" entry and copied into the history on the first save', () => {
  const f = listAll().byId('L-INREVIEW');
  assert.strictEqual(f.notesHistory.length, 1); assert.strictEqual(f.notesHistory[0].legacy, true); assert.strictEqual(f.notesHistory[0].note, 'Called the manager'); assert.strictEqual(f.notesHistory[0].by, 'Old Reviewer');
  assert.strictEqual(cell2('L-INREVIEW', 'NotesHistory'), '', 'viewing writes nothing');
  const r = p2({ action: 'reviewFlag', token: tok2, id: 'L-INREVIEW', reviewNotes: 'Follow-up call done.' });
  assert.deepStrictEqual(r.item.notesHistory.map(n => n.note), ['Called the manager', 'Follow-up call done.']);
  assert.strictEqual(cell2('L-INREVIEW', 'Status'), 'Reviewing'); assert.strictEqual(cell2('L-INREVIEW', 'Review Notes'), 'Called the manager', 'the old column is left as it was');
});
t('Review notes: hostile fields ignored, formula-looking and long notes handled, newlines kept, 2000-char cap', () => {
  put('RN-4', { 'Flagged At': mdy(nowMs - 1 * H), Status: 'New' });
  const r = p2({ action: 'reviewFlag', token: tok2, id: 'RN-4', status: 'Reviewing', reviewer: 'Sam\nHill\t', reviewNotes: '=IMPORTXML("x")\nsecond line' + 'z'.repeat(2500), at: '1999-01-01', notesHistory: [{ note: 'evil' }], NotesHistory: '[]' });
  assert.strictEqual(r.ok, true); const h = r.item.notesHistory; assert.strictEqual(h.length, 1); assert.strictEqual(h[0].by, 'Sam Hill'); assert.ok(h[0].note.startsWith('=IMPORTXML') && h[0].note.includes('\nsecond line')); assert.strictEqual(h[0].note.length, 2000); assert.notStrictEqual(h[0].at, '1999-01-01');
  assert.ok(String(cell2('RN-4', 'NotesHistory')).startsWith('['), 'the cell is JSON, so a formula in a note stays inert');
});
t('Review notes: a history that would overflow the cell is refused, nothing truncated or changed', () => {
  put('RN-5', { 'Flagged At': mdy(nowMs - 1 * H), Status: 'New' });
  let last = null, refused = null;
  for (let i = 0; i < 40 && !refused; i++) { const r = p2({ action: 'reviewFlag', token: tok2, id: 'RN-5', status: i % 2 ? 'Reviewing' : 'Investigating', reviewNotes: 'n' + i + ' ' + 'x'.repeat(1900) }); if (r.ok) last = cell2('RN-5', 'NotesHistory'); else refused = r; }
  assert.ok(refused && /history is full/.test(refused.error), JSON.stringify(refused)); assert.strictEqual(cell2('RN-5', 'NotesHistory'), last); assert.ok(last.length <= 48000); JSON.parse(last);
});
t('Review notes: robot upsert + the Worker still work with the new columns (new flag starts New, no history, 72h clock from Flagged At)', () => {
  const r = p2({ action: 'appendDiscordFlag', key: FKEY, flag: flag('W-NEW', { flaggedAt: mdy(nowMs - 80 * H) }) }); assert.strictEqual(r.ok, true);
  assert.strictEqual(cell2('W-NEW', 'Status'), 'New'); assert.strictEqual(cell2('W-NEW', 'NotesHistory'), '');
  const f = listAll().byId('W-NEW'); assert.deepStrictEqual(f.notesHistory, []); assert.strictEqual(f.overdue, true);
});
t('Review notes: audit log records note / status changes (not the note text)', () => {
  const log = g2.data.getSheetByName('Log').data.map(r => (r || []).join('|')).join('\n');
  assert.ok(/Sam Hill\|reviewFlag\|flags\|RN-1\|status New -> Reviewing, note/.test(log), log.slice(-400)); assert.ok(!/voicemail/.test(log));
});
console.log(out.join('\n')); console.log(pass + ' pass, ' + fail + ' fail');
require('fs').writeFileSync(__dirname + '/flags-results.txt', out.join('\n') + '\n' + pass + ' pass, ' + fail + ' fail\n');
