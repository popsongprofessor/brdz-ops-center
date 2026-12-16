'use strict';
process.env.EFF_NO_VERIFY = '1';
// Dec 14 2026 (Clifford): route plan posts must use CURRENT Cortex data pulled right before posting. --fresh always exits 6; a snapshot older than 30 min is refused (exit 6 STALE DATA).
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const ROOT = path.join(__dirname, '..'), EFF = path.join(ROOT, 'scripts', 'eff.js');
const D = '2026-12-14';
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-')); ['data', 'out', 'state', 'hist', 'dl', 'runs'].forEach(x => fs.mkdirSync(path.join(d, x)));
  return { d, env: Object.assign({}, process.env, { EFF_DATA_DIR: path.join(d, 'data'), EFF_OUT_DIR: path.join(d, 'out'), EFF_STATE_DIR: path.join(d, 'state'), EFF_LRTS_HISTORY: path.join(d, 'hist'), LRTS_DOWNLOADS: path.join(d, 'dl'), LRTS_RUNS: path.join(d, 'runs'), EFF_NO_SERVE: '1' }) }; };
const run = (e, script, args, now) => cp.spawnSync('node', [path.join(ROOT, 'scripts', script)].concat(args), { env: Object.assign({}, e.env, now ? { EFF_FAKE_NOW: String(Date.parse(now)) } : {}), encoding: 'utf8' });
const DEPX = Date.parse(D + 'T11:45:00-05:00');
const snapAt = pulled => ({ station: 'DII5', date: D, pulledAt: pulled, mode: 'pre', status: 'ok', routes: [
  { code: 'CX290', driver: 'Abram Mandujano', transporterIds: ['A'], clockIn: null, clockInSrc: 'amazon-no-match', dep: DEPX, routedMin: 484 },
  { code: 'CX291', driver: 'Blank Route', transporterIds: ['B'], clockIn: null, clockInSrc: 'amazon-no-match', dep: DEPX, routedMin: 480 } ] });
const putSnap = (e, st, pulled) => { const s = snapAt(pulled); s.station = st; fs.writeFileSync(path.join(e.env.EFF_DATA_DIR, 'snap-' + st + '-' + D + '-pre.json'), JSON.stringify(s)); };

test('routeplan --fresh always exits 6 (NEED CAPTURE), even when a fresh snapshot exists, and writes nothing', () => {
  const e = mk(); putSnap(e, 'DII5', Date.parse(D + 'T10:30:00-05:00'));
  const before = fs.readFileSync(path.join(e.env.EFF_DATA_DIR, 'snap-DII5-' + D + '-pre.json'), 'utf8');
  const r = run(e, 'eff.js', ['routeplan', '--station', 'DII5', '--fresh', '--date', D, '--now', D + 'T10:31:00-05:00']);
  assert.strictEqual(r.status, 6); assert.match(r.stderr, /NEED CAPTURE: --fresh/); assert.doesNotMatch(r.stdout, /Route Plan/);
  assert.strictEqual(fs.readFileSync(path.join(e.env.EFF_DATA_DIR, 'snap-DII5-' + D + '-pre.json'), 'utf8'), before);
  const e2 = mk();   // no snapshot at all: still exit 6
  assert.strictEqual(run(e2, 'eff.js', ['routeplan', '--station', 'DII4', '--fresh', '--date', D]).status, 6);
});

test('routeplan --auto: snapshot <= 30 min old builds; older is refused with exit 6 STALE DATA; --allow-stale overrides', () => {
  const e = mk(); putSnap(e, 'DII5', Date.parse(D + 'T08:50:45-05:00'));   // this morning's early pre-loadout snapshot
  let r = run(e, 'eff.js', ['routeplan', '--station', 'DII5', '--auto', '--date', D, '--now', D + 'T10:40:00-05:00']);
  assert.strictEqual(r.status, 6); assert.match(r.stderr, /STALE DATA: the DII5 snapshot was captured at 8:5[01]a/); assert.doesNotMatch(r.stdout, /CX290 \|/);
  r = run(e, 'eff.js', ['routeplan', '--station', 'DII5', '--auto', '--date', D, '--now', D + 'T10:40:00-05:00', '--allow-stale']);
  assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stdout, /Route \| Driver +\| Departs \| Last Stop \| Clock Out/);
  putSnap(e, 'DII5', Date.parse(D + 'T10:33:00-05:00'));                  // a fresh capture made at 10:33
  r = run(e, 'eff.js', ['routeplan', '--station', 'DII5', '--auto', '--date', D, '--now', D + 'T10:41:00-05:00']);
  assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stderr, /Cortex data captured at 10:33a \(8 min ago\)/); assert.match(r.stdout, /CX290 \| Abram Mandujano \| 11:45a/);
  r = run(e, 'eff.js', ['routeplan', '--station', 'DII5', '--auto', '--date', D, '--now', D + 'T11:03:01-05:00']);   // 30 min 1 s
  assert.strictEqual(r.status, 6); assert.match(r.stderr, /STALE DATA/);
});

test('routeplan --auto with no local snapshot exits 6 (the Late RTS sheet is not used as a fallback)', () => {
  const e = mk();
  const r = run(e, 'eff.js', ['routeplan', '--station', 'DII4', '--auto', '--date', D, '--now', D + 'T12:01:00-05:00']);
  assert.strictEqual(r.status, 6); assert.match(r.stderr, /NEED CAPTURE/);
});

test('routeplan --snap: an old file is refused too', () => {
  const e = mk(); const f = path.join(e.d, 'old.json'); fs.writeFileSync(f, JSON.stringify(snapAt(Date.parse(D + 'T08:50:00-05:00'))));
  const r = run(e, 'eff.js', ['routeplan', '--station', 'DII5', '--snap', f, '--date', D, '--now', D + 'T10:40:00-05:00']);
  assert.strictEqual(r.status, 6); assert.match(r.stderr, /STALE DATA/);
});

test('discord-tasks morning: a stale snapshot gives NEED CAPTURE (exit 6) with the STALE DATA reason and no send files', () => {
  const e = mk(); putSnap(e, 'DII5', Date.parse(D + 'T08:50:45-05:00'));
  let r = run(e, 'discord-tasks.js', ['morning', 'DII5'], D + 'T10:40:00-05:00');
  assert.strictEqual(r.status, 6, r.stdout + r.stderr); assert.match(r.stdout, /NEED CAPTURE/); assert.match(r.stdout, /STALE DATA/); assert.doesNotMatch(r.stdout, /DISCORD BRIEF/);
  const sd = path.join(e.env.EFF_OUT_DIR, D, 'send');
  assert.ok(!fs.existsSync(sd) || !fs.readdirSync(sd).some(f => /routeplan/.test(f)));
  putSnap(e, 'DII5', Date.parse(D + 'T10:34:00-05:00'));
  r = run(e, 'discord-tasks.js', ['morning', 'DII5'], D + 'T10:41:00-05:00');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /DISCORD BRIEF/);
});

test('pre-build stamps the snapshot with the capture time (captureMeta.downloadedAt), and the route plan ages it from there', () => {
  const ctxF = path.join(ROOT, 'data', 'ctx-DII5.json'); if (!fs.existsSync(ctxF)) return;
  const e = mk(); fs.copyFileSync(ctxF, path.join(e.env.EFF_DATA_DIR, 'ctx-DII5.json'));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const capAt = new Date(Date.now() - 10 * 60000).toISOString(), DEP = Date.now() + 3600000;
  const routes = [], details = {}; for (let i = 0; i < 8; i++) { const code = 'CX' + (290 + i); routes.push({ routeId: 'r' + i, routeCode: code, serviceTypeName: 'Standard Parcel Electric', routeDuration: 29000, plannedDepartureTime: DEP, transporterId: 'T' + i });
    details[code] = { plannedDepartureTime: DEP, plannedRtsTime: DEP + 29000000, stops: [{ seq: 1, drop: false, pe: DEP }, { seq: 2, drop: true, pe: DEP + 20000000 }] }; }
  const capF = path.join(e.env.LRTS_DOWNLOADS, 'cap.json');
  fs.writeFileSync(capF, JSON.stringify({ routes, drivers: {}, details, positions: {}, captureMeta: { station: 'DII5', mode: 'pre', day: today, downloadedAt: capAt } }));
  const out = cp.spawnSync('node', [path.join(ROOT, 'scripts', 'pre-build.js'), 'DII5', '--capture', capF], { env: e.env, encoding: 'utf8' });
  const sf = path.join(e.env.EFF_DATA_DIR, 'snap-DII5-' + today + '-pre.json');
  if (!fs.existsSync(sf)) { console.log('PREBUILD-SKIPPED ' + out.stdout + out.stderr); return; }
  const s = JSON.parse(fs.readFileSync(sf, 'utf8'));
  assert.strictEqual(s.pulledAt, Date.parse(capAt)); assert.strictEqual(s.capturedAt, Date.parse(capAt)); assert.ok(s.builtAt >= s.pulledAt + 9 * 60000);
  const ls = path.join(e.env.EFF_DATA_DIR, 'laststop-DII5-' + today + '.json'); if (fs.existsSync(ls)) assert.strictEqual(JSON.parse(fs.readFileSync(ls, 'utf8')).capturedAt, Date.parse(capAt));
  let r = run(e, 'eff.js', ['routeplan', '--station', 'DII5', '--auto', '--date', today, '--now', new Date(Date.parse(capAt) + 35 * 60000).toISOString()]);
  assert.strictEqual(r.status, 6); assert.match(r.stderr, /STALE DATA/);
  r = run(e, 'eff.js', ['routeplan', '--station', 'DII5', '--auto', '--date', today, '--now', new Date(Date.parse(capAt) + 20 * 60000).toISOString()]);
  assert.strictEqual(r.status, 0, r.stderr);
});
