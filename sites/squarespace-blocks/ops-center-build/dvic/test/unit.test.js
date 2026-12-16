// Unit tests: checker core, sheet-row output, sender decision core. SAMPLE DATA ONLY (sample-data.js).
const C = require('../checker/dvic-check.js');
const D = require('../sender/decide.js');
const { build } = require('./sample-data.js');
const { makeSheet } = require('./sheet-harness.js');
const { runRoutine } = require('./routine-sim.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' :: ' + extra : '')); }

// ---------- checker ----------
const now = Date.parse('2026-12-08T16:00:00Z');            // 11:00 AM ET Tue Dec 8 2026
const t0 = C.localMidnight(now, 'America/New_York');
check('local midnight ET = 05:00Z', new Date(t0).toISOString() === '2026-12-08T05:00:00.000Z');
const S = build(now);
const snap = C.computeSnapshot({ station: 'DII5', now, inspectionStats: S.stats, inspectionsByVin: S.byVin(t0), routes: S.routes, trigger: 'auto' });
const c = snap.counts; console.log(JSON.stringify(c));
check('pre-trips = 5 (other station, post-trip, future-start, yesterday excluded)', c.preTrips === 5);
check('over90 = 2, under90 = 2, unavailable = 1', c.over90 === 2 && c.under90 === 2 && c.unavailable === 1);
check('routes 6, inspected 4, sweepers 1, not inspected 1', c.routes === 6 && c.routeDriversInspected === 4 && c.sweepers === 1 && c.notInspected === 1);
check('redo: newest pre-trip wins (130s pass)', snap.passed.some(r => r.name === 'Sample Tester' && r.seconds === 130));
check('89s is under 90; seconds-based timestamps OK (61s)', snap.under90.some(r => r.seconds === 89) && snap.under90.some(r => r.seconds === 61));
check('VIN last 4 only, full names (middle/suffix dropped)', snap.under90.every(r => /^[A-Z0-9]{4}$/.test(r.vin4)) && snap.under90.some(r => r.name === 'Fake Bravo') && !JSON.stringify(snap).includes('TESTVIN'));
check('post-trip / other station / yesterday absent', !/Post Only|Other Station|Yesterday/.test(JSON.stringify(snap)));
// NO CUTOFF: an afternoon pre-trip counts at a 9 PM ET refresh, and is not there at 11 AM
const night = Date.parse('2026-12-09T02:00:00Z');           // 9:00 PM ET Dec 8
const byVin = S.byVin(t0); byVin.TESTVIN00000A1111.data.push({ reportType: 'PRE_TRIP_DVIC', reporterName: 'Sample Alpha Tester', startDate: t0 + 17 * 3600e3, endDate: t0 + 17 * 3600e3 + 40e3 });
const snapNight = C.computeSnapshot({ station: 'DII5', now: night, inspectionStats: S.stats, inspectionsByVin: byVin, routes: S.routes });
check('no 4 PM cutoff: 5 PM pre-trip counted at the 9 PM refresh (newest per driver => 40s under)', snapNight.under90.some(r => r.name === 'Sample Tester' && r.seconds === 40) && !snapNight.passed.some(r => r.name === 'Sample Tester'));
check('late-evening start counted too (7 PM, started before the 9 PM refresh)', C.computeSnapshot({ station: 'DII5', now: night, inspectionStats: S.stats, inspectionsByVin: S.byVin(t0), routes: S.routes }).counts.preTrips === 6, 'Late Logged 7PM counted');
check('"as of" 11:00 AM ET; failed snapshot CT time', snap.checkedLocal === '11:00 AM ET' && C.failedSnapshot('DII4', 'x', now).checkedLocal === '10:00 AM CT');
check('no-route days', C.noRouteDay('2026-07-04') && C.noRouteDay('2026-11-26') && C.noRouteDay('2026-12-25') && C.noRouteDay('2026-12-26') && C.noRouteDay('2027-01-01') && !C.noRouteDay('2026-11-27') && !C.noRouteDay('2026-12-06'));
const sr = C.toSheetRows(snap);
check('sheet rows: status row matches header, row_count = rows', sr.status.length === C.STATUS_HEAD.length && sr.status[C.STATUS_HEAD.indexOf('row_count')] === sr.rows.length && sr.rows.every(r => r.length === C.ROWS_HEAD.length) && sr.rowsTab === 'Rows_DII5');
check('sheet rows: all rows share check_id; lists present', sr.rows.every(r => r[2] === sr.checkId) && ['under90', 'unavailable', 'notInspected', 'passed'].every(l => sr.rows.some(r => r[3] === l)));
check('sheet rows hold no full VIN and no phone', !JSON.stringify(sr).includes('TESTVIN') && !/\+1|\d{3}-\d{4}/.test(JSON.stringify(sr)));
const fr = C.toSheetRows(C.failedSnapshot('DII4', 'Cortex sign-in needed', now));
check('failed snapshot -> status row only', fr.rows.length === 0 && fr.status[5] === 'failed' && fr.status[7] === 'Cortex sign-in needed' && fr.status[16] === 0);

// ---------- sender decision core ----------
// A latest list for DII5 dated "today" at the decision time
const T = Date.parse('2026-12-08T17:00:00Z');                // 12:00 PM ET
const day = D.today('DII5', T);
const sheetRowsFor = (station, d, over) => { const s = Object.assign({}, snap, { station, date: d }, over || {}); return C.toSheetRows(s); };
function world(over) {
  const sh = makeSheet(); sh.linkForm();
  const sr0 = sheetRowsFor('DII5', day); sh.writeLatest('DII5', sr0);
  return sh;
}
function req(id, over) { return Object.assign({ request_id: id, type: 'text', station: 'DII5', driver_name: 'Fake Bravo', route_code: 'CX902', reason: 'under90', message: 'Hi Fake, your pre-trip took 61 seconds today. - BRDZ Robot', requested_by: 'Tester', client_epoch: String(T - 60000), row: 2 }, over || {}); }
function input(sh, reqs, statuses, nowMs) {
  const latest = {}; ['DII5', 'DII4'].forEach(st => { latest[st] = { status: sh.objects('Status').filter(r => r.station === st).pop() || null, rows: sh.objects('Rows_' + st) }; });
  return { now: nowMs || T, requests: reqs, statuses: statuses || [], latest };
}
const act = (o, id) => (o.actions.find(a => a.request_id === id) || {}).action;
const det = (o, id) => (o.actions.find(a => a.request_id === id) || {}).detail;
let sh = world();
let o = D.decide(input(sh, [req('T1')]));
check('send: driver on today\'s list with a route', act(o, 'T1') === 'send' && o.actions[0].routeId === 'TEST-R-2' && o.actions[0].message.endsWith('BRDZ Robot'));
o = D.decide(input(sh, [req('T1', { message: 'Hi Fake, short test message' })]));
check('signature "- BRDZ Robot" appended when missing, never doubled', o.actions[0].message === 'Hi Fake, short test message - BRDZ Robot' && !/BRDZ Robot - BRDZ Robot/.test(o.actions[0].message));
check('reject: driver not on the list', det(D.decide(input(sh, [req('T2', { driver_name: 'Random Stranger', route_code: 'CX999' })])), 'T2') === 'Driver is not on today\'s under-90 list');
check('reject: passed driver', act(D.decide(input(sh, [req('T3', { driver_name: 'Sample Tester', route_code: 'CX901', reason: 'under90' })])), 'T3') === 'reject');
check('reject: a sweeper who passed (not on the under-90 list)', act(D.decide(input(sh, [req('T4', { driver_name: 'Mock Person', route_code: '' })])), 'T4') === 'reject');
check('reject: right driver, wrong route code', act(D.decide(input(sh, [req('T5', { route_code: 'CX903' })])), 'T5') === 'reject');
check('v2 (Dec 14): duration-unavailable and not-inspected drivers can no longer be texted (under-90 only)', det(D.decide(input(sh, [req('T6', { driver_name: 'Demo Charlie', route_code: 'CX903', reason: 'unavailable' })])), 'T6') === 'Only under-90-second pre-trips can be texted' && act(D.decide(input(sh, [req('T7', { driver_name: 'Nobody Inspected', route_code: 'CX905', reason: 'notInspected' })])), 'T7') === 'reject');
// sweepers (no route) with an under-90 pre-trip ARE texted (Clifford, Dec 14 2026)
{
  const swSnap = Object.assign({}, snap, { station: 'DII5', date: day, under90: snap.under90.concat([{ name: 'Swept Under', vin4: '8888', seconds: 44, routeCode: '', routeId: '', sweeper: true, startedLocal: '9:00 AM' }]) });
  const w = makeSheet(); w.linkForm(); w.writeLatest('DII5', C.toSheetRows(swSnap));
  let oo = D.decide(input(w, [req('SW1', { driver_name: 'Swept Under', route_code: '' })]));
  check('sweeper with an under-90 pre-trip: send, no route id needed, van + seconds carried', act(oo, 'SW1') === 'send' && oo.actions[0].sweeper === true && oo.actions[0].vin4 === '8888' && oo.actions[0].seconds === 44 && oo.actions[0].routeId === '');
  check('sweeper request with a route code does not match (and a route driver request without one does not match)', act(D.decide(input(w, [req('SW2', { driver_name: 'Swept Under', route_code: 'CX902' })])), 'SW2') === 'reject' && act(D.decide(input(w, [req('SW3', { route_code: '' })])), 'SW3') === 'reject');
}
// message hygiene: plain text, no links, 480 characters including the signature, control / invisible characters removed
check('plain text: control, zero-width and bidi-override characters are removed', D.decide(input(sh, [req('H1', { message: 'Hi Fake,\u0000 your\u200b pre-trip\u202e took 61 seconds - BRDZ Robot' })])).actions[0].message === 'Hi Fake, your pre-trip took 61 seconds - BRDZ Robot');
check('links are rejected (url, www, bare domain)', ['see https://x.example/a', 'go to www.example-bad now ok', 'visit bad-site.com now please'].every((m, i) => det(D.decide(input(sh, [req('LK' + i, { message: m })])), 'LK' + i) === 'Links are not allowed in these texts'));
check('480 characters with the signature is the cap (480 ok, 481 rejected)', (() => { const sig = ' - BRDZ Robot', ok = 'a'.repeat(480 - sig.length) + sig, bad = 'a'.repeat(481 - sig.length) + sig; return act(D.decide(input(sh, [req('L1', { message: ok })])), 'L1') === 'send' && det(D.decide(input(sh, [req('L2', { message: bad })])), 'L2').startsWith('Message is too long'); })());
check('signature is added before the cap is checked (479 chars of body + signature is too long)', det(D.decide(input(sh, [req('L3', { message: 'a'.repeat(470) })])), 'L3').startsWith('Message is too long'));
check('the exact default Dec 14 wording passes through unchanged', (() => { const m = 'Hi Fake, your inspection on van 2222 took 61 seconds. Pre-trips need at least 90 seconds. Please choose to change vehicle in the Flex app; then re-login to this van and take at least 90 seconds to do the pre-trip inspection. - BRDZ Robot'; return D.decide(input(sh, [req('DM', { message: m })])).actions[0].message === m; })());
check('reject: station mismatch (DII4 has no list)', det(D.decide(input(sh, [req('T8', { station: 'DII4' })])), 'T8') === 'No current check to text from');
const oldList = makeSheet(); oldList.linkForm(); oldList.writeLatest('DII5', sheetRowsFor('DII5', '2026-12-07'));
check('reject: list is from yesterday', act(D.decide(input(oldList, [req('T9')])), 'T9') === 'reject');
const failedList = makeSheet(); failedList.linkForm(); failedList.writeLatest('DII5', C.toSheetRows(C.failedSnapshot('DII5', 'x', T)));
check('reject: latest check failed', act(D.decide(input(failedList, [req('T10')])), 'T10') === 'reject');
// limits
const ST = (id, status, minsAgo) => ({ request_id: id, status, status_at_iso: new Date(T - minsAgo * 60000).toISOString(), detail: '' });
o = D.decide(input(sh, [req('S1', { client_epoch: String(T - 50 * 60000) }), req('N1')], [ST('S1', 'sent', 10)]));
check('30-minute gap: sent 10 min ago -> reject', det(o, 'N1') === 'Texted less than 30 minutes ago');
o = D.decide(input(sh, [req('S1', { client_epoch: String(T - 80 * 60000) }), req('N1')], [ST('S1', 'sent', 40)]));
check('30-minute gap: sent 40 min ago -> send', act(o, 'N1') === 'send');
o = D.decide(input(sh, [req('S1', { client_epoch: String(T - 200 * 60000) }), req('S2', { client_epoch: String(T - 100 * 60000) }), req('N1')], [ST('S1', 'sent', 150), ST('S2', 'sent', 60)]));
check('2 per driver per day -> third rejected', det(o, 'N1') === 'Already texted 2 times today');
o = D.decide(input(sh, [req('S1', { client_epoch: String(T - 80 * 60000) }), req('N1')], [ST('S1', 'failed', 40)]));
check('failed earlier text does not use up the allowance', act(o, 'N1') === 'send');
o = D.decide(input(sh, [req('A', { row: 2 }), req('B', { row: 3, client_epoch: String(T - 30000) })]));
check('two presses at once: first sends, second rejected (gap)', act(o, 'A') === 'send' && det(o, 'B') === 'Texted less than 30 minutes ago');
check('same name at the other station is a different driver', (() => { const w = makeSheet(); w.linkForm(); w.writeLatest('DII5', sheetRowsFor('DII5', day)); w.writeLatest('DII4', sheetRowsFor('DII4', D.today('DII4', T))); const r = D.decide(input(w, [req('X1', { station: 'DII5' }), req('X2', { station: 'DII4' })])); return act(r, 'X1') === 'send' && act(r, 'X2') === 'send'; })());
// expiry, stuck, never re-send
o = D.decide(input(sh, [req('E1', { client_epoch: String(T - 21 * 60000) }), req('E2', { client_epoch: String(T - 19 * 60000), driver_name: 'Echo Delta', route_code: 'CX904' })]));
check('expire after 20 minutes (not sent late); 19 minutes still sends', act(o, 'E1') === 'expire' && act(o, 'E2') === 'send');
o = D.decide(input(sh, [req('G1')], [ST('G1', 'sending', 3)]));
check('sending 3 min ago: left alone (no double send)', o.actions.length === 0);
o = D.decide(input(sh, [req('G1')], [ST('G1', 'sending', 11)]));
check('sending >10 min with no result -> failed, NOT re-sent', act(o, 'G1') === 'fail-stuck' && !o.actions.some(a => a.action === 'send'));
for (const s of ['sent', 'failed', 'expired', 'rejected']) check('terminal ' + s + ' is never touched again', D.decide(input(sh, [req('Z1')], [ST('Z1', s, 5)])).actions.length === 0);
o = D.decide(input(sh, [req('D1'), req('D1', { row: 3 })]));
check('duplicate request_id (double submit) handled once', o.actions.length === 1);
o = D.decide(input(sh, [req('W1', { client_epoch: String(T + 3 * 3600e3) })]));
check('insane client clock -> "received" first, then timed from first sight', act(o, 'W1') === 'received');
o = D.decide(input(sh, [req('W1', { client_epoch: String(T + 3 * 3600e3) })], [ST('W1', 'received', 5)]));
check('...then it sends', act(o, 'W1') === 'send');
o = D.decide(input(sh, [req('W1', { client_epoch: String(T + 3 * 3600e3) })], [ST('W1', 'received', 25)]));
check('...or expires if first seen > 20 min ago', act(o, 'W1') === 'expire');
const many = []; ['A1', 'A2', 'A3'].forEach((k, i) => many.push(req(k, { driver_name: 'Driver' + i + ' Name' })));
check('unknown type -> reject', act(D.decide(input(sh, [req('U1', { type: 'delete' })])), 'U1') === 'reject');
// no-route day
const xmas = Date.parse('2026-12-25T17:00:00Z'), shx = makeSheet(); shx.linkForm(); shx.writeLatest('DII5', sheetRowsFor('DII5', '2026-12-25'));
o = D.decide({ now: xmas, requests: [req('H1', { client_epoch: String(xmas - 60000) }), req('H2', { type: 'check', client_epoch: String(xmas - 60000) })], statuses: [], latest: { DII5: { status: shx.objects('Status')[0], rows: shx.objects('Rows_DII5') }, DII4: { status: null, rows: [] } } });
check('no-route day (Dec 25): text and check rejected', /Christmas/.test(det(o, 'H1')) && /Christmas/.test(det(o, 'H2')));
// checks
o = D.decide(input(sh, [req('K1', { type: 'check', driver_name: '', route_code: '' }), req('K2', { type: 'check', row: 3, driver_name: '' }), req('K3', { type: 'check', station: 'DII4', row: 4, driver_name: '' })]));
check('refresh: one check per station per run, duplicates merged', act(o, 'K1') === 'check' && act(o, 'K2') === 'merge' && act(o, 'K3') === 'check');
o = D.decide(input(sh, [req('K1', { type: 'check', client_epoch: String(T - 21 * 60000) })]));
check('refresh request expires after 20 minutes', act(o, 'K1') === 'expire');
o = D.decide(input(sh, [req('K1', { type: 'check' }), req('K2', { type: 'check', row: 3 })], [ST('K1', 'running', 2)]));
check('check already running -> new request merged', act(o, 'K2') === 'merge');
// 10 sends per run cap
const caps = []; for (let i = 0; i < 12; i++) caps.push(req('C' + i, { driver_name: 'Fake Bravo', route_code: 'CX902', row: i + 2 }));
const bigSheet = makeSheet(); bigSheet.linkForm();
const bigSnap = Object.assign({}, snap, { date: day, under90: Array.from({ length: 12 }, (_, i) => ({ name: 'Person' + String.fromCharCode(97 + i) + ' Sample', vin4: '10' + (10 + i), seconds: 50 + i, routeCode: 'CX' + (100 + i), routeId: 'R' + i, sweeper: false })) });
bigSheet.writeLatest('DII5', C.toSheetRows(bigSnap));
const many2 = bigSnap.under90.map((n, i) => req('M' + i, { driver_name: n.name, route_code: n.routeCode, reason: 'under90', row: i + 2 }));
o = D.decide(input(bigSheet, many2));
check('at most 10 sends per run; the rest wait (still inside 20 min)', o.actions.filter(a => a.action === 'send').length === 10 && o.actions.length === 10);

// ---------- routine simulation end to end ----------
const sim = makeSheet(); sim.linkForm(); sim.writeLatest('DII5', sheetRowsFor('DII5', D.today('DII5', Date.now())));
const nowR = Date.now(); let sent = [];
sim.append('Requests', ['', 'TR1', 'text', 'DII5', 'Fake Bravo', 'CX902', 'under90', 'Hi Fake test message', 'Tester', String(nowR - 1000)]);
const r1 = runRoutine(sim, { now: nowR, sendText: a => { sent.push(a); return { ok: true, phoneLast4: '1234' }; }, runCheck: () => null });
check('routine: claims (sending) before sending, then marks sent with phone last 4 only', JSON.stringify(r1.log) === JSON.stringify(['TR1:sending', 'TR1:sent']) && sim.objects('RequestStatus').pop().phone_last4 === '1234' && sent.length === 1);
const r2 = runRoutine(sim, { now: nowR + 60000, sendText: a => { sent.push(a); return { ok: true }; }, runCheck: () => null });
check('routine: second run does not send it again', r2.log.length === 0 && sent.length === 1);
sim.append('Requests', ['', 'TR2', 'text', 'DII5', 'Echo Delta', 'CX904', 'under90', 'Hi Echo test message', 'Tester', String(nowR)]);
const r3 = runRoutine(sim, { now: nowR + 1000, sendText: () => ({ ok: false, detail: 'Google Messages needs pairing' }), runCheck: () => null });
const r4 = runRoutine(sim, { now: nowR + 120000, sendText: () => { throw new Error('must not resend'); }, runCheck: () => null });
check('routine: failed text is recorded and never retried', r3.log.join() === 'TR2:sending,TR2:failed' && r4.log.length === 0);

// Clifford (Dec 7 2026): not-inspected route drivers are never in the under-90 list, never carry seconds, and get no under-90 sheet row.
{
  const underNames = new Set(snap.under90.map(r => r.name));
  const notInNames = snap.notInspected.map(r => r.name);
  const srN = C.toSheetRows(snap);
  const underRows = srN.rows.filter(r => r[3] === 'under90');
  check('not-inspected drivers are not in the under-90 list', notInNames.length > 0 && notInNames.every(n => !underNames.has(n)));
  check('not-inspected rows carry no seconds and no VIN (no inspection)', snap.notInspected.every(r => r.seconds === undefined && r.vin4 === undefined));
  check('under-90 sheet rows are exactly the under-90 list (each < 90 s)', underRows.length === snap.counts.under90 && underRows.every(r => r[6] !== '' && Number(r[6]) < 90));
}

const fails = results.filter(r => !r.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
require('fs').writeFileSync(__dirname + '/unit-results.json', JSON.stringify(results, null, 1));
process.exit(fails ? 1 : 0);
