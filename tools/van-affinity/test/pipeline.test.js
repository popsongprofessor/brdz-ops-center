/* Pipeline tests with FAKE capture data (test only) + the real Dec 10 DVIC rows / snapshots / sign-out reads. Writes nothing to Sheets. */
'use strict';
const assert = require('assert');
const L = require('../pipeline/lib.js'), Fleet = require('../pipeline/build-fleet.js'), BF = require('../pipeline/build-backfill.js'), DV = require('../pipeline/build-history-dvic.js'), M = require('../pipeline/merge-history.js');
let pass = 0, fail = 0; function t(n, fn) { try { fn(); pass++; console.log('PASS - ' + n); } catch (e) { fail++; console.log('FAIL - ' + n + ' :: ' + e.message); } }
const F = __dirname + '/fixtures/';
const now = Date.parse('2026-12-10T13:00:00Z');
const fleet5 = Fleet.build('DII5', L.readGrid(F + 'signout-DII5-TODAY.read.json'), null, null, now);
const fleet4 = Fleet.build('DII4', L.readGrid(F + 'signout-DII4-TODAY.read.json'), null, null, now);
t('fleet: sign-out "Down" = grounded, "Last Resort" flagged, header row found on both sheets', () => {
  assert.ok(fleet5.some(r => r.signout_status === 'Down' && r.grounded === 'TRUE'));
  assert.ok(fleet5.some(r => r.signout_status === 'Last Resort' && r.last_resort === 'TRUE' && r.grounded === 'FALSE'));
  assert.ok(fleet4.length >= 35 && fleet4.every(r => ['EDV', 'XL', 'L', 'CDV'].includes(r.van_type)));
});
t('fleet: Cortex GROUNDED overrides an Operational sign-out row; a Cortex van not on the sheet is unavailable', () => {
  const op = fleet5.find(r => r.signout_status === 'Operational');
  const cx = { readAt: '2026-12-10T12:00:00Z', vehicles: [{ vin4: op.vin4, operationalStatus: 'GROUNDED', serviceType: 'Standard Parcel Electric - Rivian MEDIUM' }, { vin4: 'ZZ99', name: 'GHOST', operationalStatus: 'OPERATIONAL', serviceType: 'Standard Parcel - Large Van', stationCode: 'DII5' }] };
  const rows = Fleet.build('DII5', L.readGrid(F + 'signout-DII5-TODAY.read.json'), cx, null, now);
  assert.strictEqual(rows.find(r => r.vin4 === op.vin4).grounded, 'TRUE');
  const g = rows.find(r => r.vin4 === 'ZZ99'); assert.strictEqual(g.unavailable, 'TRUE'); assert.strictEqual(g.unavailable_reason, 'Not on the sign-out sheet');
});
t('fleet: VIN column (Dec 11 2026): from the Cortex capture, else the previous row, else the lookup; never when the last 4 do not match', () => {
  assert.strictEqual(L.FLEET_HEADER[13], 'vin'); assert.strictEqual(L.FLEET_HEADER[14], 'van_no'); assert.strictEqual(L.FLEET_HEADER.length, 15);
  const op = fleet5.find(r => r.signout_status === 'Operational'), good = '7FCEHEB2' + '0' + 'SN00' + op.vin4.padStart(4, '0').slice(0, 0) + '0000'; void good;
  const mkvin = l4 => '1FTBR1C80SKA' + 'X'.slice(0, 0) + '4' + l4; const vin = mkvin(op.vin4).slice(0, 13) + op.vin4; assert.strictEqual(vin.length, 17);
  const cx = { readAt: '2026-12-10T12:00:00Z', vehicles: [{ vin4: op.vin4, vin: vin, operationalStatus: 'OPERATIONAL', serviceType: 'Standard Parcel Electric - Rivian MEDIUM' }] };
  const grid = L.readGrid(F + 'signout-DII5-TODAY.read.json');
  assert.strictEqual(Fleet.build('DII5', grid, cx, null, now).find(r => r.vin4 === op.vin4).vin, vin);
  assert.strictEqual(Fleet.build('DII5', grid, null, [{ vin4: op.vin4, vin: vin, cortex_status: '', cortex_read_at: '' }], now).find(r => r.vin4 === op.vin4).vin, vin);
  assert.strictEqual(Fleet.build('DII5', grid, null, null, now, { ['DII5:' + op.vin4]: vin }).find(r => r.vin4 === op.vin4).vin, vin);
  assert.strictEqual(Fleet.build('DII5', grid, { vehicles: [{ vin4: op.vin4, vin: '1FTBR1C80SKA00000' }] }, null, now).find(r => r.vin4 === op.vin4).vin, '');
  assert.ok(!/phone/i.test(L.FLEET_HEADER.join()));
});
t('nightly DVIC -> VanHistory: real Dec 10 rows; transporter ID by name, not by route code (drivers get swapped)', () => {
  const dv = L.readGrids(F + 'dvic-rows-2026-12-10.read.json').flatMap(g => L.objects(g));
  const snaps = ['DII5', 'DII4'].map(s => JSON.parse(L.fs.readFileSync(F + 'snap-' + s + '-2026-12-10-pre.json', 'utf8')));
  const r = DV.build(dv, snaps, fleet5.concat(fleet4), []);
  assert.ok(r.rows.length > 100);
  assert.ok(r.rows.every(x => x.vin4 && x.source === 'dvic' && x.date === '2026-12-10'));
  const byRoute = {}; snaps.forEach(s => s.routes.forEach(rt => { byRoute[s.station + rt.code] = rt; }));
  r.rows.filter(x => x.transporter_id && byRoute[x.station + x.route_code]).forEach(x => {
    const rt = byRoute[x.station + x.route_code];
    if (rt.transporterIds[0] === x.transporter_id) assert.ok(L.E.normName(rt.driver).split(' ')[0] === L.E.normName(x.driver_name).split(' ')[0], x.route_code);
  });
  console.log('   ' + r.rows.length + ' rows, ' + r.rows.filter(x => x.transporter_id).length + ' with transporter ID; ' + JSON.stringify(r.miss));
});
/* FAKE backfill capture (test only) */
const day = (d, h) => Date.parse('2026-12-' + String(d).padStart(2, '0') + 'T' + String(h).padStart(2, '0') + ':30:00Z');
const v5 = fleet5.find(r => r.van_type === 'EDV'), v4 = fleet4.find(r => r.van_type === 'L');
const cap = { mode: 'backfill', vehicles: [
  { vin4: v5.vin4, name: 'x', serviceType: 'Standard Parcel Electric - Rivian MEDIUM', stationCode: '', reporterIds: {}, inspections: [
    { startDate: day(9, 15), reporterName: 'Test Driver One' }, { startDate: day(9, 16), reporterName: 'Test Driver One' },   // same day twice -> 1 row
    { startDate: day(10, 15), reporterName: 'TEST DRIVER ONE' }, { startDate: Date.parse('2026-11-01T15:00:00Z'), reporterName: 'Test Driver One' },  // old -> dropped
    { startDate: Date.parse('2026-12-09T03:30:00Z'), reporterName: 'Late Night' } ] },                                          // 10:30 PM ET Dec 8
  { vin4: v4.vin4, name: 'y', serviceType: 'Standard Parcel - Large Van', stationCode: '', reporterIds: { AFAKEID123: 2 }, inspections: [{ startDate: day(8, 17), reporterName: 'Only Reporter' }, { startDate: day(9, 17), reporterName: 'Only Reporter' }] },
  { vin4: '0000', name: 'z', serviceType: '', stationCode: '', inspections: [{ startDate: day(9, 15), reporterName: 'Nobody' }] } ] };
const drivers = [{ 'driver id': 'AFAKETID1', driver: 'Test Driver One', station: 'DII5', 'legal name (associates)': '', 'other names (for matching)': '' }];
t('backfill: one row per local day, 30-day window, today excluded, station-local dates, name -> transporter ID', () => {
  const r = BF.build(cap, fleet5.concat(fleet4), drivers, [], '2026-12-10');
  const one = r.rows.filter(x => x.driver_name.toLowerCase() === 'test driver one');
  assert.strictEqual(one.length, 1, 'Dec 9 once; Dec 10 is today; Nov 1 is outside 30 days');
  assert.strictEqual(one[0].transporter_id, 'AFAKETID1'); assert.strictEqual(one[0].station, 'DII5'); assert.strictEqual(one[0].van_type, 'EDV');
  assert.strictEqual(r.rows.find(x => x.driver_name === 'Late Night').date, '2026-12-08');
  assert.strictEqual(r.skipped.noStation, 1);
});
t('backfill: single reporter + single reporterId on a van -> that transporter ID', () => {
  const r = BF.build(cap, fleet5.concat(fleet4), drivers, [], '2026-12-10');
  const o = r.rows.filter(x => x.driver_name === 'Only Reporter');
  assert.strictEqual(o.length, 2); assert.ok(o.every(x => x.transporter_id === 'AFAKEID123'));
});
t('merge: dvic replaces backfill for the same key; rows older than 35 days dropped; today+future dropped', () => {
  const b = { date: '2026-12-09', station: 'DII5', transporter_id: 'T1', driver_name: 'A', vin4: '1111', source: 'backfill' };
  const d = Object.assign({}, b, { source: 'dvic', route_code: 'CX1' });
  const old = Object.assign({}, b, { date: '2026-10-01' });
  const out = M.merge([b, old], [d], '2026-12-10', 35);
  assert.strictEqual(out.length, 1); assert.strictEqual(out[0].source, 'dvic'); assert.strictEqual(out[0].route_code, 'CX1');
});
t('capture scripts parse and refuse nothing silently', () => {
  ['capture-fleet-backfill.console.js', 'capture-fleet-status.console.js'].forEach(f => { const s = L.fs.readFileSync(__dirname + '/../pipeline/' + f, 'utf8'); new Function(s); assert.ok(!/__MODE__|__FILE__/.test(s)); assert.ok(/GAP_MS = 1500/.test(s)); assert.ok(!/method:\s*'(POST|PUT|DELETE)'/i.test(s)); });
});
t('driver<->route never from the sign-out sheet: changing the DA NAME column leaves the Fleet rows unchanged, and driverOnSheet is not read', () => {
  ['DII5', 'DII4'].forEach(st => {
    const g = L.readGrid(__dirname + '/fixtures/signout-' + st + '-TODAY.read.json');
    const hi = g.findIndex(r => r.some(c => String(c).trim().toUpperCase() === 'VAN NAME'));
    const di = g[hi].findIndex(c => String(c).trim().toUpperCase() === 'DA NAME');
    const g2 = g.map((r, i) => i > hi ? r.map((c, k) => k === di ? 'SOMEONE ELSE' : c) : r);
    const a = Fleet.build(st, g, null, null, 0), b = Fleet.build(st, g2, null, null, 0);
    assert.deepStrictEqual(b, a);
    assert.ok(L.signoutVans(g, st).every(v => !('driverOnSheet' in v)));
    assert.ok(!L.FLEET_HEADER.some(h => /driver/i.test(h)));
  });
});
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
