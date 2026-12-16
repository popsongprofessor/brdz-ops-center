/* Offline tests for netradyne-live.js / rts-live.js pure parts (synthetic fixtures built from the Dec 14 live response SHAPES; no names, ids or real values). */
'use strict';
const NL = require('../netradyne-live.js'), RL = require('../rts-live.js'), LL = require('../ll-live-lib.js'), S = require('../letterstats-lib.js');
const results = []; function check(n, ok, x) { results.push(ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (ok || x === undefined ? '' : ' :: ' + String(x).slice(0, 300))); }
const U = (ds, st, d) => 'https://logistics.amazon.com/performance/api/v1/getData?dataSetId=' + ds + '&dsp=BRDZ&dspId=x&from=' + d + '&station=' + st + '&timeFrame=Daily&to=' + d;
const resp = (ds, st, d, rows) => ({ u: U(ds, st, d), j: { tableData: { [ds]: { rows: rows.map(r => JSON.stringify(r)) } } } });
const ev = (id, type, d, st) => ({ event_id: id, dashboard_metric_type: type, data_date: d, station_code: st });
const seen = st => [resp('da_dsp_station_daily_safety_oss_events_real_time', st, '2026-12-14', [ev('1', 'Speeding', '2026-12-14', st), ev('2', 'Speeding', '2026-12-14', st), ev('3', 'Seatbelt', '2026-12-14', st), ev('4', 'Speeding', '2026-12-13', st)]),
  resp('dsp_station_daily_safety_oss_intraday', st, '2026-12-14', [{ data_date: '2026-12-14', station_code: st, seatbelt_events: 1, speeding_events: 1, distraction_events: 0, following_distance_events: 0, sign_signal_events: 0 }]),
  resp('dsp_station_daily_working_device', st, '2026-12-14', [{ data_date: '2026-12-14', station_code: st, trips_with_defects_not_exempted: 5 }])];
let r = NL.compute('DII5', '2026-12-14', seen('DII5'), 'Based on\n\n1\n\ntotal events\n\nBased on\n\n1\n\ntotal events');
check('netradyne: realtime counts only the day, scorecard sums 5 metrics, device defects separate', r.ok && r.counts.realtime === 3 && r.counts.scorecard === 2 && r.counts.deviceDefects === 5 && !r.warn, JSON.stringify(r));
check('netradyne: breakdown has types and counts only', /Speeding 2, Seatbelt 1/.test(r.note));
check('netradyne: other station response is ignored (refuses when only DII4 data)', !NL.compute('DII5', '2026-12-14', seen('DII4'), '').ok);
check('netradyne: page card mismatch is warned', /differ/.test(NL.compute('DII5', '2026-12-14', seen('DII5'), 'Based on 7 total events').warn));
check('netradyne: zero events in the real-time response is a real 0, not a refusal', (x => x.ok && x.counts.realtime === 0)(NL.compute('DII4', '2026-12-14', [resp('da_dsp_station_daily_safety_oss_events_real_time', 'DII4', '2026-12-14', [])], '')));
const row = S.makeRow({ station: 'DII5', date: '2026-12-14', metric: 'netradyne_events', value: '3', asOf: '2026-12-15T04:00:00Z', source: 'netradyne-live', note: r.note }); check('netradyne: note passes the LetterStats privacy check', row[2] === 'netradyne_events');
const route = (code, sum, st, co, d) => ({ routeCode: code, companyId: co === undefined ? LL.CO : co, serviceAreaId: LL.SA[st || 'DII5'], localDate: (d || '2026-12-14').split('-').map(Number), routeDeliveryProgress: { routePackageSummary: sum } });
const rs = (routes) => [{ u: 'https://logistics.amazon.com/operations/execution/api/route-summaries?x=1', j: { rmsRouteSummaries: routes } }];
const rr = RL.compute('DII5', '2026-12-14', rs([route('CX1', { DELIVERED: 100, RETURNED: 2, UNDELIVERABLE: 1, REMAINING: 0 }), route('TX1', { DELIVERED: 90, RETURNED: 3, PICKUP_FAILED: 4 }), route('CX9', { RETURNED: 50 }, 'DII5', 'other-co')]), '9\n\nReturned to station\n\n4');
check('rts: sums RETURNED / UNDELIVERABLE / PICKUP_FAILED over BRDZ routes only; card text must match', !rr.ok && /differs from the page card/.test(rr.reason), JSON.stringify(rr));
const rr2 = RL.compute('DII5', '2026-12-14', rs([route('CX1', { RETURNED: 2, UNDELIVERABLE: 1 }), route('TX1', { RETURNED: 3, PICKUP_FAILED: 4 }), route('CX9', { RETURNED: 50 }, 'DII5', 'other-co')]), '\n5\n\nReturned to station\n\n4');
check('rts: matching card passes (5 returned, 1 undeliverable, 4 pickup failed, other company excluded)', rr2.ok && rr2.sum.RETURNED === 5 && rr2.sum.UNDELIVERABLE === 1 && rr2.sum.PICKUP_FAILED === 4 && rr2.cardChecked, JSON.stringify(rr2));
check('rts: no response / wrong service area / wrong date / no routes all refuse', !RL.compute('DII5', '2026-12-14', [], '').ok && !RL.compute('DII5', '2026-12-14', rs([route('CX1', {}, 'DII4')]), '').ok && !RL.compute('DII5', '2026-12-14', rs([route('CX1', {}, 'DII5', undefined, '2026-12-13')]), '').ok && !RL.compute('DII5', '2026-12-14', rs([]), '').ok);
check('opsDate: 1 AM local is still the previous day; 10:30 PM is the same day', LL.opsDate('DII5', Date.parse('2026-12-15T06:00:00Z')) === '2026-12-14' && LL.opsDate('DII5', Date.parse('2026-12-15T03:30:00Z')) === '2026-12-14' && LL.opsDate('DII4', Date.parse('2026-12-15T07:00:00Z')) === '2026-12-14' && LL.opsDate('DII4', Date.parse('2026-12-15T10:00:00Z')) === '2026-12-15');
const rt = row; check('rts row builds', S.makeRow({ station: 'DII5', date: '2026-12-14', metric: 'rts_packages', value: '79', asOf: '2026-12-15T04:00:00Z', source: 'rts-live', note: 'returned; returned 79, undeliverable 20, remaining 3 on 94 routes' })[3] === '79');
console.log(results.filter(Boolean).length + '/' + results.length + ' live-lucy tests passed'); process.exit(results.every(Boolean) ? 0 : 1);
