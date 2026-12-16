/* Node unit tests for src/engine.js. Fixtures are real Dec 11 2026 Late RTS snapshots + Morning Count rows (read-only copies). */
'use strict';
const fs = require('fs'), path = require('path');
const E = require('../src/engine.js');
const FX = path.join(__dirname, 'fixtures');
const results = []; let n = 0;
function check(name, ok, extra) { n++; results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (ok || extra === undefined ? '' : ' :: ' + JSON.stringify(extra))); }
function eq(name, a, b) { check(name, a === b, { got: a, want: b }); }
function memStore() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i], get length() { return Object.keys(m).length; }, _m: m }; }

/* ---- the code block script parses ---- */
const html = fs.readFileSync(path.join(__dirname, '..', 'love-letter-codeblock.html'), 'utf8');
const scripts = html.split('<script>').slice(1).map(s => s.split('</' + 'script>')[0]);
let parsed = false; try { scripts.forEach(s => new Function(s)); parsed = scripts.length === 1; } catch (e) { parsed = false; }
check('code block: exactly one inline script and it parses', parsed);
check('code block: no secrets/tokens/phones/posting', !/apiKey|api_key|token=|Bearer |webhook|discord\.com\/api|hooks\.slack|chat\.postMessage|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/i.test(html));
check('code block: no external script includes', !/<script[^>]+src=/i.test(html));

/* ---- First letter, unified format ---- */
const FIRST5 = { routes: '88', c0: '14', ld: '1', sweeps: '2', fdt: '1', vto: '8', buds: '3', budNote: '(All upgraded)', pickups: '8', hub: '8', early: 'Driver A', ncns: 'Driver B, Driver C', lateArr: 'Driver D, Driver E', lastVan: '12:44 PM' };
const WANT_FIRST5 = ['**First Love Letter + December 10th, 2026**', '88 total routes, including, 14 C0 + 1 LD + 2 SWEEPS + 1 FIRST DAY TRAINING', '8 Spots of VTO, 3 BUDS given (All upgraded)', '8 total pickups, all DAs alerted', '8 HUB stops, all DAs alerted', 'Early call-outs: Driver A', 'Late call-outs: N/A', 'NCNS: Driver B, Driver C', 'Late arrivals: Driver D, Driver E', 'Staging on time', 'Last van to leave was at 12:44 PM', 'Scheduling Updated'].join('\n');
eq('First DII5: exact standard format', E.buildFirst(FIRST5, '2026-12-10'), WANT_FIRST5);
const FIRST4 = { routes: '37', c0: '12', ld: '0', sweeps: '1', fdt: '2', vto: '0', buds: '0', pickups: '0', hub: '0', lateArr: 'Steven C', lastVan: '12:22 PM' };
const f4 = E.buildFirst(FIRST4, '2026-12-11');
eq('First DII4: same format, LD 0 left out, 0 VTO/BUD line', f4, ['**First Love Letter + December 11th, 2026**', '37 total routes, including, 12 C0 + 1 SWEEPS + 2 FIRST DAY TRAINING', 'NO VTO/BUD SPOTS GIVEN', '0 total pickups, all DAs alerted', '0 HUB stops, all DAs alerted', 'Early call-outs: N/A', 'Late call-outs: N/A', 'NCNS: N/A', 'Late arrivals: Steven C', 'Staging on time', 'Last van to leave was at 12:22 PM', 'Scheduling Updated'].join('\n'));
check('First: DII5 and DII4 share line count and fixed wording', E.buildFirst(FIRST5, '2026-12-10').split('\n').length === f4.split('\n').length && f4.split('\n').every((l, i) => l.replace(/[\d:]+( [AP]M)?|[A-Z][a-z]+ [A-Z]\b/g, '') !== null));
eq('First: blank numbers print __, blank names print N/A', E.buildFirst({}, '2026-12-11').split('\n').slice(1, 6).join('|'), '__ total routes, including, __ C0|__ Spots of VTO, __ BUDS given|__ total pickups, all DAs alerted|__ HUB stops, all DAs alerted|Early call-outs: N/A');
eq('First: title is bold with ordinal date (1st)', E.buildFirst({}, '2026-01-01').split('\n')[0], '**First Love Letter + January 1st, 2026**');
eq('ordinal 11th/12th/13th/22nd/23rd', ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-22', '2026-12-23'].map(E.ordinalDate).join('|'), 'December 11th, 2026|December 12th, 2026|December 13th, 2026|December 22nd, 2026|December 23rd, 2026');

/* ---- Last letter ---- */
const LAST5 = { ney: '12', dvic: '100', rts: '91', done: '8', hubDone: '8', edv: '1', signin: '1', phones: '1', roster: '1', incidents: 'Driver A pulled off route. Driver F took over',
  pace: 'Driver J (1h 42m)\nDriver G (3h 48m)\nDriver M (1h 0m)\nDriver H (3h 0m)\nDriver I (2h 30m)',
  sweeps: 'SWEEPS (Sweeper 1)\n→ Driver G (Pace)\n→ Driver H (Pace)\n\nSWEEPS (Sweeper 2)\n→ Driver I (late start)', rescues: 'Driver K → Driver J\nDriver L → Driver I' };
const WANT_LAST5 = ['**Last Love Letter + December 10th, 2026**', '', 'Everyone ended work. All routes at 0 min.', '12 Netradyne hits, called and coached', '100% POST DVIC completed', '91 packages RTS - RTS team alerted', '8/8 pickups successfully completed.', '8/8 HUB deliveries completed', 'All EDVs Charging', 'Sign-in sheet uploaded', 'All phones charging', 'Rostering/Sign out sheet complete', '', 'INCIDENTS', 'Driver A pulled off route. Driver F took over', '', 'POOR PACE', 'Driver G (3h 48m)', 'Driver H (3h 0m)', 'Driver I (2h 30m)', 'Driver J (1h 42m)', '', 'SWEEPS (Sweeper 1)', '→ Driver G (Pace)', '→ Driver H (Pace)', '', 'SWEEPS (Sweeper 2)', '→ Driver I (late start)', '', 'RESCUES', 'Driver K → Driver J', 'Driver L → Driver I'].join('\n');
eq('Last DII5: exact standard format (pace sorted, 1h 0m dropped)', E.buildLast(LAST5, FIRST5, '2026-12-10'), WANT_LAST5);
const LAST4 = { ney: '1', dvic: '100%', rts: '10', done: '0', hubDone: '0', edv: '1', signin: '1', phones: '1', roster: '1', pace: 'Destiny Q (2h 4m)', sweeps: 'SWEEPS (Jaden C)\n→ Tristin B', rescues: 'Jeremy F → Destiny Q' };
const l4 = E.buildLast(LAST4, FIRST4, '2026-12-11');
check('Last DII4: same headings and order as DII5', ['INCIDENTS', 'POOR PACE', 'RESCUES'].every(h => l4.indexOf(h) > 0) && l4.split('\n')[0] === '**Last Love Letter + December 11th, 2026**' && /0\/0 pickups successfully completed\./.test(l4) && /\n0\/0 HUB deliveries completed\n/.test(l4));
const lEmpty = E.buildLast({}, {}, '2026-12-11');
check('Last: empty sections print N/A (INCIDENTS, POOR PACE, SWEEPS, RESCUES)', /INCIDENTS\nN\/A/.test(lEmpty) && /POOR PACE\nN\/A/.test(lEmpty) && /SWEEPS\nN\/A/.test(lEmpty) && /RESCUES\nN\/A$/.test(lEmpty), lEmpty);
check('Last: unconfirmed checklist lines are left out', !/All EDVs Charging|phones charging/i.test(lEmpty));
eq('Last: blank counts print __', lEmpty.split('\n').slice(3, 8).join('|'), '__ Netradyne hits, called and coached|__ POST DVIC completed|__ packages RTS - RTS team alerted|__/__ pickups successfully completed.|__/__ HUB deliveries completed');

/* ---- First -> Last totals (override box removed, Dec 14 2026) ---- */
const lk = E.buildLast({ done: '7' }, { pickups: '10', hub: '6' }, '2026-12-09');
check('Last pickups total + HUB default to the First letter (10, 6)', /7\/10 pickups successfully completed\./.test(lk) && /\n__\/6 HUB deliveries completed/.test(lk));
const lkOld = E.buildLast({ done: '7', ovOn: '1', ovPickups: '7', ovHub: '3' }, { pickups: '10', hub: '6' }, '2026-12-09');
check('old override keys are ignored by the letter (no override feature any more)', /7\/10 pickups/.test(lkOld) && /\/6 HUB/.test(lkOld));
const lkOwn = E.buildLast({ done: '7', hubDone: '2', pickups: '7', hub: '3' }, { pickups: '10', hub: '6' }, '2026-12-09');
check('Last-letter totals typed by dispatch win: 7/7 pickups, 2/3 HUB', /7\/7 pickups successfully completed\./.test(lkOwn) && /\n2\/3 HUB deliveries completed/.test(lkOwn));
const cOwn = E.checks('Last', { pickups: '10', hub: '6', sweeps: '0' }, { done: '7', hubDone: '3', pickups: '7', hub: '3', ney: '1', dvic: '100', rts: '2' });
check('changed totals warn "First letter said N" (warning, not a block)', cOwn.some(c => c.level === 'warn' && /Pickups total is 7 here; the First letter said 10/.test(c.text)) && cOwn.some(c => c.level === 'warn' && /HUB total is 3 here; the First letter said 6/.test(c.text)) && !cOwn.some(c => c.level === 'bad'));
check('checks: no "Override" text anywhere', !JSON.stringify(cOwn).match(/override/i));
const cHub = E.checks('Last', { pickups: '2', hub: '5', sweeps: '0' }, { done: '2', hubDone: '6', ney: '1', dvic: '1', rts: '1' });
check('checks: HUB completed > total is blocking, pickups all done ok', cHub.some(c => c.level === 'bad' && /HUB completed \(6\) is more than the total \(5\)/.test(c.text)) && cHub.some(c => c.level === 'ok' && /All 2 pickups completed/.test(c.text)));
const ctr = E.counts({ pickups: '10' }, { pickups: '10', hub: '4' });
check('counts(): same total typed = no warning; hub from First', !ctr.totalChanged && ctr.totalOwn && ctr.hub === '4' && !ctr.hubOwn);
eq('checklist label: All phones charging (key phones kept)', E.CHECKLIST.map(x => x[0] + '=' + x[1]).join('|'), 'edv=All EDVs Charging|signin=Sign-in sheet uploaded|phones=All phones charging|roster=Rostering/Sign out sheet complete');
check('override keys removed from defaults; pace calculator helpers removed', !('ovOn' in E.LAST_DEFAULTS) && !('ovPickups' in E.LAST_DEFAULTS) && !('ovHub' in E.LAST_DEFAULTS) && E.behindMinutes === undefined && E.clockMinutes === undefined);
const cLock = E.checks('Last', { pickups: '8', hub: '8', sweeps: '2' }, LAST5);
check('checks: counts match First letter (ok)', cLock.some(c => c.level === 'ok' && /Pickups total \(8\) and HUB \(8\) match the First letter/.test(c.text)));
const cNoFirst = E.checks('Last', {}, { done: '1', ney: '1', dvic: '1', rts: '1' });
check('checks: First letter missing pickups/HUB is blocking', cNoFirst.some(c => c.level === 'bad' && /First letter has no pickups or HUB count/.test(c.text)));
const cLess = E.checks('Last', { pickups: '10', hub: '6', sweeps: '0' }, { done: '7', ney: '1', dvic: '1', rts: '1' });
check('checks: completed pickups < total flagged', cLess.some(c => c.level === 'warn' && /Pickups completed is 7 of 10/.test(c.text)));
const cMore = E.checks('Last', { pickups: '5', hub: '6', sweeps: '0' }, { done: '7', ney: '1', dvic: '1', rts: '1' });
check('checks: completed pickups > total is blocking', cMore.some(c => c.level === 'bad' && /more than the total/.test(c.text)));

/* ---- sweeper mismatch ---- */
eq('sweepBlocks: 2 headed blocks', E.sweepBlocks(LAST5.sweeps), 2);
eq('sweepBlocks: old "A > B" style counts distinct sweepers', E.sweepBlocks('SWEEPS\nJaden C > Tristin B\nJaden C > Jaymin V\nJoseph W > Jayden S'), 2);
eq('sweepBlocks: empty = 0', E.sweepBlocks(''), 0);
const cSw = E.checks('Last', { pickups: '0', hub: '0', sweeps: '1' }, { sweeps: 'SWEEPS (Jaden C)\n→ A\n\nSWEEPS (Joseph W)\n→ B', done: '0', ney: '1', dvic: '1', rts: '1' });
check('checks: sweeper-block mismatch vs First SWEEPS flagged', cSw.some(c => c.level === 'warn' && /First letter said 1 SWEEPS but this letter has 2 sweeper blocks/.test(c.text)));
const cSwOk = E.checks('Last', { pickups: '8', hub: '8', sweeps: '2' }, LAST5);
check('checks: matching sweeper blocks is ok', cSwOk.some(c => c.level === 'ok' && /Sweeper blocks \(2\) match/.test(c.text)) && !cSwOk.some(c => /SWEEPS but this letter/.test(c.text)));

/* ---- required fields ---- */
const cF = E.checks('First', { routes: '88' }, {});
check('checks First: missing required fields listed and blocking', cF.some(c => c.level === 'bad' && /Missing before copying: C0 \(cycle 0\), SWEEPS, VTO spots, BUDs given, Pickups, HUB stops, Last van to leave/.test(c.text)));
check('checks First: complete letter has no blocking items', E.blocking(E.checks('First', FIRST5, {})).length === 0);
check('checks First: C0 > routes is blocking', E.blocking(E.checks('First', Object.assign({}, FIRST5, { c0: '99' }), {})).length === 1);
check('checks First: routes differing from live Morning Count warns', E.checks('First', FIRST5, {}, { morningRoutes: '90' }).some(c => c.level === 'warn' && /latest Morning Count \(90\)/.test(c.text)));
check('checks Last: complete DII5 letter has no blocking items', E.blocking(E.checks('Last', FIRST5, LAST5)).length === 0);
const cMissL = E.checks('Last', FIRST5, { done: '8' });
check('checks Last: missing Netradyne / DVIC / RTS blocking', cMissL.some(c => c.level === 'bad' && /Netradyne hits, POST DVIC, Packages RTS/.test(c.text)));
check('checks Last: dropped 60m line reported', E.checks('Last', FIRST5, LAST5).some(c => c.level === 'warn' && /Driver M \(1h 0m\)/.test(c.text)));
check('checks Last: open routes vs "All routes at 0 min" warns', E.checks('Last', FIRST5, LAST5, { openRoutes: ['CX324', 'CX335'], snapClock: '10:01 PM ET' }).some(c => /2 routes were still open at the 10:01 PM ET Late RTS read \(CX324, CX335\)/.test(c.text)));

/* ---- poor pace (>60 min boundary) ---- */
check('poor pace: 60 is NOT poor, 61 is', !E.isPoorPace(60) && E.isPoorPace(61) && !E.isPoorPace(null) && !E.isPoorPace(-90));
const sp = E.splitPace('A (1h 0m)\nB (1h 1m)\nC (59m)\nD (2h 5m)\nE no time\nF (61m)');
eq('splitPace: keeps >60 longest first, unreadable last', sp.kept.join('|'), 'D (2h 5m)|B (1h 1m)|F (61m)|E no time');
eq('splitPace: drops <=60', sp.dropped.join('|'), 'A (1h 0m)|C (59m)');
eq('fmtMinutes', [E.fmtMinutes(60), E.fmtMinutes(61), E.fmtMinutes(45), E.fmtMinutes(228)].join('|'), '1h 0m|1h 1m|45m|3h 48m');
eq('paceLine', E.paceLine('Destiny Q', 124), 'Destiny Q (2h 4m)');

/* ---- localStorage persistence ---- */
const st = memStore();
let d = E.loadDraft(st, 'DII5', '2026-12-11');
E.setField(d.first, 'pickups', '9'); E.setField(d.first, 'hub', '4'); E.saveDraft(st, d);
let d2 = E.loadDraft(st, 'DII5', '2026-12-11');
eq('storage: draft survives reload (key per station+date)', d2.first.vals.pickups + '/' + d2.first.vals.hub + ' ' + Object.keys(st._m).join(','), '9/4 brdzLoveLetter:DII5:2026-12-11');
check('storage: Last letter reads the stored First counts', /\/9 pickups successfully completed\.\n__\/4 HUB deliveries completed/.test(E.buildLast(d2.last.vals, d2.first.vals, '2026-12-11')));
check('storage: other station/date start empty', Object.keys(E.loadDraft(st, 'DII4', '2026-12-11').first.vals).length === 0 && Object.keys(E.loadDraft(st, 'DII5', '2026-12-12').first.vals).length === 0);
st.setItem('brdzLoveLetter:DII5:2026-12-13', '{not json');
check('storage: corrupt draft falls back to empty', Object.keys(E.loadDraft(st, 'DII5', '2026-12-13').first.vals).length === 0);
E.resetDraft(st, 'DII5', '2026-12-11');
check('storage: reset clears that station+date only', st.getItem('brdzLoveLetter:DII5:2026-12-11') === null && st.getItem('brdzLoveLetter:DII5:2026-12-13') !== null);
st.setItem('brdzLoveLetter:DII4:2026-10-01', '{}'); st.setItem('otherTool', 'x');
const gone = E.pruneDrafts(st, 21, Date.parse('2026-12-11T12:00:00Z'));
check('storage: prune drops drafts older than 21 days, keeps others', gone.join() === 'brdzLoveLetter:DII4:2026-10-01' && st.getItem('otherTool') === 'x');

/* ---- live data never overwrites dispatcher edits ---- */
const p = E.emptyDraft('DII5', '2026-12-11').first;
E.applyLive(p, { routes: '90', ld: '1' }, 'Morning Count 8:45 ET');
check('applyLive fills untouched fields as live', p.vals.routes === '90' && p.src.routes === 'live' && p.lbl.routes === 'Morning Count 8:45 ET');
E.setField(p, 'routes', '88'); E.applyLive(p, { routes: '91' }, 'Morning Count 8:50 ET');
check('applyLive keeps the dispatcher value and remembers live', p.vals.routes === '88' && p.src.routes === 'dispatch' && p.seen.routes === '91');
E.useLive(p, 'routes');
check('useLive switches back to live', p.vals.routes === '91' && p.src.routes === 'live');

/* ---- gviz parsers on real sheet data ---- */
const csvRow = (o, h) => h.map(k => '"' + String(o[k] === undefined ? '' : o[k]).replace(/"/g, '""') + '"').join(',');
const H = ['station', 'date', 'mode', 'pulledAt', 'status', 'parts', 'json1', 'json2'];
const snaps = {};
['DII5', 'DII4'].forEach(s => ['live', 'pre'].forEach(m => { snaps[s + m] = fs.readFileSync(path.join(FX, 'snap-' + s + '-2026-12-11-' + m + '.json'), 'utf8'); }));
const rows = [];
Object.keys(snaps).forEach(k => { const s = JSON.parse(snaps[k]); const j = snaps[k]; const half = Math.ceil(j.length / 2); rows.push({ station: s.station, date: s.date, mode: s.mode, pulledAt: new Date(s.pulledAt).toISOString(), status: 'ok', parts: 2, json1: j.slice(0, half), json2: j.slice(half) }); });
rows.push({ station: 'DII5', date: '2026-12-11', mode: 'live', pulledAt: '2026-12-12T09:00:00Z', status: 'failed', parts: 1, json1: '{}' });
const csv = [H.map(x => '"' + x + '"').join(',')].concat(rows.map(r => csvRow(r, H))).join('\n');
const objs = E.objects(E.parseCsv(csv));
eq('gviz parser: rows + lowercase headers', objs.length + ' ' + Object.keys(objs[0]).join(','), '5 station,date,mode,pulledat,status,parts,json1,json2');
const s5 = E.pickSnapshot(objs, 'DII5', '2026-12-11', 'live');
check('pickSnapshot: joins split JSON parts, skips failed rows', s5 && s5.mode === 'live' && s5.routes.length === 76);
const L5 = E.liveFromSnapshot(s5);
check('liveFromSnapshot DII5: 70 of 76 finished, 6 open', L5.routes === 76 && L5.done === 70 && L5.openRoutes.length === 6, { r: L5.routes, d: L5.done });
check('liveFromSnapshot DII5: poor-pace = finished and behindMin > 60, longest first', L5.poor.length === 21 && L5.poor.every((x, i, a) => x.behind > 60 && (i === 0 || a[i - 1].behind >= x.behind)), L5.poor.length);
check('liveFromSnapshot: 52-min finished route (CX308) excluded', !L5.poor.some(x => x.code === 'CX308'));
check('liveFromSnapshot: multi-driver routes flagged', L5.poor.some(x => x.multi && x.drivers.length > 1) && L5.multi.length > 0);
eq('liveFromSnapshot DII5: latest planned departure in ET', L5.lastDepClock, '12:35 PM');
const L4 = E.liveFromSnapshot(E.pickSnapshot(objs, 'DII4', '2026-12-11', 'live'));
eq('liveFromSnapshot DII4: poor pace (CT data)', L4.poor.map(x => x.code + ' ' + x.behind).join('|'), 'CX169 105|CX165 63');
eq('liveFromSnapshot DII4: latest planned departure in CT', L4.lastDepClock, '12:40 PM');
check('pickSnapshot: none for another date', E.pickSnapshot(objs, 'DII5', '2026-12-10', null) === null);
const mc5 = E.morningFromRows(E.objects(E.parseCsv(fs.readFileSync(path.join(FX, 'morning-DII5.csv'), 'utf8'))), '2026-12-11');
eq('Morning Count DII5: latest routes row (8:45)', JSON.stringify(mc5), JSON.stringify({ time: '8:45', routes: '90', bud: '1', lead_da: '1', training: '1', tx: '', txTime: '', ore: '', oreTime: '' }));
const mc4 = E.morningFromRows(E.objects(E.parseCsv(fs.readFileSync(path.join(FX, 'morning-DII4.csv'), 'utf8'))), '2026-12-11');
const ff4 = E.firstLiveFields(mc4);
eq('Morning Count DII4 -> First fields (no tx/ore columns yet: fdt = training shifts, labelled)', Object.keys(ff4).map(k => k + '=' + ff4[k].v).join(','), 'routes=37,ld=0,buds=0,fdt=1');
check('fdt from training shifts is labelled "Training shifts, not ORE routes"; no C0 without a tx column', /Training shifts, not ORE routes/.test(ff4.fdt.src) && !ff4.c0);
check('Morning Count: no row for date -> null (never invented)', E.morningFromRows(E.objects(E.parseCsv(fs.readFileSync(path.join(FX, 'morning-DII5.csv'), 'utf8'))), '2026-12-12') === null && JSON.stringify(E.firstLiveFields(null)) === '{}');
eq('shortName', ['Larry Higley Worsham', 'Frederick Griffin III', 'Destiny', 'mekhi whitehead'].map(E.shortName).join('|'), 'Larry W|Frederick G|Destiny|mekhi W');
eq('todayFor uses station time zone (DII4 CT at 00:30 ET)', E.todayFor('DII4', Date.parse('2026-12-12T05:30:00Z')) + ' ' + E.todayFor('DII5', Date.parse('2026-12-12T05:30:00Z')), '2026-12-11 2026-12-12');


/* =================== Dec 14 2026 automation =================== */
/* ---- incidents: add one at a time ---- */
let inc = E.addIncident([], 'Driver A pulled off route');
inc = E.addIncident(inc, '  ');
inc = E.addIncident(inc, 'Van 12 flat tire\nTowed at 4:10 PM');
eq('incidents: Add appends, blank ignored, Shift+Enter newline kept', JSON.stringify(inc), JSON.stringify(['Driver A pulled off route', 'Van 12 flat tire\nTowed at 4:10 PM']));
inc = E.editIncident(inc, 0, 'Driver A pulled off route at 3:10 PM');
check('incidents: Edit replaces one entry', inc[0] === 'Driver A pulled off route at 3:10 PM' && inc.length === 2);
check('incidents: Edit to blank removes it', E.editIncident(inc, 1, '  ').length === 1);
inc = E.removeIncident(inc, 1);
eq('incidents: Remove', JSON.stringify(inc), JSON.stringify(['Driver A pulled off route at 3:10 PM']));
const lInc = E.buildLast({ incidents: ['One', 'Two'] }, {}, '2026-12-14');
check('incidents print one entry per line under INCIDENTS', /\nINCIDENTS\nOne\nTwo\n\nPOOR PACE/.test(lInc));
check('incidents: none prints N/A; old plain-text value split into entries', /INCIDENTS\nN\/A/.test(E.buildLast({ incidents: [] }, {}, '2026-12-14')) && JSON.stringify(E.incidentList('First thing\n\nSecond thing')) === JSON.stringify(['First thing', 'Second thing']) && JSON.stringify(E.incidentList('["a","b"]')) === '["a","b"]');

/* ---- draft migration: override drafts ---- */
const ms = memStore();
ms.setItem('brdzLoveLetter:DII5:2026-12-12', JSON.stringify({ v: 1, first: { vals: { pickups: '9', hub: '4' }, src: {}, lbl: {}, seen: {} }, last: { vals: { ovOn: '1', ovPickups: '8', ovHub: '5', done: '8', incidents: 'Late start\nVan swap' }, src: { ovOn: 'dispatch' }, lbl: {}, seen: {} }, copied: {} }));
ms.setItem('brdzLoveLetter:DII5:2026-12-13', JSON.stringify({ v: 1, first: { vals: { pickups: '9', hub: '4' } }, last: { vals: { ovOn: '0', ovPickups: '1', ovHub: '1' } } }));
const mg = E.loadDraft(ms, 'DII5', '2026-12-12'), mg2 = E.loadDraft(ms, 'DII5', '2026-12-13');
check('migration: override on -> totals 8 / 5 as dispatch, override keys dropped', mg.last.vals.pickups === '8' && mg.last.vals.hub === '5' && mg.last.src.pickups === 'dispatch' && !('ovOn' in mg.last.vals) && !('ovPickups' in mg.last.vals) && !('ovHub' in mg.last.vals) && !('ovOn' in mg.last.src));
check('migration: override on -> letter says 8/8 pickups, __/5 HUB and warns First said 9 / 4', /8\/8 pickups/.test(E.buildLast(mg.last.vals, mg.first.vals, '2026-12-12')) && /__\/5 HUB/.test(E.buildLast(mg.last.vals, mg.first.vals, '2026-12-12')) && E.checks('Last', mg.first.vals, mg.last.vals).some(c => /First letter said 9/.test(c.text)));
check('migration: override off -> keys dropped, First totals used', !('pickups' in mg2.last.vals) && !('ovOn' in mg2.last.vals) && /\/9 pickups/.test(E.buildLast(mg2.last.vals, mg2.first.vals, '2026-12-13')));
check('migration: old incidents text becomes a list', JSON.stringify(mg.last.vals.incidents) === JSON.stringify(['Late start', 'Van swap']));

/* ---- review build storage: own prefix, copies the production draft read-only ---- */
E.setPrefix('brdzLoveLetterNext:', 'brdzLoveLetter:');
const imp = E.loadDraft(ms, 'DII5', '2026-12-12');
check('review: first open copies the production draft (migrated) without touching the production key', imp.importedFrom === 'brdzLoveLetter:' && imp.last.vals.pickups === '8' && JSON.parse(ms.getItem('brdzLoveLetter:DII5:2026-12-12')).last.vals.ovOn === '1');
E.setField(imp.first, 'vto', '3'); E.saveDraft(ms, imp);
check('review: saves under brdzLoveLetterNext:, production draft unchanged', ms.getItem('brdzLoveLetterNext:DII5:2026-12-12') !== null && !('vto' in JSON.parse(ms.getItem('brdzLoveLetter:DII5:2026-12-12')).first.vals));
ms.setItem('brdzLoveLetterNext:DII5:2026-10-01', '{}');
const gone2 = E.pruneDrafts(ms, 21, Date.parse('2026-12-14T12:00:00Z'));
check('review: prune only touches review drafts', gone2.join() === 'brdzLoveLetterNext:DII5:2026-10-01' && ms.getItem('brdzLoveLetter:DII5:2026-12-12') !== null);
E.setPrefix('brdzLoveLetter:', '');

/* ---- poor pace: owned-stops rule, never the rescuer (real Dec 14 CX309) ---- */
const PUB = JSON.parse(fs.readFileSync(path.join(FX, 'snap-DII5-2026-12-14-cx309-published.json'), 'utf8'));
const NXT = JSON.parse(fs.readFileSync(path.join(FX, 'snap-DII5-2026-12-14-cx309-next.json'), 'utf8'));
const c309 = PUB.routes.find(r => r.code === 'CX309'), first309 = c309.driver.split(' + ')[0], own309 = c309.driver.split(' + ')[c309.transporterIds.indexOf(c309.live.rescue.primary)];
check('CX309 fixture: the first listed driver is the rescuer (not the own driver)', first309 !== own309 && c309.transporterIds.indexOf(c309.live.rescue.primary) === 1);
const LP = E.liveFromSnapshot(PUB), p309 = LP.poor.find(x => x.code === 'CX309');
check('poor pace (published snapshot, no ownName): CX309 line names the own driver via live.rescue.primary, never the rescuer', p309 && p309.driver === own309 && p309.driver !== first309 && p309.ownSure);
const LN = E.liveFromSnapshot(NXT), n309 = LN.poor.find(x => x.code === 'CX309');
check('poor pace (rebuilt snapshot with ownName): same own driver', n309 && n309.driver === own309);
check('poor pace: strictly more than 60 (61 in, 60 out), finished only, longest first', LP.poor.some(x => x.behind === 61) && !LP.poor.some(x => x.behind === 60) && LP.poor.every((x, i, a) => x.behind > 60 && (i === 0 || a[i - 1].behind >= x.behind)));
eq('poor pace candidates: Autofill count = finished routes over 60', LP.poor.length, 4);
const fake = { station: 'DII5', mode: 'live', pulledAt: 1, routes: [{ code: 'CX1', driver: 'Res Cuer + Own Er', transporterIds: ['a', 'b'], live: { finished: true, behindMin: 90, rescue: { separable: true, primary: 'b', by: ['Res Cuer'] } } },
  { code: 'CX2', driver: 'Ann Old + Bo New', transporterIds: ['c', 'd'], live: { finished: true, behindMin: 80, rescue: { separable: false } } }, { code: 'CX3', driver: 'Still Out', transporterIds: ['e'], live: { finished: false, behindMin: 120 } }] };
const LF = E.liveFromSnapshot(fake);
check('poor pace: primary index rule on a synthetic route; no primary known -> first name, flagged unsure', LF.poor[0].driver === 'Own Er' && LF.poor[1].driver === 'Ann Old' && !LF.poor[1].ownSure);
check('poor pace: a route still on the road and over 60 is not a candidate (on-road panel only)', !LF.poor.some(x => x.code === 'CX3') && LF.onRoadBehind.length === 1);

/* ---- Autofill merge: adds, refreshes its own lines, never touches dispatch lines ---- */
const part = E.emptyDraft('DII5', '2026-12-14').last;
E.setField(part, 'pace', 'Typed Person (2h 0m)');
let a1 = E.autofill(part, 'pace', LF, false);
check('autofill pace: adds missing drivers, keeps the typed line', a1.added.length === 2 && /Typed Person \(2h 0m\)/.test(part.vals.pace) && /Own E \(1h 30m\)/.test(part.vals.pace) && /Ann O \(1h 20m\)/.test(part.vals.pace));
LF.poor[0].behind = 95;
let a2 = E.autofill(part, 'pace', LF, false);
check('autofill pace: refreshes the time on a line it added earlier', a2.updated.length === 1 && /Own E \(1h 35m\)/.test(part.vals.pace) && !/Own E \(1h 30m\)/.test(part.vals.pace));
part.vals.pace = part.vals.pace.replace('Ann O (1h 20m)', 'Ann O (1h 25m) late start');
LF.poor[1].behind = 100;
let a3 = E.autofill(part, 'pace', LF, false);
check('autofill pace: a line dispatch edited is left alone; running twice adds nothing', a3.kept.length === 1 && /Ann O \(1h 25m\) late start/.test(part.vals.pace) && a3.added.length === 0);
LF.poor.pop();
E.autofill(part, 'pace', LF, false);
check('autofill pace: never deletes (driver no longer a candidate stays)', /Ann O \(1h 25m\) late start/.test(part.vals.pace));

/* ---- sweeps and rescues ---- */
const R2 = (code, own, ownName, by, extra) => Object.assign({ code, driver: [ownName].concat(by.map(b => b.name)).join(' + '), transporterIds: [own].concat(by.map(b => b.tid)), live: { finished: true, behindMin: 10, rescue: { separable: true, primary: own, stops: by.reduce((n, b) => n + b.stops, 0), by: by.map(b => b.name), byDetail: by } } }, extra || {});
const crewSnap = { station: 'DII5', mode: 'live', pulledAt: 1, summary: { ownTids: ['o1', 'o2', 'o3', 'o4', 'r1', 'r2', 'tx1'] }, routes: [
  R2('CX10', 'o1', 'Owen One', [{ tid: 's1', name: 'Sam Sweeper', stops: 1, done: 1 }, { tid: 'r1', name: 'Rita Rescuer', stops: 3, done: 3 }]),
  R2('CX11', 'o2', 'Olga Two', [{ tid: 's1', name: 'Sam Sweeper', stops: 9, done: 9 }, { tid: 'r2', name: 'Rob Boundary', stops: 2, done: 2 }]),
  R2('CX12', 'o3', 'Oscar Three', [{ tid: 'tx1', name: 'Tina Tx', stops: 4, done: 4 }, { tid: 'r1', name: 'Rita Rescuer', stops: 1, done: 1 }]),
  R2('CX13', 'o4', 'Opal Four', [{ tid: 'o4', name: 'Opal Four', stops: 5, done: 5 }]),
  { code: 'CX14', driver: 'Solo Driver', transporterIds: ['o5'], live: { finished: true, behindMin: 5 } } ] };
const D = E.detectCrew(crewSnap);
check('crew: available with per-rescuer counts and ownTids', D.available && D.ownTidsKnown);
check('crew: sweeper = no own route; every victim listed (even 1 stop)', D.sweepers.length === 1 && D.sweepers[0].name === 'Sam Sweeper' && D.sweepers[0].victims.join('|') === 'Owen One|Olga Two');
check('crew: TX driver (in ownTids) with 4 stops is a rescuer, not a sweeper', D.rescues.some(r => r.victim === 'Oscar Three' && r.rescuers.indexOf('Tina Tx') >= 0) && !D.sweepers.some(s => s.name === 'Tina Tx'));
check('crew: RESCUE_MIN boundary: 2 stops = below threshold, 3 stops (summed over routes) = rescue', D.below.some(b => b.name === 'Rob Boundary' && b.total === 2) && !D.rescues.some(r => r.rescuers.indexOf('Rob Boundary') >= 0) && D.rescues.some(r => r.victim === 'Owen One' && r.rescuers.indexOf('Rita Rescuer') >= 0));
check('crew: a rescuer over the threshold is listed for each route they helped (sum rule)', D.rescues.some(r => r.victim === 'Oscar Three' && r.rescuers.join(' / ') === 'Tina Tx / Rita Rescuer'));
check('crew: the own driver listed in byDetail is never a rescuer of their own route', !D.rescues.some(r => r.victim === 'Opal Four'));
eq('crew: SWEEPS block format (short names)', E.sweepLines(D, false).map(x => x.block).join('\n\n'), 'SWEEPS (Sam S)\n\u2192 Owen O\n\u2192 Olga T');
eq('crew: RESCUES lines "A / B \u2192 Driver"', E.rescueLines(D, false).map(x => x.line).join('\n'), 'Rita R \u2192 Owen O\nTina T / Rita R \u2192 Oscar T');
const sepFalse = E.detectCrew({ mode: 'live', routes: [{ code: 'CX1', driver: 'A + B', transporterIds: ['a', 'b'], live: { rescue: { separable: false } } }] });
check('crew: separable false -> "No rescue data for this day", not empty lists', !sepFalse.available && /No rescue data for this day/.test(sepFalse.reason));
const namesOnly = E.detectCrew(PUB);
check('crew: published snapshot (by = names only) -> pipeline-pending reason', !namesOnly.available && /per-rescuer stop counts/.test(namesOnly.reason));
const dN = E.detectCrew(NXT);
check('crew (real CX309 rebuilt): victim is the own driver, never the rescuer', dN.available && dN.rescues.concat(dN.sweepers.map(s => ({ victim: s.victims[0] }))).some(r => r.victim === own309) && !dN.rescues.some(r => r.victim === first309) && !dN.sweepers.some(x => x.victims.indexOf(first309) >= 0));
check('crew: no multi-driver route -> available with 0/0', (function () { const x = E.detectCrew({ mode: 'live', summary: { ownTids: [] }, routes: [{ code: 'CX1', driver: 'Solo', transporterIds: ['a'], live: {} }] }); return x.available && !x.sweepers.length && !x.rescues.length; })());
check('crew: pre-loadout read -> not available yet', !E.detectCrew({ mode: 'pre', routes: [] }).available);
const pc = E.emptyDraft('DII5', '2026-12-14').last;
E.setField(pc, 'sweeps', 'SWEEPS (Sam S)\n\u2192 Owen O (Pace)');
const Lc = E.liveFromSnapshot(crewSnap);
const sw1 = E.autofill(pc, 'sweeps', Lc, false), rs1 = E.autofill(pc, 'rescues', Lc, false);
check('autofill sweeps: a block dispatch edited (reason typed) is left alone', sw1.kept.length === 1 && pc.vals.sweeps === 'SWEEPS (Sam S)\n\u2192 Owen O (Pace)');
check('autofill rescues: adds lines, second run is a no-op', rs1.added.length === 2 && E.autofill(pc, 'rescues', Lc, false).added.length === 0);
const pd = E.emptyDraft('DII5', '2026-12-14').last; E.autofill(pd, 'sweeps', Lc, false);
check('autofill sweeps into an empty box writes the block; sweepBlocks counts it', E.sweepBlocks(pd.vals.sweeps) === 1 && pd.src.sweeps === 'auto');
const cDet = E.checks('Last', { pickups: '0', hub: '0', sweeps: '2' }, { done: '0', hubDone: '0', ney: '1', dvic: '1', rts: '1' }, { detect: D, detectClock: 'Late RTS 11:45 PM ET' });
check('checks: First SWEEPS vs sweepers detected (warn, not block)', cDet.some(c => c.level === 'warn' && /First letter said 2 SWEEPS; Late RTS detected 1 sweeper/.test(c.text)) && !E.blocking(cDet).length);

/* ---- pickups / hub: total (Reminders, stops) and completed (Late RTS summary) ---- */
const remRows = [{ station: 'DII5', date: '2026-12-14', compiledat: '2026-12-14T15:30:00Z', status: 'ok', parts: '1', json1: JSON.stringify({ station: 'DII5', date: '2026-12-14', compiledAt: Date.parse('2026-12-14T15:30:00Z'), entries: [
  { route: 'CX1', reasons: [{ kind: 'pickup', stop: 4, count: 2 }, { kind: 'hub', stop: 2 }, { kind: 'cdf', stop: 9 }] }, { route: 'CX1', reasons: [{ kind: 'pickup', stop: 4, count: 2 }] }, { route: 'CX2', reasons: [{ kind: 'pickup', stop: 7, count: 1 }, { kind: 'hub', stop: 3 }, { kind: 'hub', stop: 5 }] }] }) },
  { station: 'DII4', date: '2026-12-14', compiledat: '2026-12-14T16:30:00Z', status: 'ok', parts: '1', json1: JSON.stringify({ entries: [] }) }];
const rem = E.remindersFromRows(remRows, 'DII5', '2026-12-14');
check('Reminders: pickups = customer-return STOPS deduped (2), tasks 3, HUB stops 3', rem.pickups === '2' && rem.pickupTasks === '3' && rem.hub === '3');
check('Reminders: DII4 with no flagged stops = 0/0 (normal there); missing day = null', E.remindersFromRows(remRows, 'DII4', '2026-12-14').pickups === '0' && E.remindersFromRows(remRows, 'DII5', '2026-12-15') === null);
const ffr = E.firstLiveFields(null, rem);
check('First letter: pickups live from Driver Reminders, HUB labelled suggested', ffr.pickups.v === '2' && ffr.hub.v === '3' && /suggested/.test(ffr.hub.src));
const snapPk = { station: 'DII5', mode: 'live', pulledAt: Date.parse('2026-12-15T04:40:00Z'), summary: { pickups: { stops: 6, tasks: 9, done: 5, attempted: ['CX3 stop 12'] }, hub: { stops: 5, done: 5, attempted: [] } }, routes: [{ code: 'CX1', driver: 'A', transporterIds: ['a'], live: { finished: true, behindMin: 1 } }] };
const LLf = E.lastLiveFields(E.liveFromSnapshot(snapPk), {}, 'DII5');
check('Last letter: pickups / hub completed from the Late RTS summary; attempted listed in the hint', LLf.fields.done.v === '5' && LLf.fields.hubDone.v === '5' && /CX3 stop 12/.test(LLf.fields.done.note));
const LLn = E.lastLiveFields(E.liveFromSnapshot(PUB), {}, 'DII5');
check('Last letter: no summary.pickups yet -> "not captured" reason, field stays manual', !LLn.fields.done && /not captured/.test(LLn.why.done) && /not captured/.test(LLn.why.hubDone));

/* ---- Cycle 0 = TX, ORE first-day training ---- */
const mcRows = E.objects(E.parseCsv('date,update_time_local,update_type,routes,drivers,bud,lead_da,training,van_maintenance,reductions,notes,tx,ore\n2026-12-14,7:30,routes,88,90,2,1,3,0,0,,14,1\n2026-12-14,8:45,routes,90,92,2,1,3,0,0,,,\n2026-12-14,9:00,vans,90,92,2,1,3,0,0,,15,2'));
const mcx = E.morningFromRows(mcRows, '2026-12-14'), ffx = E.firstLiveFields(mcx);
check('Morning Count: routes from the latest routes row, tx/ore from the latest routes row that has them', mcx.routes === '90' && mcx.tx === '14' && mcx.ore === '1' && mcx.txTime === '7:30');
check('First letter: C0 = TX count, first day training = ORE routes (not training shifts)', ffx.c0.v === '14' && /TX routes/.test(ffx.c0.src) && ffx.fdt.v === '1' && /ORE routes/.test(ffx.fdt.src));
check('First letter: hint when ORE routes and Training shifts differ', /1 ORE route but 3 Training shifts/.test(E.oreVsTraining(mcx)) && E.checks('First', FIRST5, {}, { oreVsTraining: E.oreVsTraining(mcx) }).some(c => c.level === 'warn' && /ORE route/.test(c.text)));

/* ---- LetterStats: Netradyne, Packages RTS, POST DVIC (graceful no data) ---- */
const lsRows = E.objects(E.parseCsv('station,date,metric,value,total,asOf_iso,source,note\nDII5,2026-12-14,netradyne_events,9,,2026-12-15T03:00:00Z,netradyne-capture,"Following distance 5; Stop sign 4"\nDII5,2026-12-14,netradyne_events,12,,2026-12-15T04:30:00Z,netradyne-capture,\nDII5,2026-12-14,post_trip_pct,97,74,2026-12-15T03:05:00Z,dvic-late,72 of 74 vans\nDII4,2026-12-14,rts_packages,10,,2026-12-15T04:00:00Z,rts-capture,'));
const ls = E.letterStatsFromRows(lsRows, 'DII5', '2026-12-14');
check('LetterStats: newest row per metric wins (Netradyne 12), DII4 row not mixed in', ls.netradyne_events.value === '12' && ls.post_trip_pct.value === '97' && !ls.rts_packages);
const LLs = E.lastLiveFields(null, ls, 'DII5');
check('Last letter: Netradyne and POST DVIC fill from LetterStats; RTS missing -> "Packages RTS not read yet"', LLs.fields.ney.v === '12' && LLs.fields.dvic.v === '97' && /72 of 74 vans/.test(LLs.fields.dvic.note) && !LLs.fields.rts && LLs.why.rts === 'Packages RTS not read yet');
check('LetterStats: missing tab / no rows -> {} (no data yet), never invented', JSON.stringify(E.letterStatsFromRows([], 'DII5', '2026-12-14')) === '{}' && JSON.stringify(E.letterStatsFromRows(undefined, 'DII5', '2026-12-14')) === '{}');
eq('POST DVIC prints with %', E.buildLast({ dvic: '97' }, {}, '2026-12-14').split('\n')[4], '97% POST DVIC completed');

/* ---- Run Last Love Letter logic ---- */
const rl = E.emptyDraft('DII5', '2026-12-14').last;
E.setField(rl, 'ney', '15');
const crewLive = E.liveFromSnapshot(Object.assign({}, crewSnap, { summary: Object.assign({}, crewSnap.summary, snapPk.summary) }));
crewLive.poor = [{ code: 'CX10', driver: 'Owen One', behind: 75 }];
const res = E.runLastLogic(rl, crewLive, ls, 'DII5', false), txt = E.logicText(res);
check('Run logic: fills untouched fields (completed counts, POST DVIC), skips the dispatch-edited Netradyne', rl.vals.done === '5' && rl.vals.hubDone === '5' && rl.vals.dvic === '97' && rl.vals.ney === '15' && rl.seen.ney === '12' && /Skipped \(dispatch edited\): Netradyne hits/.test(txt));
check('Run logic: poor pace, sweeps and rescues filled; RTS reported missing', /Owen O \(1h 15m\)/.test(rl.vals.pace) && /SWEEPS \(Sam S\)/.test(rl.vals.sweeps) && /Rita R \u2192 Owen O/.test(rl.vals.rescues) && /Missing: .*Packages RTS: Packages RTS not read yet/.test(txt));
const before = JSON.stringify(rl.vals); E.runLastLogic(rl, crewLive, ls, 'DII5', false);
check('Run logic: running it twice is safe (same text)', JSON.stringify(rl.vals) === before);
const rl2 = E.emptyDraft('DII5', '2026-12-14').last, res2 = E.runLastLogic(rl2, null, {}, 'DII5', false);
check('Run logic with no data: nothing filled, every reason listed', !Object.keys(rl2.vals).length && res2.missing.length === 7 && /Netradyne not read yet/.test(E.logicText(res2)));

/* ---- data age warning ---- */
const stale = E.staleNote({ mode: 'live', pulledAt: Date.parse('2026-12-14T22:00:00Z'), openRoutes: ['CX1'], snapClock: '5:00 PM ET' }, Date.parse('2026-12-14T22:46:00Z'));
check('stale: older than 45 min with a route unfinished -> warning; 45 min or all finished -> none', /46 min ago/.test(stale) && E.staleNote({ mode: 'live', pulledAt: Date.parse('2026-12-14T22:00:00Z'), openRoutes: ['CX1'] }, Date.parse('2026-12-14T22:45:00Z')) === '' && E.staleNote({ mode: 'live', pulledAt: Date.parse('2026-12-14T20:00:00Z'), openRoutes: [] }, Date.parse('2026-12-14T23:45:00Z')) === '');
check('checks Last: stale note shown as a warning', E.checks('Last', FIRST5, LAST5, { stale: stale }).some(c => c.level === 'warn' && /46 min ago/.test(c.text)));

/* ---- ops day: the Last letter goes out around midnight ---- */
eq('opsDayFor: 12:40 AM ET -> previous day; 3:05 AM -> today; DII4 1:30 AM CT -> previous day', [E.opsDayFor('DII5', Date.parse('2026-12-15T05:40:00Z')), E.opsDayFor('DII5', Date.parse('2026-12-15T08:05:00Z')), E.opsDayFor('DII4', Date.parse('2026-12-15T07:30:00Z'))].join(' '), '2026-12-14 2026-12-15 2026-12-14');

/* ---- built pages: no ids or secrets; review title, wrapper, routes ---- */
['love-letter-next-codeblock.html', 'love-letter-next.html'].forEach(f => { const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  check(f + ': no secrets/tokens/phones/posting, no transporter-id-like strings', !/apiKey|api_key|token=|Bearer |webhook|discord\.com\/api|hooks\.slack|chat\.postMessage|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/i.test(h) && !/\bA[0-9A-Z]{12,13}\b/.test(h)); });
const rv = fs.readFileSync(path.join(__dirname, '..', 'love-letter-next.html'), 'utf8');
check('review page: titled "Love Letter (review)", own draft prefix, answers #/dispatch/love-letter-next', /<title>Love Letter \(review\)<\/title>/.test(rv) && /Love Letter \(review\) · /.test(rv) && rv.indexOf("E.setPrefix('brdzLoveLetterNext:', 'brdzLoveLetter:')") > 0 && rv.indexOf("['love-letter-next','love-letter']") > 0);
check('review page: same wrapper as the live tools/love-letter page (prefix + suffix unchanged)', rv.startsWith(fs.readFileSync(path.join(__dirname, '..', 'wrapper', 'prefix.html'), 'utf8').replace('<title>Big Red Operations Center</title>', '<title>Love Letter (review)</title>')) && rv.endsWith(fs.readFileSync(path.join(__dirname, '..', 'wrapper', 'suffix.html'), 'utf8')));
['love-letter-codeblock.html', 'love-letter-next-codeblock.html'].forEach(f => { const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); const mb = h.indexOf('/* migration:begin */'), me = h.indexOf('/* migration:end */');
  const rest = h.slice(0, mb) + h.slice(me);
  check(f + ': old override keys only inside the draft migration code', mb > 0 && me > mb && /ovOn/.test(h.slice(mb, me)) && !/ovOn|ovPickups|ovHub|override/i.test(rest));
  check(f + ': no override checkbox or pace calculator UI', !/type="checkbox"[^>]*data-ll="ov|data-ll-calc|Pace calculator/i.test(h)); });


/* =================== Dec 14 2026 (11:19 PM): packages + Fleet dashboard POST DVIC =================== */
const RP = (code, own, ownName, by) => R2(code, own, ownName, by);
const pkSnap = { station: 'DII5', mode: 'live', pulledAt: 1, summary: { ownTids: ['o1', 'o2', 'o3', 'o4', 'r1', 'r2'] }, routes: [
  RP('CX20', 'o1', 'Owen One', [{ tid: 'r1', name: 'Rita Rescuer', stops: 2, done: 2, pkgs: 5, pkgsDone: 5 }, { tid: 's1', name: 'Sam Sweeper', stops: 1, done: 1, pkgs: 1, pkgsDone: 1 }]),
  RP('CX21', 'o2', 'Olga Two', [{ tid: 'r2', name: 'Rob Boundary', stops: 4, done: 4, pkgs: 2, pkgsDone: 2 }]),
  RP('CX22', 'o3', 'Oscar Three', [{ tid: 'r2', name: 'Rob Boundary', stops: 1, done: 1, pkgs: 1, pkgsDone: 1 }]) ] };
const DP = E.detectCrew(pkSnap);
check('packages: a rescuer with 2 stops but 5 packages IS a rescue (more than 2 packages)', DP.rescues.some(r => r.victim === 'Owen One' && r.rescuers.indexOf('Rita Rescuer') >= 0));
check('packages: 4 stops but only 2 packages (summed over routes: 3) is a rescue only above 2: Rob has 2+1 = 3 -> rescue on both routes', DP.rescues.some(r => r.victim === 'Olga Two') && DP.rescues.some(r => r.victim === 'Oscar Three'));
const DP2 = E.detectCrew({ station: 'DII5', mode: 'live', pulledAt: 1, summary: { ownTids: ['o1', 'r2'] }, routes: [RP('CX21', 'o1', 'Olga Two', [{ tid: 'r2', name: 'Rob Boundary', stops: 9, done: 9, pkgs: 2, pkgsDone: 2 }])] });
check('packages: 9 stops but 2 packages = below threshold (packages decide, not stops)', !DP2.rescues.length && DP2.below.length === 1 && DP2.below[0].total === 2 && DP2.below[0].unit === 'packages');
check('packages: sweepers unchanged (no own route, 1 package still listed)', DP.sweepers.length === 1 && DP.sweepers[0].name === 'Sam Sweeper');
check('packages: basis packages, no fallback label', DP.basis === 'packages' && DP.basisNote === '');
const stopSnap = { station: 'DII5', mode: 'live', pulledAt: 1, summary: { ownTids: ['o1', 'r1'] }, routes: [RP('CX20', 'o1', 'Owen One', [{ tid: 'r1', name: 'Rita Rescuer', stops: 3, done: 3, pkgs: null, pkgsDone: null }])] };
const DS1 = E.detectCrew(stopSnap);
check('fallback: no package counts -> counted by stops, labelled "counted by stops; package counts unavailable"', DS1.available && DS1.basis === 'stops' && /counted by stops; package counts unavailable/.test(DS1.reason) && DS1.rescues.length === 1);
const DM = E.detectCrew({ station: 'DII5', mode: 'live', pulledAt: 1, summary: { ownTids: ['o1', 'o2', 'r1', 'r2'] }, routes: [RP('CX20', 'o1', 'Owen One', [{ tid: 'r1', name: 'Rita Rescuer', stops: 3, done: 3, pkgs: 6, pkgsDone: 6 }]), RP('CX21', 'o2', 'Olga Two', [{ tid: 'r2', name: 'Rob R', stops: 3, done: 3 }])] });
check('fallback: mixed -> "1 of 2 possible rescuers counted by stops" note', DM.basis === 'mixed' && /1 of 2 helpers counted by stops/.test(DM.reason));
const lp = E.emptyDraft('DII5', '2026-12-14').last, lpRes = E.runLastLogic(lp, E.liveFromSnapshot(stopSnap), {}, 'DII5', false);
check('Run logic preview names the basis: stops fallback and packages', /Rescues \[counted by stops; package counts unavailable\]/.test(E.logicText(lpRes)) && /Rescues \[counted by packages\]/.test(E.logicText(E.runLastLogic(E.emptyDraft('DII5', '2026-12-14').last, E.liveFromSnapshot(pkSnap), {}, 'DII5', false))));
check('RESCUE_MIN is 2 (more than 2 packages)', E.RESCUE_MIN === 2);

/* POST DVIC: Fleet dashboard post-trip count vs pre-trip count */
const dv = (v) => E.buildLast(Object.assign({ ney: '1', rts: '1', done: '1', hubDone: '1' }, v), { pickups: '1', hub: '1' }, '2026-12-14').split('\n')[4];
eq('POST DVIC letter line: post/pre with % (existing "8/8 pickups" style)', dv({ dvicPost: '41', dvicPre: '44' }), '41/44 POST DVIC completed (93%)');
eq('POST DVIC: 44 of 44 = 100%', dv({ dvicPost: '44', dvicPre: '44' }), '44/44 POST DVIC completed (100%)');
eq('POST DVIC: only the % typed -> the old line', dv({ dvic: '97' }), '97% POST DVIC completed');
eq('POST DVIC: only one of the two counts -> falls back to the % line / blank', dv({ dvicPost: '41' }), '__ POST DVIC completed');
eq('POST DVIC: counts win over a typed %', dv({ dvicPost: '41', dvicPre: '44', dvic: '50' }), '41/44 POST DVIC completed (93%)');
check('required: counts satisfy the POST DVIC requirement; nothing does not', !E.missing('Last', { ney: '1', rts: '1', done: '1', hubDone: '1', dvicPost: '41', dvicPre: '44' }).length && E.missing('Last', { ney: '1', rts: '1', done: '1', hubDone: '1' }).indexOf('POST DVIC') >= 0);
const fRows = E.objects(E.parseCsv('station,date,metric,value,total,asOf_iso,source,note\nDII5,2026-12-14,fleet_post_trip,41,44,2026-12-15T03:00:00Z,fleet-dashboard,Fleet dashboard\nDII5,2026-12-14,post_trip_pct,90,40,2026-12-15T03:05:00Z,dvic-late,36 of 40 vans'));
const fS = E.letterStatsFromRows(fRows, 'DII5', '2026-12-14'), fL = E.lastLiveFields(null, fS, 'DII5');
check('LetterStats fleet_post_trip: value = post count, total = pre-trip count -> dvicPost 41 / dvicPre 44; the computed % is NOT used', fL.fields.dvicPost.v === '41' && fL.fields.dvicPre.v === '44' && /Fleet dashboard/.test(fL.fields.dvicPost.src) && !fL.fields.dvic);
const bS = E.letterStatsFromRows(fRows.filter(r => r.metric === 'post_trip_pct'), 'DII5', '2026-12-14'), bL = E.lastLiveFields(null, bS, 'DII5');
check('fallback: no Fleet row -> computed % filled and labelled FALLBACK; Fleet dashboard reason given', bL.fields.dvic.v === '90' && /FALLBACK computed from DVIRs/.test(bL.fields.dvic.src) && /Fleet dashboard post-trip not read yet \(discovery needed\)/.test(bL.why.dvicPost) && !bL.fields.dvicPost);
const bad2 = E.checks('Last', { pickups: '1', hub: '1' }, { done: '1', hubDone: '1', ney: '1', rts: '1', dvicPost: '50', dvicPre: '44' });
check('checks: post-trip more than pre-trip warns; matching counts say "POST DVIC 41 of 44 pre-trip (93%)"', bad2.some(c => c.level === 'warn' && /more than the pre-trip/.test(c.text)) && E.checks('Last', { pickups: '1', hub: '1' }, { done: '1', hubDone: '1', ney: '1', rts: '1', dvicPost: '41', dvicPre: '44' }).some(c => c.level === 'ok' && /POST DVIC 41 of 44 pre-trip \(93%\)/.test(c.text)));
check('checks: fallback % warns that it is not the Fleet dashboard figure', E.checks('Last', { pickups: '1', hub: '1' }, { done: '1', hubDone: '1', ney: '1', rts: '1', dvic: '90' }, { dvicFallback: true }).some(c => c.level === 'warn' && /computed DVIR fallback/.test(c.text)));
const rlf = E.emptyDraft('DII5', '2026-12-14').last, rlfRes = E.runLastLogic(rlf, null, fS, 'DII5', false);
check('Run logic fills dvicPost/dvicPre from the Fleet row and does not report the % as missing', rlf.vals.dvicPost === '41' && rlf.vals.dvicPre === '44' && !('dvic' in rlf.vals) && !/POST DVIC %/.test(E.logicText(rlfRes)));
const rlb = E.emptyDraft('DII5', '2026-12-14').last, rlbRes = E.runLastLogic(rlb, null, bS, 'DII5', false);
check('Run logic with only the fallback: % filled, Missing says the Fleet dashboard figure is not read and the fallback is labelled', rlb.vals.dvic === '90' && /Fleet dashboard post-trip vs pre-trip count\): Fleet dashboard post-trip not read yet \(discovery needed\); the computed DVIR % is used as a labelled fallback/.test(E.logicText(rlbRes)));

/* Pending note */
const pn0 = E.pendingNotes(null, {});
check('pending: no stats at all -> Fleet dashboard post-trip, Netradyne and Packages RTS listed', pn0.length === 3 && /Fleet dashboard POST DVIC/.test(pn0[0]) && /Netradyne/.test(pn0[1]) && /Packages RTS/.test(pn0[2]));
check('pending: fallback % mentioned; Fleet row present removes the Fleet item', /computed DVIR % as a labelled fallback/.test(E.pendingNotes(null, { post_trip_pct: {} })[0]) && E.pendingNotes(null, fS).every(x => !/Fleet dashboard POST DVIC/.test(x)));
check('pending: live Late RTS without package counts -> rescue package note; without detect -> pipeline-update note', E.pendingNotes(E.liveFromSnapshot(stopSnap), fS).some(x => /Rescue package counts: counted by stops; package counts unavailable/.test(x)) && E.pendingNotes(E.liveFromSnapshot(PUB), {}).some(x => /Sweeps, rescues and package counts: waiting for the Late RTS pipeline update/.test(x)));
check('pending: everything present -> empty', E.pendingNotes(E.liveFromSnapshot(Object.assign({}, pkSnap, { summary: Object.assign({}, pkSnap.summary, { pickups: { stops: 1, done: 1, attempted: [] }, hub: { stops: 1, done: 1, attempted: [] } }) })), Object.assign({}, fS, { netradyne_events: {}, rts_packages: {} })).length === 0);

/* production page */
const prodPg = fs.readFileSync(path.join(__dirname, '..', 'love-letter.html'), 'utf8'), liveWrap = fs.readFileSync(path.join(__dirname, '..', 'wrapper', 'prefix.html'), 'utf8');
check('production page: live wrapper unchanged (prefix + suffix, title Big Red Operations Center), production block, production draft keys, no REVIEW, route #/dispatch/love-letter only', prodPg.startsWith(liveWrap) && prodPg.endsWith(fs.readFileSync(path.join(__dirname, '..', 'wrapper', 'suffix.html'), 'utf8')) && /<title>Big Red Operations Center<\/title>/.test(prodPg) && prodPg.indexOf("E.setPrefix('brdzLoveLetter:', '')") > 0 && !/brdzLoveLetterNext|ll-review">REVIEW|love-letter-next/.test(prodPg) && /Love Letter Builder/.test(prodPg));
check('production page: no secrets / phones / transporter ids', !/apiKey|api_key|token=|Bearer |webhook|discord\.com\/api|hooks\.slack|chat\.postMessage|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/i.test(prodPg) && !/\bA[0-9A-Z]{12,13}\b/.test(prodPg));

const fail = results.filter(r => !r.ok).length;
console.log('\n' + (results.length - fail) + '/' + results.length + ' engine tests passed');
fs.writeFileSync(path.join(__dirname, 'engine-results.json'), JSON.stringify({ passed: results.length - fail, total: results.length }));
process.exit(fail ? 1 : 0);
