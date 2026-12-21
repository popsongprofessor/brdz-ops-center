/* Pace Check v2: unit + replay tests (pure logic; nothing is sent, no network). Run: node test/unit.test.js */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const S = require('../src/pc-shared.js'), E = require('../pipeline/pc-enrich.js');
const LRP = path.join(__dirname, '..', '..', 'late-rts', 'pipeline');
const C = require(path.join(LRP, 'pace-check-core.js')), LR = require(path.join(LRP, 'late-rts-core.js'));
const FX = path.join(__dirname, 'fixtures');
const results = []; function check(n, ok, x) { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x !== undefined && !ok ? ' :: ' + x : '')); }
const rec = JSON.parse(fs.readFileSync(path.join(FX, 'DII5-dec8-history.json'))), su = JSON.parse(fs.readFileSync(path.join(FX, 'DII5-dec8-standups.json')));
const T3 = LR.wallToMs('2026-12-08', '3:00 PM', 'America/New_York');
const v1 = C.compute({ station: 'DII5', rec, standups: su, T: T3 }), v2 = E.enrich(v1, rec);

/* ---- enrichment keeps v1 intact ---- */
check('v1 core output is not mutated by enrich()', JSON.stringify(v1) === JSON.stringify(C.compute({ station: 'DII5', rec, standups: su, T: T3 })));
check('v2 output: v=2, cfg.behindMin 60, cooldown 120', v2.v === 2 && v2.cfg.behindMin === 60 && v2.cfg.cooldownMin === 120);
check('same routes and same projections as v1', v2.rows.length === v1.rows.length && v2.rows.every((r, i) => r.code === v1.rows[i].code && r.over === v1.rows[i].over && r.projOut === v1.rows[i].projOut));

/* ---- 60-minute cutoff (Clifford: "more than 1 hour late") ---- */
const list = S.behindList([{ station: 'DII5', data: v2 }]);
const flagged = v1.rows.filter(r => r.status === 'flag');
check('Dec 8 3:00 PM replay: 35 past 10 h (v1), 18 more than 60 min past (v2 list)', flagged.length === 35 && list.length === 18, flagged.length + '/' + list.length);
check('every listed driver is > 60 min past; none at or under 60 is listed', list.every(r => r.over > 60) && flagged.filter(r => r.over <= 60).every(r => !list.some(x => x.code === r.code)));
check('list is sorted worst first', list.every((r, i) => !i || list[i - 1].over >= r.over));
check('boundary: over 60 = not behind, over 61 = behind, watch/ok rows can never be behind', !S.isBehind({ status: 'flag', over: 60, projOut: 1 }) && S.isBehind({ status: 'flag', over: 61, projOut: 1 }) && !S.isBehind({ status: 'tooEarly', over: 200 }) && S.isNear({ status: 'flag', over: 60, projOut: 1 }));
check('count.behind / count.near in the v2 output match the list', v2.count.behind === 18 && v2.count.near === 17, JSON.stringify(v2.count));

/* ---- why (auto-detected) ---- */
const by = {}; list.forEach(r => { by[r.code] = r; });
check('CX313 (Bryan B.): pace too slow only; NOT a late start (left 57 min after stand-up + 40, but reached the first stop 5 min early) since Dec 14 2026', by.CX313 && by.CX313.reasons.map(x => x.key).join() === 'pace' && by.CX313.lateMin === -5 && by.CX313.lateStart === false, by.CX313 && JSON.stringify([by.CX313.reasons, by.CX313.lateMin]));
check('CX292 (Dakota M.): NOT a late start under the Dec 15 rule (planned first stop skipped, but another stop was reached at 12:17 PM, 8 min after the 12:08 PM planned first-stop time)', by.CX292 && !by.CX292.reasons.some(x => x.key === 'late') && by.CX292.lateStart === false && by.CX292.lateMin === 8, by.CX292 && JSON.stringify([by.CX292.reasons, by.CX292.lateMin]));
const lateRow = v2.rows.find(r => r.code === 'CX320');
check('CX320 (Kaelyn S.): late start, first arrival 1:59 PM vs planned first-stop time 1:24 PM (35 min)', lateRow && lateRow.lateStart === true && lateRow.lateMin === 35 && S.reasonsFor(lateRow).some(x => x.key === 'late' && x.label === 'Late start' && x.detail === "First stop reached 1:59 PM, 35 min after Amazon's planned first-stop time (1:24 PM)"), lateRow && JSON.stringify([lateRow.lateMin, S.reasonsFor(lateRow)]));
check('no reason label says "Late departure" any more', list.every(r => r.reasons.every(x => !/departure/i.test(x.label))));
check('CX307: pace too slow, detail names stops/hr vs plan and the pace needed', by.CX307 && by.CX307.reasons[0].key === 'pace' && /21\.3 stops\/hr vs Amazon's plan of 38\.1\/hr; needs about 30\.9\/hr/.test(by.CX307.reasons[0].detail), by.CX307 && by.CX307.reasons[0].detail);
check('every listed driver has at least one reason', list.every(r => r.reasons.length >= 1));
check('"lost time earlier" only when no other reason', S.reasonsFor({ pace: 99, lateStart: false, gaps: { lostMin: 0 }, behind: 30 }).map(x => x.key).join() === 'earlier' && S.reasonsFor({ pace: 80, sph: 20, planSph: 25 }).every(x => x.key !== 'earlier'));
check('pace boundary: 95% is fine, 94% is too slow', !S.reasonsFor({ pace: 95 }).some(x => x.key === 'pace') && S.reasonsFor({ pace: 94 }).some(x => x.key === 'pace'));
check('gaps reason needs 20+ min lost in long gaps', !S.reasonsFor({ pace: 99, gaps: { count: 1, lostMin: 19 } }).some(x => x.key === 'gaps') && S.reasonsFor({ pace: 99, gaps: { count: 1, lostMin: 20 } }).some(x => x.key === 'gaps'));

/* ---- gap detection on synthetic routes ---- */
const mid = 0, min = 60000;
function route(actualGaps, plannedGap, extraPending) {   // first stop at 600 min; drops every plannedGap planned
  const stops = [{ seq: 0, drop: false, pe: 590 * min, ae: 590 * min }]; let pe = 600 * min, ae = 600 * min;
  stops.push({ seq: 1, drop: true, pe, ae });
  actualGaps.forEach((g, i) => { pe += plannedGap * min; ae += g * min; stops.push({ seq: i + 2, drop: true, pe, ae }); });
  for (let k = 0; k < (extraPending || 0); k++) { pe += plannedGap * min; stops.push({ seq: stops.length, drop: true, pe }); }
  return { stops, last: ae };
}
{ const r = route([3, 3, 3, 3], 3, 5), g = E.gapsFor({ stops: r.stops }, r.last + 2 * min, mid);
  check('on-plan route: no long gaps', g.count === 0 && g.lostMin === 0, JSON.stringify(g)); }
{ const r = route([3, 3, 22, 3, 3], 3, 5), g = E.gapsFor({ stops: r.stops }, r.last + 2 * min, mid);
  check('one 22-min gap (19 over plan, not a break): 1 long gap, 19 min lost, longest 22', g.count === 1 && g.lostMin === 19 && g.longestMin === 22, JSON.stringify(g)); }
{ const r = route([3, 33, 3, 3], 3, 5), g = E.gapsFor({ stops: r.stops }, r.last + 2 * min, mid);
  check('one 33-min gap = the 30-min break, not a long gap', g.count === 0 && g.breakAt !== null, JSON.stringify(g)); }
{ const r = route([3, 70, 3, 3], 3, 5), g = E.gapsFor({ stops: r.stops }, r.last + 2 * min, mid);
  check('a 70-min "break" still counts the 40 min beyond the break as a long gap', g.count === 1 && g.lostMin === 37 && g.longestMin === 70, JSON.stringify(g)); }
{ const r = route([3, 20, 20, 3], 3, 5), g = E.gapsFor({ stops: r.stops }, r.last + 2 * min, mid);
  check('two 20-min gaps: 2 long gaps, 34 min lost (gaps reason fires)', g.count === 2 && g.lostMin === 34 && S.reasonsFor({ pace: 99, gaps: g }).some(x => x.key === 'gaps'), JSON.stringify(g)); }
{ const r = route([3, 3], 3, 5), g = E.gapsFor({ stops: r.stops }, r.last + 40 * min, mid);
  check('sitting on a stop for 40 min right now = a current stall (stalledMin 40)', g.stalledMin === 40 && g.count === 1 && g.lostMin === 37, JSON.stringify(g)); }
{ const r = route([3, 3], 3, 0), g = E.gapsFor({ stops: r.stops }, r.last + 90 * min, mid);
  check('a finished route is never "stalled"', g.stalledMin === 0, JSON.stringify(g)); }

/* ---- pace needed ---- */
check('needSph: 60 stops left, 3 h available before the last-stop deadline = 20/hr', E.needSph({ total: 100, done: 40, limit: 1200, driveBack: 30, brkAdd: 0 }, 1200 - 45 - 180) === 20);
check('needSph: no time left = null', E.needSph({ total: 100, done: 40, limit: 1200, driveBack: 30, brkAdd: 30 }, 1190) === null);

/* ---- driver text: why, how far, projected finish, speed up ---- */
const t313 = S.driverText(by.CX313, { asOfTxt: v2.asOfTxt });
check('text names the route, stops done, projected finish with zone, how far past 10 h', /CX313/.test(t313) && /29 of 175 stops/.test(t313) && /finish around 12:39 AM ET/.test(t313) && /3 h 49 min past your 10-hour mark/.test(t313), t313);
check('text says WHY (pace only; CX313 is not a late start)', /Why: your pace is 21\.8 stops\/hr vs Amazon's plan of 30\.1\/hr\./.test(t313) && !/late/.test(t313), t313);
const t320 = S.driverText(Object.assign({}, lateRow, { station: 'DII5', zone: 'ET', reasons: S.reasonsFor(lateRow) }), { asOfTxt: v2.asOfTxt });
check('late-start text says "you reached your first stop about N min after Amazon\'s planned first-stop time"', /you reached your first stop about 35 min after Amazon's planned first-stop time\./.test(t320) && !/left about/.test(t320), t320);
const noStop = { code: 'CX2', station: 'DII5', primary: 'A B', done: 0, total: 100, projOut: 1300, limit: 1200, over: 100, lateMin: 30, firstStopDone: false, lateStart: true, reasons: [{ key: 'late' }] };
check('late-start text when no stop is reached yet: "you have not reached a stop yet, about 30 min after Amazon\'s planned first-stop time"', /you have not reached a stop yet, about 30 min after Amazon's planned first-stop time/.test(S.driverText(noStop)), S.driverText(noStop));
const lateReached = { code: 'CX1', station: 'DII5', primary: 'A B', done: 30, total: 100, projOut: 1300, limit: 1200, over: 100, lateMin: 25, firstStopDone: true, lateStart: true, reasons: [{ key: 'late' }] };
check('late-start text when the first stop was reached late: "you reached your first stop about 25 min after Amazon\'s planned first-stop time"', /you reached your first stop about 25 min after Amazon's planned first-stop time/.test(S.driverText(lateReached)), S.driverText(lateReached));
check('text asks them to speed up (with the pace needed) and is signed "- BRDZ Robot"', /We need you to speed up to about [\d.]+ stops\/hr/.test(t313) && / - BRDZ Robot$/.test(t313));
check('text asks whether they are having any barriers or could use any assistance (Clifford t11u)', /Are you running into any barriers out there, or could you use any assistance\? If so, let us know in your dispatch chat\. - BRDZ Robot$/.test(t313), t313);
check('every listed driver\'s default text has the barrier/assistance question + sign-off', list.every(r => S.driverText(r, { asOfTxt: v2.asOfTxt }).endsWith(S.BARRIER_Q + S.SIGN)));
check('every listed driver\'s default text fits the 600-char limit', list.every(r => S.driverText(r, { asOfTxt: v2.asOfTxt }).length <= S.CFG.MSG_MAX), Math.max.apply(null, list.map(r => S.driverText(r, { asOfTxt: v2.asOfTxt }).length)));
const stall = S.driverText({ code: 'CX9', station: 'DII4', zone: 'CT', primary: 'Pat Doe', done: 10, total: 100, projOut: 1300, limit: 1200, over: 100, lastAe: 900, reasons: [{ key: 'gaps' }], gaps: { count: 1, lostMin: 80, stalledMin: 85 } }, { asOfTxt: '4:00 PM' });
check('stalled driver: "no stop has been completed since 3:00 PM (1 h 25 min)" and CT zone', /no stop has been completed since 3:00 PM \(1 h 25 min\)/.test(stall) && /4:00 PM CT/.test(stall) && /9:40 PM CT/.test(stall), stall);
check('text has no phone number in it', !/\d{3}\D?\d{3}\D?\d{4}/.test(t313));

/* ---- Discord text ---- */
const dc = S.discordText([by.CX307, by.CX313], { asOf: { DII5: '3:00 PM' } });
check('Discord text invites drivers to reach out about barriers / assistance', /barriers or could use some assistance/.test(dc));
check('Discord text: station header + as-of, first name + last initial only, finish + how far + why, speed-up ask', /\*\*Pace check: DII5\*\* \(as of 3:00 PM ET\)/.test(dc) && /CX313 Bryan B\./.test(dc) && !/Bryan B[a-z]{2,}/.test(dc) && /12:39 AM ET/.test(dc) && /3 h 49 min past 10 h/.test(dc) && /pace too slow/.test(dc) && !/departure/.test(dc) && /pick up the pace/.test(dc), dc);
const dc292 = S.discordText([Object.assign({}, lateRow, { station: 'DII5', zone: 'ET', reasons: S.reasonsFor(lateRow) })], { asOf: { DII5: '3:00 PM' } });
check('Discord text says "late start" (not "late departure")', /late start/.test(dc292) && !/departure/.test(dc292), dc292);
const both = S.discordText([Object.assign({}, by.CX307), Object.assign({}, by.CX313, { station: 'DII4', zone: 'CT' })], { asOf: { DII5: '3:00 PM', DII4: '2:00 PM' } });
check('Discord text for Both: DII5 and DII4 sections', /Pace check: DII5/.test(both) && /Pace check: DII4\*\* \(as of 2:00 PM CT\)/.test(both));
check('shortName drops suffixes: "Sidney Forester III" -> "Sidney F."', S.shortName('Sidney Forester III') === 'Sidney F.' && S.shortName('Cher') === 'Cher');

/* ---- 2-hour guard ---- */
const now = Date.UTC(2026, 11, 12, 20, 0), k = 'DII5|T:A1';
check('no history = not blocked', !S.cooldown([], k, now).blocked);
check('sent 119 min ago = blocked until +120', S.cooldown([{ key: k, status: 'sent', at: now - 119 * min }], k, now).blocked && S.cooldown([{ key: k, status: 'sent', at: now - 119 * min }], k, now).untilMs === now + min);
check('sent 120 min ago = allowed again', !S.cooldown([{ key: k, status: 'sent', at: now - 120 * min }], k, now).blocked);
check('sending / requested also block; failed / no_phone / expired / practice do not', ['sending', 'requested'].every(s => S.cooldown([{ key: k, status: s, at: now - 5 * min }], k, now).blocked) && ['failed', 'no_phone', 'expired', 'practice'].every(s => !S.cooldown([{ key: k, status: s, at: now - 5 * min }], k, now).blocked));
check('only Pace Check texts count: an hourly efficiency pace text (kind efficiency) never blocks', !S.cooldown([{ key: k, status: 'sent', at: now - 5 * min, kind: 'efficiency' }], k, now).blocked && S.cooldown([{ key: k, status: 'sent', at: now - 5 * min, kind: 'pace' }], k, now).blocked);
check('guard is per driver: another driver is not blocked', !S.cooldown([{ key: 'DII5|T:B2', status: 'sent', at: now - 5 * min }], k, now).blocked);
check('driver key = station + transporter id (route only when no id)', S.driverKey({ station: 'DII5', code: 'CX1', drivers: [{ role: 'Primary', tid: 'A1' }] }) === 'DII5|T:A1' && S.driverKey({ station: 'DII4', code: 'CX2', drivers: [] }) === 'DII4|R:CX2');
check('logFromRows reads PaceTexts rows for one date', S.logFromRows([{ request_id: 'P1', driver_key: k, route: 'CX1', status: 'Sent', status_at_iso: new Date(now).toISOString(), date: '2026-12-12' }, { request_id: 'P0', driver_key: k, status: 'sent', status_at_iso: new Date(now).toISOString(), date: '2026-12-11' }], '2026-12-12').length === 1);

/* ---- phones ---- */
check('normalizePhone: formats to +1, rejects short / N11 / 555-0100-style junk', S.normalizePhone('(616) 555-2368') === '+16165552368' && S.normalizePhone('1-616-555-2368') === '+16165552368' && S.normalizePhone('555-1234') === null && S.normalizePhone('911-555-1234') === null && S.normalizePhone('555-555-0101') === null);

/* ---- planSend (sender; never sends) ---- */
const row = by.CX313, key = S.driverKey(Object.assign({}, row, { station: 'DII5' })), tid = S.primaryTid(row);
const ctx = (o) => Object.assign({ data: v2, log: [], phones: { route: { CX313: '(616) 555-0142' }, personal: { [tid]: '616-555-0199' } }, mode: 'live', now: T3 + 60000 }, o || {});
const req = (o) => Object.assign({ request_id: 'P1', station: 'DII5', route_code: 'CX313', driver_key: key, phone_type: 'route', message: t313, ms: T3 }, o || {});
let p = S.planSend(req(), ctx());
check('live + route phone: one call to the ROUTE phone with the exact edited message, last4 only kept', p.status === 'sending' && p.call.to === '+16165550142' && p.call.content === t313 && p.last4 === '0142');
p = S.planSend(req({ phone_type: 'personal', message: t313 + ' Edited.' }), ctx());
check('personal phone picked: goes to the personal number, edited text used', p.status === 'sending' && p.call.to === '+16165550199' && /Edited\.$/.test(p.call.content));
p = S.planSend(req(), ctx({ phones: { route: {}, personal: { [tid]: '616-555-0199' } } }));
check('route phone missing: no_phone, NEVER falls back to personal', p.status === 'no_phone' && !p.call);
p = S.planSend(req({ phone_type: 'personal' }), ctx({ phones: { route: { CX313: '6165550142' }, personal: {} } }));
check('personal phone missing: no_phone, NEVER falls back to route phone', p.status === 'no_phone' && !p.call);
p = S.planSend(req(), ctx({ log: [{ key, status: 'sent', at: T3 - 30 * min }] }));
check('2-hour guard enforced on the box: texted 30 min ago -> blocked', p.status === 'blocked' && !p.call);
p = S.planSend(req(), ctx({ mode: 'practice' }));
check('practice mode: nothing to send (status practice, no call)', p.status === 'practice' && !p.call && p.last4 === '0142');
check('expired request (> 30 min old) is not sent', S.planSend(req({ ms: T3 - 40 * min }), ctx()).status === 'expired');
check('unknown route / changed driver / empty or too-long message are refused', S.planSend(req({ route_code: 'CX999' }), ctx()).status === 'failed' && S.planSend(req({ driver_key: 'DII5|T:OTHER' }), ctx()).status === 'failed' && S.planSend(req({ message: ' ' }), ctx()).status === 'failed' && S.planSend(req({ message: 'x'.repeat(601) }), ctx()).status === 'failed');
check('never texts the Operations number itself', S.planSend(req(), ctx({ phones: { route: { CX313: '+16163334085' }, personal: {} } })).status === 'no_phone');
check('bad phone type refused', S.planSend(req({ phone_type: 'home' }), ctx()).status === 'failed');
check('FROM is Quo Operations +16163334085 / PNX0ANYmnR', S.FROM.number === '+16163334085' && S.FROM.inboxId === 'PNX0ANYmnR');

/* ---- real Dec 11 history (if present on the box): builds without errors ---- */
const H = path.join(__dirname, '..', '..', 'late-rts', 'history', '2026-12-11');
if (fs.existsSync(H)) {
  ['DII5', 'DII4'].forEach(st => {
    const f = fs.readdirSync(H).filter(x => x.startsWith(st + '-')).sort().pop(); if (!f) return;
    const hr = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(H, f))).toString('utf8'));
    const o = E.enrich(C.compute({ station: st, rec: hr, standups: [] }), hr), l = S.behindList([{ station: st, data: o }]);
    check('real Dec 11 ' + st + ' capture (' + f + '): enrich + list OK, every text <= 600 chars', l.every(r => r.over > 60 && r.reasons.length && S.driverText(r, { asOfTxt: o.asOfTxt }).length <= 600), l.length);
  });
}
/* Dec 12 2026: per-driver route phone (multi-driver / rescued route: the route-level phone is ambiguous and absent, the primary driver's own phone is known) */
p = S.planSend(req(), ctx({ phones: { route: {}, routeByTid: { [tid]: '616-555-0151' }, personal: { [tid]: '616-555-0199' } } }));
check('planSend route phone: primary driver\'s own route phone (by transporter id) is used when the route phone is missing; last4 only', p.status === 'sending' && p.call.to === '+16165550151' && p.last4 === '0151');
p = S.planSend(req(), ctx({ phones: { route: { CX313: '(616) 555-0142' }, routeByRouteTid: { ['CX313:' + tid]: '616-555-0152' }, routeByTid: { [tid]: '616-555-0151' }, personal: {} } }));
check('planSend route phone: driver-on-route phone beats driver phone beats route phone', p.status === 'sending' && p.call.to === '+16165550152');
p = S.planSend(req(), ctx({ phones: { route: { CX313: '(616) 555-0142' }, routeByTid: { [tid]: '616-555-0151' }, routeByTidRoute: { [tid]: 'CX999' }, personal: {} } }));
check('planSend route phone: a driver phone pinned to ANOTHER route today is not used here (falls back to the route phone)', p.status === 'sending' && p.call.to === '+16165550142');
p = S.planSend(req(), ctx({ phones: { route: {}, routeByTid: { OTHER: '616-555-0151' }, personal: { [tid]: '616-555-0199' } } }));
check('planSend route phone: another driver\'s phone is never used, and still NEVER falls back to personal', p.status === 'no_phone' && !p.call);
p = S.planSend(req({ phone_type: 'personal' }), ctx({ phones: { route: { CX313: '6165550142' }, routeByTid: { [tid]: '616-555-0151' }, personal: {} } }));
check('planSend personal type never reads the route-phone driver maps', p.status === 'no_phone' && !p.call);

/* ---- late start = earliest actual delivery arrival at ANY stop more than 15 min after the planned time of the first stop in Amazon's sequence (Clifford, Dec 15 2026) ---- */
(function () {
  const base = Date.UTC(2026, 11, 14, 5, 0), M = 60000, at = m => base + m * M;   // minutes after midnight (station)
  // depot at 0; drops k = 0..39 planned every 5 min from 60. shift = how many minutes late every drop is done; firstAe overrides drop 0.
  function mk(opts) {
    opts = opts || {};
    const stops = [{ seq: 1, drop: false, pe: at(0), ae: at(opts.dep || 0) }];
    for (let k = 0; k < 40; k++) {
      const pe = 60 + 5 * k; let ae = opts.none ? null : pe + (opts.shift || 0);
      if (k === 0 && opts.firstAe !== undefined) ae = opts.firstAe;
      if (opts.aeByK && opts.aeByK[k] !== undefined) ae = opts.aeByK[k];
      stops.push({ seq: k + 2, drop: true, pe: at(pe), ae: ae == null ? null : at(ae) });
    }
    if (opts.shuffle) { const a = stops[1]; stops[1] = stops[2]; stops[2] = a; }   // stored out of seq order: planned first stop is still the lowest seq
    return { plannedDepartureTime: at(0), plannedRtsTime: at(60 + 5 * 39 + 30), stops };
  }
  const run = (d, T) => C.analyze({ code: 'CX1', route: {}, detail: d, T: at(T), mid: base, standup: { ms: at(-85) } });   // stand-up 85 min before departure: old rule would flag
  let a = run(mk({ shift: 10 }), 300);
  check('late start: first arrival 10 min after the planned first-stop time = NOT late', a.lateStart === false && a.lateMin === 10, JSON.stringify([a.lateStart, a.lateMin]));
  a = run(mk({ shift: 15 }), 300);
  check('late start: first arrival exactly 15 min after = NOT late (more than 15 required)', a.lateStart === false && a.lateMin === 15, JSON.stringify([a.lateStart, a.lateMin]));
  a = run(mk({ shift: 16 }), 300);
  check('late start: first arrival 16 min after = late', a.lateStart === true && a.lateMin === 16 && a.firstStopDone === true, JSON.stringify([a.lateStart, a.lateMin]));
  a = run(mk({ none: true }), 75);
  check('late start: no stop reached yet, 15 min past the planned first-stop time = NOT late', a.lateStart === false, JSON.stringify([a.lateStart, a.lateMin]));
  a = run(mk({ none: true }), 76);
  check('late start: no stop reached yet, 16 min past the planned first-stop time = late', a.lateStart === true && a.lateMin === 16 && a.firstStopDone === false, JSON.stringify([a.lateStart, a.lateMin]));
  a = run(mk({ shift: -10, dep: 80 }), 300);
  check('late start ignores stand-up and departure: left 80 min after plan but first arrival early = NOT late', a.lateStart === false && a.lateMin === -10, JSON.stringify([a.lateStart, a.lateMin]));
  a = run(mk({ shift: 16, shuffle: true }), 300);
  check('late start: planned first-stop time comes from Amazon sequence (drops sorted by seq), not storage order', a.lateStart === true && a.lateMin === 16, JSON.stringify([a.lateStart, a.lateMin]));
  // out of order (Dec 15): planned first stop (drop 0, planned 60) is done late at 100, but drop 5 was reached first at 62 = on time vs 60 -> NOT late
  a = run(mk({ aeByK: { 0: 100, 5: 62 }, shift: 3 }), 300);
  check('out of order: planned first stop done later, but another stop reached first and on time = NOT late (skipping the first planned stop is not late by itself)', a.lateStart === false && a.lateMin === 2 && a.firstStopAct === 62 && a.firstPlannedStopAct === 100, JSON.stringify([a.lateStart, a.lateMin, a.firstStopAct, a.firstPlannedStopAct]));
  // out of order: another stop reached first, 20 min after the planned first-stop time -> late
  a = run(mk({ aeByK: { 0: 110, 5: 80 }, shift: 25 }), 300);
  check('out of order: first stop reached (another stop) 20 min after the planned first-stop time = late', a.lateStart === true && a.lateMin === 20 && a.firstStopAct === 80, JSON.stringify([a.lateStart, a.lateMin, a.firstStopAct]));
  const m1 = C.draftMessage({ code: 'CX1', primary: 'Pat Doe', done: 30, total: 40, over: 90, projOut: 1300, projLast: 1250, reason: 'slowLate', lateMin: 22, firstStopDone: true, sph: 15, planSph: 20 }, '3:00 PM');
  check('v1 draft text: "You reached your first stop about 22 min after Amazon\'s planned first-stop time" and signed - BRDZ Dispatch', /You reached your first stop about 22 min after Amazon's planned first-stop time, and/.test(m1) && / - BRDZ Dispatch$/.test(m1) && !/Robot|rolling/.test(m1), m1);
  const m2 = C.draftMessage({ code: 'CX1', primary: 'Pat Doe', done: 30, total: 40, over: 90, projOut: 1300, projLast: 1250, reason: 'late', lateMin: 40, firstStopDone: false, sph: 20, planSph: 20 }, '3:00 PM');
  check('v1 draft text: no stop reached yet wording', /But you have not reached a stop yet, about 40 min after Amazon's planned first-stop time, so/.test(m2), m2);
  check('v1 core SIGN is " - BRDZ Dispatch"; shared (driver texts) SIGN is " - BRDZ Robot" (Clifford, Dec 21 2026)', C.SIGN === ' - BRDZ Dispatch' && S.SIGN === ' - BRDZ Robot');
  const H14 = path.join(__dirname, '..', '..', 'late-rts', 'history', '2026-12-14', 'DII5-1403.json.gz');
  if (fs.existsSync(H14)) {
    const hr = JSON.parse(zlib.gunzipSync(fs.readFileSync(H14)).toString('utf8'));
    const ctxf = path.join(__dirname, '..', '..', 'late-rts', 'runs', '2026-12-14', 'ctx-DII5.json');
    let sul = []; try { const j = JSON.parse(fs.readFileSync(ctxf, 'utf8')); sul = Array.isArray(j) ? j : (j.standups || []); } catch (e) {}
    const o = C.compute({ station: 'DII5', rec: hr, standups: sul });
    const b = o.rows.find(r => r.code === 'CX347');
    check('Dec 14 DII5 CX347 Brian Cruz: NOT a late start (first stop ~12:55 PM vs plan ~1:07 PM; old rule said 34 min late)', b && b.lateStart === false && b.lateMin < 0, b && JSON.stringify([b.name, b.lateStart, b.lateMin, C.fmtMin(b.firstStopAct), C.fmtMin(b.firstStopPlan)]));
  }
})();

const pass = results.filter(Boolean).length;
console.log('\n' + pass + '/' + results.length + ' passed');
fs.writeFileSync(path.join(__dirname, 'unit-results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length }));
process.exit(pass === results.length ? 0 : 1);
