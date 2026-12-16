// pipeline/lr-recs.js: page copy in sync + Dec 13 2026 ground truth (no browser). Real Dec 13/12 snapshots are read from /workspace/late-rts-dec13-verify.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const R = require('../pipeline/lr-recs.js'), C = require('../pipeline/late-rts-core.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra && !ok ? ' :: ' + extra : '')); }
const sync = cp.spawnSync('node', [path.join(__dirname, '../pipeline/sync-recs.js'), '--check'], { encoding: 'utf8' });
check('page copy of lr-recs.js is byte-identical (sync-recs.js --check)', sync.status === 0, sync.stdout);
const DIR = process.env.LR_DEC13 || '/workspace/late-rts-dec13-verify';
const ld = f => JSON.parse(fs.readFileSync(path.join(DIR, 'snap-' + f + '-pre.json'), 'utf8'));
const plan = S => S.routes.map(o => { const c = Object.assign({}, o); if (o.margin != null) { const e = (o.hist && o.hist.effAdj) || 0; c.margin = Math.round(o.margin + e); c.projOut = o.projOut - e * 60000; } return c; });
const mi = R.miles, LL = { DII5: C.CFG.STATIONS.DII5.ll, DII4: C.CFG.STATIONS.DII4.ll };
check('station positions set (DII5 Elkhart, DII4 Crown Point)', mi(LL.DII5, { lat: 41.68, lng: -85.98 }) < 5 && mi(LL.DII4, { lat: 41.42, lng: -87.37 }) < 5);
const d4 = ld('DII4-2026-12-13'), d5 = ld('DII5-2026-12-13');
for (const [b, rs] of [['plan', plan(d4)], ['pace', d4.routes]]) {
  const H = R.hotspots(rs, { basis: b, stationLL: LL.DII4, name: C.areaName }), top = H.areas.slice(0, 2);
  check('DII4 Dec 13 ' + b + ': top 2 = north + southwest', top.some(a => a.center.lat > 41.38) && top.some(a => a.center.lat < 41.25 && a.center.lng < -87.55), JSON.stringify(H.areas.map(a => a.area)));
}
{
  const H = R.hotspots(plan(d5), { basis: 'plan', stationLL: LL.DII5, name: C.areaName });
  // Dec 13 2026 rebuild: whole-day % of 600 with the unchanged 95% / 88% thresholds (Clifford, t255u) -> 3 areas
  check('DII5 Dec 13 plan (whole-day basis): La Porte + Michigan City + South Bend = 3 areas', H.areas.length === 3 && ['La Porte', 'South Bend'].every(n => H.areas.some(a => a.area === n)) && H.areas.filter(a => /Michigan City/.test(a.area)).length === 1, JSON.stringify(H.areas.map(a => a.area)));
  check('DII5 Dec 13 plan (whole-day basis): South Bend area present; isolated CX356 / CX358 still in no area (CX360 is in Plymouth)', H.areas.some(a => mi(a.center, { lat: 41.676, lng: -86.252 }) < 8) && !H.areas.some(a => a.routes.some(c => ['CX356', 'CX358'].includes(c))));
  check('DII5 Dec 13 plan: CX356 / CX360 listed as single routes to watch (CX356 now as a far-out watch flag, retune v2)', ['CX356', 'CX360'].every(c => H.singles.some(s => s.code === c) || (H.flags || []).some(f => f.code === c)), JSON.stringify(H.singles.map(s => s.code)) + ' flags ' + JSON.stringify((H.flags || []).map(f => f.code)));
  const Hp = R.hotspots(d5.routes, { basis: 'pace', stationLL: LL.DII5, name: C.areaName });
  check('DII5 Dec 13 pace: areas differ from plan (pace switch matters)', JSON.stringify(Hp.areas.map(a => a.routes)) !== JSON.stringify(H.areas.map(a => a.routes)), JSON.stringify(Hp.areas.map(a => a.area)));
}
{
  const by = Object.fromEntries(d5.routes.map(o => [o.code, o])), P = R.swapPairs(d5.routes);
  check('DII5 Dec 13: swaps suggested, cross-wave allowed', P.length > 0 && P.some(p => p.crossWave));
  check('DII5 Dec 13: swaps never touch nursery / On-Road Experience / 2-driver routes, each route once', P.every(p => p.swap.every(c => !by[c].nurseryLevel && !by[c].swapLocked && by[c].transporterIds.length === 1)) && new Set(P.flatMap(p => p.swap)).size === P.length * 2);
  check('DII5 Dec 13: every swap improves the worse margin', P.every(p => Math.min(...Object.values(p.after)) > Math.min(...Object.values(p.before))));
}
const pass = results.filter(x => x.ok).length;
console.log('\n' + pass + '/' + results.length + ' passed');
fs.writeFileSync(path.join(__dirname, 'recs-results.json'), JSON.stringify(results, null, 1));
process.exit(pass === results.length ? 0 : 1);
