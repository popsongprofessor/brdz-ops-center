'use strict';
// Morning Count: unit rules on a made-up roster, then end to end against a fake Cortex in a real Chromium.
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }
const { Browser } = require('../src/browser');
const { Sink } = require('../src/sink');
const M = require('../src/jobs/morning-count');
const { STATIONS, COMPANY_ID, TIMETABLE } = require('../src/config');
const { dueSlots } = require('../src/schedule');
const { parts } = require('../src/time');

const ST = 'DII5';
const today = () => parts(Date.now(), STATIONS[ST].tz).date;
function roster(day) {
  const p = (id, shifts, res) => ({ driverPersonId: id, driverName: 'Person ' + id,
    reservationsMap: { [day]: res ? [{ blockId: 'b' + id }] : [] },
    shiftAssignmentsMap: { [day]: shifts.map(([n, pos]) => ({ shiftName: n, shiftPosition: pos || 'DRIVER' })) } });
  return { data: [
    p('1', [['Standard Parcel']], true), p('2', [['BUD']], true), p('3', [['Lead DA']], true),
    p('4', [['Training', 'DRIVER']]), p('5', [['Van Maintenance - AM', 'OTHER']]), p('6', [['Standard Parcel']]),
    p('6', [['Standard Parcel']]),                       // duplicate person: counted once
    p('7', [], false),                                    // not working today
    { driverPersonId: '8', shiftAssignmentsMap: { '2000-01-01': [{ shiftName: 'BUD', shiftPosition: 'DRIVER' }] } }, // other day
  ] };
}

test('Morning Count: roster rules (drivers, BUD, lead DA, training, van maintenance)', () => {
  const day = '2026-12-17', r = M.countRoster(roster(day), day);
  assert.deepStrictEqual(r.counts, { drivers: 5, bud: 1, lead_da: 1, training: 1, van_maintenance: 1 });
  assert.strictEqual(r.tally['Standard Parcel'], 2);
  assert.deepStrictEqual(M.countRoster(null, day).counts, { drivers: 0, bud: 0, lead_da: 0, training: 0, van_maintenance: 0 });
});

test('Morning Count: route counts and row shape (counts only, no names)', () => {
  const rc = M.countRoutes(['CX1', 'CX2', 'AX3', 'AV4', 'TX5'].map(routeCode => ({ routeCode })));
  assert.deepStrictEqual(rc, { total: 5, cx: 2, addon: 2 });
  const day = '2026-12-17', row = M.row(day, '8:30', rc, M.countRoster(roster(day), day), []);
  assert.strictEqual(row.length, M.HEAD.length);
  assert.deepStrictEqual(row.slice(0, 9), [day, '8:30', 'routes', 5, 5, 1, 1, 1, 1]);
  assert.ok(!/Person/.test(JSON.stringify(row)));
});

test('Morning Count: timetable fires 8:30, 8:35, 8:40, 8:45 station time', () => {
  // 2026-12-17 08:30 Eastern = 13:30Z; DII4 (Central) is not due then
  const MC = TIMETABLE.filter(e => e.job === 'morning-count');
  const due = dueSlots(MC, STATIONS, Date.parse('2026-12-17T13:30:30Z'), new Set());
  assert.deepStrictEqual(due.map(d => d.station + ' ' + d.slot), ['DII5 8:30']);
  const fired = new Set(['8:30', '8:35', '8:40'].map(t => `morning-count:DII4:2026-12-17:${t}`));
  assert.deepStrictEqual(dueSlots(MC, STATIONS, Date.parse('2026-12-17T14:45:00Z'), fired).map(d => d.station + ' ' + d.slot), ['DII4 8:45']);
  assert.deepStrictEqual(MC[0].at, ['8:30', '8:35', '8:40', '8:45', '8:50', '9:00']);
  assert.deepStrictEqual(MC[1].at, ['8:30', '8:35', '8:40', '8:45', '8:50', '9:05']);
});

async function fakeCortex(ctx, { routes, rosterBody, signIn }) {
  const calls = [];
  await ctx.route('https://logistics.amazon.com/**', r => {
    const u = new URL(r.request().url()); calls.push(u.pathname + u.search);
    if (u.pathname.startsWith('/ap/')) return r.fulfill({ contentType: 'text/html', body: '<h1>Sign in</h1>' });
    if (signIn) return r.fulfill({ contentType: 'text/html', body: '<script>location.replace("/ap/signin")</script>' });
    if (u.pathname.startsWith('/operations/execution/dv/routes')) return r.fulfill({ contentType: 'text/html', body: '<html><body>Routes<script>setTimeout(()=>fetch("/operations/execution/api/route-summaries?x=1").then(r=>r.json()),200)</script></body></html>' });
    if (u.pathname.includes('route-summaries')) return r.fulfill({ json: { routeSummaries: routes.map((c, i) => ({ routeId: 'r' + i, routeCode: c, routeDuration: 600, companyId: COMPANY_ID, transporters: [{ transporterId: 'T' + i }] })) } });
    if (u.pathname === '/schedulingV2/home/api/v4/rosters') return rosterBody ? r.fulfill({ json: rosterBody }) : r.fulfill({ status: 500, body: '' });
    return r.fulfill({ status: 404, body: '' });
  });
  return calls;
}
const launch = () => chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });

test('Morning Count: end to end against a fake Cortex writes one counts row (dry run)', { skip: !chromium && 'playwright not installed', timeout: 60000 }, async () => {
  const b = await launch(), ctx = await b.newContext(), day = today();
  const calls = await fakeCortex(ctx, { routes: ['CX1', 'CX2', 'CX3', 'AX1'], rosterBody: roster(day) });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-'));
  const browser = new Browser({ contextFactory: async () => ctx }), sink = new Sink({ dryRun: true, dataDir });
  try {
    const r = await M.run({ browser, sink, station: ST, slot: '8:30', routeOpts: { stableMs: 1500, pollMs: 300 } });
    assert.deepStrictEqual(r.row.slice(0, 9), [day, '8:30', 'routes', 4, 5, 1, 1, 1, 1]);
    assert.match(r.row[10], /CX 3, add-ons 1/);
    assert.ok(calls.some(c => c.includes(`serviceAreaId=${STATIONS[ST].sa}`) && c.startsWith('/schedulingV2/')));
    const files = fs.readdirSync(path.join(dataDir, 'dry-run'));
    assert.strictEqual(files.length, 1);
    assert.ok(!/Person/.test(fs.readFileSync(path.join(dataDir, 'dry-run', files[0]), 'utf8')), 'no names written');
  } finally { await b.close(); }
});

test('Morning Count: roster failure still writes routes; sign-in writes a needs-attention row', { skip: !chromium && 'playwright not installed', timeout: 60000 }, async () => {
  let b = await launch(), ctx = await b.newContext(); const written = [];
  const sink = { write: async (id, ops) => { written.push(...ops); } };
  await fakeCortex(ctx, { routes: ['CX1', 'CX2'], rosterBody: null });
  try {
    const r = await M.run({ browser: new Browser({ contextFactory: async () => ctx }), sink, station: ST, slot: '8:35', routeOpts: { stableMs: 1500, pollMs: 300 } });
    assert.strictEqual(r.row[3], 2); assert.strictEqual(r.row[4], ''); assert.match(r.row[10], /roster not read/);
  } finally { await b.close(); }
  b = await launch(); ctx = await b.newContext(); written.length = 0;
  await fakeCortex(ctx, { routes: [], signIn: true });
  try {
    const r = await M.run({ browser: new Browser({ contextFactory: async () => ctx }), sink, station: ST, slot: '8:40', routeOpts: { stableMs: 1500, pollMs: 300 } });
    assert.ok(r.signIn); assert.strictEqual(written.length, 1); assert.match(written[0].row[10], /Needs attention: Cortex sign-in needed/);
  } finally { await b.close(); }
});

test('Morning Count: reductions row from Amazon messages in Slack (BRDZ accounts ignored, no names)', async () => {
  const now = Date.parse('2026-12-17T13:41:00Z'), at = m => Date.parse('2026-12-17T13:' + m + ':00Z');
  const slack = { messagesSince: async () => [
    { user: 'UAMZ1', text: 'Hi <@U123> reductions will NOT be used as flex routes today', postedMs: at('20') },
    { user: 'U0AFY7YF0N6', text: 'reductions noted', postedMs: at('25') },
    { user: 'UAMZ2', text: 'Good morning team', postedMs: at('26') }] };
  const written = [], sink = { write: async (id, ops) => written.push(...ops) };
  const r = await M.runReductions({ sink, station: 'DII5', slot: '8:40', log: () => {}, slack, now });
  assert.deepStrictEqual(r.row.slice(0, 3), ['2026-12-17', '8:40', 'reductions']);
  assert.strictEqual(r.row[9], '8:20 ET – Hi @someone reductions will NOT be used as flex routes today');
  assert.deepStrictEqual(written[0].keys, ['2026-12-17', '8:40', 'reductions']);
  const none = await M.runReductions({ sink, station: 'DII4', slot: '9:05', log: () => {}, slack: { messagesSince: async () => [] }, now });
  assert.strictEqual(none.row[9], 'No reduction notices yet');
});
