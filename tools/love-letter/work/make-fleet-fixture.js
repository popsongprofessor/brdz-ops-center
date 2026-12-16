'use strict';
/* Builds the Fleet dashboard fixture. Base = the REAL Dec 14 2026 inspection-stats + vehicle list saved at 1:41 PM ET
   (dvic-dvir-rework/live), with VINs and reporter ids replaced by placeholders. That base has almost no post-trips yet, so the EVENING
   case adds synthetic post-trip / pre-trip detail rows until the card formula gives exactly Lucy's Dec 14 ~11:30 PM ET figures
   (DII5 99/93, DII4 42/39, All 141/132). The added rows are synthetic; the counts are Lucy's. */
const fs = require('fs'), path = require('path');
const list = require('/workspace/dvic-dvir-rework/live/vehicles.json').data.vehicles;
const ins = JSON.parse(JSON.stringify(require('/workspace/dvic-dvir-rework/live/inspection-stats.json')));
const vm = {}, rm = {}; let vn = 0, rn = 0;
const V = v => vm[v] || (vm[v] = 'TESTVIN' + String(++vn).padStart(6, '0'));
const R = r => rm[r] || (rm[r] = 'R' + String(++rn).padStart(4, '0'));
const vehicles = list.map(v => ({ vin: V(v.vin), operationalStatus: v.operationalStatus, status: v.status, serviceStation: { stationCode: v.serviceStation.stationCode, serviceAreaId: v.serviceStation.serviceAreaId } }));
ins.inspectionsStatList.forEach(v => { v.vehicleIdentifier = V(v.vehicleIdentifier); v.inspectionStats.forEach(s => (s.inspectionDetails || []).forEach(d => { d.reporterId = R(d.reporterId); })); });
delete ins.providerId;
const home = {}; vehicles.forEach(v => { home[v.vin] = v.serviceStation.stationCode; });
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
const base = { note: 'real Dec 14 2026 1:41 PM ET inspection-stats + vehicles, ids replaced', capturedAt: '2026-12-14T18:41:00Z', inspectionStats: ins, vehicles: { data: { vehicles } } };

const evening = JSON.parse(JSON.stringify(base)); evening.note = 'base above + synthetic evening post-trips / extra pre-trips, tuned to Lucy\'s Dec 14 ~11:30 PM ET card figures'; evening.capturedAt = '2026-12-15T04:30:00Z';
const E = evening.inspectionStats.inspectionsStatList;
const entry = vin => { let e = E.find(x => x.vehicleIdentifier === vin); if (!e) { e = { vehicleIdentifier: vin, inspectionStats: [] }; E.push(e); } return e; };
const stat = (e, type) => { let s = e.inspectionStats.find(x => x.inspectionType === type); if (!s) { s = { inspectionType: type, totalInspectionsDone: 0, inspectionDetails: [] }; e.inspectionStats.push(s); } return s; };
const pairs = (e, type) => { const s = e.inspectionStats.find(x => x.inspectionType === type); return s ? new Set((s.inspectionDetails || []).map(d => d.reporterId + '-' + d.serviceAreaId)).size : 0; };
let syn = 0;
function addPair(e, type, sa) { const s = stat(e, type); s.inspectionDetails.push({ serviceAreaId: sa, reporterId: 'RSYN' + String(++syn).padStart(4, '0') }); s.totalInspectionsDone = s.inspectionDetails.length; }
function totals(st) { let pre = 0, post = 0; E.forEach(e => { if (home[e.vehicleIdentifier] !== st) return; pre += pairs(e, 'PRE_TRIP_DVIC'); post += pairs(e, 'POST_TRIP_DVIC'); }); return { pre, post }; }
const TARGET = { DII5: { pre: 99, post: 93 }, DII4: { pre: 42, post: 39 } };
for (const st of ['DII5', 'DII4']) {
  const vans = vehicles.filter(v => v.serviceStation.stationCode === st).map(v => v.vin);
  // 1. every van with a pre-trip gets matching post-trips (evening: nearly all done)
  E.forEach(e => { if (home[e.vehicleIdentifier] !== st) return; const a = pairs(e, 'PRE_TRIP_DVIC'); while (pairs(e, 'POST_TRIP_DVIC') < a) addPair(e, 'POST_TRIP_DVIC', SA[st]); });
  // 2. raise pre-trips (a second DA on some van) up to the target
  let i = 0; while (totals(st).pre < TARGET[st].pre) { addPair(entry(vans[i % vans.length]), 'PRE_TRIP_DVIC', SA[st]); i++; }
  // 3. leave "remaining" pre-trips without a post-trip: remove one post pair from vans that have one, until post hits the target
  const rem = E.filter(e => home[e.vehicleIdentifier] === st && pairs(e, 'POST_TRIP_DVIC') > 0);
  let k = rem.length - 1; while (totals(st).post > TARGET[st].post && k >= 0) { const s = stat(rem[k], 'POST_TRIP_DVIC'); s.inspectionDetails.pop(); s.totalInspectionsDone = s.inspectionDetails.length; k--; }
  console.log(st, JSON.stringify(totals(st)));
}
const dir = path.join(__dirname, '..', 'capture-next', 'test', 'fixtures');
fs.writeFileSync(path.join(dir, 'fleet-dec14-afternoon-real-redacted.json'), JSON.stringify(base, null, 1));
fs.writeFileSync(path.join(dir, 'fleet-dec14-evening-fixture.json'), JSON.stringify(evening, null, 1));
