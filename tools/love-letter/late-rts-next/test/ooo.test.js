// Out-of-order completion tests for the staged late-rts-core (ooo). SYNTHETIC stop data only: tonight's raw captures were deleted.
const O = require('/workspace/lrts-switch/core/late-rts-core.orig.js'), N = require('../pipeline/late-rts-core.js');
const M = require('./sample/make-sample.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' :: ' + extra : '')); }
const MIN = 60000;

// in-order sample data: identical output (apart from nothing) for both stations, pre and live
for (const st of ['DII5', 'DII4']) for (const mode of ['pre', 'live']) {
  const b = M.build(st, '2026-12-08', mode, Date.parse(mode === 'pre' ? '2026-12-08T13:45:00Z' : '2026-12-08T22:00:00Z'), {});
  const a = O.buildSnapshot(JSON.parse(JSON.stringify(b.raw)), b.ctx), c = N.buildSnapshot(JSON.parse(JSON.stringify(b.raw)), b.ctx);
  // the old core still has the "clock-in matched" note and the old wording of the sign-out note; ignore sheetNotes in this comparison
  [a, c].forEach(x => { if (x.sources) delete x.sources.sheetNotes; });
  check('in-order sample ' + st + ' ' + mode + ': staged core gives identical snapshot (apart from the sign-out notes)', JSON.stringify(a) === JSON.stringify(c));
}

// synthetic route builder
function route(code, n, per, donePlan, capturedAfterLastMin) {
  const dep = Date.parse('2026-12-07T17:10:00Z');
  const stops = [];
  for (let k = 1; k <= n; k++) stops.push({ seq: k, drop: true, status: 'PENDING', pe: dep + k * per * MIN, ae: null });
  let t = dep + 10 * MIN;
  donePlan.forEach(seg => { for (let k = seg[0]; k <= seg[1]; k++) { t += (seg[2] || per) * MIN; stops[k - 1].status = 'COMPLETE'; stops[k - 1].ae = t; } });
  const now = t + capturedAfterLastMin * MIN;
  const raw = { station: 'DII5', day: '2026-12-07', mode: 'live', pulledAt: now,
    routes: [{ routeId: 'S1', routeCode: code, serviceTypeName: 'Standard Parcel - Large Van', routeDuration: n * per * 60, lat: 41.5, lng: -86.3, transporterIds: ['S-T1'], plannedDepartureTime: dep, blockMin: 600 }],
    drivers: { 'S-T1': 'Sample Driver Synthetic' },
    details: { [code]: { plannedDepartureTime: dep, plannedRtsTime: dep + n * per * MIN + 20 * MIN, routeStatus: 'IN_PROGRESS', stops } } };
  const ctx = { history: { byId: { 'S-T1': { name: 'Sample Driver Synthetic', eff: 0, routeDays: 10 } } }, standups: null, standupsAvailable: false };
  return { raw, ctx, now };
}
const run = (C, r) => C.buildSnapshot(JSON.parse(JSON.stringify(r.raw)), r.ctx, r.now).routes[0];
const f = x => new Date(x).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });

// Case A: went back. Completed 1-40 in order, jumped to 61-100, then back to 41-45. Open: 46-60 and 101-120 (35 stops).
const A = route('CX340S', 120, 4, [[1, 40, 4.2], [61, 100, 4.2], [41, 45, 5.2]], 5);
const aO = run(O, A), aN = run(N, A);
console.log('A old:', aO.live.done + '/' + aO.live.total, 'ratio', aO.live.ratio, 'proj', f(aO.projOut), 'margin', aO.margin, aO.risk);
console.log('A new:', aN.live.done + '/' + aN.live.total, 'ratio', aN.live.ratio, 'proj', f(aN.projOut), 'margin', aN.margin, aN.risk);
check('A went-back: done count unchanged (85/120)', aO.live.done === 85 && aN.live.done === 85);
check('A went-back: old method uses history pace only (span distorted), new uses today\'s pace', aO.live.todayRatio == null && aN.live.todayRatio != null);
check('A went-back: new projection is earlier than old (skipped-ahead completed stops no longer counted as remaining)', aN.projOut < aO.projOut, Math.round((aO.projOut - aN.projOut) / MIN) + ' min earlier');
check('A went-back: position still the actual last completed stop / route center rule unchanged', aO.pos.src === aN.pos.src);

// Case B: jumped ahead. Completed 1-30 then 71-80 (skipped 31-70). Last completion is far along in sequence.
const B = route('CX341S', 120, 4, [[1, 30, 4.2], [71, 80, 4.2]], 5);
const bO = run(O, B), bN = run(N, B);
console.log('B old:', bO.live.done + '/' + bO.live.total, 'todayRatio', bO.live.todayRatio, 'ratio', bO.live.ratio, 'proj', f(bO.projOut), 'margin', bO.margin, bO.risk);
console.log('B new:', bN.live.done + '/' + bN.live.total, 'todayRatio', bN.live.todayRatio, 'ratio', bN.live.ratio, 'proj', f(bN.projOut), 'margin', bN.margin, bN.risk);
check('B jumped-ahead: new counts skipped stops 31-70 as remaining, so projection is later than old', bN.projOut > bO.projOut, Math.round((bN.projOut - bO.projOut) / MIN) + ' min later');

// Case C: in order synthetic
const Cc = route('CX342S', 120, 4, [[1, 60, 4.2]], 5);
const cO = run(O, Cc), cN = run(N, Cc);
// Dec 13 2026: clock-in is now departure - 40 (the old reference core used departure - 15 with no sheet), so only the margin moves, by exactly 25 min
// Dec 13 2026 rebuild: projection and margin now follow the 4-view day math, so only the progress numbers are compared with the old reference core
check('C in-order synthetic: identical progress numbers (done, total, today ratio, last stop, minutes behind)', ['done', 'total', 'todayRatio', 'lastAt', 'behindMin'].every(k => cO.live[k] === cN.live[k]), 'margin ' + cO.margin + '/' + cN.margin);

// Case D: finished route but last completion by time is an early-sequence stop
const D = route('CX343S', 60, 4, [[1, 20, 4.2], [31, 60, 4.2], [21, 30, 4.2]], 5);
D.raw.details.CX343S.routeStatus = 'COMPLETED';
const dO = run(O, D), dN = run(N, D);
check('D finished out-of-order: both Done, same projection', dO.risk === 'done' && dN.risk === 'done' && dO.projOut === dN.projOut);

const pass = results.filter(r => r.ok).length;
console.log(pass + '/' + results.length + ' passed');
process.exit(pass === results.length ? 0 : 1);
