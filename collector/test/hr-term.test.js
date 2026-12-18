'use strict';
// HR Job E (termination rationale PDF) on fakes: fake Cortex readers, fake roster browser, fake 9mo, fake HR web app. Made-up people only.
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
const { HrApi } = require('../src/hr/api');
const T = require('../src/jobs/hr-term'), TD = require('../src/hr/term-data');
const G = require('../../tools/hr-tools/robot/term-pdf/generate.js');
const R = require('../src/hr/rules');
const NOW = Date.parse('2026-12-18T16:00:00Z');   // Fri 11 AM ET
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'term-'));
const ms = (d, hhmm) => Date.parse(`${d}T${hhmm}:00-05:00`);

test('weeks: Amazon week labels (Sunday start) and 4-week blocks', () => {
  assert.strictEqual(T.amzWeek('2026-11-29'), '2026-W49');   // Sunday
  assert.strictEqual(T.amzWeek('2026-12-05'), '2026-W49');   // Saturday, same week
  assert.strictEqual(T.amzWeek('2026-12-06'), '2026-W50');
  const b = T.weekBlocks('2026-06-18', '2026-12-18');
  assert.strictEqual(b[0][0], '2026-W25'); assert.strictEqual(b[b.length - 1][1], '2026-W51'); assert.ok(b.every(([f, t]) => f <= t));
});

test('term-data: pace cards, route list, last drop-off', () => {
  const cards = TD.paceCards([{ transporters: [{ transporterId: 'T1', firstName: 'X', workPhoneNumber: '555' }],
    itinerarySummaries: [{ transporterId: 'T1', stopCompletionRate: 21, stopProgress: { completed: 150, total: 160 }, routes: [{ routeId: 'r1', routeCode: 'CX1' }], routeCodes: ['CX1'] },
      { transporterId: 'T1', stopCompletionRate: 21, routes: [{ routeId: 'r1', routeCode: 'CX1' }], routeCodes: ['CX1'] },
      { transporterId: 'T2', stopCompletionRate: 30, routes: [] }] }]);
  assert.strictEqual(cards.length, 2); assert.strictEqual(cards[0].routes[0].routeId, 'r1'); assert.ok(!JSON.stringify(cards).includes('555'));
  const routes = TD.driverRoutes([{ rmsRouteSummaries: [{ routeId: 'r1', routeCode: 'CX1', transporters: [{ transporterId: 'T1', rescueActions: [] }, { transporterId: 'T9', rescueActions: [{ a: 1 }] }] },
    { routeId: 'r2', routeCode: 'CX2', transporters: [{ transporterId: 'T2' }] }] }], 'T1');
  assert.deepStrictEqual(routes, [{ routeId: 'r1', routeCode: 'CX1', drivers: 2, rescue: true }]);
  const d = '2026-12-16', stop = (p, a, tid, type = 'DROP_OFF') => ({ plannedEndTime: ms(d, p), actualEndTime: a ? ms(d, a) : null, transporterId: tid, tasks: [{ taskType: type, actualExecutionTime: a ? ms(d, a) / 1000 : null }] });
  const det = { rmsRouteDetails: { stops: [{ plannedEndTime: null, tasks: [{ taskType: 'PICK_UP' }] }, stop('17:00', '17:30', 'T1'), stop('18:00', '19:15', 'T1'), stop('18:30', '18:40', 'T9'), stop('19:00', '20:30', 'T1', 'PICK_UP')] } };
  const r = TD.lastStop([det], 'T1', { oneDriver: false });
  assert.strictEqual(r.behindMin, 75); assert.strictEqual(r.stops, 2);
  assert.strictEqual(TD.lastStop([{ rmsRouteDetails: { stops: [] } }], 'T1'), null);
});

test('scorecard rows -> weeks by transporter id, tiers after the value, missing = left out', () => {
  const rows = [{ transporter_id: 'T1', data_date: '2026-W50', event_week_start: '2026-12-06', da_overall_tier: 'Fair', da_overall_score: 71.2, speeding_rate: 0.4, speeding_tier: 'Poor', pod_metric: 0.981, pod_tier: 'Great' },
    { transporter_id: 'T2', data_date: '2026-W50', event_week_start: '2026-12-06', da_overall_tier: 'Fantastic' },
    { transporter_id: 'T1', data_date: '2026-W49', event_week_start: '2026-11-29', da_overall_tier: 'Great' }];
  const w = T.scorecardWeeks(rows, 'T1', { from: '2026-06-18', to: '2026-12-18' });
  assert.deepStrictEqual(w.map(x => x.week), ['2026-W50', '2026-W49']);
  assert.strictEqual(w[0].safety.metrics.Speeding, '0.4 · Poor'); assert.strictEqual(w[0].quality.metrics.POD, '98.1% · Great');
  assert.strictEqual(w[0].safety.metrics.Seatbelt, undefined); assert.strictEqual(w[1].overall.tier, 'Great');
});

test('reliability: scheduled vs worked, call-outs classified, VTO not counted', () => {
  const person = { name: 'Dee Dash', tid: 'T1', res: {}, sh: {
    '2026-12-14': [{ shiftName: 'Driver', mappingStatus: 'ACTIVE' }], '2026-12-15': [{ shiftName: 'CALL OUT', mappingStatus: 'ACTIVE', comment: 'late call out, car trouble' }],
    '2026-12-16': [{ shiftName: 'VTO', mappingStatus: 'ACTIVE' }], '2026-12-17': [{ shiftName: 'NCNS', mappingStatus: 'ACTIVE' }] } };
  const r = T.reliability(person, '2026-12-01', '2026-12-18');
  assert.strictEqual(r.section.shiftsScheduled, 3); assert.strictEqual(r.section.shiftsWorked, 1);
  assert.deepStrictEqual(r.section.callOuts, { total: 2, early: 0, late: 1, ncns: 1, walkedOff: 0 }); assert.deepStrictEqual(r.workedDays, ['2026-12-14']);
});

function fakeHr(queued) {
  const sent = [];
  const api = new HrApi({ url: 'https://hr.test/exec', key: 'k', dryRun: false, dataDir: tmp(), fetchImpl: async (u, o) => {
    const b = JSON.parse(o.body); sent.push(b);
    const out = b.action === 'robotTermList' ? { ok: true, items: (b.statuses || []).includes('Queued') ? queued : [] } : b.action === 'robotTermUpload' ? { ok: true, emailed: true } : { ok: true };
    return { status: 200, text: async () => JSON.stringify(out) };
  } });
  return { api, sent };
}
// roster browser: Dee works weekdays, one late call-out on 12/15
function rosterBrowser() {
  return { async openTab() { return { async goto() {}, signInWall: () => false, async close() {}, url: () => 'https://logistics.amazon.com/x',
    async evaluate(expr) { const m = expr.match(/fetch\("([^"]+)"/); const u = new URL('https://x' + m[1]), from = u.searchParams.get('fromDate'), to = u.searchParams.get('toDate');
      const p = { driverPersonId: 'P1', driverName: 'Dee Dash', transporterId: 'T1', shiftAssignmentsMap: {}, reservationsMap: {} };
      for (let d = from; d <= to; d = R.addDays(d, 1)) { const w = new Date(d + 'T12:00:00Z').getUTCDay(); if (w >= 1 && w <= 5) p.shiftAssignmentsMap[d] = [d === '2026-12-15' ? { shiftName: 'CALL OUT', mappingStatus: 'ACTIVE', comment: 'late' } : { shiftName: 'Driver', mappingStatus: 'ACTIVE' }]; }
      return { status: 200, url: 'https://logistics.amazon.com' + m[1], body: JSON.stringify({ data: [p] }) }; } }; } };
}
const fakeData = (calls = []) => ({
  async associates(b, st) { calls.push('assoc ' + st); return [{ name: 'Dee Dash', tid: 'T1', providerId: 'amzn1.flex.provider.v1.x', status: 'INACTIVE' }, { name: 'Eve Early', tid: 'T2', status: 'ACTIVE' }]; },
  async scorecard(b, st, ranges) { calls.push('score ' + ranges.length); return [{ transporter_id: 'T1', data_date: '2026-W50', event_week_start: '2026-12-06', da_overall_tier: 'Poor', speeding_rate: 1.2, speeding_tier: 'Poor', cdf_metric_dpmo: 3000, cdf_dpmo_tier: 'Fair' }]; },
  async paceDay(b, st, d) { calls.push('pace ' + d); return [{ tid: 'T1', rate: 18, routes: [] }, { tid: 'T2', rate: 26, routes: [] }]; },
  async routesOfDay(b, st, d) { return d === '2026-12-17' ? [{ routeId: 'r1', routeCode: 'CX7', drivers: 1, rescue: false }] : []; },
  async routeDetail(b, st, d, id, tid, o) { fs.writeFileSync(o.shotPath, 'png'); return { planned: ms(d, '18:00'), actual: ms(d, '19:20'), behindMin: 80, stops: 140, shot: o.shotPath }; }
});
const fakeNine = async () => ({ async people() { return { n1: { id: 'n1', name: 'Dee Dash', transporterId: 'T1', station: 'DII5' } }; }, async users() { return [{ id: 'u1', fullName: 'Samantha Hill' }]; },
  async disciplines(q) { assert.deepStrictEqual(q, { driverId: 'n1' }); return [{ incidentDate: '2026-12-15', sentAt: '2026-12-16T05:00:00Z', disciplineAreas: ['Attendance'], disciplineSubAreas: ['Late Call-out'], disciplineType: '2-Point Infraction', status: 'sent', coachedById: 'u1', description: 'Late call-out on 12/15.' },
    { incidentDate: '2026-12-10', status: 'draft', disciplineAreas: ['Attendance'] }]; }, async close() {} });

test('hr-term: queued request -> Working, all four sections, PDF uploaded, work folder removed', async () => {
  const item = { 'Request ID': 'TR-1', Station: 'DII5', Driver: 'dee dash', Reasons: 'Safety, Quality, Pace, Reliability', reasons: ['Safety', 'Quality', 'Pace', 'Reliability'],
    'Requested By': 'HR Tester', Note: 'Unemployment claim', 'Created At': '2026-12-18 09:00', 'Period From': '2026-06-18', 'Period To': '2026-12-18' };
  const { api, sent } = fakeHr([item]), dataDir = tmp(), calls = []; let bundle;
  const r = await T.run({ browser: rosterBrowser(), log: () => {}, dataDir, now: NOW, ctx: { hr: api, dryRun: false }, data: fakeData(calls), nineOpen: fakeNine,
    render: async (b, out, base) => { bundle = b; G.buildHtml(b, base); fs.writeFileSync(out, '%PDF-1.4 fake'); } });
  assert.strictEqual(r.ready, true, JSON.stringify(r));
  const marks = sent.filter(b => b.action === 'robotTermMark'); assert.strictEqual(marks[0].status, 'Working');
  assert.ok(!marks.some(m => m.status === 'Failed'));
  assert.strictEqual(bundle.driver.transporterId, 'T1'); assert.strictEqual(bundle.driver.name, 'Dee Dash');
  assert.strictEqual(bundle.scorecard.weeks[0].safety.metrics.Speeding, '1.2 · Poor');
  assert.strictEqual(bundle.reliability.callOuts.late, 1);
  assert.strictEqual(bundle.pace.driverAverage, 18); assert.strictEqual(bundle.pace.stationAverage, 22);
  assert.strictEqual(bundle.pace.period.from, '2026-09-20');   // last 90 days
  assert.ok(calls.filter(c => c.startsWith('pace ')).every(c => c > 'pace 2026-09-19' && c < 'pace 2026-12-18'), 'pace only on worked days in window');
  assert.ok(!calls.includes('pace 2026-12-15'), 'call-out day not read');
  assert.strictEqual(bundle.pace.routes.length, 1); assert.strictEqual(bundle.pace.routes[0].behindBy, '80 min');
  assert.strictEqual(bundle.writeups.items.length, 1); assert.strictEqual(bundle.writeups.items[0].issuedBy, 'Samantha Hill'); assert.strictEqual(bundle.writeups.items[0].status, 'Awaiting Signature');
  const up = sent.find(b => b.action === 'robotTermUpload'); assert.strictEqual(Buffer.from(up.pdfBase64, 'base64').toString().slice(0, 5), '%PDF-');
  assert.ok(!fs.existsSync(path.join(dataDir, 'term-run', 'TR-1')), 'personnel data removed after upload');
});

test('hr-term: driver not in Associates -> Failed with a plain reason; nothing queued -> idle', async () => {
  const { api, sent } = fakeHr([{ 'Request ID': 'TR-2', Station: 'DII4', Driver: 'Nobody Here', reasons: ['Pace'] }]);
  const r = await T.run({ browser: rosterBrowser(), log: () => {}, dataDir: tmp(), now: NOW, ctx: { hr: api, dryRun: false }, data: fakeData(), nineOpen: fakeNine, render: async () => {} });
  assert.match(r.failed, /not matched/); const f = sent.filter(b => b.action === 'robotTermMark').pop(); assert.strictEqual(f.status, 'Failed');
  const idle = await T.run({ browser: rosterBrowser(), log: () => {}, dataDir: tmp(), now: NOW, ctx: { hr: fakeHr([]).api, dryRun: false }, data: fakeData() });
  assert.deepStrictEqual(idle, { idle: true });
});

test('hr-drivers: name, transporter id, status only per station', async () => {
  const { api, sent } = fakeHr([]);
  await T.drivers({ browser: null, log: () => {}, dataDir: tmp(), ctx: { hr: api }, data: fakeData() });
  const u = sent.filter(b => b.action === 'robotDriversUpsert'); assert.strictEqual(u.length, 2);
  assert.deepStrictEqual(u[0].drivers[0], { name: 'Dee Dash', transporterId: 'T1', status: 'Inactive' });
});

test('hr-term PDF: real render in headless Chromium', { skip: !process.env.PDF_TEST }, async () => {
  const dir = tmp(), out = path.join(dir, 'x.pdf');
  await T.renderPdf({ requestId: 'TR-9', driver: { name: 'Dee Dash', station: 'DII5' }, reasons: ['Reliability'], period: { from: '2026-06-18', to: '2026-12-18' },
    reliability: { shiftsScheduled: 10, shiftsWorked: 9, callOuts: { total: 1, early: 1, late: 0, ncns: 0, walkedOff: 0 }, events: [] }, writeups: { source: '9MO', items: [] } }, out, dir);
  assert.strictEqual(fs.readFileSync(out).slice(0, 5).toString(), '%PDF-');
});
