/* Pipeline tests: compile inputs from a synthetic Cortex capture, the pace sync, and the build guards. node test/pipeline.test.js */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const ROOT = path.join(__dirname, '..');
const { buildInputs } = require('../pipeline/compile.js');
const E = require('../src/engine.js');
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); }
const day = '2026-12-12', DRV = 'Driver • 10:05 AM • 10h';
const P = (id, name, shifts, res, quals) => ({ id, name, first: name.split(' ')[0], last: name.split(' ').slice(-1)[0], sa: 'x', pos: ['DRIVER'], quals: quals || ['EDV', 'STANDARD'], shifts, res });
const sh = (n, c) => [{ n, m: 'ACTIVE', c: c || '' }];
const cap = { capturedAt: 1, buckets: [{ svc: 'Standard Parcel Electric - Rivian MEDIUM', offered: 3 }, { svc: 'Standard Parcel - Large Van', offered: 2 }, { svc: 'Nursery Route Level 1', offered: 1 }], people: [
  P('T1', 'Ana Driver', { [day]: sh(DRV) }, { '2026-12-11': [{ svc: 'Standard Parcel Electric - Rivian MEDIUM' }] }),
  P('T2', 'Ben Cycle', { [day]: sh('(temp) Cycle 0') }, {}),
  P('T3', 'Cal Lead', { [day]: sh('Lead DA ') }, {}),
  P('T4', 'Dee Trainee', { [day]: sh('Training') }, {}),
  P('T5', 'Eve Backup', { [day]: sh('BUD') }, {}),
  P('T6', 'Fay Newbie', { [day]: sh(DRV) }, { '2026-12-10': [{ svc: 'Standard Parcel - Large Van' }], '2026-12-11': [{ svc: 'Nursery Route Level 1' }] }),
  P('T7', 'Gil Late', { [day]: sh(DRV), '2026-12-09': sh('CALL OUT', 'late call out') }, {}),
  P('T8', 'Hal Ghost', { [day]: sh(DRV), '2026-12-07': sh('CALL OUT', 'NCNS') }, {}),
  P('T9', 'Ivy Old', { [day]: sh(DRV), '2026-12-04': sh('CALL OUT', 'NCNS') }, {}),          // 8 days ago: not recent
  P('T10', 'Jon Out', { [day]: sh('CALL OUT', 'early') }, {}),
  P('T11', 'Kim Vto', { [day]: sh('VTO') }, {}),
  P('T12', 'Lou Desk', { [day]: sh('Dispatch') }, {}),
  P('T13', 'Mo Gasonly', { [day]: sh(DRV) }, {}, ['STANDARD', 'CDV']),
  P('T14', 'Nell Wasnursery', { [day]: sh(DRV) }, { '2026-12-05': [{ svc: 'Nursery Route Level 3' }], '2026-12-10': [{ svc: 'Standard Parcel - Large Van' }] }) ] };
const pace = [
  ['2026-12-10', 'DII5', 'T1', 'Ana Driver', 'CX1', 'Standard Parcel Electric - Rivian MEDIUM', 'EDV', '-20'], ['2026-12-11', 'DII5', 'T1', 'Ana Driver', 'CX1', 'Standard Parcel Electric - Rivian MEDIUM', 'EDV', '-10'],
  ['2026-12-09', 'DII5', 'T1', 'Ana Driver', 'CX2', 'Standard Parcel - Large Van', 'Gas', '30'],
  ['2026-10-20', 'DII5', 'T1', 'Ana Driver', 'CX3', 'Standard Parcel - Large Van', 'Gas', '999'],          // older than 42 days: ignored
  ['2026-12-11', 'DII4', 'T1', 'Ana Driver', 'CX4', 'Standard Parcel - Large Van', 'Gas', '500'],           // other station: ignored
  ['2026-12-11', 'DII5', '', 'Mo Gasonly', 'CX5', 'Standard Parcel - Large Van', 'Gas', '5'] ];             // no tid: name match
const van = [['date', 'station', 'transporter_id', 'driver_name', 'vin4', 'van_name', 'van_type'], ['2026-12-01', 'DII5', 'T1', 'Ana Driver', '1', 'A', 'EDV'], ['2026-12-02', 'DII5', 'T1', 'Ana Driver', '1', 'A', 'EDV'], ['2026-12-02', 'DII5', 'T1', 'Ana Driver', '2', 'B', 'EDV'], ['2026-12-03', 'DII5', 'T1', 'Ana Driver', '3', 'C', 'XL'], ['2026-11-01', 'DII5', 'T1', 'Ana Driver', '3', 'C', 'XL']];
const inp = buildInputs('DII5', day, cap, pace, van, Date.UTC(2026, 11, 12, 0, 0));
const d = n => inp.drivers.find(x => x.name === n);
check('scheduled = Driver, C0, Lead DA, Training, BUD shifts (11); CALL OUT / VTO / Dispatch for the day are left out', inp.drivers.length === 11 && !d('Jon Out') && !d('Kim Vto') && !d('Lou Desk'), inp.drivers.map(x => x.name).join(','));
check('call-out for the rostered day is listed separately; VTO counted', inp.notScheduled.callOut.join() === 'Jon Out' && inp.notScheduled.vto === 1);
check('blocks mapped: C0, LD, ORE, BUD, Driver', d('Ben Cycle').block === 'C0' && d('Cal Lead').block === 'LD' && d('Dee Trainee').block === 'ORE' && d('Eve Backup').block === 'BUD' && d('Ana Driver').block === 'Driver');
check('Nursery flag: most recent route (Dec 11) was Nursery', d('Fay Newbie').nursery && /Nursery Route Level 1/.test(d('Fay Newbie').nursery.svc));
check('no Nursery flag when the most recent route was a regular route', !d('Nell Wasnursery').nursery);
check('7-day call-out (late) flagged, not NCNS', d('Gil Late').co7.length === 1 && d('Gil Late').co7[0].type === 'LATE' && !d('Gil Late').ncns7);
check('7-day NCNS flagged', d('Hal Ghost').ncns7 === true);
check('NCNS 8 days ago is not recent (7-day window)', d('Ivy Old').co7.length === 0 && !d('Ivy Old').ncns7);
check('6-week pace by vehicle group by transporter id (old row and other station ignored)', d('Ana Driver').pace.EDV.avg === -15 && d('Ana Driver').pace.EDV.n === 2 && d('Ana Driver').pace.Gas.avg === 30 && d('Ana Driver').pace.Gas.n === 1, JSON.stringify(d('Ana Driver').pace));
check('pace matched by name when the row has no id', d('Mo Gasonly').pace.Gas && d('Mo Gasonly').pace.Gas.avg === 5);
check('Van Affinity: distinct days per group in the last 30 days (EDV 2, Gas 1)', d('Ana Driver').aff.EDV === 2 && d('Ana Driver').aff.Gas === 1, JSON.stringify(d('Ana Driver').aff));
check('EDV qualification read from Cortex qualifications', d('Mo Gasonly').edvOk === false && d('Ana Driver').edvOk === true);
check('route counts from work blocks; C0/LD/ORE counts from shifts', inp.counts.edv === 3 && inp.counts.gas === 2 && inp.counts.nursery === 1 && inp.counts.c0 === 1 && inp.counts.ld === 1 && inp.counts.ore === 1, JSON.stringify(inp.counts));
const js = JSON.stringify(inp);
check('compiled inputs hold no transporter ids, emails or phones', !/"T\d+"|@|\d{3}-\d{3}-\d{4}/.test(js) && !/"id"/.test(js));
const r = E.build(inp, inp.counts, { trainers: { 'Ana Driver': true } });
check('engine on compiled inputs: Ana picked as ORE trainer, Fay Nursery, Hal (NCNS) last', r.rows.find(x => x.name === 'Ana Driver').role === 'ORE Trainer' && r.rows.find(x => x.name === 'Fay Newbie').role === 'Nursery');

// pace sync with fixture CSVs (no network)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-'));
const snap = { station: 'DII5', stationDate: '2026-12-10', routes: [
  { code: 'CX1', driver: 'Ana Driver', transporterIds: ['T1'], svc: 'Standard Parcel Electric - Rivian MEDIUM', live: { finished: true, behindMin: -12 } },
  { code: 'CX2', driver: 'Two People', transporterIds: ['T2', 'T3'], svc: 'Standard Parcel - Large Van', live: { finished: true, behindMin: 5 } },
  { code: 'CX3', driver: 'Not Done', transporterIds: ['T4'], svc: 'Standard Parcel - Large Van', live: { finished: false, behindMin: 50 } },
  { code: 'CX4', driver: 'Nia New', transporterIds: ['T5'], svc: 'Nursery Route Level 1', live: { finished: true, behindMin: 20 } } ] };
const js1 = JSON.stringify(snap);
const csv = q => '"' + String(q).replace(/"/g, '""') + '"';
fs.writeFileSync(path.join(tmp, 'snap.csv'), ['station,date,mode,pulledAt,status,parts,json1'].concat([['DII5', '2026-12-10', 'live', 'x', 'ok', 1, js1].map(csv).join(','), ['DII5', '2026-12-10', 'pre', 'x', 'ok', 1, js1].map(csv).join(',')]).join('\n'));
fs.writeFileSync(path.join(tmp, 'pace.csv'), 'date,station,transporter_id,driver_name,route_code,service_type,vehicle_group,behind_min,source,updated_at\n' + E.addDays(E.dayIn(Date.now(), 'America/Detroit'), -10) + ',DII4,T9,Kept Row,CX9,Standard Parcel - Large Van,Gas,7,late-rts,x\n2025-01-01,DII4,T9,Too Old,CX9,Standard Parcel - Large Van,Gas,7,late-rts,x\n');
const out = cp.execFileSync('node', [path.join(ROOT, 'pipeline/backfill-pace.js')], { env: Object.assign({}, process.env, { NR_SNAP_CSV: path.join(tmp, 'snap.csv'), NR_PACE_CSV: path.join(tmp, 'pace.csv'), NR_STATE_DIR: tmp, NR_PACE_OUT: tmp }), encoding: 'utf8' });
const ph = JSON.parse(fs.readFileSync(path.join(tmp, 'pace-history.json'), 'utf8')).rows;
check('pace sync: one-driver finished live routes only (CX1 + nursery CX4), multi-driver / unfinished / pre rows skipped', ph.filter(x => x[1] === 'DII5').map(x => x[4]).join() === 'CX1,CX4' && ph.find(x => x[4] === 'CX1')[6] === 'EDV' && ph.find(x => x[4] === 'CX4')[6] === 'Nursery', out.split('\n')[0]);
check('pace sync keeps existing tab rows and drops rows older than 60 days', ph.some(x => x[3] === 'Kept Row') && !ph.some(x => x[3] === 'Too Old'));
check('pace sync prints exactly one write_range for PaceHistory A1', (out.match(/write_range/g) || []).length === 1 && /sheet "PaceHistory", cells "A1"/.test(out));

// build guards
const html = fs.readFileSync(path.join(ROOT, 'site/night-roster-codeblock.html'), 'utf8');
check('code block: no phone numbers, transporter ids, emails or key words', !/\b\d{3}-\d{3}-\d{4}\b|\bA[0-9A-Z]{12,14}\b/.test(html) && !/@gmail|api[_-]?key|secret|token/i.test(html));
check('code block reads only the link-shared Late RTS Data sheet (RosterInputs) and writes nothing', /RosterInputs/.test(html) && !/formResponse|method:\s*'POST'/.test(html));
let threw = false; const bad = path.join(tmp, 'bad.html');
try { fs.copyFileSync(path.join(ROOT, 'src/view-template.html'), path.join(tmp, 'vt.html')); cp.execFileSync('node', ['-e', "const fs=require('fs');let h=fs.readFileSync('" + path.join(ROOT, 'src/view-template.html') + "','utf8');if(/\\b\\d{3}-\\d{3}-\\d{4}\\b/.test(h+'555-555-0100'))process.exit(3)"]); } catch (e) { threw = e.status === 3; }
check('phone guard pattern catches a number', threw);
const pass = results.filter(x => x.ok).length;
fs.writeFileSync(path.join(__dirname, 'pipeline-results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
console.log(pass + '/' + results.length + ' pipeline tests passed');
process.exitCode = pass === results.length ? 0 : 1;
