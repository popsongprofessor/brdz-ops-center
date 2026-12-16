process.on('unhandledRejection', e => { console.log('FAIL - unhandled rejection in the capture script: ' + (e && e.message)); process.exit(1); });
// Capture script: PER-DRIVER route phones on multi-driver / rescued routes (Dec 12 2026). Local mock only: no browser, no Cortex, nothing is sent. Fake numbers only.
const fs = require('fs'), vm = require('vm');
const SRC = fs.readFileSync(process.argv[2] || require('path').join(__dirname, '../../pipeline/capture-onroad.js'), 'utf8');
const results = []; const check = (n, ok, x) => { results.push(ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); };
const mkSession = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, dump: () => JSON.stringify([...m.entries()]) }; };
const O = 'https://logistics.amazon.com/operations/execution/dv/';
const sm = (id, code, tids) => ({ routeId: id, routeCode: code, routeDuration: 3600, serviceTypeName: 'Standard Parcel', transporters: tids.map(t => ({ transporterId: t[0], firstName: t[1], lastName: t[2], blockDurationInMinutes: 600 })) });
const summaries = { routeSummaries: [
  sm('rid-1', 'CX1', [['TA', 'Dayton', 'Alpha'], ['TB', 'Beth Marie', 'Bravo']]),      // rescued route: two drivers, two different phones
  sm('rid-2', 'CX2', [['TC', 'Cy', 'Charlie']]),                                       // solo route
  sm('rid-3', 'CX3', [['TD', 'Di', 'Delta'], ['TE', 'Ed', 'Echo']]),                   // two drivers, one shared route phone
  sm('rid-4', 'CX4', [['TF', 'Flo', 'Foxtrot'], ['TG', 'Gus', 'Golf']]),               // drivers without ids in the details
  sm('rid-5', 'CX5', [['TB', 'Beth Marie', 'Bravo']])                                  // Beth's own route (a different phone from her rescue phone)
] };
const tap = {
  [O + 'routes/route-summaries?x=1']: summaries,
  [O + 'routes/rid-1?day=1']: { rmsRouteDetails: { routeCode: 'CX1', routeId: 'rid-1', stops: [] }, transporters: [
    { transporterId: 'TA', firstName: 'Dayton', lastName: 'Alpha', workPhoneNumber: '(616) 555-0301', personalPhone: '616-555-0391' },
    { transporterId: 'TB', firstName: 'Beth Marie', lastName: 'Bravo', workPhoneNumber: '616-555-0302' } ] },
  [O + 'routes/rid-2?day=1']: { rmsRouteDetails: { routeCode: 'CX2', routeId: 'rid-2', stops: [] }, transporters: [ { transporterId: 'TC', firstName: 'Cy', lastName: 'Charlie', workPhoneNumber: '616-555-0303' } ] },
  [O + 'routes/rid-3?day=1']: { rmsRouteDetails: { routeCode: 'CX3', routeId: 'rid-3', stops: [] }, transporters: [ { transporterId: 'TD', firstName: 'Di', lastName: 'Delta', workPhoneNumber: '616-555-0304' }, { transporterId: 'TE', firstName: 'Ed', lastName: 'Echo', workPhoneNumber: '(616) 555-0304' } ] },
  [O + 'routes/rid-4?day=1']: { rmsRouteDetails: { routeCode: 'CX4', routeId: 'rid-4', stops: [] }, transporters: [ { firstName: 'Flo', lastName: 'Foxtrot', workPhoneNumber: '616-555-0305' }, { firstName: 'Gus', lastName: 'Golf', workPhoneNumber: '616-555-0306' } ] },
  [O + 'routes/rid-5?day=1']: { rmsRouteDetails: { routeCode: 'CX5', routeId: 'rid-5', stops: [] }, transporters: [ { transporterId: 'TB', firstName: 'Beth Marie', lastName: 'Bravo', workPhoneNumber: '616-555-0307' } ] }
};
const logs = [];
const ctx = { sessionStorage: mkSession(), console: { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push('WARN ' + a.join(' ')) },
  location: { href: 'https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=2026-12-12&serviceAreaId=ee398185-5f7b-4242-b63b-7defc3651b01' },
  URL: class U extends URL { static createObjectURL() { return 'blob:x'; } static revokeObjectURL() {} }, document: { createElement: () => ({ style: {}, click() {}, remove() {} }), body: { appendChild() {} }, documentElement: { appendChild() {} } },
  XMLHttpRequest: { prototype: { open() {} } }, __brdzTap: { byUrl: tap } };
ctx.window = ctx; ctx.window.fetch = () => new Promise(() => {}); ctx.window.__lrNoDownload = true;
vm.createContext(ctx);
vm.runInContext(SRC.replace("'__LRTS_RUN_ID__'", "'2026-12-12-1410'"), ctx);
const ph = JSON.parse(ctx.window.__lrLivePhones()), num = s => String(s || '').replace(/\D/g, '');
check('rescued route with two different driver phones stays AMBIGUOUS at route level (backward compatible: not in phones)', !ph.phones.CX1 && ph.ambiguous.indexOf('CX1') >= 0, JSON.stringify(ph.ambiguous));
check('...but EACH driver on it resolves by transporter id (byTransporter) and driver-on-route (byRouteTransporter)', num(ph.byTransporter.TA) === '6165550301' && num(ph.byRouteTransporter['CX1:TA']) === '6165550301' && num(ph.byRouteTransporter['CX1:TB']) === '6165550302');
check('the driver\'s personal phone on the transporter object is never taken', Object.values(ph.byTransporter).every(v => num(v) !== '6165550391'));
check('solo route unchanged: phones.CX2 + byTransporter.TC + routeTids', ph.phones.CX2 && num(ph.phones.CX2.to) === '6165550303' && num(ph.byTransporter.TC) === '6165550303' && ph.routeTids.CX2.join() === 'TC', JSON.stringify(ph.routeTids));
check('two drivers sharing ONE route phone: route phone kept (phones.CX3) and attributed to both drivers', ph.phones.CX3 && num(ph.phones.CX3.to) === '6165550304' && ph.routeTids.CX3.slice().sort().join() === 'TD,TE', JSON.stringify(ph.routeTids.CX3));
check('a driver with different phones on different routes: byTransporter left out (ambiguous), byRouteTransporter exact for each route', !ph.byTransporter.TB && num(ph.byRouteTransporter['CX1:TB']) === '6165550302' && num(ph.byRouteTransporter['CX5:TB']) === '6165550307' && ph.ambiguousTransporters.indexOf('TB') >= 0, JSON.stringify(ph.ambiguousTransporters));
check('transporterRoute pins a driver seen on one route only', ph.transporterRoute.TA === 'CX1' && !ph.transporterRoute.TB);
check('byDriver: full name and first+last keys (no ids needed), none for the conflicted driver', num(ph.byDriver['dayton alpha']) === '6165550301' && num(ph.byDriver['cy charlie']) === '6165550303' && !ph.byDriver['beth marie bravo'] && !ph.byDriver['beth bravo'], Object.keys(ph.byDriver).join('|'));
check('transporter objects WITHOUT an id are not guessed: CX4 stays ambiguous, no per-driver entry', !ph.phones.CX4 && ph.ambiguous.indexOf('CX4') >= 0 && !Object.keys(ph.byRouteTransporter).some(k => /^CX4:/.test(k)));
check('field paths report the attribution WITHOUT values', ph.fieldPaths.some(p => /by-transporter/.test(p)) && ph.fieldPaths.some(p => /no-transporter-id/.test(p)) && !JSON.stringify(ph.fieldPaths).match(/555/), ph.fieldPaths.join(' | '));
const exp = ctx.window.__lrLiveExport();
check('the capture JSON that goes to the sheet/history holds NO phone number', !/555-03|\(616\)|"byTransporter"|"workPhone/.test(exp) && !/6165550/.test(exp));
check('__lrLiveState phones count is still the route-level count', ctx.window.__lrLiveState().phones === 3, String(ctx.window.__lrLiveState().phones));
ctx.window.__lrLiveCleanup();
check('__lrLiveCleanup clears every in-tab copy (route and per-driver phones)', !/555-03|tphones/.test(ctx.sessionStorage.dump()) && !ctx.window.__lrCap);
const ok = results.filter(Boolean).length; console.log(ok + '/' + results.length + ' passed'); process.exit(ok === results.length ? 0 : 1);
