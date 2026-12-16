// Unit tests for pipeline/late-rts-core.js. EXAMPLE DATA ONLY.
const fs = require('fs');
const C = require('../pipeline/late-rts-core.js'), M = require('./sample/make-sample.js'), F = require('./fixtures.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' :: ' + extra : '')); }
const MIN = 60000, cx = S => S.routes.filter(o => !o.addon);

// helpers
check('wallToMs: 11:15 AM ET on Dec 8 = 16:15Z', C.wallToMs('2026-12-08', '11:15 AM', 'America/New_York') === Date.parse('2026-12-08T16:15:00Z'));
check('wallToMs: 12:05 PM CT on Dec 8 = 18:05Z', C.wallToMs('2026-12-08', '12:05 PM', 'America/Chicago') === Date.parse('2026-12-08T18:05:00Z'));
check('wallToMs: summer (EDT) 10:50 AM = 14:50Z', C.wallToMs('2026-07-08', '10:50 AM', 'America/New_York') === Date.parse('2026-07-08T14:50:00Z'));
check('nameKey: accents, suffix, middle name', C.nameKey('José  Luis García Jr.') === 'jose|garcia' && C.nameKey('jose garcia') === 'jose|garcia');
check('areaName: town or "~N mi DIR of Town"', /^(\S.*|~\d+ mi (N|NE|E|SE|S|SW|W|NW) of .+)$/.test(C.areaName({ lat: 41.3, lng: -85.95 })) && !/undefined/.test(C.areaName({ lat: 41.3, lng: -85.95 })));
check('routeKind: nursery = 10h block, AmFlex = add-on', C.routeKind({ serviceTypeName: 'Nursery Route Level 3 - Rivian', blockMin: 480 }).blockHrs === 10 && C.routeKind({ serviceTypeName: 'AmFlex Vehicle', routeCode: 'AX1' }).addon);

// DII5 pre-loadout (stand-ups from the sign-out sheet)
const P5 = F.snap('DII5', 'pre');
check('DII5 pre: TX routes left out', !P5.routes.some(o => /^TX/.test(o.code)));
check('DII5 pre: AmFlex shown, not scored', P5.routes.some(o => o.addon && o.margin == null && o.risk === 'none') && P5.summary.addons === 1);
check('DII5 pre: clock-in = Cortex planned departure for every CX route (sign-out sheet not used)', cx(P5).every(o => o.clockInSrc === 'cortex-departure' && o.clockInMatch === null && o.sheetStandup === null));
check('DII5 pre: clock-in = departure - 40 min (25 load-out + 15 stand-up)', cx(P5).every(o => o.dep - o.clockIn === 40 * MIN));
check('DII5 pre: 10-hour limit = clock-in + 600 min', cx(P5).every(o => o.limit - o.clockIn === 600 * MIN));
const withHist = cx(P5).find(o => o.hist), noHist = cx(P5).find(o => !o.hist);
const effAdj = withHist.hist.eff;   // t253u: full scorecard efficiency, no shrink
// Dec 13 2026 rebuild: day = 15 stand-up + 25 loadout + Cortex route + 15 RTS + 30 break (= routed + 85), view 2 adds the full scorecard efficiency
check('projection (view 2) = clock-in + routed + 85 + full scorecard efficiency', Math.abs(withHist.projOut - (withHist.clockIn + (P5.routes.find(o => o.code === withHist.code).routedMin + 85 + effAdj) * MIN)) < MIN);
check('driver without scorecard history: plan only (routed + 85)', noHist && /^plan/.test(noHist.projBasis) && Math.abs(noHist.projOut - (noHist.clockIn + (noHist.routedMin + 85) * MIN)) < MIN, noHist && noHist.projBasis);
const tier = m => { if (m == null) return 'none'; const o = -Math.round(m); return o >= 60 ? 'high' : o >= 20 ? 'watch' : Math.round(m) <= 20 ? 'low' : 'ok'; };
check('risk (t261u): High = 60+ over, Watch = 20-59 over, Low risk = 20 under to 19 over, On track = more than 20 to spare', cx(P5).every(o => o.risk === 'done' || o.risk === tier(o.margin)));
check('risk cutoffs are constants: HIGH_MIN_OVER 60, WATCH_MIN_OVER 20, LOW_MAX_SPARE 20', C.CFG.HIGH_MIN_OVER === 60 && C.CFG.WATCH_MIN_OVER === 20 && C.CFG.LOW_MAX_SPARE === 20);
{ const b = [[-61,'high'],[-60,'high'],[-59.4,'watch'],[-59,'watch'],[-20,'watch'],[-19.6,'watch'],[-19.4,'low'],[-19,'low'],[-1,'low'],[0,'low'],[19,'low'],[20,'low'],[20.4,'low'],[21,'ok'],[45,'ok'],[null,'none']];
  check('riskFor boundaries: ' + b.map(x => x[0] + '=' + x[1]).join(', '), b.every(x => C.riskFor(x[0]) === x[1]), b.map(x => x[0] + '->' + C.riskFor(x[0])).join(', ')); }
check('summary has all four tier counts', ['high','watch','low','ok'].every(k => P5.summary[k] === cx(P5).filter(o => o.risk === k).length) && P5.summary.low + P5.summary.ok > 0);
check('missing blockDuration defaults to a known 10h block', C.routeKind({ serviceTypeName: 'Standard Parcel - Large Van' }).blockHrs === 10 && C.routeKind({ serviceTypeName: 'Standard Parcel - Large Van' }).blockKnown === true);
check('explicit 480 non-nursery still reads as 8h (leftover Cortex value)', C.routeKind({ serviceTypeName: 'Standard Parcel - Large Van', blockMin: 480 }).blockHrs === 8);
check('AmFlex with no blockMin is not defaulted to 10h', C.routeKind({ serviceTypeName: 'AmFlex Vehicle', routeCode: 'AX1' }).blockHrs == null);
check('DII5 sample: every CX route has a known 10h block and pct uses 540', cx(P5).every(o => o.blockHrs === 10 && o.blockKnown && o.pct === Math.round(100 * o.routedMin / 540)));
check('summary counts match routes (no invented numbers)', P5.summary.high === cx(P5).filter(o => o.risk === 'high').length && P5.summary.watch === cx(P5).filter(o => o.risk === 'watch').length && P5.summary.cxRoutes === cx(P5).length);
check('slow driver flagged with scorecard reason', cx(P5).some(o => o.hist && o.hist.eff >= 60 && o.reasons.some(r => /scorecard/.test(r))));
check('DII5 pre: at least one zone, named by town', P5.zones.length >= 1 && P5.zones.every(z => z.area && !/undefined/.test(z.area)));
check('possible sweeper areas: ranked, named, with a reason and no count cap', P5.recs.areas.length >= 1 && P5.recs.areas.every((a, i) => a.n === i + 1 && a.area && !/undefined/.test(a.area) && a.why && a.minutesNeeded > 0 && (a.high + a.watch) <= a.routes.length));   // retune v2: a member can be above the line with 20+ min left; t261u: an area can have no High/Watch route at all (Koontz Lake), so no >= 1 requirement
check('possible sweeper areas: worst overage or watch margin is in the reason', P5.recs.areas.every(a => /10-hour limit/.test(a.why)));
check('summary has no sweeper count', P5.summary.sweepers === undefined);
const sw = P5.recs.swaps, byCode = Object.fromEntries(P5.routes.map(o => [o.code, o]));
check('swaps: suggested', sw.length > 0 && sw.length <= 8);
check('swaps (Dec 13 2026): any wave, CX only, same block length, no nursery / locked / 2-driver routes', sw.every(s => { const a = byCode[s.swap[0]], b = byCode[s.swap[1]]; return /^CX/.test(a.code) && /^CX/.test(b.code) && a.blockHrs === b.blockHrs && !a.nurseryLevel && !b.nurseryLevel && !a.swapLocked && !b.swapLocked && a.transporterIds.length === 1 && b.transporterIds.length === 1; }));
check('swaps: margins follow the driver (d on x = d.margin + d.routed - x.routed)', sw.every(s => { const a = byCode[s.swap[0]], b = byCode[s.swap[1]]; return Math.abs(s.after[b.code] - (a.margin + a.routedMin - b.routedMin)) <= 1 && Math.abs(s.after[a.code] - (b.margin + b.routedMin - a.routedMin)) <= 1; }));
check('summary avgRoutedMin leaves out nursery routes', (() => { const rs = P5.routes.filter(o => !o.addon && !o.nurseryLevel && o.routedMin != null); return P5.summary.avgRoutedMin === Math.round(rs.reduce((t, o) => t + o.routedMin, 0) / rs.length); })());
check('swaps: worst margin improves 10+ min, or keeps a slow driver near the station without going under 20', sw.every(s => { const bmin = Math.min(...Object.values(s.before)), amin = Math.min(...Object.values(s.after)); return amin >= bmin + 10 || (/closer to the station/.test(s.why) && amin >= Math.min(bmin, 20)); }));
check('swaps: a route is used once', new Set(sw.flatMap(s => s.swap)).size === sw.length * 2);
check('no sign-out notes: sheet not used, no standupNote, no sheetNotes', /^not used/.test(P5.sources.standups) && !P5.sources.standupNote && P5.sources.sheetNotes.length === 0);
check('DII5 sample: clockIn source counts (old sheet counters kept at 0 for schema compatibility)', P5.sources.clockIn.cortexDeparture === P5.routes.filter(o => o.dep).length && P5.sources.clockIn.other === P5.routes.filter(o => !o.dep).length && P5.sources.clockIn.beforeDepartureMin === 40 && ['standup', 'amazonNoMatch', 'amazonNoSheet', 'amazonBadStandup', 'standupShortName', 'exact', 'bestGuess'].every(k => P5.sources.clockIn[k] === 0));

// DII5 no-match: a driver missing from the sign-out sheet
const b = M.build('DII5', F.DAY, 'pre', F.CLOCK.DII5.pre); b.ctx.standups = b.ctx.standups.filter(s => s.name !== 'Sample Driver Echo');
const NM = C.buildSnapshot(b.raw, b.ctx), nm = NM.routes.find(o => o.driver === 'Sample Driver Echo');
check('driver missing from the sign-out sheet: same clock-in (departure - 40)', nm.clockInSrc === 'cortex-departure' && nm.dep - nm.clockIn === 40 * MIN && nm.clockIn === P5.routes.find(o => o.driver === 'Sample Driver Echo').clockIn);

const bd = M.build('DII5', F.DAY, 'pre', F.CLOCK.DII5.pre); bd.ctx.standups.push({ name: 'sample  driver ALPHA', standup: '9:00 AM', wave: '' });
check('a wrong sign-out row (9:00 AM for a noon departure) cannot move anyone\'s clock-in', (function () { var R = C.buildSnapshot(bd.raw, bd.ctx).routes.find(o => o.driver === 'Sample Driver Alpha'); return R.clockInSrc === 'cortex-departure' && R.dep - R.clockIn === 40 * MIN && R.limit - R.clockIn === 600 * MIN; })());

// DII4 with its sign-out sheet (layout quirks)
const P4 = F.snap('DII4', 'pre'), r4 = c => P4.routes.find(o => o.code === c);
check('DII4: clock-in = departure - 40 for every CX route, sheet rows ignored', cx(P4).every(o => o.clockInSrc === 'cortex-departure' && o.dep - o.clockIn === 40 * MIN) && P4.sources.clockIn.standup === 0);
check('DII4: first-name + initial sheet entries no longer match anything', r4('CX901').clockInSrc === 'cortex-departure' && r4('CX901').clockInMatch === null);
check('DII4: first-name-only sheet entry no longer matches anything', r4('CX903').clockInSrc === 'cortex-departure' && r4('CX903').clockInMatch === null);
check('DII4: PM typo on the sheet ignored (no bad-standup state, clock-in = dep - 40)', r4('CX906').clockInSrc === 'cortex-departure' && r4('CX906').dep - r4('CX906').clockIn === 40 * MIN && r4('CX906').sheetStandup === null);
check('DII4: no sheet note about bad stand-up times', P4.sources.sheetNotes.length === 0);
check('DII4: no standupNote', !P4.sources.standupNote);
check('DII4: times in Central', P4.routes.find(o => o.code === 'CX900').dep === Date.parse('2026-12-08T18:05:00Z'));
check('DII4: scores and recommends', P4.summary.cxRoutes === 16 && P4.recs.swaps.length > 0 && P4.recs.areas.length >= 1);
const bf = M.build('DII4', F.DAY, 'pre', F.CLOCK.DII4.pre); bf.ctx.standups.push({ name: 'Sample', standup: '9:00 AM', wave: '' });
check('extra sheet row (first name only) changes nothing', C.buildSnapshot(bf.raw, bf.ctx).sources.clockIn.cortexDeparture === P4.routes.filter(o => o.dep).length && JSON.stringify(C.buildSnapshot(bf.raw, bf.ctx).routes.map(o => o.clockIn)) === JSON.stringify(P4.routes.map(o => o.clockIn)));
const bst = M.build('DII4', F.DAY, 'pre', F.CLOCK.DII4.pre); bst.ctx.standups = bst.ctx.standups.slice(0, 3);
check('stale/unfilled TODAY tab: no "Only N of M drivers" note any more', C.buildSnapshot(bst.raw, bst.ctx).sources.sheetNotes.length === 0);
check('stale/unfilled TODAY tab: clock-ins identical to the full-sheet run', JSON.stringify(C.buildSnapshot(bst.raw, bst.ctx).routes.map(o => o.clockIn)) === JSON.stringify(P4.routes.map(o => o.clockIn)));
// a station with no sheet configured (how DII4 ran before Dec 7, and any future station)
const N4 = F.snap('DII4', 'pre', { noStandups: true });
check('no sheet configured: every clock-in = departure - 40, Cortex departure', cx(N4).every(o => o.clockInSrc === 'cortex-departure' && o.dep - o.clockIn === 40 * MIN));
check('no sheet: no "not available yet" note (sheet is not needed)', !N4.sources.standupNote && N4.routes.length === P4.routes.length && JSON.stringify(N4.routes.map(o => o.clockIn)) === JSON.stringify(P4.routes.map(o => o.clockIn)));

check('nameKey: apostrophes dropped (O\'Donnell = ODonnell)', C.nameKey("Trevor O'Donnell") === C.nameKey('Trevor ODonnell'));

function byOf(cortex, standups) {
  const idx = C.standupIndex(standups.map(s => typeof s === 'string' ? { name: s, standup: '10:50 AM', wave: '11:15 AM X' } : s), Array.isArray(cortex) ? cortex : [cortex]);
  return (Array.isArray(cortex) ? cortex : [cortex]).map(n => { const m = idx.lookup(n); return m ? m.by : null; });
}
check('fuzzy: Mike = Michael, same last, nickname', byOf('Mike Smith', ['Michael Smith'])[0] === 'nickname');
check('fuzzy: Chris = Christopher', byOf('Chris Johnson', ['Christopher Johnson'])[0] === 'nickname');
check('fuzzy: Tony = Anthony', byOf('Anthony Davis', ['Tony Davis'])[0] === 'nickname');
check('fuzzy: hyphenated / double last name', byOf('Anna GarciaLopez', ['Anna Garcia-Lopez'])[0] === 'hyphenated last');
check('fuzzy: first initial + last', byOf('John Smith', ['J Smith'])[0] === 'first initial + last');
check('fuzzy: spelling on the last name', byOf('Bryan Sanchez', ['Bryan Sanches'])[0] === 'spelling');
check('fuzzy: unique last name with a shortened first', byOf('Abraham Mandujano', ['AB Mandujano'])[0] === 'unique last name');
check('fuzzy: exact match still wins over a nickname', byOf(['Michael Smith', 'Mike Jones'], ['Michael Smith', 'Mike Jones']).every(b => b === 'name'));
const twoDrv = byOf(['Chris Smith', 'Christopher Smith'], ['Christopher Smith']);
check('fuzzy: one standup is never given to two drivers', twoDrv[0] === null && twoDrv[1] === 'name', JSON.stringify(twoDrv));
check('fuzzy: two leftover people with the same last name are not guessed', byOf('John Smith', ['Sarah Smith'])[0] === null);
check('fuzzy: ambiguous nickname + last is left unmatched', byOf('Chris Smith', ['Christopher Smith', 'Christian Smith'])[0] === null);
check('levenshtein / jaro-winkler sanity', C.levenshtein('sanchez', 'sanches') === 1 && C.jaroWinkler('michael', 'michael') === 1 && C.jaroWinkler('martha', 'marhta') > 0.9);


// On the road
const L5 = F.snap('DII5', 'live');
check('live: pace measured on routes with 45+ planned min done', L5.summary.paceRoutes > 0 && L5.summary.avgPace > 0.6 && L5.summary.avgPace < 1.6);
const stalled = L5.routes.find(o => o.code === 'CX908');
check('live: stalled van flagged and lost time added', stalled.live.stalledMin >= 45 && stalled.live.lostMin >= 45 && stalled.reasons.some(r => /No stop completed/.test(r)));
check('live: stalled van shows in alerts', L5.alerts.some(a => a.route === 'CX908'));
check('live: dots at last completed stop', cx(L5).every(o => o.pos && o.pos.src === 'last stop'));
check('live: possible sweeper areas listed', L5.recs.areas.length >= 1 && L5.recs.areas.every(a => a.why && a.area));
check('live: rescues for every high route', L5.recs.rescues.length === L5.summary.high);
check('live: helper has spare time after travel + 30 min overhead', L5.recs.rescues.filter(r => r.helper).every(r => r.helper.spareMin >= 0 && r.helper.travelMin === Math.round(r.helper.mi / 30 * 60)));
check('live: no helper -> says send sweeper', L5.recs.rescues.filter(r => !r.helper).every(r => /sweeper/.test(r.text)));
// finished route
const bl = M.build('DII5', F.DAY, 'live', F.CLOCK.DII5.live); const d0 = bl.raw.details.CX900; d0.stops.forEach(s => { s.status = 'COMPLETE'; s.ae = s.ae || s.pe; });
const FL = C.buildSnapshot(bl.raw, bl.ctx);
check('live: route with all stops done = Done, counts as helper', FL.routes.find(o => o.code === 'CX900').risk === 'done' && FL.summary.done === 1);
// GPS from Cortex if the capture found it
const bg = M.build('DII5', F.DAY, 'live', F.CLOCK.DII5.live); bg.raw.positions = { 'TEST-T001': { lat: 41.6, lng: -86.2, at: F.CLOCK.DII5.live - 2 * MIN } };
const G = C.buildSnapshot(bg.raw, bg.ctx);
check('live: Cortex GPS used when captured', G.routes.find(o => o.code === 'CX901').pos.src === 'gps');
// Amazon flag
const ba = M.build('DII5', F.DAY, 'live', F.CLOCK.DII5.live); ba.raw.routes[3].progressStatus = 'AT_RISK';
check('live: Amazon AT_RISK flag shown as reason', C.buildSnapshot(ba.raw, ba.ctx).routes.find(o => o.code === 'CX903').reasons.some(r => /Amazon flags it at risk/.test(r)));
// timestamps in seconds
const bs = M.build('DII5', F.DAY, 'pre', F.CLOCK.DII5.pre); bs.raw.routes.forEach(r => { if (r.plannedDepartureTime) r.plannedDepartureTime = r.plannedDepartureTime / 1000; });
check('Cortex times in seconds handled', JSON.stringify(C.buildSnapshot(bs.raw, bs.ctx).summary) === JSON.stringify(P5.summary));
// multi-driver / unassigned
const bm = M.build('DII5', F.DAY, 'pre', F.CLOCK.DII5.pre); bm.raw.routes[0].transporterIds = ['TEST-T000', 'TEST-T001']; bm.raw.routes[1].transporterIds = [];
const MM = C.buildSnapshot(bm.raw, bm.ctx);
check('2 drivers on a route: clock-in = departure - 40, no scorecard', MM.routes[0].clockInSrc === 'cortex-departure' && MM.routes[0].dep - MM.routes[0].clockIn === 40 * MIN && !MM.routes[0].hist && MM.routes[0].driver.includes(' + '));
check('no driver on a route: clock-in = departure - 40, driver null', MM.routes[1].clockInSrc === 'cortex-departure' && MM.routes[1].dep - MM.routes[1].clockIn === 40 * MIN && MM.routes[1].driver === null);
// routedMin = whole minutes truncated, like Cortex's route page (CX322 Dec 13: routeDuration 31311 s = 521.85 min shows 8h 41m = 521, not 522)
const bfl = M.build('DII5', F.DAY, 'pre', F.CLOCK.DII5.pre); bfl.raw.routes[0].routeDuration = 31311; bfl.raw.routes[1].routeDuration = 31320; bfl.raw.routes[2].routeDuration = 31319;
const FLR = C.buildSnapshot(bfl.raw, bfl.ctx).routes;
check('routedMin truncates like Cortex: 31311 s -> 521 (not 522), 31320 s -> 522, 31319 s -> 521', FLR[0].routedMin === 521 && FLR[1].routedMin === 522 && FLR[2].routedMin === 521, [FLR[0].routedMin, FLR[1].routedMin, FLR[2].routedMin].join('/'));

// snapshot size (stored in Sheet cells, 45k chars each)
const size = JSON.stringify(L5).length;
check('live snapshot size reasonable (< 400k chars)', size < 400000, size + ' chars');

const pass = results.filter(r => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
fs.writeFileSync(__dirname + '/unit-results.json', JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
process.exit(pass === results.length ? 0 : 1);
