// Loads Code.gs + DriverTool.gs + VanTool.gs into ONE sandbox the way Apps Script does (a single global scope, no `module`),
// with mocked Google services, then exercises doGet / doPost / selfTest. Nothing touches Google.
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..');
let pass = 0, fail = 0;
const check = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x))); };

const KEY = 'test-key-123';
const props = { API_KEY: KEY, ASANA_PAT: 'pat' };
const logs = [], opened = [], writes = [], fetched = [];
const sheetsById = {};
function mkSheet(name, values) { return { getName: () => name, getLastRow: () => values.length, getLastColumn: () => (values[0] || []).length, getDataRange: () => ({ getValues: () => values }), getRange: () => ({ getValue: () => '', setValue: () => writes.push('set'), getValues: () => [] }), appendRow: () => writes.push('append'), deleteRow: () => writes.push('del') }; }
const snap = JSON.parse(fs.readFileSync('/workspace/brdz-driver-tool/test/scorecard-snapshot.json', 'utf8'));
// Dates must be created INSIDE the sandbox (cross-realm `instanceof Date` would fail otherwise), so tabs are built there.
const tab = n => vm.runInContext('(function(s){ return JSON.parse(s).map(function(r){ return r.map(function(v){ return (v && typeof v === "object" && v.__date) ? new Date(v.__date + "T12:00:00") : (v === null ? "" : v); }); }); })', sandbox)(JSON.stringify(snap[n]));
const SC = '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc', DATA = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY', PL = '1jFe8slxvjPXwp_EZowukr8WZPdswbl1pZQ32hfMnCCs';
const sandbox = {
  console, Logger: { log: (...a) => logs.push(a.map(String).join(' ').replace(/%s/g, '')) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ text: s, setMimeType() { return this; } }) },
  Session: { getScriptTimeZone: () => 'America/Detroit' },
  UrlFetchApp: { fetch: (u, o) => { fetched.push(u); return { getResponseCode: () => 200, getContentText: () => '{"data":{"name":"x"}}' }; } },
  SpreadsheetApp: { openById: id => { opened.push(id); const s = sheetsById[id]; if (!s) throw new Error('No access to ' + id); return { getName: () => s.name, getSheetByName: n => s.tabs[n] ? mkSheet(n, s.tabs[n]) : null, insertSheet: () => { writes.push('insertSheet'); return mkSheet('new', [[]]); } }; },
                   getActive: () => { throw new Error('getActive must not be used'); }, getActiveSpreadsheet: () => { throw new Error('getActiveSpreadsheet must not be used'); } }
};
vm.createContext(sandbox);
sheetsById[SC] = { name: 'BRDZ Driver Ranking Scorecard', tabs: { Drivers: tab('Drivers'), 'Route Days': tab('Route Days'), Settings: tab('Settings') } };
sheetsById[DATA] = { name: 'BRDZ Ops Center Data', tabs: { 'Weekly Routes': [['Station', 'Week of', 'Routes'], ['DII5', '2026-12-06', 100]] } };
sheetsById[PL] = { name: 'Fleet P&L', tabs: { 'DII5 P&L': [['', 'W1'], ['vans present', 50]] } };

// Apps Script runs project files in order; try the worst case (Code.gs first)
for (const f of ['Code.gs', 'DriverTool.gs', 'VanTool.gs']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sandbox, { filename: f });
const J = r => JSON.parse(r.text);
const get = p => J(vm.runInContext('doGet', sandbox)({ parameter: p }));
const post = b => J(vm.runInContext('doPost', sandbox)({ postData: { contents: typeof b === 'string' ? b : JSON.stringify(b) } }));

check('all three files load together with no name collisions', typeof sandbox.doGet === 'function' && typeof sandbox.dtCompute === 'function' && typeof sandbox.vtParsePL_ === 'function');
check('no `module` object needed at load', true);
check('ping needs no key, returns no data', JSON.stringify(Object.keys(get({ action: 'ping' })).sort()) === '["ok","service","version"]');
check('GET without key denied', get({ action: 'drivers' }).error === 'Unauthorized');
check('GET wrong key denied', get({ action: 'vans', key: 'nope' }).error === 'Unauthorized');
check('POST without key denied', post({ type: 'driversState', data: {} }).error === 'Unauthorized');
check('POST bad JSON handled', post('not json').error === 'Bad JSON');
check('unknown GET action', get({ action: 'zzz', key: KEY }).error === 'Unknown action');
check('unknown POST type', post({ type: 'zzz', key: KEY }).error === 'Unknown type');
delete props.API_KEY;
check('missing API_KEY property denies everything (even an empty key)', get({ action: 'drivers', key: '' }).error === 'Unauthorized' && post({ type: 'vansNote', key: '' }).error === 'Unauthorized');
props.API_KEY = KEY;

// routing: stub the handlers inside the sandbox to see which one each route calls
const calls = [];
vm.runInContext(`var __orig = {}; ['driverToolGet_','driverToolStateGet_','vanToolGet_','vanToolStateGet_','driverToolStatePost_','driverToolAsanaPost_','vanToolStatePost_','vanToolNotePost_'].forEach(function(n){ __orig[n] = this[n]; this[n] = function(){ __calls.push(n); return rsJson_({ok:true, routed:n}); }; }, this);`, Object.assign(sandbox, { __calls: calls }));
const want = [['GET', { action: 'drivers' }, 'driverToolGet_'], ['GET', { action: 'driversState' }, 'driverToolStateGet_'], ['GET', { action: 'vans' }, 'vanToolGet_'], ['GET', { action: 'vansState' }, 'vanToolStateGet_'],
  ['POST', { type: 'driversState' }, 'driverToolStatePost_'], ['POST', { type: 'driversAsana' }, 'driverToolAsanaPost_'], ['POST', { type: 'vansState' }, 'vanToolStatePost_'], ['POST', { type: 'vansNote' }, 'vanToolNotePost_']];
for (const [m, p, fn] of want) { const r = m === 'GET' ? get(Object.assign({ key: KEY }, p)) : post(Object.assign({ key: KEY }, p)); check(m + ' ' + (p.action || p.type) + ' → ' + fn, r.routed === fn, r); }
vm.runInContext(`Object.keys(__orig).forEach(function(n){ this[n] = __orig[n]; }, this);`, sandbox);

// real handlers, real data, mocked sheets
const dr = get({ action: 'drivers', key: KEY });
check('GET drivers (real handler, snapshot data) → ok with drivers', dr.ok === true && dr.data.drivers.length === 220, dr.error);
const vr = get({ action: 'vans', key: KEY });
check('GET vans (real handler) → ok, weeklyRoutes read', vr.ok === true && vr.data.weeklyRoutes.length === 1 && vr.data.pastPL.DII5.length === 1, vr.error);
check('every spreadsheet is opened by ID (getActive never used)', opened.every(id => [SC, DATA, PL].includes(id)) && new Set(opened).size === 3, [...new Set(opened)]);

// selfTest: read-only
writes.length = 0; logs.length = 0; fetched.length = 0;
vm.runInContext('selfTest', sandbox)();
const log = logs.join('\n');
check('selfTest ran and found all three spreadsheets', /BRDZ Driver Ranking Scorecard/.test(log) && /BRDZ Ops Center Data/.test(log) && /Fleet P&L/.test(log));
check('selfTest is read-only (no writes, no tab created, no external calls)', writes.length === 0 && fetched.length === 0, { writes, fetched });
check('selfTest never logs the key or PAT', !log.includes(KEY) && !log.includes('pat'));
check('selfTest runs the driver + van dry runs', /Driver tool dry run/.test(log) && /Van tool read/.test(log), log.slice(-400));
console.log('\n--- selfTest log (mock data) ---\n' + log + '\n');
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
