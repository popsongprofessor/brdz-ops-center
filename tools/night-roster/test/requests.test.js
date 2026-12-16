/* Tests for pipeline/roster-requests.js (mock data only: no Google, no Cortex, nothing filed, nothing written to live sheets). node test/requests.test.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const R = require('../pipeline/roster-requests.js');
let pass = 0, fail = 0; function check(n, ok, x) { if (ok) pass++; else fail++; console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x && !ok ? ' :: ' + x : '')); }
const ET = 'America/New_York', CT = 'America/Chicago';
function wallMs(day, hh, mm, tz) { const [y, mo, d] = day.split('-').map(Number); for (const off of [4, 5, 6, 7, 8]) { const ms = Date.UTC(y, mo - 1, d, hh + off, mm); const p = R.parts(ms, tz); if (p.date === day && p.min === hh * 60 + mm) return ms; } throw new Error('no wall time'); }
const rd = (st, day, h, m) => R.rosterDay(st, wallMs(day, h, m, st === 'DII5' ? ET : CT));

/* 1. roster day across midnight and 5:00 AM, each station on its own clock */
check('DII5: 4:59 PM Dec 14 = tomorrow (Dec 15) -- the 5 PM compile and the evening both use tomorrow', rd('DII5', '2026-12-14', 17, 0) === '2026-12-15' && rd('DII5', '2026-12-14', 23, 59) === '2026-12-15');
check('DII5: midnight and 12:01 AM Dec 15 = TODAY (Dec 15); 4:59 AM = Dec 15; 5:00 AM = Dec 16', rd('DII5', '2026-12-15', 0, 0) === '2026-12-15' && rd('DII5', '2026-12-15', 0, 1) === '2026-12-15' && rd('DII5', '2026-12-15', 4, 59) === '2026-12-15' && rd('DII5', '2026-12-15', 5, 0) === '2026-12-16');
check('DII4 (Central): same wall times give the same rule', rd('DII4', '2026-12-14', 23, 59) === '2026-12-15' && rd('DII4', '2026-12-15', 0, 0) === '2026-12-15' && rd('DII4', '2026-12-15', 4, 59) === '2026-12-15' && rd('DII4', '2026-12-15', 5, 0) === '2026-12-16');
const i1 = wallMs('2026-12-15', 5, 30, ET);   // 5:30 AM ET = 4:30 AM CT
check('same instant: 5:30 AM ET -> DII5 roster Dec 16, DII4 (4:30 AM CT) still Dec 15', R.rosterDay('DII5', i1) === '2026-12-16' && R.rosterDay('DII4', i1) === '2026-12-15');
const i2 = wallMs('2026-12-14', 23, 30, CT);  // 11:30 PM CT = 12:30 AM ET Dec 15
check('same instant: 11:30 PM CT Dec 14 -> DII4 roster Dec 15 (tomorrow), DII5 (12:30 AM ET Dec 15) roster Dec 15 (today): both Dec 15', R.rosterDay('DII4', i2) === '2026-12-15' && R.rosterDay('DII5', i2) === '2026-12-15');
const i3 = wallMs('2026-12-14', 23, 59, ET);
check('year end and DST: Dec 31 8 PM -> Jan 1; Mar 13 2027 11 PM ET (before spring forward) -> Mar 14; Mar 14 4:30 AM EDT -> Mar 14; Nov 1 2026 1:30 AM (fall back) -> Nov 1',
  R.rosterDay('DII5', wallMs('2026-12-31', 20, 0, ET)) === '2027-01-01' && R.rosterDay('DII5', wallMs('2027-03-13', 23, 0, ET)) === '2027-03-14' && R.rosterDay('DII5', wallMs('2027-03-14', 4, 30, ET)) === '2027-03-14' && R.rosterDay('DII5', Date.parse('2026-11-01T06:30:00Z')) === '2026-11-01', i3);

/* 2. decisions (mock Requests + RequestStatus) */
const NOW = wallMs('2026-12-14', 17, 12, ET), D15 = '2026-12-15', min = 60000;
const rq = (id, o) => Object.assign({ request_id: id, type: 'roster-compile', station: 'DII5', status: D15, mode: 'roster', requested_by: 'Dispatcher', client_epoch: String(NOW - 2 * min), timestamp: '' }, o || {});
const ss = (id, status, o) => Object.assign({ request_id: id, type: 'roster-compile', station: 'DII5', date: D15, status, status_at_iso: new Date(NOW - min).toISOString(), detail: '' }, o || {});
const d1 = R.decide([rq('C1')], [], NOW);
check('one pending request: marked running (with status_at_iso) and run for station + roster day', d1.run.length === 1 && d1.run[0].station === 'DII5' && d1.run[0].day === D15 && d1.run[0].reqs.join() === 'C1' && d1.out.length === 1 && d1.out[0][4] === 'running' && d1.out[0][5] === new Date(NOW).toISOString() && d1.out[0][3] === D15, JSON.stringify(d1));
const d2 = R.decide([rq('C1'), rq('C2', { client_epoch: String(NOW - min) })], [], NOW);
check('dedupe: two pending for the same station + day -> ONE run listing both, both marked running', d2.run.length === 1 && d2.run[0].reqs.join() === 'C1,C2' && d2.out.length === 2 && d2.out.every(o => o[4] === 'running'));
const d3 = R.decide([rq('C1'), rq('C2', { station: 'DII4', status: '2026-12-14' })], [], wallMs('2026-12-14', 17, 12, CT));
check('stations are independent: DII5 and DII4 each get their own run (each on its own clock)', R.decide([rq('C1'), rq('C2', { station: 'DII4' })], [], NOW).run.length === 2);
const d4 = R.decide([rq('C1', { status: '2026-12-14' })], [], NOW);
check('rejection: the day before the roster day (a closed roster) -> failed with a detail naming both days; nothing run', d4.run.length === 0 && d4.out.length === 1 && d4.out[0][4] === 'failed' && /2026-12-14/.test(d4.out[0][6]) && /2026-12-15/.test(d4.out[0][6]), JSON.stringify(d4.out));
const d5 = R.decide([rq('C1', { status: '2026-12-16' }), rq('C2', { status: 'tomorrow' }), rq('C3', { status: '2026-13-45' })], [], NOW);
check('rejection: a later day, a non-date and an impossible date are all failed, none run', d5.run.length === 0 && d5.out.length === 3 && d5.out.every(o => o[4] === 'failed'));
const N2 = wallMs('2026-12-15', 0, 40, ET), N2c = wallMs('2026-12-15', 0, 40, CT);
const d6 = R.decide([rq('C1', { status: '2026-12-15', client_epoch: String(N2 - min) })], [], N2);
check('after midnight (12:40 AM ET Dec 15): the roster day is TODAY, a request for Dec 15 runs (a request for Dec 16 would fail)', d6.run.length === 1 && d6.run[0].day === '2026-12-15' && R.decide([rq('C1', { status: '2026-12-16', client_epoch: String(N2 - min) })], [], N2).out[0][4] === 'failed');
check('DII4 after midnight on its own clock: 12:40 AM CT Dec 15 -> Dec 15; at the same wall time DII5 would be 1:40 AM ET, still Dec 15', R.decide([rq('C1', { station: 'DII4', client_epoch: String(N2c - min) })], [], N2c).run[0].day === '2026-12-15');
const N5 = wallMs('2026-12-15', 5, 1, ET);
check('just after 5:00 AM ET the roster day rolls to Dec 16: a Dec 15 request is failed, a Dec 16 one runs; DII4 (4:01 AM CT) is still Dec 15',
  R.decide([rq('C1', { client_epoch: String(N5 - min) })], [], N5).out[0][4] === 'failed' && R.decide([rq('C1', { status: '2026-12-16', client_epoch: String(N5 - min) })], [], N5).run[0].day === '2026-12-16' && R.decide([rq('C1', { station: 'DII4', client_epoch: String(N5 - min) })], [], N5).run[0].day === '2026-12-15');
const d7 = R.decide([rq('C1')], [ss('C1', 'running')], NOW);
check('already running (started 1 min ago): left alone, no rows, no run', d7.run.length === 0 && d7.out.length === 0 && d7.lines.length === 1);
const d8 = R.decide([rq('C1')], [ss('C1', 'running', { status_at_iso: new Date(NOW - 26 * min).toISOString() })], NOW);
check('running for more than 25 minutes: failed ("did not finish")', d8.out.length === 1 && d8.out[0][4] === 'failed' && /did not finish/.test(d8.out[0][6]) && d8.run.length === 0);
const d9 = R.decide([rq('C1', { client_epoch: String(NOW - 21 * min) })], [], NOW);
check('not answered within 20 minutes (the page gives up then): expired', d9.out.length === 1 && d9.out[0][4] === 'expired' && d9.run.length === 0);
check('answered requests (done / failed / expired / merged / rejected) are never answered again', ['done', 'failed', 'expired', 'merged', 'rejected'].every(s => { const x = R.decide([rq('C1')], [ss('C1', s)], NOW); return !x.out.length && !x.run.length; }));
check('other types and other stations are ignored; the last RequestStatus row of an id wins', R.decide([rq('R1', { type: 'refresh' }), rq('V1', { type: 'va_fleet' }), rq('T1', { type: 'vto' }), rq('X1', { station: 'DII9' })], [], NOW).out.length === 0 && R.decide([rq('C1')], [ss('C1', 'running', { status_at_iso: new Date(NOW - 9 * min).toISOString() }), ss('C1', 'done')], NOW).run.length === 0);
const d10 = R.decide([rq('C1', { client_epoch: String(NOW - 6 * min) }), rq('C2', { client_epoch: String(NOW - 1 * min) })], [ss('C1', 'running')], NOW);
check('one compile per station + day at a time: a new request while another is running waits (no row, no run)', d10.run.length === 0 && d10.out.length === 0 && /wait/.test(d10.lines.join()));
const d11 = R.decide([rq('C1', { client_epoch: String(NOW - 9 * min) }), rq('C2', { client_epoch: String(NOW - 4 * min) })], [ss('C1', 'done', { status_at_iso: new Date(NOW - min).toISOString() })], NOW);
check('a request filed while the leader compile ran is answered done by the next check when that compile finishes after it (no second compile)', d11.run.length === 0 && d11.out.length === 1 && d11.out[0][0] === 'C2' && d11.out[0][4] === 'done');
const d12 = R.decide([rq('C1', { client_epoch: String(NOW - 12 * min) }), rq('C2', { client_epoch: String(NOW - 1 * min) })], [ss('C1', 'done', { status_at_iso: new Date(NOW - 8 * min).toISOString() })], NOW);
check('a request filed AFTER an earlier compile finished gets its own compile', d12.run.length === 1 && d12.run[0].reqs.join() === 'C2');
check('station and type matching is case/space tolerant; request time from the Timestamp column when client_epoch is missing', R.decide([rq('C1', { station: ' dii5 ', type: 'Roster-Compile', client_epoch: '', timestamp: new Date(NOW - 3 * min).toISOString() })], [], NOW).run.length === 1);
const long = R.decide([rq('C1', { status: 'x' })], [], NOW); check('detail text is one short line (no newlines or tabs)', !/[\r\n\t]/.test(R.finalRows('failed', 'DII5', D15, ['C1'], 'a\nb\tc', NOW)[0][6]) && long.out[0][6].length < 241);

/* 3. write_range format, exit codes and the done / fail commands (CLI on mock csv; RR_OUT keeps the values files in a temp dir) */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-')), csv = rows => rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n') + '\n';
const REQH = ['Timestamp', 'request_id', 'type', 'station', 'route_code', 'status', 'rescuer', 'mode', 'requested_by', 'client_epoch'], STH = R.HEAD;
const reqRow = (id, st, day, ms, type) => ['12/14/2026 17:10:00', id, type || 'roster-compile', st, '', day, '', 'roster', 'Dispatcher', String(ms)];
fs.writeFileSync(path.join(tmp, 'Requests.csv'), csv([REQH, reqRow('C1', 'DII5', D15, NOW - 2 * min), reqRow('C2', 'DII5', D15, NOW - min), reqRow('C3', 'DII4', '2026-12-14', NOW - min), reqRow('R9', 'DII5', '', NOW - min, 'refresh')]));
fs.writeFileSync(path.join(tmp, 'RequestStatus.csv'), csv([STH, ['Rold', 'refresh', 'DII5', '2026-12-07', 'expired', '2026-12-08T02:43:43.823Z', 'not answered within 20 min'], ['Rold2', 'refresh', 'DII4', '2026-12-07', 'expired', '2026-12-08T02:43:56.599Z', 'x']]));
const run = (args, env) => { const r = cp.spawnSync('node', [path.join(__dirname, '..', 'pipeline', 'roster-requests.js')].concat(args), { encoding: 'utf8', env: Object.assign({}, process.env, { RR_TEST_DIR: tmp, RR_OUT: tmp }, env || {}) }); return { code: r.status, out: r.stdout + r.stderr }; };
const c1 = run(['check', '--now', new Date(NOW).toISOString()]);
const wr = /write_range  : namespace user-Google-sheets, spreadsheetId 1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg, sheet "RequestStatus", cells "A4", values "\$file:([^"]+)", parseInput false/.exec(c1.out);
check('check: exit 0, write_range in the existing form (RequestStatus, next free row A4 = header + 2 rows + 1, parseInput false, values via $file)', c1.code === 0 && !!wr && /append only/.test(c1.out), c1.out);
const vals = wr ? JSON.parse(fs.readFileSync(wr[1], 'utf8')) : [];
check('check: values = 7 columns in the RequestStatus order (request_id, type, station, date, status, status_at_iso, detail); C1 and C2 running, C3 (DII4, a closed day) failed', vals.length === 3 && vals.every(v => v.length === 7) && vals.filter(v => v[4] === 'running' && v[3] === D15 && v[1] === 'roster-compile' && v[2] === 'DII5').map(v => v[0]).join() === 'C1,C2' && vals.find(v => v[0] === 'C3')[4] === 'failed' && !isNaN(Date.parse(vals[0][5])), JSON.stringify(vals));
check('check: exactly one RESULT: ROSTER-RUN line with the JSON station/day/reqs (dedupe)', (c1.out.match(/^RESULT: ROSTER-RUN /gm) || []).length === 1 && /RESULT: ROSTER-RUN \{"station":"DII5","day":"2026-12-15","reqs":\["C1","C2"\]\}/.test(c1.out), c1.out);
fs.writeFileSync(path.join(tmp, 'Requests.csv'), csv([REQH, reqRow('R9', 'DII5', '', NOW - min, 'refresh')]));
const c2 = run(['check', '--now', new Date(NOW).toISOString()]);
check('check: nothing waiting -> exit 2, "RESULT: NOTHING TO RUN", no write_range', c2.code === 2 && /RESULT: NOTHING TO RUN/.test(c2.out) && !/write_range/.test(c2.out), c2.out);
fs.writeFileSync(path.join(tmp, 'Requests.csv'), csv([REQH, reqRow('C3', 'DII4', '2026-12-14', NOW - min)]));
const c3 = run(['check', '--now', new Date(NOW).toISOString()]);
check('check: only a rejection to write -> exit 2 but the failed row is still printed', c3.code === 2 && /write_range/.test(c3.out) && /RESULT: NOTHING TO RUN \(only status rows to write\)/.test(c3.out), c3.out);
fs.writeFileSync(path.join(tmp, 'RequestStatus.csv'), '<!doctype html><html>');
check('check: unreadable RequestStatus -> exit 1, nothing printed to write', run(['check']).code === 1 && !/write_range/.test(run(['check']).out));
fs.unlinkSync(path.join(tmp, 'Requests.csv')); fs.writeFileSync(path.join(tmp, 'RequestStatus.csv'), csv([STH]));
check('check: Requests sheet missing -> exit 1', run(['check']).code === 1);
fs.writeFileSync(path.join(tmp, 'RequestStatus.csv'), csv([STH, ['C1', 'roster-compile', 'DII5', D15, 'running', new Date(NOW).toISOString(), 'x'], ['C2', 'roster-compile', 'DII5', D15, 'running', new Date(NOW).toISOString(), 'x']]));
const dn = run(['done', '--station', 'DII5', '--day', D15, '--reqs', 'C1,C2'], { RR_FAKE_NOW: new Date(NOW + 5 * min).toISOString() });
const dw = /cells "A4", values "\$file:([^"]+)", parseInput false/.exec(dn.out), dv = dw ? JSON.parse(fs.readFileSync(dw[1], 'utf8')) : [];
check('done: one row per request, status done, date = roster day, status_at_iso set, detail names the row; write_range on the next free row (A4)', dn.code === 0 && dv.length === 2 && dv.every(v => v.length === 7 && v[4] === 'done' && v[3] === D15 && v[2] === 'DII5' && v[5] === new Date(NOW + 5 * min).toISOString() && /RosterInputs row written/.test(v[6])), dn.out);
const fl = run(['fail', '--station', 'DII4', '--day', D15, '--reqs', 'C7', '--reason', 'Cortex needs a sign-in'], { RR_FAKE_NOW: new Date(NOW).toISOString() });
const fw = /values "\$file:([^"]+)"/.exec(fl.out), fv = fw ? JSON.parse(fs.readFileSync(fw[1], 'utf8')) : [];
check('fail: status failed with the reason as detail', fl.code === 0 && fv.length === 1 && fv[0][4] === 'failed' && fv[0][6] === 'Cortex needs a sign-in' && fv[0][2] === 'DII4', fl.out);
check('done / fail refuse bad input (exit 2): missing reqs, bad day, bad station, fail without a reason', run(['done', '--station', 'DII5', '--day', D15]).code === 2 && run(['done', '--station', 'DII5', '--day', 'x', '--reqs', 'C1']).code === 2 && run(['fail', '--station', 'DII9', '--day', D15, '--reqs', 'C1', '--reason', 'x']).code === 2 && run(['fail', '--station', 'DII5', '--day', D15, '--reqs', 'C1']).code === 2);

/* 4. safety: read-only script; the compile / capture scripts take a target day; the compile row carries the roster day */
const src = fs.readFileSync(path.join(__dirname, '..', 'pipeline', 'roster-requests.js'), 'utf8');
check('roster-requests.js only READS: no POST / form entry ids / Slack / Discord / Cortex / key words, no env values printed', !/method\s*:\s*'POST'|formResponse|entry\.|slack|discord|logistics\.amazon|cdp-lib|process\.env\.(?!RR_)/i.test(src.replace(/\/\*[\s\S]*?\*\//, '')) && !/console\.log\([^)]*process\.env/.test(src));
const cap = fs.readFileSync(path.join(__dirname, '..', 'pipeline', 'capture-roster.js'), 'utf8'), comp = fs.readFileSync(path.join(__dirname, '..', 'pipeline', 'compile.js'), 'utf8');
check('capture-roster.js and compile.js both take --day (default unchanged: tomorrow, station time)', /opt\('day', L\.tomorrow\(st\)\)/.test(cap) && /opt\('day', L\.tomorrow\(st\)\)/.test(comp));
const { buildInputs } = require('../pipeline/compile.js'), E = require('../src/engine.js');
const P_ = { id: 'T1', name: 'Ana Driver', sa: 'x', quals: ['EDV'], shifts: { '2026-12-15': [{ n: 'Driver • 10:05 AM • 10h', m: 'ACTIVE', c: '' }] }, res: {} };
const nowAfterMidnight = wallMs('2026-12-15', 0, 40, ET), inp = buildInputs('DII5', '2026-12-15', { capturedAt: 1, buckets: [{ svc: 'Nursery Route Level 1 - Electric Vehicle', offered: 2 }, { svc: 'Standard Parcel - Large Van', offered: 3 }], people: [P_] }, [], [['date']], nowAfterMidnight);
check('after-midnight compile: tomorrowDate = the roster day (today), date = today; counts.nurseryEdv and countsByType present', inp.tomorrowDate === '2026-12-15' && inp.date === '2026-12-15' && inp.counts.nurseryEdv === 2 && inp.countsByType.L === 3 && ['EDV', 'XL', 'L', 'CDV', 'other'].every(k => k in inp.countsByType), JSON.stringify([inp.tomorrowDate, inp.date, inp.counts, inp.countsByType]));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(pass + '/' + (pass + fail) + ' roster-requests tests passed');
process.exit(fail ? 1 : 0);
