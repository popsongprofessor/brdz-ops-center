// node test/engine.test.js — engine (extracted from the built Code Block) + Apps Script pure helpers.
const fs = require('fs'), path = require('path'), assert = require('assert');
const dir = path.join(__dirname, '..');
const view = fs.readFileSync(path.join(dir, 'planning-vans-view.html'), 'utf8');
const src = view.slice(view.indexOf('/*ENGINE-START*/'), view.indexOf('/*ENGINE-END*/'));
const VP = new Function(src + '; return VP;')();
const D = JSON.parse(view.match(/var DEFAULTS = (\{.*?\});\n/s)[1]);
const m = { exports: {} }; new Function('module', fs.readFileSync(path.join(dir, 'apps-script.gs'), 'utf8'))(m); const AS = m.exports;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', n, name); };
const run = (st, ov) => VP.compute(VP.merge(VP.defaults(D, st), ov || {}));

t('fleet prefill matches the Cortex van list (vendor column)', () => {
  const rows = require('child_process').execSync(`python3 -c "import csv,json,sys;json.dump(list(csv.DictReader(open('/workspace/brdz-planning-notes/cortex/van-list.csv'))),sys.stdout)"`).toString();
  const f5 = VP.fleetFromRows(JSON.parse(rows), 'DII5'), f4 = VP.fleetFromRows(JSON.parse(rows), 'DII4');
  const sum = (f, pred) => f.cohorts.filter(pred).reduce((s, c) => s + c.count, 0);
  assert.strictEqual(f5.total, 107); assert.strictEqual(f4.total, 48);
  assert.strictEqual(f5.branded.rivian + f5.branded.std + f5.branded.cdv, 44); assert.strictEqual(f4.branded.rivian, 16);
  assert.strictEqual(sum(f5, c => c.vendor === 'Merchants' && c.kind === 'rental'), 55);
  assert.strictEqual(sum(f5, c => c.vendor === 'Budget' && c.kind === 'rental'), 2);
  assert.strictEqual(sum(f5, c => c.kind === 'lease' && c.vendor === 'Merchants'), 3);
  assert.strictEqual(sum(f5, c => c.kind === 'lmr'), 2); assert.strictEqual(f5.owned, 1);
  assert.strictEqual(sum(f4, c => c.vendor === 'Budget' && c.kind === 'rental'), 12);
  assert.strictEqual(sum(f4, c => c.vendor === 'Merchants' && c.kind === 'rental'), 14);
  assert.strictEqual(sum(f4, c => c.kind === 'lease' && c.vendor === 'Budget'), 3);
  assert.strictEqual(sum(f4, c => c.kind === 'lmr'), 3);
  assert.deepStrictEqual(f5.cohorts, D.stations.DII5.cohorts);   // embedded snapshot == van list
});
t('EFR = max(authorized, branded) + allowance + supplemental; need = routes + sweepers + spares + shop', () => {
  const r = run('DII5').rows[0];
  assert.strictEqual(r.efr, 102); assert.strictEqual(r.need, 97 + 5 + 2 + 6);
  const r4 = run('DII4').rows[0]; assert.strictEqual(r4.efr, 40); assert.strictEqual(r4.need, 38 + 2 + 2 + 3);
  const low = run('DII4', { weeks: { W50: { authorized: 5 } } }).rows[0]; assert.strictEqual(low.efr, 16);   // branded floor
});
t('W10 carries W09 forward', () => { const r = run('DII5').rows; assert.strictEqual(r[13].routes, 53); assert.ok(r[13].carried); });
t('drop order Budget → Merchants → LMR, never branded/owned, leases only at end date', () => {
  const res = run('DII4');
  const order = res.returns.map(g => g.vendor);
  const firstMerch = order.indexOf('Merchants'), lastBudgetRental = res.returns.map((g, i) => g.label === 'Budget' ? i : -1).filter(i => i >= 0).pop();
  assert.ok(lastBudgetRental < firstMerch, 'all Budget rentals go before any Merchants');
  res.returns.filter(g => g.kind === 'lease').forEach(g => g.ends.forEach(e => assert.ok(e <= VP.addDays(g.start, 6), 'lease returned before its end date')));
  res.rows.forEach(r => assert.strictEqual(r.comp.branded, 16));
  const r5 = run('DII5'); r5.rows.forEach(r => { assert.strictEqual(r.comp.branded, 44); assert.strictEqual(r.comp.owned, 1); });
  assert.ok(!r5.returns.some(g => g.vendor === 'LMR'), 'LMRs only go after every Budget/Merchants rental');
});
t('fleet never drops below van need; shortfall raises an acquire signal', () => {
  ['DII5', 'DII4'].forEach(s => run(s).rows.forEach(r => assert.ok(r.onHand >= r.need)));
  const a = run('DII5').acquires; assert.strictEqual(a[0].week, 'W50'); assert.strictEqual(a[0].count, 3);
});
t('Merchants returns carry a 2-business-day call-by date; Budget is day-of', () => {
  const g = run('DII5').returns.find(x => x.vendor === 'Merchants' && x.week === 'W53');
  assert.strictEqual(g.callBy, '2026-12-24');                      // Sun 12/27 − 2 business days = Thu 12/24
  assert.ok(/PAVE/.test(g.notice));
  assert.ok(/Day-of/.test(run('DII4').returns.find(x => x.vendor === 'Budget').notice));
});
t('branded rental line is the default (DII4 $2,070, DII5 $1,950 from the DII5 PCS 9/9/2026); unbranded toggle lowers pay', () => {
  const a4 = run('DII4'); assert.ok(Math.abs(a4.rentalRateWeekly - 2070 * 7 / 30) < 0.01);
  const a = run('DII5'), b = run('DII5', { params: { rentalLine: 'unbranded' } });
  assert.ok(Math.abs(a.rentalRateWeekly - 1950 * 7 / 30) < 0.01);
  assert.ok(Math.abs((a.rows[0].pay - b.rows[0].pay) - a.rows[0].paidRentals * (1950 - 1125) * 7 / 30) < 0.01);
});
t('DII5 uses its own PCS card; DII4 keeps the DII4 card', () => {
  assert.deepStrictEqual(VP.defaults(D, 'DII5').params.pcs, { rivian: 600, std: 550, cdv: 525, lmr: 1400, rentalBranded: 1950, rentalUnbranded: 1125, dspLease: 1125, dspOwned: 1125 });
  assert.deepStrictEqual(VP.defaults(D, 'DII4').params.pcs, { rivian: 730, std: 670, cdv: 650, lmr: 1550, rentalBranded: 2070, rentalUnbranded: 1200, dspLease: 1200, dspOwned: 1200 });
});
t('past weeks recomputed at the DII5 branded-rental line $1,950', () => {
  const inp = VP.merge(VP.defaults(D, 'DII5'), {}); const p = VP.past(inp.pastPL, inp.params);
  assert.strictEqual(p.length, 9);
  const exp = [15913.33, 21431.67, 26635, 26635, 26180, 28985.83, 29440.83, 29895.83, 30945.83];   // DII5 PCS 9/9/2026
  p.forEach((r, i) => assert.ok(Math.abs(r.pay - exp[i]) < 1, r.code + ' ' + r.pay));
  assert.ok(Math.abs(p[8].ins - 91 * 12.38 * 7) < 0.01);   // sheet's 91 insured vans × $12.38/day × 7
});
t('buffer cost = (need − EFR) × marginal rental + insurance', () => {
  const r = run('DII5').rows[4];   // W01: need 88, EFR 78
  assert.strictEqual(r.bufferVans, 10); assert.ok(r.bufferCost > 10 * 312 && r.bufferCost < 10 * 410);
});
t('keepPaid is ON by default: fleet never drops below max(van need, EFR); off returns more', () => {
  ['DII5', 'DII4'].forEach(st => {
    const on = run(st), off = run(st, { params: { keepPaid: false } });
    assert.strictEqual(VP.merge(VP.defaults(D, st), {}).params.keepPaid, true);
    on.rows.forEach(r => { assert.ok(r.onHand >= Math.min(r.efr, on.startFleet.total), r.code + ' below EFR'); assert.strictEqual(r.paidReturned, 0, r.code + ' returned a paid van'); });
    assert.ok(off.totals.returned >= on.totals.returned);
  });
  const off = run('DII5', { params: { keepPaid: false } }); assert.ok(off.rows.some(r => r.paidReturned > 0));
});
t('insurance: $12.38/day, free for 30 days after activation, none after return', () => {
  assert.strictEqual(VP.PARAMS.insurancePerDay, 12.38); assert.strictEqual(VP.PARAMS.insuranceFreeDays, 30);
  const one = (start, ov) => VP.compute(VP.merge({ station: 'X', weeks: [{ code: 'W50', start: '2026-12-06', routes: 1, authorized: 1, allowance: 0, supplemental: 0 }], fleet: { branded: { rivian: 0, std: 0, cdv: 0 }, owned: 0, cohorts: [{ vendor: 'Merchants', kind: 'rental', end: '2027-06-01', count: 1, starts: [start] }] }, params: Object.assign(JSON.parse(JSON.stringify(VP.PARAMS)), { sweeperPct: 0, spares: 0, shop: 0 }) }, ov || {})).rows[0];
  assert.ok(Math.abs(one('2026-06-01').ins - 7 * 12.38) < 1e-9);                       // long past free days: full week
  assert.ok(Math.abs(one('2026-12-06').ins - 0) < 1e-9);                              // activated this week: all free
  assert.ok(Math.abs(one('2026-11-10').ins - 3 * 12.38) < 1e-9);                       // free until 12/10 → insured 12/10, 12/11, 12/12
  assert.ok(Math.abs(one('2026-11-10', { params: { insuranceFreeDays: 0 } }).ins - 7 * 12.38) < 1e-9);   // flat-rate fallback
  assert.strictEqual(one('2026-06-01', { params: { includeInsurance: false } }).ins, 0);
  // vans the plan adds are free for their first 30 days; returned vans stop costing insurance
  const r = run('DII5'); assert.ok(r.acquires.length);
  const w50 = r.rows[0], w01 = r.rows.find(x => x.code === 'W01');
  assert.ok(w50.ins < (w50.onHand) * 7 * 12.38 - 3 * 7 * 12.38 + 1e-6, 'W50 insurance excludes the 3 new + other free-period vans');
  r.rows.forEach(x => assert.ok(x.ins <= x.onHand * 7 * 12.38 + 1e-6));
  assert.ok(r.rows[9].ins < r.rows[0].ins);
  // hold baseline: today's vans that are in free days start paying when their 30 days pass
  assert.ok(r.rows[5].holdIns > r.rows[0].holdIns);
});
t('savings = change in net profit vs keeping today\'s fleet; PCS pay lost is netted out; breakdown adds up', () => {
  ['DII5', 'DII4'].forEach(st => {
    const t0 = run(st).totals;
    assert.ok(Math.abs(t0.vsHold - (t0.net - t0.holdNet)) < 1e-6);
    assert.ok(Math.abs(t0.vsHold - (t0.payDelta + t0.rentSaved + t0.insSaved)) < 1e-6);
    assert.ok(Math.abs(t0.holdNet - (t0.holdPay - t0.holdRent - t0.holdIns)) < 1e-6 && Math.abs(t0.net - (t0.pay - t0.rent - t0.ins)) < 1e-6);
    const off = run(st, { params: { keepPaid: false } }).totals;   // returning paid vans loses PCS pay: payDelta goes more negative
    assert.ok(off.payDelta <= t0.payDelta + 1e-6);
    // per-week sum equals the total
    const sum = run(st).rows.reduce((a, r) => a + r.vsHold, 0); assert.ok(Math.abs(sum - t0.vsHold) < 1e-6);
  });
  const off = run('DII5', { params: { keepPaid: false } }).totals; assert.ok(off.payDelta < run('DII5').totals.payDelta);
});
t('each return carries rent, insurance and lost-PCS so the keep/return call is net of all three', () => {
  const r = run('DII5', { params: { keepPaid: false } });
  const g = r.returns.find(x => x.week === 'W53'); assert.ok(g && g.payLost > 0, 'returning EFR-paid vans loses PCS');
  assert.ok(Math.abs(g.netSaved - (g.rentSaved + g.insSaved - g.payLost)) < 1e-9);
  run('DII5').returns.forEach(x => assert.ok(x.payLost <= 1e-9 && x.netSaved > 0));
});
t('activation dates: DII5 has 17 vans inside their free 30 days on 12/7 (sheet showed 91 insured of 107 in W48)', () => {
  const f = D.stations.DII5, today = '2026-12-07';
  const free = f.cohorts.reduce((n, c) => n + c.starts.filter(st => VP.addDays(st, 30) > today).length, 0);
  assert.strictEqual(free, 17); assert.strictEqual(f.total - free, 90);
  assert.strictEqual(D.stations.DII4.cohorts.reduce((n, c) => n + c.starts.filter(st => VP.addDays(st, 30) > today).length, 0), 10);
});
t('per-van economics: an Amazon-paid rental still earns about $84/wk after rent and insurance', () => {
  const pv = VP.perVan(VP.PARAMS), m = pv[0];
  assert.ok(Math.abs(m.paid - 483) < 0.01); assert.ok(Math.abs(m.netPaid - (483 - 312.51 - 12.38 * 7)) < 0.01); assert.ok(m.netPaid > 0 && m.netUnpaid < 0);
});
t('overrides: week edit, param edit, fleet edit, reset', () => {
  const r = run('DII5', { weeks: { W52: { routes: 120 } }, params: { cost: { Merchants: 300 } } });
  assert.strictEqual(r.rows[2].routes, 120); assert.ok(r.acquires.some(a => a.week === 'W52'));
  const f = run('DII5', { fleet: { cohorts: [{ vendor: 'Merchants', kind: 'rental', end: '', count: 10 }] } });
  assert.strictEqual(f.startFleet.total, 44 + 1 + 10);
  assert.deepStrictEqual(run('DII5', {}).totals, run('DII5').totals);
});
t('repair vs return', () => {
  const a = VP.repair({ bill: 2255, repairCost: 1200, shopWeeks: 2, weeklyCost: 312.51, onSchedule: true });
  assert.strictEqual(a.recommend, 'repair'); assert.ok(Math.abs(a.repairTotal - 1825.02) < 0.01); assert.ok(Math.abs(a.breakEvenWeeks - 3.376) < 0.01);
  const b = VP.repair({ bill: 2255, repairCost: 1200, shopWeeks: 5, weeklyCost: 312.51, onSchedule: true }); assert.strictEqual(b.recommend, 'return');
  const c = VP.repair({ bill: 1000, repairCost: 1200, shopWeeks: 1, weeklyCost: 312.51, onSchedule: false }); assert.strictEqual(c.recommend, 'return');
  assert.ok(VP.repair({ vendor: 'LMR' }).noSelfRepair);
});
t('server version check: stale tab gets a conflict, fresh save bumps version', () => {
  const cur = { version: 4, savedBy: 'Orlando', stations: { DII5: { params: { spares: 1 } }, DII4: null } };
  const stale = AS.vtApplySave_(cur, { baseVersion: 3, by: 'Sam', data: { stations: { DII5: {} } } }, 'X');
  assert.strictEqual(stale.ok, false); assert.strictEqual(stale.conflict, true); assert.strictEqual(stale.current.version, 4);
  const ok = AS.vtApplySave_(cur, { baseVersion: 4, by: 'Sam', data: { stations: { DII5: { params: { spares: 3 } } } } }, '2026-12-07T15:00:00Z');
  assert.strictEqual(ok.state.version, 5); assert.strictEqual(ok.state.savedBy, 'Sam'); assert.strictEqual(ok.state.stations.DII5.params.spares, 3);
  const forced = AS.vtApplySave_(cur, { baseVersion: 1, force: true, by: 'Sam', data: { stations: {} } }, 'X'); assert.strictEqual(forced.state.version, 5);
  assert.deepStrictEqual(forced.state.stations.DII5, cur.stations.DII5);   // untouched station kept
  assert.strictEqual(AS.vtApplySave_(null, { baseVersion: 0, by: 'A', data: {} }, 'X').state.version, 1);
  assert.ok(VP.canSave(4, 4) && !VP.canSave(3, 4));
});
t('notes are cleaned and stamped', () => {
  const n = AS.vtCleanNote_({ station: 'DII4', week: 'W02', author: 'Cliff', text: '  hi  ' }, '2026-12-07T15:00:00.000Z');
  assert.strictEqual(n.text, 'hi'); assert.strictEqual(n.station, 'DII4'); assert.strictEqual(n.at, '2026-12-07T15:00:00.000Z');
  assert.strictEqual(AS.vtCleanNote_({ text: '  ' }, 'X'), null);
});
t('Fleet P&L tab parser reads the DII5 P&L layout', () => {
  const vals = [['', 'W47', 'W48', 'W49'], ['Max Routes/Okami in Week', 82, 85, ''], ['Vans Present', 112, 107, 0], ['Wheels EDVs', 34, 35, ''], ['Wheels/Element Standard', 7, 7, ''], ['Wheels CDV', 2, 2, ''],
    ['LMR/Amazon Rental', 3, 3, ''], ['Budget', 3, 3, ''], ['Merchants', 62, 56, ''], ['Hertz', 0, 0, ''], ['Enterprise', 0, 0, ''], ['uHaul', 0, 0, ''], ['Owned', 1, 1, ''], ['Vans on Insurance', 90, 91, ''],
    ['ADJUSTED AFS', 97, 100, ''], ['Cost to Rent Budget', '$1,032.03', '$1,032.03', ''], ['NET', '$771.55', '$3,483.48', '$0.00']];
  const p = AS.vtParsePL_(vals);
  assert.strictEqual(p.length, 2); assert.strictEqual(p[1].code, 'W48'); assert.strictEqual(p[1].afs, 100); assert.strictEqual(p[1].budget, 3); assert.strictEqual(p[1].sheetNet, 3483.48);
  assert.strictEqual(AS.vtParsePL_([['', 'W2'], ['Vans Present', 5]])[0].code, 'W02');
});
console.log('\nall ' + n + ' engine/server tests passed');
