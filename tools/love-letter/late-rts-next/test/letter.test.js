/* Love Letter automation (Dec 14 2026): Late RTS pipeline additions. Prints PASS/FAIL only: no names, ids or phones are printed.
   - rescue.byDetail {tid,name,stops,done} + byNames (by stays names for the Late RTS page)
   - route.ownName on multi-driver routes (real Dec 14 DII5 history capture, route CX309: rescuer listed first)
   - summary.pickups / summary.hub from per-stop pk / hub flags; summary.ownTids incl. TX + AmFlex own drivers
   - capture-onroad.js keeps pk / hub per stop (mock tap, no browser); history STOP_KEYS keeps them
   - on-road late tail: opsDate, windowStatus until 1:00 AM or every route finished, allFinishedFromRows */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const C = require('../pipeline/late-rts-core.js'), L = require('../pipeline/onroad-lib.js'), H = require('../pipeline/onroad-history.js');
const results = []; const check = (n, ok) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n); };
const HIST = '/workspace/ops-center-build/late-rts/history/2026-12-14/DII5-1403.json.gz';

/* ---- real capture: CX309 rescued, rescuer listed first ---- */
if (fs.existsSync(HIST)) {
  const rec = H.read(HIST), cap = rec.capture;
  const raw = { station: 'DII5', day: '2026-12-14', mode: 'live', pulledAt: Date.parse(rec.meta.capturedAt), routes: cap.routes, drivers: cap.drivers, details: cap.details, positions: cap.positions };
  const snap = C.buildSnapshot(JSON.parse(JSON.stringify(raw)), {}, raw.pulledAt);
  const r = snap.routes.find(o => o.code === 'CX309'), rs = r && r.live && r.live.rescue;
  check('CX309: rescue separable with a primary (own driver) id', !!(rs && rs.separable && rs.primary));
  const pIdx = r.transporterIds.indexOf(rs.primary);
  check('CX309: the own driver is NOT the first listed driver (the rescuer is)', pIdx > 0);
  check('CX309: route.ownName = the own driver (name at the primary id), not the first name in the driver string', r.ownName === cap.drivers[rs.primary] && r.ownName !== String(r.driver).split(' + ')[0]);
  check('CX309: by stays a list of names (Late RTS page unchanged)', Array.isArray(rs.by) && rs.by.every(x => typeof x === 'string') && JSON.stringify(rs.byNames) === JSON.stringify(rs.by));
  const bd = rs.byDetail || [];
  check('CX309: byDetail has one rescuer with 23 stops (matches rescue.stops)', bd.length === 1 && bd[0].stops === 23 && bd[0].stops === rs.stops && bd[0].tid !== rs.primary);
  check('CX309: byDetail.done sums to rescue.done', bd.reduce((n, b) => n + b.done, 0) === rs.done);
  const own = snap.summary.ownTids || [];
  const txOwn = cap.routes.filter(x => /^TX/i.test(x.routeCode) && (x.transporterIds || []).length === 1).map(x => x.transporterIds[0]);
  check('summary.ownTids includes TX route drivers (TX routes are not in snapshot routes)', txOwn.length > 0 && txOwn.every(t => own.indexOf(t) >= 0) && !snap.routes.some(o => /^TX/i.test(o.code)));
  check('summary.ownTids: CX309 own driver in, its rescuer only if they own another route', own.indexOf(rs.primary) >= 0);
  check('summary.pickups / hub = null on a capture without pk/hub flags (pre Dec 14 build)', snap.summary.pickups === null && snap.summary.hub === null);
  check('single-driver routes get no ownName', snap.routes.filter(o => o.transporterIds.length === 1).every(o => o.ownName === undefined));
  /* same capture with flags: two pickups (one done, one attempted), one hub (done), one foreign stop and stop 1 ignored */
  const raw2 = JSON.parse(JSON.stringify(raw)), codes = Object.keys(raw2.details).filter(c => /^CX/.test(c)).slice(0, 2);
  Object.values(raw2.details).forEach(d => (d.stops || []).forEach(s => { s.pk = 0; s.hub = 0; }));
  const s0 = raw2.details[codes[0]].stops, s1 = raw2.details[codes[1]].stops;
  s0[0].pk = 3;                                                          // stop 1 = station: ignored
  s0[3].pk = 2; s0[3].status = 'COMPLETE'; s0[4].pk = 1; s0[4].status = 'ATTEMPTED'; s0[5].hub = 1; s0[5].status = 'COMPLETE';
  s1[6].pk = 1; s1[6].status = 'COMPLETE'; s1[6].rc = 'CX9999';           // belongs to another route: ignored
  s1[7].hub = 1; s1[7].status = 'NOT_STARTED';
  const sn2 = C.buildSnapshot(raw2, {}, raw.pulledAt), P = sn2.summary.pickups, HB = sn2.summary.hub;
  check('summary.pickups: 2 stops, 3 tasks, 1 done, attempted listed', P && P.stops === 2 && P.tasks === 3 && P.done === 1 && P.attempted.length === 1);
  check('summary.hub: 2 stops, 1 done', HB && HB.stops === 2 && HB.done === 1);
  const pre = C.buildSnapshot(Object.assign(JSON.parse(JSON.stringify(raw)), { mode: 'pre' }), {}, raw.pulledAt);
  check('pre-loadout snapshot: pickups / hub / ownTids are null', pre.summary.pickups === null && pre.summary.hub === null && pre.summary.ownTids === null);
} else console.log('SKIP - real Dec 14 history file not on this box');

/* ---- synthetic rescue: two rescuers, swapped-from driver is never a rescuer ---- */
(function () {
  const t0 = Date.parse('2026-12-14T17:00:00Z'), M = 60000;
  const stops = []; for (let i = 1; i <= 12; i++) stops.push({ seq: i, drop: true, status: i <= 10 ? 'COMPLETE' : 'NOT_STARTED', pe: new Date(t0 + i * 10 * M).toISOString(), ae: i <= 10 ? new Date(t0 + i * 11 * M).toISOString() : null, tid: i <= 6 ? 'A' : i <= 9 ? 'B' : i <= 10 ? 'C' : 'A', rc: 'CX1', lat: 41 + i / 100, lng: -86 });
  const raw = { station: 'DII5', day: '2026-12-14', mode: 'live', pulledAt: t0 + 200 * M,
    routes: [{ routeCode: 'CX1', routeId: 'r1', transporterIds: ['B', 'A', 'C'], serviceTypeName: 'Standard Parcel', routeDuration: 36000, lat: 41, lng: -86 },
      { routeCode: 'CX2', routeId: 'r2', transporterIds: ['B'], serviceTypeName: 'Standard Parcel', routeDuration: 36000, lat: 41.1, lng: -86 },
      { routeCode: 'TX1', routeId: 'r3', transporterIds: ['C'], serviceTypeName: 'DSP Initiated', routeDuration: 3600, lat: 41.2, lng: -86 }],
    drivers: { A: 'Own Driver', B: 'Res One', C: 'Tx Helper' }, details: { CX1: { plannedDepartureTime: new Date(t0).toISOString(), plannedRtsTime: new Date(t0 + 600 * M).toISOString(), routeStatus: 'IN_PROGRESS', stops } }, positions: {} };
  const sn = C.buildSnapshot(raw, {}, raw.pulledAt), r = sn.routes.find(o => o.code === 'CX1'), rs = r.live.rescue;
  check('synthetic: own driver = A (no other CX route), ownName "Own Driver" although B is listed first', rs.primary === 'A' && r.ownName === 'Own Driver');
  const by = {}; (rs.byDetail || []).forEach(b => { by[b.name] = b; });
  check('synthetic: byDetail stops per rescuer (B 3, C 1) and done counts', by['Res One'] && by['Res One'].stops === 3 && by['Res One'].done === 3 && by['Tx Helper'] && by['Tx Helper'].stops === 1);
  check('synthetic (no pkgs in the capture): byDetail.pkgs is null, so the page counts by stops', (rs.byDetail || []).every(b => b.pkgs === null && b.pkgsDone === null));
  check('synthetic: ownTids has A, B (CX2) and C (TX1)', ['A', 'B', 'C'].every(x => sn.summary.ownTids.indexOf(x) >= 0));
})();

/* ---- capture-onroad.js keeps pk / hub (mock tap, no browser, nothing sent) ---- */
(function () {
  const SRC = fs.readFileSync(path.join(__dirname, '../pipeline/capture-onroad.js'), 'utf8');
  const O = 'https://logistics.amazon.com/operations/execution/dv/';
  const tap = {
    [O + 'routes/route-summaries?x=1']: { routeSummaries: [{ routeId: 'rid-1', routeCode: 'CX1', routeDuration: 3600, serviceTypeName: 'Standard Parcel', transporters: [{ transporterId: 'T1', firstName: 'Ann', lastName: 'One', blockDurationInMinutes: 600 }] }] },
    [O + 'routes/rid-1/route-details']: { rmsRouteDetails: { routeCode: 'CX1', routeId: 'rid-1', plannedRtsTime: 1, plannedDepartureTime: 1, routeStatus: 'IN_PROGRESS', stops: [
      { sequenceNumber: 1, status: 'COMPLETE', tasks: [{ taskType: 'PICK_UP' }] },
      { sequenceNumber: 2, status: 'COMPLETE', customerReturnStopFlag: true, tasks: [{ taskType: 'PICK_UP', customerReturnTaskFlag: true }, { taskType: 'PICK_UP', customerReturnTaskFlag: true }, { taskType: 'DROP_OFF' }] },
      { sequenceNumber: 3, status: 'ATTEMPTED', tasks: [{ taskType: 'PICK_UP', customerReturnTaskFlag: true }] },
      { sequenceNumber: 4, status: 'NOT_STARTED', firstLegStopFlag: true, tasks: [{ taskType: 'DROP_OFF' }] },
      { sequenceNumber: 5, status: 'NOT_STARTED', tasks: [{ taskType: 'DROP_OFF', deliverToHubTaskFlag: true }] },
      { sequenceNumber: 6, status: 'COMPLETE', tasks: [{ taskType: 'DROP_OFF' }] } ] } }
  };
  const m = new Map(), ss = { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } };
  const ctx = { sessionStorage: ss, console: { log() {}, warn() {} }, location: { href: O + 'routes?provider=ALL_DRIVERS&selectedDay=2026-12-14&serviceAreaId=ee398185-5f7b-4242-b63b-7defc3651b01' },
    URL: class U extends URL { static createObjectURL() { return 'blob:x'; } static revokeObjectURL() {} }, document: { createElement: () => ({ style: {}, click() {}, remove() {} }), body: { appendChild() {} }, documentElement: { appendChild() {} } },
    XMLHttpRequest: { prototype: { open() {} } }, __brdzTap: { byUrl: tap }, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {} };
  ctx.window = ctx; ctx.window.fetch = () => new Promise(() => {}); ctx.window.__lrNoDownload = true;
  vm.createContext(ctx); vm.runInContext(SRC.replace("'__LRTS_RUN_ID__'", "'2026-12-14-1410'"), ctx);
  let out = null; try { out = JSON.parse(ctx.window.__lrLiveExport()); } catch (e) { out = null; }
  const st = out && out.details && out.details.CX1 && out.details.CX1.stops;
  check('capture: route-details stops recorded from the tap', !!(st && st.length === 6));
  if (st) {
    const by = {}; st.forEach(s => { by[s.seq] = s; });
    check('capture: pk = pickup task count on customer-return stops (2, 1), 0 elsewhere', by[2].pk === 2 && by[3].pk === 1 && by[4].pk === 0 && by[6].pk === 0);
    check('capture: pkgs = DROP_OFF task count per stop (stop 2: 1 of its 3 tasks, stop 3 pickup only: 0, stop 6: 1)', by[2].pkgs === 1 && by[3].pkgs === 0 && by[6].pkgs === 1 && by[4].pkgs === 1);
    check('history: captureSubset keeps pkgs', H.captureSubset(out).details.CX1.stops[1].pkgs === 1);
    check('capture: hub flag from firstLegStopFlag and deliverToHubTaskFlag', by[4].hub === 1 && by[5].hub === 1 && by[2].hub === 0 && by[6].hub === 0);
    const sub = H.captureSubset(out).details.CX1.stops;
    check('history: captureSubset keeps pk and hub', sub[1].pk === 2 && sub[3].hub === 1);
  }
})();


/* ---- package counts per rescuer (Dec 14 2026: rescue threshold = packages) ---- */
(function () {
  const t0 = Date.parse('2026-12-14T17:00:00Z'), M = 60000, PK = { 1: 1, 2: 2, 3: 1, 4: 4, 5: 1, 6: 1, 7: 3, 8: 1, 9: 1, 10: 2, 11: 1, 12: 1 };
  function build(withPk, dropPkAt) {
    const stops = []; for (let i = 1; i <= 12; i++) { const s = { seq: i, drop: true, status: i <= 10 ? 'COMPLETE' : 'NOT_STARTED', pe: new Date(t0 + i * 10 * M).toISOString(), ae: i <= 10 ? new Date(t0 + i * 11 * M).toISOString() : null, tid: i <= 6 ? 'A' : i <= 9 ? 'B' : i <= 10 ? 'C' : 'A', rc: 'CX1', lat: 41 + i / 100, lng: -86 }; if (withPk && i !== dropPkAt) s.pkgs = PK[i]; stops.push(s); }
    const raw = { station: 'DII5', day: '2026-12-14', mode: 'live', pulledAt: t0 + 200 * M,
      routes: [{ routeCode: 'CX1', routeId: 'r1', transporterIds: ['A', 'B', 'C'], serviceTypeName: 'Standard Parcel', routeDuration: 36000, lat: 41, lng: -86 }, { routeCode: 'CX2', routeId: 'r2', transporterIds: ['B'], serviceTypeName: 'Standard Parcel', routeDuration: 36000, lat: 41.1, lng: -86 },
        { routeCode: 'TX1', routeId: 'r3', transporterIds: ['C'], serviceTypeName: 'DSP Initiated', routeDuration: 3600, lat: 41.2, lng: -86 }],
      drivers: { A: 'Own Driver', B: 'Res One', C: 'Tx Helper' }, details: { CX1: { plannedDepartureTime: new Date(t0).toISOString(), plannedRtsTime: new Date(t0 + 600 * M).toISOString(), routeStatus: 'IN_PROGRESS', stops } }, positions: {} };
    const sn = C.buildSnapshot(raw, {}, raw.pulledAt), by = {}; (sn.routes.find(o => o.code === 'CX1').live.rescue.byDetail || []).forEach(b => { by[b.name] = b; }); return by;
  }
  const by = build(true);
  check('packages: byDetail.pkgs = DROP_OFF tasks on the stops each rescuer took (B: stops 7-9 = 3+1+1 = 5, C: stop 10 = 2)', by['Res One'].pkgs === 5 && by['Tx Helper'].pkgs === 2 && by['Res One'].stops === 3);
  check('packages: pkgsDone counts packages on completed stops only', by['Res One'].pkgsDone === 5 && by['Tx Helper'].pkgsDone === 2);
  const part = build(true, 8);
  check('packages: one stop without a package count makes that rescuer pkgs null (stops fallback); the other rescuer keeps packages', part['Res One'].pkgs === null && part['Tx Helper'].pkgs === 2);
})();

/* ---- late tail of the on-road window ---- */
const at = (iso) => Date.parse(iso);
check('opsDate: 11:50 PM ET Dec 14 -> 2026-12-14', L.opsDate('DII5', at('2026-12-15T04:50:00Z')) === '2026-12-14');
check('opsDate: 12:40 AM ET Dec 15 -> 2026-12-14 (late tail)', L.opsDate('DII5', at('2026-12-15T05:40:00Z')) === '2026-12-14');
check('opsDate: 1:00 AM ET Dec 15 -> 2026-12-15', L.opsDate('DII5', at('2026-12-15T06:00:00Z')) === '2026-12-15');
check('opsDate: DII4 12:30 AM CT Jan 1 -> Dec 31 (year wrap)', L.opsDate('DII4', at('2027-01-01T06:30:00Z')) === '2026-12-31');
const w1 = L.windowStatus('DII5', at('2026-12-14T23:00:00Z'));
check('window: 6:00 PM ET is core window, not late tail', w1.inWindow && !w1.lateTail && w1.date === '2026-12-14');
const w2 = L.windowStatus('DII5', at('2026-12-15T04:15:00Z'));
check('window: 11:15 PM ET (after 10:30 PM) is in the late tail and in window', w2.inWindow && w2.lateTail && w2.date === '2026-12-14' && !w2.earlyNoPace);
const w3 = L.windowStatus('DII5', at('2026-12-15T05:45:00Z'));
check('window: 12:45 AM ET is in the late tail for ops day Dec 14', w3.inWindow && w3.lateTail && w3.date === '2026-12-14');
check('window: 1:15 AM ET is outside', !L.windowStatus('DII5', at('2026-12-15T06:15:00Z')).inWindow);
check('window: late tail ends early when every route is finished', !L.windowStatus('DII5', at('2026-12-15T04:15:00Z'), { allFinished: true }).inWindow);
check('window: allFinished does not end the core window', L.windowStatus('DII5', at('2026-12-14T23:00:00Z'), { allFinished: true }).inWindow);
check('window: DII4 11:30 PM CT is late tail, 12:59 AM CT in, 1:00 AM CT out', L.windowStatus('DII4', at('2026-12-15T05:30:00Z')).lateTail && L.windowStatus('DII4', at('2026-12-15T06:59:00Z')).inWindow && !L.windowStatus('DII4', at('2026-12-15T07:00:00Z')).inWindow);
check('window: 12:30 AM on Dec 25 still runs for ops day Dec 24; 6 PM Dec 25 is a no-route day', L.windowStatus('DII5', at('2026-12-25T05:30:00Z')).inWindow && !L.windowStatus('DII5', at('2026-12-25T23:00:00Z')).inWindow);
const mkRows = (routes, extra) => { const j = JSON.stringify({ routes }); return [['station', 'date', 'mode', 'pulledAt', 'status', 'parts', 'json1', 'json2'], ['DII5', '2026-12-14', 'live', '2026-12-15T04:00:00Z', 'ok', '2', j.slice(0, 10), j.slice(10)]].concat(extra || []); };
check('allFinishedFromRows: every CX route finished (add-ons ignored) -> true', L.allFinishedFromRows(mkRows([{ code: 'CX1', live: { finished: true } }, { code: 'AX1', addon: true }]), 'DII5', '2026-12-14'));
check('allFinishedFromRows: one route still out -> false', !L.allFinishedFromRows(mkRows([{ code: 'CX1', live: { finished: true } }, { code: 'CX2', live: { finished: false } }]), 'DII5', '2026-12-14'));
check('allFinishedFromRows: newest row wins', !L.allFinishedFromRows(mkRows([{ code: 'CX1', live: { finished: true } }], [['DII5', '2026-12-14', 'live', '2026-12-15T04:30:00Z', 'ok', '1', JSON.stringify({ routes: [{ code: 'CX1', live: { finished: false } }] })]]), 'DII5', '2026-12-14'));
check('allFinishedFromRows: no row for the day -> false', !L.allFinishedFromRows(mkRows([{ code: 'CX1', live: { finished: true } }]), 'DII4', '2026-12-14'));
const pass = results.filter(Boolean).length;
fs.writeFileSync(path.join(__dirname, 'letter-results.json'), JSON.stringify({ pass, total: results.length }));
console.log(pass + '/' + results.length + ' letter tests passed');
if (pass !== results.length) process.exitCode = 1;
