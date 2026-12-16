// Late RTS Risk: Clifford's labels (Dec 13 2026) on labeled day #1 (test/fixtures/labeled-2026-12-13-*-pre.json, pre-loadout snapshots,
// driver names replaced by placeholders). Runs the shared lr-recs.js logic the page runs, in the three views the page offers:
// planned time (pace off), driver pace on, and driver pace on + "show recommended swaps" (hotspots recomputed on the swapped margins).
// Route numbers below are LABELS for this fixture only; the logic itself has no towns, routes or dates in it.
const fs = require('fs'), path = require('path');
const R = require('../pipeline/lr-recs.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra !== undefined && !ok ? ' :: ' + extra : '')); }
const LL = { DII5: { lat: 41.7166, lng: -86.0108 }, DII4: { lat: 41.4420, lng: -87.3324 } };
const load = st => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/labeled-2026-12-13-' + st + '-pre.json'), 'utf8'));
const plan = S => S.routes.map(o => { const c = Object.assign({}, o); if (o.margin != null) { const e = o.hist && o.hist.effAdj || 0; c.margin = Math.round(o.margin + e); c.projOut = o.projOut - e * 60000; } return c; });
const applied = (S, P) => { const ov = R.applySwaps(S.routes, P); return S.routes.map(o => { const c = Object.assign({}, o), v = ov[o.code]; if (v) { c.driver = v.driver; c.margin = v.margin; c.lenMin = 600 - v.margin; } return c; }); };   // whole day = 600 - margin (Dec 13 2026 rebuild)
function views(st) { const S = load(st), P = R.swapPairs(S.routes, { stationLL: LL[st] }), h = (rs, b) => R.hotspots(rs, { basis: b, stationLL: LL[st] });
  return { S, P, plan: h(plan(S), 'plan'), pace: h(S.routes, 'pace'), sw: h(applied(S, P), 'pace') }; }
const cx = a => a.map(n => 'CX' + n);
const idx = (H, nums) => H.areas.findIndex(a => a.routes.some(c => cx(nums).includes(c)));
const has = (H, nums) => idx(H, nums) >= 0;
const desc = H => H.areas.map(a => 'S' + a.n + '[' + a.routes.join(',') + ']').join(' ') + ' flags ' + (H.flags || []).map(f => f.code).join(',');

// ---------- DII5 ----------
const LP = [310, 322, 311], MC = [305, 306], SB = [281, 283, 286], PLY = [360, 350, 329, 352], NAP = [335, 340, 346, 347, 339], FAR_EAST_OK = [381];
const d5 = views('DII5');
check('DII5 fixture matches what Clifford saw (pace on): 358 = 13, 354 = 61, 345 = 192 min spare', ['CX358', 13, 'CX354', 61, 'CX345', 192].every((v, i, a) => i % 2 || d5.S.routes.find(o => o.code === v).margin === a[i + 1]));
// Dec 13 2026 rebuild: whole-day % of 600, thresholds unchanged (Clifford, t255u): South Bend is circled too
check('DII5 planned time (whole-day basis): Michigan City + La Porte + South Bend circled', has(d5.plan, LP) && has(d5.plan, MC) && has(d5.plan, SB), desc(d5.plan));
check('DII5 pace on: La Porte gets a rescue circle', has(d5.pace, LP), desc(d5.pace));
check('DII5 pace on: Plymouth gets a rescue circle', has(d5.pace, PLY), desc(d5.pace));
check('DII5 pace on: no rescue for the Nappanee cluster (a route there has 192 min spare)', !has(d5.pace, NAP), desc(d5.pace));
const fl = (d5.pace.flags || []).map(f => f.code);
check('DII5 pace on: 356 and 358 flagged as far-out / strong driver (W rings), not just singles', fl.includes('CX356') && fl.includes('CX358') && !d5.pace.singles.some(s => ['CX356', 'CX358'].includes(s.code)), fl.join(','));
check('DII5 pace on: 354 (61 min spare) is not flagged or circled', !fl.includes('CX354') && !has(d5.pace, [354]));
check('DII5 pace on: 381 and the far-east routes get no flag or circle', !fl.includes('CX381') && !has(d5.pace, FAR_EAST_OK));
check('DII5 pace on: 3-5 sweeper areas', d5.pace.areas.length >= 3 && d5.pace.areas.length <= 5, d5.pace.areas.length);
const sw5 = d5.P.flatMap(p => p.swap);
check('DII5 swaps: 360 keeps a swap', sw5.includes('CX360'), sw5.join(','));
check('DII5 swaps: 381 is not swapped', !sw5.includes('CX381'));
check('DII5 swaps: 356 and 358 each get a stronger driver', ['CX356', 'CX358'].every(c => { const p = d5.P.find(q => q.swap.includes(c)); return p && p.after[c] > p.before[c]; }));
const p349 = d5.P.find(p => p.swap.includes('CX349'));
check('DII5 swaps: the fast driver on 349 is not sent off to another part of the map', !p349 || R.miles(...p349.swap.map(c => d5.S.routes.find(o => o.code === c))) <= 5, p349 && p349.swap.join('<>'));
check('DII5 swaps: every pair improves its worse route', d5.P.every(p => Math.min(...Object.values(p.after)) > Math.min(...Object.values(p.before))));
check('DII5 swaps: no route ends below min(its old margin, 30) - 2', d5.P.every(p => p.swap.every(c => p.after[c] >= Math.min(p.before[c], 30) - 2)));
const plyBefore = Math.min(...cx(PLY.concat([349])).map(c => d5.S.routes.find(o => o.code === c).margin));
const swr = applied(d5.S, d5.P), plyAfter = Math.min(...cx(PLY.concat([349])).map(c => swr.find(o => o.code === c).margin));
check('DII5 swaps: Plymouth is not worse after the swaps (worst margin)', plyAfter >= plyBefore, plyBefore + ' -> ' + plyAfter);
check('DII5 swaps on (whole-day basis): La Porte, Plymouth and South Bend all covered', has(d5.sw, LP) && has(d5.sw, PLY) && has(d5.sw, SB), desc(d5.sw));
check('DII5 swaps on: still no Nappanee circle', !has(d5.sw, NAP), desc(d5.sw));
check('DII5 swaps on (whole-day basis): 5 sweeper areas', d5.sw.areas.length === 5, d5.sw.areas.length);

// ---------- DII4 ----------
const SW = [166, 167], NORTH = [181, 180, 179], LOWELL = [175, 176, 172];
const d4 = views('DII4');
check('DII4 pace off: exactly two circles, southwest (Momence) + north (St. John) (earlier baseline)', d4.plan.areas.length === 2 && has(d4.plan, SW) && has(d4.plan, NORTH), desc(d4.plan));
check('DII4 pace off: no circle on the Lowell cluster (nursery + yellows, plenty of spare between them)', !has(d4.plan, LOWELL), desc(d4.plan));
for (const [k, H] of [['pace on', d4.pace], ['pace on + swaps', d4.sw]]) {
  check('DII4 ' + k + ': southwest and north are the top two', [idx(H, SW), idx(H, NORTH)].sort().join() === '0,1', desc(H));
  check('DII4 ' + k + ': a third circle on the Lowell cluster', idx(H, LOWELL) === 2, desc(H));
  check('DII4 ' + k + ': nothing beyond those three', H.areas.length === 3, desc(H));
}
check('DII4: every swap improves its worse route', d4.P.every(p => Math.min(...Object.values(p.after)) > Math.min(...Object.values(p.before))));

// ---------- logic stays general ----------
const src = fs.readFileSync(path.join(__dirname, '../pipeline/lr-recs.js'), 'utf8');
check('lr-recs.js has no route numbers, towns or dates in it', !/CX\d{3}|Plymouth|Porte|Nappanee|Lowell|Momence|2026-12/.test(src));
check('flags carry no driver name in their text', d5.pace.flags.every(f => !/Driver CX/.test(f.why)));

const pass = results.filter(r => r.ok).length;
console.log('\n' + pass + '/' + results.length + ' passed');
fs.writeFileSync(path.join(__dirname, 'labels-results.json'), JSON.stringify(results, null, 1));
process.exit(pass === results.length ? 0 : 1);
