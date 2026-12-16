'use strict';
process.env.EFF_NO_VERIFY = '1';   // these tests record posted without Discord; verification is tested in watchdog.test.js
// Re-match of opt-ins against the live routes, ONCE per station per day before the first text wave (Clifford, Dec 13 2026).
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const E = require('../src/efficiency.js'), RM = require('../src/rematch.js');
const EFF = path.join(__dirname, '..', 'scripts', 'eff.js');

const R = (code, driver, tids, extra) => Object.assign({ code, routeId: '18244900-' + code.slice(2), driver, transporterIds: tids, addon: false, routedMin: 480, live: { done: 10, total: 100, behindMin: 5, finished: false, notStarted: false } }, extra || {});
const EN = (reactor, driver, code, tid) => ({ reactor, driver, code, routeId: '18244900-' + code.slice(2), transporterId: tid, matchedBy: 'full name' });
const run = (input) => RM.rematch(input, { matchReactors: E.matchReactors, aliases: {}, otherNames: {} });
const ev = (r, type) => r.events.filter(e => e.type === type);

test('swap: no longer on the original route, on exactly one other standard route -> switched to it', () => {
  const r = run({ enrolled: [EN('Davontae Grace', 'Davontae Grace', 'CX285', 'T1')], reactors: [{ display: 'Vontae', nickname: 'Davontae Grace' }],
    routes: [R('CX285', 'Sam Other', ['T9']), R('CX309', 'Davontae Grace', ['T1'])] });
  assert.strictEqual(r.enrolled.length, 1);
  assert.strictEqual(r.enrolled[0].code, 'CX309'); assert.strictEqual(r.enrolled[0].prevCode, 'CX285'); assert.strictEqual(r.enrolled[0].routeId, '18244900-309');
  assert.strictEqual(ev(r, 'swap').length, 1); assert.strictEqual(ev(r, 'swap')[0].from, 'CX285'); assert.strictEqual(ev(r, 'swap')[0].to, 'CX309');
  assert.ok(r.changed);
});

test('swap also when the original route now has nobody on it', () => {
  const r = run({ enrolled: [EN('Ann Lee', 'Ann Lee', 'CX1', 'T1')], reactors: [{ display: 'Ann Lee' }], routes: [R('CX1', null, []), R('CX2', 'Ann Lee', ['T1'])] });
  assert.strictEqual(r.enrolled[0].code, 'CX2'); assert.match(ev(r, 'swap')[0].why, /no driver now/);
});

test('rescue: still on the original route and ALSO on another route -> stays on the original, nothing switched', () => {
  const r = run({ enrolled: [EN('Toney Randle', 'Toney Randle', 'CX347', 'T1')], reactors: [{ display: 'Toney Randle' }],
    routes: [R('CX347', 'Toney Randle', ['T1']), R('CX348', 'Toney Randle + Sidney Forester III', ['T1', 'T2'])] });
  assert.strictEqual(r.enrolled[0].code, 'CX347'); assert.strictEqual(r.enrolled[0].prevCode, undefined);
  assert.strictEqual(ev(r, 'rescue').length, 1); assert.deepStrictEqual(ev(r, 'rescue')[0].also, ['CX348']); assert.strictEqual(ev(r, 'swap').length, 0); assert.ok(!r.changed);
});

test('rescue on a short-lived add-on route (SV/SA/AT) is never a swap target', () => {
  const r = run({ enrolled: [EN('Oceana Breden', 'Oceana Breden', 'CX326', 'T1')], reactors: [{ display: 'Oceana Breden' }],
    routes: [R('CX326', 'Oceana Breden', ['T1']), R('SV7', 'Oceana Breden', ['T1'], { addon: true })] });
  assert.strictEqual(r.enrolled[0].code, 'CX326'); assert.strictEqual(ev(r, 'rescue').length, 1);
  // original route lost AND only an add-on route left: not switched
  const r2 = run({ enrolled: [EN('Oceana Breden', 'Oceana Breden', 'CX326', 'T1')], reactors: [{ display: 'Oceana Breden' }],
    routes: [R('CX326', 'Joe Fisher', ['T2']), R('SV7', 'Oceana Breden', ['T1'], { addon: true })] });
  assert.strictEqual(r2.enrolled[0].code, 'CX326'); assert.strictEqual(ev(r2, 'swap').length, 0); assert.strictEqual(ev(r2, 'no-route').length, 1);
});

test('a finished original route that the driver is still on is left alone (no switch even though they help elsewhere)', () => {
  const fin = R('CX1', 'Pat Kim', ['T1']); fin.live.finished = true;
  const r = run({ enrolled: [EN('Pat Kim', 'Pat Kim', 'CX1', 'T1')], reactors: [{ display: 'Pat Kim' }], routes: [fin, R('CX2', 'Lou Roe + Pat Kim', ['T2', 'T1'])] });
  assert.strictEqual(r.enrolled[0].code, 'CX1'); assert.strictEqual(ev(r, 'rescue').length, 1);
});

test('ambiguous: not on the original route and on two standard routes -> kept as is but flagged to be skipped with a NOTE', () => {
  const r = run({ enrolled: [EN('Ann Lee', 'Ann Lee', 'CX1', 'T1')], reactors: [{ display: 'Ann Lee' }],
    routes: [R('CX1', 'Bo Day', ['T9']), R('CX2', 'Ann Lee', ['T1']), R('CX3', 'Ann Lee + Cy Poe', ['T1', 'T3'])] });
  assert.strictEqual(r.enrolled[0].code, 'CX1'); assert.match(r.enrolled[0].rematchSkip, /no clear swap/); assert.strictEqual(ev(r, 'ambiguous').length, 1);
});

test('original route missing from the data while the driver is on another route -> not switched, flagged', () => {
  const r = run({ enrolled: [EN('Ann Lee', 'Ann Lee', 'CX1', 'T1')], reactors: [{ display: 'Ann Lee' }], routes: [R('CX2', 'Ann Lee', ['T1'])] });
  assert.strictEqual(r.enrolled[0].code, 'CX1'); assert.match(r.enrolled[0].rematchSkip, /not in the on-road data/);
});

test('driver on no route at all: left enrolled, event no-route (textwave reports "no longer on this route")', () => {
  const r = run({ enrolled: [EN('Ann Lee', 'Ann Lee', 'CX1', 'T1')], reactors: [{ display: 'Ann Lee' }], routes: [R('CX1', 'Bo Day', ['T9'])] });
  assert.strictEqual(r.enrolled[0].code, 'CX1'); assert.strictEqual(ev(r, 'no-route').length, 1); assert.ok(!r.changed);
});

test('late assignment: a reactor who was on no route this morning is enrolled on the route they have now (also on a multi-driver route)', () => {
  const r = run({ enrolled: [], reactors: [{ display: 'Treeckofy', nickname: 'Jacob Borkholder', username: 'treeckofy' }, { display: 'Kaleb1225', nickname: 'Kaleb McDonald' }, { display: 'Gus', nickname: 'Gus Unknown' }],
    routes: [R('CX302', 'Jacob Borkholder', ['T1']), R('CX332', 'Ann Lee + Kaleb McDonald', ['T2', 'T3'])] });
  assert.deepStrictEqual(r.enrolled.map(e => e.code + ':' + e.transporterId).sort(), ['CX302:T1', 'CX332:T3']);
  assert.ok(r.enrolled.every(e => /late assignment/.test(e.matchedBy) && e.rematchNote));
  assert.strictEqual(ev(r, 'enrolled').length, 2); assert.strictEqual(r.unmatched.length, 0);   // Gus Unknown resembles no driver on a route today: off-route, ignored silently (Clifford, Dec 13 2026)
});

test('late assignment on two routes: the pre-loadout snapshot decides which is their own; with no clear own route they are not enrolled', () => {
  const routes = [R('CX347', 'Toney Randle', ['T1']), R('CX348', 'Toney Randle + Sidney Forester III', ['T1', 'T2'])];
  let r = run({ enrolled: [], reactors: [{ display: 'Toney Randle' }], routes, preRoutes: [R('CX347', 'Toney Randle', ['T1'])] });
  assert.strictEqual(r.enrolled.length, 1); assert.strictEqual(r.enrolled[0].code, 'CX347');
  r = run({ enrolled: [], reactors: [{ display: 'Toney Randle' }], routes, preRoutes: [] });
  assert.strictEqual(r.enrolled.length, 0); assert.strictEqual(r.unmatched.length, 1); assert.match(r.unmatched[0].reason, /none is clearly their own/);
});

test('already enrolled reactors and drivers are never enrolled twice; their reactor never lands in unmatched', () => {
  const r = run({ enrolled: [EN('Ann Lee', 'Ann Lee', 'CX1', 'T1')], reactors: [{ display: 'Ann Lee' }, { display: 'Annie', nickname: 'Ann Lee' }], routes: [R('CX1', 'Ann Lee', ['T1'])] });
  assert.strictEqual(r.enrolled.length, 1); assert.strictEqual(r.unmatched.filter(u => /Ann Lee|Annie/.test(u.reactor)).length, 0);
});

test('swap target already holds another enrolled driver on the same route: both stay (different drivers), same driver twice is dropped', () => {
  const r = run({ enrolled: [EN('Ann Lee', 'Ann Lee', 'CX1', 'T1'), EN('Ann Lee 2', 'Ann Lee', 'CX2', 'T1')], reactors: [], routes: [R('CX1', 'Bo Day', ['T9']), R('CX2', 'Ann Lee', ['T1'])] });
  assert.strictEqual(r.enrolled.length, 1); assert.strictEqual(r.enrolled[0].code, 'CX2');
});

test('expandRoutes: multi-driver names split in transporter-id order; add-ons and misaligned names are left out', () => {
  const x = RM.expandRoutes([R('CX1', 'A One + B Two', ['T1', 'T2']), R('SV1', 'C Three', ['T3'], { addon: true }), R('CX2', 'D Four + E Five + F Six', ['T4', 'T5'])]);
  assert.deepStrictEqual(x.map(o => o.driver + ':' + o.transporterIds[0]), ['A One:T1', 'B Two:T2']);
});

// ---- eff.js textwave: the re-match runs ONCE per station per day ----
function sandbox() {
  const env = { EFF_STATE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'rms-')), EFF_OUT_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'rmo-')), EFF_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'rmd-')), EFF_CONFIG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'rmc-')), BRDZ_DISCORD_BOT_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'rmb-')), EFF_TEXTING: 'practice' };
  return env;
}
const NOW = '2026-12-13T15:30:00-05:00', DAY = '2026-12-13';
function snapFile(env, name, routes) { const f = path.join(env.EFF_DATA_DIR, name); fs.writeFileSync(f, JSON.stringify({ station: 'DII5', date: DAY, mode: 'live', status: 'ok', pulledAt: Date.parse('2026-12-13T15:24:00-05:00'), routes })); return f; }
const eff = (env, args) => cp.spawnSync('node', [EFF].concat(args, ['--now', NOW]), { env: Object.assign({}, process.env, env), encoding: 'utf8' });
const stateOf = env => JSON.parse(fs.readFileSync(path.join(env.EFF_STATE_DIR, DAY + '-DII5.json'), 'utf8'));
function seed(env, withEnrolledAt) {
  const s = { station: 'DII5', date: DAY, enrolled: [EN('Davontae Grace', 'Davontae Grace', 'CX285', 'T1')], unmatched: [], lateOptIns: [], texts: [], waves: [], leaderboards: [], failures: [], finalTexted: {} };
  if (withEnrolledAt) s.enrolledAt = '2026-12-13T17:12:00.000Z';
  fs.writeFileSync(path.join(env.EFF_STATE_DIR, DAY + '-DII5.json'), JSON.stringify(s));
  fs.writeFileSync(path.join(env.EFF_STATE_DIR, 'reactors-DII5-' + DAY + '.json'), JSON.stringify([{ display: 'Vontae', nickname: 'Davontae Grace', username: 'vonnie0710' }, { display: 'Treeckofy', nickname: 'Jacob Borkholder', username: 'treeckofy' }]));
}

test('textwave: re-match runs before the first wave (swap + late assignment), saves a marker, and never runs again that day', () => {
  const env = sandbox(); seed(env, true);
  const s1 = snapFile(env, 's1.json', [R('CX285', 'Sam Other', ['T9']), R('CX309', 'Davontae Grace', ['T1']), R('CX302', 'Jacob Borkholder', ['T7'])]);
  let r = eff(env, ['textwave', '--station', 'DII5', '--slot', '3:30p', '--snap', s1, '--practice']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /REMATCH \(once per day, before the first wave\)/); assert.match(r.stdout, /CX285 -> CX309/); assert.match(r.stdout, /enrolled on CX302/);
  let st = stateOf(env);
  assert.ok(st.rematch && st.rematch.ranAt); assert.strictEqual(st.rematch.enrolledBefore, 1); assert.strictEqual(st.rematch.enrolledAfter, 2);
  assert.deepStrictEqual(st.enrolled.map(e => e.code).sort(), ['CX302', 'CX309']);
  const wave = JSON.parse(fs.readFileSync(r.stdout.match(/saved: (\S+\.json)/)[1], 'utf8')); assert.ok(wave.rematch && wave.rematch.changed); assert.ok(!/\+1\d{10}|\d{10}/.test(JSON.stringify(wave.rematch)));
  // later wave: the data now shows ANOTHER swap, but assignments are final
  const s2 = snapFile(env, 's2.json', [R('CX285', 'Sam Other', ['T9']), R('CX309', 'Zed New', ['T5']), R('CX310', 'Davontae Grace', ['T1']), R('CX302', 'Jacob Borkholder', ['T7'])]);
  r = eff(env, ['textwave', '--station', 'DII5', '--slot', '4:30p', '--snap', s2, '--practice']);
  assert.strictEqual(r.status, 0, r.stderr); assert.doesNotMatch(r.stdout, /REMATCH/);
  st = stateOf(env); assert.deepStrictEqual(st.enrolled.map(e => e.code).sort(), ['CX302', 'CX309']); assert.strictEqual(st.rematch.ranAt, stateOf(env).rematch.ranAt);
  assert.match(r.stdout, /driver no longer on this route/);
});

test('textwave: no enrollment yet -> no re-match and no marker (it runs before the first wave after enrollment)', () => {
  const env = sandbox(); seed(env, false);
  const s1 = snapFile(env, 's1.json', [R('CX309', 'Davontae Grace', ['T1'])]);
  const r = eff(env, ['textwave', '--station', 'DII5', '--slot', '3:30p', '--snap', s1, '--practice']);
  assert.strictEqual(r.status, 0, r.stderr); assert.doesNotMatch(r.stdout, /REMATCH/); assert.ok(!stateOf(env).rematch);
});

test('textwave: ambiguous swap is skipped with the re-match reason; rescue keeps the original route', () => {
  const env = sandbox(); seed(env, true);
  const s1 = snapFile(env, 's1.json', [R('CX285', 'Sam Other', ['T9']), R('CX309', 'Davontae Grace', ['T1']), R('CX310', 'Davontae Grace', ['T1'])]);
  const r = eff(env, ['textwave', '--station', 'DII5', '--slot', '3:30p', '--snap', s1, '--practice']);
  assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stdout, /\[CX285\] skipped: no longer on CX285 but on 2 routes/);
  const env2 = sandbox(); seed(env2, true);
  const s2 = snapFile(env2, 's2.json', [R('CX285', 'Davontae Grace', ['T1']), R('CX309', 'Davontae Grace + Kim Lo', ['T1', 'T4'])]);
  const r2 = eff(env2, ['textwave', '--station', 'DII5', '--slot', '3:30p', '--snap', s2, '--practice']);
  assert.strictEqual(r2.status, 0, r2.stderr); assert.match(r2.stdout, /kept on CX285 \(also on CX309: rescue\)/); assert.strictEqual(stateOf(env2).enrolled[0].code, 'CX285');
});

test('rematch command: dry run saves nothing', () => {
  const env = sandbox(); seed(env, true);
  const s1 = snapFile(env, 's1.json', [R('CX285', 'Sam Other', ['T9']), R('CX309', 'Davontae Grace', ['T1'])]);
  const before = fs.readFileSync(path.join(env.EFF_STATE_DIR, DAY + '-DII5.json'), 'utf8');
  const r = eff(env, ['rematch', '--station', 'DII5', '--snap', s1]);
  assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stdout, /DRY RUN/); assert.match(r.stdout, /SWAP/);
  assert.strictEqual(fs.readFileSync(path.join(env.EFF_STATE_DIR, DAY + '-DII5.json'), 'utf8'), before);
});

// ---- off-route reactors (Clifford, Dec 13 2026): hearted but not working today -> ignored silently ----
test('off-route: a reactor whose name resembles no driver on any of today\'s routes is not reported as unmatched', () => {
  const r = run({ enrolled: [], reactors: [{ display: 'QuirkyRaccoon', nickname: 'Jason Gayosso', username: 'quirkyyraccoon' }, { display: 'Gus', nickname: 'Gus Unknown' }],
    routes: [R('CX1', 'Ann Lee', ['T1']), R('CX2', 'Bo Day', ['T2'])] });
  assert.strictEqual(r.unmatched.length, 0); assert.strictEqual(r.offRoute.length, 2);
  assert.strictEqual(r.events.filter(e => e.type === 'unmatched').length, 0);
});

test('actionable: an unmatched reactor who resembles a driver on a route today is still reported', () => {
  // "Luke" fits two drivers equally, so enrollment cannot match him, but he is on a route: keep him in the unmatched list
  const r = run({ enrolled: [], reactors: [{ display: 'Luke', nickname: 'Luke', username: 'luke1' }], routes: [R('CX1', 'Luke Calnan', ['T1']), R('CX2', 'Luke Wilson', ['T2'])] });
  assert.strictEqual(r.unmatched.length, 1); assert.strictEqual(r.offRoute.length, 0);
  assert.strictEqual(r.events.filter(e => e.type === 'unmatched').length, 1);
});

test('off-route check uses every driver seen today (dayNames), not only the current routes', () => {
  const reactors = [{ display: 'Cy Poe', nickname: 'Cy Poe' }];
  let r = run({ enrolled: [], reactors, routes: [R('CX1', 'Ann Lee', ['T1'])] });
  assert.strictEqual(r.unmatched.length, 0);                                   // not on any route now
  r = run({ enrolled: [], reactors, routes: [R('CX1', 'Ann Lee', ['T1'])], dayNames: ['Ann Lee', 'Cy Poe'] });
  assert.strictEqual(r.unmatched.length, 1);                                   // was on a route earlier today: still reported
});

test('resemblance is loose: nicknames, typos, handles and bare first names of drivers on routes count as on-route', () => {
  const names = ['Eduardo Ortiz Lopez', 'Jacob Williams', 'Katelynn Brooks'];
  assert.ok(RM.resemblesAnyDriver({ display: 'Eduard Ortiz' }, names, {}));
  assert.ok(RM.resemblesAnyDriver({ display: 'x', username: 'jacobwilliams22' }, names, {}));
  assert.ok(RM.resemblesAnyDriver({ display: 'Kat' }, names, {}));
  assert.ok(!RM.resemblesAnyDriver({ display: 'QuirkyRaccoon', nickname: 'Jason Gayosso', username: 'quirkyyraccoon' }, names, {}));
});

test('eod summary and enrollment on copies of today\'s data no longer list the off-route reactor', () => {
  const env = sandbox();
  const real = path.join(__dirname, '..', 'state');
  ['2026-12-13-DII5.json', 'reactors-DII5-2026-12-13.json'].forEach(f => { if (fs.existsSync(path.join(real, f))) fs.copyFileSync(path.join(real, f), path.join(env.EFF_STATE_DIR, f)); });
  if (!fs.existsSync(path.join(env.EFF_STATE_DIR, '2026-12-13-DII5.json'))) return;
  const st = JSON.parse(fs.readFileSync(path.join(env.EFF_STATE_DIR, '2026-12-13-DII5.json'), 'utf8'));
  st.unmatched = [{ reactor: 'Jason Gayosso / QuirkyRaccoon / quirkyyraccoon', reason: 'no confident unique match' }];
  fs.writeFileSync(path.join(env.EFF_STATE_DIR, '2026-12-13-DII5.json'), JSON.stringify(st));
  const r = eff(env, ['eod']);
  assert.strictEqual(r.status, 0, r.stderr); assert.doesNotMatch(r.stdout, /Gayosso|not matched/i);
});
