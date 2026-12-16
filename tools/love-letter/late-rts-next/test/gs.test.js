// UNUSED: the Late RTS store is a link-shared sheet (see sheet.test.js / sheet-harness.js). Do not run.
// Tests the real Code.gs (Late RTS data store) in the Node harness. EXAMPLE DATA ONLY.
const fs = require('fs');
const { makeEnv } = require('./gs-harness.js');
const F = require('./fixtures.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' :: ' + extra : '')); }
const SC = '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc', SO5 = '1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0', SO4 = '1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk';
// EXAMPLE rows shaped like the real tabs (headers copied from the real sheets; every value is made up)
const DRV_HEAD = ['Driver ID', 'Driver', 'Station', 'Amazon Status', 'Legal Name', 'Other Names', 'Route Days (6 wk)', 'Efficiency', 'OB Eligible Days', 'OB Days', 'Over Block %', 'Weeks Worked', 'Reliability Pts', 'Reliability', 'Awareness', 'Communication', 'Safety & Quality', '9mo Ranking', '9mo Score', 'Status #', 'Status', 'In Rankings', 'Sort Key'];
const row = (id, name, other, days, eff, ob, status) => { const r = DRV_HEAD.map(() => ''); r[0] = id; r[1] = name; r[2] = 'DII5'; r[5] = other; r[6] = days; r[7] = eff; r[10] = ob; r[19] = '3'; r[20] = status; return r; };
const scorecard = { Drivers: [DRV_HEAD, row('TEST-T000', 'Sample Driver Alpha', '', '20', '+20.5', '12%', 'Green'), row('TEST-T001', 'Sample Driver Bravo', 'Bee Bravo; B. Bravo', '8', '-4.0', '0%', 'Blue'), row('TEST-T002', 'Sample Driver Charlie', '', '15', '+85.0', '40%', 'Red'), row('', '', '', '', '', '', '')],
  Settings: [['Window start', 'Oct 18, 2026'], ['Window end', 'Nov 28, 2026']] };
const signout = { TODAY: [['DII5 SIGN OUT SHEET', '', '', ''], ['', '', '', ''], ['VAN #', 'DA NAME', 'STAND UP TIME', 'WAVE TIME/Q LANE', 'RTS GOAL (based on stand-up time)', 'VAN NAME', 'LAST FOUR OF VIN', 'VAN MAKE'],
  ['12', 'Sample Driver Alpha', '10:50 AM', '11:15 AM X', '8:50 PM', 'EXAMPLE VAN', '0000', 'Rivian'], ['14', 'Sample Driver Bravo', '11:20 AM', '11:45 AM Y', '9:20 PM', 'EXAMPLE', '0000', 'Rivian'], ['', 'LEAD', '9:20 AM', '', '', '', '', ''], ['', '', '', '', '', '', '', '']] };
// DII4 layout (Dec 7 2026): header on row 2, no RTS GOAL column, blank/N/A van rows, "CYCLE 0" rows, two drivers on one line,
// and a second "DA NAME / IN / OUT / ROLE" table further down. EXAMPLE names and times.
const signout4 = { TODAY: [['- +/+'], ['', 'VAN #', 'DA NAME', 'STAND UP TIME', 'WAVE TIME/Q LANE', 'VAN NAME', 'LAST FOUR OF VIN', 'VAN MAKE', 'VAN SIZE', 'OPERATIONAL STATUS', 'IN TIME', 'OUT TIME'],
  ['', '1', 'Sample Driver Alpha', '11:40 AM', '12:05 PM O', 'EXAMPLE', '0000', 'Rivian', 'EDV', 'Operational'],
  ['', '2', '', '', 'N/A', 'EXAMPLE', '0000', 'Rivian', 'EDV', 'Down'],
  ['', '3', 'Sample Driver Bravo/Sample C', '11:40 AM', '12:10 PM  B', 'EXAMPLE', '0000', 'Transit (M)', 'L', 'Operational'],
  ['', '4', 'Sample Delta', '', 'CYCLE 0 ', 'EXAMPLE', '0000', 'Transit (B)', 'L', 'Operational'],
  ['', '5', 'Sample Echo', '7:40 PM', 'CYCLE 0 ', 'EXAMPLE', '0000', 'Transit (B)', 'L', 'Operational'],
  ['', '12/3/2026', '', '', '', '', '', '', '', '', '', '', '11:40 AM B'],
  ['', 'DA NAME', '', 'IN', 'OUT', 'ROLE', '', 'DII5 DRIVERS', '', 'IN', 'OUT', 'ROLE', 'SWEEP'],
  ['', 'Sample Helper F', '', '9:00 AM', '', 'N/A']] };
const env = makeEnv({ sources: { [SC]: scorecard, [SO5]: signout, [SO4]: signout4 } });
const P = env.props.PORTAL_KEY, W = env.props.WRITE_KEY;

check('setup: two different keys', P && W && P !== W && P.length >= 32);
check('setup: Snapshots, Statuses, RefreshRequests, Log tabs', ['Snapshots', 'Statuses', 'RefreshRequests', 'Log'].every(n => env.sheets[n] && env.sheets[n].length === 1));
check('no key -> unauthorized', env.call('GET', { action: 'latest', station: 'DII5' }).error === 'unauthorized');
check('wrong key -> unauthorized', env.call('GET', { action: 'latest', station: 'DII5', key: 'nope' }).error === 'unauthorized');
check('portal cannot write snapshots', env.call('POST', { key: P, action: 'snapshot', snapshot: {} }).error === 'not allowed');
check('portal cannot read driver context', env.call('GET', { key: P, action: 'context', station: 'DII5' }).error === 'not allowed');
check('writer cannot set dispatch statuses', env.call('POST', { key: W, action: 'setStatus', station: 'DII5', routeCode: 'CX900', status: 'ok' }).error === 'not allowed');
check('bad station rejected', env.call('GET', { key: P, action: 'latest', station: 'XYZ' }).error === 'bad station');

// context (scorecard + sign-out)
const c5 = env.call('GET', { key: W, action: 'context', station: 'DII5' });
check('context: scorecard by transporter ID', c5.ok && c5.history.byId['TEST-T000'].eff === 20.5 && c5.history.byId['TEST-T001'].eff === -4 && c5.history.byId['TEST-T002'].status === 'Red');
check('context: "Driver" column (not "Driver ID") used for names', c5.history.byId['TEST-T000'].name === 'Sample Driver Alpha');
check('context: exact "Status" column (not "Status #")', c5.history.byId['TEST-T000'].status === 'Green');
check('context: Over Block % and Route Days parsed', c5.history.byId['TEST-T002'].obPct === 40 && c5.history.byId['TEST-T002'].routeDays === 15);
check('context: Other Names indexed for matching', !!c5.history.byName['bee|bravo']);
check('context: scorecard window from Settings', c5.history.window === 'Oct 18, 2026 – Nov 28, 2026');
check('context: stand-ups from TODAY tab (header found on row 3)', c5.standupsAvailable === true && c5.standups.length === 3 && c5.standups[0].standup === '10:50 AM' && c5.standups[0].wave === '11:15 AM X');
check('context: only name/stand-up/wave read (no van or VIN data)', c5.standups.every(s => Object.keys(s).sort().join() === 'name,standup,wave'));
const c4 = env.call('GET', { key: W, action: 'context', station: 'DII4' });
check('context DII4: header on row 2 found, no RTS GOAL column needed', c4.ok && c4.standupsAvailable === true && Array.isArray(c4.standups));
check('context DII4: "A/B" line split into two drivers with the same stand-up', c4.standups.filter(x => x.standup === '11:40 AM' && /Bravo|Sample C/.test(x.name)).length === 2);
check('context DII4: blank, N/A and no-time rows skipped; wave spacing cleaned', c4.standups.length === 4 && c4.standups[1].wave === '12:10 PM B');
check('context DII4: stops at the second DA NAME table (helpers not read as drivers)', !c4.standups.some(x => /Helper/.test(x.name)));
check('context DII4: PM time passed through as written (core decides it does not fit)', c4.standups.some(x => x.standup === '7:40 PM'));
env.ctx.SIGNOUT.DII4 = '';
const c4n = env.call('GET', { key: W, action: 'context', station: 'DII4' });
check('station with no sheet id -> standups null, flagged unavailable', c4n.ok && c4n.standups === null && c4n.standupsAvailable === false && !!c4n.history);
env.ctx.SIGNOUT.DII4 = SO4;
check('source sheets only read (fakes throw on write)', env.sourceReads.length >= 3);

// snapshots
const today5 = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const pre = F.snap('DII5', 'pre'); pre.date = today5;
const r1 = env.call('POST', { key: W, action: 'snapshot', snapshot: pre });
check('writer stores pre snapshot', r1.ok);
let L = env.call('GET', { key: P, action: 'latest', station: 'DII5' });
check('portal reads it back intact', L.ok && JSON.stringify(L.pre) === JSON.stringify(pre) && L.live === null);
const live = F.snap('DII5', 'live'); live.date = today5;
const big = JSON.parse(JSON.stringify(live)); for (let i = 0; i < 4; i++) big.routes = big.routes.concat(live.routes.map(o => Object.assign({}, o, { code: o.code + 'X' + i })));
const r2 = env.call('POST', { key: W, action: 'snapshot', snapshot: big });
check('large snapshot split over several cells (45k each)', r2.ok && r2.parts >= 2, r2.parts + ' parts');
L = env.call('GET', { key: P, action: 'latest', station: 'DII5' });
check('large snapshot rejoined intact', L.live && L.live.routes.length === big.routes.length && JSON.stringify(L.live) === JSON.stringify(big));
env.call('POST', { key: W, action: 'snapshot', snapshot: live });
L = env.call('GET', { key: P, action: 'latest', station: 'DII5' });
check('re-store same day+mode replaces row (no leftover cells)', JSON.stringify(L.live) === JSON.stringify(live) && env.sheets.Snapshots.length === 3);
env.call('POST', { key: W, action: 'snapshot', snapshot: { station: 'DII5', date: today5, mode: 'live', status: 'failed', reason: 'Cortex sign-in needed', pulledAt: Date.now() } });
L = env.call('GET', { key: P, action: 'latest', station: 'DII5' });
check('failed pull keeps last good snapshot, adds lastFailure', L.live.status === 'ok' && L.live.routes.length === live.routes.length && /sign-in/.test(L.live.lastFailure.reason));
const today4 = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
env.call('POST', { key: W, action: 'snapshot', snapshot: { station: 'DII4', date: today4, mode: 'pre', status: 'failed', reason: 'Cortex page did not load', pulledAt: Date.now() } });
L = env.call('GET', { key: P, action: 'latest', station: 'DII4' });
check('failed pull with nothing good stored is shown as failed', L.pre.status === 'failed');
check('stations kept apart', L.live === null);
check('bad snapshot rejected', env.call('POST', { key: W, action: 'snapshot', snapshot: { station: 'DII5', date: 'x', mode: 'pre', status: 'ok' } }).error === 'bad snapshot');

// shared statuses
let s = env.call('POST', { key: P, action: 'setStatus', station: 'DII5', routeCode: 'cx925', status: 'rescue', rescuer: 'cx921<script>', by: 'Sample Dispatcher <b>' });
check('status saved, route upper-cased, rescuer/by cleaned', s.ok && s.statuses.CX925.s === 'rescue' && s.statuses.CX925.rescuer === 'CX921SCRIPT' && s.statuses.CX925.by === 'Sample Dispatcher b');
s = env.call('POST', { key: P, action: 'setStatus', station: 'DII5', routeCode: 'CX925', status: 'watch', rescuer: 'CX1' });
check('status update replaces (one row per route/day), rescuer only with rescue', s.statuses.CX925.s === 'watch' && s.statuses.CX925.rescuer === '' && env.sheets.Statuses.length === 2);
check('statuses visible to every dispatcher via latest', env.call('GET', { key: P, action: 'latest', station: 'DII5' }).statuses.CX925.s === 'watch');
s = env.call('POST', { key: P, action: 'setStatus', station: 'DII5', routeCode: 'CX925', status: '' });
check('clearing a status removes it', s.ok && !s.statuses.CX925);
check('bad status / route rejected', env.call('POST', { key: P, action: 'setStatus', station: 'DII5', routeCode: 'CX925', status: 'done' }).error === 'bad status' && env.call('POST', { key: P, action: 'setStatus', station: 'DII5', routeCode: '<x>', status: 'ok' }).error === 'bad route');

// refresh queue
const q1 = env.call('POST', { key: P, action: 'requestRefresh', station: 'DII5', mode: 'live', by: 'Sample Dispatcher' });
const q2 = env.call('POST', { key: P, action: 'requestRefresh', station: 'DII5', mode: 'live', by: 'Another' });
check('refresh queued; second press within 5 min deduped', q1.ok && q1.refresh.status === 'queued' && q2.deduped && q2.refresh.id === q1.refresh.id);
check('pending refresh shown to portal', env.call('GET', { key: P, action: 'latest', station: 'DII5' }).refresh.id === q1.refresh.id);
const n1 = env.call('GET', { key: W, action: 'nextRefresh' });
check('writer claims the request (running)', n1.request && n1.request.id === q1.refresh.id && n1.request.mode === 'live' && env.call('GET', { key: W, action: 'nextRefresh' }).request === null);
env.call('POST', { key: W, action: 'refreshDone', id: q1.refresh.id });
check('done request no longer pending', env.call('GET', { key: P, action: 'latest', station: 'DII5' }).refresh === null);
const rr = env.sheets.RefreshRequests; rr.push(['old', 'DII4', today4, 'pre', 'x', new Date(Date.now() - 30 * 60000).toISOString(), 'queued', '', '']);
check('stale (20+ min) request expires instead of running', env.call('GET', { key: W, action: 'nextRefresh' }).request === null && rr[rr.length - 1][6] === 'expired');
check('no key values in Log', !JSON.stringify(env.sheets.Log).includes(P) && !JSON.stringify(env.sheets.Log).includes(W));

const pass = results.filter(r => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
fs.writeFileSync(__dirname + '/gs-results.json', JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
process.exit(pass === results.length ? 0 : 1);
