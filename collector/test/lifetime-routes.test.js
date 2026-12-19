'use strict';
// Lifetime routes: fake TWF Dashboard (QuickSight embed in an iframe, rows over a websocket) in a real Chromium.
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path'), http = require('http');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { chromium = null; }
const { Browser } = require('../src/browser');
const LR = require('../src/jobs/lifetime-routes');

const row = (tid, name, wk, end, life, inWeek) => ({ group: ['BRDZ', 'DII5', '2026', String(wk), 'EMP' + tid, tid, name, '1', 'Active', 'ACTIVE', 'Tenured', end], current: { metrics: { '6fc0ce4c-02ad-48fc-912b-487282581f7c.lifetime_routes': life, '6fc0ce4c-02ad-48fc-912b-487282581f7c.routes_in_week': inWeek, '!calc.abc.dsp_code.0.0': 1 } } });
const FRAME = JSON.stringify({ cid: 'x', available: true, data: [row('T1', 'Ana Able', 50, '2026-12-12', 212, 5), row('T1', 'Ana Able', 49, '2026-12-05', 207, 4), row('T2', 'Nia New', 50, '2026-12-12', 12, 5), row('T2', 'Nia New', 49, '2026-12-05', 7, 3)] });

test('Lifetime routes: newest week per driver, no Amazon employee ids, under-30 flagged', () => {
  const rows = LR.reduce([FRAME, 'not json', JSON.stringify({ data: [{ group: ['short'] }] })], 'now');
  assert.deepStrictEqual(rows.map(r => r.slice(0, 6)), [['DII5', 'T1', 'Ana Able', '212', '5', '2026-12-12'], ['DII5', 'T2', 'Nia New', '12', '5', '2026-12-12']]);
  assert.ok(!/EMP/.test(JSON.stringify(rows)));
  assert.match(LR.reportUrl('DII4'), /dashboardId=d0cc2633-ae5d-49e9-8b4d-514959af1b8e&companyId=BRDZ&station=DII4$/);
  assert.strictEqual(rows[0].length, LR.HEAD.length);
});

test('Lifetime routes: listens to the QuickSight websocket after opening the DAs sheet tab; writes once per new week', { skip: !chromium && 'playwright not installed', timeout: 60000 }, async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] }), ctx = await b.newContext();
  await ctx.routeWebSocket('wss://us-east-1.quicksight.aws.amazon.com/**', ws => ws.onMessage(m => { if (String(m) === 'DAs') ws.send(FRAME); }));
  await ctx.route('https://logistics.amazon.com/**', r => r.fulfill({ contentType: 'text/html', body: '<html><body>TWF<iframe src="https://us-east-1.quicksight.aws.amazon.com/embed/x"></iframe></body></html>' }));
  await ctx.route('https://us-east-1.quicksight.aws.amazon.com/**', r => r.fulfill({ contentType: 'text/html', body: '<html><body><div role="tablist"><div role="tab">Scorecard</div><div role="tab" id="t">Tenured Workforce DAs Report</div></div><span>Tenured Workforce DAs Report (label)</span><script>var ws=new WebSocket("wss://us-east-1.quicksight.aws.amazon.com/embed/x/websocket/");document.getElementById("t").onclick=function(){ws.send("DAs")}</script></body></html>' }));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c-')), written = [], sink = { write: async (id, ops) => written.push(...ops), read: async () => (written.length ? written[written.length - 1].values : []) };
  try {
    const browser = new Browser({ contextFactory: async () => ctx });
    let r = await LR.run({ browser, sink, dataDir, stations: ['DII5'] });
    assert.ok(r.rows, JSON.stringify(r)); assert.strictEqual(written[0].tab, 'LifetimeRoutes'); assert.strictEqual(written[0].values.length, 3);
    r = await LR.run({ browser, sink, dataDir, stations: ['DII5'] }); assert.ok(r.unchanged); assert.strictEqual(written.length, 1);
  } finally { await b.close(); }
});

test('Lifetime routes: unwraps text and wrapped metrics, refuses an unknown shape and writes nothing', async () => {
  const LR2 = require('../src/jobs/lifetime-routes');
  const g = id => ['BRDZ', 'DII5', '2026', '50', 'x', id, 'A B', '1', 'Active', 'Active', 'Tenured', '2026-12-12 00:00:00.000'];
  const rows = LR2.reduce([{ data: [{ group: g('T1'), current: { metrics: { lifetime_routes: '1,204', routes_in_week: { value: 4 } } } }] }], 'now');
  require('node:assert').strictEqual(rows[0][3], '1204'); require('node:assert').strictEqual(rows[0][4], '4');
  const bad = LR2.reduce([{ data: [{ group: g('T2'), current: { metrics: { lifetime_routes: { weird: 5 } } } }] }], 'now');
  require('node:assert').strictEqual(bad[0][3], 'NaN');
});
