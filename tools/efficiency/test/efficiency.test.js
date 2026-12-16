'use strict';
process.env.EFF_NO_VERIFY = '1';   // these tests record posted without Discord; verification is tested in watchdog.test.js
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const E = require('../src/efficiency.js');
const ET = 'America/New_York', CT = 'America/Chicago';
const at = (s) => Date.parse(s);
const DAY = '2026-12-07';

function liveRoute(over) {
  return Object.assign({ code: 'CX300', driver: 'Josiah Young', transporterIds: ['T1'], addon: false, blockHrs: 10,
    clockIn: at('2026-12-07T11:00:00-05:00'), clockInSrc: 'standup', projOut: at('2026-12-07T20:30:00-05:00'),
    live: { done: 80, total: 150, todayRatio: 0.88, behindMin: -31, projLast: at('2026-12-07T19:40:00-05:00'), lastAt: at('2026-12-07T14:10:00-05:00'), finished: false, notStarted: false, breakAdded: 0 } }, over || {});
}

test('time format matches Claude style (11:15a / 7:56p)', () => {
  assert.strictEqual(E.t(at('2026-12-07T11:15:00-05:00'), ET), '11:15a');
  assert.strictEqual(E.t(at('2026-12-07T19:56:00-05:00'), ET), '7:56p');
  assert.strictEqual(E.t(at('2026-12-07T19:56:00-05:00'), CT), '6:56p');
  assert.strictEqual(E.dayTitle(at('2026-12-08T09:51:00-05:00'), ET), 'Tuesday, Dec 8');
});

test('opt-in posts are Claude\'s exact text', () => {
  assert.strictEqual(E.optInPost('DII5'), "Do you want to track how closely your deliveries follow Amazon's plan? React to this post with a red heart emoji by 11:15am, and you'll get texts sent to your work phone. Remember that the texts don't take your paid breaks into account.");
  assert.ok(E.optInPost('DII4').includes('by 12:00pm,'));
});

test('route plan from route-details uses Claude columns and rules', () => {
  const T = h => at('2026-12-07T' + h + ':00-05:00');
  const cap = { drivers: { A: 'Zed Last', B: 'Amy First', C: 'Moe Middle' },
    routes: [
      { routeCode: 'CX12', transporterIds: ['A'], plannedDepartureTime: T('11:40') },
      { routeCode: 'CX10', transporterIds: [], plannedDepartureTime: T('11:45') },
      { routeCode: 'CX11', transporterIds: ['B'], plannedDepartureTime: T('11:50') },
      { routeCode: 'TX5', transporterIds: ['C'], plannedDepartureTime: T('12:00') }],
    details: {
      CX11: { plannedDepartureTime: T('11:50'), plannedRtsTime: T('19:41'), stops: [
        { seq: 1, drop: false, ps: T('11:55'), pe: T('11:56') },            // not a DROP_OFF: ignored
        { seq: 2, drop: true, ps: T('12:30'), pe: T('12:32') },
        { seq: 3, drop: true, ps: T('18:50'), pe: T('19:05') },             // latest plannedEnd -> Last Del = its plannedStart 6:50p
        { seq: 4, drop: true, ps: T('18:58'), pe: T('19:00') }] } } };
  const r = E.routePlanPost({ station: 'DII5', dayMs: T('09:51'), details: cap });
  assert.strictEqual(r.messages[0], E.ROUTE_PLAN_INTRO + '\n**DII5 Route Plan – Monday, Dec 7** (Eastern time)');
  const tbl = r.messages[1];
  assert.match(tbl, /Route \| Driver +\| Departs \| 1st Stop \| Last Del \| RTS +\| Clock Out/);
  const lines = tbl.split('\n').filter(l => /^(CX|TX)/.test(l));
  assert.deepStrictEqual(lines.map(l => l.split(' ')[0]), ['CX11', 'TX5', 'CX12', 'CX10']);  // A-Z by driver, unassigned last
  assert.match(lines[0], /CX11 +\| Amy First +\| 11:50a +\| 12:30p +\| 6:50p +\| 7:41p \| 7:56p/);   // Clock Out = RTS + 15
});

test('route plan splits under 1,900 chars, repeats the header, labels parts', () => {
  const routes = [], details = {}, drivers = {};
  for (let i = 0; i < 90; i++) { drivers['T' + i] = 'Driver Number ' + i; routes.push({ routeCode: 'CX' + (100 + i), transporterIds: ['T' + i], plannedDepartureTime: at('2026-12-07T11:40:00-05:00') }); }
  const r = E.routePlanPost({ station: 'DII5', dayMs: at('2026-12-07T09:51:00-05:00'), details: { routes, drivers, details: { CX100: { stops: [] } } } });
  const parts = r.messages.slice(1);
  assert.ok(parts.length > 1);
  parts.forEach((m, i) => { assert.ok(m.length < 1900, 'part ' + i + ' is ' + m.length); assert.ok(m.startsWith('(' + (i + 1) + '/' + parts.length + ')\n```\nRoute |')); });
  assert.strictEqual(parts.join('\n').split('\n').filter(l => /^CX/.test(l)).length, 90);
});

test('DII4 keeps one route per driver (most DROP_OFF stops)', () => {
  const rows = [{ code: 'CX1', tids: ['A'], drops: 90, driver: 'A' }, { code: 'CX2', tids: ['A'], drops: 120, driver: 'A' }, { code: 'CX3', tids: ['B'], drops: 10, driver: 'B' }];
  assert.deepStrictEqual(E.onePerDriver(rows).map(r => r.code), ['CX2', 'CX3']);
});

test('enrollment: unique matches only, duplicate names and aliases handled', () => {
  const routes = [
    { code: 'CX308', driver: 'Brandon Johnson', transporterIds: ['B1'], routedMin: 460 },
    { code: 'CX350', driver: 'Brandon Johnson', transporterIds: ['B2'], routedMin: 515 },
    { code: 'CX325', driver: 'Jacob Borkholder', transporterIds: ['J1'], routedMin: 500 },
    { code: 'CX330', driver: 'Josiah Young', transporterIds: ['Y1'], routedMin: 480 },
    { code: 'CX331', driver: 'Josiah Young + Pat Helper', transporterIds: ['Y1', 'P1'], routedMin: 480 },
    { code: 'CX340', driver: 'Jaime Cerda', transporterIds: ['K1'], routedMin: 400 }];
  const r = E.matchReactors([{ display: 'Brandon Johnson' }, { display: 'Jake B' }, { display: 'Josiah Young' }, { display: 'K1NG SKITZO', username: 'k1ngskitzo' }, { display: 'Josiah' }],
    routes, { k1ngskitzo: 'Jaime Cerda' }, {});
  assert.deepStrictEqual(r.enrolled.map(e => e.code + ':' + e.matchedBy), ['CX325:nickname / last initial', 'CX330:full name', 'CX340:known alias']);
  assert.match(r.unmatched[0].reason, /matches 2 drivers/);
  assert.match(r.unmatched[1].reason, /already matched/);
});

test('progress text: Claude format with Late RTS figures, signed - BRDZ Robot', () => {
  const r = E.progressText(liveRoute(), 'DII5', at('2026-12-07T14:15:00-05:00'));
  assert.strictEqual(r.body, 'CX300 at 2:15p: 80/150 stops. ~31 min AHEAD plan. Last delivery ~7:40p. Clock-out ~8:30p vs 10-hr block end 9:00p = ~30 min EARLY.');
});

test('progress text edge cases', () => {
  const asOf = at('2026-12-07T14:15:00-05:00');
  const zero = E.progressText(liveRoute({ live: Object.assign(liveRoute().live, { behindMin: 0, todayRatio: null }) }), 'DII5', asOf).body;
  assert.match(zero, /stops\. Right on plan\. Last delivery/);          // no pace % when today's ratio is unknown
  const brk = liveRoute({ live: Object.assign(liveRoute().live, { breakAdded: 20 }), projOut: at('2026-12-07T21:20:00-05:00') });
  assert.match(E.progressText(brk, 'DII5', asOf).body, /Clock-out ~9:00p vs 10-hr block end 9:00p = right at block end/);   // Late RTS break minutes removed
  const over = liveRoute({ projOut: at('2026-12-07T21:25:00-05:00') });
  assert.match(E.progressText(over, 'DII5', asOf).body, /~25 min OVER/);
  const noCi = liveRoute({ clockIn: null });
  assert.doesNotMatch(E.progressText(noCi, 'DII5', asOf).body, /Clock-out/);
  const fin = liveRoute({ live: Object.assign(liveRoute().live, { done: 150, finished: true, lastAt: at('2026-12-07T19:12:00-05:00') }) });
  assert.strictEqual(E.progressText(fin, 'DII5', asOf).body, 'CX300: route complete at 7:12p, 150/150 stops. - BRDZ Robot');
  assert.ok(E.progressText(fin, 'DII5', asOf, true).skip);
  assert.ok(E.progressText(liveRoute({ live: Object.assign(liveRoute().live, { done: 0, notStarted: true }) }), 'DII5', asOf).skip);
  assert.match(E.progressText(liveRoute(), 'DII5', at('2026-12-07T22:01:00-05:00')).skip, /after 10:00pm/);
  assert.ok(!E.progressText(liveRoute(), 'DII4', at('2026-12-07T22:30:00-05:00')).skip);   // 9:30pm CT is still allowed
  const past = liveRoute({ live: Object.assign(liveRoute().live, { projLast: at('2026-12-07T14:05:00-05:00') }), projOut: at('2026-12-07T15:00:00-05:00') });
  assert.match(E.progressText(past, 'DII5', asOf).body, /Last delivery ~2:15p\. Clock-out ~3:10p/);   // never a past time for an open route
  assert.strictEqual(E.maskPhone('+1 (574) 555-0123'), '(***) ***-0123');
});

test('leaderboard: Claude format and skip rules', () => {
  const snap = { routes: [
    liveRoute({ code: 'CX311', driver: 'Josiah Young', live: Object.assign(liveRoute().live, { behindMin: -98 }) }),
    liveRoute({ code: 'CX285', driver: 'Dustin Cole', transporterIds: ['T2'], live: Object.assign(liveRoute().live, { behindMin: -9, finished: true }) }),
    liveRoute({ code: 'CX304', driver: 'Bryanna Cook', transporterIds: ['T3'], live: Object.assign(liveRoute().live, { behindMin: 0 }) }),
    liveRoute({ code: 'CX306', driver: 'Jacob Smith', transporterIds: ['T4'], live: Object.assign(liveRoute().live, { behindMin: 12 }) }),
    liveRoute({ code: 'CX297', driver: 'A + B', transporterIds: ['T5', 'T6'], live: Object.assign(liveRoute().live, { behindMin: -200 }) }),
    liveRoute({ code: 'TX71', driver: 'Trainee One', transporterIds: ['T7'], live: Object.assign(liveRoute().live, { behindMin: -300 }) }),
    liveRoute({ code: 'CX399', driver: 'Late Starter', transporterIds: ['T8'], live: Object.assign(liveRoute().live, { done: 0, notStarted: true }) })] };
  const r = E.leaderboardPost(snap, 'DII5', at('2026-12-07T18:15:00-05:00'));
  assert.strictEqual(r.message, ['DII5 top 5 fastest vs. Amazon\'s plan (as of 6:15p):', '1. Josiah Y (CX311) ~98 min ahead', '2. Dustin C (CX285) ~9 min ahead ✅ done',
    '3. Bryanna C (CX304) right on plan', '4. Jacob S (CX306) ~12 min behind', '~BRDZ Robot'].join('\n'));
  assert.deepStrictEqual(r.skipped, { excluded: ['TX71'], rescue: ['CX297'], noDeliveries: ['CX399'] });
  assert.doesNotMatch(E.leaderboardPost(snap, 'DII5', at('2026-12-07T18:15:00-05:00'), { withPace: true }).message, /Best pace|faster than plan|% /);   // pace % list dropped Dec 13 2026: withPace is ignored
});

test('end-of-day summary lists missing leaderboards and practice texts', () => {
  const s = E.eodSummary([{ station: 'DII5', date: DAY, routePlan: { status: 'posted', routes: 74, parts: 4 }, optIn: { status: 'posted' },
    enrolled: [{ code: 'CX330', driver: 'Josiah Young' }], unmatched: [], lateOptIns: [], texts: [{ status: 'practice' }, { status: 'practice' }], waves: [{}, {}],
    leaderboards: [{ slot: '3:15p', status: 'posted' }, { slot: '6:15p', status: 'browser busy' }], failures: [] }]);
  assert.match(s, /Progress texts: 0 sent to drivers, 2 practice texts to Clifford \(2 waves\)/);
  assert.match(s, /Leaderboards: 1 of 4 posted; not posted: 6:15p \(browser busy\), 9:15p, 10:30p/);
});

// ---------- real data (today's snapshots, if fetched into data/) ----------
const DATA = path.join(__dirname, '..', 'data');
const files = fs.existsSync(DATA) ? fs.readdirSync(DATA).filter(f => /^snap-DII[45]-.*\.json$/.test(f)) : [];
const bad = /undefined|NaN|null|Invalid/;
const phone = /\d{3}\D{0,2}\d{3}\D?\d{4}/;
files.filter(f => /-pre\.json$/.test(f)).forEach(f => test('real pre-loadout data: route plan ' + f, () => {
  const snap = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
  const r = E.routePlanPost({ station: snap.station, dayMs: snap.pulledAt, snap });
  r.messages.forEach(m => { assert.ok(m.length < 1900); assert.doesNotMatch(m, bad); assert.doesNotMatch(m, phone); });
  const n = r.messages.join('\n').split('\n').filter(l => /^[A-Z]{2}\d+ \|/.test(l)).length;
  assert.strictEqual(n, r.routes);
  assert.ok(n > 0 && n <= snap.routes.length);
}));
files.filter(f => /-live\.json$/.test(f)).forEach(f => test('real on-road data: leaderboard + texts ' + f, () => {
  const snap = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
  const lb = E.leaderboardPost(snap, snap.station, snap.pulledAt, { withPace: true });
  assert.doesNotMatch(lb.message, bad); assert.ok(lb.message.length < 1900);
  const deltas = lb.message.split('\n').slice(1, 6).map(l => { const m = l.match(/~(\d+) min (ahead|behind)/); return m ? (m[2] === 'ahead' ? +m[1] : -m[1]) : 0; });
  assert.deepStrictEqual(deltas, deltas.slice().sort((a, b) => b - a));
  snap.routes.forEach(o => { const r = E.progressText(o, snap.station, snap.pulledAt); if (r.body) { assert.doesNotMatch(r.body, bad); assert.doesNotMatch(r.body, phone); assert.ok(r.final ? r.body.endsWith('- BRDZ Robot') : r.body.length <= 150); } });
}));

test('CLI refuses stale on-road data', () => {
  const f = files.find(x => /-live\.json$/.test(x)); if (!f) return;
  const snap = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
  let code = 0;
  try { execFileSync('node', [path.join(__dirname, '..', 'scripts', 'eff.js'), 'leaderboard', '--station', snap.station, '--snap', path.join(DATA, f), '--now', String(snap.pulledAt + 3600000), '--date', snap.date], { stdio: 'pipe' }); }
  catch (e) { code = e.status; }
  assert.strictEqual(code, 5);
});

// ---------- Clifford, Dec 12 2026 (follow-up): '*' stand-ups, VTO footnote, Clock Out from Departs, sign-out name matching ----------
const SU = require('../src/standup-match.js');
const rowsOf = r => r.messages.join('\n').split('\n').filter(l => /^CX\d+ \|/.test(l)).map(l => l.split('|').map(c => c.trim()));
const sheet = lines => SU.parseSignoutRows([['', 'VAN #', 'DA NAME', 'STAND UP TIME', 'WAVE TIME/Q LANE']].concat(lines.map((l, i) => ['', String(i + 1)].concat(l))));

test('route plan: no Stand-up column (Dec 14 2026); Clock Out comes from Departs for every row', () => {
  const T = h => at('2026-12-12T' + h + ':00-05:00');
  const snap = { station: 'DII5', date: '2026-12-12', routes: [
    { code: 'CX350', driver: 'Matched Driver', transporterIds: ['A'], clockIn: T('11:20'), clockInSrc: 'standup', dep: T('11:25'), routedMin: 432 },
    { code: 'CX353', driver: 'Rejected Driver', transporterIds: ['B'], clockIn: T('11:10'), clockInSrc: 'amazon-bad-standup', sheetStandup: '11:40 AM', dep: T('11:25'), routedMin: 400, projOut: T('18:50') },
    { code: 'CX307', driver: 'Unmatched Driver', transporterIds: ['C'], clockIn: T('12:00'), clockInSrc: 'amazon-no-match', dep: T('12:15'), routedMin: 400, projOut: T('19:40') },
    { code: 'CX399', driver: null, transporterIds: [], clockIn: null, clockInSrc: 'unknown', dep: T('12:15'), routedMin: 400 },
    { code: 'CX398', driver: 'No Duration', transporterIds: ['D'], clockIn: null, clockInSrc: 'amazon-no-match', dep: T('12:15'), routedMin: null } ] };
  const r = E.routePlanPost({ station: 'DII5', dayMs: T('09:00'), snap });
  const row = c => rowsOf(r).find(l => l[0] === c);
  assert.deepStrictEqual(row('CX350').slice(2), ['11:25a', '', '6:52p']);   // 11:25 + 432 + 15 = 6:52p (FINAL Dec 13 rule: Cortex RTS + 15)
  assert.deepStrictEqual(row('CX353').slice(2), ['11:25a', '', '6:20p']);
  assert.deepStrictEqual(row('CX307').slice(2), ['12:15p', '', '7:10p']);
  assert.deepStrictEqual(row('CX399').slice(2), ['12:15p', '', '7:10p']);
  assert.deepStrictEqual(row('CX398').slice(2), ['12:15p', '', '—']);            // no routed duration -> no Clock Out
  assert.doesNotMatch(r.messages.join('\n'), /Stand-up|VTO|\* =|no stand-up time matched|Amazon plan used|11:10a|12:00p|11:20a|11:40a/);   // Dec 14 2026: no stand-up column, no footnote
  assert.match(r.messages[1], /Route \| Driver +\| Departs \| Last Stop \| Clock Out/);
  const sc = E.routePlanPost({ station: 'DII5', dayMs: T('09:00'), snap, withScorecard: true });
  assert.deepStrictEqual(rowsOf(sc).find(l => l[0] === 'CX307').slice(2), ['12:15p', '', '7:10p']);   // --scorecard no longer swaps in projOut
});

test('route plan: no stand-up footnote (DII4)', () => {
  const T = h => at('2026-12-12T' + h + ':00-05:00');
  const snap = { station: 'DII4', date: '2026-12-12', routes: [{ code: 'CX170', driver: 'Luz Rivera', transporterIds: ['A'], clockIn: at('2026-12-12T11:40:00-06:00'), clockInSrc: 'standup', dep: at('2026-12-12T12:40:00-06:00'), routedMin: 400 }] };
  const r = E.routePlanPost({ station: 'DII4', dayMs: T('11:00'), snap });
  assert.doesNotMatch(r.messages[0], /VTO|\n\* =|Stand-up/);
  assert.deepStrictEqual(rowsOf(r)[0].slice(2), ['12:40p', '', '7:35p']);   // Central time
});

test('planClockOut = Cortex planned RTS + 15 = Departs + routed + 15 (no paid breaks; Clifford FINAL rule, Dec 13 2026)', () => {
  const dep = at('2026-12-12T11:25:00-05:00');
  assert.strictEqual(E.planClockOut(dep, 463), dep + (463 + 15) * 60000);
  assert.strictEqual(E.CFG.PLAN_CLOCKOUT_RTS_MIN, 15);
  assert.strictEqual(E.CFG.PLAN_CLOCKOUT_LOADOUT_MIN, undefined);   // sheet-based loadout / buffer terms removed
  assert.strictEqual(E.CFG.PLAN_CLOCKOUT_SHEET_BUFFER_MIN, undefined);
  assert.strictEqual(E.planClockOut(dep, 463), dep + 478 * 60000);
  assert.strictEqual(E.planClockOut(null, 463), null);
  assert.strictEqual(E.planClockOut(dep, null), null);
  assert.strictEqual(E.STANDUP_FOOTNOTE, '* = check VTO channel for stand-up time');
});

test('sign-out parser keeps rows with a blank STAND UP TIME, skips placeholders and the second table', () => {
  const rows = SU.parseSignoutRows([['Z'], [], ['', 'VAN #', 'DA NAME', 'STAND UP TIME', 'WAVE TIME/Q LANE'],
    ['', '1', 'Anthony Williamson', '', '11:00 AM Z'], ['', '2', '', '', 'N/A'], ['', '3', 'Abraham Longoria', '', '11:00 AM Z'],
    ['', '17', 'EXTRA', '', 'N/A'], ['', '45', 'BAG????', '', 'LOW CHARGE'], ['', '55', 'Aaron Criddle/ Ramiro Robles', '11:20 AM', '11:45 AM Y'],
    ['"Saturday December 12, 2026"'], ['', 'DA NAME', '', 'IN', 'OUT', 'ROLE'], ['', 'Naomi Galicia', '', '10:50 AM', '1:30 PM', 'BUD']]);
  assert.deepStrictEqual(rows.map(r => [r.name, r.standup, r.blank]), [['Anthony Williamson', null, true], ['Abraham Longoria', null, true],
    ['Aaron Criddle', '11:20 AM', false], ['Ramiro Robles', '11:20 AM', false]]);
});

test('name matching: middle names, second surnames, nicknames, short forms, spelling, case', () => {
  const rows = sheet([['Angeli Rodriguez', '11:20 AM', ''], ['Miguel Alvara', '11:20 AM', ''], ['Giovanni Estrada', '10:50 AM', ''],
    ['Junior Flores', '11:20 AM', ''], ['Eduardo Lopez', '10:50 AM', ''], ['Dayton Quinn', '10:50 AM', ''], ['Kati Rivera', '11:20 AM', ''],
    ['Jon Wise', '11:40 AM', ''], ['Chris Wise', '11:20 AM', ''], ['Freddy Griffin', '10:50 AM', ''], ['Bree Clayton', '10:50 AM', ''],
    ['Kate Churchill', '11:20 AM', ''], ['Jeff Griggs', '11:40 AM', ''], ['Neveah Hiner', '11:40 AM', ''], ['  NAsh   Hunter ', '11:40 AM', '']]);
  const drivers = ['Angeli Mendoza Rodriguez', 'Miguel Alvara Ledesma', 'Giovanni Estrada Carlos', 'Junior Flores Romero', 'Eduardo Ortiz Lopez',
    'Dayton William Quinn', 'Katiushka Rivera Cruz', 'Jonathon Wise', 'Christopher Wise', 'Frederick Griffin III', 'Brianne Clayton',
    'Katelynn Churchill', 'Jeffery Griggs', 'Nevaeh Lanae Dawn Hiner', 'Nash Hunter'].map((n, i) => ({ key: 'k' + i, name: n }));
  const m = SU.matchStandups(drivers, rows);
  const got = drivers.map(d => m[d.key].status === 'matched' ? m[d.key].standup : m[d.key].status);
  assert.deepStrictEqual(got, ['11:20 AM', '11:20 AM', '10:50 AM', '11:20 AM', '10:50 AM', '10:50 AM', '11:20 AM', '11:40 AM', '11:20 AM',
    '10:50 AM', '10:50 AM', '11:20 AM', '11:40 AM', '11:40 AM', '11:40 AM']);
});

test('name matching: found with a blank STAND UP TIME -> blank (never the wave time); not on the sheet -> unmatched', () => {
  const rows = sheet([['Anthony Williamson', '', '11:00 AM Z'], ['Abraham Longoria', '', '11:00 AM Z']]);
  const m = SU.matchStandups([{ key: 'a', name: 'Anthony Williamson' }, { key: 'b', name: 'Abraham Longoria' }, { key: 'c', name: 'Hallie Trussell' }], rows);
  assert.strictEqual(m.a.status, 'blank'); assert.strictEqual(m.a.standup, null);
  assert.strictEqual(m.b.status, 'blank');
  assert.strictEqual(m.c.status, 'unmatched');
});

test('duplicate names: same stand-up on both rows -> both drivers get it; different stand-ups -> ambiguous (*), never guessed', () => {
  const same = sheet([['Brandon D Johnson Jr', '10:50 AM', ''], ['Brandon A Johnson Sr', '10:50 AM', '']]);
  let m = SU.matchStandups([{ key: 'CX297', name: 'Brandon Johnson' }, { key: 'CX301', name: 'Brandon Johnson' }], same);
  assert.deepStrictEqual([m.CX297.standup, m.CX301.standup], ['10:50 AM', '10:50 AM']);
  const diff = sheet([['Brandon Johnson Sr', '11:20 AM', ''], ['Brandon Johnson Jr', '11:40 AM', '']]);
  m = SU.matchStandups([{ key: 'CX297', name: 'Brandon Johnson' }, { key: 'CX301', name: 'Brandon Johnson' }], diff);
  assert.deepStrictEqual([m.CX297.status, m.CX301.status], ['ambiguous', 'ambiguous']);
  // one Cortex "Brandon Johnson" facing Sr/Jr rows with different times is ambiguous too
  m = SU.matchStandups([{ key: 'x', name: 'Brandon Johnson' }], diff);
  assert.strictEqual(m.x.status, 'ambiguous');
  // Cortex suffixes disambiguate: Jr takes Jr's row, Sr takes Sr's row
  m = SU.matchStandups([{ key: 'j', name: 'Brandon Johnson Jr' }, { key: 's', name: 'Brandon Johnson Sr' }], diff);
  assert.deepStrictEqual([m.j.standup, m.s.standup], ['11:40 AM', '11:20 AM']);
});

test('duplicate-name safety: a sheet row is not shared by two different drivers; exact match beats a looser one', () => {
  const rows = sheet([['Jon Wise', '11:40 AM', '']]);
  let m = SU.matchStandups([{ key: 'a', name: 'Jonathon Wise' }, { key: 'b', name: 'Jonathan Wise' }], rows);
  assert.notStrictEqual(m.a.status === 'matched' && m.b.status === 'matched', true);
  const rows2 = sheet([['Chris Wise', '11:20 AM', ''], ['Christopher Wise', '11:40 AM', '']]);
  m = SU.matchStandups([{ key: 'a', name: 'Christopher Wise' }], rows2);
  assert.strictEqual(m.a.standup, '11:40 AM');
  // first name only on the sheet is used only if unique
  m = SU.matchStandups([{ key: 'a', name: 'Maria Lopez' }, { key: 'b', name: 'Maria Garcia' }], sheet([['Maria', '10:50 AM', '']]));
  assert.deepStrictEqual([m.a.status, m.b.status], ['ambiguous', 'ambiguous']);
});

test('route plan ignores sign-out rows (Dec 14 2026: stand-up column removed)', () => {
  const T = h => at('2026-12-12T' + h + ':00-05:00');
  const snap = { station: 'DII5', date: '2026-12-12', routes: [
    { code: 'CX347', driver: 'Abraham Longoria', transporterIds: ['A'], clockIn: T('11:10'), clockInSrc: 'amazon-bad-standup', sheetStandup: '11:40 AM', dep: T('11:25'), routedMin: 463 },
    { code: 'CX307', driver: 'Angeli Mendoza Rodriguez', transporterIds: ['B'], clockIn: T('12:00'), clockInSrc: 'amazon-no-match', dep: T('12:15'), routedMin: 514 },
    { code: 'CX326', driver: 'Katiushka Rivera Cruz', transporterIds: ['C'], clockIn: T('11:55'), clockInSrc: 'amazon-no-match', dep: T('12:10'), routedMin: 506 } ] };
  const rows = sheet([['Abraham Longoria', '', '11:00 AM Z'], ['Angeli Rodriguez', '11:20 AM', ''], ['Kati Rivera', '11:20 AM', '']]);
  const r = E.routePlanPost({ station: 'DII5', dayMs: T('10:00'), snap, standups: { rows, date: '2026-12-12' } });
  const row = c => rowsOf(r).find(l => l[0] === c);
  // Dec 14 2026: sign-out rows passed in are ignored; no stand-up column at all
  assert.deepStrictEqual(row('CX347').slice(2), ['11:25a', '', '7:23p']);
  assert.deepStrictEqual(row('CX307').slice(2), ['12:15p', '', '9:04p']);
  assert.deepStrictEqual(row('CX326').slice(2), ['12:10p', '', '8:51p']);
  assert.doesNotMatch(r.messages.join('\n'), /Stand-up|VTO|11:20a/);
});

// ---- Dec 12 2026: opt-in enrollment uses the route plan's name-matching rules + server nicknames ----
const SN = require('../src/server-nicks.js');
const ROOTD = path.join(__dirname, '..');
const rt = (code, driver, tid) => ({ code, driver, transporterIds: [tid || code], routedMin: 480 });
const OTHER = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOTD, 'state', 'other-names.json'), 'utf8')); } catch (e) { return {}; } })();
const enrolledMap = r => Object.fromEntries(r.enrolled.map(e => [e.reactor, e.code]));

test('enrollment: Eduard Ortiz -> Eduardo Ortiz Lopez (double last name + Eduard/Eduardo spelling)', () => {
  const routes = [rt('CX336', 'Eduardo Ortiz Lopez'), rt('CX334', 'Luke Wilson'), rt('CX343', 'Luke Calnan')];
  const r = E.matchReactors([{ display: 'Eduard Ortiz', nickname: 'Eduard Ortiz', username: 'eduardortiz7311' }], routes, {}, OTHER);
  assert.deepStrictEqual(r.enrolled.map(e => e.code + ' ' + e.driver), ['CX336 Eduardo Ortiz Lopez']);
});

test('enrollment: Jeremy Feliciano -> Jeremy Feliciano Lopez (CX177), with or without a nickname field', () => {
  const routes = [rt('CX177', 'Jeremy Feliciano Lopez'), rt('CX182', 'Noah Schwanke'), rt('CX173', 'Joseph Williams')];
  for (const rx of [{ display: 'Jeremy Feliciano', username: 'saiyankicks' }, { display: 'Jeremy Feliciano', nickname: 'Jeremy Feliciano', username: 'saiyankicks' }]) {
    const r = E.matchReactors([rx], routes, {}, OTHER);
    assert.deepStrictEqual(r.enrolled.map(e => e.code), ['CX177']);
  }
});

test('enrollment: server nickname tells two Lukes apart; bare "Luke" stays ambiguous', () => {
  const routes = [rt('CX334', 'Luke Wilson'), rt('CX343', 'Luke Calnan')];
  let r = E.matchReactors([{ display: 'Luke', nickname: 'Luke Calnan', username: 'luke03187' }], routes, {}, OTHER);
  assert.deepStrictEqual(r.enrolled.map(e => e.code + ' ' + e.driver), ['CX343 Luke Calnan']);
  r = E.matchReactors([{ display: 'Luke', nickname: 'Luke', username: 'luke03187' }], routes, {}, OTHER);
  assert.strictEqual(r.enrolled.length, 0);
  assert.match(r.unmatched[0].reason, /could be 2 drivers \(CX334, CX343\)/);
  // member-list server nickname added as serverNick wins over a copied display name
  r = E.matchReactors([{ display: 'Luke', nickname: 'Luke', serverNick: 'Luke Wilson', username: 'x' }], routes, {}, OTHER);
  assert.deepStrictEqual(r.enrolled.map(e => e.code), ['CX334']);
  // both Lukes react with their nicknames: each gets his own route
  r = E.matchReactors([{ display: 'Luke', nickname: 'Luke Calnan', username: 'luke03187' }, { display: 'XigXags', nickname: 'Luke Wilson', username: 'xigxags' }], routes, {}, OTHER);
  assert.deepStrictEqual(r.enrolled.map(e => e.code).sort(), ['CX334', 'CX343']);
});

test('enrollment: nicknames, short forms, middle names, accents/apostrophes, last initials, Scorecard other names', () => {
  const routes = [rt('CX1', 'Michael Abarca'), rt('CX2', 'Sidney Forester III'), rt('CX3', 'Briana Greer'), rt('CX4', 'Angeli Mendoza Rodriguez'),
    rt('CX5', 'Trevor ODonnell'), rt('CX6', 'Carson Sult'), rt('CX7', 'José Núñez'), rt('CX8', 'Masha Nolte'), rt('CX9', 'Frederick Griffin III')];
  const reactors = [{ nickname: 'Mike Abarca' }, { nickname: 'Sid Forester' }, { nickname: 'Bri Greer' }, { nickname: 'Angeli Rodriguez' },
    { nickname: "Trevor O'Donnell" }, { nickname: 'Carson S' }, { nickname: 'Jose Nunez' }, { nickname: 'Maria Nolte' }, { nickname: 'Freddy Griffin' }];
  const r = E.matchReactors(reactors, routes, {}, OTHER);
  assert.deepStrictEqual(enrolledMap(r), { 'Mike Abarca': 'CX1', 'Sid Forester': 'CX2', 'Bri Greer': 'CX3', 'Angeli Rodriguez': 'CX4', "Trevor O'Donnell": 'CX5',
    'Carson S': 'CX6', 'Jose Nunez': 'CX7', 'Maria Nolte': 'CX8', 'Freddy Griffin': 'CX9' });
});

test('enrollment safety: duplicate driver names, two reactors on one driver, prefix look-alikes, Jr vs Sr', () => {
  // two drivers with the same name: a reactor with that name is ambiguous
  let r = E.matchReactors([{ nickname: 'Brandon Johnson' }], [rt('CX1', 'Brandon Johnson', 'B1'), rt('CX2', 'Brandon Johnson', 'B2')], {}, {});
  assert.strictEqual(r.enrolled.length, 0); assert.match(r.unmatched[0].reason, /2 drivers/);
  // bare "Bryanna" is not Bryan (prefix look-alike), it is Bryanna Christopher
  r = E.matchReactors([{ display: 'Bryanna', nickname: 'Bryanna' }], [rt('CX348', 'Bryanna Christopher'), rt('CX349', 'Bryan Benitez')], {}, {});
  assert.deepStrictEqual(r.enrolled.map(e => e.code), ['CX348']);
  // the same reactor twice: the driver is enrolled once, the repeat is "already matched"
  r = E.matchReactors([{ nickname: 'Josiah Young' }, { nickname: 'Josiah Young' }, { display: 'Josiah' }], [rt('CX3', 'Josiah Young')], {}, {});
  assert.strictEqual(r.enrolled.length, 1); assert.strictEqual(r.unmatched.length, 2);
  r.unmatched.forEach(u => assert.match(u.reason, /already matched/));
  // two different reactors claiming one driver equally: neither is enrolled
  r = E.matchReactors([{ nickname: 'Mike Abarca', username: 'a' }, { nickname: 'Michael Abarca', username: 'b' }], [rt('CX1', 'Michael Abarca')], {}, {});
  assert.deepStrictEqual(r.enrolled.map(e => e.reactor), ['Michael Abarca']);   // the exact full name beats the nickname form
  // two different reactors with the same equal claim on one driver: neither is enrolled
  r = E.matchReactors([{ nickname: 'Mike Abarca', username: 'a' }, { nickname: 'Mikey Abarca', username: 'b' }], [rt('CX1', 'Michael Abarca')], {}, {});
  assert.strictEqual(r.enrolled.length, 0); assert.strictEqual(r.unmatched.length, 2);
  // Jr vs Sr are different people
  r = E.matchReactors([{ nickname: 'Rodney Mitchell Sr' }], [rt('CX1', 'Rodney Mitchell Jr')], {}, {});
  assert.strictEqual(r.enrolled.length, 0);
  // a driver on a route is never given to two reactors, and no reactor gets two routes
  r = E.matchReactors([{ nickname: 'Luke Calnan' }, { nickname: 'Luke Wilson' }, { nickname: 'Luke' }], [rt('CX334', 'Luke Wilson'), rt('CX343', 'Luke Calnan')], {}, {});
  assert.strictEqual(r.enrolled.length, 2); assert.strictEqual(new Set(r.enrolled.map(e => e.transporterId)).size, 2);
});

test('server nicknames: filled from the BRDZ Robot member list by exact username only', () => {
  const members = [{ nick: 'Luke Calnan', global_name: 'Luke', username: 'luke03187' }, { nick: 'Luke Wilson', global_name: 'XigXags', username: 'xigxags' },
    { nick: null, global_name: 'No Nick', username: 'nonick' }];
  const r = SN.fillServerNicks([{ display: 'Luke', nickname: 'Luke', username: 'luke03187' }, { display: 'Jeremy Feliciano', username: 'saiyankicks' },
    { display: 'No Nick', nickname: 'No Nick', username: 'nonick' }, { display: 'Luke' }], 'DII5', { members });
  assert.strictEqual(r.reactors[0].nickname, 'Luke Calnan');
  assert.strictEqual(r.reactors[1].nickname, undefined);          // username not in this server's list: unchanged
  assert.strictEqual(r.reactors[2].nickname, 'No Nick');
  assert.strictEqual(r.reactors[3].nickname, undefined);          // no username: never matched by name
  assert.deepStrictEqual(r.filled.map(f => f.username), ['luke03187']);
  const none = SN.fillServerNicks([{ display: 'Luke', username: 'luke03187' }], 'DII5', { dir: '/nonexistent' });
  assert.strictEqual(none.missing, true);
});

[['11', 'DII5', 16, 18], ['11', 'DII4', 2, 4], ['12', 'DII5', 11, 13], ['12', 'DII4', 1, 2]].forEach(([d, st, before, after]) => {
  const rf = path.join(ROOTD, 'state', 'reactors-' + st + '-2026-12-' + d + '.json'), sf = path.join(ROOTD, 'data', 'snap-' + st + '-2026-12-' + d + '-pre.json');
  if (!fs.existsSync(rf) || !fs.existsSync(sf)) return;
  test('real data Dec ' + d + ' ' + st + ': enrollment ' + before + ' -> ' + after + ' with server nicknames', () => {
    const rx = JSON.parse(fs.readFileSync(rf, 'utf8')).filter(x => !x.late), routes = JSON.parse(fs.readFileSync(sf, 'utf8')).routes || [];
    const sn = SN.fillServerNicks(rx, st);
    const r = E.matchReactors(sn.missing ? rx : sn.reactors, routes, {}, OTHER);
    assert.strictEqual(r.enrolled.length, after);
    assert.strictEqual(new Set(r.enrolled.map(e => e.transporterId)).size, r.enrolled.length);   // no driver enrolled twice
    const codes = r.enrolled.map(e => e.code);
    if (st === 'DII5') assert.ok(r.enrolled.some(e => e.driver === 'Eduardo Ortiz Lopez'));
    if (st === 'DII4') assert.ok(r.enrolled.some(e => e.code === (d === '11' ? 'CX176' : 'CX177') && e.driver === 'Jeremy Feliciano Lopez'));
    if (st === 'DII5' && d === '12' && !sn.missing) assert.ok(r.enrolled.some(e => e.code === 'CX343' && e.driver === 'Luke Calnan'));
    assert.ok(codes.length >= before);
  });
});

test('enrollment: a one-word username is never read as a bare first name (Brandon Burtsfield is not Brandon Ramos)', () => {
  let r = E.matchReactors([{ display: 'Brandon Burtsfield', username: 'brandonburtsfield' }], [rt('CX332', 'Brandon Ramos')], {}, OTHER);
  assert.strictEqual(r.enrolled.length, 0);
  // a username that is first + last run together can still match that exact driver
  r = E.matchReactors([{ display: 'Matthewcollett30', username: 'matthewcollett30' }], [rt('CX362', 'Matthew Collett'), rt('CX1', 'Matthew Warlin')], {}, OTHER);
  assert.deepStrictEqual(r.enrolled.map(e => e.code), ['CX362']);
});

// ---- Dec 13 2026 (Clifford): route plan adds "Last Stop" = Cortex planned completion of the last delivery stop ----
test('route plan: Last Stop column after Departs, from Cortex planned stop ends; blank when unknown; never Departs + routed', () => {
  const T = h => at('2026-12-12T' + h + ':00-05:00');
  const snap = { station: 'DII5', date: '2026-12-12', routes: [
    { code: 'CX350', driver: 'Ann One', transporterIds: ['A'], clockIn: T('11:20'), clockInSrc: 'standup', dep: T('11:25'), routedMin: 432 },
    { code: 'CX307', driver: 'Bob Two', transporterIds: ['B'], clockIn: null, clockInSrc: 'amazon-no-match', dep: T('12:15'), routedMin: 400 },
    { code: 'CX360', driver: 'Cy Three', transporterIds: ['C'], clockIn: null, clockInSrc: 'amazon-no-match', dep: T('12:15'), routedMin: 400, plannedLastStop: T('18:05') } ] };
  const details = {
    CX350: { plannedRtsTime: T('11:25') + 432 * 60000, stops: [
      { seq: 1, drop: false, pe: T('11:25') }, { seq: 2, drop: true, pe: T('17:40') }, { seq: 3, drop: true, pe: T('18:02') },
      { seq: 4, drop: false, pe: T('19:30') } ] },              // non-drop stops are ignored; latest delivery planned end = 6:02p
    CX307: { stops: [] } };                                     // no stop times -> blank
  const ls = E.lastStopsFromDetails(details);
  assert.deepStrictEqual(ls, { CX350: T('18:02') });
  const r = E.routePlanPost({ station: 'DII5', dayMs: T('09:00'), snap, lastStops: ls });
  assert.match(r.messages[1], /Route \| Driver +\| Departs \| Last Stop \| Clock Out/);
  assert.doesNotMatch(r.messages[1], /Stand-up/);
  const row = c => rowsOf(r).find(l => l[0] === c);
  assert.deepStrictEqual(row('CX350').slice(2), ['11:25a', '6:02p', '6:52p']);   // Clock Out 11:25 + 432 + 15 (FINAL Dec 13 rule)
  assert.deepStrictEqual(row('CX307').slice(2), ['12:15p', '', '7:10p']);             // unknown -> blank, not Departs + routed (6:55p)
  assert.deepStrictEqual(row('CX360').slice(2), ['12:15p', '6:05p', '7:10p']);        // snapshot plannedLastStop fallback
  assert.ok(r.notes.some(n => /Last Stop blank .* CX307/.test(n)));
  assert.doesNotMatch(r.messages[0], /VTO|Stand-up/);
  const none = E.routePlanPost({ station: 'DII5', dayMs: T('09:00'), snap });
  assert.deepStrictEqual(rowsOf(none).find(l => l[0] === 'CX350').slice(2), ['11:25a', '', '6:52p']);
  r.messages.forEach(m => assert.ok(m.length < 1900));
});

test('route plan: Last Stop uses the station time zone (DII4 Central)', () => {
  const snap = { station: 'DII4', date: '2026-12-12', routes: [{ code: 'CX170', driver: 'Luz Rivera', transporterIds: ['A'], clockIn: at('2026-12-12T11:40:00-06:00'), clockInSrc: 'standup', dep: at('2026-12-12T12:40:00-06:00'), routedMin: 400 }] };
  const r = E.routePlanPost({ station: 'DII4', dayMs: at('2026-12-12T11:00:00-06:00'), snap, lastStops: { CX170: at('2026-12-12T20:00:00-05:00') } });
  assert.deepStrictEqual(rowsOf(r)[0].slice(2), ['12:40p', '7:00p', '7:35p']);
});

test('lastStopsFromDetails: a last stop at or after the planned RTS is the station return -> use the last delivery stop before it (Clifford, Dec 13)', () => {
  const T = h => at('2026-12-13T' + h + ':00-05:00');
  const ls = E.lastStopsFromDetails({
    A: { plannedRtsTime: T('19:49'), stops: [{ seq: 1, drop: true, pe: T('19:13') }] },                                  // normal: 36 min before RTS
    B: { plannedRtsTime: T('20:14'), stops: [{ seq: 1, drop: true, pe: T('19:45') }, { seq: 2, drop: true, pe: T('20:14') }] },   // last entry == RTS -> dropped
    C: { stops: [{ seq: 1, drop: true, pe: T('18:00') }, { seq: 2, drop: false, pe: T('19:00') }] },                     // no RTS known: latest delivery
    D: { plannedRtsTime: T('19:00'), stops: [] } });
  assert.deepStrictEqual(ls, { A: T('19:13'), B: T('19:45'), C: T('18:00') });   // B: station-return entry skipped, previous delivery 7:45p
  const only = E.lastStopsFromDetails({ E: { plannedRtsTime: T('19:00'), stops: [{ seq: 1, drop: true, pe: T('19:00') }] },
    F: { plannedRtsTime: T('19:00'), stops: [{ seq: 1, drop: true, pe: T('18:30') }, { seq: 2, drop: false, pe: T('19:00') }, { seq: 3, drop: true, pe: T('19:00') }] } });
  assert.deepStrictEqual(only, { F: T('18:30') });   // E has no delivery before the return -> blank; F skips non-delivery and the return
});

// ---- eff.js routeplan: where the Last Stop times come from (Dec 13 2026) ----
{
  const { execFileSync } = require('child_process'), os = require('os');
  const mkEnv = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-')); ['data', 'out', 'state', 'hist'].forEach(x => fs.mkdirSync(path.join(d, x)));
    return { d, env: Object.assign({}, process.env, { EFF_DATA_DIR: path.join(d, 'data'), EFF_OUT_DIR: path.join(d, 'out'), EFF_STATE_DIR: path.join(d, 'state'), EFF_LRTS_HISTORY: path.join(d, 'hist') }) }; };
  const DEPX = at('2026-12-13T11:45:00-05:00');
  const snap = { station: 'DII5', date: '2026-12-13', pulledAt: DEPX - 7200000, mode: 'pre', status: 'ok', routes: [
    { code: 'CX290', driver: 'Abram Mandujano', transporterIds: ['A'], clockIn: null, clockInSrc: 'amazon-no-match', dep: DEPX, routedMin: 484 },
    { code: 'CX291', driver: 'Blank Route', transporterIds: ['B'], clockIn: null, clockInSrc: 'amazon-no-match', dep: DEPX, routedMin: 480 } ] };
  const run = (e, extra) => { const f = path.join(e.d, 'snap.json'); fs.writeFileSync(f, JSON.stringify(snap));
    const out = execFileSync('node', [path.join(__dirname, '..', 'scripts', 'eff.js'), 'routeplan', '--station', 'DII5', '--snap', f, '--date', '2026-12-13', '--now', '2026-12-13T10:00:00-05:00'].concat(extra || []), { env: e.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return out.split('\n').filter(l => /^CX\d+ \|/.test(l)).map(l => l.split('|').map(c => c.trim())); };
  test('eff.js routeplan: Last Stop from data/laststop-<ST>-<date>.json (the morning capture); other routes blank', () => {
    const e = mkEnv(); fs.writeFileSync(path.join(e.env.EFF_DATA_DIR, 'laststop-DII5-2026-12-13.json'), JSON.stringify({ station: 'DII5', date: '2026-12-13', stops: { CX290: at('2026-12-13T19:13:00-05:00') } }));
    const rows = run(e); assert.deepStrictEqual(rows.find(r => r[0] === 'CX290').slice(2), ['11:45a', '7:13p', '8:04p']); assert.deepStrictEqual(rows.find(r => r[0] === 'CX291').slice(2), ['11:45a', '', '8:00p']);
  });
  test('eff.js routeplan: --last-stops file wins; a file for another day or station is ignored; no source = all blank', () => {
    const e = mkEnv(); const f = path.join(e.d, 'x.json');
    fs.writeFileSync(f, JSON.stringify({ station: 'DII5', date: '2026-12-12', stops: { CX290: at('2026-12-12T19:13:00-05:00') } }));   // wrong day
    assert.strictEqual(run(e, ['--last-stops', f]).find(r => r[0] === 'CX290')[3], '');
    fs.writeFileSync(f, JSON.stringify({ station: 'DII5', date: '2026-12-13', stops: { CX290: at('2026-12-13T18:00:00-05:00') } }));
    fs.writeFileSync(path.join(e.env.EFF_DATA_DIR, 'laststop-DII5-2026-12-13.json'), JSON.stringify({ station: 'DII5', date: '2026-12-13', stops: { CX290: at('2026-12-13T19:13:00-05:00') } }));
    assert.strictEqual(run(e, ['--last-stops', f]).find(r => r[0] === 'CX290')[3], '6:00p');
  });
}

test('pace text: an on-plan driver gets the same projected clock-out as the route plan Clock Out (Cortex RTS + 15)', () => {
  const dep = at('2026-12-13T11:45:00-05:00'), routed = 484;                 // CX290 Dec 13: Cortex RTS 7:49p -> clock-out 8:04p
  const lastDrop = dep + (routed - 36) * 60000;                                // planned last delivery 36 min before RTS
  const rts = dep + routed * 60000;
  const plan = E.routePlanPost({ station: 'DII5', dayMs: dep, snap: { station: 'DII5', date: '2026-12-13', routes: [
    { code: 'CX290', driver: 'Abram Mandujano', transporterIds: ['A'], dep, routedMin: routed } ] } });
  const planOut = plan.messages.join('\n').split('\n').find(l => /^CX290 \|/.test(l)).split('|').pop().trim();
  // Late RTS on-road model, on plan: projLast = planned last delivery, drive back = RTS - last delivery, no break added
  const o = liveRoute({ dep, routedMin: routed, projOut: lastDrop + ((rts - lastDrop) / 60000 + 15) * 60000,
    live: Object.assign(liveRoute().live, { projLast: lastDrop, breakAdded: 0 }) });
  const f = E.liveFigures(o, at('2026-12-13T15:45:00-05:00'));
  assert.strictEqual(planOut, '8:04p');
  assert.strictEqual(E.t(f.clockOut, 'America/Detroit'), planOut);
});
test('pace text clock-out = projected Cortex return + 15 (FINAL Dec 13 2026) = Late RTS on-road projOut - breaks, no shift', () => {
  const asOf = at('2026-12-07T14:15:00-05:00');
  const o = liveRoute();
  const f = E.liveFigures(o, asOf);
  assert.strictEqual(f.clockOut, o.projOut - ((o.live.breakAdded || 0) + 0) * 60000);
  assert.strictEqual(E.CFG.TEXT_CLOCKOUT_SHIFT_MIN, 0);
});

// ---- Dec 14 2026 (Clifford): Stand-up column removed; Departs = Cortex planned departure only; no sign-out sheet needed ----
test('route plan (Dec 14 2026): header Route | Driver | Departs | Last Stop | Clock Out, no stand-up, no VTO note, sign-out data ignored', () => {
  const T = h => at('2026-12-14T' + h + ':00-05:00');
  const snap = { station: 'DII5', date: '2026-12-14', routes: [
    { code: 'CX299', driver: 'Dakota Mendez', transporterIds: ['A'], clockIn: T('11:00'), clockInSrc: 'standup', sheetStandup: '11:20 AM', dep: T('11:50'), routedMin: 497 },
    { code: 'CX309', driver: 'Alexander Hill', transporterIds: ['B'], clockIn: T('10:50'), clockInSrc: 'standup', dep: T('11:40'), routedMin: 450 } ] };
  const r = E.routePlanPost({ station: 'DII5', dayMs: T('10:00'), snap, standups: { rows: [{ name: 'Dakota Mendez', standup: '11:20 AM' }], date: '2026-12-14' }, lastStops: { CX299: T('19:37') } });
  const all = r.messages.join('\n');
  assert.match(r.messages[1], /^Route \| Driver +\| Departs \| Last Stop \| Clock Out$/m);
  assert.doesNotMatch(all, /Stand-up|VTO|check VTO/);
  assert.deepStrictEqual(rowsOf(r).find(l => l[0] === 'CX299').slice(2), ['11:50a', '7:37p', '8:22p']);   // Cortex departure unchanged (11:50 + 497 + 15 = 8:22p)
  assert.deepStrictEqual(rowsOf(r).find(l => l[0] === 'CX309').slice(2), ['11:40a', '', '7:25p']);
  assert.ok(!r.notes.some(n => /stand-up/i.test(n)));
});
