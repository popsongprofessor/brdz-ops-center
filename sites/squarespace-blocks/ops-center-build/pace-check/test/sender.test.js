/* Pace Check sender tests: send-check.js / send-record.js on temp folders with local gviz fixtures. Nothing is sent; no network. */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const S = require('../src/pc-shared.js'), E = require('../pipeline/pc-enrich.js');
const LRP = path.join(__dirname, '..', '..', 'late-rts', 'pipeline'), C = require(path.join(LRP, 'pace-check-core.js')), LR = require(path.join(LRP, 'late-rts-core.js'));
const SENDER = path.join(__dirname, '..', 'sender');
const results = []; function check(n, ok, x) { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x !== undefined && !ok ? ' :: ' + x : '')); }
const FX = path.join(__dirname, 'fixtures');
const rec = JSON.parse(fs.readFileSync(path.join(FX, 'DII5-dec8-history.json'))), su = JSON.parse(fs.readFileSync(path.join(FX, 'DII5-dec8-standups.json')));
const T3 = LR.wallToMs('2026-12-08', '3:00 PM', 'America/New_York'), NOW = T3 + 2 * 60000, DAY = '2026-12-08';
const v2 = E.enrich(C.compute({ station: 'DII5', rec, standups: su, T: T3 }), rec);
const list = S.behindList([{ station: 'DII5', data: v2 }]), A = list[0], B = list[1];
const keyA = A.key, keyB = B.key, tidA = S.primaryTid(A);
const PH = { A_ROUTE: '(616) 555-0142', B_ROUTE: '616.555.0143', A_PERS: '269-555-0177' };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-sender-')), gv = path.join(tmp, 'gviz'), runs = path.join(tmp, 'runs'), priv = path.join(tmp, 'private'), dl = path.join(tmp, 'dl');
[gv, runs, priv, dl, path.join(runs, DAY)].forEach(d => fs.mkdirSync(d, { recursive: true }));
fs.writeFileSync(path.join(runs, DAY, 'pace-check-DII5.json'), JSON.stringify(v2));
fs.writeFileSync(path.join(priv, 'route-phones-DII5-' + DAY + '.json'), JSON.stringify({ byRoute: { [A.code]: PH.A_ROUTE } }));
fs.writeFileSync(path.join(dl, 'lrts-phones-DII5.json'), JSON.stringify({ station: 'DII5', day: DAY, capturedAt: NOW - 10 * 60000, phones: { [B.code]: { to: PH.B_ROUTE } } }));
fs.writeFileSync(path.join(priv, 'personal-phones-DII5-' + DAY + '.json'), JSON.stringify({ byTid: { [tidA]: PH.A_PERS } }));
function settings(o) {
  const s = Object.assign({ mode: 'practice', paceSheetId: 'PACE', paceTextsTab: 'PaceTexts', reqSheetId: 'REQ', reqTab: 'Requests', from: S.FROM && { inboxId: 'PNX0ANYmnR', number: '+16163334085', name: 'Operations' }, privateDir: priv,
    phoneSources: { route: [{ kind: 'lrts-transient', path: path.join(dl, 'lrts-phones-{ST}.json'), maxAgeMin: 60 }, { kind: 'byRoute', path: '{PRIVATE}/route-phones-{ST}-{DAY}.json' }], personal: [{ kind: 'byTid', path: '{PRIVATE}/personal-phones-{ST}-{DAY}.json' }] } }, o || {});
  const f = path.join(tmp, 'settings.json'); fs.writeFileSync(f, JSON.stringify(s)); return f;
}
const q = x => '"' + String(x).replace(/"/g, '""') + '"';
function csv(head, rows) { return [head].concat(rows).map(r => r.map(q).join(',')).join('\n') + '\n'; }
function textsTab(rows) { fs.writeFileSync(path.join(gv, 'PACE__PaceTexts.csv'), csv(['request_id', 'station', 'date', 'route', 'driver_key', 'status', 'status_at_iso', 'detail'], rows || [])); }
/* the real Late RTS Requests columns: Pace Check rides on them (status = message, rescuer = driver key, mode = phone type) */
function reqTab(rows) { fs.writeFileSync(path.join(gv, 'REQ__Requests.csv'), csv(['Timestamp', 'request_id', 'type', 'station', 'route_code', 'status', 'rescuer', 'mode', 'requested_by', 'client_epoch'], rows)); }
const reqRow = (id, r, type, msg, at) => [new Date(at || NOW - 60000).toISOString(), id, 'pctext', 'DII5', r.code, msg || S.driverText(r, { asOfTxt: v2.asOfTxt }), r.key, type, 'tester', String(at || NOW - 60000)];
function run(script, args, setFile) {
  const env = Object.assign({}, process.env, { PC_GVIZ_FIXTURES: gv, PC_RUNS: runs, PC_PRIVATE: priv, PC_SETTINGS: setFile, PC_NOW: String(NOW) });
  try { return { code: 0, out: cp.execFileSync('node', [path.join(SENDER, script)].concat(args || []), { env, encoding: 'utf8' }) }; } catch (e) { return { code: e.status, out: String(e.stdout || '') + String(e.stderr || '') }; }
}
const fullNumbers = Object.values(PH).map(p => S.normalizePhone(p));
const leaks = s => fullNumbers.filter(n => s.indexOf(n) >= 0 || s.indexOf(n.slice(2)) >= 0);
function rowsFrom(out) { const m = out.match(/values "\$file:([^"]+)"/); return m ? JSON.parse(fs.readFileSync(m[1], 'utf8')) : []; }

/* not connected */
let r = run('send-check.js', ['DII5'], settings({ reqSheetId: '' }));
check('no Requests sheet configured -> NOT CONNECTED, nothing done', r.code === 0 && /NOT CONNECTED/.test(r.out), r.out);
/* PaceTexts tab missing */
reqTab([reqRow('P1', A, 'route')]); try { fs.unlinkSync(path.join(gv, 'PACE__PaceTexts.csv')); } catch (e) {}
r = run('send-check.js', ['DII5'], settings());
check('PaceTexts tab missing -> exit 4 with the header to create', r.code === 4 && /PACETEXTS TAB MISSING/.test(r.out) && /request_id,station,date,route,driver_key,status,status_at_iso,detail/.test(r.out), r.out);

/* practice mode */
textsTab([]);
r = run('send-check.js', ['DII5'], settings({ mode: 'practice' }));
let rows = rowsFrom(r.out);
check('practice: request planned as "practice", PaceTexts row printed, NO Quo wave', /P1 DII5 .*: practice/.test(r.out) && !/PACE QUO WAVE/.test(r.out) && rows.length === 1 && rows[0][5] === 'practice', r.out);
check('practice: last 4 digits only in rows / stdout; practice text logged on the box', !leaks(r.out + JSON.stringify(rows)).length && JSON.parse(rows[0][7]).last4 === '0142' && fs.existsSync(path.join(runs, DAY, 'practice-texts-DII5.txt')));
r = run('send-check.js', ['DII5'], settings({ mode: 'practice' }));
check('re-run: an already-handled request is not planned again', /NOTHING TO DO/.test(r.out), r.out);

/* live mode */
fs.rmSync(path.join(runs, DAY, 'pace-sends-DII5.json'), { force: true });
reqTab([reqRow('P2', A, 'route'), reqRow('P3', B, 'route'), reqRow('P4', A, 'personal', 'Hi again, please speed up. - BRDZ Dispatch')]);
r = run('send-check.js', ['DII5'], settings({ mode: 'live' }));
rows = rowsFrom(r.out);
const wm = r.out.match(/PACE QUO WAVE: (\S+)/);
check('live: A (route phone from private stash) + B (route phone from the fresh Late RTS transient file) are sending', /P2 DII5 .*: sending/.test(r.out) && /P3 DII5 .*: sending/.test(r.out), r.out);
check('live: a second request for driver A in the same pass is blocked by the 2-hour guard', /P4 DII5 .*: blocked/.test(r.out), r.out);
check('live: stdout + PaceTexts rows never contain a full phone number', !leaks(r.out + JSON.stringify(rows)).length, leaks(r.out + JSON.stringify(rows)));
const wave = wm && JSON.parse(fs.readFileSync(wm[1], 'utf8'));
check('wave file is private (0600, in the private dir) and holds from = Operations +16163334085', wm && (fs.statSync(wm[1]).mode & 0o777) === 0o600 && wm[1].startsWith(priv) && wave.from === '+16163334085' && wave.inboxId === 'PNX0ANYmnR');
check('wave calls: A -> route phone, B -> route phone, exact message text', wave && wave.calls.length === 2 && wave.calls[0].to === S.normalizePhone(PH.A_ROUTE) && wave.calls[1].to === S.normalizePhone(PH.B_ROUTE) && wave.calls[0].content === S.driverText(A, { asOfTxt: v2.asOfTxt }));

/* record */
const resF = path.join(tmp, 'res.json'); fs.writeFileSync(resF, JSON.stringify({ P2: 'ok', P3: 'Quo error: invalid number' }));
r = run('send-record.js', [wm[1], resF], settings({ mode: 'live' }));
rows = rowsFrom(r.out);
check('record: A sent, B failed, wave file deleted', /CX\d+=sent/.test(r.out) && /CX\d+=failed/.test(r.out) && !fs.existsSync(wm[1]) && rows.length === 2, r.out);
check('record rows carry last 4 only', !leaks(JSON.stringify(rows)).length && JSON.parse(rows[0][7]).last4 === '0142');
/* next pass: sheet still empty (write lag) -> local claim still blocks A; B (failed) may be retried */
reqTab([reqRow('P5', A, 'route'), reqRow('P6', B, 'route')]);
r = run('send-check.js', ['DII5'], settings({ mode: 'live' }));
check('next pass before the sheet updates: A blocked by the box\'s own record; B (failed before) can be retried', /P5 DII5 .*: blocked/.test(r.out) && /P6 DII5 .*: sending/.test(r.out), r.out);
/* PaceTexts says A was texted 30 min ago by another box/run */
fs.rmSync(path.join(runs, DAY, 'pace-sends-DII5.json'), { force: true });
textsTab([['PX', 'DII5', DAY, A.code, keyA, 'sent', new Date(NOW - 30 * 60000).toISOString(), '{}']]);
reqTab([reqRow('P7', A, 'route')]);
r = run('send-check.js', ['DII5'], settings({ mode: 'live' }));
check('PaceTexts "sent" 30 min ago blocks a new text for that driver', /P7 DII5 .*: blocked/.test(r.out), r.out);
/* personal phone path */
fs.rmSync(path.join(runs, DAY, 'pace-sends-DII5.json'), { force: true }); textsTab([]);
reqTab([reqRow('P8', A, 'personal'), reqRow('P9', B, 'personal')]);
r = run('send-check.js', ['DII5'], settings({ mode: 'live' }));
const w2 = JSON.parse(fs.readFileSync(r.out.match(/PACE QUO WAVE: (\S+)/)[1], 'utf8'));
check('personal: A goes to the personal number; B has none -> no_phone (no fallback to route phone)', w2.calls.length === 1 && w2.calls[0].to === S.normalizePhone(PH.A_PERS) && /P9 DII5 .*: no_phone/.test(r.out), r.out);
/* stale transient file is ignored */
fs.rmSync(path.join(runs, DAY, 'pace-sends-DII5.json'), { force: true });
fs.writeFileSync(path.join(dl, 'lrts-phones-DII5.json'), JSON.stringify({ station: 'DII5', day: DAY, capturedAt: NOW - 90 * 60000, phones: { [B.code]: PH.B_ROUTE } }));
reqTab([reqRow('P10', B, 'route')]);
r = run('send-check.js', ['DII5'], settings({ mode: 'live' }));
check('route phone file older than 60 min is ignored -> no_phone', /P10 DII5 .*: no_phone/.test(r.out), r.out);
/* expired + wrong type */
fs.rmSync(path.join(runs, DAY, 'pace-sends-DII5.json'), { force: true });
reqTab([reqRow('P11', A, 'route', null, NOW - 45 * 60000), ['x', 'P12', 'remind', 'DII5', A.code, 'hi there this is long enough', keyA, 'route', '', String(NOW - 60000)], ['x', 'P13', 'status', 'DII5', A.code, 'watch', '', '', '', String(NOW - 60000)], ['x', 'P14', 'refresh', 'DII5', '', '', '', 'live', '', String(NOW - 60000)]]);
r = run('send-check.js', ['DII5'], settings({ mode: 'live' }));
check('request older than 30 min expires; Late RTS status/refresh and reminder rows on the shared Form are ignored', /P11 DII5 .*: expired/.test(r.out) && !/P1[234]/.test(r.out), r.out);

/* daily private phone files: stash + EOD cleanup */
const priv2 = path.join(tmp, 'private2'), env2 = Object.assign({}, process.env, { PC_PRIVATE: priv2, PC_SETTINGS: settings(), PC_NOW: String(NOW) });
const sh = (cmd, args) => cp.execFileSync(cmd, args, { env: env2, encoding: 'utf8' });
fs.writeFileSync(path.join(dl, 'cap.json'), JSON.stringify({ station: 'DII5', day: DAY, capturedAt: NOW, phones: { cx301: '(616) 555-0101', CX302: { to: '616-555-0102' }, CX303: '555-12' } }));
let o = sh('node', [path.join(SENDER, 'stash-phones.js'), 'route', 'DII5', path.join(dl, 'cap.json')]);
const rf = path.join(priv2, 'route-phones-DII5-' + DAY + '.json'), rj = JSON.parse(fs.readFileSync(rf, 'utf8'));
check('stash route: writes route-phones-DII5-<day>.json (0600, dir 0700) by route code, skips unusable numbers, prints counts only', (fs.statSync(rf).mode & 0o777) === 0o600 && (fs.statSync(priv2).mode & 0o777) === 0o700 && rj.byRoute.CX301 === '+16165550101' && rj.byRoute.CX302 === '+16165550102' && !rj.byRoute.CX303 && o.includes('2 number(s) merged, 1 unusable') && !/555/.test(o), o + ' ' + JSON.stringify({ f: (fs.statSync(rf).mode & 0o777).toString(8), d: (fs.statSync(priv2).mode & 0o777).toString(8), k: Object.keys(rj.byRoute) }));
fs.writeFileSync(path.join(dl, 'cap2.json'), JSON.stringify({ station: 'DII5', day: DAY, phones: { CX302: '616-555-0109', CX304: '616-555-0104' } }));
o = sh('node', [path.join(SENDER, 'stash-phones.js'), 'route', 'DII5', path.join(dl, 'cap2.json')]);
const rj2 = JSON.parse(fs.readFileSync(rf, 'utf8'));
check('stash route again: merges (newer number wins, earlier routes kept)', rj2.byRoute.CX301 === '+16165550101' && rj2.byRoute.CX302 === '+16165550109' && rj2.byRoute.CX304 === '+16165550104' && /3 on file/.test(o), o);
/* Dec 12 2026: per-driver route phones (multi-driver / rescued routes) are merged next to byRoute and read back by loadPhones */
fs.writeFileSync(path.join(dl, 'cap3.json'), JSON.stringify({ station: 'DII5', day: DAY, capturedAt: NOW, phones: {}, ambiguous: ['CX305'], byTransporter: { TX1: '616-555-0111', TX2: { to: '616-555-0112' }, TX3: '555-1' }, byRouteTransporter: { 'cx305:TX1': '616-555-0111', 'cx305:TX2': '616-555-0112' }, byDriver: { 'ann one': '616-555-0111' }, transporterRoute: { TX1: 'CX305', TX2: 'CX305' }, routeTids: { CX302: ['TX9'] } }));
o = sh('node', [path.join(SENDER, 'stash-phones.js'), 'route', 'DII5', path.join(dl, 'cap3.json')]);
const rj3 = JSON.parse(fs.readFileSync(rf, 'utf8'));
check('stash route (per-driver): byTransporter / byRouteTransporter / byDriver merged and normalized, unusable skipped, byRoute untouched, 0600, counts only', rj3.byTransporter.TX1 === '+16165550111' && rj3.byTransporter.TX2 === '+16165550112' && !rj3.byTransporter.TX3 && rj3.byRouteTransporter['CX305:TX1'] === '+16165550111' && rj3.byDriver['ann one'] === '+16165550111' && rj3.transporterRoute.TX1 === 'CX305' && rj3.routeTids.CX302.join() === 'TX9' && rj3.byRoute.CX302 === '+16165550109' && (fs.statSync(rf).mode & 0o777) === 0o600 && !/555/.test(o) && /per-driver number/.test(o), o);
fs.writeFileSync(path.join(dl, 'cap4.json'), JSON.stringify({ station: 'DII5', day: DAY, capturedAt: NOW, phones: { CX302: '616-555-0119' }, byTransporter: { TX1: '616-555-0121' } }));
o = sh('node', [path.join(SENDER, 'stash-phones.js'), 'route', 'DII5', path.join(dl, 'cap4.json')]);
const rj4 = JSON.parse(fs.readFileSync(rf, 'utf8'));
check('stash route (per-driver) again: newer driver phone wins, other drivers kept, a driver seen without a route pin loses the old pin, a newer route phone without driver attribution drops the old attribution', rj4.byTransporter.TX1 === '+16165550121' && rj4.byTransporter.TX2 === '+16165550112' && !rj4.transporterRoute.TX1 && rj4.transporterRoute.TX2 === 'CX305' && !rj4.routeTids.CX302 && rj4.byRoute.CX302 === '+16165550119', JSON.stringify({ tr: rj4.transporterRoute, rt: rj4.routeTids }));
const lp = require(path.join(SENDER, 'lib.js')).loadPhones({ privateDir: priv2, phoneSources: { route: [{ kind: 'byRoute', path: '{PRIVATE}/route-phones-{ST}-{DAY}.json' }], personal: [] } }, 'DII5', DAY, NOW);
check('loadPhones exposes routeByTid / routeByRouteTid next to route (old consumers unaffected)', lp.route.CX301 === '+16165550101' && lp.routeByTid.TX2 === '+16165550112' && lp.routeByRouteTid['CX305:TX1'] === '+16165550111' && lp.routeByTidRoute.TX2 === 'CX305');
fs.rmSync(rf); const rlp = require(path.join(SENDER, 'lib.js')).loadPhones({ privateDir: priv2, phoneSources: { route: [{ kind: 'byRoute', path: '{PRIVATE}/route-phones-{ST}-{DAY}.json' }], personal: [] } }, 'DII5', DAY, NOW);
check('loadPhones: no day file -> all maps empty, no crash', Object.keys(rlp.route).length === 0 && Object.keys(rlp.routeByTid).length === 0);
fs.writeFileSync(rf, JSON.stringify(rj4)); fs.chmodSync(rf, 0o600);
fs.writeFileSync(path.join(dl, 'assoc.json'), JSON.stringify({ seen: true, rows: 50, phones: { [tidA]: '269-555-0177' } }));
o = sh('node', [path.join(SENDER, 'stash-phones.js'), 'personal', 'DII5', path.join(dl, 'assoc.json')]);
check('stash personal: Associates sniffer output -> personal-phones-DII5-<day>.json byTid', JSON.parse(fs.readFileSync(path.join(priv2, 'personal-phones-DII5-' + DAY + '.json'), 'utf8')).byTid[tidA] === '+12695550177', o);
o = sh('node', [path.join(SENDER, 'stash-phones.js'), 'route', 'DII4', path.join(dl, 'cap.json')]);
check('stash refuses a file for another station (and never fails the caller)', /STASH SKIP route DII4/.test(o), o);
fs.writeFileSync(path.join(priv2, 'route-phones-DII5-2000-01-01.json'), '{}'); fs.writeFileSync(path.join(priv2, 'keep-me.txt'), 'x');
o = sh('bash', [path.join(SENDER, 'cleanup.sh'), '--stale']);
check('cleanup --stale removes only older-day files', !fs.existsSync(path.join(priv2, 'route-phones-DII5-2000-01-01.json')) && /deleted 1/.test(o), o);
o = sh('bash', [path.join(SENDER, 'cleanup.sh')]);
check('EOD cleanup deletes every route/personal phone file and wave file, nothing else', fs.readdirSync(priv2).join() === 'keep-me.txt' && /deleted 2 /.test(o), o + ' ' + fs.readdirSync(priv2).join());
check('mode.js prints the mode (settings ship as practice)', /practice/.test(cp.execFileSync('node', [path.join(SENDER, 'mode.js')], { encoding: 'utf8' })));

fs.rmSync(tmp, { recursive: true, force: true });
const pass = results.filter(Boolean).length;
console.log('\n' + pass + '/' + results.length + ' passed');
fs.writeFileSync(path.join(__dirname, 'sender-results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length }));
process.exit(pass === results.length ? 0 : 1);
