// CortexPull.gs inside the combined project (Code.gs + DriverTool.gs + VanTool.gs + CortexPull.gs, one scope), mocked Google services.
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..');
let pass = 0, fail = 0;
const check = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x))); };
const KEY = 'test-key-123';
const props = { API_KEY: KEY, CORTEX_WEBHOOK_URL: 'https://example.invalid/hook', CORTEX_WEBHOOK_SECRET: 's3cret' };
const fetched = [], rows = {}, snap = [];
let hookCode = 200;
const sheet = (name) => ({ appendRow: (r) => (rows[name] = rows[name] || []).push(r), clearContents() { snap.length = 0; }, getRange: () => ({ setValues: (v) => v.forEach((r) => snap.push(r)), setNumberFormat() {} }), setFrozenRows() {} });
const sheets = {};
const sandbox = { console, Date, JSON, Object, Array, String, Number, Math, Logger: { log() {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Utilities: { getUuid: () => 'abcdef12-3456-7890-abcd-ef1234567890' },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ text: s, setMimeType() { return this; } }) },
  Session: { getScriptTimeZone: () => 'America/Detroit' },
  UrlFetchApp: { fetch: (u, o) => { fetched.push({ u, o }); return { getResponseCode: () => hookCode, getContentText: () => '{}' }; } },
  SpreadsheetApp: { openById: () => ({ getName: () => 'x', getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = sheet(n)) }) } };
vm.createContext(sandbox);
for (const f of ['Code.gs', 'DriverTool.gs', 'VanTool.gs', 'CortexPull.gs']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sandbox, { filename: f });
const J = (r) => JSON.parse(r.text);
const get = (p) => J(vm.runInContext('doGet', sandbox)({ parameter: p }));
const post = (b) => J(vm.runInContext('doPost', sandbox)({ postData: { contents: JSON.stringify(b) } }));
const setState = (o) => { props.CORTEX_PULL_STATE = JSON.stringify(o); };

check('GET cortexPull needs the key', get({ action: 'cortexPull' }).error === 'Unauthorized');
check('POST cortexPullRequest needs the key', post({ type: 'cortexPullRequest' }).error === 'Unauthorized');
check('POST cortexPullReport needs the key', post({ type: 'cortexPullReport', state: 'done' }).error === 'Unauthorized');
let s = get({ action: 'cortexPull', key: KEY });
check('idle state, no asOf', s.ok && s.state === 'idle' && s.asOf === '');
// Refresh press
s = post({ key: KEY, type: 'cortexPullRequest', by: 'Operations Center' });
check('request: ok, requested, 8-char id', s.ok && s.state === 'requested' && s.requestId === 'abcdef12', s);
check('webhook got POST with Authorization: Bearer <secret>', fetched.length === 1 && fetched[0].o.method === 'post' && fetched[0].o.headers.Authorization === 'Bearer s3cret');
const sent = JSON.parse(fetched[0].o.payload);
check('webhook body: event, requestId, trigger, stations', sent.event === 'cortex-route-pull' && sent.requestId === 'abcdef12' && sent.trigger === 'refresh' && sent.stations.join() === 'DII4,DII5');
check('webhook body has no key or secret', !/test-key|s3cret/.test(fetched[0].o.payload));
s = post({ key: KEY, type: 'cortexPullRequest' });
check('second press while requested is deduped, no 2nd webhook call', s.deduped === 'in-flight' && fetched.length === 1);
s = post({ key: KEY, type: 'cortexPullReport', requestId: 'abcdef12', trigger: 'refresh', state: 'running' });
check('report running', s.state === 'running' && s.startedAt);
s = post({ key: KEY, type: 'cortexPullReport', requestId: 'abcdef12', trigger: 'refresh', state: 'done', asOf: '2026-12-08T01:00:00.000Z', summary: 'DII4 13 of 13 weeks, DII5 13 of 13 weeks', problems: ['DII5 FLAG 2026-12-13: flex-up 12 added to target 659'],
  weeks: [{ station: 'DII5', week: '2026-12-06', target: 656, scheduled: 623, flexUp: null, routes: 656, flag: '' }, { station: 'DII5', week: '2026-12-13', target: 659, scheduled: 688, flexUp: 12, routes: 688, flag: 'flex-up added' }] });
check('report done: asOf, summary, problems kept', s.state === 'done' && s.asOf.startsWith('2026-12-08') && s.problems.length === 1 && /13 of 13/.test(s.summary));
check('snapshot tab written (header + 2 rows, 8 cols, week as text)', snap.length === 3 && snap[0].length === 8 && snap[2][1] === '2026-12-13' && snap[2][5] === 688 && snap[2][3] === 12 && snap[1][3] === '');
check('log rows written', (rows['Cortex Pull Log'] || []).length >= 4);
s = post({ key: KEY, type: 'cortexPullRequest' });
check('press right after a finished pull reuses it (fresh)', s.deduped === 'fresh' && fetched.length === 1);
setState({ state: 'done', finishedAt: new Date(Date.now() - 10 * 60000).toISOString(), asOf: '2026-12-08T01:00:00.000Z', summary: 'x' });
s = post({ key: KEY, type: 'cortexPullRequest' });
check('press 10 minutes after a pull starts a new one', s.ok && s.state === 'requested' && fetched.length === 2);
setState({ state: 'requested', requestedAt: new Date(Date.now() - 20 * 60000).toISOString(), asOf: '2026-12-08T01:00:00.000Z' });
s = get({ action: 'cortexPull', key: KEY });
check('request with no result after 15 min shows failed, keeps asOf', s.state === 'failed' && /did not finish/.test(s.error) && s.asOf.startsWith('2026-12-08'));
setState({ state: 'idle' }); hookCode = 500;
s = post({ key: KEY, type: 'cortexPullRequest' });
check('webhook HTTP 500 -> ok:false, state stays idle', s.ok === false && /refused/.test(s.error) && get({ action: 'cortexPull', key: KEY }).state === 'idle');
hookCode = 200; delete props.CORTEX_WEBHOOK_SECRET; const nBefore = fetched.length;
check('no secret set -> clear error, nothing sent', post({ key: KEY, type: 'cortexPullRequest' }).ok === false && fetched.length === nBefore);
props.CORTEX_WEBHOOK_SECRET = 's3cret'; props.CORTEX_WEBHOOK_HEADER = 'X-Hook-Key'; props.CORTEX_WEBHOOK_SCHEME = 'none'; setState({ state: 'idle' });
post({ key: KEY, type: 'cortexPullRequest' });
check('custom header + scheme none sends raw secret', fetched[fetched.length - 1].o.headers['X-Hook-Key'] === 's3cret' && !fetched[fetched.length - 1].o.headers.Authorization);
s = post({ key: KEY, type: 'cortexPullReport', state: 'failed', error: 'Cortex is signed out and needs a sign-in' });
check('report failed keeps the reason', s.state === 'failed' && /signed out/.test(s.error));
check('bad report state rejected', post({ key: KEY, type: 'cortexPullReport', state: 'weird' }).ok === false);
check('existing routes still work (vans)', get({ action: 'ping' }).service === 'brdz-robot');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
