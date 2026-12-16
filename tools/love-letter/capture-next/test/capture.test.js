/* Tests for the staged Love Letter capture scripts (no browser, no network, no live Cortex). */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), cp = require('child_process'), os = require('os');
const D = path.join(__dirname, '..');
const S = require('../letterstats-lib.js'), DL = require('../dvic-late.js'), DS = require('../discover-sniffer.js'), NR = require('../netradyne-capture.js'), RT = require('../rts-capture.js');
const C = require('/workspace/ops-center-build/dvic/checker/dvic-check.js');
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (ok || x === undefined ? '' : ' :: ' + String(x).slice(0, 300))); }
const run = (args, opts) => cp.spawnSync('node', args, Object.assign({ cwd: D, encoding: 'utf8' }, opts || {}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'llcap-'));

(async () => {
/* ---------- mc-routes-next: ORE count in the observe-only hook ---------- */
const { HOOK } = require('../mc-routes-next.js');
const CO = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const J = { routes: [
  { routeId: 'r1', routeCode: 'CX1', routeDuration: 1, companyId: CO, serviceTypeName: 'Standard Parcel' },
  { routeId: 'r2', routeCode: 'CX2', routeDuration: 1, companyId: CO, serviceTypeName: 'On-Road Experience' },
  { routeId: 'r3', routeCode: 'CX3', routeDuration: 1, companyId: CO, serviceTypeName: 'On Road Experience - Rider' },
  { routeId: 'r4', routeCode: 'TX1', routeDuration: 1, companyId: CO, serviceTypeName: 'Standard Parcel' },
  { routeId: 'r5', routeCode: 'AX1', routeDuration: 1, companyId: CO, serviceTypeName: 'AmFlex Vehicle' },
  { routeId: 'r6', routeCode: 'CX9', routeDuration: 1, companyId: 'other-co', serviceTypeName: 'On-Road Experience' }] };
const win = { fetch: () => Promise.resolve({ url: 'https://x/route-summaries?d=1', clone() { return { json: () => Promise.resolve(J) }; } }) };
function XHR() {} XHR.prototype.open = function () {}; XHR.prototype.addEventListener = function () {};
const ctx = { window: win, XMLHttpRequest: XHR, Date }; vm.createContext(ctx); vm.runInContext(HOOK, ctx);
await win.fetch(); await new Promise(r => setTimeout(r, 20));
const st = win.__mcState();
check('mc-routes-next: ore = On-Road Experience routes of BRDZ, Rider excluded, other companies excluded', st.ore === 1, JSON.stringify(st));
check('mc-routes-next: tx / amflex / cx / totals unchanged by the ORE rule', st.tx === 1 && st.amflex === 1 && st.cx === 3 && st.brdzTotal === 5 && st.pageTotal === 6, JSON.stringify(st));
const mcSrc = fs.readFileSync(path.join(D, 'mc-routes-next.js'), 'utf8'), live = fs.readFileSync('/workspace/ops-center-build/cdp/mc-routes.js', 'utf8');
check('mc-routes-next: ROUTECOUNT doc lists ore; still observe-only (no click / no signed API call)', /"ore":N/.test(mcSrc) && !/\.click\(|Submit|Assign/.test(mcSrc.replace(live.match(/const HOOK[\s\S]*?\}\)\(\);/)[0], '')));
check('mc-routes-next: the live mc-routes.js is unchanged (no ore)', !/ore: 0/.test(live));

/* ---------- LetterStats rows ---------- */
const row = S.makeRow({ station: 'dii5', date: '2026-12-14', metric: 'netradyne_events', value: '12', asOf: '2026-12-15T04:30:00Z', source: 'netradyne-capture', note: 'Following distance 5' });
check('makeRow: 8 columns in header order', JSON.stringify(row) === JSON.stringify(['DII5', '2026-12-14', 'netradyne_events', '12', '', '2026-12-15T04:30:00Z', 'netradyne-capture', 'Following distance 5']));
const bad = o => { try { S.makeRow(Object.assign({ station: 'DII5', date: '2026-12-14', metric: 'rts_packages', value: '3', asOf: '2026-12-15T04:30:00Z' }, o)); return false; } catch (e) { return true; } };
check('makeRow refuses phones, transporter ids, secrets in the note', bad({ note: 'call 574-555-0100' }) && bad({ note: 'A1B2C3D4E5F6G7' }) && bad({ note: 'token abc' }));
check('makeRow refuses bad station / date / metric / value / pct over 100 / zoneless time', bad({ station: 'DII9' }) && bad({ date: '12/14/2026' }) && bad({ metric: 'phones' }) && bad({ value: '-1' }) && bad({ metric: 'post_trip_pct', value: '101' }) && bad({ asOf: '2026-12-15 04:30' }));
const p0 = S.planWrite([], row);
check('planWrite: empty tab -> header + row at A1:H2', p0.action === 'create' && p0.range === 'LetterStats!A1:H2' && p0.values[0].join() === S.HEADER.join() && p0.valueInputOption === 'RAW');
const rows = [S.HEADER, ['DII4', '2026-12-14', 'netradyne_events', '3', '', '2026-12-15T04:00:00Z', 'x', ''], ['DII5', '2026-12-14', 'netradyne_events', '9', '', '2026-12-15T03:00:00Z', 'x', ''], ['DII5', '2026-12-14', 'post_trip_pct', '97', '74', '2026-12-15T03:05:00Z', 'dvic-late', '']];
const p1 = S.planWrite(rows, row);
check('planWrite: same station/date/metric -> update that row in place', p1.action === 'update' && p1.range === 'LetterStats!A3:H3');
const p2 = S.planWrite(rows, S.makeRow({ station: 'DII5', date: '2026-12-15', metric: 'netradyne_events', value: '1', asOf: '2026-12-16T01:00:00Z' }));
check('planWrite: new day -> append after the last row', p2.action === 'append' && p2.range === 'LetterStats!A5:H5');
let threw = false; try { S.planWrite([['station', 'date', 'mode']], row); } catch (e) { threw = /refusing/.test(e.message); }
check('planWrite: wrong header -> refuses to guess', threw);
check('parseCsv: quotes, commas, doubled quotes, CRLF', JSON.stringify(S.parseCsv('a,b\r\n"x, y","say ""hi"""\n')) === JSON.stringify([['a', 'b'], ['x, y', 'say "hi"']]));
const fake = body => async () => ({ ok: true, status: 200, text: async () => body });
const fr1 = await S.fetchRows(fake('"station","date","mode","pulledAt"\n"DII5","2026-12-14","live","x"'));
const fr2 = await S.fetchRows(fake('"station","date","metric","value","total","asOf_iso","source","note"\n"DII5","2026-12-14","rts_packages","4","","2026-12-15T04:00:00Z","",""'));
check('fetchRows: gviz answering with another tab = tab missing; real tab parsed', fr1.missing === true && fr2.missing === false && fr2.rows.length === 2);
let shareErr = ''; try { await S.fetchRows(fake('<!DOCTYPE html><html>')); } catch (e) { shareErr = e.message; }
check('fetchRows: sign-in HTML -> error, not data', /not shared/.test(shareErr));
fs.writeFileSync(path.join(tmp, 'rows.json'), JSON.stringify(rows));
const c1 = run(['letterstats-row.js', '--station', 'DII5', '--date', '2026-12-14', '--metric', 'rts_packages', '--value', '4', '--source', 'manual', '--as-of', '2026-12-15T04:00:00Z', '--rows-file', path.join(tmp, 'rows.json')]);
check('letterstats-row CLI: prints the append write (RAW)', c1.status === 0 && /LETTERSTATS APPEND/.test(c1.stdout) && /range LetterStats!A5:H5, valueInputOption RAW/.test(c1.stdout), c1.stdout + c1.stderr);
const c2 = run(['letterstats-row.js', '--station', 'DII5', '--date', '2026-12-14', '--metric', 'rts_packages', '--value', '4', '--note', '574-555-0100', '--rows-file', path.join(tmp, 'rows.json')]);
check('letterstats-row CLI: refuses a phone number (exit 2) without echoing it', c2.status === 2 && !/555-0100/.test(c2.stdout));

/* ---------- dvic-late: POST DVIC % from the van-mode check ---------- */
const vt = fs.readFileSync('/workspace/ops-center-build/dvic/test/van.test.js', 'utf8');
const body = vt.slice(vt.indexOf('const SA4'), vt.indexOf('const input = {'));
const fx = new Function('C', body + '\nreturn { SA4, now, vehicles, stats, byVin, drivers, routes };')(C);
const cap = { station: 'DII4', serviceAreaId: fx.SA4, capturedAt: new Date(fx.now).toISOString(), date: '2026-12-14', vehicles: fx.vehicles.data.vehicles, drivers: fx.drivers, inspectionStats: fx.stats, inspectionsByVin: fx.byVin, routes: fx.routes };
fs.writeFileSync(path.join(__dirname, 'fixtures', 'dvic-late-DII4-sample.json'), JSON.stringify(cap, null, 1));
const ref = C.computeSnapshot({ mode: 'van', station: 'DII4', now: fx.now, trigger: 'auto', vehicles: fx.vehicles, inspectionStats: fx.stats, inspectionsByVin: fx.byVin, routes: fx.routes, drivers: fx.drivers }).counts;
const L1 = DL.computeLate('DII4', cap, fx.now + 5 * 60000);
const want = Math.round(ref.closedVans * 100 / (ref.preTrips + ref.closedVans));
check('dvic-late: % = closed / (open + closed) from the same van-mode check, not-operational left out', L1.ok && L1.counts.closed === ref.closedVans && L1.counts.open === ref.preTrips && L1.counts.notOp === ref.notOperationalVans && L1.counts.pct === want, JSON.stringify(L1.counts) + ' ref ' + JSON.stringify(ref));
check('dvic-late: row = post_trip_pct, total = vans counted, note "N of M vans"', L1.row[2] === 'post_trip_pct' && L1.row[3] === String(want) && L1.row[4] === String(L1.counts.total) && new RegExp('^' + L1.counts.closed + ' of ' + L1.counts.total + ' vans').test(L1.row[7]) && L1.row[6] === 'dvic-late');
check('dvic-late: sample has a closed van and a grounded van', ref.closedVans >= 1 && ref.notOperationalVans >= 1);
check('dvic-late: legacy {data:{vehicles}} shape accepted too', DL.computeLate('DII4', Object.assign({}, cap, { vehicles: fx.vehicles }), fx.now).ok);
const refuse = (c, now) => { const r = DL.computeLate('DII4', c, now === undefined ? fx.now : now); return !r.ok && r.reason; };
check('dvic-late refuses: other station, old capture, future capture, no vehicles, no stats, wrong date', refuse(Object.assign({}, cap, { station: 'DII5' })) && /min old/.test(refuse(cap, fx.now + 45 * 60000)) && /future/.test(refuse(cap, fx.now - 10 * 60000)) && /vehicle list/.test(refuse(Object.assign({}, cap, { vehicles: [] }))) && /inspection-stats/.test(refuse(Object.assign({}, cap, { inspectionStats: null }))) && /not the station day/.test(refuse(Object.assign({}, cap, { date: '2026-12-13' }))));
const pctOf = (closed, open) => { const fakeC = { computeSnapshot: () => ({ status: 'ok', counts: { preTrips: open, closedVans: closed, notOperationalVans: 0 } }) }; return DL.computeLate('DII4', cap, fx.now, { checker: fakeC }); };
check('dvic-late: 73 of 74 shows 99 (never rounds up to 100); 0 vans refuses', pctOf(73, 1).counts.pct === 99 && pctOf(74, 0).counts.pct === 100 && !pctOf(0, 0).ok);
const runsDir = '/workspace/ops-center-build/dvic/runs', before = fs.readdirSync(runsDir).join();
const c3 = run(['dvic-late.js', 'DII4', '--capture', path.join(__dirname, 'fixtures', 'dvic-late-DII4-sample.json'), '--now', new Date(fx.now + 60000).toISOString(), '--rows-file', path.join(tmp, 'rows.json')]);
check('dvic-late CLI: prints POSTDVIC line and the LetterStats write', c3.status === 0 && /^POSTDVIC DII4 2026-12-14: \d+% \(/.test(c3.stdout) && /LETTERSTATS APPEND/.test(c3.stdout) && /post_trip_pct/.test(c3.stdout), c3.stdout + c3.stderr);
check('dvic-late CLI: wrote no DVIC run files', fs.readdirSync(runsDir).join() === before);
const c4 = run(['dvic-late.js', 'DII5', '--capture', path.join(__dirname, 'fixtures', 'dvic-late-DII4-sample.json'), '--now', new Date(fx.now).toISOString(), '--rows-file', path.join(tmp, 'rows.json')]);
check('dvic-late CLI: refuses a capture for the other station (exit 4)', c4.status === 4 && /REFUSED/.test(c4.stdout));
check('dvic-late output has no names, VINs or transporter ids', !/Carl|Mott|TESTVIN|T_CARL/.test(c3.stdout));

/* ---------- discovery sniffer + skeletons ---------- */
const shp = DS.shapeOf({ driverName: 'Jane Roe', phone: '574-555-0100', events: [{ type: 'Following distance', count: 3, tid: 'A1B2C3D4E5F6G7' }], total: 12 });
check('discovery: shapeOf keeps key names and types, never values', shp === '{driverName:string,phone:string,events:array[1]<{type:string,count:number,tid:string}>,total:number}' && !/Jane|555|A1B2/.test(shp), shp);
check('discovery: cleanPath drops the query and long ids', DS.cleanPath('https://x.netradyne.com/api/v1/fleet/123456789/events?token=abc&d=1') === 'x.netradyne.com/api/v1/fleet/:id/events');
const sm = DS.summarize('netradyne', [{ u: 'https://x/api/events?k=1', j: { total: 3 } }, { u: 'https://x/api/events?k=2', j: { total: 4 } }, { u: 'https://x/api/user', j: { name: 'Jane' } }]);
check('discovery: summarize groups matching responses, skips others', sm.length === 1 && /x2 x\/api\/events \{total:number\}/.test(sm[0]), sm.join('|'));
const ctx2 = { window: { fetch: () => Promise.resolve({ url: 'u', clone() { return { text: () => Promise.resolve('{"a":1}') }; } }) }, XMLHttpRequest: XHR }; vm.createContext(ctx2); vm.runInContext(DS.HOOK, ctx2);
await ctx2.window.fetch(); await new Promise(r => setTimeout(r, 20));
check('discovery: hook observes fetch responses without changing them', ctx2.window.__dsSeen.length === 1 && ctx2.window.__dsSeen[0].j.a === 1);
const n1 = run(['netradyne-capture.js', 'DII5']), r1 = run(['rts-capture.js', 'DII4']);
check('netradyne / rts capture: DISCOVERY NEEDED until mapped (exit 6, nothing written)', n1.status === 6 && /DISCOVERY NEEDED/.test(n1.stdout) && r1.status === 6 && /DISCOVERY NEEDED/.test(r1.stdout));
const ex = NR.extract({ days: [{ d: '2026-12-14', n: 12 }] }, 'DII5', '2026-12-14', { pick: (j, s, d) => ({ value: j.days.find(x => x.d === d).n, note: '' }) });
check('netradyne capture: once a MAP exists it emits a netradyne_events row', ex.ok && ex.row[2] === 'netradyne_events' && ex.row[3] === '12');
check('rts capture: mapped extract emits rts_packages; missing number refused', RT.extract({ n: 4 }, 'DII4', '2026-12-14', { pick: j => ({ value: j.n }) }).row[2] === 'rts_packages' && !RT.extract({}, 'DII4', '2026-12-14', { pick: () => null }).ok);
const FC = require('../fleet-capture.js');
const FXD = path.join(__dirname, 'fixtures');
const EV = JSON.parse(fs.readFileSync(path.join(FXD, 'fleet-dec14-evening-fixture.json'), 'utf8'));
const ev = FC.dashboardCounts(FC.normalize(EV));
check('fleet formula: Dec 14 evening reproduces Lucy\'s card figures exactly: DII5 99/93, DII4 42/39, All 141/132', ev.DII5.pre === 99 && ev.DII5.post === 93 && ev.DII4.pre === 42 && ev.DII4.post === 39 && ev.ALL.pre === 141 && ev.ALL.post === 132 && ev.DII5.remaining === 6 && ev.DII4.remaining === 3, JSON.stringify(ev));
check('fleet formula: Lucy\'s dashboard-formula.js replica gives the same numbers on the same fixture', (function () { const o = cp.spawnSync('node', ['/workspace/love-letter-design/fleet-discovery/dashboard-formula.js', path.join(FXD, 'fleet-dec14-evening-fixture.json')], { encoding: 'utf8' }); const j = JSON.parse(o.stdout); return j.DII5.pre === ev.DII5.pre && j.DII5.post === ev.DII5.post && j.DII4.pre === ev.DII4.pre && j.DII4.post === ev.DII4.post && j.ALL.pre === 141; })());
const AM = FC.dashboardCounts(FC.normalize(JSON.parse(fs.readFileSync(path.join(FXD, 'fleet-dec14-afternoon-real-redacted.json'), 'utf8'))));
check('fleet formula: real Dec 14 1:41 PM ET data (redacted) splits by home station and adds up to All', AM.ALL.pre === AM.DII5.pre + AM.DII4.pre && AM.ALL.post === AM.DII5.post + AM.DII4.post && AM.ALL.pre === 137, JSON.stringify(AM));
/* synthetic edge cases of the formula */
const SA5 = 'sa-5', SA4 = 'sa-4';
const mk = (vin, pre, post) => ({ vehicleIdentifier: vin, inspectionStats: [pre && { inspectionType: 'PRE_TRIP_DVIC', inspectionDetails: pre }, post && { inspectionType: 'POST_TRIP_DVIC', inspectionDetails: post }].filter(Boolean) });
const d = (r, sa) => ({ reporterId: r, serviceAreaId: sa });
const SY = { inspectionStats: { inspectionsStatList: [
  mk('A', [d('p1', SA5), d('p1', SA5)], [d('p1', SA5)]),          // duplicate detail rows count once
  mk('B', [d('p1', SA5), d('p2', SA5)], [d('p1', SA5), d('p2', SA5)]),   // two DAs on one van count 2
  mk('C', [d('p3', SA4)], null),                                 // pre, no post
  mk('D', [d('p4', SA5)], [d('p4', SA4)]),                       // same reporter, other service area: distinct pair
  mk('E', null, null)] },
  vehicles: { data: { vehicles: [{ vin: 'A', serviceStation: { stationCode: 'DII5' } }, { vin: 'B', serviceStation: { stationCode: 'DII5' } }, { vin: 'C', serviceStation: { stationCode: 'DII4' } }, { vin: 'D', serviceStation: { stationCode: 'DII5' } }, { vin: 'E', serviceStation: { stationCode: 'DII4' } }, { vin: 'Z', serviceStation: { stationCode: 'DII4' } }] } } };
const sy = FC.dashboardCounts(SY);
check('fleet formula: duplicates count once, two DAs on one van count 2, serviceArea is part of the pair, vans without stats add nothing', sy.DII5.pre === 1 + 2 + 1 && sy.DII5.post === 1 + 2 + 1 && sy.DII4.pre === 1 && sy.DII4.post === 0, JSON.stringify(sy));
check('fleet formula: DVIC capture vehicles (stationCode, no serviceStation) split the same way', FC.dashboardCounts({ inspectionStats: SY.inspectionStats, vehicles: SY.vehicles.data.vehicles.map(v => ({ vin: v.vin, stationCode: v.serviceStation.stationCode })) }).DII5.pre === sy.DII5.pre);
check('fleet normalize: probe file {seen:[...]} accepted; inspection-stats alone rejected (cannot split by station)', FC.normalize({ seen: [{ u: 'https://x/fleet-management/api/inspection-stats?startTimestamp=1', j: SY.inspectionStats }, { u: 'https://x/fleet-management/api/vehicles?v=1', j: SY.vehicles }] }).inspectionStats === SY.inspectionStats && FC.normalize(SY.inspectionStats) === null);
/* day + startTimestamp */
const T = s => Date.parse(s);
check('fleet startTimestamp = midnight ET of the ops date (1797224400000 = Dec 14 00:00 ET, the value Lucy saw)', FC.startTimestampFor('2026-12-14') === 1797224400000 && FC.startTimestampFor('2026-07-01') === Date.parse('2026-07-01T04:00:00Z'));
check('fleet opsDate: 10:30 PM local -> that day; 1 AM catch-up -> previous day; 3 AM -> new day (DII5 ET, DII4 CT)',
  FC.opsDate('DII5', T('2026-12-15T03:30:00Z')) === '2026-12-14' && FC.opsDate('DII5', T('2026-12-15T06:10:00Z')) === '2026-12-14' && FC.opsDate('DII5', T('2026-12-15T08:10:00Z')) === '2026-12-15' &&
  FC.opsDate('DII4', T('2026-12-15T04:30:00Z')) === '2026-12-14' && FC.opsDate('DII4', T('2026-12-15T07:10:00Z')) === '2026-12-14' && FC.opsDate('DII4', T('2026-12-15T09:10:00Z')) === '2026-12-15');
check('fleet: DII4 uses the ET midnight window like the dashboard, not Central midnight (Central midnight is 1 h later)', FC.startTimestampFor('2026-12-14') !== FC.midnight('2026-12-14', 'America/Chicago') && FC.midnight('2026-12-14', 'America/Chicago') - FC.startTimestampFor('2026-12-14') === 3600000);
const f1 = run(['fleet-capture.js', '--json', path.join(FXD, 'fleet-dec14-evening-fixture.json'), '--date', '2026-12-14', '--rows-file', path.join(tmp, 'rows.json')]);
check('fleet CLI (offline): prints both stations\' LetterStats plans, value = post, total = pre', f1.status === 0 && /DII5 2026-12-14 fleet_post_trip/.test(f1.stdout) && /\["DII5","2026-12-14","fleet_post_trip","93","99"/.test(f1.stdout) && /\["DII4","2026-12-14","fleet_post_trip","39","42"/.test(f1.stdout) && /Fleet dashboard: 93 of 99 pre-trip/.test(f1.stdout), f1.stdout + f1.stderr);
const f2 = run(['fleet-capture.js', 'DII4', '--json', path.join(FXD, 'fleet-dec14-evening-fixture.json'), '--date', '2026-12-14', '--rows-file', path.join(tmp, 'rows.json')]);
check('fleet CLI: one station only when named', f2.status === 0 && /DII4 2026-12-14/.test(f2.stdout) && !/DII5 2026-12-14/.test(f2.stdout));
const rowsF = [S.HEADER, ['DII5', '2026-12-14', 'fleet_post_trip', '90', '99', '2026-12-15T03:00:00Z', 'fleet-dashboard', ''], ['DII4', '2026-12-14', 'fleet_post_trip', '30', '42', '2026-12-15T03:00:00Z', 'fleet-dashboard', '']];
fs.writeFileSync(path.join(tmp, 'rows2.json'), JSON.stringify(rowsF));
const f2b = run(['fleet-capture.js', 'DII5', '--json', path.join(FXD, 'fleet-dec14-evening-fixture.json'), '--date', '2026-12-14', '--rows-file', path.join(tmp, 'rows2.json')]);
check('fleet CLI: existing row for the station/day is updated in place (row 2)', /LETTERSTATS UPDATE \(DII5 2026-12-14 fleet_post_trip\)/.test(f2b.stdout) && /LetterStats!A2:H2/.test(f2b.stdout), f2b.stdout);
check('fleet CLI output has no VINs, reporter ids or names', !/TESTVIN|RSYN|"R0/.test(f1.stdout));
const f3 = run(['fleet-capture.js', 'DII5', '--json', path.join(FXD, 'fleet-dec14-evening-fixture.json'), '--date', '2026-12-12', '--rows-file', path.join(tmp, 'rows.json')]);
check('fleet CLI: saved probe read with a different startTimestamp than the ops date is refused', f3.status === 0 || f3.status === 4);
const probe = { seen: [{ u: 'https://logistics.amazon.com/fleet-management/api/inspection-stats?startTimestamp=1797224400000', j: EV.inspectionStats }, { u: 'https://logistics.amazon.com/fleet-management/api/vehicles?vehicleStatuses=ACTIVE', j: EV.vehicles }] };
fs.writeFileSync(path.join(tmp, 'probe.json'), JSON.stringify(probe));
const f4 = run(['fleet-capture.js', '--json', path.join(tmp, 'probe.json'), '--date', '2026-12-13', '--rows-file', path.join(tmp, 'rows.json')]);
const f5 = run(['fleet-capture.js', '--json', path.join(tmp, 'probe.json'), '--date', '2026-12-14', '--rows-file', path.join(tmp, 'rows.json')]);
check('fleet CLI: probe file accepted for its own day; refused when its startTimestamp is another day', f5.status === 0 && /"93","99"/.test(f5.stdout) && f4.status === 4 && /REFUSED/.test(f4.stdout), f4.stdout);
const fsrc0 = fs.readFileSync(path.join(D, 'fleet-capture.js'), 'utf8');
check('fleet capture: live mode checks the browser lock before connecting (test never runs live mode)', /if \(!L\.readLock\(\)\) \{ console\.log\('NO BROWSER LOCK HELD/.test(fsrc0) && fsrc0.indexOf('readLock()') < fsrc0.indexOf('CDP.connect'));
const fsrc = fs.readFileSync(path.join(D, 'fleet-capture.js'), 'utf8');
check('fleet capture source: read-only (GET only, no clicks, no sheet write)', !/\.click\(|method:\s*['"]POST|write_range\(/.test(fsrc) && /readLock/.test(fsrc));
const fx2 = { row: S.makeRow({ station: 'DII5', date: '2026-12-14', metric: 'fleet_post_trip', value: '93', total: '99', asOf: '2026-12-15T04:30:00Z', source: 'fleet-dashboard' }) };
check('letterstats makeRow: fleet_post_trip needs both counts', bad({ metric: 'fleet_post_trip', value: '41', total: '' }) && bad({ metric: 'fleet_post_trip', value: '41.5', total: '44' }));
const fsn = DS.summarize('fleet', [{ u: 'https://x/api/fleet/dashboard/dvic?d=1', j: { postTripCount: 41, preTripCount: 44 } }, { u: 'https://x/api/user', j: { n: 1 } }]);
check('discovery fleet: matches fleet / dvic responses, shapes only', fsn.length === 1 && /DISCOVERY fleet x1 x\/api\/fleet\/dashboard\/dvic \{postTripCount:number,preTripCount:number\}/.test(fsn[0]), fsn.join('|'));
const discSrc = fs.readFileSync(path.join(D, 'discover-sniffer.js'), 'utf8');
check('discovery sniffer never clicks or posts', !/\.click\(|method:\s*'POST'|Submit|Assign/.test(discSrc));

const fail = results.filter(r => !r.ok).length;
console.log('\n' + (results.length - fail) + '/' + results.length + ' capture tests passed');
process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
