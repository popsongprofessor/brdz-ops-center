/* Unit tests for every rostering rule (src/engine.js). node test/engine.test.js */
'use strict';
const fs = require('fs'), path = require('path');
const E = require('../src/engine.js');
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); }
const D = (name, o) => Object.assign({ name, block: 'Driver', start: '10:05 AM', nursery: null, co7: [], ncns7: false, pace: {}, aff: { EDV: 0, Gas: 0 }, edvOk: true, cortexNow: null }, o || {});
const roleOf = (res, n) => (res.rows.find(r => r.name === n) || {}).role;
const C = o => Object.assign({ edv: 0, gas: 0, c0: 0, ld: 0, ore: 0, nursery: 0, sweep: 0, bud: 0 }, o);

// --- mapping helpers
check('svcGroup: Rivian = EDV, XL/L/CDV = Gas, Nursery EV = Nursery, ORE Driver = ORE, DSP Initiated = C0',
  E.svcGroup('Standard Parcel Electric - Rivian MEDIUM') === 'EDV' && E.svcGroup('Standard Parcel - Extra Large Van - US') === 'Gas' && E.svcGroup('Standard Parcel - Large Van') === 'Gas' &&
  E.svcGroup('Standard Parcel - Custom Delivery Van 16ft') === 'Gas' && E.svcGroup('Nursery Route Level 2 - Electric Vehicle') === 'Nursery' && E.svcGroup('Standard Parcel - On-Road Experience: Driver') === 'ORE' && E.svcGroup('DSP Initiated Work (Standard Vehicle)') === 'C0');
check('shiftBlock: real Cortex shift names', E.shiftBlock('(temp) Cycle 0') === 'C0' && E.shiftBlock('Lead DA ') === 'LD' && E.shiftBlock('Training') === 'ORE' && E.shiftBlock('BUD') === 'BUD' &&
  E.shiftBlock('Driver • 10:05 AM • 10h') === 'Driver' && E.shiftBlock('CALL OUT') === 'CALL OUT' && E.shiftBlock('VTO') === 'VTO' && E.shiftBlock('Dispatch') === 'Other' && E.shiftBlock('Unavailable') === 'Other');
check('classifyCallout: NCNS / late / early from dispatch comments', E.classifyCallout('NCNS') === 'NCNS' && E.classifyCallout('no call no show') === 'NCNS' && E.classifyCallout('late call out-Car issues') === 'LATE' && E.classifyCallout('EARLY CALL OUT\n') === 'EARLY');
const cb = E.countsFromBuckets([{ svc: 'Standard Parcel Electric - Rivian MEDIUM', offered: 11 }, { svc: 'Standard Parcel - Large Van', offered: 7 }, { svc: 'Standard Parcel - Extra Large Van - US', offered: 9 }, { svc: 'Nursery Route Level 1', offered: 2 }, { svc: 'Nursery Route Level 3 - Electric Vehicle', offered: 1 }],
  [D('a', { block: 'C0' }), D('b', { block: 'C0' }), D('c', { block: 'LD' }), D('d', { block: 'ORE' })]);
check('route counts from Cortex work blocks: EDV 11, Gas 16, Nursery 3 (EV nursery counts as Nursery), C0 2, LD 1, ORE 1, BUD default 2', cb.edv === 11 && cb.gas === 16 && cb.nursery === 3 && cb.c0 === 2 && cb.ld === 1 && cb.ore === 1 && cb.bud === 2 && cb.sweep === 0, JSON.stringify(cb));

// --- 1) C0 / LD / ORE / BUD locks
let inp = { drivers: [D('Cee Zero', { block: 'C0', pace: { EDV: { avg: -90, n: 20 } } }), D('Lee Lead', { block: 'LD' }), D('Ora Trainee', { block: 'ORE' }), D('Bud Shift', { block: 'BUD' }), D('Rita Reg')] };
let res = E.build(inp, C({ edv: 1, gas: 1, c0: 1, ld: 1, ore: 1 }), {});
check('C0 shift locked to C0 even when it is the fastest EDV driver', roleOf(res, 'Cee Zero') === 'C0');
check('Lead DA shift locked to LD', roleOf(res, 'Lee Lead') === 'LD');
check('Training shift locked to ORE Driver', roleOf(res, 'Ora Trainee') === 'ORE Driver');
check('Cortex BUD shift stays BUD', roleOf(res, 'Bud Shift') === 'BUD');
check('ORE needs a trainer: warning until one is picked', res.warn.some(w => /ORE trainer/.test(w)));
// --- 3) manual picks before build
res = E.build(inp, C({ edv: 0, gas: 0, c0: 1, ld: 1, ore: 1, sweep: 1 }), { trainers: { 'Rita Reg': true } });
check('dispatch-picked ORE trainer becomes ORE Trainer and the ORE warning clears', roleOf(res, 'Rita Reg') === 'ORE Trainer' && !res.warn.some(w => /ORE trainer/.test(w)));
check('sweeper slot not picked -> warning', res.warn.some(w => /sweeper\(s\) still to pick/.test(w)));
inp = { drivers: [D('Sam Sweep', { pace: { EDV: { avg: -60, n: 30 } } }), D('Ed One'), D('Ed Two')] };
res = E.build(inp, C({ edv: 2, sweep: 1 }), { sweepers: { 'Sam Sweep': true } });
check('dispatch-picked sweeper is a Sweeper and leaves the route pool (even if fastest)', roleOf(res, 'Sam Sweep') === 'Sweeper' && res.summary.edv === 2 && !res.warn.some(w => /sweeper/.test(w)));
res = E.build({ drivers: [D('Cee', { block: 'C0' })] }, C({ c0: 1 }), { trainers: { Cee: true } });
check('picking a locked C0 driver as trainer is refused with a warning', roleOf(res, 'Cee') === 'C0' && res.warn.some(w => /already has a locked block/.test(w)));

// --- 2) Nursery
inp = { drivers: [D('Nia New', { nursery: { date: '2026-12-11', svc: 'Nursery Route Level 1' }, pace: { Gas: { avg: -50, n: 10 } } }), D('Nate Next', { nursery: { date: '2026-12-10', svc: 'Nursery Route Level 3' } }), D('Rex Reg')] };
res = E.build(inp, C({ nursery: 1, gas: 2 }), {});
check('most recent route Nursery -> Nursery block (lowest level first)', roleOf(res, 'Nia New') === 'Nursery');
check('nursery driver beyond the Nursery blocks still gets a regular route block, marked in Why', roleOf(res, 'Nate Next') === 'Gas' && /no Nursery block was left/.test(res.rows.find(r => r.name === 'Nate Next').why) && res.summary.nurseryExtra === 1);
res = E.build(inp, C({ nursery: 3, gas: 1 }), {});
check('more Nursery blocks than nursery drivers -> warning to give them to new drivers', res.warn.some(w => /Nursery block\(s\) without a nursery driver/.test(w)));

// --- 4) Gas vs EDV: pace + affinity + override
inp = { drivers: [
  D('Eva Fast', { pace: { EDV: { avg: -40, n: 20 }, Gas: { avg: 10, n: 10 } }, aff: { EDV: 12, Gas: 2 } }),
  D('Gus Gas', { pace: { EDV: { avg: 30, n: 5 }, Gas: { avg: -35, n: 25 } }, aff: { EDV: 1, Gas: 15 } }),
  D('Max Mixed', { pace: { EDV: { avg: 0, n: 10 }, Gas: { avg: 0, n: 10 } }, aff: { EDV: 9, Gas: 1 } }),
  D('Gil Gasonly', { pace: { Gas: { avg: -5, n: 12 } }, aff: { EDV: 0, Gas: 10 } }) ] };
res = E.build(inp, C({ edv: 2, gas: 2 }), {});
check('faster-in-EDV driver gets EDV, faster-in-Gas driver gets Gas', roleOf(res, 'Eva Fast') === 'EDV' && roleOf(res, 'Gus Gas') === 'Gas');
check('equal pace: Van Affinity decides (9 EDV days -> EDV)', roleOf(res, 'Max Mixed') === 'EDV' && roleOf(res, 'Gil Gasonly') === 'Gas');
res = E.build(inp, C({ edv: 2, gas: 2 }), { overrides: { 'Gil Gasonly': true } });
check('manual affinity override flips Gil to EDV (OVERRIDE flag) and the split re-balances', roleOf(res, 'Gil Gasonly') === 'EDV' && res.rows.find(r => r.name === 'Gil Gasonly').override === true && /Override: building EDV affinity/.test(res.rows.find(r => r.name === 'Gil Gasonly').why) && res.summary.edv === 2 && res.summary.gas === 2);
res = E.build(inp, C({ edv: 2, gas: 2 }), {}, { affinityWeight: 0 });
check('affinity weight 0 = pace only (Max with equal pace may go either way, totals still 2/2)', res.summary.edv === 2 && res.summary.gas === 2);
res = E.build({ drivers: [D('Nq', { edvOk: false, pace: { EDV: { avg: -99, n: 9 } } }), D('Ok1')] }, C({ edv: 1, gas: 1 }), {});
check('driver without the EDV qualification in Cortex is never put on EDV', roleOf(res, 'Nq') === 'Gas' && roleOf(res, 'Ok1') === 'EDV');
res = E.build({ drivers: [D('Nq', { edvOk: false })] }, C({ edv: 1 }), { overrides: { Nq: true } });
check('override to EDV is ignored for a driver without the EDV qualification', roleOf(res, 'Nq') !== 'EDV');
res = E.build({ drivers: [D('Full1', { pace: { Gas: { avg: -50, n: 20 } } }), D('Late Ov', { co7: [{ date: '2026-12-10', type: 'LATE' }], pace: { EDV: { avg: -20, n: 9 }, Gas: { avg: 30, n: 9 } } })] }, C({ edv: 1, gas: 1 }), { overrides: { 'Late Ov': true } });
check('override that cannot apply (other group already full) is explained in Why', roleOf(res, 'Late Ov') === 'EDV' && /override to Gas not possible/.test(res.rows.find(r => r.name === 'Late Ov').why));
// optimality of the split: total fit is the best possible
inp = { drivers: [D('A', { pace: { EDV: { avg: -30, n: 20 }, Gas: { avg: -29, n: 20 } } }), D('B', { pace: { EDV: { avg: -10, n: 20 }, Gas: { avg: 40, n: 20 } } })] };
res = E.build(inp, C({ edv: 1, gas: 1 }), {}, { affinityWeight: 0 });
check('split is optimal for the team, not greedy (B, much better in EDV, gets the only EDV)', roleOf(res, 'B') === 'EDV' && roleOf(res, 'A') === 'Gas');

// --- 5) 7-day call-out / NCNS
inp = { drivers: [
  D('Rel One', { pace: { EDV: { avg: 60, n: 20 } } }), D('Rel Two', { pace: { EDV: { avg: 50, n: 20 } } }),
  D('Cal Out', { co7: [{ date: '2026-12-09', type: 'LATE' }], pace: { EDV: { avg: -80, n: 20 } } }),
  D('Nick Ncns', { co7: [{ date: '2026-12-08', type: 'NCNS' }], ncns7: true, pace: { EDV: { avg: -90, n: 20 } } }) ] };
res = E.build(inp, C({ edv: 3, bud: 2 }), {});
check('reliable drivers fill routes first, then a recent call-out (even a slower reliable driver beats a fast call-out)', roleOf(res, 'Rel One') === 'EDV' && roleOf(res, 'Rel Two') === 'EDV' && roleOf(res, 'Cal Out') === 'EDV');
check('recent NCNS is placed after recent call-outs; leftover NCNS is Unrostered, NOT BUD even with BUD slots open', roleOf(res, 'Nick Ncns') === 'Unrostered' && res.summary.bud === 0 && res.warn.some(w => /BUD slot/.test(w)));
res = E.build(inp, C({ edv: 2, bud: 2 }), {});
check('leftover call-out driver is Unrostered, never BUD', roleOf(res, 'Cal Out') === 'Unrostered' && roleOf(res, 'Nick Ncns') === 'Unrostered' && !res.rows.some(r => r.role === 'BUD'));
res = E.build(inp, C({ edv: 4 }), {});
check('when routes are short, NCNS drivers do get routes (last), with the reason in Why', roleOf(res, 'Nick Ncns') === 'EDV' && /NCNS in last 7 days/.test(res.rows.find(r => r.name === 'Nick Ncns').why));
// --- 6) regular leftovers -> BUD, then Not needed
inp = { drivers: [D('R1', { pace: { Gas: { avg: -20, n: 20 } } }), D('R2', { pace: { Gas: { avg: 0, n: 20 } } }), D('R3', { pace: { Gas: { avg: 30, n: 20 } } }), D('R4', { pace: { Gas: { avg: 40, n: 20 } } })] };
res = E.build(inp, C({ gas: 2, bud: 1 }), {});
check('regular leftover drivers fill BUD slots (slowest fits are the ones left)', roleOf(res, 'R1') === 'Gas' && roleOf(res, 'R2') === 'Gas' && roleOf(res, 'R3') === 'BUD');
check('beyond BUD slots: Not needed (VTO candidate)', roleOf(res, 'R4') === 'Not needed');
check('roster order: C0, LD, ORE, Nursery, Sweeper, EDV, Gas, BUD, Not needed, Unrostered', JSON.stringify(E.ROLE_ORDER) === JSON.stringify(['C0', 'LD', 'ORE Driver', 'ORE Trainer', 'Nursery', 'Sweeper', 'EDV', 'Gas', 'BUD', 'Not needed', 'Unrostered']));
check('open routes are reported', E.build({ drivers: [D('x')] }, C({ edv: 2, gas: 1 }), {}).warn.some(w => /EDV routes still open/.test(w)));
// shrinkage: one great day is not trusted as much as 20 days
inp = { drivers: [D('One Day', { pace: { EDV: { avg: -60, n: 1 } } }), D('Steady', { pace: { EDV: { avg: -45, n: 20 } } }), D('Filler', { pace: { EDV: { avg: 0, n: 20 } } })] };
res = E.build(inp, C({ edv: 1, gas: 2 }), {}, { affinityWeight: 0 });
check('few days of pace are pulled toward the station average (20-day -45 beats a single -60 day for the one EDV)', roleOf(res, 'Steady') === 'EDV', roleOf(res, 'One Day'));

// --- real Dec 12 inputs (compiled from Cortex on Dec 11 night): invariants
['DII5', 'DII4'].forEach(st => {
  const f = path.join(__dirname, '..', 'runs', '2026-12-12', 'roster-' + st + '.json'); if (!fs.existsSync(f)) return;
  const real = JSON.parse(fs.readFileSync(f, 'utf8')); const r = E.build(real, real.counts, {});
  const recent = new Set(real.drivers.filter(d => d.co7.length).map(d => d.name));
  check(st + ' real: every scheduled driver appears exactly once', r.rows.length === real.drivers.length && new Set(r.rows.map(x => x.name)).size === real.drivers.length);
  check(st + ' real: no EDV/Gas over the route counts', r.summary.edv <= real.counts.edv && r.summary.gas <= real.counts.gas, JSON.stringify(r.summary));
  check(st + ' real: nobody with a 7-day call-out/NCNS is on BUD', !r.rows.some(x => x.role === 'BUD' && recent.has(x.name)));
  check(st + ' real: Unrostered only holds recent call-out/NCNS drivers', r.rows.filter(x => x.role === 'Unrostered').every(x => recent.has(x.name)));
});
const pass = results.filter(r => r.ok).length;
fs.writeFileSync(path.join(__dirname, 'engine-results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
console.log(pass + '/' + results.length + ' engine tests passed');
process.exitCode = pass === results.length ? 0 : 1;
