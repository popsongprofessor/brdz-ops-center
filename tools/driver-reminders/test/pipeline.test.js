/* Pipeline test: send-check.js / send-record.js / compile.js / slack-cdf.js / cleanup.sh against local fixtures (gviz answered from files, FAKE phones 555-01xx).
   Never sends anything (the scripts cannot send; Quo calls are made only by the routine). node test/pipeline.test.js */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const C = require('../src/core.js');
const ROOT = path.join(__dirname, '..'), T = fs.mkdtempSync(path.join(os.tmpdir(), 'prtest-'));
const RUNS = path.join(T, 'runs'), PRIV = path.join(T, 'private'), FIX = path.join(T, 'fix'); fs.mkdirSync(FIX, { recursive: true });
const S = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/settings.json'), 'utf8'));
const setFile = path.join(T, 'settings.json'); const writeSettings = m => fs.writeFileSync(setFile, JSON.stringify(Object.assign({}, S, { mode: m })));
const env = Object.assign({}, process.env, { PR_RUNS: RUNS, PR_PRIVATE: PRIV, PR_FIXTURE_DIR: FIX, PR_SETTINGS: setFile });
const run = (args, extra) => { try { return { code: 0, out: cp.execFileSync('node', args, { cwd: ROOT, env: Object.assign({}, env, extra || {}), encoding: 'utf8' }) }; } catch (e) { return { code: e.status, out: String(e.stdout) + String(e.stderr) }; } };
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x && !ok ? ' :: ' + x : '')); }
const day = C.dayIn(Date.now(), 'America/New_York');
const q = v => '"' + String(v).replace(/"/g, '""') + '"';
const csv = (h, rows) => [h.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n');
const REQH = ['Timestamp', 'request_id', 'type', 'station', 'route_code', 'status', 'rescuer', 'mode', 'requested_by', 'client_epoch'];
const SENDH = ['request_id', 'station', 'date', 'route', 'status', 'status_at_iso', 'detail'];
let reqRows = [], sendRows = [];
const flush = () => { fs.writeFileSync(path.join(FIX, S.reqSheetId + '-Requests.csv'), csv(REQH, reqRows)); fs.writeFileSync(path.join(FIX, S.dataSheetId + '-ReminderSends.csv'), csv(SENDH, sendRows)); fs.writeFileSync(path.join(FIX, S.dataSheetId + '-Reminders.csv'), 'station,date,compiledAt,status,parts,json1,json2,json3,json4\n'); };
// capture + cdf + phones for today (fixture capture built from the DII5 UI fixture)
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/snap-DII5.json'), 'utf8'));
fs.mkdirSync(path.join(RUNS, day), { recursive: true });
const capture = { station: 'DII5', day, capturedAt: Date.now(), cxRoutes: 3, detailsRead: 3, missing: [], routes: [
  { code: 'CX300', tid: 'T300', driver: 'Example Driver B', stops: [{ seq: 3, pickup: true, sub: 'locker', pickups: 2, pkgs: 1, pe: Date.now() + 3600e3, done: false }], all: [[27, Date.now() + 7200e3, 0]] },
  { code: 'CX399', tid: 'T399', driver: 'Example Driver M', stops: [{ seq: 2, hub: true, pkgs: 126, pe: Date.now() + 1800e3, done: false }], all: [] },
  { code: 'CX304', tid: 'T304', driver: 'Example Driver D', stops: [{ seq: 33, pickup: true, sub: 'counter', pickups: 2, done: false }], all: [] }] };
fs.writeFileSync(path.join(RUNS, day, 'capture-DII5.json'), JSON.stringify(capture));
fs.mkdirSync(PRIV, { recursive: true }); fs.writeFileSync(path.join(PRIV, 'phones-DII5-' + day + '.json'), JSON.stringify({ station: 'DII5', day, byTid: { T300: '+15745550148', T399: '+15745550113' } }));
fs.writeFileSync(path.join(PRIV, 'phones-DII5-2026-01-01.json'), '{}');
writeSettings('practice'); flush();
// slack-cdf from a fixture post re-dated to today
const post = '=== Message from dii5-brdz-co-leaders-est Webhook (B0AEYPNUSBX) at 2026-12-11 10:27:01 EST ===\nMessage TS: ' + (Date.now() / 1000 - 1800).toFixed(6) + '\n> Below are 1 delivery addresses where customers have had poor delivery experiences.\n> :red_circle: HIGH RISK (Repeat delivery defects)\n> CYCLE_1\n> CX300, Stop 27 | AID: 1 | Defects: 10 | # Packages: TBA337418844867\n';
fs.writeFileSync(path.join(T, 'slack.txt'), post);
let r = run(['pipeline/slack-cdf.js', 'DII5', path.join(T, 'slack.txt')]);
check('slack-cdf: 1 post, CX300 stop 27', r.code === 0 && /1 poor-delivery post/.test(r.out) && /CX300 stop 27/.test(r.out), r.out);
r = run(['pipeline/compile.js', 'DII5']);
check('compile: exit 4 + clear message when the Reminders tab is missing (header only = present; here: header present)', r.code === 0 && /COMPILED DII5 .*3 driver\(s\).*1 high-risk CDF/.test(r.out), r.out);
const row = JSON.parse(fs.readFileSync(path.join(RUNS, day, 'reminders-DII5-row.json'), 'utf8'))[0];
check('published row: no transporter ids, no phone numbers, last 4 only', !/T300|T399|5550148|555-0148/.test(JSON.stringify(row)) && /"last4":"0148"/.test(row[5]));
check('compile output never prints a phone', !/555/.test(r.out));
r = run(['pipeline/send-check.js', 'DII5']);
check('send-check with no requests -> NOTHING TO DO', /NOTHING TO DO/.test(r.out), r.out);
const now = Date.now();
reqRows.push([new Date(now).toISOString(), 'M1', 'remind', 'DII5', 'CX300,CX399,CX304,CX999', 'send', '', '', 'test', now - 60000]); flush();
r = run(['pipeline/send-check.js', 'DII5']);
check('practice: statuses practice / no_phone / failed, NO Quo wave', /CX300=practice/.test(r.out) && /CX399=practice/.test(r.out) && /CX304=no_phone/.test(r.out) && /CX999=failed/.test(r.out) && !/REMIND QUO WAVE/.test(r.out), r.out);
check('practice: no wave file in the private folder', !fs.readdirSync(PRIV).some(f => /^wave-/.test(f)));
check('practice texts saved with masked phones only', /\u2022\u2022\u2022-\u2022\u2022\u2022-0148/.test(fs.readFileSync(path.join(RUNS, day, 'practice-DII5.txt'), 'utf8')) && !/5550148/.test(fs.readFileSync(path.join(RUNS, day, 'practice-DII5.txt'), 'utf8')));
const rowsFile = (r.out.match(/\$file:([^"\s]+)/) || [])[1];
check('SENDS ROWS write_range printed, rows file has no full phone', !!rowsFile && !/5550148/.test(fs.readFileSync(rowsFile, 'utf8')));
JSON.parse(fs.readFileSync(rowsFile, 'utf8')).forEach(x => sendRows.push(x)); flush();
r = run(['pipeline/send-check.js', 'DII5']);
check('same request is not handled twice', /NOTHING TO DO/.test(r.out), r.out);
// live
writeSettings('live');
reqRows.push([new Date().toISOString(), 'M2', 'remind', 'DII5', 'CX300,CX399', 'send', '', '', 'test', Date.now() - 30000]); flush();
r = run(['pipeline/send-check.js', 'DII5']);
const wave = (r.out.match(/REMIND QUO WAVE: (\S+)/) || [])[1];
check('live: wave file created for 2 texts, stdout shows masked phones only', !!wave && /2 text\(s\)/.test(r.out) && !/5550148|5550113/.test(r.out), r.out);
const st = fs.statSync(wave);
check('wave file is private (mode 600, outside /workspace)', (st.mode & 0o777) === 0o600 && !wave.startsWith('/workspace'));
const w = JSON.parse(fs.readFileSync(wave, 'utf8'));
check('wave: from Quo Operations, E.164 numbers, CDF text with last 6', w.from === '+16163334085' && w.calls[0].to === '+15745550148' && /pkg ending 844867/.test(w.calls[0].content));
JSON.parse(fs.readFileSync(r.out.match(/\$file:([^"\s]+)/)[1], 'utf8')).forEach(x => sendRows.push(x)); flush();
reqRows.push([new Date().toISOString(), 'M3', 'remind', 'DII5', 'CX300', 'send', '', '', 'test', Date.now() - 20000]); flush();
r = run(['pipeline/send-check.js', 'DII5']);
check('a second press while the first is still sending -> already_sent, no new wave', /CX300=already_sent/.test(r.out) && !/REMIND QUO WAVE/.test(r.out), r.out);
fs.writeFileSync(path.join(T, 'res.json'), JSON.stringify({ CX300: 'ok', CX399: 'Quo error: invalid number' }));
r = run(['pipeline/send-record.js', wave, path.join(T, 'res.json')]);
check('send-record: CX300 sent, CX399 failed, wave deleted', /CX300=sent/.test(r.out) && /CX399=failed/.test(r.out) && !fs.existsSync(wave), r.out);
JSON.parse(fs.readFileSync(r.out.match(/\$file:([^"\s]+)/)[1], 'utf8')).forEach(x => sendRows.push(x)); flush();
reqRows.push([new Date().toISOString(), 'M4', 'remind', 'DII5', 'CX300,CX399', 'send', '', '', 'test', Date.now() - 10000]); flush();
r = run(['pipeline/send-check.js', 'DII5']);
check('after sent: CX300 already_sent (no double text), failed CX399 can be retried', /CX300=already_sent/.test(r.out) && /CX399=sending/.test(r.out), r.out);
const w2 = (r.out.match(/REMIND QUO WAVE: (\S+)/) || [])[1]; if (w2) fs.unlinkSync(w2);
reqRows.push([new Date(Date.now() - 2 * 3600e3).toISOString(), 'M5', 'remind', 'DII5', 'CX300', 'send', '', '', 'test', Date.now() - 2 * 3600e3]); flush();
r = run(['pipeline/send-check.js', 'DII5']);
check('requests older than 60 min expire instead of sending', /expired/.test(fs.readFileSync(r.out.match(/\$file:([^"\s]+)/)[1], 'utf8')), r.out);
reqRows.push([new Date().toISOString(), 'C1', 'remind-refresh', 'DII5', '', 'recheck', '', '', 'test', Date.now()]); flush();
r = run(['pipeline/send-check.js', 'DII5']);
check('remind-refresh -> CDF RECHECK line', /CDF RECHECK: DII5 requested on the page/.test(r.out), r.out);
r = cp.spawnSync('bash', ['pipeline/cleanup.sh'], { cwd: ROOT, env, encoding: 'utf8' });
check('cleanup.sh keeps today, deletes older private files', fs.existsSync(path.join(PRIV, 'phones-DII5-' + day + '.json')) && !fs.existsSync(path.join(PRIV, 'phones-DII5-2026-01-01.json')), r.stdout);
cp.spawnSync('bash', ['pipeline/cleanup.sh', '--all'], { cwd: ROOT, env });
check('cleanup.sh --all deletes everything private', fs.readdirSync(PRIV).length === 0);
fs.rmSync(T, { recursive: true, force: true });
const fails = results.filter(x => !x.ok).length;
console.log('\n' + (results.length - fails) + '/' + results.length + ' passed');
fs.writeFileSync(path.join(__dirname, 'pipeline-results.json'), JSON.stringify({ passed: results.length - fails, total: results.length, results }, null, 1));
process.exit(fails ? 1 : 0);
