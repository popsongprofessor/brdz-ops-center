// node test/backend-162.test.js — Code.gs 1.6.2 (Unsigned "Dismiss"), on the in-memory Apps Script mocks. EXAMPLE people only.
const assert = require('assert');
const { load } = require('./load-backend');
let pass = 0, fail = 0; const out = [];
function t(name, fn) { try { fn(); pass++; out.push('ok  ' + name); } catch (e) { fail++; out.push('FAIL ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 2).join(' ')); } }
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const T0 = new Date('2026-12-14T13:30:00-05:00');
const U = (id, driver, inc, extra) => Object.assign({ id, driver, violation: 'Late Call-out', level: '2-Point Infraction', incidentDate: inc || '2026-12-05', sentAt: '2026-12-08T10:15:00', source: '9mo' }, extra || {});
function setup() {
  const g = load({ now: T0, props: { WRITEUP_TEXT_WEBHOOK_URL: 'https://hooks.example.test/wutext', WRITEUP_TEXT_WEBHOOK_SECRET: 'wutext-secret-test' } });
  const tk = g.post({ action: 'login', pin: '135790', who: 'Sam Hill' }).token;
  g.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items: [U('U5-A', 'Example Driver A'), U('U5-B', 'Example Driver B', '2026-12-06'), U('U5-C', 'Example Driver C', '2026-12-07')] });
  g.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII4', items: [U('U4-A', 'Example Driver Four', '2026-12-04')] });
  return { g, tk };
}
const list = (g, tk, st) => g.post({ action: 'list', queue: 'writeups', station: st || 'DII5', token: tk }).unsigned;
const byId = (arr, id) => arr.find(x => x.id === id);
const dm = (g, tk, id, extra) => g.post(Object.assign({ action: 'dismissUnsigned', token: tk, id, station: 'DII5' }, extra || {}));
const mark = (g, id, status, extra) => g.post(Object.assign({ action: 'robotMarkDismissal', robotKey: KEY, id, status }, extra || {}));
const rl = (g, extra) => g.post(Object.assign({ action: 'robotListDismissals', robotKey: KEY }, extra || {}));
const sync5 = (g, items) => g.post({ action: 'robotSyncUnsigned', robotKey: KEY, station: 'DII5', items });
const A = U('U5-A', 'Example Driver A'), B = U('U5-B', 'Example Driver B', '2026-12-06'), C = U('U5-C', 'Example Driver C', '2026-12-07');

t('1.6.2 health reports 1.6.2; new actions need the right auth (PIN session vs robot key)', () => {
  const { g, tk } = setup();
  assert.strictEqual(JSON.parse(g.doGet({}).getContent()).version, '1.6.2');
  for (const a of ['dismissUnsigned', 'undoDismissUnsigned']) {
    assert.strictEqual(g.post({ action: a, id: 'U5-A' }).error, 'auth', a + ' no token');
    assert.strictEqual(g.post({ action: a, id: 'U5-A', robotKey: KEY }).error, 'auth', a + ' robot key is not a session');
  }
  for (const a of ['robotListDismissals', 'robotMarkDismissal']) {
    assert.strictEqual(g.post({ action: a, id: 'U5-A', status: 'Deleted' }).error, 'auth', a + ' no key');
    assert.strictEqual(g.post({ action: a, id: 'U5-A', status: 'Deleted', token: tk }).error, 'auth', a + ' session is not the robot key');
  }
});
t('1.6.2 UnsignedWriteups tab gains 5 dismiss columns at the far right; list rows carry the dismiss fields (blank when not dismissed)', () => {
  const { g, tk } = setup();
  const hd = g.data.sheets.UnsignedWriteups.data[0];
  assert.deepStrictEqual(hd.slice(-5), ['Dismiss Status', 'Dismissed By', 'Dismissed At', 'Dismiss Note', 'Dismiss Processed At']);
  assert.strictEqual(hd.indexOf('Updated By'), 16, 'the 1.5.0 columns did not move');
  const a = byId(list(g, tk), 'U5-A');
  assert.deepStrictEqual([a.dismissStatus, a.dismissed, a.dismissedBy, a.dismissedAt, a.dismissNote], ['', false, '', '', '']);
  assert.strictEqual(a.driver, 'Example Driver A'); assert.strictEqual(a.daysUnsigned, 6);
});
t('1.6.2 dismissUnsigned: status Dismissed + Dismissed By (typed name) + Dismissed At; card stays listed; other cards and DII4 untouched; logged', () => {
  const { g, tk } = setup();
  const r = dm(g, tk, 'U5-A', { by: 'Clifford Stumme' });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.dismissStatus, 'Dismissed');
  const a = byId(list(g, tk), 'U5-A');
  assert.deepStrictEqual([a.dismissStatus, a.dismissed, a.dismissedBy, a.dismissedAt], ['Dismissed', true, 'Clifford Stumme', '2026-12-14T13:30:00']);
  assert.strictEqual(list(g, tk).length, 3, 'still listed');
  assert.strictEqual(byId(list(g, tk), 'U5-B').dismissStatus, '');
  assert.strictEqual(list(g, tk, 'DII4')[0].dismissStatus, '');
  const logs = g.data.sheets.Log.data.filter(x => x[2] === 'dismissUnsigned'); assert.strictEqual(logs.length, 1); assert.ok(/Clifford Stumme/.test(logs[0][5]));
});
t('1.6.2 dismissUnsigned: no "by" -> the PIN session name; blank name refused; unknown id, wrong station refused; second click is idempotent (keeps the first By / At)', () => {
  const { g, tk } = setup();
  assert.strictEqual(dm(g, tk, 'U5-B').ok, true);
  assert.strictEqual(byId(list(g, tk), 'U5-B').dismissedBy, 'Sam Hill');
  assert.strictEqual(dm(g, tk, 'nope').ok, false);
  assert.strictEqual(dm(g, tk, 'U5-C', { station: 'DII4' }).ok, false, 'station mismatch');
  assert.strictEqual(dm(g, tk, '').ok, false);
  const again = dm(g, tk, 'U5-B', { by: 'Someone Else' }); assert.strictEqual(again.ok, true); assert.strictEqual(again.already, true);
  assert.strictEqual(byId(list(g, tk), 'U5-B').dismissedBy, 'Sam Hill', 'first dismissal kept');
  assert.strictEqual(byId(list(g, tk), 'U5-C').dismissStatus, '');
});
t('1.6.2 undoDismissUnsigned clears status, By, At; Undo of a never-dismissed card is a harmless no-op; Undo refused once Processing / Deleted', () => {
  const { g, tk } = setup();
  dm(g, tk, 'U5-A', { by: 'Clifford' });
  const u = g.post({ action: 'undoDismissUnsigned', token: tk, id: 'U5-A' }); assert.strictEqual(u.ok, true, u.error);
  const a = byId(list(g, tk), 'U5-A'); assert.deepStrictEqual([a.dismissStatus, a.dismissed, a.dismissedBy, a.dismissedAt], ['', false, '', '']);
  assert.strictEqual(rl(g).items.length, 0, 'nothing for the robot after Undo');
  assert.strictEqual(g.post({ action: 'undoDismissUnsigned', token: tk, id: 'U5-B' }).ok, true);
  dm(g, tk, 'U5-A', { by: 'Clifford' }); assert.strictEqual(mark(g, 'U5-A', 'Processing').ok, true);
  const late = g.post({ action: 'undoDismissUnsigned', token: tk, id: 'U5-A' }); assert.strictEqual(late.ok, false); assert.ok(/right now/.test(late.error));
  assert.strictEqual(dm(g, tk, 'U5-A').ok, false, 'cannot re-dismiss while Processing');
  mark(g, 'U5-A', 'Deleted');
  assert.strictEqual(g.post({ action: 'undoDismissUnsigned', token: tk, id: 'U5-A' }).ok, false);
});
t('1.6.2 robotListDismissals: default = Dismissed + Processing (oldest dismissal first); station + statuses filters; fields the batch needs', () => {
  const { g, tk } = setup();
  assert.strictEqual(rl(g).items.length, 0);
  dm(g, tk, 'U5-B', { by: 'Clifford' }); dm(g, tk, 'U5-A', { by: 'Clifford' });
  g.post({ action: 'dismissUnsigned', token: tk, id: 'U4-A', station: 'DII4', by: 'Clifford' });
  const items = rl(g).items; assert.deepStrictEqual(items.map(x => x.id).sort(), ['U4-A', 'U5-A', 'U5-B']);
  const x = items.find(i => i.id === 'U5-A');
  assert.deepStrictEqual([x.station, x.driver, x.violation, x.level, x.incidentDate, x.sentAt, x.dismissStatus, x.dismissedBy], ['DII5', 'Example Driver A', 'Late Call-out', '2-Point Infraction', '2026-12-05', '2026-12-08T10:15:00', 'Dismissed', 'Clifford']);
  assert.strictEqual(rl(g, { station: 'DII4' }).items.length, 1);
  mark(g, 'U5-A', 'Processing');
  assert.strictEqual(rl(g).items.length, 3, 'Processing stays on the default list (crash recovery)');
  assert.deepStrictEqual(rl(g, { statuses: ['Processing'] }).items.map(i => i.id), ['U5-A']);
  mark(g, 'U5-B', 'Deleted'); assert.strictEqual(rl(g).items.length, 2);
  assert.deepStrictEqual(rl(g, { statuses: ['Deleted'] }).items.map(i => i.id), ['U5-B']);
});
t('1.6.2 robotMarkDismissal: Deleted hides the card (drops off the tab and the count); Failed keeps it with the note; Failed needs a note; bad status / unknown id refused', () => {
  const { g, tk } = setup();
  dm(g, tk, 'U5-A', { by: 'Clifford' }); dm(g, tk, 'U5-B', { by: 'Clifford' });
  assert.strictEqual(mark(g, 'U5-A', 'Failed').ok, false, 'needs a note');
  assert.strictEqual(mark(g, 'U5-A', 'Bogus').ok, false);
  assert.strictEqual(mark(g, 'nope', 'Deleted').ok, false);
  const d = mark(g, 'U5-A', 'Deleted', { note: 'Deleted and verified gone', processedAt: '2026-12-15T00:21:00' }); assert.strictEqual(d.ok, true, d.error);
  assert.strictEqual(d.item.dismissStatus, 'Deleted');
  assert.deepStrictEqual(list(g, tk).map(x => x.id), ['U5-B', 'U5-C'], 'Deleted is no longer listed');
  assert.strictEqual(rl(g, { station: 'DII5', statuses: ['Deleted'] }).items[0].dismissNote, 'Deleted and verified gone');
  const f = mark(g, 'U5-B', 'Failed', { note: '9MO has no Delete option on this record' }); assert.strictEqual(f.ok, true, f.error);
  const b = byId(list(g, tk), 'U5-B'); assert.deepStrictEqual([b.dismissStatus, b.dismissed, b.dismissNote], ['Failed', false, '9MO has no Delete option on this record']);
  assert.strictEqual(rl(g).items.length, 0, 'Failed is not retried by default');
  assert.strictEqual(mark(g, 'U5-C', 'Deleted').ok, false, 'a card nobody dismissed cannot be marked');
  assert.strictEqual(mark(g, 'U5-A', 'Failed', { note: 'x' }).ok, false, 'Deleted is final');
  assert.strictEqual(dm(g, tk, 'U5-A').ok, false, 'a deleted card cannot be dismissed again');
});
t('1.6.2 Failed card: Dismiss again re-queues it (clears the old note); Clear (undo) returns it to a normal card', () => {
  const { g, tk } = setup();
  dm(g, tk, 'U5-A', { by: 'Clifford' }); mark(g, 'U5-A', 'Failed', { note: 'two possible matches' });
  assert.strictEqual(dm(g, tk, 'U5-A', { by: 'Sam Hill' }).ok, true);
  const a = byId(list(g, tk), 'U5-A'); assert.deepStrictEqual([a.dismissStatus, a.dismissedBy, a.dismissNote], ['Dismissed', 'Sam Hill', '']);
  mark(g, 'U5-A', 'Failed', { note: 'still two matches' });
  assert.strictEqual(g.post({ action: 'undoDismissUnsigned', token: tk, id: 'U5-A' }).ok, true);
  const c = byId(list(g, tk), 'U5-A'); assert.deepStrictEqual([c.dismissStatus, c.dismissedBy, c.dismissNote], ['', '', '']);
});
t('1.6.2 Job C sync keeps a pending dismissal: updates facts, keeps Dismissed By / At, never re-adds or duplicates it', () => {
  const { g, tk } = setup();
  dm(g, tk, 'U5-A', { by: 'Clifford' });
  const r = sync5(g, [Object.assign({}, A, { level: '1-Point Infraction' }), B, C]); assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.added, 0); assert.strictEqual(r.removed, 0); assert.strictEqual(r.updated, 1);
  const a = byId(list(g, tk), 'U5-A'); assert.deepStrictEqual([a.level, a.dismissStatus, a.dismissedBy, a.dismissedAt], ['1-Point Infraction', 'Dismissed', 'Clifford', '2026-12-14T13:30:00']);
  assert.strictEqual(list(g, tk).length, 3);
});
t('1.6.2 Job C sync NEVER removes a Dismissed / Processing row even if 9mo no longer lists it (bad scrape / already gone); other missing rows are removed as before', () => {
  const { g, tk } = setup();
  dm(g, tk, 'U5-A', { by: 'Clifford' }); dm(g, tk, 'U5-B', { by: 'Clifford' }); mark(g, 'U5-B', 'Processing');
  const r = sync5(g, [C]); assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.removed, 0); assert.strictEqual(r.keptDismissed, 2);
  assert.deepStrictEqual(list(g, tk).map(x => x.id).sort(), ['U5-A', 'U5-B', 'U5-C']);
  assert.deepStrictEqual(rl(g).items.map(x => x.id).sort(), ['U5-A', 'U5-B']);
  const r2 = sync5(g, []); assert.strictEqual(r2.removed, 1, 'only the undismissed C goes'); assert.deepStrictEqual(list(g, tk).map(x => x.id).sort(), ['U5-A', 'U5-B']);
  assert.strictEqual(sync5(g, [A, B, C]).added, 1, 'C comes back as a new row; A and B are not duplicated');
  assert.strictEqual(list(g, tk).length, 3);
});
t('1.6.2 Job C sync never re-shows a Deleted record while 9mo still lists it, keeps it hidden, and drops it once 9mo stops listing it', () => {
  const { g, tk } = setup();
  dm(g, tk, 'U5-A', { by: 'Clifford' }); mark(g, 'U5-A', 'Deleted');
  const r = sync5(g, [A, B, C]); assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.added, 0, 'not re-added'); assert.strictEqual(r.removed, 0);
  assert.deepStrictEqual(list(g, tk).map(x => x.id), ['U5-B', 'U5-C'], 'still hidden');
  assert.strictEqual(g.data.sheets.UnsignedWriteups.data.filter(x => x[0] === 'U5-A').length, 1, 'one row, not duplicated');
  const r2 = sync5(g, [B, C]); assert.strictEqual(r2.removed, 1, 'row dropped once 9mo stops listing it');
  assert.strictEqual(g.data.sheets.UnsignedWriteups.data.filter(x => x[0] === 'U5-A').length, 0);
  assert.strictEqual(sync5(g, [A, B, C]).added, 1, 'if 9mo lists it again it is a brand-new unsigned item');
});
t('1.6.2 Job C sync: a Failed row stays (with its note) while 9mo lists it and is removed when 9mo stops listing it; text history survives a dismiss + undo', () => {
  const { g, tk } = setup();
  dm(g, tk, 'U5-A', { by: 'Clifford' }); mark(g, 'U5-A', 'Failed', { note: 'no delete option' });
  sync5(g, [A, B, C]); assert.strictEqual(byId(list(g, tk), 'U5-A').dismissNote, 'no delete option');
  sync5(g, [B, C]); assert.strictEqual(byId(list(g, tk), 'U5-A'), undefined);
  g.post({ action: 'queueWriteupText', token: tk, id: 'U5-B', station: 'DII5', driver: 'Example Driver B', message: 'Hey Example, hi' });
  g.post({ action: 'robotMarkWriteupText', robotKey: KEY, id: 'U5-B', status: 'Sent', sentAt: '2026-12-13T09:00:00' });
  dm(g, tk, 'U5-B', { by: 'Clifford' }); g.post({ action: 'undoDismissUnsigned', token: tk, id: 'U5-B' }); sync5(g, [B, C]);
  const b = byId(list(g, tk), 'U5-B'); assert.deepStrictEqual([b.textCount, b.lastTextedAt, b.dismissStatus], [1, '2026-12-13T09:00:00', '']);
});
t('1.6.2 a dismissed write-up cannot be texted (queueWriteupText refused); undo allows it again', () => {
  const { g, tk } = setup();
  dm(g, tk, 'U5-A', { by: 'Clifford' });
  const q = g.post({ action: 'queueWriteupText', token: tk, id: 'U5-A', station: 'DII5', driver: 'Example Driver A', message: 'hi' });
  assert.strictEqual(q.ok, false); assert.ok(/dismissed/i.test(q.error));
  g.post({ action: 'undoDismissUnsigned', token: tk, id: 'U5-A' });
  assert.strictEqual(g.post({ action: 'queueWriteupText', token: tk, id: 'U5-A', station: 'DII5', driver: 'Example Driver A', message: 'hi' }).ok, true);
});
t('1.6.2 backward compatible: the 1.5.0 unsigned fields are unchanged, a 1.5.0-shaped sheet (no dismiss columns) is upgraded in place, other lists unaffected', () => {
  const { g, tk } = setup();
  const sh = g.data.sheets.UnsignedWriteups; const keep = sh.data.map(r => r.slice(0, 17)); sh.data.length = 0; keep.forEach((r, i) => { sh.data[i] = r; });   // pretend the sheet predates 1.6.2
  const l = list(g, tk); assert.strictEqual(l.length, 3);
  assert.deepStrictEqual(l[0].dismissStatus, ''); assert.strictEqual(sh.data[0].length, 22, 'columns appended on first read');
  const x = l.find(i => i.id === 'U5-A'); assert.deepStrictEqual([x.driver, x.station, x.violation, x.level, x.incidentDate, x.sentAt, x.textCount, x.textStatus, x.textQueued], ['Example Driver A', 'DII5', 'Late Call-out', '2-Point Infraction', '2026-12-05', '2026-12-08T10:15:00', 0, '', false]);
  assert.strictEqual(g.post({ action: 'robotListUnsigned', robotKey: KEY, station: 'DII5' }).items.length, 3);
  assert.strictEqual(g.post({ action: 'list', queue: 'swaps', station: 'DII5' }).unsigned, undefined);
  assert.strictEqual(dm(g, tk, 'U5-A', { by: 'Clifford' }).ok, true);
});
t('1.6.2 robotListUnsigned (text list) still works and exposes the dismiss flag so Job D can skip dismissed records', () => {
  const { g, tk } = setup();
  dm(g, tk, 'U5-A', { by: 'Clifford' });
  const items = g.post({ action: 'robotListUnsigned', robotKey: KEY, station: 'DII5' }).items;
  assert.strictEqual(items.find(i => i.id === 'U5-A').dismissed, true); assert.strictEqual(items.find(i => i.id === 'U5-B').dismissed, false);
});
console.log(out.join('\n')); console.log(pass + ' pass, ' + fail + ' fail');
require('fs').writeFileSync(__dirname + '/backend-162-results.txt', out.join('\n') + '\n' + pass + ' pass, ' + fail + ' fail\n');
process.exit(fail ? 1 : 0);
