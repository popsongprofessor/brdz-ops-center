'use strict';
// Night-before roster + PaceHistory: fake Cortex Scheduling (made-up people) in a real Chromium, Grok's compile rules.
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }
const { Browser } = require('../src/browser');
const R = require('../src/jobs/roster'), P = require('../src/jobs/pace-history');
const { STATIONS, SHEETS } = require('../src/config');
const NL = require(path.join(__dirname, '..', '..', 'tools', 'night-roster', 'pipeline', 'lib.js'));

const ST = 'DII5', SA = STATIONS[ST].sa, DAY = '2026-12-18', PREV = NL.addDays(DAY, -7);
const EDV = 'Standard Parcel Electric - Rivian MEDIUM', GAS = 'Standard Parcel - Large Van';
function rosterFor(from) {
  const p = (id, name, shifts, res) => ({ driverPersonId: id, driverName: name, serviceAreaId: SA, driverEmail: 'secret@x.com', driverPhoneNumber: '5551234',
    qualifications: ['EDV'], shiftAssignmentsMap: shifts, reservationsMap: res });
  const sh = n => [{ shiftName: n, mappingStatus: 'ACTIVE' }];
  if (from === PREV) return { data: [p('P1', 'Ana Able', { [NL.addDays(DAY, -2)]: sh('Call Out') }, { [NL.addDays(DAY, -3)]: [{ serviceTypeName: EDV, durationInMinutes: 600 }] })] };
  return { data: [p('P1', 'Ana Able', { [DAY]: sh('Driver 10:20 AM') }, {}), p('P2', 'Ben Bold', { [DAY]: sh('BUD 9:50 AM') }, {}),
    p('P3', 'Cal Calm', { [DAY]: sh('Lead DA 9:30 AM') }, {}), p('P4', 'Dee Dash', { [DAY]: sh('Call Out') }, {})] };
}
let offered = { edv: 20, gas: 12 };
async function fakeScheduling(ctx, { signIn } = {}) {
  await ctx.route('https://logistics.amazon.com/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/ap/')) return r.fulfill({ contentType: 'text/html', body: 'Sign in' });
    if (signIn) return r.fulfill({ contentType: 'text/html', body: '<script>location.replace("/ap/signin")</script>' });
    if (u.pathname === '/scheduling/calendar-view/week') {
      const d = u.searchParams.get('date'), from = d === DAY ? DAY : PREV;
      return r.fulfill({ contentType: 'text/html', body: `<html><body>Calendar<script>setTimeout(()=>{fetch("/schedulingV2/home/api/v4/rosters?fromDate=${from}&serviceAreaId=${u.searchParams.get('serviceAreaId')}&toDate=${NL.addDays(from, 6)}");fetch("/schedulingV2/home/api/v2/work-buckets?fromDate=${from}&toDate=${NL.addDays(from, 6)}")},200)</script></body></html>` });
    }
    if (u.pathname.endsWith('/rosters')) return r.fulfill({ json: rosterFor(u.searchParams.get('fromDate')) });
    if (u.pathname.endsWith('/work-buckets')) { const from = u.searchParams.get('fromDate'); return r.fulfill({ json: { data: from === DAY ? { [DAY]: [
      { serviceTypeName: EDV, requiredPosition: 'DRIVER', startTimeInMinutes: 620, offeredQuantity: offered.edv, assignedQuantity: 0, primary: true },
      { serviceTypeName: GAS, requiredPosition: 'DRIVER', startTimeInMinutes: 620, offeredQuantity: offered.gas, assignedQuantity: 0, primary: true }] } : {} } }); }
    return r.fulfill({ status: 404, body: '' });
  });
}
const launch = () => chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });

test('Roster: tomorrow\'s RosterInputs row in Grok\'s format; unchanged count = no write; Amazon rerun = rewrite', { skip: !chromium && 'playwright not installed', timeout: 120000 }, async () => {
  const b = await launch(), ctx = await b.newContext(); await fakeScheduling(ctx);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-')), written = [];
  const sink = { read: async (id, tab) => { if (tab === 'PaceHistory') return [['date', 'station', 'transporter_id', 'driver_name', 'route_code', 'service_type', 'vehicle_group', 'behind_min'], [NL.addDays(DAY, -4), ST, 'P1', 'Ana Able', 'CX1', EDV, 'EDV', '-6']]; throw new Error('not allowed'); },
    write: async (id, ops) => { assert.strictEqual(id, SHEETS.lateRts); written.push(...ops); } };
  const opts = { browser: new Browser({ contextFactory: async () => ctx }), sink, station: ST, dataDir, day: DAY, pollMs: 300, budgetMs: 20000 };
  try {
    let r = await R.run(opts);
    assert.ok(r.row, JSON.stringify(r));
    const op = written[0]; assert.strictEqual(op.tab, 'RosterInputs'); assert.deepStrictEqual(op.keys, [ST, DAY]);
    assert.deepStrictEqual(op.row.slice(0, 2), [ST, op.row[1]]); assert.strictEqual(op.row[2], DAY); assert.strictEqual(op.row[4], 'ok'); assert.strictEqual(op.row.length, 10);
    const inp = JSON.parse(op.row.slice(6, 6 + +op.row[5]).join(''));
    assert.deepStrictEqual(inp.drivers.map(d => d.name + ':' + d.block), ['Ana Able:Driver', 'Ben Bold:BUD', 'Cal Calm:LD']);
    assert.deepStrictEqual(inp.notScheduled.callOut, ['Dee Dash']);
    assert.strictEqual(inp.counts.edv, 20); assert.strictEqual(inp.counts.gas, 12);
    const ana = inp.drivers[0]; assert.strictEqual(ana.co7.length, 1); assert.deepStrictEqual(ana.pace.EDV, { avg: -6, n: 1 });
    assert.ok(!/secret@x|5551234/.test(JSON.stringify(op.row)), 'no emails or phones');
    assert.deepStrictEqual(inp.drivers.map(d => d.tid), ['P1', 'P2', 'P3']);
    r = await R.run(opts); assert.ok(r.unchanged); assert.strictEqual(written.length, 1);
    offered = { edv: 22, gas: 12 };
    r = await R.run(opts); assert.ok(r.changed); assert.strictEqual(written.length, 2);
    assert.strictEqual(JSON.parse(written[1].row.slice(6, 6 + +written[1].row[5]).join('')).counts.edv, 22);
  } finally { await b.close(); }
});

test('Roster: Cortex sign-in page = sign-in needed, nothing written', { skip: !chromium && 'playwright not installed', timeout: 60000 }, async () => {
  const b = await launch(), ctx = await b.newContext(); await fakeScheduling(ctx, { signIn: true });
  const written = [], sink = { read: async () => [], write: async (id, ops) => written.push(...ops) };
  try {
    const r = await R.run({ browser: new Browser({ contextFactory: async () => ctx }), sink, station: ST, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'c-')), day: DAY, pollMs: 300, budgetMs: 10000 });
    assert.ok(r.signIn); assert.strictEqual(written.length, 0);
  } finally { await b.close(); }
});

test('PaceHistory: Grok\'s rules from Snapshots via the sink (one-driver finished live routes, EDV/Gas groups)', async () => {
  const d = NL.addDays(NL.dayIn(Date.now(), 'America/Detroit'), -2);
  const snap = { station: ST, stationDate: d, routes: [
    { code: 'CX1', driver: 'Ana Able', transporterIds: ['T1'], svc: EDV, live: { finished: true, behindMin: -12 } },
    { code: 'CX2', driver: 'Two People', transporterIds: ['T2', 'T3'], svc: GAS, live: { finished: true, behindMin: 5 } },
    { code: 'CX3', driver: 'Not Done', transporterIds: ['T4'], svc: GAS, live: { finished: false, behindMin: 50 } },
    { code: 'CX4', driver: 'Gus Gas', transporterIds: ['T5'], svc: GAS, live: { finished: true, behindMin: 8 } }] };
  const rows = [['station', 'date', 'mode', 'pulledAt', 'status', 'parts', 'json1'], [ST, d, 'live', 'x', 'ok', '1', JSON.stringify(snap)], [ST, d, 'pre', 'x', 'ok', '1', JSON.stringify(snap)]];
  const written = [], sink = { read: async (id, tab) => { if (tab === 'Snapshots') return rows; throw new Error('not allowed'); }, write: async (id, ops) => written.push(...ops) };
  const r = await P.run({ sink, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'c-')) });
  assert.strictEqual(r.rows, 2);
  const v = written[0].values; assert.strictEqual(written[0].tab, 'PaceHistory'); assert.strictEqual(v[0][7], 'behind_min');
  assert.deepStrictEqual(v.slice(1).map(x => x[4] + ':' + x[6] + ':' + x[7]), ['CX1:EDV:-12', 'CX4:Gas:8']);
});
