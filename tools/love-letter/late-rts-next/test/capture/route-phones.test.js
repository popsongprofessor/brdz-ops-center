process.on('unhandledRejection', e => { console.log('FAIL - unhandled rejection in the capture script: ' + (e && e.message)); process.exit(1); });
// Capture script: route-assigned phone capture (Dec 11 2026). Local mock only: no browser, no Cortex, nothing is sent anywhere.
// Responses are fed through the optional extension tap (window.__brdzTap.byUrl), which the script ingests at install time.
const fs = require('fs'), vm = require('vm');
const SRC = fs.readFileSync(process.argv[2] || require('path').join(__dirname, '../../pipeline/capture-onroad.js'), 'utf8');
const results = []; const check = (n, ok, x) => { results.push(ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); };
const mkSession = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, dump: () => JSON.stringify([...m.entries()]) }; };
const O = 'https://logistics.amazon.com/operations/execution/dv/';
const summaries = { routeSummaries: [
  { routeId: 'rid-1', routeCode: 'CX1', routeDuration: 3600, serviceTypeName: 'Standard Parcel', transporters: [{ transporterId: 'T1', firstName: 'Ann', lastName: 'One', blockDurationInMinutes: 600, phoneNumber: '(616) 555-0199' }] },
  { routeId: 'rid-2', routeCode: 'CX2', routeDuration: 3600, serviceTypeName: 'Standard Parcel', transporters: [{ transporterId: 'T2', firstName: 'Bob', lastName: 'Two', blockDurationInMinutes: 600 }] },
  { routeId: 'rid-3', routeCode: 'CX3', routeDuration: 3600, serviceTypeName: 'Standard Parcel', transporters: [{ transporterId: 'T3', firstName: 'Cy', lastName: 'Three', blockDurationInMinutes: 600 }] },
  { routeId: 'rid-4', routeCode: 'CX4', routeDuration: 3600, serviceTypeName: 'Standard Parcel', transporters: [{ transporterId: 'T4', firstName: 'Di', lastName: 'Four', blockDurationInMinutes: 600 }] },
  { routeId: 'rid-5', routeCode: 'CX5', routeDuration: 3600, serviceTypeName: 'Standard Parcel', transporters: [{ transporterId: 'T5', firstName: 'Ed', lastName: 'Five', blockDurationInMinutes: 600 }] } ] };
const tap = {
  [O + 'routes/route-summaries?x=1']: summaries,
  [O + 'routes/rid-1/contact']: { currentDevice: { phoneNumber: '(616) 555-0111' }, associate: { personalPhone: '616-555-0122', phoneNumber: '616-555-0123' } },    // CX1: device phone via the URL; personal ones must be ignored
  [O + 'something/else']: { items: [{ routeId: 'rid-2', workPhone: '+1 616 555 0133' }] },                                                                      // CX2: attributed by an ancestor routeId
  [O + 'transporters/info']: { transporter: { transporterId: 'T3', phoneNumber: '616-555-0144', emergencyContact: { phone: '616-555-0145' } } },              // no device/work label, not route-attributed: never used
  [O + 'routes/rid-4/contacts']: { contacts: [{ type: 'CURRENT_DEVICE', phoneNumber: '616-555-0155' }, { type: 'PERSONAL', phoneNumber: '616-555-0156' }] },   // CX4: type label decides
  [O + 'routes/rid-5/devices']: { devices: [{ deviceName: 'Phone A', currentDevice: { phoneNumber: '616-555-0166' } }, { deviceName: 'Phone B', workPhone: '616-555-0167' }] },   // CX5: two different work phones, only one under currentDevice
  [O + 'nowhere']: { workPhone: '616-555-0177' }                                                                                                               // work-labelled but tied to no route: unattributed
};
const logs = [];
const ctx = { sessionStorage: mkSession(), console: { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push('WARN ' + a.join(' ')) },
  location: { href: 'https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=2026-12-07&serviceAreaId=ee398185-5f7b-4242-b63b-7defc3651b01' },
  URL: class U extends URL { static createObjectURL() { return 'blob:x'; } static revokeObjectURL() {} }, document: { createElement: () => ({ style: {}, click() {}, remove() {} }), body: { appendChild() {} }, documentElement: { appendChild() {} } },
  XMLHttpRequest: { prototype: { open() {} } }, __brdzTap: { byUrl: tap } };
ctx.window = ctx; ctx.window.fetch = () => new Promise(() => {}); ctx.window.__lrNoDownload = true;
vm.createContext(ctx);
vm.runInContext(SRC.replace("'__LRTS_RUN_ID__'", "'2026-12-07-1410'"), ctx);
const ph = JSON.parse(ctx.window.__lrLivePhones());
const code = c => ph.phones[c] && ph.phones[c].to;
check('device phone found through the route id in the request URL (CX1), personal/associate numbers ignored', code('CX1') === '(616) 555-0111', JSON.stringify(ph.phones.CX1));
check('work phone attributed by an ancestor routeId (CX2)', code('CX2') === '+1 616 555 0133', JSON.stringify(ph.phones.CX2));
check('a transporter\'s own phone / emergency contact is never taken (CX3 has none)', !ph.phones.CX3);
check('contact typed CURRENT_DEVICE wins over PERSONAL (CX4)', code('CX4') === '616-555-0155', JSON.stringify(ph.phones.CX4));
check('two different work phones: only the one under a currentDevice label is used (CX5)', code('CX5') === '616-555-0166', JSON.stringify(ph.phones.CX5));
check('a work-labelled phone tied to no route is not used', Object.values(ph.phones).every(p => p.to !== '616-555-0177'));
check('the transporter phone inside route-summaries (personal) is not taken for CX1', code('CX1') !== '(616) 555-0199');
check('field paths are reported WITHOUT values (for confirming the live field name)', ph.fieldPaths.length >= 6 && !JSON.stringify(ph.fieldPaths).match(/555/) && ph.fieldPaths.some(p => /accepted/.test(p)) && ph.fieldPaths.some(p => /rejected/.test(p)) && ph.fieldPaths.some(p => /unattributed/.test(p)), ph.fieldPaths.join(' | '));
const exp = ctx.window.__lrLiveExport();
check('the capture JSON that goes to the sheet/history holds NO phone number', !/555-01|\(616\)|\+1 616|"phones"/.test(exp));
check('__lrLiveState reports how many routes have a phone (count only)', ctx.window.__lrLiveState().phones === 4, String(ctx.window.__lrLiveState().phones));
const amb = (() => { const c = ctx.window.__lrCap; c.phones.CX2['616-555-0188'] = { path: 'x', deviceLabel: false }; return JSON.parse(ctx.window.__lrLivePhones()); })();
check('two distinct unlabelled phones on one route = ambiguous, not used', !amb.phones.CX2 && amb.ambiguous.indexOf('CX2') >= 0, JSON.stringify(amb.ambiguous));
ctx.window.__lrLiveCleanup();
check('__lrLiveCleanup clears the session copy (the CDP driver calls it before closing the tab)', !/555-01/.test(ctx.sessionStorage.dump()) && !ctx.window.__lrCap);
const ok = results.filter(Boolean).length; console.log(ok + '/' + results.length + ' passed'); process.exit(ok === results.length ? 0 : 1);
