'use strict';
// Dec 21 2026 (Clifford): the Late RTS 10-hour clock starts at the stand-up table time for the route's wave (wave = departure - 25).
const test = require('node:test'), assert = require('node:assert');
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'sites', 'squarespace-blocks', 'ops-center-build', 'late-rts', 'pipeline', 'late-rts-core.js'));
const MIN = 60000;
function snap(station, dep) {
  const tz = C.CFG.STATIONS[station].tz;
  const raw = { station, day: '2026-12-21', mode: 'pre', pulledAt: C.wallToMs('2026-12-21', '9:00 AM', tz), drivers: { T1: 'Sample Driver' }, details: {}, positions: {},
    routes: [{ routeCode: 'CX180', transporterIds: ['T1'], serviceTypeName: 'Standard Parcel Electric - Rivian MEDIUM', routeDuration: 500 * 60, plannedDepartureTime: C.wallToMs('2026-12-21', dep, tz), lat: 41.5, lng: -87.3 }] };
  return C.buildSnapshot(raw, {}, raw.pulledAt).routes[0];
}
const clock = (o, st) => { const p = C.localParts(o, C.CFG.STATIONS[st].tz).min; return Math.floor(p / 60) + ':' + String(p % 60).padStart(2, '0'); };
test('DII4 12:05 wave (12:35 departure, CX180 on Dec 21): clock starts at the 11:40 stand-up, 10-hour mark 21:40', () => {
  const o = snap('DII4', '12:35 PM');
  assert.equal(o.clockInSrc, 'standup-table'); assert.equal(o.wave, '12:05');
  assert.equal(clock(o.clockIn, 'DII4'), '11:40'); assert.equal(clock(o.limit, 'DII4'), '21:40');
});
test('DII4 12:10 wave (12:40 departure): 11:40 stand-up', () => { const o = snap('DII4', '12:40 PM'); assert.equal(o.wave, '12:10'); assert.equal(clock(o.clockIn, 'DII4'), '11:40'); });
test('DII5 12:30 wave (12:55 departure): 12:05 stand-up', () => { assert.equal(clock(snap('DII5', '12:55 PM').clockIn, 'DII5'), '12:05'); });
test('DII5 11:45 wave (12:10 departure): 11:15 stand-up', () => { const o = snap('DII5', '12:10 PM'); assert.equal(clock(o.clockIn, 'DII5'), '11:15'); assert.equal(o.clockInSrc, 'standup-table'); });
test('a wave not in the table (Cycle 0, 8:00 departure) keeps departure - 40, marked as such', () => {
  const o = snap('DII4', '8:00 AM'); assert.equal(o.clockInSrc, 'cortex-departure'); assert.equal(o.dep - o.clockIn, 40 * MIN);
});
test('planned day counts the longer stand-up + load-out time (clock-out = clock-in + day)', () => {
  const o = snap('DII4', '12:35 PM'), v2 = o.views ? (o.views[2] || o.views['2']) : null;
  const day = (o.projOut - o.clockIn) / MIN;
  assert.ok(day >= 55 + 500 + 45 - 1, 'day ' + day);   // 55 before departure + routed + 15 RTS + 30 break
  assert.equal(o.margin, Math.round(600 - day));
});
