// Unit tests for shared/pave-core.js: SOP scoring, cheapest path to Fair, ranking, compliance, quarters, CSV/fleet import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../shared/pave-core.js');
const SAMPLE_CSV = '/home/box/Downloads/vehicles_fleet_2026-12-11T04-04-22.csv';
const VAN_LIST = '/workspace/brdz-planning-notes/cortex/van-list.csv';

test('grade bands follow the SOP (B p2)', () => {
  const cases = [[0, 5], [1, 5], [3, 5], [4, 4], [9, 4], [10, 3], [17, 3], [18, 2], [27, 2], [28, 1], [50, 1], [51, 0], [120, 0]];
  for (const [fcs, g] of cases) assert.equal(C.gradeFromFcs(fcs), g, 'FCS ' + fcs);
  assert.equal(C.gradeFromFcs(-1), null); assert.equal(C.gradeFromFcs('x'), null);
  assert.equal(C.gradeName(3), 'Fair'); assert.equal(C.gradeName(0), 'Very Poor');
});
test('priority damage forces Poor (2) but never improves a worse grade', () => {
  assert.equal(C.grade(0, true), 2); assert.equal(C.grade(15, true), 2); assert.equal(C.grade(35, true), 1); assert.equal(C.grade(15, false), 3);
  assert.equal(C.isFair(3), true); assert.equal(C.isFair(2), false); assert.equal(C.isFair(null), false);
});

const D = (id, component, score, o = {}) => ({ id: String(id), component, damageType: o.type || 'Has Major Dent - Not Through Paint', severity: o.sev || '> 9 inches',
  method: o.method || 'Replace', score: score === 'I' ? null : score, included: score === 'I', priority: !!o.p, isNew: !!o.n });

test('"Included" damages are not counted twice; units group by component', () => {
  const rep = { damages: [D(4, 'Right Quarter Panel', 4), D(2, 'Right Quarter Panel', 'I', { p: true }), D(5, 'Right Quarter Panel', 'I', { method: 'Repair & Refinish' }), D(8, 'Right Taillight', 2)] };
  assert.equal(C.reportFcs(rep), 6);
  const u = C.repairUnits(rep);
  assert.equal(u.length, 2);
  assert.deepEqual([u[0].points, u[0].priority, u[0].method, u[0].group], [4, true, 'Replace', 'Body']);
  assert.deepEqual([u[1].points, u[1].priority, u[1].group, u[1].cost], [2, false, 'Part/trim', 150]);
});
test('component cost groups', () => {
  assert.equal(C.componentGroup('Front Right Fender Trim'), 'Part/trim', 'trim is not a wheel rim');
  assert.equal(C.componentGroup('Right Taillight'), 'Part/trim');
  assert.equal(C.componentGroup('Front Bumper Cover'), 'Body');
  assert.equal(C.componentGroup('Windshield'), 'Glass');
  assert.equal(C.componentGroup('Front Left Wheel'), 'Wheel/tire');
  assert.equal(C.componentGroup('Right Roof Line'), 'Body');
  assert.equal(C.normMethod('Repair & Refinish'), 'Repair & Refinish'); assert.equal(C.normMethod('replace'), 'Replace'); assert.equal(C.normMethod(''), 'Other');
});
test('cost table edits and per-component overrides (override wins)', () => {
  const rep = { damages: [D(1, 'Right Quarter Panel', 4), D(2, 'Center Rear Light', 2)] };
  const u = C.repairUnits(rep, { costs: { 'Body|Replace': 1200 }, overrides: { 'center rear light': 75 } });
  assert.equal(u[0].cost, 1200); assert.equal(u[0].override, null);
  assert.equal(u[1].typicalCost, 150); assert.equal(u[1].override, 75); assert.equal(u[1].cost, 75);
});

test('cheapest path: all priority units first, then lowest cost per point until FCS <= 17', () => {
  // FCS 26, no priority: need to remove 9 points.
  const units = [
    { key: 'a', points: 4, priority: false, cost: 900 },   // 225/pt
    { key: 'b', points: 4, priority: false, cost: 400 },   // 100/pt
    { key: 'c', points: 2, priority: false, cost: 150 },   // 75/pt
    { key: 'd', points: 1, priority: false, cost: 150 },   // 150/pt
    { key: 'e', points: 4, priority: false, cost: 450 },   // 112.5/pt
    { key: 'f', points: 4, priority: false, cost: 1000 },
    { key: 'g', points: 7, priority: false, cost: 2100 },
  ];
  const p = C.cheapestPath(units);
  assert.equal(p.fcsBefore, 26); assert.equal(p.gradeBefore, 2);
  assert.deepEqual(p.fixKeys, ['c', 'b', 'e']);
  assert.deepEqual([p.fcsAfter, p.gradeAfter, p.cost, p.reachesFair], [16, 3, 1000, true]);
});
test('cheapest path: priority units are required even if the FCS is already Fair', () => {
  const units = [{ key: 'trim', points: 1, priority: true, cost: 150 }, { key: 'door', points: 4, priority: false, cost: 900 }];
  const p = C.cheapestPath(units);
  assert.deepEqual(p.fixKeys, ['trim']); assert.deepEqual([p.gradeBefore, p.fcsAfter, p.gradeAfter, p.cost], [2, 4, 4, 150]);
});
test('cheapest path: compliant van needs nothing; zero-point units never chosen', () => {
  const p = C.cheapestPath([{ key: 'x', points: 0, priority: false, cost: 10 }, { key: 'y', points: 3, priority: false, cost: 100 }]);
  assert.deepEqual([p.fix.length, p.needed, p.gradeAfter], [0, false, 5]);
});

const van = (vin, o = {}) => ({ vin, station: 'DII5', name: 'Van ' + vin.slice(-3), make: 'Rivian', model: 'EDV 700', year: 2025, ownershipType: 'AMAZON_OWNED', startDate: '2025-01-01', serviceType: '', ...o });
const sess = (key, vin, created, o = {}) => ({ sessionKey: key, vin, status: 'Completed', csvGrade: null, csvFcs: null, createdAt: created, ...o });

test('evaluateFleet: latest Completed session per VIN, report beats CSV, previous kept, new-deploy flag', () => {
  const vans = [van('VIN00000000000001'), van('VIN00000000000002', { startDate: '2026-12-01' }), van('VIN00000000000003')];
  const sessions = [
    sess('AMWT-OLD0000001', 'VIN00000000000001', '2026-07-18T00:33:00', { csvGrade: 3, csvFcs: 12 }),
    sess('AMWT-NEW0000001', 'VIN00000000000001', '2026-12-02T14:21:56', { csvGrade: 2, csvFcs: 15 }),
    sess('AMWT-STARTED001', 'VIN00000000000001', '2026-12-05T10:00:00', { status: 'Started' }),
    sess('AMWT-NEW0000002', 'VIN00000000000002', '2026-12-03T10:00:00', { csvGrade: 5, csvFcs: 0 }),
  ];
  const reports = { 'AMWT-NEW0000001': { sessionKey: 'AMWT-NEW0000001', grade: 2, fcsTotal: 15, priorityDetected: true,
    damages: [D(4, 'Right Quarter Panel', 4, { p: true }), D(11, 'Right Roof Line', 4), D(8, 'Right Taillight', 2), D(15, 'Front Right Fender Trim', 1, { p: true }), D(19, 'Center Rear Light', 2), D(20, 'Left Door', 2)] } };
  const ev = C.evaluateFleet(vans, { sessions, reports, today: '2026-12-10', newDeployDays: 30, newKeys: { 'AMWT-NEW0000001': true } });
  assert.equal(ev[0].latest.sessionKey, 'AMWT-NEW0000001'); assert.equal(ev[0].previous.sessionKey, 'AMWT-OLD0000001');
  assert.deepEqual([ev[0].fcs, ev[0].grade, ev[0].priority, ev[0].below3, ev[0].isNew, ev[0].prevGrade], [15, 2, true, true, true, 3]);
  assert.deepEqual(ev[0].plan.fixKeys, ['right quarter panel', 'front right fender trim']);
  assert.deepEqual([ev[0].plan.fcsAfter, ev[0].plan.gradeAfter], [10, 3]);
  assert.equal(ev[0].planCost, 900 + 150);
  assert.equal(ev[1].newDeployment, true); assert.equal(ev[1].source, 'export'); assert.equal(ev[1].grade, 5);
  assert.equal(ev[2].hasPave, false); assert.equal(ev[2].grade, null);
});
test('CSV-only van: Poor grade with a Fair-band FCS is read as a priority damage', () => {
  const ev = C.evaluateFleet([van('VIN00000000000001')], { sessions: [sess('AMWT-AAAAAAAAAA', 'VIN00000000000001', '2026-12-02T00:00:00', { csvGrade: 2, csvFcs: 15 })], today: '2026-12-10' });
  assert.deepEqual([ev[0].priority, ev[0].grade, ev[0].plan], [true, 2, null]);
});
test('a quote on the plan replaces the computed cost', () => {
  const reports = { 'AMWT-AAAAAAAAAA': { damages: [D(1, 'Front Bumper Cover', 1, { p: true, type: 'Missing' })] } };
  const ev = C.evaluateFleet([van('VIN00000000000001')], { sessions: [sess('AMWT-AAAAAAAAAA', 'VIN00000000000001', '2026-12-02T00:00:00')], reports,
    triage: { VIN00000000000001: { quote: 320, bucket: 'Repair later' } }, today: '2026-12-10' });
  assert.equal(ev[0].plan.cost, 900); assert.equal(ev[0].planCost, 320); assert.equal(ev[0].bucket, 'Repair later');
});

test('ranking: new PAVEs first, then below-3 by cheapest plan, then by grade', () => {
  const e = (vin, o) => ({ vin, isNew: false, below3: false, planCost: null, grade: 5, fcs: 0, ...o });
  const list = [e('A', { grade: 4, fcs: 6 }), e('B', { below3: true, grade: 2, planCost: 900 }), e('C', { below3: true, grade: 1, planCost: 300 }),
    e('D', { isNew: true, grade: 5 }), e('E', { below3: true, grade: 2, planCost: null }), e('F', { grade: 3, fcs: 12 })];
  assert.deepEqual(C.rank(list).map((x) => x.vin), ['D', 'C', 'B', 'E', 'F', 'A']);
});

test('compliance: 70%/90% targets, no-PAVE vans excluded, Repair-never counted but not suggested', () => {
  const mk = (i, o) => ({ vin: 'V' + i, newDeployment: false, hasPave: true, fair: true, below3: false, plan: null, planCost: null, bucket: '', ...o });
  const poor = (i, cost, o) => mk(i, { fair: false, below3: true, plan: { reachesFair: true }, planCost: cost, ...o });
  const evals = [mk(1), mk(2), mk(3), mk(4), mk(5), mk(6), poor(7, 500), poor(8, 300, { bucket: 'Repair never' }), poor(9, 1200), poor(10, 800),
    mk(11, { newDeployment: true, fair: false }), mk(12, { hasPave: false, fair: false })];
  const c = C.compliance(evals);
  // V11 was deployed in the last 30 days but has a PAVE, so it counts (Clifford, 12/10/2026). V12 has no PAVE and stays out.
  assert.deepEqual([c.counted, c.fair, c.n70, c.need70, c.n90, c.need90, c.newDeployCounted, c.noPave], [11, 6, 8, 2, 10, 4, 1, 1]);
  assert.equal(Math.round(c.pct), 55);
  assert.deepEqual(c.to70.vans.map((x) => x.vin), ['V7', 'V10']); assert.equal(c.to70.cost, 1300);
  assert.deepEqual(c.to90.vans.map((x) => x.vin), ['V7', 'V10', 'V9']); assert.equal(c.to90.cost, 2500); assert.equal(c.to90.short, 1, 'V11 is poor but has no parsed report, so no plan');
  const c2 = C.compliance(evals, { noPave: 'notFair' });
  assert.equal(c2.counted, 12); assert.equal(c2.n70, 9);
  assert.equal(C.compliance([mk(1)].concat(Array.from({ length: 9 }, (_, i) => poor(i + 2, 100)))).n70, 7, '10 * 70% = 7, not 8');
});

test('quarters: latest session per VIN inside each quarter', () => {
  assert.equal(C.quarterOf('2026-12-02T14:21:56'), '2026-Q4'); assert.equal(C.quarterOf('2026-07-01'), '2026-Q3'); assert.equal(C.prevQuarter('2026-Q1'), '2025-Q4');
  const s = [sess('AMWT-Q3AAAAAAAA', 'V1', '2026-08-01T00:00:00', { csvGrade: 2, csvFcs: 20 }), sess('AMWT-Q3BBBBBBBB', 'V1', '2026-09-01T00:00:00', { csvGrade: 3, csvFcs: 12 }),
    sess('AMWT-Q3CCCCCCCC', 'V2', '2026-09-02T00:00:00', { csvGrade: 2, csvFcs: 22 }), sess('AMWT-Q4AAAAAAAA', 'V1', '2026-11-01T00:00:00', { csvGrade: 4, csvFcs: 5 }),
    sess('AMWT-Q4XXXXXXXX', 'OTHER', '2026-11-01T00:00:00', { csvGrade: 1, csvFcs: 40 })];
  const q = C.quarterStats(['V1', 'V2'], s, {});
  assert.deepEqual(q.map((x) => [x.quarter, x.inspected, x.fair, x.below3]), [['2026-Q4', 1, 1, 0], ['2026-Q3', 2, 1, 1]]);
  assert.equal(q[1].avgFcs, 17);
});

test('CSV parser: quotes, commas, doubled quotes, CRLF, BOM', () => {
  const rows = C.parseCsv('\uFEFFa,b,c\r\n"x, y","he said ""hi""",3\r\n\r\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'he said "hi"', '3']]);
});
test('PAVE date: DD/MM/YYYY, HH:mm:ss', () => {
  assert.equal(C.parsePaveDate('07/12/2026, 15:32:45'), '2026-12-07T15:32:45');
  assert.equal(C.parsePaveDate('2026-12-07T15:32:45Z'), '2026-12-07T15:32:45');
  assert.equal(C.parsePaveDate('31/13/2026, 00:00:00'), '');
});
test('PAVE Export CSV (real sample file)', { skip: !fs.existsSync(SAMPLE_CSV) && 'sample CSV not on this box' }, () => {
  const r = C.parsePaveCsv(fs.readFileSync(SAMPLE_CSV, 'utf8'));
  assert.equal(r.isPave, true); assert.equal(r.sessions.length, 80);
  const ad = r.sessions.find((s) => s.sessionKey === 'AMWT-AD6OHD06GT');
  assert.deepEqual([ad.vin, ad.status, ad.csvGrade, ad.csvFcs, ad.station, ad.hasNewDamage, ad.groundingRisk, ad.createdAt],
    ['7FCEHEB28SN030244', 'Completed', 2, 15, 'DII5', true, true, '2026-12-02T14:21:56']);
  assert.equal(r.sessions.filter((s) => s.status === 'Completed').length, 53);
  assert.equal(C.parsePaveCsv('a,b\n1,2').isPave, false);
});
test('Cortex fleet CSV: ownership filter input (real van list)', { skip: !fs.existsSync(VAN_LIST) && 'van list not on this box' }, () => {
  const t = C.csvObjects(fs.readFileSync(VAN_LIST, 'utf8'));
  assert.equal(C.isFleetCsv(t.headers), true);
  const f = C.parseFleetRows(t.rows).vans;
  const amazon = f.filter((v) => v.ownershipType === 'AMAZON_OWNED');
  assert.ok(amazon.length >= 50, 'Amazon-owned vans found: ' + amazon.length);
  assert.ok(f.some((v) => v.ownershipType === 'RENTAL'));
  assert.ok(amazon.every((v) => v.vin.length === 17));
  assert.equal(C.vehicleType(amazon.find((v) => v.make === 'Rivian')), 'Rivian EDV 700');
});
test('damage categories and priority types (display only)', () => {
  assert.equal(C.damageCategory({ damageType: 'Has Severe Dent - Not Through Paint' }), 'Dent');
  assert.equal(C.damageCategory({ damageType: 'Missing' }), 'Missing part');
  assert.equal(C.damageCategory({ damageType: 'Has Large Break' }), 'Broken / cracked');
  assert.equal(C.priorityType({ component: 'Front Right Fender Trim', damageType: 'Missing' }), 'Missing trim, molding or cladding');
  assert.equal(C.priorityType({ component: 'Right Roof Line', damageType: 'Has Severe Dent', severity: '> 20 inches' }), 'Major dent over 20 in');
  assert.equal(C.priorityType({ component: 'Front Bumper Cover', damageType: 'Cracked' }), 'Bumper cover missing, cracked or dented');
});
test('links use the session key only', () => {
  assert.equal(C.pdfUrl('AMWT-AD6OHD06GT'), 'https://reports.paveapi.com/api/report/AMWT-AD6OHD06GT');
  assert.equal(C.disputeUrl('AMWT-AD6OHD06GT'), 'https://dashboard.paveapi.com/park/AMWT-AD6OHD06GT?dispute_guide=1');
});

test('recently deployed vans: counted with a PAVE (Fair or not), out without one', () => {
  const vans = [van('VIN00000000000001'), van('VIN00000000000002', { startDate: '2026-12-01' }), van('VIN00000000000003', { startDate: '2026-12-05' })];
  const sessions = [sess('AMWT-AAAAAAAAAA', 'VIN00000000000001', '2026-12-02T00:00:00', { csvGrade: 4, csvFcs: 6 }),
    sess('AMWT-BBBBBBBBBB', 'VIN00000000000002', '2026-12-08T00:00:00', { csvGrade: 2, csvFcs: 20 })];
  const ev = C.evaluateFleet(vans, { sessions, today: '2026-12-10', newDeployDays: 30 });
  assert.deepEqual(ev.map((e) => [e.newDeployment, e.hasPave, e.fair]), [[false, true, true], [true, true, false], [true, false, false]]);
  const c = C.compliance(ev);
  assert.deepEqual([c.counted, c.fair, c.newDeployCounted, c.noPave], [2, 1, 1, 1]);
});
