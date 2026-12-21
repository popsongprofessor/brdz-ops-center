'use strict';
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
const W = require('../src/jobs/dispatch-week'), D = require('../src/dispatch-report'), V = require('../src/ops-report-view');
const { dueSlots } = require('../src/schedule'), { TIMETABLE, STATIONS } = require('../src/config'), { noRouteDay } = require('../src/time');
const MON = Date.parse('2026-12-28T11:00:00Z');
const TASKS = [{ id: 'a', section: 'S', text: 'Check vans', due: '08:45' }, { id: 'b', section: 'S', text: 'Create <bags>', due: '10:10' }];
const at = (d, h) => Date.parse(`${d}T${h}:00-05:00`), e = (id, period, h, by, o = {}) => ({ id, period, n: 1, by, at: at(period, h), ...o });
const DII5 = [e('a', '2026-12-22', '08:30', 'Sam'), e('b', '2026-12-22', '10:30', 'Sam'), e('a', '2026-12-23', '09:00', ' sam '), e('b', '2026-12-23', '10:00', 'Alex', { missed: true, note: 'No bags <left>' }),
  e('a', '2026-12-24', '08:00', 'Pat'), e('b', '2026-12-21', '23:00', 'Early')];
const site = async u => { const q = new URL(u).searchParams, st = q.get('station'); return { ok: true, json: async () => (q.get('submitted') ? { submitted: st === 'DII5' && q.get('date') !== '2026-12-24' ? { by: 'Sam', at: 1 } : null } : { tasks: TASKS, entries: st === 'DII5' ? DII5 : [] }) }; };
const rig = o => { const mails = []; return { mails, args: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'dw-')), now: MON, key: 'k', live: true, fetchImpl: site, sink: { email: async m => { mails.push(m); if (o && o.fail) throw new Error('no'); } } } }; };

test('dispatcher week: by person, blank tasks held against no one, first day and no-route days left out', async () => {
  const { mails, args } = rig(); await W.run(args); await W.run({ ...args, now: MON + 20 * 60000 });
  assert.strictEqual(mails.length, 1); const m = mails[0];
  assert.strictEqual(m.list, 'dispatcher'); assert.match(m.id, /^DII5:week-2026-12-20$/);
  assert.strictEqual(m.subject, 'Dispatcher red flags, week 52: 2 late, 1 marked not completed, 7 left blank');   // DII5 Thu b + DII4 Tue-Thu, 2 each
  assert.match(m.html, /Sam<\/h2>.*2 late, 0 marked not completed, out of 3 tasks/); assert.match(m.html, /DII5 Tue: Create &lt;bags&gt; .*10:30 AM, due 10:10 AM/);
  assert.match(m.html, /Alex<\/h2>.*DII5 Wed: Create &lt;bags&gt;.*Reason: No bags &lt;left&gt;/); assert.match(m.html, /DII4 Tue: the whole checklist \(2 tasks\)/); assert.match(m.html, /DII5 Thu, 1 of 2: Create/);
  assert.match(m.html, /not submitted<\/h2>.*DII5 Thu, DII4 Tue, DII4 Wed, DII4 Thu/); assert.match(m.html, /Pat \(1 task, all on time\)/); assert.doesNotMatch(m.html, /Early|Fri:|Sat:/);
});

test('dispatcher week: a failed send or read is tried again; practice and manual runs send nothing', async () => {
  const f = rig({ fail: true }); await assert.rejects(W.run(f.args)); await assert.rejects(W.run(f.args)); assert.strictEqual(f.mails.length, 2);
  const r = rig(); await assert.rejects(W.run({ ...r.args, fetchImpl: async () => ({ ok: false, status: 500 }) })); assert.strictEqual(r.mails.length, 0);
  await W.run({ ...r.args, live: false }); await W.run({ ...r.args, trigger: 'manual' }); assert.strictEqual(r.mails.length, 0);
  assert.ok(dueSlots(TIMETABLE, STATIONS, MON, new Set()).some(s => s.job === 'dispatch-week'));
});

test('not completed: never counted as done, in the daily and the Ops Manager report', () => {
  const r = D.build('DII5', '2026-12-23', { tasks: TASKS, entries: DII5 }); assert.deepStrictEqual(r.counts, { due: 2, ontime: 0, late: 1, missed: 0, notdone: 1 });
  assert.match(D.render(r).html, /Marked not completed/);
  const week = { start: '2026-12-20', end: '2026-12-26' }, checks = { tasks: [{ id: 'd', text: 'D', section: 'S', days: [2, 3] }, { id: 'w', text: 'W', section: 'S', every: 'week', times: 2 }],
    entries: [e('d', '2026-12-22', '09:00', 'O', { missed: true, note: 'why' }), e('d', '2026-12-23', '09:00', 'O'), e('w', '2026-12-20', '09:00', 'O'), { ...e('w', '2026-12-20', '10:00', 'O', { missed: true }), n: 2 }] };
  const t = V.tasks(checks, week, noRouteDay).rows; assert.deepStrictEqual(t.map(x => x.due.map(y => y.state)), [['notdone', 'ontime'], ['notdone']]); assert.strictEqual(t[1].count, 1); assert.deepStrictEqual(t[0].notes, [{ day: 'Tue', note: 'why' }]);
  const later = V.settle([{ missed: true, at: 1 }, { at: 2 }]); assert.strictEqual(later.at, 2);
});
