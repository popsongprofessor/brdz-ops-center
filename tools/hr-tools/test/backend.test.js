const assert = require('assert');
const { load } = require('./load-backend');
const { swapRow, writeupRow } = require('./fixtures');
let pass = 0, fail = 0; const out = [];
function t(name, fn) { try { fn(); pass++; out.push('ok  ' + name); } catch (e) { fail++; out.push('FAIL ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 2).join(' ')); } }
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const WLOG = [['Log ID', 'Station', 'Driver', 'Incident Date', 'Cortex Event', '9mo Violation', '9mo Level', 'Points', 'Prior Attendance Writeups (9mo)', 'Status'],
  ['DII5-2026-11-20-Old Fakename-ECO', 'DII5', 'Old Fakename', '2026-11-20', 'CALL OUT: Early', 'Early Call-out', '1-Point Infraction', '1', '0', 'Issued']];
const g = load({ writeupLog: WLOG });
let tok;
const swaps = [
  swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' }),
  swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-10' }),   // 1.4.0: receiver already works -> hard block
  swapRow('DII4', { type: 'Trade', giver: 'Avery Testdriver', receiver: 'Gray Imaginary', swapDate: '2026-12-11', tradeDate: '2026-12-12' })
];
const wus = [
  writeupRow('DII5', '2026-12-05', 'Jordan Fakesmith', 'late call out'),
  writeupRow('DII5', '2026-12-06', 'Riley Notaperson', 'Early Call Out'),
  writeupRow('DII5', '2026-12-06', 'Sky Testcase', ''),
  writeupRow('DII4', '2026-12-05', 'Morgan Dummy', 'NCNS')
];

t('GET health check reports 1.6.2', () => { const r = JSON.parse(g.doGet({}).getContent()); assert.strictEqual(r.ok, true); assert.strictEqual(r.app, 'BRDZ HR Tools'); assert.strictEqual(r.version, '1.6.2'); });
t('Unknown action / bad JSON rejected', () => {
  assert.strictEqual(g.post({ action: 'nope' }).ok, false);
  assert.strictEqual(JSON.parse(g.doPost({ postData: { contents: '{bad' } }).getContent()).error, 'Bad request');
});
t('PIN views need a token: writeups list/decide, flags list, logout, reviewFlag (no token or bad token)', () => {
  for (const body of [{ action: 'list', queue: 'writeups' }, { action: 'decide', queue: 'writeups', items: [{ id: 'x', decision: 'approve' }] },
    { action: 'list', queue: 'flags' }, { action: 'logout' }, { action: 'reviewFlag', id: 'F1', status: 'Resolved' }, { action: 'list' }, { action: 'decide', items: [{ id: 'x' }] }]) {
    assert.strictEqual(g.post(body).error, 'auth', JSON.stringify(body));
    assert.strictEqual(g.post(Object.assign({ token: 'made-up-token' }, body)).error, 'auth', 'bad token ' + JSON.stringify(body));
  }
});
t('Shift Swaps is open (1.2.0): list swaps works with no session', () => {
  const r = g.post({ action: 'list', queue: 'swaps', station: 'DII5' }); assert.strictEqual(r.ok, true, r.error); assert.ok(Array.isArray(r.pending));
});
t('Login: name required, wrong PIN counted, right PIN gives token', () => {
  assert.strictEqual(g.post({ action: 'login', pin: '135790', who: '' }).ok, false);
  assert.strictEqual(g.post({ action: 'login', pin: '000000', who: 'Sam Hill' }).error, 'Wrong PIN.');
  const r = g.post({ action: 'login', pin: '135790', who: 'Sam Hill' }); assert.ok(r.ok && r.token); tok = r.token;
});
t('Robot actions need the robot key (session token does not work)', () => {
  assert.strictEqual(g.post({ action: 'robotUpsert', queue: 'swaps', items: swaps }).error, 'auth');
  assert.strictEqual(g.post({ action: 'robotUpsert', robotKey: 'wrong-key-wrong-key-wrong', queue: 'swaps', items: swaps }).error, 'auth');
  assert.strictEqual(g.post({ action: 'robotUpsert', token: tok, queue: 'swaps', items: swaps }).error, 'auth');
});
t('Robot upsert creates tabs with exact headers and adds pending items', () => {
  const r = g.post({ action: 'robotUpsert', robotKey: KEY, job: 'swap-collector', queue: 'swaps', items: swaps });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.added, 3);
  const r2 = g.post({ action: 'robotUpsert', robotKey: KEY, job: 'writeup-collector', queue: 'writeups', items: wus });
  assert.strictEqual(r2.added, 4);
  assert.deepStrictEqual(g.data.sheets.WriteupQueue.data[0].slice(0, 16), WLOG[0].concat(['Sent to Sam (date)', "Sam's Item #", "Sam's Decision", "Sam's Note", 'Issued in 9mo (date/time)', 'Notes']));
});
t('Re-upsert is idempotent; station validated', () => {
  const r = g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: swaps });
  assert.strictEqual(r.added, 0); assert.strictEqual(r.updated, 0);
  const bad = g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [Object.assign({}, swaps[0], { 'Item ID': 'X', Station: 'XYZ' })] });
  assert.strictEqual(bad.ok, false);
});
t('Robot cannot set decision columns through upsert', () => {
  const sneaky = Object.assign({}, swaps[0], { Status: 'Approved', 'Decided By': 'Robot', Decision: 'Approved' });
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [sneaky] });
  const l = g.post({ action: 'list', token: tok, queue: 'swaps', station: 'DII5' });
  const it = l.pending.find(x => x['Item ID'] === swaps[0]['Item ID']);
  assert.strictEqual(it.Status, 'Pending Sam'); assert.strictEqual(it['Decided By'], '');
});
t('List is station-scoped and returns parsed checks', () => {
  const l5 = g.post({ action: 'list', token: tok, queue: 'swaps', station: 'DII5' }), l4 = g.post({ action: 'list', token: tok, queue: 'swaps', station: 'DII4' });
  assert.strictEqual(l5.pending.length, 2); assert.strictEqual(l4.pending.length, 1);
  assert.ok(Array.isArray(l5.pending[0].checks) && l5.pending[0].checks.length > 3);
});
t('Approve a hard-stop swap is refused by the server', () => {
  const r = g.post({ action: 'decide', token: tok, queue: 'swaps', items: [{ id: swaps[1]['Item ID'], decision: 'approve' }] });
  assert.strictEqual(r.ok, false); assert.ok(/hard limit/.test(r.error));
});
t('Approve / deny swaps records who, when, note', () => {
  const r = g.post({ action: 'decide', token: tok, queue: 'swaps', items: [{ id: swaps[0]['Item ID'], decision: 'approve', note: 'ok' }, { id: swaps[1]['Item ID'], decision: 'deny' }] });
  assert.strictEqual(r.ok, true, r.error);
  const a = r.results[0].item; assert.strictEqual(a.Status, 'Approved'); assert.strictEqual(a['Decided By'], 'Sam Hill'); assert.ok(a['Decided At']); assert.strictEqual(a.Note, 'ok');
  assert.strictEqual(r.results[1].item.Status, 'Denied');
});
t('Undo puts it back to Pending; re-approve works', () => {
  let r = g.post({ action: 'decide', token: tok, queue: 'swaps', items: [{ id: swaps[0]['Item ID'], decision: 'undo' }] });
  assert.strictEqual(r.results[0].item.Status, 'Pending Sam');
  r = g.post({ action: 'decide', token: tok, queue: 'swaps', items: [{ id: swaps[0]['Item ID'], decision: 'approve' }] });
  assert.strictEqual(r.results[0].item.Status, 'Approved');
});
t('robotList (no statuses) returns unexecuted Approved AND unposted Denied (1.4.0 executor input)', () => {
  const r = g.post({ action: 'robotList', robotKey: KEY, queue: 'swaps' });
  assert.deepStrictEqual(r.items.map(x => x['Item ID']).sort(), [swaps[0]['Item ID'], swaps[1]['Item ID']].sort());
  const only = g.post({ action: 'robotList', robotKey: KEY, queue: 'swaps', statuses: ['Approved'] });
  assert.deepStrictEqual(only.items.map(x => x['Item ID']), [swaps[0]['Item ID']], 'explicit statuses unchanged');
});
t('robotMark: Approved -> Done; then the decision is locked', () => {
  const bad = g.post({ action: 'robotMark', robotKey: KEY, queue: 'swaps', id: swaps[1]['Item ID'], status: 'Done' });
  assert.strictEqual(bad.ok, false, 'Denied item must not be marked Done');
  const r = g.post({ action: 'robotMark', robotKey: KEY, queue: 'swaps', id: swaps[0]['Item ID'], status: 'Done', result: 'Shift moved in Cortex; roster re-checked', discordPostedAt: '2026-12-08T21:10:00' });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.item.Status, 'Done'); assert.ok(r.item['Executed At']);
  const lock = g.post({ action: 'decide', token: tok, queue: 'swaps', items: [{ id: swaps[0]['Item ID'], decision: 'undo' }] });
  assert.strictEqual(lock.ok, false);
  const p = g.post({ action: 'robotMark', robotKey: KEY, queue: 'swaps', id: swaps[1]['Item ID'], discordPostedAt: '2026-12-08T21:10:00' });
  assert.strictEqual(p.item['Discord Posted At'], '2026-12-08T21:10:00');
});
t('Re-upsert never overwrites a decided item', () => {
  const r = g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [Object.assign({}, swaps[0], { Reasons: 'changed' })] });
  assert.strictEqual(r.updated, 0);
});
t('Write-ups: approve recommended, change level, UNK needs violation+level, decline, hold', () => {
  const ids = wus.map(w => w['Log ID']);
  const unk = g.post({ action: 'decide', token: tok, queue: 'writeups', items: [{ id: ids[2], decision: 'approve' }] });
  assert.strictEqual(unk.ok, false);
  const r = g.post({ action: 'decide', token: tok, queue: 'writeups', items: [
    { id: ids[0], decision: 'approve' },
    { id: ids[1], decision: 'approve', level: 'Verbal Coaching', note: '1 verbal' },
    { id: ids[2], decision: 'approve', violation: 'Early Call-out', level: '1-Point Infraction', note: '3 1-point early' },
    { id: ids[3], decision: 'hold' }] });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.results[0].item['Final Level'], '2-Point Infraction');
  assert.strictEqual(r.results[1].item['Final Level'], 'Verbal Coaching'); assert.strictEqual(r.results[1].item["Sam's Note"], '1 verbal');
  assert.strictEqual(r.results[2].item['Final Violation'], 'Early Call-out');
  assert.strictEqual(r.results[3].item.Status, 'Held (no reply)');
  assert.strictEqual(r.results[0].item["Sam's Decision"], 'Approved'); assert.ok(r.results[0].item['Sent to Sam (date)']);
  const bad = g.post({ action: 'decide', token: tok, queue: 'writeups', items: [{ id: ids[0], decision: 'approve', level: 'Firing Squad' }] });
  assert.strictEqual(bad.ok, false);
  const dec = g.post({ action: 'decide', token: tok, queue: 'writeups', items: [{ id: ids[3], decision: 'decline' }] });
  assert.strictEqual(dec.results[0].item.Status, 'Declined');
});
t('Write-ups list: pending vs history, older history from the Writeup Log', () => {
  const l = g.post({ action: 'list', token: tok, queue: 'writeups', station: 'DII5', older: true });
  assert.strictEqual(l.pending.length, 0); assert.strictEqual(l.history.length, 3);
  assert.strictEqual(l.older.length, 1); assert.strictEqual(l.older[0]['Log ID'], 'DII5-2026-11-20-Old Fakename-ECO');
  assert.ok(l.levels.indexOf('Termination Review') >= 0);
});
t('Write-ups executor: Approved -> Issued with time; copiedToLog recorded', () => {
  const id = wus[0]['Log ID'];
  const r = g.post({ action: 'robotMark', robotKey: KEY, queue: 'writeups', id, status: 'Issued', issuedAt: '2026-12-08 11:05 PM ET', copiedToLog: true });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.item['Issued in 9mo (date/time)'], '2026-12-08 11:05 PM ET'); assert.ok(r.item['Copied to Writeup Log']);
  const lock = g.post({ action: 'decide', token: tok, queue: 'writeups', items: [{ id, decision: 'decline' }] }); assert.strictEqual(lock.ok, false);
});
t('Formula-looking text is stored inert', () => {
  g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'writeups', items: [writeupRow('DII5', '2026-12-07', '=HYPERLINK("x")', 'late')] });
  const row = g.data.sheets.WriteupQueue.data.find(r => String(r[2]).indexOf('HYPERLINK') >= 0);
  assert.ok(row[2].startsWith("'="));
});
t('Discord flags list works (empty tab, coming soon) and decide is refused', () => {
  const l = g.post({ action: 'list', token: tok, queue: 'flags' }); assert.strictEqual(l.ok, true); assert.strictEqual(l.pending.length, 0);
  assert.deepStrictEqual(g.data.sheets.DiscordFlags.data[0], ['Flag ID', 'Flagged At', 'Flagger', 'Message Author', 'Message Text', 'Message Link', 'Context', 'Reason', 'Status', 'Reviewer', 'Review Notes', 'Reviewed At', 'Note', 'Solvable By Reporter', 'Solved By Reporter', 'Why Not Solved', 'Status Changed At', 'NotesHistory']);   // 1.6.0: HR Flags adds 2 columns; 1.3.0 follow-up: 3 solvable columns appended
  assert.strictEqual(g.post({ action: 'decide', token: tok, queue: 'flags', items: [{ id: 'x', decision: 'approve' }] }).ok, false);
});
t('Audit log rows written', () => { const L = g.data.sheets.Log.data; assert.ok(L.length > 8); assert.ok(L.some(r => r[2] === 'decide:approve' && r[1] === 'Sam Hill')); });
t('PIN lockout after 8 wrong tries; logout ends session', () => {
  const g2 = load();
  for (let i = 0; i < 8; i++) g2.post({ action: 'login', pin: '1', who: 'X' });
  assert.strictEqual(g2.post({ action: 'login', pin: '135790', who: 'X' }).error, 'locked');
  const tk = g.post({ action: 'login', pin: '135790', who: 'Sam Hill' }).token;
  g.post({ action: 'logout', token: tk }); assert.strictEqual(g.post({ action: 'list', token: tk, queue: 'writeups' }).error, 'auth');
  assert.strictEqual(g.post({ action: 'list', token: tk, queue: 'flags' }).error, 'auth');
  assert.strictEqual(g.post({ action: 'list', token: tk, queue: 'swaps' }).ok, true, 'swaps still open after logout');
});
t('Open Shift Swaps: decide/undo with no session records the typed name; blank name refused', () => {
  const g3 = load();
  const sw = [swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' }),
    swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-10' })];
  assert.strictEqual(g3.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: sw }).added, 2);
  const id = sw[0]['Item ID'];
  for (const who of [undefined, '', '   ']) {
    const r = g3.post({ action: 'decide', queue: 'swaps', who, items: [{ id, decision: 'approve' }] });
    assert.strictEqual(r.ok, false); assert.ok(/Enter your name/.test(r.error), r.error);
  }
  assert.strictEqual(g3.post({ action: 'list', queue: 'swaps', station: 'DII5' }).pending.length, 2, 'still pending after refused decisions');
  let r = g3.post({ action: 'decide', queue: 'swaps', who: '  Sam Hill ', items: [{ id, decision: 'approve', note: 'ok' }] });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.results[0].item['Decided By'], 'Sam Hill'); assert.strictEqual(r.results[0].item.Status, 'Approved');
  r = g3.post({ action: 'decide', queue: 'swaps', items: [{ id, decision: 'undo' }] });
  assert.strictEqual(r.ok, false, 'undo also needs a name');
  r = g3.post({ action: 'decide', queue: 'swaps', who: 'Clifford Stumme', items: [{ id, decision: 'undo' }] });
  assert.strictEqual(r.results[0].item.Status, 'Pending Sam');
  r = g3.post({ action: 'decide', queue: 'swaps', who: 'Sam Hill', items: [{ id: sw[1]['Item ID'], decision: 'approve' }] });
  assert.strictEqual(r.ok, false); assert.ok(/hard limit/.test(r.error), 'hard stop still refused without a session');
  r = g3.post({ action: 'decide', queue: 'swaps', who: 'Sam Hill', items: [{ id: sw[1]['Item ID'], decision: 'deny' }] });
  assert.strictEqual(r.results[0].item.Status, 'Denied'); assert.strictEqual(r.results[0].item['Decided By'], 'Sam Hill');
  const L = g3.data.sheets.Log.data;
  assert.ok(L.some(x => x[2] === 'decide:approve' && x[1] === 'Sam Hill')); assert.ok(L.some(x => x[2] === 'decide:undo' && x[1] === 'Clifford Stumme'));
});
t('Open Shift Swaps does not open anything else: robot key, flags key and PIN session rules unchanged', () => {
  assert.strictEqual(g.post({ action: 'robotList', queue: 'swaps' }).error, 'auth');
  assert.strictEqual(g.post({ action: 'robotMark', queue: 'swaps', id: 'x', status: 'Done' }).error, 'auth');
  assert.strictEqual(g.post({ action: 'robotUpsert', queue: 'swaps', items: [] }).error, 'auth');
  assert.strictEqual(g.post({ action: 'appendDiscordFlag', flag: { flagId: 'Z' } }).error, 'forbidden');
  assert.strictEqual(g.post({ action: 'reviewFlag', queue: 'swaps', id: 'Z' }).error, 'auth', 'queue swaps on reviewFlag does not bypass');
  assert.strictEqual(g.post({ action: 'list', queue: 'writeups', who: 'Sam' }).error, 'auth');
  assert.strictEqual(g.post({ action: 'decide', queue: 'writeups', who: 'Sam', items: [{ id: 'x', decision: 'hold' }] }).error, 'auth');
});
t('hrSetup + hrSelfTest run (editor helpers)', () => { g.hrSetup(); const s = g.hrSelfTest(); assert.ok(/PIN set/.test(s) && /selfTest done/.test(s)); });

/* ---- 1.2.1 date fix ---- */
// Live data sheet "BRDZ HR Tools Data" has time zone Etc/GMT; the script runs in America/New_York.
const sheetDate = (iso) => new Date(iso + 'Z');   // a date cell: wall clock in the sheet's zone (Etc/GMT = UTC)
const gd = load({ dataTz: 'Etc/GMT', logTz: 'Etc/GMT', coerceDates: true });
t('Date fix: date cells already in SwapQueue (sheet tz Etc/GMT) read back as the same calendar date / wall clock', () => {
  const sq = gd.data.insertSheet('SwapQueue');   // an existing tab, no plain-text format (like the live sheet before 1.2.1)
  sq.data[0] = ['Item ID', 'Station', 'Type', 'Swap Date', 'Trade Date', 'Giver', 'Receiver', 'Shift', 'Request', 'Discord Link',
    'Requested At', 'Accepted At', 'Checks JSON', 'Hard Stop', 'Recommendation', 'Reasons', 'Status', 'Decision', 'Decided By',
    'Decided At', 'Note', 'Executed At', 'Execution Result', 'Discord Posted At', 'Created At', 'Updated At', 'Updated By'];
  const mk = (id, sd, td, ra, aa) => { const r = new Array(27).fill(''); r[0] = id; r[1] = 'DII5'; r[2] = 'Trade'; r[3] = sheetDate(sd); r[4] = sheetDate(td);
    r[5] = 'Giver Test'; r[6] = 'Receiver Test'; r[10] = sheetDate(ra); r[11] = sheetDate(aa); r[13] = true; r[16] = 'Pending Sam'; r[24] = sheetDate('2026-12-08T11:37:58'); return r; };
  sq.data[1] = mk('DII5-2026-12-11-Stacey Long-Sergio Jarvis-TR', '2026-12-11T00:00:00', '2026-12-10T00:00:00', '2026-12-04T19:55:00', '2026-12-04T20:01:00');
  sq.data[2] = mk('DII5-2026-12-09-Jody Timmins-AB Mandujano-TR', '2026-12-09T00:00:00', '2026-12-11T00:00:00', '2026-12-08T08:51:00', '2026-12-08T08:54:00');
  const l = gd.post({ action: 'list', queue: 'swaps', station: 'DII5' });
  assert.strictEqual(l.ok, true, l.error);
  const a = l.pending.find(x => /Stacey/.test(x['Item ID'])), b = l.pending.find(x => /Jody/.test(x['Item ID']));
  assert.strictEqual(a['Swap Date'], '2026-12-11'); assert.strictEqual(a['Trade Date'], '2026-12-10');
  assert.strictEqual(a['Requested At'], '2026-12-04T19:55:00'); assert.strictEqual(a['Accepted At'], '2026-12-04T20:01:00');
  assert.strictEqual(a['Created At'], '2026-12-08T11:37:58');
  assert.strictEqual(b['Swap Date'], '2026-12-09'); assert.strictEqual(b['Trade Date'], '2026-12-11');
  assert.strictEqual(b['Requested At'], '2026-12-08T08:51:00'); assert.strictEqual(b['Accepted At'], '2026-12-08T08:54:00');
  const rl = gd.post({ action: 'robotList', robotKey: KEY, queue: 'swaps', statuses: ['Pending Sam'] });
  assert.deepStrictEqual(rl.items.map(x => [x['Swap Date'], x['Trade Date']]).sort(), [['2026-12-09', '2026-12-11'], ['2026-12-11', '2026-12-10']]);
});
t('Date fix: robotUpsert into an existing non-text tab stores dates as text (plain-text format first) and re-upsert is unchanged', () => {
  const items = [
    { 'Item ID': 'DII5-2026-12-11-Stacey Long-Sergio Jarvis-TR', Station: 'DII5', Type: 'Trade', 'Swap Date': '2026-12-11', 'Trade Date': '2026-12-10', Giver: 'Giver Test', Receiver: 'Receiver Test' },
    { 'Item ID': 'NEW-2026-12-18', Station: 'DII4', Type: 'Pickup', 'Swap Date': '2026-12-18', 'Trade Date': '', Giver: 'A', Receiver: 'B', 'Requested At': '2026-12-08T21:05:00' }];
  const r = gd.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items });
  assert.strictEqual(r.ok, true, r.error);
  const sq = gd.data.sheets.SwapQueue, head = sq.data[0];
  const col = (h) => head.indexOf(h);
  const ni = sq.data.findIndex(row => row && row[0] === 'NEW-2026-12-18'); assert.ok(ni > 0);
  ['Swap Date', 'Requested At', 'Created At', 'Updated At'].forEach(h => {
    assert.ok(!(sq.data[ni][col(h)] instanceof Date), 'new row ' + h + ' must not be a Date cell');
    assert.strictEqual(sq.formats[(ni + 1) + ',' + (col(h) + 1)], '@', 'new row ' + h + ' plain-text format');
  });
  assert.ok(sq.data[1][col('Swap Date')] instanceof Date, 'existing unchanged row is left as it is (read path normalises it)');
  const again = gd.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items });
  assert.strictEqual(again.added, 0); assert.strictEqual(again.updated, 0, 'no spurious "updated" from re-read dates');
  // a real change to the existing row rewrites it, and then its date cells become text too
  const ch = gd.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [Object.assign({}, items[0], { Shift: 'Driver 10:05 AM 8h' })] });
  assert.strictEqual(ch.updated, 1);
  assert.strictEqual(sq.data[1][col('Swap Date')], '2026-12-11'); assert.strictEqual(sq.data[1][col('Trade Date')], '2026-12-10');
  const l = gd.post({ action: 'list', queue: 'swaps' });
  const n = l.pending.find(x => x['Item ID'] === 'NEW-2026-12-18');
  assert.strictEqual(n['Swap Date'], '2026-12-18'); assert.strictEqual(n['Requested At'], '2026-12-08T21:05:00');
});
t('Date fix: write-ups and Discord flags date columns survive the Etc/GMT sheet too', () => {
  const wq = gd.data.sheets.WriteupQueue || gd.data.insertSheet('WriteupQueue');
  gd.post({ action: 'robotUpsert', robotKey: KEY, queue: 'writeups', items: [writeupRow('DII5', '2026-12-05', 'Jordan Fakesmith', 'late call out')] });
  const w = gd.data.sheets.WriteupQueue, wh = w.data[0];
  assert.ok(!(w.data[1][wh.indexOf('Incident Date')] instanceof Date));
  const tok2 = gd.post({ action: 'login', pin: '135790', who: 'Sam Hill' }).token;
  const wl = gd.post({ action: 'list', token: tok2, queue: 'writeups', station: 'DII5' });
  assert.strictEqual(wl.pending[0]['Incident Date'], '2026-12-05');
  // simulate a write-up row whose Incident Date / Sent to Sam became date cells
  w.data[1][wh.indexOf('Incident Date')] = sheetDate('2026-12-05T00:00:00');
  w.data[1][wh.indexOf('Sent to Sam (date)')] = sheetDate('2026-12-07T00:00:00');
  const wl2 = gd.post({ action: 'list', token: tok2, queue: 'writeups', station: 'DII5' });
  assert.strictEqual(wl2.pending[0]['Incident Date'], '2026-12-05'); assert.strictEqual(wl2.pending[0]['Sent to Sam (date)'], '2026-12-07');
  gd.post({ action: 'appendDiscordFlag', key: 'REPLACE_ME_OTHER_KEY_1', flag: { flagId: 'FD1', flaggedAt: '2026-12-08T19:05:11', flagger: 'A', reason: 'Other' } });
  const f = gd.data.sheets.DiscordFlags, fh = f.data[0];
  f.data[1][fh.indexOf('Flagged At')] = sheetDate('2026-12-08T19:05:11');
  const fl = gd.post({ action: 'list', token: tok2, queue: 'flags' });
  assert.strictEqual(fl.pending[0]['Flagged At'], '2026-12-08T19:05:11');
});
t('Date fix: older write-up history uses the Writeup Log spreadsheet zone', () => {
  const wl = gd.post({ action: 'list', token: gd.post({ action: 'login', pin: '135790', who: 'Sam' }).token, queue: 'writeups', station: 'DII5', older: true });
  assert.ok(Array.isArray(wl.older));
});
t('Date fix: a sheet in Eastern still reads correctly (no regression when zones match)', () => {
  const ge = load({ dataTz: 'America/New_York', coerceDates: true });
  const sq = ge.data.insertSheet('SwapQueue');
  sq.data[0] = ['Item ID', 'Station', 'Swap Date', 'Trade Date', 'Status'];
  sq.data[1] = ['E1', 'DII5', new Date('2026-12-11T05:00:00Z'), new Date('2026-12-10T05:00:00Z'), 'Pending Sam'];
  const l = ge.post({ action: 'list', queue: 'swaps' });
  assert.strictEqual(l.pending[0]['Swap Date'], '2026-12-11'); assert.strictEqual(l.pending[0]['Trade Date'], '2026-12-10');
});

/* ---------- 1.4.0 Shift Swaps upgrade ---------- */
const R14 = require('../robot/swap-rules');
const HOOKS = { SWAP_SCAN_WEBHOOK_URL: 'https://hooks.example.test/scan', SWAP_SCAN_WEBHOOK_SECRET: 'scan-secret-test', SWAP_DECIDE_WEBHOOK_URL: 'https://hooks.example.test/decide', SWAP_DECIDE_WEBHOOK_SECRET: 'decide-secret-test' };
t('1.4.0 list swaps returns scanStatus (idle, no scan yet) with all fields', () => {
  const g4 = load(); const l = g4.post({ action: 'list', queue: 'swaps', station: 'DII5' });
  assert.strictEqual(l.ok, true, l.error);
  ['state', 'startedAt', 'completedAt', 'newCount', 'pendingCount', 'stations', 'summary', 'error', 'cooldownRemainingSec'].forEach(k => assert.ok(k in l.scanStatus, k));
  assert.strictEqual(l.scanStatus.state, 'idle'); assert.strictEqual(l.scanStatus.cooldownRemainingSec, 0);
});
t('1.4.0 triggerSwapScan: open (no PIN); refuses cleanly when the webhook is not set (no cooldown started)', () => {
  const g4 = load(); const r = g4.post({ action: 'triggerSwapScan', who: 'Sam Hill' });
  assert.strictEqual(r.ok, false); assert.ok(/SWAP_SCAN_WEBHOOK_URL/.test(r.error)); assert.ok(r.scanStatus); assert.strictEqual(g4.__fetches.length, 0);
  assert.ok(!g4.__props.LAST_SWAP_SCAN_TRIGGER_MS);
});
t('1.4.0 triggerSwapScan: POSTs swap_scan_requested with Bearer secret, state running, 180 s cooldown, then allowed again', () => {
  const g4 = load({ props: HOOKS });
  const r = g4.post({ action: 'triggerSwapScan', who: 'Sam Hill' });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.status, 'running'); assert.strictEqual(r.cooldownSeconds, 180); assert.ok(r.triggeredAt);
  assert.strictEqual(r.scanStatus.state, 'running');
  assert.strictEqual(g4.__props.SWAP_SCAN_STATE, 'running'); assert.ok(g4.__props.SWAP_SCAN_STARTED_AT); assert.ok(+g4.__props.LAST_SWAP_SCAN_TRIGGER_MS > 0);
  assert.strictEqual(g4.__fetches.length, 1); const f = g4.__fetches[0];
  assert.strictEqual(f.url, HOOKS.SWAP_SCAN_WEBHOOK_URL); assert.strictEqual(f.o.headers.Authorization, 'Bearer scan-secret-test');
  const p = JSON.parse(f.o.payload); assert.strictEqual(p.event, 'swap_scan_requested'); assert.strictEqual(p.triggeredBy, 'Sam Hill'); assert.ok(p.triggeredAt);
  const c = g4.post({ action: 'triggerSwapScan' });
  assert.strictEqual(c.ok, false); assert.strictEqual(c.cooldown, true); assert.ok(c.retryAfterSec > 0 && c.retryAfterSec <= 180, String(c.retryAfterSec)); assert.ok(c.scanStatus);
  assert.strictEqual(g4.__fetches.length, 1, 'no second webhook during cooldown');
  const l = g4.post({ action: 'list', queue: 'swaps', station: 'DII4' }); assert.ok(l.scanStatus.cooldownRemainingSec > 0);
  g4.__setNow(new Date(Date.now() + 181000));
  assert.strictEqual(g4.post({ action: 'triggerSwapScan' }).ok, true); assert.strictEqual(g4.__fetches.length, 2);
});
t('1.4.0 reportSwapScan: robot key only; saves result; state idle / error; list shows it', () => {
  const g4 = load({ props: HOOKS }); g4.post({ action: 'triggerSwapScan', who: 'Sam' });
  assert.strictEqual(g4.post({ action: 'reportSwapScan', newCount: 0 }).error, 'auth');
  const r = g4.post({ action: 'reportSwapScan', robotKey: KEY, job: 'swap-collector', newCount: 0, pendingCount: 2, stations: ['DII4', 'DII5', 'XX'], summary: 'No new matches' });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(g4.__props.SWAP_SCAN_STATE, 'idle');
  const s = g4.post({ action: 'list', queue: 'swaps', station: 'DII5' }).scanStatus;
  assert.strictEqual(s.state, 'idle'); assert.strictEqual(s.newCount, 0); assert.strictEqual(s.pendingCount, 2); assert.deepStrictEqual(s.stations, ['DII4', 'DII5']); assert.ok(s.completedAt);
  const saved = JSON.parse(g4.__props.SWAP_SCAN_LAST_RESULT); ['completedAt', 'newCount', 'pendingCount', 'stations', 'summary', 'error'].forEach(k => assert.ok(k in saved, k));
  g4.post({ action: 'reportSwapScan', robotKey: KEY, newCount: 0, pendingCount: 0, stations: ['DII4'], error: 'Discord login page' });
  assert.strictEqual(g4.__props.SWAP_SCAN_STATE, 'error'); assert.strictEqual(g4.post({ action: 'list', queue: 'swaps' }).scanStatus.error, 'Discord login page');
});
t('1.4.0 decide fires swap_decided webhook (Approved and Denied, Bearer secret); undo does not', () => {
  const g4 = load({ props: HOOKS });
  const sw = [swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' }),
    swapRow('DII4', { type: 'Trade', giver: 'Avery Testdriver', receiver: 'Gray Imaginary', swapDate: '2026-12-11', tradeDate: '2026-12-12' })];
  g4.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: sw });
  let r = g4.post({ action: 'decide', queue: 'swaps', who: 'Sam Hill', items: [{ id: sw[0]['Item ID'], decision: 'approve', note: 'fine' }] });
  assert.strictEqual(r.ok, true, r.error); assert.ok(r.results[0].wake && r.results[0].wake.ok, JSON.stringify(r.results[0].wake));
  let f = g4.__fetches.filter(x => x.url === HOOKS.SWAP_DECIDE_WEBHOOK_URL); assert.strictEqual(f.length, 1);
  assert.strictEqual(f[0].o.headers.Authorization, 'Bearer decide-secret-test');
  assert.deepStrictEqual(JSON.parse(f[0].o.payload), { event: 'swap_decided', swapId: sw[0]['Item ID'], station: 'DII5', decision: 'Approved', note: 'fine' });
  r = g4.post({ action: 'decide', queue: 'swaps', who: 'Sam Hill', items: [{ id: sw[1]['Item ID'], decision: 'deny', decisionNote: 'not this week' }] });
  f = g4.__fetches.filter(x => x.url === HOOKS.SWAP_DECIDE_WEBHOOK_URL); assert.strictEqual(f.length, 2);
  const p2 = JSON.parse(f[1].o.payload); assert.strictEqual(p2.decision, 'Denied'); assert.strictEqual(p2.station, 'DII4'); assert.strictEqual(p2.note, 'not this week');
  assert.ok(/HTTP 202/.test(r.results[0].item['Decide Webhook Result']));
  g4.post({ action: 'decide', queue: 'swaps', who: 'Sam Hill', items: [{ id: sw[1]['Item ID'], decision: 'undo' }] });
  assert.strictEqual(g4.__fetches.filter(x => x.url === HOOKS.SWAP_DECIDE_WEBHOOK_URL).length, 2, 'undo does not wake the robot');
});
t('1.4.0 decide is fail-soft: webhook not set or throwing still saves the decision', () => {
  for (const opts of [{}, { props: HOOKS, fetchThrows: 'DNS error' }]) {
    const g4 = load(opts);
    const sw = [swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' })];
    g4.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: sw });
    const r = g4.post({ action: 'decide', queue: 'swaps', who: 'Sam Hill', items: [{ id: sw[0]['Item ID'], decision: 'approve' }] });
    assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.results[0].item.Status, 'Approved'); assert.strictEqual(r.results[0].wake.ok, false);
  }
});
t('1.4.0 overrideable deny (>40 h, cross pay period) can be approved and is recorded as Override; hard block still refused', () => {
  const g4 = load();
  const ot = swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-11' });   // 50 h -> recommend DENY
  assert.strictEqual(ot['Hard Stop'], false); assert.strictEqual(ot.Recommendation, 'DENY');
  const { sched: S, days: D } = require('./fixtures');
  const ppIt = { type: 'Trade', giver: 'Casey Rivera', receiver: 'Morgan Hayes', swapDate: '2026-12-18', tradeDate: '2026-12-21' };
  const ppS = { 'Casey Rivera': S(D('2026-12-13', [0, 0, 0, 0, 0, 'D10', 0, 'D10'])), 'Morgan Hayes': S(D('2026-12-13', [0, 0, 0, 0, 0, 0, 'D10', 'D10', 'D10', 'D10'])) };
  const ppR = R14.evaluateSwap(ppIt, ppS);
  const pp = Object.assign({}, ot, { 'Item ID': 'PP-1', Type: 'Trade', Giver: ppIt.giver, Receiver: ppIt.receiver, 'Swap Date': '2026-12-18', 'Trade Date': '2026-12-21', checks: ppR.checks, 'Hard Stop': ppR.hardStop, Recommendation: ppR.recommendation, Reasons: ppR.reasons.join('; ') });
  assert.ok(pp.checks.some(c => c.id === 'pay_period' && c.severity === 'deny'));
  const hb = swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-10' });
  g4.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [ot, pp, hb] });
  let r = g4.post({ action: 'decide', queue: 'swaps', who: 'Sam Hill', items: [{ id: ot['Item ID'], decision: 'approve', overrideNote: 'peak week, OK' }, { id: 'PP-1', decision: 'approve' }] });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.results[0].item.Override, 'Yes'); assert.strictEqual(r.results[0].item.Note, 'peak week, OK'); assert.strictEqual(r.results[1].item.Override, 'Yes');
  r = g4.post({ action: 'decide', queue: 'swaps', who: 'Sam Hill', items: [{ id: hb['Item ID'], decision: 'approve' }] });
  assert.strictEqual(r.ok, false); assert.ok(/hard limit/.test(r.error));
});
t('1.4.0 Hard Stop normalisation: TRUE / "true" / true refuse approval; legacy week_40h-only block is now approvable', () => {
  const g4 = load();
  const base = swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' });
  const noChecks = (id, hs) => Object.assign({}, base, { 'Item ID': id, checks: undefined, 'Hard Stop': hs });
  const items = [noChecks('H1', true), noChecks('H2', 'true'), noChecks('H3', 'TRUE'), noChecks('H4', false)];
  items.forEach(x => delete x.checks);
  const legacy = Object.assign({}, base, { 'Item ID': 'L1', 'Hard Stop': 'TRUE', Recommendation: 'DENY', checks: [{ id: 'week_40h', result: 'fail', severity: 'block', detail: '50 h' }, { id: 'receiver_free', result: 'pass', severity: 'ok' }] });
  g4.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: items.concat([legacy]) });
  const sh = g4.data.sheets.SwapQueue; const col = sh.data[0].indexOf('Hard Stop');
  sh.data.find(r => r[0] === 'H2')[col] = 'true'; sh.data.find(r => r[0] === 'H1')[col] = true;   // as Sheets may hand them back
  const l = g4.post({ action: 'list', queue: 'swaps', station: 'DII5' });
  const by = id => l.pending.find(x => x['Item ID'] === id);
  assert.strictEqual(by('H1').hardStop, true); assert.strictEqual(by('H2').hardStop, true); assert.strictEqual(by('H3').hardStop, true); assert.strictEqual(by('H4').hardStop, false);
  assert.strictEqual(by('H1')['Hard Stop'], 'TRUE'); assert.strictEqual(by('L1').hardStop, false);
  for (const id of ['H1', 'H2', 'H3']) { const r = g4.post({ action: 'decide', queue: 'swaps', who: 'Sam', items: [{ id, decision: 'approve' }] }); assert.strictEqual(r.ok, false, id); }
  const ok = g4.post({ action: 'decide', queue: 'swaps', who: 'Sam', items: [{ id: 'L1', decision: 'approve' }, { id: 'H4', decision: 'approve' }] });
  assert.strictEqual(ok.ok, true, ok.error);
});
t('1.4.0 optional fields: weekStrip + Discord ids stored and returned; older rows without them still list', () => {
  const g4 = load();
  const it = { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' };
  const row = swapRow('DII5', it, { weekStrip: R14.weekStrip(it, require('./fixtures').schedules), giverDiscordId: '<@123456789012345678>', receiverDiscordId: 'not-an-id' });
  const old = swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Gray Imaginary', swapDate: '2026-12-08' });
  assert.strictEqual(g4.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [row, old] }).added, 2);
  const l = g4.post({ action: 'list', queue: 'swaps', station: 'DII5' });
  const a = l.pending.find(x => x['Item ID'] === row['Item ID']), b = l.pending.find(x => x['Item ID'] === old['Item ID']);
  assert.ok(Array.isArray(a.weekStrip) && a.weekStrip.length === 7); assert.strictEqual(a.weekStrip[5].state, 'pickup');
  assert.strictEqual(a.giverDiscordId, '123456789012345678'); assert.strictEqual(a.receiverDiscordId, undefined);
  assert.strictEqual(b.weekStrip, undefined); assert.ok(!('Week Strip JSON' in a));
  const head = g4.data.sheets.SwapQueue.data[0]; ['Week Strip JSON', 'Giver Discord ID', 'Receiver Discord ID', 'Override', 'Decide Webhook Result'].forEach(h => assert.ok(head.indexOf(h) > 26, h));
});
t('1.4.0 robotList default skips executed Approved and Denied already posted to Discord', () => {
  const g4 = load();
  const sw = [swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' }),
    swapRow('DII4', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' })];
  g4.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: sw });
  g4.post({ action: 'decide', queue: 'swaps', who: 'Sam', items: [{ id: sw[0]['Item ID'], decision: 'deny' }, { id: sw[1]['Item ID'], decision: 'approve' }] });
  assert.strictEqual(g4.post({ action: 'robotList', robotKey: KEY, queue: 'swaps' }).items.length, 2);
  g4.post({ action: 'robotMark', robotKey: KEY, queue: 'swaps', id: sw[0]['Item ID'], discordPostedAt: '2026-12-08T17:00:00' });
  g4.post({ action: 'robotMark', robotKey: KEY, queue: 'swaps', id: sw[1]['Item ID'], status: 'Done', result: 'moved' });
  assert.strictEqual(g4.post({ action: 'robotList', robotKey: KEY, queue: 'swaps' }).items.length, 0);
  const lock = g4.post({ action: 'decide', queue: 'swaps', who: 'Sam', items: [{ id: sw[0]['Item ID'], decision: 'undo' }] });
  assert.strictEqual(lock.ok, false, 'a Denied swap already posted to the drivers is locked');
});

/* ---------- 1.5.0 Write-Ups: Unsigned tab + driver texts ---------- */
const WH5 = { WRITEUP_TEXT_WEBHOOK_URL: 'https://hooks.example.test/wutext', WRITEUP_TEXT_WEBHOOK_SECRET: 'wutext-secret-test' };
const U = (id, driver, sent, extra) => Object.assign({ id, driver, violation: 'Late Call-out', level: '2-Point Infraction', incidentDate: '2026-12-01', sentAt: sent + 'T10:15:00', source: '9mo' }, extra || {});
function login5(gx) { return gx.post({ action: 'login', pin: '135790', who: 'Sam Hill' }).token; }
t('1.5.0 list writeups returns unsigned: [] and creates the UnsignedWriteups tab with clean headers', () => {
  const g5 = load(); const tk = login5(g5);
  const l = g5.post({ action: 'list', queue: 'writeups', station: 'DII5', token: tk });
  assert.strictEqual(l.ok, true, l.error); assert.deepStrictEqual(l.unsigned, []);
  assert.deepStrictEqual(g5.data.sheets.UnsignedWriteups.data[0], ['Unsigned ID', 'Station', 'Driver', 'Violation', 'Level', 'Incident Date', 'Sent in 9mo', 'Source',
    'Text Count', 'Last Texted At', 'Pending Text Message', 'Pending Text Status', 'Pending Text Queued At', 'Pending Text Error', 'Created At', 'Updated At', 'Updated By', 'Dismiss Status', 'Dismissed By', 'Dismissed At', 'Dismiss Note', 'Dismiss Processed At']);
});
t('1.5.0 robot actions need the robot key; queueWriteupText needs a PIN session', () => {
  const g5 = load(); const tk = login5(g5);
  for (const a of ['robotSyncUnsigned', 'robotListUnsigned', 'robotMarkWriteupText']) {
    assert.strictEqual(g5.post({ action: a, station: 'DII5', items: [] }).error, 'auth', a);
    assert.strictEqual(g5.post({ action: a, station: 'DII5', items: [], token: tk }).error, 'auth', a + ' w/ session');
  }
  assert.strictEqual(g5.post({ action: 'queueWriteupText', id: 'x', message: 'hi' }).error, 'auth');
  assert.strictEqual(g5.post({ action: 'queueWriteupText', id: 'x', message: 'hi', robotKey: KEY }).error, 'auth');
});
t('1.5.0 robotSyncUnsigned adds items; list returns the exact field names the page reads, filtered by station, with daysUnsigned', () => {
  const g5 = load({ now: new Date('2026-12-13T12:00:00-05:00') }); const tk = login5(g5);
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY }).items.length, 0);
  const a = g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [U('U5-1', 'Avery Testdriver', '2026-12-08'), U('U5-2', 'Casey Mockford', '2026-12-10')] });
  assert.deepStrictEqual([a.ok, a.added, a.updated, a.removed], [true, 2, 0, 0]);
  g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII4', items: [U('U4-1', 'Gray Imaginary', '2026-12-09')] });
  const l = g5.post({ action: 'list', queue: 'writeups', station: 'DII5', token: tk });
  assert.deepStrictEqual(l.unsigned.map(x => x.id), ['U5-1', 'U5-2']);
  const x = l.unsigned[0];
  assert.deepStrictEqual([x.driver, x.station, x.violation, x.level, x.incidentDate, x.sentAt, x.daysUnsigned, x.textCount, x.textStatus, x.textQueued],
    ['Avery Testdriver', 'DII5', 'Late Call-out', '2-Point Infraction', '2026-12-01', '2026-12-08T10:15:00', 5, 0, '', false]);
  assert.strictEqual(g5.post({ action: 'list', queue: 'writeups', station: 'DII4', token: tk }).unsigned.length, 1);
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY }).items.length, 3);
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY, station: 'DII4' }).items.length, 1);
  assert.strictEqual(g5.post({ action: 'list', queue: 'swaps', station: 'DII5' }).unsigned, undefined, 'only the writeups list carries unsigned');
});
t('1.5.0 queueWriteupText validates, stores the message as Queued, POSTs the webhook with Bearer secret', () => {
  const g5 = load({ props: WH5 }); const tk = login5(g5);
  g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [U('U5-1', 'Avery Testdriver', '2026-12-08')] });
  const q = (o) => g5.post(Object.assign({ action: 'queueWriteupText', token: tk, id: 'U5-1', station: 'DII5', driver: 'Avery Testdriver' }, o));
  assert.strictEqual(q({ message: '   ' }).ok, false); assert.strictEqual(q({}).ok, false);
  assert.strictEqual(q({ message: 'x'.repeat(1001) }).ok, false);
  assert.strictEqual(q({ message: 'hi', id: 'nope' }).ok, false);
  assert.strictEqual(q({ message: 'hi', station: 'DII4' }).ok, false);
  assert.strictEqual(g5.__fetches.length, 0);
  const msg = "  Hey Avery, please sign. Thank you, - BRDZ Robot  ";
  const r = q({ message: msg });
  assert.deepStrictEqual(r, { ok: true, id: 'U5-1', textStatus: 'Queued', webhookTriggered: true });
  assert.strictEqual(g5.__fetches.length, 1); const f = g5.__fetches[0];
  assert.strictEqual(f.url, WH5.WRITEUP_TEXT_WEBHOOK_URL); assert.strictEqual(f.o.headers.Authorization, 'Bearer wutext-secret-test');
  const p = JSON.parse(f.o.payload); assert.deepStrictEqual(Object.keys(p).sort(), ['driver', 'event', 'id', 'station', 'triggeredAt']);
  assert.deepStrictEqual([p.event, p.id, p.station, p.driver], ['writeup_text_requested', 'U5-1', 'DII5', 'Avery Testdriver']);
  const u = g5.post({ action: 'list', queue: 'writeups', station: 'DII5', token: tk }).unsigned[0];
  assert.strictEqual(u.textStatus, 'Queued'); assert.strictEqual(u.textQueued, true); assert.strictEqual(u.textMessage, msg.trim()); assert.ok(u.textQueuedAt); assert.strictEqual(u.textError, '');
  assert.strictEqual(q({ message: 'x'.repeat(1000) }).ok, true, '1000 chars allowed');
});
t('1.5.0 queueWriteupText is fail-soft: hook not set or failing leaves it Queued with webhookTriggered false', () => {
  for (const o of [{}, { props: WH5, fetchThrows: 'boom' }]) {
    const g5 = load(o); const tk = login5(g5);
    g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [U('U5-1', 'Avery Testdriver', '2026-12-08')] });
    const r = g5.post({ action: 'queueWriteupText', token: tk, id: 'U5-1', station: 'DII5', driver: 'Avery Testdriver', message: 'hello' });
    assert.deepStrictEqual(r, { ok: true, id: 'U5-1', textStatus: 'Queued', webhookTriggered: false });
    assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY, textStatuses: ['Queued'] }).items.length, 1);
  }
});
t('1.5.0 robotMarkWriteupText: Sent bumps Text Count + Last Texted At and clears the pending text; Error keeps Error + message text', () => {
  const g5 = load({ props: WH5 }); const tk = login5(g5);
  g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [U('U5-1', 'Avery Testdriver', '2026-12-08')] });
  const q = () => g5.post({ action: 'queueWriteupText', token: tk, id: 'U5-1', station: 'DII5', driver: 'Avery Testdriver', message: 'hello' });
  q();
  assert.strictEqual(g5.post({ action: 'robotMarkWriteupText', robotKey: KEY, id: 'U5-1', status: 'Bogus' }).ok, false);
  assert.strictEqual(g5.post({ action: 'robotMarkWriteupText', robotKey: KEY, id: 'ZZ', status: 'Sent' }).ok, false);
  const e = g5.post({ action: 'robotMarkWriteupText', robotKey: KEY, id: 'U5-1', status: 'Error', error: 'No phone number' });
  assert.strictEqual(e.ok, true);
  let u = g5.post({ action: 'robotListUnsigned', robotKey: KEY, textStatuses: ['Error'] }).items[0];
  assert.deepStrictEqual([u.textStatus, u.textError, u.textCount, u.textMessage, u.textQueued], ['Error', 'No phone number', 0, 'hello', false]);
  q();
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY }).items[0].textError, '', 're-queue clears the error');
  assert.strictEqual(g5.post({ action: 'robotMarkWriteupText', robotKey: KEY, id: 'U5-1', status: 'Sent', sentAt: '2026-12-14T12:05:00' }).ok, true);
  u = g5.post({ action: 'robotListUnsigned', robotKey: KEY }).items[0];
  assert.deepStrictEqual([u.textCount, u.lastTextedAt, u.textStatus, u.textMessage, u.textError, u.textQueued], [1, '2026-12-14T12:05:00', '', '', '', false]);
  q(); g5.post({ action: 'robotMarkWriteupText', robotKey: KEY, id: 'U5-1', status: 'Sent' });
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY }).items[0].textCount, 2);
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY, textStatuses: [''] }).items.length, 1);
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY, textStatuses: ['Queued', 'Error'] }).items.length, 0);
});
t('1.5.0 robotSyncUnsigned re-sync: updates, removes signed ones (only that station), keeps Text Count / Last Texted / Queued text', () => {
  const g5 = load({ props: WH5 }); const tk = login5(g5);
  g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [U('U5-1', 'Avery Testdriver', '2026-12-08'), U('U5-2', 'Casey Mockford', '2026-12-09'), U('U5-3', 'Blake Sampleton', '2026-12-10')] });
  g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII4', items: [U('U4-1', 'Gray Imaginary', '2026-12-09')] });
  g5.post({ action: 'queueWriteupText', token: tk, id: 'U5-1', station: 'DII5', driver: 'Avery Testdriver', message: 'first' });
  g5.post({ action: 'robotMarkWriteupText', robotKey: KEY, id: 'U5-1', status: 'Sent', sentAt: '2026-12-11T13:00:00' });
  g5.post({ action: 'queueWriteupText', token: tk, id: 'U5-1', station: 'DII5', driver: 'Avery Testdriver', message: 'second' });
  const r = g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [U('U5-1', 'Avery Testdriver', '2026-12-08', { level: '1-Point Infraction' }), U('U5-3', 'Blake Sampleton', '2026-12-10'), U('U5-4', 'New Person', '2026-12-11')] });
  assert.deepStrictEqual([r.ok, r.added, r.updated, r.unchanged, r.removed], [true, 1, 1, 1, 1]);
  const items = g5.post({ action: 'robotListUnsigned', robotKey: KEY, station: 'DII5' }).items;
  assert.deepStrictEqual(items.map(x => x.id), ['U5-1', 'U5-3', 'U5-4']);
  const a = items[0]; assert.deepStrictEqual([a.level, a.textCount, a.lastTextedAt, a.textStatus, a.textMessage], ['1-Point Infraction', 1, '2026-12-11T13:00:00', 'Queued', 'second']);
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY, station: 'DII4' }).items.length, 1, 'DII4 untouched');
  assert.strictEqual(g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [] }).removed, 3, 'empty list = everything signed');
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY }).items.length, 1);
});
t('1.5.0 robotSyncUnsigned refuses a bad station, a non-array, or an item without id (nothing removed)', () => {
  const g5 = load();
  g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [U('U5-1', 'Avery Testdriver', '2026-12-08')] });
  assert.strictEqual(g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'XXX', items: [] }).ok, false);
  assert.strictEqual(g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5' }).ok, false);
  assert.strictEqual(g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [{ driver: 'No Id' }] }).ok, false);
  assert.strictEqual(g5.post({ action: 'robotListUnsigned', robotKey: KEY }).items.length, 1);
});
t('1.5.0 sheet rows survive plain-text/date coercion (spreadsheet in UTC)', () => {
  const g5 = load({ dataTz: 'Etc/GMT', coerceDates: true }); const tk = login5(g5);
  g5.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [U('U5-1', 'Avery Testdriver', '2026-12-08')] });
  const u = g5.post({ action: 'list', queue: 'writeups', station: 'DII5', token: tk }).unsigned[0];
  assert.deepStrictEqual([u.incidentDate, u.sentAt], ['2026-12-01', '2026-12-08T10:15:00']);
});
/* ---------- 1.6.0 HR Flags (backend): the rest of the app is untouched ---------- */
t('1.6.0 HR Flags: empty list returns the new overdue fields; PIN still required; HR_VERSION 1.6.0', () => {
  const g6 = load({}); const tk = g6.post({ action: 'login', who: 'Sam Hill', pin: '135790' }).token;
  const l = g6.post({ action: 'list', token: tk, queue: 'flags' });
  assert.strictEqual(l.ok, true); assert.deepStrictEqual(l.flagStatuses, ['New', 'Reviewing', 'Investigating', 'Resolved']); assert.deepStrictEqual(l.flagLimitHours, { New: 72, Reviewing: 48, Investigating: 168 });
  assert.strictEqual(l.overdueCount, 0); assert.strictEqual(typeof l.nowMs, 'number');
  assert.strictEqual(g6.post({ action: 'list', queue: 'flags' }).error, 'auth'); assert.strictEqual(g6.post({ action: 'reviewFlag', id: 'F1', status: 'Reviewing', reviewNotes: 'x' }).error, 'auth');
});
t('1.6.0 HR Flags: Worker flag -> Dismissed / In Review input rejected or normalised; Shift Swaps + Write-Ups lists unaffected', () => {
  const g6 = load({}); const FK = 'REPLACE_ME_OTHER_KEY_1';
  const mk = (id, status) => ({ flagId: id, flaggedAt: '12/08/2026 14:05', flagger: 'A', messageAuthor: 'B', messageText: 'x', reason: 'Other', status });
  g6.post({ action: 'appendDiscordFlag', key: FK, flag: mk('Q1', 'Dismissed') }); g6.post({ action: 'appendDiscordFlag', key: FK, flag: mk('Q2', 'In Review') }); g6.post({ action: 'appendDiscordFlag', key: FK, flag: mk('Q3', 'Investigating') });
  const sh = g6.data.sheets.DiscordFlags, hd = sh.data[0], st = (id) => sh.data.find(r => r && r[0] === id)[hd.indexOf('Status')];
  assert.deepStrictEqual([st('Q1'), st('Q2'), st('Q3')], ['New', 'Reviewing', 'Investigating']);
  const tk = g6.post({ action: 'login', who: 'Sam Hill', pin: '135790' }).token;
  assert.strictEqual(g6.post({ action: 'list', queue: 'swaps', station: 'DII5' }).ok, true); assert.strictEqual(g6.post({ action: 'list', token: tk, queue: 'writeups', station: 'DII5' }).ok, true);
});
console.log(out.join('\n')); console.log(pass + ' pass, ' + fail + ' fail');
require('fs').writeFileSync(__dirname + '/backend-results.txt', out.join('\n') + '\n' + pass + ' pass, ' + fail + ' fail\n');
process.exit(fail ? 1 : 0);
