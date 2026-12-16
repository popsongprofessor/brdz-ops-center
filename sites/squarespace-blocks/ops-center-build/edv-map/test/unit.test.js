// Unit tests for pipeline/edv-snapshot.js and pipeline/read_miles.py. EXAMPLE DATA ONLY.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const E = require('../pipeline/edv-snapshot.js');
const { make } = require('./sample/make-sample.js');
const results = [];
function t(name, fn) { try { fn(); results.push({ name, ok: true }); console.log('PASS - ' + name); } catch (e) { results.push({ name, ok: false }); console.log('FAIL - ' + name + ' :: ' + e.message); } }
const ST = { lo: 40, avg: 70, hi: 110 }, NOW = Date.parse('2026-12-07T14:00:00Z');
const fo = (name, dte, soc, chg, hoursAgo = 0.2) => ({ name, dte: String(dte), soc: soc + '%', charging: chg, lastContact: new Date(NOW - hoursAgo * 3600000).toISOString() });

t('safe miles = floor((DTE-15)/1.1): 155 -> 127', () => { assert.strictEqual(E.safeMiles(155), 127); assert.strictEqual(E.safeMiles(59), 40); });
t('charging labels', () => {
  assert.strictEqual(E.chargingLabel('Charging'), 'charging'); assert.strictEqual(E.chargingLabel('Charging Complete'), '');
  assert.strictEqual(E.chargingLabel('Stopped by User'), 'charging stopped'); assert.strictEqual(E.chargingLabel('Waiting on Charger'), 'not charging');
});
t('no-route days: Jul 4, Thanksgiving, Dec 25, Dec 26, Jan 1 only', () => {
  ['2026-07-04', '2026-11-26', '2027-11-25', '2026-12-25', '2026-12-26', '2027-01-01'].forEach(d => assert.ok(E.noRouteDay(d), d));
  ['2026-12-06', '2026-12-07', '2026-11-27', '2026-12-24', '2026-12-31'].forEach(d => assert.strictEqual(E.noRouteDay(d), '', d));
});
t('route codes normalized; TX, gas and one-source routes left off', () => {
  const r = E.buildRoutes(
    [{ code: 'Route CX013', miles: 50, svc: 'Standard Parcel Electric - Rivian MEDIUM' }, { code: 'CX14', miles: 60, svc: 'Standard Parcel - Large Van' },
     { code: 'TX1', miles: 9, svc: 'x Electric' }, { code: 'CX15', miles: '71', svc: 'Nursery Route Level 2 - Electric Vehicle' }, { code: 'CX16', miles: 80, svc: 'Electric' }],
    [{ code: 'CX13', svc: 'Standard Parcel Electric - Rivian MEDIUM', lat: 41.6, lng: -86 }, { code: 'CX15', svc: 'Nursery Route Level 2 - Electric Vehicle', lat: 41.7, lng: -86.1 },
     { code: 'CX17', svc: 'Electric', lat: 41, lng: -86 }, { code: 'CX14', svc: 'Standard Parcel - Large Van', lat: 1, lng: 1 }]);
  assert.deepStrictEqual(r.routes.map(x => x.code + ':' + x.miles), ['CX13:50', 'CX15:71']);
  assert.deepStrictEqual(r.mismatches, { fileOnly: ['CX16'], cortexOnly: ['CX17'] });
});
t('stats + long routes are every EDV of 100+ planned miles (not top 5)', () => {
  const routes = [10, 50, 30, 90, 70, 20, 60, 100, 101, 99, 140, 100].map((m, i) => ({ code: 'CX' + i, miles: m }));
  assert.deepStrictEqual(E.stats(routes), { n: 12, lo: 10, hi: 140, avg: 73 });
  assert.deepStrictEqual(E.longRoutes(routes).map(r => r.code + ':' + r.miles), ['CX10:140', 'CX8:101', 'CX11:100', 'CX7:100']);
  assert.deepStrictEqual(E.longRoutes([{ code: 'CX1', miles: 99 }]), []);
});
t('charge flags: red (safe<lo), red (SoC<25), orange, yellow, ok, no reading (blank, "-", >12h)', () => {
  const fl = [fo('100001', 50, 40, 'Charging'), fo('100002', 120, 24, 'Charging Complete'), fo('100003', 80, 50, 'Ready to Charge'),
              fo('100004', 120, 70, 'Stopped by User'), fo('100005', 140, 90, 'Charging Complete'), fo('100006', '', 50, 'x'),
              fo('100007', '-', 50, 'x'), fo('100008', 150, 95, 'Charging Complete', 13)];
  const vehicles = fl.map((f, i) => ({ name: 'VAN' + (i + 1), vin6: f.name, status: 'ACTIVE' }));
  const signout = fl.map((f, i) => ({ vanName: 'VAN' + (i + 1), last4: f.name.slice(-4) }));
  const c = E.chargeCheck('DII5', ST, { fleetos: fl, vehicles, signout }, NOW);
  const by = Object.fromEntries(c.vans.map(v => [v.name, v.flag]));
  assert.deepStrictEqual(by, { VAN1: 'red', VAN2: 'red', VAN3: 'orange', VAN4: 'yellow', VAN5: 'ok', VAN6: 'noreading', VAN7: 'noreading', VAN8: 'noreading' });
  assert.deepStrictEqual(c.counts, { ok: 1, yellow: 1, orange: 1, red: 2, noreading: 3 });
  assert.strictEqual(c.charged, 1); assert.strictEqual(c.uncharged, 2); assert.strictEqual(c.partly, 2);
  assert.strictEqual(c.vans[0].name, 'VAN1', 'sorted: red first, lowest DTE first');
});
t('matching: Cortex name by VIN, sign-out fallback, "??" placeholder -> "van ending 1234", other-station vans ignored', () => {
  const fl = [fo('123456', 150, 90, 'Charging Complete'), fo('221234', 150, 90, 'Charging Complete'), fo('330011', 150, 90, 'Charging Complete'), fo('777777', 150, 90, 'Charging Complete')];
  const vehicles = [{ name: 'CHIPS', vin6: '123456', status: 'ACTIVE' }];
  const signout = [{ vanName: 'CHIPS', last4: '3456' }, { vanName: 'SUSHI', last4: 1234 }, { vanName: '??', last4: '11.0' }];
  const m = E.matchVans('DII4', fl, vehicles, signout);
  assert.deepStrictEqual(m.vans.map(v => [v.name, v.last4, v.by]), [['CHIPS', '3456', 'cortex'], ['SUSHI', '1234', 'signout'], ['van ending 0011', '0011', 'none']]);
});
t('matching: Cortex station field decides membership when present', () => {
  const fl = [fo('123456', 150, 90, 'x'), fo('654321', 150, 90, 'x')];
  const vehicles = [{ name: 'A', vin6: '123456', station: 'DII5' }, { name: 'B', vin6: '654321', station: 'DII4' }];
  assert.deepStrictEqual(E.matchVans('DII5', fl, vehicles, []).vans.map(v => v.name), ['A']);
});
t('matching: unique last-4 still attaches a Cortex name when last-6 prefixes differ; a shared last-4 does not', () => {
  const fl = [fo('643940', 150, 90, 'x'), fo('640175', 150, 90, 'x')];
  const vehicles = [
    { name: 'VANGOGH', vin6: '033940', status: 'ACTIVE' },
    { name: 'SNOOPY', vin6: '030175', status: 'ACTIVE' },
    { name: 'VANGETA', vin6: 'A60175', status: 'MAINTENANCE' }
  ];
  const signout = [{ vanName: 'VANGOGH', last4: '3940' }, { vanName: 'SNOOPY', last4: '0175' }];
  const m = E.matchVans('DII5', fl, vehicles, signout);
  assert.deepStrictEqual(m.vans.map(v => [v.name, v.last4, v.by, v.status]), [
    ['VANGOGH', '3940', 'cortex', 'ACTIVE'],
    ['SNOOPY', '0175', 'signout', '']
  ]);
});
t('fix-fleetos-rows: drop pinned DTE+SoC fragments; keep 53 complete rows; do not pair 155100 as a VIN', () => {
  const { fix } = require('../pipeline/fix-fleetos-rows.js');
  const pin = Array.from({ length: 3 }, (_, i) => ({ name: i === 0 ? '155100' : '711989', vin6: '', dte: null, soc: null, charging: null, lastContact: null }));
  const data = [
    { name: '616707', vin6: '', dte: '155 mi', soc: '100%', charging: 'Charging Complete', lastContact: 'Dec 7, 2026 7:58 AM' },
    { name: '640166', vin6: '', dte: '119 mi', soc: '89%', charging: 'Charging', lastContact: 'Dec 7, 2026 7:00 AM' },
    { name: '643946', vin6: '', dte: '71 mi', soc: '89%', charging: 'Ready to Charge', lastContact: 'Dec 7, 2026 6:00 AM' }
  ];
  // first pin name 155100 == first data dte+soc; second 711989 ends with 11989
  pin[1].name = '711989'; data[1].dte = '119 mi'; data[1].soc = '89%';
  const out = fix({ readAt: '2026-12-07T13:10:39.623Z', showing: null, rows: pin.concat(data) });
  assert.strictEqual(out.rows.length, 3);
  assert.deepStrictEqual(out.rows.map(r => r.name), ['616707', '640166', '643946']);
  assert.deepStrictEqual(out.rows.map(r => r.vin6), ['616707', '640166', '643946']);
  assert.strictEqual(out.meta.usedPairing, false);
  assert.strictEqual(out.meta.droppedPinnedNamesAsDteSoc, 2); // 155100 and 711989
  assert.ok(out.rows.every(r => r.dte && r.soc && r.lastContact));
});
t('fix-fleetos-rows: pair by index only when the complete row has no VIN-like name and the pin name is not DTE+SoC', () => {
  const { fix } = require('../pipeline/fix-fleetos-rows.js');
  const rows = [
    { name: '033946', vin6: '', dte: null, soc: null, charging: null, lastContact: null },
    { name: '', vin6: '', dte: '155 mi', soc: '100%', charging: 'Charging Complete', lastContact: 'Dec 7, 2026 7:58 AM' }
  ];
  const out = fix({ rows });
  assert.strictEqual(out.meta.usedPairing, true);
  assert.strictEqual(out.rows.length, 1);
  assert.strictEqual(out.rows[0].name, '033946');
  assert.strictEqual(out.rows[0].vin6, '033946');
  assert.strictEqual(out.rows[0].dte, '155 mi');
});
t('charge unavailable when FleetOS not read, or station vans unknown', () => {
  assert.strictEqual(E.chargeCheck('DII5', ST, { unavailable: 'sign-in page' }, NOW).status, 'unavailable');
  assert.strictEqual(E.chargeCheck('DII5', ST, { fleetos: [fo('123456', 1, 1, 'x')], vehicles: [], signout: [] }, NOW).status, 'unavailable');
});
t('recommendations: every 100+ mi route, best range first, each van once; maintenance/red/no-reading not suggested; shortfall is explicit', () => {
  const charge = { status: 'ok', vans: [
    { name: 'BIG', last4: '0001', safe: 130, flag: 'ok', cortexStatus: 'ACTIVE' },
    { name: 'SHOP', last4: '0002', safe: 140, flag: 'ok', cortexStatus: 'MAINTENANCE', inMaintenance: true },
    { name: 'MID', last4: '0003', safe: 112, flag: 'ok', cortexStatus: 'ACTIVE' },
    { name: 'LOW', last4: '0004', safe: 100, flag: 'yellow', cortexStatus: '' },
    { name: 'NONE', last4: '0005', safe: null, flag: 'noreading' },
    { name: 'RED', last4: '0006', safe: 135, flag: 'red' }] };
  const r = E.recommend([{ code: 'CX1', miles: 120 }, { code: 'CX2', miles: 110 }, { code: 'CX3', miles: 105 }, { code: 'CX4', miles: 100 }], charge);
  assert.deepStrictEqual(r.picks.map(p => p.code + ':' + (p.van ? p.van.name + '/' + p.van.last4 + '+' + p.margin : 'none')),
    ['CX1:BIG/0001+10', 'CX2:MID/0003+2', 'CX3:none', 'CX4:LOW/0004+0']);
  assert.ok(r.picks.every(p => !p.van || p.van.name !== 'SHOP'), 'maintenance van is never recommended');
  assert.strictEqual(r.long, 4); assert.strictEqual(r.covered, 3); assert.strictEqual(r.uncovered, 1);
  assert.ok(/enough range/.test(r.picks[2].note));
  const out = E.recommend([{ code: 'CX9', miles: 100 }, { code: 'CX8', miles: 100 }], { status: 'ok', vans: [
    { name: 'ONLY', last4: '1111', safe: 130, flag: 'ok', cortexStatus: 'ACTIVE' }] });
  assert.strictEqual(out.uncovered, 1);
  assert.ok(/already suggested for longer routes/.test(out.picks[1].note));
});
t('maintenance vans stay in the charge counts and are flagged inMaintenance', () => {
  const fl = [ { name: '111111', dte: '155', soc: '98%', charging: 'Charging Complete', lastContact: new Date(NOW).toISOString() } ];
  const vehicles = [{ name: 'SHOP', vin6: '111111', status: 'MAINTENANCE' }];
  const signout = [{ vanName: 'SHOP', last4: '1111' }];
  const c = E.chargeCheck('DII5', ST, { fleetos: fl, vehicles, signout }, NOW);
  assert.strictEqual(c.counts.ok, 1); assert.strictEqual(c.maintenance, 1);
  assert.strictEqual(c.vans[0].inMaintenance, true); assert.strictEqual(c.charged, 1);
});
t('build: failures put nothing in the portal (missing miles / no Cortex / no overlap / no-route day)', () => {
  const base = { station: 'DII5', date: '2026-12-07', miles: { rows: [{ code: 'CX1', miles: 50, svc: 'Electric' }] }, cortex: { routes: [{ code: 'CX1', svc: 'Electric', lat: 41, lng: -86 }] } };
  assert.strictEqual(E.build(Object.assign({}, base, { miles: { rows: [] } })).ok, false);
  assert.strictEqual(E.build(Object.assign({}, base, { cortex: { routes: [] } })).ok, false);
  assert.strictEqual(E.build(Object.assign({}, base, { cortex: { routes: [{ code: 'CX9', svc: 'Electric', lat: 1, lng: 1 }] } })).ok, false);
  assert.strictEqual(E.build(Object.assign({}, base, { date: '2026-12-25' })).ok, false);
  const ok = E.build(Object.assign({}, base, { charge: { unavailable: 'Rivian FleetOS needs a sign-in' } }));
  assert.ok(ok.ok); assert.strictEqual(ok.snapshot.charge.status, 'unavailable', 'FleetOS-only failure still builds the map');
});
t('privacy: snapshot has no full VIN, vin6, driver fields or van GPS; passes the Apps Script forbidden-field check', () => {
  for (const st of ['DII5', 'DII4']) {
    const s = make(st, '2026-12-07').snapshot, j = JSON.stringify(s);
    assert.ok(!/"(vin|vin6|transporterId|driverName|firstName|lastName|latitude|longitude)"\s*:/i.test(j));
    assert.ok(!/\b\d{6}\b/.test(JSON.stringify(s.charge.vans)), 'no 6-digit VIN tails in van records');
    s.charge.vans.forEach(v => assert.strictEqual(v.last4.length, 4));
    assert.ok(j.length < 48000, 'fits the 48k cell limit: ' + j.length);
  }
});
t('example snapshots are labeled example', () => { assert.strictEqual(make('DII4', '2026-12-07').snapshot.example, true); });
t('revision rule: newer miles file triggers a re-run', () => {
  const cur = { miles: { postedAt: '2026-12-07T13:00:00Z', fileId: 'F1' } };
  assert.ok(E.isNewerFile(cur, { postedAt: '2026-12-07T14:41:00Z', fileId: 'F2' }));
  assert.ok(!E.isNewerFile(cur, { postedAt: '2026-12-07T13:00:00Z', fileId: 'F1' }));
  assert.ok(E.isNewerFile(null, { postedAt: 'x' }));
});

// ---- read_miles.py against generated EXAMPLE workbooks
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edv-miles-'));
cp.execFileSync('python3', ['-c', `
import openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = '12.07 Routes'
ws.append(['EXAMPLE DATA - BRDZ Sendout']); ws.append([])
ws.append(['Route Code', 'Assigned DA', 'Miles Driven', 'Service Type'])
ws.append(['CX301', 'SAMPLE PERSON ONE', 101.5, 'Standard Parcel Electric - Rivian MEDIUM'])
ws.append(['CX302', 'SAMPLE PERSON TWO', 44, 'Standard Parcel - Large Van'])
ws.append([None, None, None, None])
wb.save('${dir}/d5.xlsx')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'BRDZ'
ws.append(['Route CX', 'Assigned DA', 'Service Type', 'Planned Miles'])
ws.append(['CX151', 'SAMPLE PERSON THREE', 'Nursery Route Level 2 - Electric Vehicle', 66])
wb.save('${dir}/d4.xlsx')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'BRDZ'; ws.append(['Route CX', 'Service Type', 'Planned Miles']); ws.append(['CX1', 'Electric', None]); wb.save('${dir}/empty.xlsx')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'BRDZ'
ws.append(['DSP', 'Route TX', 'Assigned DA', 'Service Type', 'Planned Miles'])
ws.append(['BRDZ', 'TX76', 'SAMPLE PERSON FOUR', 'Standard Parcel - Large Van', None])
wb.save('${dir}/d4-tx.xlsx')
`]);
function rm(args) { try { return { code: 0, out: JSON.parse(cp.execFileSync('python3', [path.join(__dirname, '../pipeline/read_miles.py')].concat(args)).toString()) }; } catch (e) { return { code: e.status, out: JSON.parse(e.stdout.toString()) }; } }
t('read_miles: DII5 sendout (header on row 3), never outputs Assigned DA', () => {
  const r = rm(['DII5', dir + '/d5.xlsx', '2026-12-07']);
  assert.strictEqual(r.code, 0); assert.deepStrictEqual(r.out.rows.map(x => x.code + ':' + x.miles), ['CX301:101.5', 'CX302:44']);
  assert.ok(!/SAMPLE PERSON/.test(JSON.stringify(r.out)));
});
t('read_miles: DII4 wave sheet', () => { const r = rm(['DII4', dir + '/d4.xlsx', '2026-12-07']); assert.strictEqual(r.code, 0); assert.strictEqual(r.out.rows[0].miles, 66); assert.ok(!/SAMPLE PERSON/.test(JSON.stringify(r.out))); });
t('read_miles: wrong sheet -> exit 2 with reason', () => {
  assert.strictEqual(rm(['DII5', dir + '/d4.xlsx', '2026-12-07']).code, 2);
});
t('read_miles: DII4 CX sheet with empty Planned Miles is notYet, not a failure', () => {
  const e = rm(['DII4', dir + '/empty.xlsx', '2026-12-07']);
  assert.strictEqual(e.code, 0); assert.strictEqual(e.out.ok, false); assert.strictEqual(e.out.notYet, true);
  assert.ok(/no EDV routes with miles yet/i.test(e.out.reason));
});
t('read_miles: DII4 Cycle 0 TX-only sheet is notYet, never outputs Assigned DA', () => {
  const e = rm(['DII4', dir + '/d4-tx.xlsx', '2026-12-07']);
  assert.strictEqual(e.code, 0); assert.strictEqual(e.out.notYet, true);
  assert.ok(!/SAMPLE PERSON/.test(JSON.stringify(e.out)));
});
t('read_miles: DII4 picks the newest wave sheet that has EDV miles, skipping a later TX-only file', () => {
  const fsSync = require('fs');
  const tx = dir + '/d4-tx.xlsx', cx = dir + '/d4.xlsx';
  const t0 = Date.now() / 1000;
  fsSync.utimesSync(cx, t0, t0);
  fsSync.utimesSync(tx, t0 + 60, t0 + 60); // same name pattern, posted later, no miles
  const r = rm(['DII4', tx, cx, '2026-12-07']);
  assert.strictEqual(r.code, 0); assert.strictEqual(r.out.ok, true);
  assert.strictEqual(r.out.rows[0].miles, 66);
  assert.ok(r.out.file.endsWith('d4.xlsx'), r.out.file);
  assert.ok(!/SAMPLE PERSON/.test(JSON.stringify(r.out)));
});
fs.rmSync(dir, { recursive: true, force: true });
const fails = results.filter(r => !r.ok).length;
console.log(`\n${results.length - fails}/${results.length} unit tests passed`);
fs.writeFileSync(path.join(__dirname, 'unit-results.json'), JSON.stringify(results, null, 1));
process.exit(fails ? 1 : 0);
