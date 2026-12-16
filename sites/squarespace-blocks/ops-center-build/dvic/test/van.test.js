// GRO-59 (Dec 14 2026): van-based DVIC check (Cortex Fleet DVIRs as the source of truth). SAMPLE data only (made-up names and VINs).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const C = require('../checker/dvic-check.js');
let pass = 0, fail = 0; const results = [];
function check(name, ok, info) { results.push({ name, ok: !!ok }); if (ok) { pass++; console.log('PASS - ' + name); } else { fail++; console.log('FAIL - ' + name + (info ? ' :: ' + info : '')); } }

const SA4 = C.STATIONS.DII4.sa, SA5 = C.STATIONS.DII5.sa;
const now = Date.parse('2026-12-14T18:45:00Z');                 // 12:45 PM CT
const at = (hhmm) => Date.parse('2026-12-14T' + hhmm + ':00-06:00');
const VIN = n => 'TESTVIN0000' + String(n).padStart(6, '0');
function stat(vin, sa, pres, extra) { return { vehicleIdentifier: vin, inspectionStats: [{ inspectionType: 'PRE_TRIP_DVIC', totalInspectionsDone: pres.length, inspectionDetails: pres.map(id => ({ serviceAreaId: sa, reporterId: id })) }].concat(extra || []) }; }
const row = (type, who, s, secs) => ({ reportType: type, reporterName: who, startDate: s, endDate: secs === null ? null : s + secs * 1000 });
const vehicles = { data: { vehicles: [
  { vin: VIN(1), dspVehicleId: '#01 ALPHA - 0001 - EDV', operationalStatus: 'OPERATIONAL', serviceStation: { stationCode: 'DII4' } },
  { vin: VIN(2), dspVehicleId: '#02 BRAVO - 0002 - EDV', operationalStatus: 'OPERATIONAL', serviceStation: { stationCode: 'DII4' } },
  { vin: VIN(3), dspVehicleId: '#03 CHARLIE - 0003 - EDV', operationalStatus: 'OPERATIONAL', serviceStation: { stationCode: 'DII4' } },
  { vin: VIN(4), dspVehicleId: '#04 DELTA - 0004 - EDV', operationalStatus: 'GROUNDED', serviceStation: { stationCode: 'DII4' } },
  { vin: VIN(5), dspVehicleId: '#05 ECHO - 0005 - L', operationalStatus: 'OPERATIONAL', serviceStation: { stationCode: 'DII4' } },
  { vin: VIN(6), dspVehicleId: '#06 FOXTROT - 0006 - L', operationalStatus: 'OPERATIONAL', serviceStation: { stationCode: 'DII4' } },
  { vin: VIN(7), dspVehicleId: '#07 GOLF - 0007 - L', operationalStatus: 'OPERATIONAL', serviceStation: { stationCode: 'DII5' } },
  { vin: VIN(8), dspVehicleId: '#08 HOTEL - 0008 - EDV', operationalStatus: 'OPERATIONAL', serviceStation: { stationCode: 'DII4' } },
  { vin: VIN(9), dspVehicleId: '#09 INDIA - 0009 - EDV', operationalStatus: 'OPERATIONAL', serviceStation: { stationCode: 'DII4' } }
] } };
const stats = { inspectionsStatList: [
  stat(VIN(1), SA4, ['T_RON']),                         // route driver, full Cortex name differs ("Ron Q Dray Jr" vs route "Ron Dray Jr"): matched by transporter id
  stat(VIN(2), SA4, ['T_ANNA']),                         // trainee on another route's signed-out van: she is the person (not the absent driver)
  stat(VIN(3), SA4, ['T_CARL']),                         // pre then post: closed
  stat(VIN(4), SA4, ['T_DANA']),                         // grounded van
  stat(VIN(5), SA4, ['T_EVE', 'T_EVE']),                 // pre, post, pre (re-inspection): open, newest decides (under 90)
  stat(VIN(6), SA4, ['T_SWEEP']),                        // sweeper (not on any route)
  stat(VIN(7), SA5, ['T_OTHER']),                        // other station
  stat(VIN(8), SA4, ['T_FRAN']),                         // no end time
  stat(VIN(9), SA4, ['T_GUS', 'T_HAL'])                  // two inspectors on one van: ids ambiguous -> by name
] };
const byVin = {
  [VIN(1)]: { data: [row('PRE_TRIP_DVIC', 'Ron Q Dray Jr', at('12:14'), 538)] },
  [VIN(2)]: { data: [row('PRE_TRIP_DVIC', 'Anna Marie Wolde', at('11:49'), 152)] },
  [VIN(3)]: { data: [row('PRE_TRIP_DVIC', 'Carl Mott', at('07:40'), 60), row('POST_TRIP_DVIC', 'Carl Mott', at('11:00'), 120)] },
  [VIN(4)]: { data: [row('PRE_TRIP_DVIC', 'Dana Ruiz', at('11:30'), 200)] },
  [VIN(5)]: { data: [row('PRE_TRIP_DVIC', 'Eve Stone', at('10:02'), 148), row('POST_TRIP_DVIC', 'Eve Stone', at('10:06'), 139), row('PRE_TRIP_DVIC', 'Eve Stone', at('10:08'), 87), row('PRE_TRIP_DVIC', 'Old Yesterday', at('10:00') - 86400000, 10), row('PRE_TRIP_DVIC', 'Future Person', now + 600000, 10)] },
  [VIN(6)]: { data: [row('PRE_TRIP_DVIC', 'Sam Sweeper', at('08:10'), 45)] },
  [VIN(7)]: { data: [row('PRE_TRIP_DVIC', 'Otto Other', at('09:00'), 30)] },
  [VIN(8)]: { data: [row('PRE_TRIP_DVIC', 'Fran Lee', at('11:40'), null)] },
  [VIN(9)]: { data: [row('PRE_TRIP_DVIC', 'Gus Hart', at('11:10'), 95), row('PRE_TRIP_DVIC', 'Hal Ames', at('11:20'), 70)] }
};
const drivers = { T_RON: 'Ron Dray Jr', T_ANNA: 'Anna Wolde', T_CARL: 'Carl Mott', T_DANA: 'Dana Ruiz', T_EVE: 'Eve Stone', T_FRAN: 'Fran Lee', T_GUS: 'Gus Hart', T_HAL: 'Hal Ames', T_IMA: 'Ima Hays', T_SUE: 'Sue Grant', T_JO: 'J Kowalski' };
const routes = [
  { routeCode: 'CX161', routeId: 'r161', driver: 'Ima Hays', others: [], transporterIds: ['T_IMA'] },        // no DVIR at all (her signed-out van was inspected by Anna)
  { routeCode: 'CX162', routeId: 'r162', driver: 'Ron Dray Jr', others: [], transporterIds: ['T_RON'] },
  { routeCode: 'CX163', routeId: 'r163', driver: 'Anna Wolde', others: ['Dee Trainer'], transporterIds: ['T_ANNA', 'T_DEE'] },
  { routeCode: 'CX164', routeId: 'r164', driver: 'Carl Mott', others: [], transporterIds: ['T_CARL'] },
  { routeCode: 'CX165', routeId: 'r165', driver: 'Dana Ruiz', others: [], transporterIds: ['T_DANA'] },
  { routeCode: 'CX166', routeId: 'r166', driver: 'Eve Stone', others: [], transporterIds: ['T_EVE'] },
  { routeCode: 'CX167', routeId: 'r167', driver: 'Fran Lee', others: [], transporterIds: ['T_FRAN'] },
  { routeCode: 'CX168', routeId: 'r168', driver: 'Gus Hart', others: [], transporterIds: ['T_GUS'] },
  { routeCode: 'CX169', routeId: 'r169', driver: 'Hal Ames', others: [], transporterIds: [] },
  { routeCode: 'CX188', routeId: 'r188', driver: 'Sue Grant', others: [], transporterIds: ['T_SUE'] },
  { routeCode: 'CX190', routeId: 'r190', driver: '', others: [], transporterIds: [] }
];
const input = { mode: 'van', station: 'DII4', now, trigger: 'auto', vehicles, inspectionStats: stats, inspectionsByVin: byVin, routes, drivers };
const s = C.computeSnapshot(input);
const names = l => s[l].map(r => r.name).join(',');
const van = v => s.vans.find(x => x.vin4 === v);
check('van mode is used (v2, mode van)', s.v === 2 && s.mode === 'van' && s.status === 'ok');
check('other-station van excluded', !van('0007') && !JSON.stringify(s).includes('Otto Other'));
check('yesterday / future pre-trips ignored', !JSON.stringify(s).includes('Old Yesterday') && !JSON.stringify(s).includes('Future Person'));
check('open vans = operational + pre-trip + no later post-trip (6)', s.counts.preTrips === 6, JSON.stringify(s.counts));
check('person matched by Cortex transporter id even when the DVIR name differs', van('0001').routeCode === 'CX162' && van('0001').transporterId === 'T_RON' && van('0001').verdict === 'passed' && van('0001').seconds === 538);
check('inspector is the person: trainee Anna on CX163 (not the route driver of the signed-out van)', van('0002').name === 'Anna Wolde' && van('0002').routeCode === 'CX163');
check('pre-trip then post-trip = closed, not in under90 even at 60 s', van('0003').state === 'closed' && !names('under90').includes('Carl') && names('closedVan') === 'Carl Mott');
check('closed van still counts its driver as inspected', !names('notInspected').includes('Carl'));
check('grounded van = notOperational, not judged', van('0004').state === 'notOperational' && names('notOperational') === 'Dana Ruiz' && !names('passed').includes('Dana'));
check('pre, post, pre: open, newest pre-trip (87 s) decides', van('0005').state === 'open' && van('0005').seconds === 87 && van('0005').preTripsToday === 2 && names('under90').includes('Eve Stone'));
check('sweeper: inspector on no route', van('0006').sweeper === true && van('0006').routeCode === '' && s.counts.sweepers === 1);
check('no end time = unavailable', names('unavailable') === 'Fran Lee');
check('two inspectors on one van: newest pre-trip judged, both count as inspected', van('0009').inspector === 'Hal Ames' && van('0009').seconds === 70 && !names('notInspected').includes('Gus') && !names('notInspected').includes('Hal'));
check('not inspected = Cortex route drivers with no DVIR under their id or name (Ima, Sue)', names('notInspected') === 'Ima Hays,Sue Grant', names('notInspected'));
check('a driver is not marked inspected because someone else inspected her signed-out van', s.notInspected.some(r => r.name === 'Ima Hays' && r.routeCode === 'CX161'));
check('unassigned route noted, not counted as not inspected', s.counts.routes === 11 && s.notes.some(n => /1 route has no driver/.test(n)) && s.counts.notInspected === 2);
check('route drivers inspected = 8', s.counts.routeDriversInspected === 8, s.counts.routeDriversInspected);
check('under90 list holds only open vans under 90 s', s.under90.every(r => r.seconds < 90) && names('under90') === 'Eve Stone,Hal Ames,Sam Sweeper', names('under90'));
check('raw DVIR rows kept: every station row incl. post-trips (12), no other station, no phone-like strings', s.dvir.length === 12 && s.dvir.some(r => r.report === 'POST_TRIP_DVIC') && !/\+1\d{10}|\(\d{3}\)\s?\d{3}-\d{4}/.test(JSON.stringify(s.dvir)), s.dvir.length);
check('van label from the Fleet name', van('0001').van === 'ALPHA' && van('0006').van === 'FOXTROT');
const out = C.toSheetRows(s);
check('sheet rows: same 11 columns, all lists incl. closedVan / notOperational', out.rows.every(r => r.length === C.ROWS_HEAD.length) && out.rows.some(r => r[3] === 'closedVan') && out.rows.some(r => r[3] === 'notOperational'));
check('Status row_count equals the rows written', +out.status[16] === out.rows.length && out.status.length === C.STATUS_HEAD.length);
check('Status notes say van-based', /Van-based \(Cortex Fleet DVIRs\): 6 open vans, 1 with a post-trip, 1 not operational/.test(out.status[17]), out.status[17]);
check('page lists unchanged for page readers: under90/unavailable/notInspected/passed present', ['under90', 'unavailable', 'notInspected', 'passed'].every(l => out.rows.some(r => r[3] === l)));
// last name + first initial (shortened Cortex route name "J Kowalski" vs inspector "Jo Anne Kowalski")
const s2 = C.computeSnapshot(Object.assign({}, input, { routes: [{ routeCode: 'CX170', routeId: 'r170', driver: 'J Kowalski', transporterIds: [] }],
  inspectionStats: { inspectionsStatList: [stat(VIN(1), SA4, ['T_X'])] }, inspectionsByVin: { [VIN(1)]: { data: [row('PRE_TRIP_DVIC', 'Jo Anne Kowalski', at('11:00'), 120)] } }, drivers: {} }));
check('shortened Cortex name matched by last name + first initial', s2.counts.notInspected === 0 && s2.vans[0].routeCode === 'CX170' && s2.notes.some(n => /first initial/.test(n)));
// unknown van (not in Fleet list) treated as operational, with a note
const s3 = C.computeSnapshot(Object.assign({}, input, { vehicles: { data: { vehicles: [] } } }));
check('van missing from the Fleet list: treated as operational, noted', s3.vans.every(v => v.state !== 'notOperational') && s3.notes.some(n => /not in the Fleet vehicle list/.test(n)));
// legacy untouched
const leg = C.computeSnapshot({ station: 'DII4', now, inspectionStats: stats, inspectionsByVin: byVin, routes });
check('legacy check unchanged without mode (v1, no vans/dvir)', leg.v === 1 && !leg.vans && !leg.dvir);

// dvic-post end to end (temp dirs; no network, no sheet writes)
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'dvicvan-')); const env = Object.assign({}, process.env, { DVIC_RUNS: T + '/runs', DVIC_DOWNLOADS: T + '/dl', LRTS_TEST_DIR: T + '/sheet', LRTS_FAKE_NOW: '2026-12-14T18:46:00Z' });
fs.mkdirSync(T + '/dl'); fs.mkdirSync(T + '/sheet');
fs.writeFileSync(T + '/sheet/Status.csv', C.STATUS_HEAD.join(',') + '\n'); fs.writeFileSync(T + '/sheet/Rows_DII4.csv', C.ROWS_HEAD.join(',') + '\n');
const slim = vehicles.data.vehicles.map(C.slimVehicle);
const cap = { station: 'DII4', serviceAreaId: SA4, capturedAt: new Date(now).toISOString(), date: '2026-12-14', routes, drivers, vehicles: slim, inspectionStats: stats, inspectionsByVin: byVin };
fs.writeFileSync(T + '/dl/dvic-DII4-capture.json', JSON.stringify(cap));
const P = path.join(__dirname, '..', 'pipeline', 'dvic-post.js');
let r = cp.spawnSync('node', [P, 'DII4'], { env, encoding: 'utf8' });
check('dvic-post: capture with a vehicle list runs van-based', r.status === 0 && /mode van \(open vans 6, closed_vans 1, not_operational 1; DVIR rows 12/.test(r.stdout), r.stdout + r.stderr);
const dd = T + '/runs/2026-12-14/dvir'; const files = fs.existsSync(dd) ? fs.readdirSync(dd) : [];
check('dvic-post: DVIR rows for the check kept in runs/<date>/dvir (0600)', files.length === 1 && (fs.statSync(dd + '/' + files[0]).mode & 0o777) === 0o600 && JSON.parse(fs.readFileSync(dd + '/' + files[0])).dvir.length === 12);
const rowsWritten = JSON.parse(fs.readFileSync(T + '/runs/2026-12-14/work/DII4-rows-values.json')).filter(x => x[0]);
check('dvic-post: rows file = van rows (Rows first, then Status)', rowsWritten.length === out.rows.length && /1\. write_range.*Rows_DII4/.test(r.stdout) && /2\. write_range.*Status/.test(r.stdout));
r = cp.spawnSync('node', [P, 'DII4', '--legacy'], { env, encoding: 'utf8' });
check('dvic-post --legacy forces the old check', r.status === 0 && /mode legacy/.test(r.stdout));
delete cap.vehicles; fs.writeFileSync(T + '/dl/dvic-DII4-capture.json', JSON.stringify(cap));
r = cp.spawnSync('node', [P, 'DII4'], { env, encoding: 'utf8' });
check('dvic-post: old capture without a vehicle list falls back to legacy', r.status === 0 && /mode legacy/.test(r.stdout));
fs.rmSync(T, { recursive: true, force: true });
// template carries the vehicles GET + transporter ids, and stays read-only
const tpl = fs.readFileSync(path.join(__dirname, '..', 'pipeline', 'capture-dvic.template.js'), 'utf8');
check('capture template: Fleet vehicle list GET, transporter ids, drivers, vehicles in the capture', /\/fleet-management\/api\/vehicles\?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING/.test(tpl) && /r\.transporterIds = c \?/.test(tpl) && /vehicles: cap\.vehicles \|\| null/.test(tpl) && /drivers: cap\.drivers/.test(tpl));
check('capture template: no write methods (only GET fetches)', !/method:\s*['"](POST|PUT|PATCH|DELETE)/i.test(tpl));

console.log('\n' + pass + '/' + (pass + fail) + ' passed');
fs.writeFileSync(__dirname + '/van-results.json', JSON.stringify(results, null, 1));
process.exit(fail ? 1 : 0);
