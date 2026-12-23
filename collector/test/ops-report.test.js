'use strict';
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
const R = require('../src/jobs/ops-report'), V = require('../src/ops-report-view');
const { Sink } = require('../src/sink'), { dueSlots } = require('../src/schedule'), { TIMETABLE, STATIONS } = require('../src/config'), { noRouteDay } = require('../src/time');
const MON = Date.parse('2026-12-28T11:00:00Z');   // Mon 6:00 AM ET
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ops-'));
const days = (a, k) => Array.from({ length: k }, (_, i) => R.addDays(a, i));
const daily = days('2026-12-13', 14);

// Cortex stand-in: answers the same GETs the job makes. `over` replaces a reply; a function that throws = a failed read.
function fakeBrowser({ over = {}, wall = false, hang = false } = {}) {
  const urls = [], state = { opened: 0, closed: 0, urls };
  let q; const rows = l => ({ rows: l.filter(r => !r.data_date || (r.data_date >= q.get('from') && r.data_date <= q.get('to'))).map(r => JSON.stringify(r)) });
  const reply = p => {
    q = new URL(p, 'https://x').searchParams; const ds = q.get('dataSetId'), st = q.get('station');
    if (q.get('timeFrame') === 'Daily' && Date.parse(q.get('to')) - Date.parse(q.get('from')) > 7 * 864e5) throw new Error('400');   // like Cortex
    if (ds && over[ds]) return over[ds](st);
    if (ds === 'dsp_daily_rts') return { tableData: { [ds]: rows(daily.map(d => ({ data_date: d, rts_all_controllable: d < '2026-12-20' ? 2 : 0.05, rts_all: 1 }))) } };
    if (ds === 'dsp_daily_supplemental_quality') return { tableData: { [ds]: rows(daily.map(d => ({ data_date: d, dispatched: 1000 }))) } };
    if (ds === 'dsp_station_daily_dsb_dnr') return { tableData: { [ds]: rows(daily.map(d => ({ data_date: d, dsb_count: 5, dac_loss_count: st === 'DII5' ? 1 : 0 }))) } };
    if (ds === 'dsp_station_daily_safety_oss_intraday') return { tableData: { [ds]: rows(daily.map(d => { const o = { data_date: d }; for (const k of ['seatbelt', 'speeding', 'sign_signal', 'following_distance', 'distraction']) Object.assign(o, { [k + '_score']: 100, [k + '_trips']: 100, [k + '_events_weighted']: 0 }); return o; })) } };
    if (ds === 'dsp_station_weekly_team') return { tableData: { [ds]: rows([{ fleet_exec_tier: 'Fantastic', fleet_exec_metric: 100 }]) } };
    if (/reliability/.test(p)) return { data: { dspWeekLevelReliabilityMap: { '2026-52': { reliabilityScore: 101, published: false, dayLevelObjectList: [{ date: '2026-12-24' }] } }, stationWeekLevelReliabilityMap: { '2026-52': { reliabilityScore: 98 } } } };
    if (/weekly-summary/.test(p)) return { data: { dailySummaries: { a: [{ completedRoutes: 40 }], b: [{ completedRoutes: 2 }] } } };
    if (/vehicles/.test(p)) return { data: { vehicles: ['DII4', 'DII5'].flatMap(s => days('2026-01-01', 10).map((_, i) => ({ status: 'ACTIVE', operationalStatus: i ? 'OPERATIONAL' : 'GROUNDED', serviceStation: { stationCode: s } }))) } };
    throw new Error('unexpected read ' + p);
  };
  return { state, openTab: async () => { state.opened++; return {
    goto: async u => { urls.push(u); if (hang) await new Promise(() => {}); }, signInWall: () => wall, close: async () => { state.closed++; },
    evaluate: async e => { if (/innerText/.test(e)) return 'Overall Standing\n88.7\nFantastic Plus'; const p = JSON.parse(e.match(/^fetch\((".*?"), \{/)[1]); urls.push(p); assert.doesNotMatch(e, /method:/);
      try { return { status: 200, url: 'https://x' + p, body: JSON.stringify(reply(p)) }; } catch (x) { return { status: 500, url: '' }; } } }; } };
}
const LL = [['', 'W52', 'W51', 'W50', 'W49'], ['BRDZ On Time Departure', '', '95.0%', '87%', ''], ['Uniform Adherence Rate', '', '', '', '99%'], ['Clocked Hours', '', '', '1,000', ''], ['Routes Run', '', '', '100', ''], ['Clocked Hours', '9', '9', '9', '9']];
const sink = (o = {}) => ({ read: async () => LL, email: async m => { (o.sent = o.sent || []).push(m); if (o.fail) throw new Error('email not sent'); }, ...o.extra });
const TASKS = [
  { id: 'd1', section: 'Daily', text: 'Stand-up', every: 'day' },
  { id: 'm-vorr', section: 'Daily', text: 'VORR <95%>', every: 'day', days: [1], due: '08:00' },
  { id: 'm-scorecard', section: 'Weekly', text: 'Scorecard', every: 'week', times: 2 },
  { id: 'q1', section: 'Long', text: 'FCA', every: 'quarter' }, { id: 'a1', section: 'Long', text: 'When needed', every: 'asneeded' }];
const at = (d, h) => Date.parse(`${d}T${h}:00-05:00`);
const ENTRIES = [
  { id: 'd1', period: '2026-12-21', n: 1, at: at('2026-12-21', '09:00') }, { id: 'd1', period: '2026-12-22', n: 1, at: at('2026-12-22', '09:00') }, { id: 'd1', period: '2026-12-25', n: 1, at: at('2026-12-25', '09:00') },
  { id: 'm-vorr', period: '2026-12-21', n: 1, at: at('2026-12-21', '08:30') },
  { id: 'm-scorecard', period: '2026-12-20', n: 1, at: at('2026-12-22', '10:00') }, { id: 'm-scorecard', period: '2026-12-20', n: 2, at: at('2026-12-26', '23:30') }];
ENTRIES.forEach(e => { e.by = 'Orlando'; });
const site = calls => async (u, o) => { calls.push([u, o]); return { ok: true, json: async () => ({ entries: ENTRIES, tasks: TASKS }) }; };

test('ops report: week and Amazon week number, across the year end', () => {
  assert.deepStrictEqual(R.lastWeek(MON), { start: '2026-12-20', end: '2026-12-26', year: 2026, week: 52 });
  assert.deepStrictEqual(['2026-12-13', '2026-12-27', '2027-01-03'].map(R.weekId), ['2026-W51', '2026-W53', '2027-W01']);
});

test('ops report: only Mondays, 6:00 with later tries, also on a no-route Monday', () => {
  const due = t => dueSlots(TIMETABLE, STATIONS, Date.parse(t), new Set()).filter(s => /^ops-report/.test(s.job)).map(s => s.job);
  assert.deepStrictEqual(due('2026-12-28T10:30:00Z'), ['ops-report-pull']);
  assert.ok(due('2026-12-28T11:00:00Z').includes('ops-report'));
  assert.deepStrictEqual(due('2026-12-29T11:00:00Z'), []);
});

test('ops report: numbers, check-offs and email, once per week', async () => {
  const dataDir = tmp(), s = {}, calls = [], b = fakeBrowser(); process.env.REPORT_KEY = 'k-test';
  const { data } = await R.pull({ browser: b, sink: sink(s), dataDir, now: MON });
  assert.deepStrictEqual(data.notes, []);
  assert.strictEqual(b.state.opened, b.state.closed);
  const five = data.cortex.DII5;
  assert.ok(Math.abs(five.now.dcDpmo - 50) < 1e-6 && five.prev.dcDpmo === 2000 && five.now.sndnr === 7 && five.now.sndnrMissing.length === 0 && Math.round(five.now.safety.score) === 100);
  assert.deepStrictEqual([five.routes, five.vans, five.scorecard], [42, { active: 10, grounded: 1 }, { week: 51, score: 88.7, tier: 'Fantastic Plus' }]);
  assert.deepStrictEqual(data.sheet.DII5, { otd: { value: 95, week: 51 }, hours: { value: 10, week: 50 } });   // W49 uniform is too old to show

  const opts = { browser: b, sink: sink(s), dataDir, now: MON, live: true, fetchImpl: site(calls) };
  const r = await R.run(opts);
  assert.strictEqual(b.state.opened, 1);   // used the saved pull
  assert.match(calls[0][0], /list=ops-manager&from=2026-10-01&to=2026-12-27$/); assert.strictEqual(calls[0][1].headers['X-Report-Key'], 'k-test');
  const t = Object.fromEntries(r.report.tasks.rows.map(x => [x.id, x.due.map(d => d.state)]));
  assert.deepStrictEqual(t.d1, ['ontime', 'ontime', 'missed', 'missed']);      // Dec 20 before the start, 25 and 26 no routes
  assert.deepStrictEqual([t['m-vorr'], t['m-scorecard']], [['late'], ['ontime']]);
  assert.deepStrictEqual(r.report.counts, { due: 6, ontime: 3, late: 1, part: 0, missed: 2, notdone: 0 });
  assert.ok(r.report.doneButShort.some(x => x.row.id === 'm-scorecard' && x.short.some(m => m.st === 'DII5' && /S-ND-NR/.test(m.x.label))));   // ticked on time, number missed
  assert.match(r.mail.subject, /3 of 6 tasks done on time \(50%\)/); assert.match(r.mail.html, /Orlando did <b>3 of 6/); assert.match(r.mail.html, /Mon 8:30 AM/);
  assert.match(r.mail.html, /VORR &lt;95%&gt;/); assert.doesNotMatch(r.mail.html, /undefined|NaN|null/);
  assert.strictEqual(s.sent.length, 1); assert.strictEqual(s.sent[0].id, '2026-12-20');
  assert.deepStrictEqual(await R.run(opts), { skipped: true });
  assert.strictEqual(s.sent.length, 1);
});

test('ops report: monthly and quarterly count only in the week they are due; unfinished counts; typed times', () => {
  const T = (start, entries) => V.tasks({ entries, tasks: [{ id: 'mo', every: 'month', text: 'a' }, { id: 'd15', every: 'month', dueDay: 15, text: 'b' }, { id: 'q', every: 'quarter', text: 'c' }, { id: 'w', every: 'week', times: 3, text: 'd' }] }, { start, end: R.addDays(start, 6) }, noRouteDay);
  const st = x => Object.fromEntries(x.rows.map(r => [r.id, r.due[0].state]));
  const a = T('2026-12-20', []); assert.deepStrictEqual(st(a), { w: 'missed' }); assert.deepStrictEqual(a.later.map(r => [r.id, r.by, r.open, r.past]), [['mo', 'Dec 31', true, false], ['d15', 'Dec 15', true, false], ['q', 'Dec 31', true, false]]);   // the 15th was before check-offs began
  const b = T('2026-12-27', [{ id: 'q', period: '2026-10-01', at: at('2026-12-31', '09:00') }, { id: 'mo', period: '2026-12-01', at: at('2027-01-01', '09:00') }, { id: 'w', period: '2026-12-27', at: at('2026-12-28', '09:00') }]);
  assert.deepStrictEqual(st(b), { mo: 'late', q: 'ontime', w: 'part' });       // both periods ended midweek
  assert.strictEqual(T('2027-01-17', []).later.find(r => r.id === 'd15').past, true); assert.strictEqual(T('2027-02-21', []).later.length, 3);
  const mail = V.render(V.build({ week: { start: '2027-01-10', end: '2027-01-16', week: 2 }, cortex: {} }, { tasks: [{ id: 'x', section: 's', text: 'Coaching', due: '22:00', days: [2] }, { id: 'w', every: 'week', text: 'd', section: 's' }],
    entries: [{ id: 'x', period: '2027-01-12', at: at('2027-01-12', '21:00'), saved: at('2027-01-13', '08:05'), note: 'Talked <b>' }] }, { noRouteDay }));
  assert.match(mail.html, /Ticked after the due time: Tue \(Wed 8:05 AM\)/); assert.match(mail.html, /Note, Tue:<\/b> Talked &lt;b&gt;/); assert.match(mail.subject, /1 of 2 tasks/);
});

test('ops report: capacity target doubles the station lead over 100%', () => {
  const row = (score, station) => { const c = V.results({ week: { week: 1 }, cortex: { DII5: { reliability: { score, station, published: true } } } }).find(r => r.label === 'Capacity reliability').DII5; return [c.met, c.note]; };
  assert.deepStrictEqual(row(105, 103), [false, 'target 106%, station 103%']);
  assert.deepStrictEqual(row(106, 103), [true, 'target 106%, station 103%']);
  assert.deepStrictEqual([row(100, 96.4)[0], row(99.2, 96)[0], row(101, null)[0]], [true, false, null]);
});

test('ops report: weekend catch-up on the next Sunday belongs to the week it covers', () => {
  const list = [{ id: 'm-rts', every: 'day', days: [0, 1, 2, 3, 4], due: '22:00', text: 'RTS' }, { id: 'm-rts-cu', every: 'day', days: [0], due: '15:00', catchUpFor: 'm-rts', text: 'Catch-up' }];
  const T = (start, entries) => V.tasks({ entries, tasks: list }, { start, end: R.addDays(start, 6) }, noRouteDay).rows;
  const tick = (id, d, h) => ({ id, period: d, at: at(d, h) });
  const jan = T('2027-01-03', [tick('m-rts', '2027-01-03', '21:00'), tick('m-rts-cu', '2027-01-03', '14:00'), tick('m-rts', '2027-01-10', '21:00'), tick('m-rts-cu', '2027-01-10', '15:30')]);
  assert.deepStrictEqual(jan.map(r => r.due.map(x => x.date + ' ' + x.state)), [['2027-01-03 ontime', '2027-01-04 missed', '2027-01-05 missed', '2027-01-06 missed', '2027-01-07 missed', '2027-01-10 late']]);
  assert.match(V.render(V.build({ week: { start: '2027-01-03', end: '2027-01-09', week: 1 }, cortex: {} }, { tasks: list, entries: [tick('m-rts-cu', '2027-01-10', '15:30')] }, { noRouteDay })).html, /Late: Fri\/Sat catch-up \(3:30 PM\)/);
  assert.deepStrictEqual(T('2026-12-20', []).map(r => r.id), ['m-rts']);   // Dec 25 and 26: no routes, nothing to catch up
});

test('ops report: a week before check-offs began has nothing due', () => {
  const mail = V.render(V.build({ week: { start: '2026-12-13', end: '2026-12-19', week: 51 }, cortex: {} }, { tasks: TASKS, entries: [] }, { noRouteDay }));
  assert.match(mail.html, /Check-offs began Dec 21, so this week shows the numbers only/); assert.doesNotMatch(mail.html, /Missed|undefined/); assert.strictEqual(mail.subject, 'Ops Manager week 51: numbers only');
});

test('ops report: weekly task with its own day, and one-time tasks', () => {
  const list = [{ id: 'm-efficiency', every: 'week', dueDow: 3, due: '22:00', text: 'Efficiency' }, { id: 'a-1', every: 'once', dueDate: '2027-01-05', due: '12:00', text: 'One' }, { id: 'a-2', every: 'once', dueDate: '2027-01-08', text: 'Two' }];
  const T = (start, entries) => V.tasks({ entries, tasks: list }, { start, end: R.addDays(start, 6) }, noRouteDay), st = x => Object.fromEntries(x.rows.map(r => [r.id, r.due[0].state]));
  const e = [{ id: 'm-efficiency', period: '2027-01-03', at: at('2027-01-07', '09:00') }, { id: 'a-1', period: '2027-01-05', at: at('2027-01-04', '09:00') }];
  assert.deepStrictEqual(st(T('2027-01-03', e)), { 'm-efficiency': 'late', 'a-1': 'ontime', 'a-2': 'missed' });
  assert.strictEqual(T('2027-01-03', e).rows[0].by, 'Wednesday 10:00 PM');
  assert.deepStrictEqual(T('2027-01-10', e).later.map(r => [r.id, r.past]), [['a-2', true]]);                // done ones drop off, open ones stay
  assert.deepStrictEqual(st(T('2026-12-27', e)), { 'm-efficiency': 'missed' });                             // not due yet: left out
  const met = under => V.results({ week: { week: 1 }, cortex: {}, dvic: { DII5: { pre: 100, under, days: 7 } } }).find(r => /DVIC/.test(r.label)).DII5.met;
  assert.deepStrictEqual([met(0), met(1)], [true, false]);
});

test('ops report: S-ND-NR counts only its own column and names the days Amazon has not posted', () => {
  const p = (l, a = '2027-01-03') => R.performance({ rts: [], quality: [], safety: [], dsb: l.map(([d, k]) => ({ data_date: d, dsb_count: 9, dac_loss_count: k })) }, a, R.addDays(a, 6));
  const cell = now => { const c = V.results({ week: { week: 1 }, cortex: { DII5: { now } } }).find(r => /S-ND-NR/.test(r.label)).DII5; return [c.text, c.met, c.note]; };
  const six = k => days('2027-01-03', 6).map(d => [d, k]);
  assert.deepStrictEqual(cell(p(six(0))), ['0', null, 'Sat not posted by Amazon yet']);     // not a pass until every day is in
  assert.deepStrictEqual(cell(p([...six(0), ['2027-01-09', 0]])), ['0', true, '']);
  assert.deepStrictEqual(p([], '2026-12-20').sndnrMissing.length, 5);                       // Dec 25 and 26 had no routes to post
  assert.deepStrictEqual(cell(p(six(2)))[1], false); assert.strictEqual(cell(p([]))[0], 'No data');
});

test('ops report: DC DPMO target is under 2,000', () => {
  const met = v => V.results({ week: { week: 1 }, cortex: { DII5: { now: { days: 7, dcDpmo: v, rtsDpmo: 1, sndnr: 0 } } } })[0].DII5.met;
  assert.deepStrictEqual([met(1999), met(2000)], [true, false]);
});

test('ops report: practice mode sends nothing; a failed send is tried again', async () => {
  const dataDir = tmp(), s = { fail: true }, o = { browser: fakeBrowser(), sink: sink(s), dataDir, now: MON, fetchImpl: site([]) };
  assert.ok((await R.run({ ...o, live: false })).dryRun); assert.strictEqual(s.sent, undefined);
  await assert.rejects(R.run({ ...o, live: true }), /email not sent/);
  s.fail = false; await R.run({ ...o, live: true }); assert.strictEqual(s.sent.length, 2);
});

test('ops report: signed out, stuck or broken sources still send, and say so', async () => {
  const go = async (browser, extra = {}) => { const s = { extra: extra.sink }, dataDir = tmp(), a = { browser, sink: sink(s), dataDir, now: MON };
    const p = await R.pull({ ...a, cortexMs: 50000, ...extra.pull }); await R.run({ ...a, live: true, fetchImpl: extra.fetch || site([]) }); return { p, html: s.sent[0].html }; };
  const out = await go(fakeBrowser({ wall: true }));
  assert.ok(out.p.signIn); assert.match(out.html, /Cortex was signed out/);
  assert.match((await go(fakeBrowser({ hang: true }), { pull: { cortexMs: 50 } })).html, /took too long/);
  const part = await go(fakeBrowser({ over: { dsp_daily_rts: () => { throw new Error('x'); } } }), { sink: { read: async () => { throw new Error('not allowed'); } }, fetch: async () => ({ ok: false, status: 302 }) });
  assert.match(part.html, /dsp_daily_rts: HTTP 500/); assert.match(part.html, /Check-offs could not be read: the site answered 302/); assert.match(part.html, /101%/);
});

test('ops report: safety over a Fantastic limit is not given a score', () => {
  const row = { data_date: 'x' }; for (const k of ['seatbelt', 'speeding', 'sign_signal', 'following_distance', 'distraction']) Object.assign(row, { [k + '_score']: 100, [k + '_trips']: 100, [k + '_events_weighted']: k === 'distraction' ? 4 : 0 });
  assert.strictEqual(R.weekSafety([row]).over, 'distraction'); assert.strictEqual(R.weekSafety([]), null);
});

test('sink email: one post, no retry, error when refused', async () => {
  let k = 0; const mk = j => new Sink({ url: 'https://sink.test', key: 'k', dryRun: false, fetchImpl: async (u, o) => { k++; assert.deepStrictEqual(Object.keys(JSON.parse(o.body).email), ['id', 'subject', 'html', 'text']); return { ok: true, status: 200, text: async () => JSON.stringify(j) }; } });
  const m = { id: 'a', subject: 's', html: 'h', text: 't' };
  await mk({ ok: true, emailed: true }).email(m); await assert.rejects(mk({ ok: true, results: [] }).email(m), /email not sent/);   // an older web app version would answer this way
  assert.strictEqual(k, 2);
});
