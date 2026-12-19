'use strict';
// Van Affinity morning Fleet rebuild: Grok's build-fleet rules on made-up sign-out sheets, then end to end with a fake Cortex Fleet.
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }
const { Browser } = require('../src/browser');
const V = require('../src/jobs/van-affinity');
const { SHEETS } = require('../src/config');

const VIN = n => 'TESTVIN000000' + String(n).padStart(4, '0');
// DII4 layout: title row, header on row 2. DII5 layout: two title rows and an RTS GOAL column. DA NAME is filled to prove it's never read.
const signout = {
  DII4: [['DII4 Sign-Out'], ['VAN #', 'DA NAME', 'VAN NAME', 'LAST FOUR OF VIN', 'VAN SIZE', 'OPERATIONAL STATUS'],
    ['1', 'Secret Person', 'Rivian 01', '0001', 'EDV', ''], ['2', 'Secret Person', 'XL 02', '0002', 'XL', 'Down'], ['3', '', 'L 03', '0003', 'L', 'DII5']],
  DII5: [['DII5'], [''], ['VAN #', 'DA NAME', 'WAVE TIME', 'RTS GOAL', 'VAN NAME', 'LAST FOUR OF VIN', 'VAN SIZE', 'OPERATIONAL STATUS'],
    ['1', 'Secret Person', '10:20', '7', 'Rivian 11', '0011', 'EDV', 'Last Resort'], ['2', 'Secret Person', '10:20', '7', 'Rivian 12', '0012', 'EDV', '']]
};
const vehicles = { data: { vehicles: [
  { vin: VIN(1), dspVehicleId: 'Rivian 01', serviceType: 'EDV', operationalStatus: 'GROUNDED', serviceStation: {}, stationCode: 'DII4' },
  { vin: VIN(2), dspVehicleId: 'XL 02', serviceType: 'XL', operationalStatus: 'OPERATIONAL', stationCode: 'DII4' },
  { vin: VIN(11), dspVehicleId: 'Rivian 11', serviceType: 'EDV', operationalStatus: 'OPERATIONAL', stationCode: 'DII5' },
  { vin: VIN(12), dspVehicleId: 'Rivian 12', serviceType: 'EDV', operationalStatus: 'OPERATIONAL', stationCode: 'DII5' },
  { vin: VIN(99), dspVehicleId: 'Stray 99', serviceType: 'EDV', operationalStatus: 'OPERATIONAL', stationCode: 'DII5' }] } };
const cap = { readAt: '2026-12-17T12:45:00.000Z', vehicles: vehicles.data.vehicles.map(V.slim) };
const col = (rows, k) => { const i = require(path.join(require('../src/config').VAN_AFFINITY, 'pipeline', 'lib.js')).FLEET_HEADER.indexOf(k); return rows.map(r => r[i]); };

test('Van Affinity: Fleet rows follow Grok\'s rules (grounded, Down, Last Resort, on loan, not on sign-out)', () => {
  const a = V.assemble({ signout, cortex: cap, prevFleet: [], prevStatus: [], now: Date.parse('2026-12-17T12:46:00Z'), day: '2026-12-17' });
  assert.deepStrictEqual(col(a.fleet, 'van_name'), ['Rivian 11', 'Rivian 12', 'Stray 99', 'Rivian 01', 'XL 02', 'L 03']);
  assert.deepStrictEqual(col(a.fleet, 'grounded'), ['FALSE', 'FALSE', 'FALSE', 'TRUE', 'TRUE', 'FALSE']);
  assert.deepStrictEqual(col(a.fleet, 'last_resort'), ['TRUE', 'FALSE', 'FALSE', 'FALSE', 'FALSE', 'FALSE']);
  assert.deepStrictEqual(col(a.fleet, 'unavailable_reason'), ['', '', 'Not on the sign-out sheet', '', '', 'On loan to DII5']);
  assert.ok(!/Secret Person/.test(JSON.stringify(a)), 'DA NAME never copied');
  assert.deepStrictEqual(a.status.map(r => r.slice(0, 2)), [['DII5', '2026-12-17'], ['DII4', '2026-12-17']]);
  assert.strictEqual(a.status[0][9], cap.readAt);
});

test('Van Affinity: without a Cortex read, keeps yesterday\'s Cortex status from the previous Fleet', () => {
  const first = V.assemble({ signout, cortex: cap, prevFleet: [], prevStatus: [], now: Date.parse('2026-12-17T12:46:00Z'), day: '2026-12-17' });
  const H = require(path.join(require('../src/config').VAN_AFFINITY, 'pipeline', 'lib.js')).FLEET_HEADER;
  const b = V.assemble({ signout, cortex: null, prevFleet: [H].concat(first.fleet), prevStatus: [V.STATUS_HEAD].concat(first.status), now: Date.parse('2026-12-18T12:46:00Z'), day: '2026-12-18' });
  assert.strictEqual(col(b.fleet, 'grounded')[col(b.fleet, 'van_name').indexOf('Rivian 01')], 'TRUE');   // GROUNDED kept from prev
  assert.match(b.status[0][10], /no Cortex Fleet read/);
  assert.strictEqual(b.status[1][9], cap.readAt);
});

test('Van Affinity: end to end with a fake Cortex Fleet (dry run ops)', { skip: !chromium && 'playwright not installed', timeout: 60000 }, async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] }), ctx = await b.newContext();
  const calls = [];
  await ctx.route('https://logistics.amazon.com/**', r => {
    const u = new URL(r.request().url()); calls.push(u.pathname);
    if (u.pathname === '/fleet-management') return r.fulfill({ contentType: 'text/html', body: '<html><body>Fleet</body></html>' });
    if (u.pathname === '/fleet-management/api/vehicles') return r.fulfill({ json: vehicles });
    return r.fulfill({ status: 404, body: '' });
  });
  const written = [], reads = [];
  const sink = { read: async (id, tab) => { reads.push(tab); if (id === SHEETS.signout.DII5) return signout.DII5; if (id === SHEETS.signout.DII4) return signout.DII4; throw new Error('not allowed'); },
    write: async (id, ops) => { assert.strictEqual(id, SHEETS.vanAffinity); written.push(...ops); } };
  try {
    const r = await V.run({ browser: new Browser({ contextFactory: async () => ctx }), sink });
    assert.ok(r.cortexOk); assert.strictEqual(r.fleetRows, 6);
    assert.deepStrictEqual(written.map(o => o.op + ':' + o.tab), ['replaceRows:Fleet', 'upsertRow:Status', 'upsertRow:Status']);
    assert.deepStrictEqual(calls.filter(p => p.startsWith('/fleet-management/api')), ['/fleet-management/api/vehicles']);  // one GET, nothing else
  } finally { await b.close(); }
});
