// Update-button watcher (pipeline/onroad-request-check.js): pre-loadout (mode=pre, Dec 13 2026) and on-the-road (mode=live) requests.
// EXAMPLE DATA ONLY. Runs the real script against CSV fixtures (LRTS_TEST_DIR), a fake clock (LRTS_FAKE_NOW) and a temp runs folder (LRTS_RUNS).
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const S = require('../pipeline/sheet-store.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra && !ok ? ' :: ' + extra : '')); }
const SCRIPT = path.join(__dirname, '../pipeline/onroad-request-check.js');
const et = (hhmm) => Date.parse('2026-12-14T' + hhmm + ':00-05:00');   // a Monday, ET
function run(opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lrts-rc-')), runs = path.join(dir, 'runs'); fs.mkdirSync(runs);
  const req = [S.REQ_HEAD.slice()], stat = [S.STATUS_HEAD.slice()], snap = [S.SNAP_HEAD.slice()];
  (opts.reqs || []).forEach(q => req.push(S.REQ_HEAD.map(h => ({ request_id: q.id, type: 'refresh', station: q.st || 'DII5', mode: q.mode, client_epoch: String(q.at), timestamp: '' })[h] || '')));
  (opts.stat || []).forEach(r => stat.push(r));
  (opts.snaps || []).forEach(x => snap.push(S.SNAP_HEAD.map(h => ({ station: x.st || 'DII5', date: '2026-12-14', mode: x.mode, pulledAt: new Date(x.at).toISOString(), status: 'ok', parts: '1', json1: '{}' })[h] || '')));
  fs.writeFileSync(path.join(dir, 'Requests.csv'), S.toCsv(req)); fs.writeFileSync(path.join(dir, 'RequestStatus.csv'), S.toCsv(stat)); fs.writeFileSync(path.join(dir, 'Snapshots.csv'), S.toCsv(snap));
  if (opts.lock) fs.writeFileSync(path.join(runs, 'LOCK.json'), JSON.stringify({ runId: 'x', startedAt: opts.now - 60000, job: 'morning-DII5', kind: 'discord' }));
  const r = cp.spawnSync('node', [SCRIPT], { env: Object.assign({}, process.env, { LRTS_TEST_DIR: dir, LRTS_FAKE_NOW: String(opts.now), LRTS_RUNS: runs }), encoding: 'utf8' });
  const vf = (r.stdout.match(/\$file:(\S+)"/) || [])[1]; const marks = vf && fs.existsSync(vf) ? JSON.parse(fs.readFileSync(vf, 'utf8')) : [];
  return { code: r.status, out: r.stdout + r.stderr, marks };
}
let r = run({ now: et('09:20'), reqs: [{ id: 'P1', mode: 'pre', at: et('09:18') }], snaps: [{ mode: 'pre', at: et('08:45') }] });
check('pre request 9:18 AM, map from 8:45 -> RUN-PRE with LRTS_MODE=pre, exit 0', r.code === 0 && /RESULT: RUN-PRE  LRTS_ONLY=DII5 LRTS_MODE=pre LRTS_MANUAL=1/.test(r.out) && !/RESULT: RUN  /.test(r.out), r.out);
check('pre request marked running', r.marks.some(m => m[0] === 'P1' && m[4] === 'running'), JSON.stringify(r.marks));
r = run({ now: et('09:20'), reqs: [{ id: 'P2', mode: 'pre', at: et('09:00') }], snaps: [{ mode: 'pre', at: et('09:10') }] });
check('pre request answered by a newer pre snapshot -> done, nothing to run', r.code === 2 && r.marks.some(m => m[0] === 'P2' && m[4] === 'done'), r.out);
r = run({ now: et('14:30'), reqs: [{ id: 'P3', mode: 'pre', at: et('14:29') }], snaps: [{ mode: 'pre', at: et('08:45') }] });
check('pre request after 2:00 PM -> rejected (outside pre-loadout Update hours)', r.code === 2 && r.marks.some(m => m[0] === 'P3' && m[4] === 'rejected' && /pre-loadout Update hours/.test(m[6])), r.out);
r = run({ now: et('08:20'), reqs: [{ id: 'P4', mode: 'pre', at: et('08:19') }], snaps: [] });
check('pre request before the first map -> rejected', r.code === 2 && r.marks.some(m => m[0] === 'P4' && m[4] === 'rejected' && /no pre-loadout map yet/.test(m[6])), r.out);
r = run({ now: et('09:20'), reqs: [{ id: 'P5', mode: 'pre', at: et('09:18') }], snaps: [{ mode: 'pre', at: et('09:12') }] });
check('pre request 6 min after a capture -> rejected (10-min gap)', r.code === 2 && r.marks.some(m => m[0] === 'P5' && m[4] === 'rejected' && /min before the request/.test(m[6])), r.out);
r = run({ now: et('09:20'), reqs: [{ id: 'P6', mode: 'pre', at: et('09:18') }], snaps: [{ mode: 'pre', at: et('08:45') }], lock: true });
check('pre request while the browser lock is held -> left for the next check', r.code === 2 && !r.marks.some(m => m[0] === 'P6') && /waits for the browser lock/.test(r.out), r.out);
r = run({ now: et('13:05'), reqs: [{ id: 'L1', mode: 'live', at: et('13:04') }], snaps: [{ mode: 'pre', at: et('08:45') }, { mode: 'live', at: et('12:20') }] });
check('live request (unchanged path): RESULT: RUN  LRTS_ONLY=DII5 LRTS_MANUAL=1 (+ LRTS_MODE=live)', r.code === 0 && /RESULT: RUN  LRTS_ONLY=DII5 LRTS_MANUAL=1 LRTS_MODE=live/.test(r.out) && !/RUN-PRE/.test(r.out), r.out);
r = run({ now: et('10:00'), reqs: [{ id: 'L2', mode: 'live', at: et('09:59') }], snaps: [{ mode: 'pre', at: et('08:45') }] });
check('live request in the morning -> rejected outside on-road hours (as before)', r.code === 2 && r.marks.some(m => m[0] === 'L2' && m[4] === 'rejected' && /on-road hours/.test(m[6])), r.out);
r = run({ now: et('13:05'), reqs: [{ id: 'P7', mode: 'pre', at: et('13:00') }, { id: 'L3', mode: 'live', at: et('13:01'), st: 'DII5' }], snaps: [{ mode: 'pre', at: et('08:45') }, { mode: 'live', at: et('12:20') }] });
check('pre + live requests in one check: both RESULT lines, pre first', r.code === 0 && r.out.indexOf('RESULT: RUN-PRE') >= 0 && r.out.indexOf('RESULT: RUN-PRE') < r.out.indexOf('RESULT: RUN  '), r.out);
const pass = results.filter(x => x.ok).length;
console.log('\n' + pass + '/' + results.length + ' passed');
fs.writeFileSync(path.join(__dirname, 'request-check-results.json'), JSON.stringify(results, null, 1));
process.exit(pass === results.length ? 0 : 1);
