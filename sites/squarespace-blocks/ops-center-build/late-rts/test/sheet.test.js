// Tests for pipeline/sheet-store.js (scorecard + sign-out parsing, snapshot packing, Form statuses, refresh queue).
// EXAMPLE DATA ONLY. Source-sheet fixtures are shaped like the real tabs; every value is made up.
const fs = require('fs');
const S = require('../pipeline/sheet-store.js');
const F = require('./fixtures.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' :: ' + extra : '')); }

check('sheet IDs match the file titles (scorecard 1EX9EW, DII5 sign-out 1B8bi6, DII4 sign-out 1J_zCY)',
  S.SCORECARD_ID === '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc' &&
  S.SIGNOUT.DII5 === '1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0' &&
  S.SIGNOUT.DII4 === '1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk');
check('data sheet id is the created "BRDZ Late RTS Data" file', S.SHEET_ID === '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg');
check('requests sheet id is the created "BRDZ Late RTS Requests" file', S.REQ_SHEET_ID === '1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk' && S.REQ_SHEET_ID !== S.SHEET_ID);

const DRV_HEAD = ['Driver ID', 'Driver', 'Station', 'Amazon Status', 'Legal Name', 'Other Names', 'Route Days (6 wk)', 'Efficiency', 'OB Eligible Days', 'OB Days', 'Over Block %', 'Weeks Worked', 'Reliability Pts', 'Reliability', 'Awareness', 'Communication', 'Safety & Quality', '9mo Ranking', '9mo Score', 'Status #', 'Status', 'In Rankings', 'Sort Key'];
const row = (id, name, other, days, eff, ob, status) => { const r = DRV_HEAD.map(() => ''); r[0] = id; r[1] = name; r[2] = 'DII5'; r[5] = other; r[6] = days; r[7] = eff; r[10] = ob; r[19] = '3'; r[20] = status; return r; };
const drivers = [DRV_HEAD, row('TEST-T000', 'Sample Driver Alpha', '', '20', '+20.5', '12%', 'Green'), row('TEST-T001', 'Sample Driver Bravo', 'Bee Bravo; B. Bravo', '8', '-4.0', '0%', 'Blue'), row('TEST-T002', 'Sample Driver Charlie', '', '15', '+85.0', '40%', 'Red'), row('', '', '', '', '', '', '')];
const settings = [['Window start', 'Oct 18, 2026'], ['Window end', 'Nov 28, 2026']];
const h = S.parseHistory(drivers, settings);
check('scorecard by transporter ID', h.byId['TEST-T000'].eff === 20.5 && h.byId['TEST-T001'].eff === -4 && h.byId['TEST-T002'].status === 'Red');
check('"Driver" column (not "Driver ID") used for names', h.byId['TEST-T000'].name === 'Sample Driver Alpha');
check('exact "Status" column (not "Status #")', h.byId['TEST-T000'].status === 'Green');
check('Over Block % and Route Days parsed', h.byId['TEST-T002'].obPct === 40 && h.byId['TEST-T002'].routeDays === 15);
check('Other Names indexed for matching', !!h.byName['bee|bravo']);
check('scorecard window from Settings', h.window === 'Oct 18, 2026 – Nov 28, 2026');

const signout5 = [['DII5 SIGN OUT SHEET', '', '', ''], ['', '', '', ''],
  ['VAN #', 'DA NAME', 'STAND UP TIME', 'WAVE TIME/Q LANE', 'RTS GOAL (based on stand-up time)', 'VAN NAME', 'LAST FOUR OF VIN', 'VAN MAKE'],
  ['12', 'Sample Driver Alpha', '10:50 AM', '11:15 AM X', '8:50 PM', 'EXAMPLE VAN', '0000', 'Rivian'],
  ['14', 'Sample Driver Bravo', '11:20 AM', '11:45 AM Y', '9:20 PM', 'EXAMPLE', '0000', 'Rivian'],
  ['', 'LEAD', '9:20 AM', '', '', '', '', ''], ['', '', '', '', '', '', '', '']];
const su5 = S.parseStandups(signout5);
check('DII5 stand-ups: header found on row 3', su5.length === 3 && su5[0].standup === '10:50 AM' && su5[0].wave === '11:15 AM X');
check('only name/stand-up/wave read (no van or VIN data)', su5.every(x => Object.keys(x).sort().join() === 'name,standup,wave'));

const signout4 = [['- +/+'],
  ['', 'VAN #', 'DA NAME', 'STAND UP TIME', 'WAVE TIME/Q LANE', 'VAN NAME', 'LAST FOUR OF VIN', 'VAN MAKE', 'VAN SIZE', 'OPERATIONAL STATUS', 'IN TIME', 'OUT TIME'],
  ['', '1', 'Sample Driver Alpha', '11:40 AM', '12:05 PM O', 'EXAMPLE', '0000', 'Rivian', 'EDV', 'Operational'],
  ['', '2', '', '', 'N/A', 'EXAMPLE', '0000', 'Rivian', 'EDV', 'Down'],
  ['', '3', 'Sample Driver Bravo/Sample C', '11:40 AM', '12:10 PM  B', 'EXAMPLE', '0000', 'Transit (M)', 'L', 'Operational'],
  ['', '4', 'Sample Delta', '', 'CYCLE 0 ', 'EXAMPLE', '0000', 'Transit (B)', 'L', 'Operational'],
  ['', '5', 'Sample Echo', '7:40 PM', 'CYCLE 0 ', 'EXAMPLE', '0000', 'Transit (B)', 'L', 'Operational'],
  ['', '12/3/2026', '', '', '', '', '', '', '', '', '', '', '11:40 AM B'],
  ['', 'DA NAME', '', 'IN', 'OUT', 'ROLE', '', 'DII5 DRIVERS', '', 'IN', 'OUT', 'ROLE', 'SWEEP'],
  ['', 'Sample Helper F', '', '9:00 AM', '', 'N/A']];
const su4 = S.parseStandups(signout4);
check('DII4: header on row 2 found, no RTS GOAL column needed', Array.isArray(su4));
check('DII4: "A/B" line split into two drivers with the same stand-up', su4.filter(x => x.standup === '11:40 AM' && /Bravo|Sample C/.test(x.name)).length === 2);
check('DII4: blank, N/A and no-time rows skipped; wave spacing cleaned', su4.length === 4 && su4[1].wave === '12:10 PM B');
check('DII4: stops at the second DA NAME table (helpers not read as drivers)', !su4.some(x => /Helper/.test(x.name)));
check('DII4: PM time passed through as written (core decides it does not fit)', su4.some(x => x.standup === '7:40 PM'));
const c4n = S.contextFromSheets('DII4', { drivers, settings, standups: null });
check('station with no stand-up rows -> standups null, flagged unavailable', c4n.standups === null && c4n.standupsAvailable === false && !!c4n.history);

// snapshots
const today5 = S.today_('DII5');
const pre = F.snap('DII5', 'pre'); pre.date = today5;
const rows = [S.SNAP_HEAD.slice()];
const r1 = S.writeSnapshot(rows, pre);
check('stores pre snapshot', r1.parts >= 1 && rows.length === 2);
check('reads it back intact', JSON.stringify(S.unpackSnapshot(rows[1])) === JSON.stringify(pre));
const live = F.snap('DII5', 'live'); live.date = today5;
const big = JSON.parse(JSON.stringify(live)); for (let i = 0; i < 4; i++) big.routes = big.routes.concat(live.routes.map(o => Object.assign({}, o, { code: o.code + 'X' + i })));
const r2 = S.writeSnapshot(rows, big);
check('large snapshot split over several cells (45k each)', r2.parts >= 2, r2.parts + ' parts');
check('large snapshot rejoined intact', S.unpackSnapshot(rows[S.findSnapIndex(rows, 'DII5', today5, 'live')]).routes.length === big.routes.length && JSON.stringify(S.unpackSnapshot(rows[2])) === JSON.stringify(big));
S.writeSnapshot(rows, live);
check('re-store same day+mode replaces row (no leftover cells)', JSON.stringify(S.unpackSnapshot(rows[S.findSnapIndex(rows, 'DII5', today5, 'live')])) === JSON.stringify(live) && rows.length === 3);
S.writeSnapshot(rows, { station: 'DII5', date: today5, mode: 'live', status: 'failed', reason: 'Cortex sign-in needed', pulledAt: Date.now() });
const kept = S.unpackSnapshot(rows[S.findSnapIndex(rows, 'DII5', today5, 'live')]);
check('failed pull keeps last good snapshot, adds lastFailure', kept.status === 'ok' && kept.routes.length === live.routes.length && /sign-in/.test(kept.lastFailure.reason));
const today4 = S.today_('DII4');
S.writeSnapshot(rows, { station: 'DII4', date: today4, mode: 'pre', status: 'failed', reason: 'Cortex page did not load', pulledAt: Date.now() });
check('failed pull with nothing good stored is shown as failed', S.unpackSnapshot(rows[S.findSnapIndex(rows, 'DII4', today4, 'pre')]).status === 'failed');
check('stations kept apart', S.findSnapIndex(rows, 'DII4', today4, 'live') < 0);
let threw = false; try { S.packSnapshot({ station: 'DII5', date: 'x', mode: 'pre', status: 'ok' }); } catch (e) { threw = true; }
check('bad snapshot rejected', threw);

// statuses from Form rows (last row wins)
function req(f) { return Object.assign({ timestamp: new Date().toISOString(), request_id: 'S1', type: 'status', station: 'DII5', route_code: '', status: '', rescuer: '', mode: '', requested_by: '', client_epoch: Date.now() }, f); }
const reqs = [
  req({ request_id: 'S1', route_code: 'cx925', status: 'rescue', rescuer: 'cx921<script>', requested_by: 'Sample Dispatcher <b>', client_epoch: Date.now() - 2000 }),
  req({ request_id: 'S2', route_code: 'CX925', status: 'watch', rescuer: 'CX1', requested_by: 'Sample Dispatcher <b>', client_epoch: Date.now() - 1000 })
];
let st = S.statusesFromRequests(reqs, 'DII5', today5);
check('status saved, route upper-cased, rescuer/by cleaned; last row wins; rescuer only with rescue', st.CX925.s === 'watch' && st.CX925.rescuer === '' && st.CX925.by === 'Sample Dispatcher b');
reqs.push(req({ request_id: 'S3', route_code: 'CX925', status: '', client_epoch: Date.now() }));
st = S.statusesFromRequests(reqs, 'DII5', today5);
check('clearing a status removes it', !st.CX925);
reqs.push(req({ request_id: 'S4', route_code: 'CX925', status: 'done' }), req({ request_id: 'S5', route_code: '<x>', status: 'ok' }));
st = S.statusesFromRequests(reqs, 'DII5', today5);
check('bad status / route ignored', !st.CX925 && !st['<X>']);
check('other station ignored', !S.statusesFromRequests(reqs, 'DII4', today4).CX925);

// refresh queue
const now = Date.now();
const rrows = [
  { timestamp: '', request_id: 'R1', type: 'refresh', station: 'DII5', route_code: '', status: '', rescuer: '', mode: 'live', requested_by: 'Sample Dispatcher', client_epoch: now - 60000 }
];
check('refresh pending when Form row has no RequestStatus yet', S.pendingRefresh(rrows, [], 'DII5', today5, now).id === 'R1' && S.pendingRefresh(rrows, [], 'DII5', today5, now).status === 'queued');
check('second press within 5 min deduped', S.shouldDedupe(rrows, [], 'DII5', now));
const n1 = S.nextRefresh(rrows, [], now);
check('routine claims the queued request', n1.request && n1.request.id === 'R1' && n1.request.mode === 'live');
const statRows = [{ request_id: 'R1', type: 'refresh', station: 'DII5', date: today5, status: 'running', status_at_iso: new Date().toISOString(), detail: '' }];
check('running request still shown as pending', S.pendingRefresh(rrows, statRows, 'DII5', today5, now).status === 'running');
check('no second claim while running', S.nextRefresh(rrows, statRows, now).request === null);
statRows[0].status = 'done';
check('done request no longer pending', S.pendingRefresh(rrows, statRows, 'DII5', today5, now) === null);
const stale = [{ timestamp: '', request_id: 'Rold', type: 'refresh', station: 'DII4', route_code: '', status: '', rescuer: '', mode: 'pre', requested_by: 'x', client_epoch: now - 30 * 60000 }];
check('stale (20+ min) request expires instead of running', S.nextRefresh(stale, [], now).expire && S.nextRefresh(stale, [], now).expire.status === 'expired');

const pass = results.filter(r => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
fs.writeFileSync(__dirname + '/sheet-results.json', JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
process.exit(pass === results.length ? 0 : 1);
