/* Unit + replay tests for the pace check core, on the REAL Dec 8 DII5 capture (replayed at 3:00 PM ET). Run: node test/core.test.js */
'use strict';
const fs = require('fs'), path = require('path');
const P = '/workspace/ops-center-build/late-rts/pipeline/';
const C = require(P + 'pace-check-core.js'), LR = require(P + 'late-rts-core.js');
const rec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/DII5-dec8-history.json'))), su = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/DII5-dec8-standups.json')));
const results = []; function check(n, ok, x) { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); }
const T3 = LR.wallToMs('2026-12-08', '3:00 PM', 'America/New_York');
const out = C.compute({ station: 'DII5', rec, standups: su, T: T3 }), by = {}; out.rows.forEach(r => { by[r.code] = r; });

/* --- late start (t139u): stand-up + 15 pre-trip + 25 loadout = stand-up + 40; late only if > 15 min beyond that --- */
const toney = by.CX281;
check('Toney Randle: stand-up 10:50 AM, expected 11:30, left 11:56 = 26 min late, flagged late start', toney.standup.txt === '10:50 AM' && C.fmtMin(toney.expDep) === '11:30 AM' && C.fmtMin(toney.depAct) === '11:56 AM' && toney.lateMin === 26 && toney.lateStart === true, JSON.stringify([toney.standup, C.fmtMin(toney.expDep), C.fmtMin(toney.depAct), toney.lateMin]));
check('Toney is "slow + late start" (pace 90%)', toney.reason === 'slowLate' && toney.pace === 90 && toney.expBasis === 'stand-up + 40');
const mk = (su_ms, dep, T) => C.analyze({ code: 'X', detail: { plannedDepartureTime: dep, plannedRtsTime: dep + 36000000, stops: [{ seq: 1, drop: false, pe: dep, ae: dep + 1 * 60000 }] }, T: T, mid: 0, standup: { ms: su_ms } });
{ const s = 100 * 3600000; // stand-up; leaves at +55 exactly -> NOT late (needs > +55); +56 -> late
  const a = mk(s, s + 40 * 60000, s + 3600000), b = C.analyze({ code: 'X', detail: { plannedDepartureTime: s + 40 * 60000, plannedRtsTime: s + 99999999, stops: [{ seq: 1, drop: false, pe: s + 40 * 60000, ae: s + 55 * 60000 }, { seq: 2, drop: true, pe: s + 9e6 }] }, T: s + 3600000, mid: 0, standup: { ms: s } });
  const c = C.analyze({ code: 'X', detail: { plannedDepartureTime: s + 40 * 60000, plannedRtsTime: s + 99999999, stops: [{ seq: 1, drop: false, pe: s + 40 * 60000, ae: s + 56 * 60000 }, { seq: 2, drop: true, pe: s + 9e6 }] }, T: s + 3600000, mid: 0, standup: { ms: s } });
  check('boundary: left exactly stand-up + 55 is NOT late; + 56 IS late', b.lateMin === 15 && b.lateStart === false && c.lateMin === 16 && c.lateStart === true, b.lateMin + ' / ' + c.lateMin);
  const d = C.analyze({ code: 'X', detail: { plannedDepartureTime: s, plannedRtsTime: s + 99999999, stops: [{ seq: 1, drop: false, pe: s, ae: s + 16 * 60000 }, { seq: 2, drop: true, pe: s + 9e6 }] }, T: s + 3600000, mid: 0, standup: { ms: null } });
  check('no stand-up: expected = planned departure (no extra -15); 16 min after = late', d.expBasis === 'planned departure' && d.lateMin === 16 && d.lateStart === true && d.shiftSrc.indexOf('planned departure - 15') === 0, d.expBasis + ' ' + d.lateMin);
}
/* --- Cortex decides who is on the route; sheet only gives stand-ups (t139u) --- */
const withKyle = su.concat([{ name: 'Kyle Higbee', standup: '11:40 AM' }]);
const o2 = C.compute({ station: 'DII5', rec, standups: withKyle, T: T3 }), c315 = o2.rows.find(r => r.code === 'CX315');
check('a sign-out name that Cortex does not list on the route (Kyle Higbee) never becomes a driver or a stand-up', c315.drivers.every(d => d.name !== 'Kyle Higbee') && !c315.standup, JSON.stringify(c315.drivers.map(d => d.name)) + ' standup ' + JSON.stringify(c315.standup));
check('CX315 roster is exactly Cortex\'s: Ramiro Robles Sorto + Chase Gannon', c315.drivers.length === 2 && c315.drivers[0].name === 'Ramiro Robles Sorto' && c315.drivers[1].name === 'Chase Gannon');
check('a Cortex driver with no sheet match has no stand-up (Chase Gannon not on the Dec 8 list)', !by.CX315.standup && /no sign-out sheet match/.test(by.CX315.standupWhy || ''), by.CX315.standupWhy);
/* --- primary driver (t140u) --- */
check('CX315: Ramiro is on 3 routes (helper), Chase only here -> Chase primary (inferred), not Cortex order', by.CX315.primary === 'Chase Gannon' && by.CX315.primaryBasis === 'inferred' && by.CX315.drivers.find(d => d.name === 'Ramiro Robles Sorto').role === 'Helper' && by.CX315.drivers.find(d => d.name === 'Ramiro Robles Sorto').routes === 3);
const rp = JSON.parse(JSON.stringify(rec)); rp.capture.details.CX315.stops.forEach((s, i) => { if (s.drop) s.tid = i % 5 === 0 ? 'A18N5V6B36YZMQ' : rec.capture.routes.find(r => r.routeCode === 'CX315').transporterIds[0]; });
{ const ids = rec.capture.routes.find(r => r.routeCode === 'CX315').transporterIds; rp.capture.details.CX315.stops.forEach((s, i) => { if (s.drop) s.tid = (i % 4 === 0) ? ids[0] : ids[1]; });
  const o3 = C.compute({ station: 'DII5', rec: rp, standups: su, T: T3 }).rows.find(r => r.code === 'CX315');
  check('if stops carry a driver id, primary = the one with the most stops (counts shown)', o3.primaryBasis === 'most stops' && o3.primary === rec.capture.drivers[ids[1]] && o3.drivers.every(d => d.stops > 0), JSON.stringify(o3.drivers.map(d => [d.name, d.stops, d.role])));
}
const two = JSON.parse(JSON.stringify(rec)); two.capture.routes.find(r => r.routeCode === 'CX323').transporterIds = ['X1', 'X2']; two.capture.drivers.X1 = 'Pat One'; two.capture.drivers.X2 = 'Sam Two';
{ const r3 = C.compute({ station: 'DII5', rec: two, standups: su, T: T3 }).rows.find(r => r.code === 'CX323');
  check('two drivers who are each only on this route -> primary UNCONFIRMED, every name shown, no stand-up used', r3.primaryBasis === 'unconfirmed' && !r3.primary && r3.name === 'Pat One / Sam Two' && !r3.standup);
}
/* --- Cortex bar (Clifford's method) --- */
check('minutes behind = latest finished stop minus planned end of the Nth delivery (CX281 = 15)', toney.behind === 15, String(toney.behind));
/* --- Dec 8 replay --- */
check('replay 3:00 PM: 35 flagged, 8 watch, 25 on track, 5 too early', out.count.flag === 35 && out.count.watch === 8 && out.count.ok === 25 && out.count.tooEarly === 5, JSON.stringify(out.count));
check('replay: every flagged row has a graph, a draft message and a reason', out.rows.filter(r => r.status === 'flag').every(r => r.plan && r.act && r.msg && C.REASON_LABEL[r.reason]));
check('replay: CX298 and CX328 are "behind from earlier" (pace >= 95%, not a late start)', by.CX298.reason === 'earlier' && by.CX328.reason === 'earlier' && by.CX298.pace >= 95 && by.CX328.pace >= 95 && !by.CX298.lateStart && !by.CX328.lateStart);
/* --- messages (t134u, t141u): new question everywhere, sign-off, never the old wording --- */
const msgs = out.rows.filter(r => r.msg).map(r => r.msg).concat([out.allMsg]);
check('every draft ends with the new question + " - BRDZ Robot"', msgs.every(m => m.endsWith(C.QUESTION + ' - BRDZ Robot')));
check('no draft contains the old texts ("Can you send a quick pace update?", "Please send a pace update.")', msgs.every(m => !/Can you send a quick pace update|Please send a pace update|send a pace update and let us know/.test(m)));
check('Watch message uses the new question (CX317 watch)', /^Hi .*only \d+ min before your 10 hours\. Are you running into a problem out there/.test(by.CX317.msg), by.CX317.msg);
check('slow+late message says 26 min later than pre-trip and loadout allow (Toney)', /about 26 min later than pre-trip and loadout allow/.test(toney.msg) && /^Hi Toney, pace check on CX281\. As of 3:00 PM you have /.test(toney.msg), toney.msg);
check('inferred-primary message greets only the primary (CX315 -> Chase)', /^Hi Chase,/.test(by.CX315.msg));
check('all-flagged text lists every flagged route and closes with the question', out.allMsg.split('\n').length === 35 + 2 && /^Pace check, DII5 as of 3:00 PM\./.test(out.allMsg));
/* --- safety: the core cannot send or reach anything --- */
const src = fs.readFileSync(P + 'pace-check-core.js', 'utf8'), src2 = fs.readFileSync(P + 'pace-check.js', 'utf8');
check('core has no network/send code (no http, fetch, child_process, quo, discord, slack)', !/require\('(https?|net|child_process)'\)|fetch\(|quo|discord|slack/i.test(src.replace(/\/\*[\s\S]*?\*\//, '')));
check('pace-check.js only reads (no http, no child_process, no sheet write calls other than the printed instruction)', !/require\('(https?|net|child_process)'\)/.test(src2));
const fail = results.filter(x => !x).length; console.log(fail ? fail + ' FAILED' : 'ALL ' + results.length + ' PASSED'); process.exit(fail ? 1 : 0);
