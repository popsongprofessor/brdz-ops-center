/* Refresh button, box side (Dec 13 2026): va-requests.js (request watcher + filer) and fleet-refresh.js (connector-only Fleet rebuild). FAKE sheets; nothing leaves the box. */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), cp = require('child_process');
const V = require('../pipeline/va-requests.js'), FR = require('../pipeline/fleet-refresh.js'), L = require('../pipeline/lib.js'), Fleet = require('../pipeline/build-fleet.js');
let pass = 0, fail = 0; const queue = []; function t(n, fn) { queue.push({ n, fn }); }
const F = __dirname + '/fixtures/';
const NOW = Date.parse('2026-12-14T14:05:00Z');                    // Mon Dec 14, 9:05 AM ET / 8:05 AM CT
const rq = (id, st, minAgo, type) => ({ request_id: id, type: type || 'va_fleet', station: st, route_code: '', status: '', rescuer: '', mode: '', requested_by: 'van-affinity', client_epoch: String(NOW - minAgo * 60000) });
const stRow = (id, status, minAgo, st, detail) => ({ request_id: id, type: 'va_fleet', station: st, date: '2026-12-14', status, status_at_iso: new Date(NOW - minAgo * 60000).toISOString(), detail: detail || '' });
const fleetStatus = (st, minAgo) => ({ station: st, date: '2026-12-14', fleet_updated_at: new Date(NOW - minAgo * 60000).toISOString() });
const by = (d, id) => d.out.find(o => o[0] === id);

t('decide: a queued va_fleet request starts a run and is marked running', () => {
  const d = V.decide([rq('V1', 'DII5', 2)], [], [], NOW);
  assert.deepStrictEqual(d.run, ['DII5']); assert.strictEqual(by(d, 'V1')[4], 'running'); assert.strictEqual(by(d, 'V1')[1], 'va_fleet'); assert.strictEqual(by(d, 'V1')[2], 'DII5');
});
t('decide: two requests for one station are one run; the other station is left alone', () => {
  const d = V.decide([rq('V1', 'DII5', 4), rq('V2', 'DII5', 1)], [], [], NOW);
  assert.deepStrictEqual(d.run, ['DII5']); assert.strictEqual(d.out.length, 2);
  const d2 = V.decide([rq('V1', 'DII5', 4), rq('V3', 'DII4', 1)], [], [], NOW); assert.deepStrictEqual(d2.run, ['DII5', 'DII4']);
});
t('decide: Late RTS requests (type refresh / status) are never touched', () => {
  const d = V.decide([rq('R1', 'DII5', 2, 'refresh'), rq('S1', 'DII5', 2, 'status')], [], [], NOW);
  assert.strictEqual(d.out.length, 0); assert.strictEqual(d.run.length, 0);
});
t('decide: Fleet already rebuilt after the request = done, no run', () => {
  const d = V.decide([rq('V1', 'DII5', 6)], [], [fleetStatus('DII5', 3)], NOW);
  assert.strictEqual(by(d, 'V1')[4], 'done'); assert.strictEqual(d.run.length, 0);
});
t('decide: running + Fleet updated after the box marked it running = done (even if the browser clock was ahead)', () => {
  const d = V.decide([rq('V1', 'DII5', -3)], [stRow('V1', 'running', 4, 'DII5')], [fleetStatus('DII5', 2)], NOW);   // request time is 3 min in the future (fast browser clock)
  assert.strictEqual(by(d, 'V1')[4], 'done');
});
t('decide: running under 15 min is left alone; over 15 min fails; an unanswered request expires at 30 min', () => {
  assert.strictEqual(V.decide([rq('V1', 'DII5', 8)], [stRow('V1', 'running', 6, 'DII5')], [], NOW).out.length, 0);
  assert.strictEqual(by(V.decide([rq('V1', 'DII5', 30)], [stRow('V1', 'running', 16, 'DII5')], [], NOW), 'V1')[4], 'failed');
  assert.strictEqual(by(V.decide([rq('V1', 'DII5', 31)], [], [], NOW), 'V1')[4], 'expired');
});
t('decide: terminal requests are skipped; no-route day is rejected', () => {
  assert.strictEqual(V.decide([rq('V1', 'DII5', 2)], [stRow('V1', 'done', 1, 'DII5')], [], NOW).out.length, 0);
  const xmas = Date.parse('2026-12-25T14:05:00Z'), r = rq('V9', 'DII5', 1); r.client_epoch = String(xmas - 60000);
  assert.strictEqual(by(V.decide([r], [], [], xmas), 'V9')[4], 'rejected');
});
t('decide: the Status row must be for the station-local today (DII4 uses Central)', () => {
  const lateNight = Date.parse('2026-12-15T05:30:00Z');   // 12:30 AM ET Dec 15, 11:30 PM CT Dec 14
  const r = rq('V1', 'DII4', 1); r.client_epoch = String(lateNight - 60000);
  const d = V.decide([r], [], [{ station: 'DII4', date: '2026-12-14', fleet_updated_at: new Date(lateNight - 5 * 60000).toISOString() }], lateNight);
  assert.deepStrictEqual(d.run, ['DII4']);   // updated 5 min ago, before the request -> still runs
});
t('requestRows: the pair the page and the box file (drivers row is the Late RTS path, tied to the V id)', () => {
  const pre = V.requestRows('DII5', NOW, 'Vabc', 'pre'), solo = V.requestRows('DII4', NOW, 'Vabc', '');
  assert.strictEqual(pre.length, 2); assert.strictEqual(pre[1].type, 'refresh'); assert.strictEqual(pre[1].mode, 'pre'); assert.strictEqual(pre[1].requested_by, 'van-affinity:Vabc'); assert.strictEqual(solo.length, 1);
  assert.deepStrictEqual(Object.keys(pre[0]).sort(), Object.keys(V.ENTRY).sort());
});

/* ---- CLI against fake sheets ---- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'va-req-')), run = (args, env) => new Promise(res => cp.execFile('node', [path.join(__dirname, '../pipeline/va-requests.js')].concat(args), { env: Object.assign({}, process.env, { VA_TEST_DIR: tmp, VA_OUT: tmp, VA_FAKE_NOW: new Date(NOW).toISOString() }, env) }, (e, so, se) => res({ code: e ? e.code : 0, out: so, err: se })));
const REQH = 'timestamp,request_id,type,station,route_code,status,rescuer,mode,requested_by,client_epoch\n';
const csvLine = o => ['', o.request_id, o.type, o.station, '', '', '', o.mode, o.requested_by, o.client_epoch].join(',') + '\n';
t('check CLI: prints the RequestStatus append and RESULT FLEET-RUN; second check after the rebuild marks done', async () => {
  fs.writeFileSync(tmp + '/Requests.csv', REQH + csvLine(rq('V1', 'DII5', 2)) + csvLine(Object.assign(rq('R1', 'DII5', 2, 'refresh'), { mode: 'pre' })));
  fs.writeFileSync(tmp + '/RequestStatus.csv', 'request_id,type,station,date,status,status_at_iso,detail\n');
  fs.writeFileSync(tmp + '/Status.csv', 'station,date,built_at_iso,history_from,history_to,history_rows,history_days,backfill_done,fleet_updated_at,cortex_read_at,notes\nDII5,2026-12-14,x,,,,,TRUE,' + new Date(NOW - 80 * 60000).toISOString() + ',,\n');
  let r = await run(['check']); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /RESULT: FLEET-RUN STATIONS=DII5/); assert.match(r.out, /sheet "RequestStatus", cells "A2"/); assert.match(r.out, /parseInput false/);
  const vals = JSON.parse(fs.readFileSync(tmp + '/va-request-check-values.json', 'utf8')); assert.strictEqual(vals.length, 1); assert.strictEqual(vals[0][0], 'V1'); assert.strictEqual(vals[0][4], 'running');
  /* the routine appends the running row and rebuilds Fleet (Status.fleet_updated_at moves) */
  fs.appendFileSync(tmp + '/RequestStatus.csv', vals[0].join(',') + '\n');
  fs.writeFileSync(tmp + '/Status.csv', fs.readFileSync(tmp + '/Status.csv', 'utf8').replace(/,\d{4}-\d\d-\d\dT[^,]*,,\n$/, ',' + new Date(NOW + 60000).toISOString() + ',,\n'));
  r = await run(['check'], { VA_FAKE_NOW: new Date(NOW + 2 * 60000).toISOString() }); assert.strictEqual(r.code, 2, r.out + r.err); assert.match(r.out, /V1=done/); assert.match(r.out, /cells "A3"/);
});
t('check CLI: nothing open = exit 2', async () => {
  fs.writeFileSync(tmp + '/Requests.csv', REQH); const r = await run(['check']); assert.strictEqual(r.code, 2); assert.match(r.out, /NOTHING TO RUN/);
});
t('file CLI: posts the pair to the Form (entry ids), before 12:15 PM = pre, and the rows are confirmed on the Requests sheet', async () => {
  fs.writeFileSync(tmp + '/Requests.csv', REQH);
  const got = [];
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => { const p = new URLSearchParams(b), o = {}; Object.keys(V.ENTRY).forEach(k => { o[k] = p.get('entry.' + V.ENTRY[k]) || ''; }); got.push(o); fs.appendFileSync(tmp + '/Requests.csv', csvLine(o)); res.statusCode = 200; res.end('ok'); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
  const r = await run(['file', '--station', 'DII5'], { VA_FORM_URL: 'http://127.0.0.1:' + port + '/formResponse' }); srv.close();
  assert.strictEqual(r.code, 0, r.err + r.out); assert.match(r.out, /FILED va_fleet V/); assert.strictEqual(got.length, 2);
  assert.strictEqual(got[0].type, 'va_fleet'); assert.strictEqual(got[1].type, 'refresh'); assert.strictEqual(got[1].mode, 'pre'); assert.strictEqual(got[1].requested_by, 'van-affinity:' + got[0].request_id);
  assert.ok(Number(got[0].client_epoch) > 1e11);
  const noon = await run(['file', '--station', 'DII4', '--dry-run'], { VA_FAKE_NOW: '2026-12-14T19:00:00Z' }); assert.match(noon.out, /"mode": "live"/);   // 2:00 PM ET / 1 PM CT
});

/* ---- fleet-refresh (pure) ---- */
const g5 = L.readGrid(F + 'signout-DII5-TODAY.read.json'), g4 = L.readGrid(F + 'signout-DII4-TODAY.read.json'), n0 = Date.parse('2026-12-10T13:00:00Z');
const base = Fleet.build('DII5', g5, null, null, n0).concat(Fleet.build('DII4', g4, null, null, n0));
base.filter(r => r.station === 'DII5').slice(0, 3).forEach(r => { r.cortex_status = 'OPERATIONAL'; r.cortex_read_at = '2026-12-10T12:00:00.000Z'; });
const prevGrid = [L.FLEET_HEADER.slice(0, 14)].concat(base.map(o => L.FLEET_HEADER.slice(0, 14).map(k => o[k])));   // an old 14-column Fleet tab: van_no column missing
const statusGrid = [['station', 'date', 'built_at_iso', 'history_from', 'history_to', 'history_rows', 'history_days', 'backfill_done', 'fleet_updated_at', 'cortex_read_at', 'notes'],
  ['DII5', '2026-12-14', 'b', '2026-11-11', '2026-12-13', '2653', '31', 'TRUE', '2026-12-14T12:00:00.000Z', '2026-12-14T11:58:00.000Z', 'morning Fleet rebuild'], ['DII4', '2026-12-13', 'b', '2026-11-11', '2026-12-12', '903', '31', 'TRUE', '2026-12-13T12:00:00.000Z', '', '']];
t('fleet-refresh: only the asked station is rebuilt; the other station rows stay byte-for-byte; 15 columns; van_no filled; Cortex status kept', () => {
  const r = FR.refresh(['DII5'], { DII5: g5 }, prevGrid, statusGrid, NOW, null);
  assert.deepStrictEqual(r.fleetValues[0], L.FLEET_HEADER); assert.ok(r.fleetValues.every(x => x.length === 15));
  const d4 = r.fleetValues.filter(x => x[0] === 'DII4'), was4 = prevGrid.slice(1).filter(x => x[0] === 'DII4');
  assert.strictEqual(d4.length, was4.length); d4.forEach((row, i) => assert.deepStrictEqual(row.slice(0, 14), was4[i].slice(0, 14)));
  const d5 = r.fleetValues.filter(x => x[0] === 'DII5'); assert.ok(d5.length > 30); assert.ok(d5.every(x => x[12] === new Date(NOW).toISOString()));
  assert.ok(d5.filter(x => x[14]).length > 25, 'van_no from the sign-out VAN #');
  assert.strictEqual(d5.filter(x => x[10] === '2026-12-10T12:00:00.000Z').length, 3, 'cortex_read_at kept from the previous Fleet rows');
});
t('fleet-refresh: a sign-out status change shows up (Down -> Operational) and nothing else of the van changes', () => {
  const g = g5.map(r => r.slice()), hi = g.findIndex(r => r.some(c => String(c).trim().toUpperCase() === 'VAN NAME')), H = g[hi].map(c => String(c).trim().toUpperCase()), sc = H.indexOf('OPERATIONAL STATUS');
  const down = g.findIndex((r, i) => i > hi && String(r[sc]).trim() === 'Down'); assert.ok(down > 0); const l4 = g[down][H.indexOf('LAST FOUR OF VIN')].trim(); g[down][sc] = 'Operational';
  const r = FR.refresh(['DII5'], { DII5: g }, prevGrid, statusGrid, NOW, null), row = r.fleetValues.find(x => x[0] === 'DII5' && x[1] === l4);
  assert.strictEqual(row[5], 'Operational'); assert.strictEqual(row[6], 'FALSE');
});
t('fleet-refresh: Status gets fleet_updated_at; a missing (station, today) row is added from the latest one; repeating does not stack notes', () => {
  let r = FR.refresh(['DII5', 'DII4'], { DII5: g5, DII4: g4 }, prevGrid, statusGrid, NOW, null);
  const s = r.statusValues, h = s[0], iso = new Date(NOW).toISOString();
  const row = (st, d) => { const x = s.find(y => y[0] === st && y[1] === d); return x && h.reduce((o, k, i) => { o[k] = x[i]; return o; }, {}); };
  assert.strictEqual(row('DII5', '2026-12-14').fleet_updated_at, iso); assert.match(row('DII5', '2026-12-14').notes, /^morning Fleet rebuild; fleet refreshed from sign-out 2026-12-14T14:05Z$/);
  const n4 = row('DII4', '2026-12-14'); assert.ok(n4, 'DII4 row added for its local today'); assert.strictEqual(n4.history_days, '31'); assert.strictEqual(n4.backfill_done, 'TRUE'); assert.strictEqual(n4.fleet_updated_at, iso);
  assert.strictEqual(s.length, statusGrid.length + 1);
  const r2 = FR.refresh(['DII5'], { DII5: g5 }, prevGrid, r.statusValues, NOW + 600000, null);
  assert.match(r2.statusValues.find(y => y[0] === 'DII5' && y[1] === '2026-12-14')[10], /^morning Fleet rebuild; fleet refreshed from sign-out 2026-12-14T14:15Z$/);
});
t('fleet-refresh: refuses (code 3) when a rebuilt station would lose more than half its vans', () => {
  const tiny = g5.slice(0, 12);
  assert.throws(() => FR.refresh(['DII5'], { DII5: tiny }, prevGrid, statusGrid, NOW, null), e => e.code === 3 || /VAN NAME|rebuilt/.test(e.message));
});
t('no phone numbers, tokens or driver data in the new box scripts or the Fleet/Status values', () => {
  const src = fs.readFileSync(__dirname + '/../pipeline/va-requests.js', 'utf8') + fs.readFileSync(__dirname + '/../pipeline/fleet-refresh.js', 'utf8');
  assert.ok(!/\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/.test(src)); assert.ok(!/(api[_-]?key|token|password|secret)\s*[:=]/i.test(src));
  assert.ok(!L.FLEET_HEADER.some(h => /phone|driver|name$/.test(h) && h !== 'van_name'));
});
(async () => { for (const q of queue) { try { await q.fn(); pass++; console.log('PASS - ' + q.n); } catch (e) { fail++; console.log('FAIL - ' + q.n + ' :: ' + e.message); } } console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); })();
