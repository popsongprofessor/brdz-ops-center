// On-demand EDV refresh (charge + full): request watcher, FleetOS-only prep, charge post/verify/cleanup, status marking.
// EXAMPLE DATA ONLY. No network, no sheet writes, no real Downloads, no server (the sheets are CSV files read through LRTS_TEST_DIR).
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const { make } = require('./sample/make-sample.js');
const P = path.join(__dirname, '..', 'pipeline');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'edv-refresh-'));
const SHEET = path.join(T, 'sheet'), DL = path.join(T, 'dl'), RUNS = path.join(T, 'runs');
[SHEET, DL, RUNS].forEach(d => fs.mkdirSync(d, { recursive: true }));
const DATE = '2026-12-12', NOW = '2026-12-12T21:30:00Z';          // 4:30 PM ET / 3:30 PM CT
const results = []; function check(n, ok, x) { results.push({ name: n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (!ok && x ? ' :: ' + x : '')); }
const q = s => '"' + String(s).replace(/"/g, '""') + '"';
function env(extra) { return Object.assign({}, process.env, { LRTS_TEST_DIR: SHEET, EDV_RUNS: RUNS, EDV_DOWNLOADS: DL, LRTS_FAKE_NOW: NOW }, extra || {}); }
function run(script, args, extra) { const r = cp.spawnSync('node', [path.join(P, script)].concat(args || []), { env: env(extra), encoding: 'utf8' }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; }
const HDR = 'date,builtAt,revision,json\n';
function writeTab(st, snap) { fs.writeFileSync(path.join(SHEET, st + '.csv'), HDR + (snap ? [snap.date, snap.builtAt, snap.revision, q(JSON.stringify(snap))].join(',') + '\n' : '')); }
function readTabRow(st) { const t = fs.readFileSync(path.join(SHEET, st + '.csv'), 'utf8'); return t; }
function writeReq(rows) {      // [{id, type, st, mode, ms}]
  const head = 'Timestamp,request_id,type,station,route_code,status,rescuer,mode,requested_by,client_epoch\n';
  fs.writeFileSync(path.join(SHEET, 'Requests.csv'), head + rows.map(r => [new Date(r.ms).toISOString(), r.id, r.type || 'edv-refresh', r.st, '', '', '', r.mode, '', r.ms].join(',')).join('\n') + (rows.length ? '\n' : ''));
}
function writeStat(rows) { fs.writeFileSync(path.join(SHEET, 'RefreshStatus.csv'), 'request_id,station,date,mode,status,status_at_iso,detail\n' + rows.map(r => r.map(q).join(',')).join('\n') + (rows.length ? '\n' : '')); }
const nowMs = Date.parse(NOW), min = m => nowMs - m * 60000;
const snap5 = make('DII5', DATE).snapshot, snap4 = make('DII4', DATE).snapshot;
const lastMark = out => { const m = out.match(/MARK \d+ request\(s\): (.*)/); return m ? m[1] : ''; };
const result = out => (out.match(/RESULT: .*/) || [''])[0];

// ---------- request watcher ----------
writeTab('DII5', snap5); writeTab('DII4', snap4); writeStat([]);
writeReq([]); let r = run('edv-charge-request-check.js');
check('watcher: no requests = NOTHING TO DO (exit 2)', r.code === 2 && /NOTHING TO DO/.test(r.out), r.out);
writeReq([{ id: 'lr1', type: 'refresh', st: 'DII5', mode: 'live', ms: min(5) }]); r = run('edv-charge-request-check.js');
check('watcher: Late RTS "refresh" rows are ignored', r.code === 2 && /no open EDV refresh/.test(r.out), r.out);
writeReq([{ id: 'c1', st: 'DII5', mode: 'charge', ms: min(8) }]); r = run('edv-charge-request-check.js');
check('charge request -> RUN CHARGE=DII5 FULL=-, marked running, write_range printed', r.code === 0 && /RESULT: RUN  CHARGE=DII5  FULL=-/.test(r.out) && /DII5 charge c1=running/.test(r.out) && /sheet "RefreshStatus", cells "A2"/.test(r.out), r.out);
check('watcher prints the FleetOS-only next step', /edv-charge-prep\.js DII5/.test(r.out) && !/full       :/.test(r.out), r.out);
const vals = JSON.parse(fs.readFileSync(path.join(RUNS, DATE, 'work', 'refresh-check-values.json'), 'utf8'));
check('status row has 7 cells (request_id, station, date, mode, status, iso, detail)', vals.length === 1 && vals[0].length === 7 && vals[0][3] === 'charge' && vals[0][2] === DATE, JSON.stringify(vals));
writeReq([{ id: 'c1', st: 'DII5', mode: 'charge', ms: min(8) }, { id: 'c2', st: 'DII5', mode: 'charge', ms: min(6) }, { id: 'c3', st: 'DII5', mode: 'charge', ms: min(2) }]); r = run('edv-charge-request-check.js');
check('repeated clicks are de-duplicated: one run, all three marked running', /CHARGE=DII5  FULL=-/.test(r.out) && /c1=running, DII5 charge c2=running, DII5 charge c3=running/.test(lastMark(r.out).replace(/^/, 'DII5 charge ').replace('DII5 charge DII5', 'DII5')) , r.out);
writeReq([{ id: 'c1', st: 'DII5', mode: 'charge', ms: min(8) }, { id: 'f1', st: 'DII5', mode: 'full', ms: min(4) }]); r = run('edv-charge-request-check.js');
check('charge + full for the same station: FULL wins (FULL=DII5, charge merged)', /CHARGE=-  FULL=DII5/.test(r.out) && /DII5 charge c1=merged/.test(r.out) && /DII5 full f1=running/.test(r.out) && /edv-prep\.js/.test(r.out) && !/edv-charge-prep/.test(r.out), r.out);
writeReq([{ id: 'c1', st: 'DII5', mode: 'charge', ms: min(8) }, { id: 'f4', st: 'DII4', mode: 'full', ms: min(7) }]); r = run('edv-charge-request-check.js');
check('different stations keep their own mode: CHARGE=DII5 FULL=DII4', /RESULT: RUN  CHARGE=DII5  FULL=DII4/.test(r.out), r.out);
// full when today's row is missing (the page's empty state)
writeTab('DII4', null); writeReq([{ id: 'f4', st: 'DII4', mode: 'full', ms: min(7) }]); r = run('edv-charge-request-check.js');
check('FULL request with no row today = RUN FULL=DII4 (builds it)', /RESULT: RUN  CHARGE=-  FULL=DII4/.test(r.out) && /no map yet today/.test(fs.readFileSync(path.join(RUNS, DATE, 'work', 'refresh-check-values.json'), 'utf8')), r.out);
writeReq([{ id: 'c4', st: 'DII4', mode: 'charge', ms: min(7) }]); r = run('edv-charge-request-check.js');
check('CHARGE request with no row today = rejected, points to Refresh map', r.code === 2 && /DII4 charge c4=rejected/.test(r.out) && /use Refresh map/.test(fs.readFileSync(path.join(RUNS, DATE, 'work', 'refresh-check-values.json'), 'utf8')), r.out);
writeTab('DII4', snap4);
// cooldowns
const recent = (s, st, extra) => Object.assign(JSON.parse(JSON.stringify(s)), extra);
let s2 = JSON.parse(JSON.stringify(snap5)); s2.charge.readAt = new Date(min(9)).toISOString(); writeTab('DII5', s2);
writeReq([{ id: 'c1', st: 'DII5', mode: 'charge', ms: min(7) }]); r = run('edv-charge-request-check.js');
check('charge cooldown: FleetOS read 2 min before the click = rejected', r.code === 2 && /c1=rejected/.test(r.out) && /2 min before the request/.test(fs.readFileSync(path.join(RUNS, DATE, 'work', 'refresh-check-values.json'), 'utf8')), r.out);
s2 = JSON.parse(JSON.stringify(snap5)); s2.builtAt = new Date(min(12)).toISOString(); s2.charge.readAt = new Date(min(12)).toISOString(); writeTab('DII5', s2);
writeReq([{ id: 'f1', st: 'DII5', mode: 'full', ms: min(6) }]); r = run('edv-charge-request-check.js');
check('full cooldown: map built 6 min before the click = rejected', r.code === 2 && /f1=rejected/.test(r.out), r.out);
writeReq([{ id: 'f1', st: 'DII5', mode: 'full', ms: min(1) }, { id: 'c9', st: 'DII5', mode: 'charge', ms: min(1) }]); s2.builtAt = new Date(min(5)).toISOString(); s2.charge.readAt = new Date(min(30)).toISOString(); writeTab('DII5', s2); r = run('edv-charge-request-check.js');
check('full rejected by cooldown still lets the charge request run', /CHARGE=DII5  FULL=-/.test(r.out) && /full f1=rejected/.test(r.out) && /charge c9=running/.test(r.out), r.out);
writeTab('DII5', snap5);
// lifecycle
writeReq([{ id: 'old', st: 'DII5', mode: 'charge', ms: min(31) }, { id: 'oldf', st: 'DII5', mode: 'full', ms: min(40) }]); r = run('edv-charge-request-check.js');
check('unanswered 31 min (charge) = expired; 40 min (full) still alive', /charge old=expired/.test(r.out) && /full oldf=running/.test(r.out), r.out);
writeReq([{ id: 'x', st: 'DII5', mode: 'charge', ms: min(20) }]); s2 = JSON.parse(JSON.stringify(snap5)); s2.charge.readAt = new Date(min(10)).toISOString(); writeTab('DII5', s2); r = run('edv-charge-request-check.js');
check('data newer than the request = done', r.code === 2 && /charge x=done/.test(r.out), r.out);
writeTab('DII5', snap5);
writeReq([{ id: 'r1', st: 'DII5', mode: 'charge', ms: min(15) }, { id: 'n1', st: 'DII5', mode: 'charge', ms: min(2) }]);
writeStat([['r1', 'DII5', DATE, 'charge', 'running', new Date(min(10)).toISOString(), 'x']]); r = run('edv-charge-request-check.js');
check('a run in progress: left alone; new click waits (nothing to run)', r.code === 2 && /r1 \(charge\) is already running/.test(r.out) && /n1 \(charge\) waits/.test(r.out) && !/MARK/.test(r.out), r.out);
writeStat([['r1', 'DII5', DATE, 'charge', 'running', new Date(min(30)).toISOString(), 'x']]); r = run('edv-charge-request-check.js');
check('running 30 min with no new data = failed', /charge r1=failed/.test(r.out), r.out);
writeStat([['r1', 'DII5', DATE, 'charge', 'running', new Date(min(10)).toISOString(), 'x'], ['r1', 'DII5', DATE, 'charge', 'done', new Date(min(5)).toISOString(), 'ok']]); writeReq([{ id: 'r1', st: 'DII5', mode: 'charge', ms: min(15) }]); r = run('edv-charge-request-check.js');
check('terminal status (last row per id) is not reprocessed', r.code === 2 && /no open EDV refresh/.test(r.out), r.out);
writeStat([]); writeReq([{ id: 'u', st: 'DII5', mode: 'weird', ms: min(3) }]); r = run('edv-charge-request-check.js');
check('unknown mode = rejected', /weird u=rejected|DII5 weird u=rejected/.test(r.out) && r.code === 2, r.out);
writeReq([{ id: 'nr', st: 'DII5', mode: 'full', ms: Date.parse('2026-12-25T15:00:00Z') }]); r = run('edv-charge-request-check.js', [], { LRTS_FAKE_NOW: '2026-12-25T15:10:00Z' }); writeTab('DII5', snap5);
check('no-route day (Dec 25) = rejected', /full nr=rejected/.test(r.out) && r.code === 2, r.out);

// ---------- charge prep (FleetOS only) ----------
writeReq([]); writeStat([]);
r = run('edv-charge-prep.js', ['DII5', '--no-serve']);
const RD = path.join(RUNS, DATE), brief = fs.existsSync(path.join(RD, 'EDV-CHARGE-BRIEF.md')) ? fs.readFileSync(path.join(RD, 'EDV-CHARGE-BRIEF.md'), 'utf8') : '';
check('prep writes EDV-CHARGE-BRIEF.md + charge-manifest.json, no server (dry run)', r.code === 0 && brief && fs.existsSync(path.join(RD, 'charge-manifest.json')) && /NOT started/.test(r.out), r.out);
check('brief is FleetOS only (no Slack download, Cortex route/fleet or sign-out step)', /business\.rivian\.com\/vehicles\/tracker/.test(brief) && !/app\.slack\.com|logistics\.amazon\.com|edv-routes|edv-vehicles|Sign Out Sheet|\.xlsx/.test(brief), brief);
check('only the FleetOS collector is served', JSON.stringify(fs.readdirSync(path.join(RD, 'charge-serve'))) === '["edv-fleetos.js"]');
check('collector script parses as JS and downloads edv-fleetos-<n>.json', (() => { try { cp.execFileSync('node', ['--check', path.join(RD, 'charge-serve', 'edv-fleetos.js')]); return /edv-fleetos-'\+Date\.now\(\)\+'\.json/.test(fs.readFileSync(path.join(RD, 'charge-serve', 'edv-fleetos.js'), 'utf8')); } catch (e) { return false; } })());
check('morning edv-manifest.json is never created/touched by the charge prep', !fs.existsSync(path.join(RD, 'edv-manifest.json')));
writeTab('DII4', null); r = run('edv-charge-prep.js', ['DII4', '--no-serve']);
check('prep with no map row for the station = exit 4 "use the full refresh"', r.code === 4 && /full refresh/.test(r.out), r.out);
r = run('edv-charge-prep.js', ['DII5', 'DII4', '--no-serve']);
check('prep with two stations skips the one with no row, keeps the other', r.code === 0 && /SKIPPED DII4/.test(r.out) && /stations: DII5/.test(r.out), r.out);
writeTab('DII4', snap4);

// ---------- charge post ----------
function fleetosFile(snap, mut, readAt, name) {
  const rows = snap.charge.vans.map(v => Object.assign({ name: '99' + v.last4, vin6: '99' + v.last4, dte: String(v.dte), soc: v.soc + '%', charging: v.charging || 'Charging Complete', lastContact: new Date(Date.parse(readAt) - 600000).toISOString() }, (mut && mut[v.last4]) || {}));
  rows.push({ name: '123456', vin6: '123456', dte: '150', soc: '95%', charging: 'Charging Complete', lastContact: readAt });   // not a station van
  fs.writeFileSync(path.join(DL, name || 'edv-fleetos-1.json'), JSON.stringify({ readAt, showing: rows.length, rows }));
}
const vans5 = snap5.charge.vans, maint = vans5.find(v => v.inMaintenance), weak = vans5.find(v => v.flag === 'red');
const RA = '2026-12-12T21:25:00.000Z';
const mut = {}; mut[weak.last4] = { dte: '400', soc: '100%', charging: 'Charging Complete' }; mut[maint.last4] = { dte: '500', soc: '100%' };
fleetosFile(snap5, mut, RA);
r = run('edv-charge-post.js', ['DII5']);
const SN = path.join(RD, 'work', 'DII5-charge-snap.json'), BS = path.join(RD, 'work', 'DII5-charge-base.json');
check('post is ready to write (exit 0) and prints a write_range on tab DII5', r.code === 0 && /READY TO WRITE DII5 charge refresh #1/.test(r.out) && /sheet "DII5", cells "A2"/.test(r.out), r.out);
const nw = JSON.parse(fs.readFileSync(SN, 'utf8')), kept = ['v', 'station', 'date', 'status', 'builtAt', 'revision', 'miles', 'cortexReadAt', 'routes', 'stats', 'longRoutes', 'mismatches', 'rules', 'example'];
check('routes, planned miles, lat/lng, miles{fileId,postedAt}, cortexReadAt, builtAt, revision are byte-identical', kept.every(k => JSON.stringify(nw[k]) === JSON.stringify(snap5[k])));
check('miles.fileId / miles.postedAt intact (what edv-revision-watch-daily compares)', nw.miles.fileId === snap5.miles.fileId && nw.miles.postedAt === snap5.miles.postedAt && nw.revision === snap5.revision);
check('charge.readAt advanced to the new FleetOS read', nw.charge.readAt === RA && Date.parse(nw.charge.readAt) > Date.parse(snap5.charge.readAt));
const nv = nw.charge.vans.find(v => v.last4 === weak.last4);
check('a refreshed van gets its new numbers (was red, now charged) and the flag/safe range are recomputed', nv.flag === 'ok' && nv.dte === 400 && nv.safe === Math.floor((400 - 15) / 1.1), JSON.stringify(nv));
check('counts and charged/partly/uncharged recomputed consistently', nw.charge.counts.ok + nw.charge.counts.yellow + nw.charge.counts.orange + nw.charge.counts.red + nw.charge.counts.noreading === nw.charge.vans.length && nw.charge.charged === nw.charge.counts.ok && nw.charge.uncharged === nw.charge.counts.red && nw.charge.counts.red === snap5.charge.counts.red - 1);
check('van names, VIN last 4, matchedBy, maintenance flags preserved', vans5.every(v => { const n = nw.charge.vans.find(x => x.last4 === v.last4); return n && n.name === v.name && n.matchedBy === v.matchedBy && n.inMaintenance === v.inMaintenance && n.cortexStatus === v.cortexStatus; }));
check('recommend recomputed: best-range van now leads, maintenance van (500 mi) never suggested', nw.recommend.status === 'ok' && nw.recommend.picks[0].van && nw.recommend.picks[0].van.last4 === weak.last4 && !nw.recommend.picks.some(p => p.van && p.van.last4 === maint.last4), JSON.stringify(nw.recommend.picks[0]));
check('chargeRefresh {n:1, mode:charge} added; no driver names / GPS fields', nw.chargeRefresh.n === 1 && nw.chargeRefresh.mode === 'charge' && !/latitude|driver|transporter/i.test(JSON.stringify(nw.charge)));
check('unrelated FleetOS van is ignored (van count unchanged)', nw.charge.vans.length === vans5.length);
const vv = JSON.parse(fs.readFileSync(path.join(RD, 'work', 'DII5-charge-values.json'), 'utf8'));
check('values file is ONE row of 4 cells keeping date/builtAt/revision cells', vv.length === 1 && vv[0].length === 4 && vv[0][0] === snap5.date && vv[0][1] === snap5.builtAt && String(vv[0][2]) === String(snap5.revision));
// simulate the sheet write, verify
writeTab('DII5', snap5); let before = readTabRow('DII5');
r = run('edv-charge-post.js', ['DII5', '--verify']); check('verify BEFORE the write fails (row still old)', r.code === 4 && /VERIFY FAILED/.test(r.out), r.out);
writeTab('DII5', nw); r = run('edv-charge-post.js', ['DII5', '--verify']);
check('verify passes after the write (routes/miles/revision unchanged)', r.code === 0 && /VERIFIED DII5 row 2: revision 1 unchanged/.test(r.out) && /refresh-mark\.js DII5 done/.test(r.out), r.out);
const tam = JSON.parse(JSON.stringify(nw)); tam.routes[0].miles += 1; writeTab('DII5', tam); r = run('edv-charge-post.js', ['DII5', '--verify']); writeTab('DII5', nw);
check('verify catches a changed route (data loss guard)', r.code === 4, r.out);
// guards
r = run('edv-charge-post.js', ['DII5']);
check('same/older FleetOS read than the published one = refused', r.code === 4 && /not newer/.test(r.out), r.out);
fleetosFile(nw, {}, '2026-12-12T21:29:00.000Z'); r = run('edv-charge-post.js', ['DII5']);
check('second refresh increments chargeRefresh.n to 2, still same builtAt/revision', r.code === 0 && JSON.parse(fs.readFileSync(SN, 'utf8')).chargeRefresh.n === 2 && JSON.parse(fs.readFileSync(SN, 'utf8')).builtAt === snap5.builtAt, r.out);
fs.writeFileSync(path.join(DL, 'edv-fleetos-1.json'), JSON.stringify({ readAt: '2026-12-12T21:29:30.000Z', showing: 3, rows: nw.charge.vans.slice(0, 5).map(v => ({ name: '99' + v.last4, vin6: '99' + v.last4, dte: '100', soc: '60%', charging: 'Charging Complete', lastContact: '2026-12-12T21:20:00Z' })) }));
r = run('edv-charge-post.js', ['DII5']); check('a partial FleetOS read (5 of ' + vans5.length + ' vans) = refused, old numbers stay', r.code === 4 && /matched only 5/.test(r.out), r.out);
fs.writeFileSync(path.join(DL, 'edv-fleetos-1.json'), JSON.stringify({ error: 'no grid rows (sign-in page or still loading?)' }));
r = run('edv-charge-post.js', ['DII5']); check('FleetOS error file (sign-in page) = refused', r.code === 4 && /FleetOS was not read/.test(r.out), r.out);
fs.unlinkSync(path.join(DL, 'edv-fleetos-1.json')); r = run('edv-charge-post.js', ['DII5']); check('no FleetOS download = refused', r.code === 4, r.out);
writeTab('DII4', null); r = run('edv-charge-post.js', ['DII4', '--fleetos', path.join(T, 'none.json')]); check('no row today = refused ("use a FULL refresh")', r.code === 4 && /FULL refresh/.test(r.out), r.out);
writeTab('DII4', snap4);
const un = JSON.parse(JSON.stringify(snap4)); un.charge = { status: 'unavailable', reason: 'FleetOS not read' }; un.recommend = { status: 'unavailable', picks: [], long: 0, covered: 0, uncovered: 0 }; writeTab('DII4', un);
r = run('edv-charge-post.js', ['DII4', '--fleetos', path.join(T, 'none.json')]); check('row whose morning charge was unavailable = refused ("use a FULL refresh")', r.code === 4 && /FULL refresh/.test(r.out), r.out);
writeTab('DII4', snap4);
// cleanup
fs.writeFileSync(path.join(DL, 'edv-fleetos-2.json'), '{}'); fs.writeFileSync(path.join(DL, 'other.pdf'), 'x'); fs.writeFileSync(path.join(DL, 'BRDZ_Sendout.xlsx'), 'x');
r = run('edv-charge-post.js', ['--cleanup']);
check('cleanup deletes edv-fleetos-*.json, charge work files, charge-serve; leaves other downloads', r.code === 0 && !fs.existsSync(path.join(DL, 'edv-fleetos-2.json')) && fs.existsSync(path.join(DL, 'other.pdf')) && fs.existsSync(path.join(DL, 'BRDZ_Sendout.xlsx')) && !fs.existsSync(SN) && !fs.existsSync(path.join(RD, 'charge-serve')), r.out);

// ---------- mark ----------
writeStat([['c1', 'DII5', DATE, 'charge', 'running', new Date(min(5)).toISOString(), 'x'], ['c2', 'DII5', DATE, 'charge', 'running', new Date(min(4)).toISOString(), 'x'], ['f4', 'DII4', DATE, 'full', 'running', new Date(min(4)).toISOString(), 'x'], ['c0', 'DII5', DATE, 'charge', 'failed', new Date(min(50)).toISOString(), 'x']]);
r = run('edv-refresh-mark.js', ['DII5', 'done']); const mv = fs.existsSync(path.join(RD, 'work', 'DII5-refreshstatus-values.json')) ? JSON.parse(fs.readFileSync(path.join(RD, 'work', 'DII5-refreshstatus-values.json'), 'utf8')) : [];
check('mark done: only DII5 running requests get a done row appended (cells A6)', r.code === 0 && mv.length === 2 && mv.every(x => x[4] === 'done' && x[1] === 'DII5') && /cells "A6"/.test(r.out), r.out);
r = run('edv-refresh-mark.js', ['DII4', 'failed', '--detail', 'FleetOS sign-in needs Clifford']);
const fv = JSON.parse(fs.readFileSync(path.join(RD, 'work', 'DII4-refreshstatus-values.json'), 'utf8'));
check('mark failed carries the plain reason', fv.length === 1 && fv[0][4] === 'failed' && fv[0][6] === 'FleetOS sign-in needs Clifford' && fv[0][3] === 'full', JSON.stringify(fv));
writeStat([]); r = run('edv-refresh-mark.js', ['DII5', 'done']); check('mark with nothing running = no write', /no running/.test(r.out), r.out);
// secrets: none in the new files
const files = ['edv-refresh-lib.js', 'edv-charge-request-check.js', 'edv-charge-prep.js', 'edv-charge-post.js', 'edv-refresh-mark.js'].map(f => fs.readFileSync(path.join(P, f), 'utf8')).join('\n');
check('no key/token/password strings in the new pipeline files', !/SHARED_KEY|api[_-]?key|Bearer |password\s*[:=]|token\s*[:=]/i.test(files));
const failed = results.filter(x => !x.ok).length;
console.log('\n' + (results.length - failed) + '/' + results.length + ' refresh pipeline tests passed');
fs.writeFileSync(path.join(__dirname, 'refresh-results.json'), JSON.stringify({ at: 'run', total: results.length, failed, results }, null, 1));
fs.rmSync(T, { recursive: true, force: true }); process.exit(failed ? 1 : 0);
