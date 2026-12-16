// Dec 13 2026 rebuild: the 4 views (CX322 real numbers), day targets, rescues (per-stop driver) and wrong-route swaps (synthetic stop data).
const fs = require('fs'), cp = require('child_process'), path = require('path');
const N = require('../pipeline/late-rts-core.js'), RECS = require('../pipeline/lr-recs.js');
const results = []; const MIN = 60000;
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' :: ' + extra : '')); }
const hm = (ms, tz) => new Date(ms).toLocaleTimeString('en-US', { timeZone: tz || 'America/New_York', hour: 'numeric', minute: '2-digit' });

// ---- CX322, Dec 13 2026 (real Cortex capture, rebuilt by work/recompute.js) ----
const W = path.join(__dirname, '..', '..', 'work');
if (fs.existsSync(path.join(W, 'recompute.js')) && fs.existsSync('/workspace/ops-center-build/late-rts/history/2026-12-13')) {
  cp.execFileSync('node', [path.join(W, 'recompute.js')], { stdio: 'ignore' });
  const P = JSON.parse(fs.readFileSync(path.join(W, 'new-DII5-pre.json'))), L = JSON.parse(fs.readFileSync(path.join(W, 'new-DII5-live.json')));
  const p = N.expandViews(P.routes.find(o => o.code === 'CX322')), l = N.expandViews(L.routes.find(o => o.code === 'CX322'));
  check('stored views are compact (view 3 stored as sameAs 2 when equal)', JSON.stringify(JSON.parse(fs.readFileSync(path.join(W, 'new-DII5-pre.json'))).routes.find(o => o.code === 'CX322').views[3]) === '{"sameAs":2}');
  check('CX322 R = floor(31311 s) = 521; clock-in 11:35 AM (dep 12:15 - 40); limit 9:35 PM', p.routedMin === 521 && hm(p.clockIn) === '11:35 AM' && hm(p.limit) === '9:35 PM');
  check('CX322 view 1 (pre, unadjusted): 606 min, 101%, margin -6, out 9:41 PM', p.views[1].day === 606 && p.views[1].pct === 101 && p.views[1].margin === -6 && hm(p.views[1].projOut) === '9:41 PM', JSON.stringify([p.views[1].day, p.views[1].pct, p.views[1].margin]));
  check('CX322 view 2 (pre, adjusted +39.9, full scorecard efficiency, t253u): 645.9 min, 107.7%, margin -46, out 10:20 PM', p.views[2].day === 645.9 && p.views[2].pct === 107.7 && p.views[2].margin === -46 && hm(p.views[2].projOut) === '10:20 PM');
  check('CX322 view 3 = view 2', p.views[3].day === p.views[2].day && p.views[3].margin === p.views[2].margin);
  check('pre-loadout auto view is 2, no view 4', p.view === 2 && !p.views[4]);
  const v = l.views[4];
  check('CX322 live 8:31 PM auto view 4 (after 2 PM)', l.view === 4);
  check('CX322 view 4: ratio 1.16, planned left 7.7, stem 66.1 unscaled, route 567.9, break 0.6, day 623.5, 103.9%, margin -24, out 9:58 PM',
    v.ratio === 1.16 && v.plannedLeftMin === 7.7 && v.stemMin === 66.1 && v.routeMin === 567.9 && v.breakMin === 0.6 && v.day === 623.5 && v.pct === 103.9 && v.margin === -24 && hm(v.projOut) === '9:58 PM', JSON.stringify(v).slice(0, 300));
  check('Moonwood: projOut - breakAdded = projected return + 15 RTS (within 1 min; breakAdded is stored in whole minutes)', Math.abs((l.projOut - l.live.breakAdded * MIN) - (v.projReturn + 15 * MIN)) < MIN);
} else console.log('SKIP CX322 real-data checks (history or work/recompute.js missing)');

// ---- day targets ----
check('targets: 10-hr 600, 8-hr 480, nursery L1-L3 465/519/557, 8-hr nursery L1 = round(420 x frac) + 60',
  RECS.target({ blockHrs: 10 }) === 600 && RECS.target({ blockHrs: 8 }) === 480 && [1, 2, 3].map(n => RECS.target({ blockHrs: 10, nurseryLevel: n })).join() === '465,519,557'
  && RECS.target({ blockHrs: 8, nurseryLevel: 1 }) === Math.round(420 * RECS.CFG.NURSERY_FRAC[1]) + 60);

// ---- synthetic routes ----
const DEP = Date.parse('2026-12-07T17:10:00Z');   // 12:10 PM ET
function mkRoute(code, tids, n, per) { const stops = []; const off = code.charCodeAt(4) || 0;   // each synthetic route has its own location, like real routes
  for (let k = 1; k <= n; k++) stops.push({ seq: k, drop: true, status: 'NOT_STARTED', pe: DEP + k * per * MIN, ae: null, tid: tids[0], lat: 41.5 + off / 100, lng: -86.3 - k / 1000 });
  return { r: { routeId: 'S-' + code, routeCode: code, serviceTypeName: 'Standard Parcel - Large Van', routeDuration: (n * per + 20) * 60, lat: 41.5, lng: -86.3, transporterIds: tids, plannedDepartureTime: DEP, blockMin: 600 },
    d: { plannedDepartureTime: DEP, plannedRtsTime: DEP + (n * per + 20) * MIN, routeStatus: 'IN_PROGRESS', stops } }; }
function complete(rt, from, to, every, startAt, tid) { let t = startAt; for (let k = from; k <= to; k++) { t += every * MIN; const s = rt.d.stops[k - 1]; s.status = 'COMPLETE'; s.ae = t; if (tid) s.tid = tid; } return t; }
function snap(rts, now, drivers, byId) { const raw = { station: 'DII5', day: '2026-12-07', mode: 'live', pulledAt: now, routes: rts.map(x => x.r), drivers, details: {} };
  rts.forEach(x => raw.details[x.r.routeCode] = x.d);
  const S = N.buildSnapshot(JSON.parse(JSON.stringify(raw)), { history: { byId, byName: {}, window: 'scorecard' }, standups: null, standupsAvailable: false }, now); S.routes.forEach(N.expandViews); return S; }
const drivers = { T1: 'Freddy Sample', T2: 'Rita Rescuer', T3: 'Sam Third', T4: 'Una Unassigned' };
const byId = { T1: { eff: 20, routeDays: 20 }, T2: { eff: -5, routeDays: 20 }, T3: { eff: 0, routeDays: 20 } };

// view 3 before 2 PM: 1:30 PM ET, 20 stops done
{ const a = mkRoute('CX901', ['T1'], 120, 4); const t = complete(a, 1, 20, 4.4, DEP + 5 * MIN);
  const o = snap([a], Date.parse('2026-12-07T18:30:00Z'), drivers, byId).routes[0];
  check('on the road before 2 PM: auto view 3, identical to view 2', o.view === 3 && o.views[3].day === o.views[2].day && o.margin === o.views[3].margin); }

// rescue: Freddy's last 30 of 120 stops rescued by Rita (route lists both drivers; rescued stops carry Rita's id)
function rescueCase(withTid) {
  const a = mkRoute('CX902', ['T1', 'T2'], 120, 4); let t = complete(a, 1, 60, 4.4, DEP + 5 * MIN, 'T1');
  for (let k = 91; k <= 120; k++) a.d.stops[k - 1].tid = 'T2';
  complete(a, 91, 100, 3, t - 30 * MIN, 'T2');                  // Rita already did 10 of them
  if (!withTid) a.d.stops.forEach(s => delete s.tid);
  return snap([a], t + 2 * MIN, drivers, byId).routes[0]; }
{ const o = rescueCase(true), x = rescueCase(false), v = o.views[4], vx = x.views[4];
  console.log('rescue with tid:', o.live.done + '/' + o.live.total, JSON.stringify(o.live.rescue), 'v4', JSON.stringify({ day: v.day, ratio: v.ratio, left: v.plannedLeftMin, stem: v.stemMin, brk: v.breakMin, last: hm(v.projLast) }));
  console.log('same route, no per-stop driver:', x.live.done + '/' + x.live.total, 'v4', JSON.stringify({ day: vx.day, ratio: vx.ratio, left: vx.plannedLeftMin, stem: vx.stemMin }));
  check('rescue: 30 rescued stops out of counts (60/90), rescuer named, separable', o.live.total === 90 && o.live.done === 60 && o.live.rescue.stops === 30 && o.live.rescue.separable && o.live.rescue.by[0] === 'Rita Rescuer');
  check('rescue: pace from Freddy\'s own stops only (1.1)', v.ratio === 1.1);
  check('rescue: remaining planned = his 30 open stops (120 min), not 60 open', v.plannedLeftMin === 120);
  check('rescue: stem stays the ORIGINAL planned stem (RTS - planned stop 120 = 20 min), unscaled', v.stemMin === 20);
  check('rescue: break prorated on the reduced remaining time', Math.abs(v.breakMin - 30 * v.remainingMin / (v.deliveredMin + v.remainingMin)) < 0.11);
  check('rescue: Freddy keeps his scorecard modifier on the 2-driver route', o.hist && o.hist.eff === 20);
  check('no per-stop driver: rescued stops still count (old behaviour), flagged not separable', x.live.total === 120 && x.live.rescue && x.live.rescue.separable === false);
  check('rescue lowers the projected day', v.day < vx.day); }

// wrong-route swap: Cortex has Freddy on CX903 and Rita on CX904, but each is delivering the other's route
{ const a = mkRoute('CX903', ['T1'], 60, 5), b = mkRoute('CX904', ['T2'], 60, 5);
  const ta = complete(a, 1, 20, 5, DEP + 5 * MIN, 'T2'), tb = complete(b, 1, 20, 5, DEP + 5 * MIN, 'T1');
  const S = snap([a, b], Math.max(ta, tb) + 3 * MIN, drivers, byId), A = S.routes.find(o => o.code === 'CX903'), B = S.routes.find(o => o.code === 'CX904');
  console.log('swap notes:', JSON.stringify(S.sources.routeNotes), JSON.stringify(S.corrections));
  check('swap: names swapped (Rita on CX903, Freddy on CX904) with a note', A.driver === 'Rita Rescuer' && B.driver === 'Freddy Sample' && S.sources.routeNotes.some(n => /^Swapped: Rita Rescuer now CX903, Freddy Sample now CX904/.test(n)));
  check('swap: scorecard modifier follows the driver', A.hist && A.hist.eff === -5 && B.hist && B.hist.eff === 20);
  check('swap: swapped-out driver\'s open stops are not treated as rescues', A.live.total === 60 && !(A.live.rescue && A.live.rescue.stops)); }
{ // rescue, not swap: last 5 stops mixed (own driver still delivering)
  const a = mkRoute('CX905', ['T1'], 60, 5), b = mkRoute('CX906', ['T2'], 60, 5);
  let t = complete(a, 1, 20, 5, DEP + 5 * MIN, 'T1'); complete(a, 50, 52, 2, t - 6 * MIN, 'T2'); complete(b, 1, 20, 5, DEP + 5 * MIN, 'T2');
  const S = snap([a, b], t + 3 * MIN, drivers, byId);
  check('mixed recent stops: no swap', S.routes.find(o => o.code === 'CX905').driver === 'Freddy Sample' && !S.corrections.length); }
{ // last 5 by a driver on no other route: note only
  const a = mkRoute('CX907', ['T3'], 60, 5); const t = complete(a, 1, 20, 5, DEP + 5 * MIN, 'T4');
  const S = snap([a], t + 3 * MIN, drivers, byId);
  check('doer not on another route: unchanged, note says so', S.routes[0].driver === 'Sam Third' && S.sources.routeNotes.some(n => /CX907: .*Una Unassigned.*Not changed/.test(n))); }
{ // conflict: B's own last stops by a third driver
  const a = mkRoute('CX908', ['T1'], 60, 5), b = mkRoute('CX909', ['T2'], 60, 5);
  const ta = complete(a, 1, 20, 5, DEP + 5 * MIN, 'T2'); complete(b, 1, 20, 5, DEP + 5 * MIN, 'T3');
  const S = snap([a, b], ta + 3 * MIN, drivers, byId);
  check('conflicting evidence: no swap, note', !S.corrections.length && S.sources.routeNotes.some(n => /CX908.*Not changed/.test(n))); }
{ // no per-stop driver in capture: nothing happens
  const a = mkRoute('CX910', ['T1'], 60, 5); a.d.stops.forEach(s => delete s.tid); const t = complete(a, 1, 20, 5, DEP + 5 * MIN);
  const S = snap([a], t + 3 * MIN, drivers, byId);
  check('capture without per-stop driver: no corrections, source says so', !S.corrections.length && S.sources.stopDrivers === 'no per-stop driver in this capture'); }


// ---- rescuer rule (Clifford, t254u): a rescuer is judged only on their own original route ----
function rescuerCase(mode) {   // mode: 'none' (copies absent), 'rc' (copies carry rc CX902), 'norc' (copies without rc, matched by planned time)
  const a = mkRoute('CX902', ['T1', 'T2'], 120, 4); let t = complete(a, 1, 60, 4.4, DEP + 5 * MIN, 'T1');
  for (let k = 91; k <= 120; k++) a.d.stops[k - 1].tid = 'T2';
  const b = mkRoute('CX950', ['T2'], 60, 4); const tb = complete(b, 1, 60, 4, DEP + 5 * MIN, 'T2');   // Rita finished her own route
  b.d.routeStatus = 'COMPLETED';
  const tr = complete(a, 91, 110, 3, tb + 10 * MIN, 'T2');                                         // then rescued 20 of Freddy's last 30
  if (mode !== 'none') for (let k = 91; k <= 120; k++) { const c = Object.assign({}, a.d.stops[k - 1]); c.seq = 100 + k; if (mode === 'rc') c.rc = 'CX902'; b.d.stops.push(c); }
  const S = snap([a, b], tr + 2 * MIN, drivers, byId);
  return { A: S.routes.find(o => o.code === 'CX902'), B: S.routes.find(o => o.code === 'CX950') };
}
{ const base = rescuerCase('none');
  for (const mode of ['none', 'rc', 'norc']) {
    const { A, B } = rescuerCase(mode);
    console.log('rescuer', mode, 'B', B.live.done + '/' + B.live.total, B.risk, JSON.stringify(B.live.rescue), 'v4', B.views[4] && B.views[4].day, '| A', A.live.done + '/' + A.live.total, JSON.stringify(A.live.rescue));
    check('rescuer (' + mode + '): own route stays 60/60 and done, not extended by the rescue', B.live.total === 60 && B.live.done === 60 && B.risk === 'done' && B.live.finished);
    check('rescuer (' + mode + '): same day, pace and latest stop as when no rescued stops are on her route',
      JSON.stringify([B.views[4] && B.views[4].day, B.live.todayRatio, B.live.lastAt, B.margin, B.projOut]) === JSON.stringify([base.B.views[4] && base.B.views[4].day, base.B.live.todayRatio, base.B.live.lastAt, base.B.margin, base.B.projOut]));
    check('rescued route (' + mode + '): Freddy keeps 60/90, rescued stops out', A.live.total === 90 && A.live.done === 60 && A.live.rescue.primary === 'T1');
  }
  const rc = rescuerCase('rc').B; check('rescuer (rc): 30 foreign stops reported as left out', rc.live.rescue && rc.live.rescue.foreign === 30, JSON.stringify(rc.live.rescue));
}
{ // rescuer still delivering her own route, with rescued stops (rc) mixed in and done later than her own last stop
  const a = mkRoute('CX902', ['T1', 'T2'], 120, 4); complete(a, 1, 60, 4.4, DEP + 5 * MIN, 'T1');
  for (let k = 91; k <= 120; k++) a.d.stops[k - 1].tid = 'T2';
  const b = mkRoute('CX950', ['T2'], 60, 4); const tb = complete(b, 1, 40, 4.4, DEP + 5 * MIN, 'T2');
  const tr = complete(a, 91, 100, 3, tb + 5 * MIN, 'T2');
  const clean = snap([a, b], tr + 2 * MIN, drivers, byId).routes.find(o => o.code === 'CX950');
  for (let k = 91; k <= 120; k++) { const c = Object.assign({}, a.d.stops[k - 1]); c.seq = 100 + k; c.rc = 'CX902'; b.d.stops.push(c); }
  const mixed = snap([a, b], tr + 2 * MIN, drivers, byId).routes.find(o => o.code === 'CX950');
  console.log('rescuer mid-route clean', clean.live.done + '/' + clean.live.total, clean.views[4] && clean.views[4].day, 'mixed', mixed.live.done + '/' + mixed.live.total, mixed.views[4] && mixed.views[4].day);
  check('rescuer mid-route: rescued stops on her route do not change count, latest stop, pace or day',
    mixed.live.total === 60 && mixed.live.done === 40 && mixed.live.lastAt === clean.live.lastAt && mixed.live.todayRatio === clean.live.todayRatio && mixed.views[4].day === clean.views[4].day && mixed.risk !== 'done');
}

fs.writeFileSync(path.join(__dirname, 'views-results.json'), JSON.stringify(results, null, 1));
const bad = results.filter(r => !r.ok).length; console.log(results.length - bad + '/' + results.length + ' passed'); process.exit(bad ? 1 : 0);
