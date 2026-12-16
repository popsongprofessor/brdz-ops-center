// node test/engine.test.js — engine (extracted from the built Code Block) + Apps Script pure helpers.
const fs = require('fs'), path = require('path'), assert = require('assert');
const dir = path.join(__dirname, '..');
const view = fs.readFileSync(path.join(dir, 'planning-vans-view.html'), 'utf8');
const src = view.slice(view.indexOf('/*ENGINE-START*/'), view.indexOf('/*ENGINE-END*/'));
const VP = new Function(src + '; return VP;')();
const D = JSON.parse(view.match(/var DEFAULTS = (\{.*?\});\n/s)[1]);
const m = { exports: {} }; new Function('module', fs.readFileSync(path.join(dir, 'apps-script.gs'), 'utf8'))(m); const AS = m.exports;
const AS_SRC = fs.readFileSync(path.join(dir, 'apps-script.gs'), 'utf8');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', n, name); };
const run = (st, ov) => VP.compute(VP.merge(VP.defaults(D, st), ov || {}));

t('fleet prefill matches the Cortex van list (vendor column)', () => {
  const rows = require('child_process').execSync(`python3 -c "import csv,json,sys;json.dump(list(csv.DictReader(open('/workspace/brdz-planning-notes/cortex/van-list.csv'))),sys.stdout)"`).toString();
  const f5 = VP.fleetFromRows(JSON.parse(rows), 'DII5'), f4 = VP.fleetFromRows(JSON.parse(rows), 'DII4');
  const sum = (f, pred) => f.cohorts.filter(pred).reduce((s, c) => s + c.count, 0);
  assert.strictEqual(f5.total, 107); assert.strictEqual(f4.total, 48);
  assert.strictEqual(f5.branded.rivian + f5.branded.std + f5.branded.cdv, 44); assert.strictEqual(f4.branded.rivian, 16);
  assert.strictEqual(sum(f5, c => c.vendor === 'Merchants' && c.kind === 'rental'), 55);
  assert.strictEqual(sum(f5, c => c.vendor === 'Budget' && c.kind === 'rental'), 2);
  assert.strictEqual(sum(f5, c => c.kind === 'lease' && c.vendor === 'Merchants'), 3);
  assert.strictEqual(sum(f5, c => c.kind === 'lmr'), 2); assert.strictEqual(f5.owned, 1);
  assert.strictEqual(sum(f4, c => c.vendor === 'Budget' && c.kind === 'rental'), 12);
  assert.strictEqual(sum(f4, c => c.vendor === 'Merchants' && c.kind === 'rental'), 14);
  assert.strictEqual(sum(f4, c => c.kind === 'lease' && c.vendor === 'Budget'), 3);
  assert.strictEqual(sum(f4, c => c.kind === 'lmr'), 3);
  assert.deepStrictEqual(f5.cohorts, D.stations.DII5.cohorts);   // embedded snapshot == van list
});
t('EFR = max(authorized, branded) + allowance + supplemental; need = routes + sweepers + spares + shop', () => {
  const r = run('DII5').rows[0];
  assert.strictEqual(r.efr, 102); assert.strictEqual(r.need, 97 + 5 + 2 + 6);
  const r4 = run('DII4').rows[0]; assert.strictEqual(r4.efr, 40); assert.strictEqual(r4.need, 38 + 2 + 2 + 3);
  const low = run('DII4', { weeks: { W50: { authorized: 5 } } }).rows[0]; assert.strictEqual(low.efr, 16);   // branded floor
});
t('W10 carries W09 forward', () => { const r = run('DII5').rows; assert.strictEqual(r[13].routes, 53); assert.ok(r[13].carried); });
t('drop order Budget → Merchants → LMR, never branded/owned, leases only at end date', () => {
  const res = run('DII4');
  const order = res.returns.map(g => g.vendor);
  const firstMerch = order.indexOf('Merchants'), lastBudgetRental = res.returns.map((g, i) => g.label === 'Budget' ? i : -1).filter(i => i >= 0).pop();
  assert.ok(lastBudgetRental < firstMerch, 'all Budget rentals go before any Merchants');
  res.returns.filter(g => g.kind === 'lease').forEach(g => g.ends.forEach(e => assert.ok(e <= VP.addDays(g.start, 6), 'lease returned before its end date')));
  res.rows.forEach(r => assert.strictEqual(r.comp.branded, 16));
  const r5 = run('DII5'); r5.rows.forEach(r => { assert.strictEqual(r.comp.branded, 44); assert.strictEqual(r.comp.owned, 1); });
  assert.ok(!r5.returns.some(g => g.vendor === 'LMR'), 'LMRs only go after every Budget/Merchants rental');
});
t('fleet never drops below van need; shortfall raises an acquire signal', () => {
  ['DII5', 'DII4'].forEach(s => run(s).rows.forEach(r => assert.ok(r.onHand >= r.need)));
  const a = run('DII5').acquires; assert.strictEqual(a[0].week, 'W50'); assert.strictEqual(a[0].count, 3);
});
t('Merchants returns carry a 2-business-day call-by date; Budget is day-of', () => {
  const g = run('DII5').returns.find(x => x.vendor === 'Merchants' && x.week === 'W53');
  assert.strictEqual(g.callBy, '2026-12-24');                      // Sun 12/27 − 2 business days = Thu 12/24
  assert.ok(/PAVE/.test(g.notice));
  assert.ok(/Day-of/.test(run('DII4').returns.find(x => x.vendor === 'Budget').notice));
});
t('branded rental line is the default (DII4 $2,070, DII5 $1,950 from the DII5 PCS 9/9/2026); unbranded toggle lowers pay', () => {
  const a4 = run('DII4'); assert.ok(Math.abs(a4.rentalRateWeekly - 2070 * 7 / 30) < 0.01);
  const a = run('DII5'), b = run('DII5', { params: { rentalLine: 'unbranded' } });
  assert.ok(Math.abs(a.rentalRateWeekly - 1950 * 7 / 30) < 0.01);
  assert.ok(Math.abs((a.rows[0].pay - b.rows[0].pay) - a.rows[0].paidRentals * (1950 - 1125) * 7 / 30) < 0.01);
});
t('DII5 uses its own PCS card; DII4 keeps the DII4 card', () => {
  assert.deepStrictEqual(VP.defaults(D, 'DII5').params.pcs, { rivian: 600, std: 550, cdv: 525, lmr: 1400, rentalBranded: 1950, rentalUnbranded: 1125, dspLease: 1125, dspOwned: 1125 });
  assert.deepStrictEqual(VP.defaults(D, 'DII4').params.pcs, { rivian: 730, std: 670, cdv: 650, lmr: 1550, rentalBranded: 2070, rentalUnbranded: 1200, dspLease: 1200, dspOwned: 1200 });
});
t('extra-vans cost (was buffer cost) = (need − EFR) × marginal rental + insurance', () => {
  const r = run('DII5').rows[4];   // W01: need 88, EFR 78
  assert.strictEqual(r.bufferVans, 10); assert.ok(r.bufferCost > 10 * 312 && r.bufferCost < 10 * 410);
});
t('keepPaid is ON by default: fleet never drops below max(van need, EFR); off returns more', () => {
  ['DII5', 'DII4'].forEach(st => {
    const on = run(st), off = run(st, { params: { keepPaid: false } });
    assert.strictEqual(VP.merge(VP.defaults(D, st), {}).params.keepPaid, true);
    on.rows.forEach(r => { assert.ok(r.onHand >= Math.min(r.efr, on.startFleet.total), r.code + ' below EFR'); assert.strictEqual(r.paidReturned, 0, r.code + ' returned a paid van'); });
    assert.ok(off.totals.returned >= on.totals.returned);
  });
  const off = run('DII5', { params: { keepPaid: false } }); assert.ok(off.rows.some(r => r.paidReturned > 0));
});
t('insurance: flat $12.38 per van per day for every van in the fleet that week (no free first 30 days)', () => {
  assert.strictEqual(VP.PARAMS.insurancePerDay, 12.38); assert.strictEqual(VP.PARAMS.insuranceFreeDays, undefined);
  const one = (start, ov) => VP.compute(VP.merge({ station: 'X', weeks: [{ code: 'W50', start: '2026-12-06', routes: 1, authorized: 1, allowance: 0, supplemental: 0 }], fleet: { branded: { rivian: 0, std: 0, cdv: 0 }, owned: 0, cohorts: [{ vendor: 'Merchants', kind: 'rental', end: '2027-06-01', count: 1, starts: [start] }] }, params: Object.assign(JSON.parse(JSON.stringify(VP.PARAMS)), { sweeperPct: 0, spares: 0, shop: 0 }) }, ov || {})).rows[0];
  assert.ok(Math.abs(one('2026-06-01').ins - 7 * 12.38) < 1e-9);
  assert.ok(Math.abs(one('2026-12-06').ins - 7 * 12.38) < 1e-9, 'activated this week: insured from day one');
  assert.ok(Math.abs(one('2026-11-10').ins - 7 * 12.38) < 1e-9, 'activated 26 days ago: full week');
  assert.ok(Math.abs(one('2026-11-10', { params: { insuranceFreeDays: 30 } }).ins - 7 * 12.38) < 1e-9, 'an old saved free-days override is ignored');
  assert.strictEqual(VP.merge(VP.defaults(D, 'DII5'), { params: { insuranceFreeDays: 30 } }).params.insuranceFreeDays, undefined);
  assert.strictEqual(one('2026-06-01', { params: { includeInsurance: false } }).ins, 0);
  // every plan week and the keep-today baseline: insurance = fleet × 7 × $12.38
  ['DII5', 'DII4'].forEach(st => { const r = run(st); r.rows.forEach(x => { assert.ok(Math.abs(x.ins - x.onHand * 7 * 12.38) < 1e-6, st + ' ' + x.code); assert.ok(Math.abs(x.holdIns - r.startFleet.total * 7 * 12.38) < 1e-6); }); });
  const w50 = run('DII5').rows[0]; assert.ok(Math.abs(w50.ins - 9532.60) < 0.005);          // 110 vans
  assert.ok(Math.abs(w50.holdIns - 9272.62) < 0.005);                                       // 107 vans
});
t('savings = change in net profit vs keeping today\'s fleet; PCS pay lost is netted out; breakdown adds up', () => {
  ['DII5', 'DII4'].forEach(st => {
    const t0 = run(st).totals;
    assert.ok(Math.abs(t0.vsHold - (t0.net - t0.holdNet)) < 1e-6);
    assert.ok(Math.abs(t0.vsHold - (t0.payDelta + t0.rentSaved + t0.insSaved)) < 1e-6);
    assert.ok(Math.abs(t0.holdNet - (t0.holdPay - t0.holdRent - t0.holdIns)) < 1e-6 && Math.abs(t0.net - (t0.pay - t0.rent - t0.ins)) < 1e-6);
    const off = run(st, { params: { keepPaid: false } }).totals;   // returning paid vans loses PCS pay: payDelta goes more negative
    assert.ok(off.payDelta <= t0.payDelta + 1e-6);
    // per-week sum equals the total
    const sum = run(st).rows.reduce((a, r) => a + r.vsHold, 0); assert.ok(Math.abs(sum - t0.vsHold) < 1e-6);
  });
  const off = run('DII5', { params: { keepPaid: false } }).totals; assert.ok(off.payDelta < run('DII5').totals.payDelta);
});
t('each return carries rent, insurance and lost-PCS so the keep/return call is net of all three', () => {
  const r = run('DII5', { params: { keepPaid: false } });
  const g = r.returns.find(x => x.week === 'W53'); assert.ok(g && g.payLost > 0, 'returning EFR-paid vans loses PCS');
  assert.ok(Math.abs(g.netSaved - (g.rentSaved + g.insSaved - g.payLost)) < 1e-9);
  run('DII5').returns.forEach(x => assert.ok(x.payLost <= 1e-9 && x.netSaved > 0));
});
t('per-van economics: an Amazon-paid rental still earns about $84/wk after rent and insurance', () => {
  const pv = VP.perVan(VP.PARAMS), m = pv[0];
  assert.ok(Math.abs(m.paid - 483) < 0.01); assert.ok(Math.abs(m.netPaid - (483 - 312.51 - 12.38 * 7)) < 0.01); assert.ok(m.netPaid > 0 && m.netUnpaid < 0);
});
t('overrides: week edit, param edit, fleet edit, reset', () => {
  const r = run('DII5', { weeks: { W52: { routes: 120 } }, params: { cost: { Merchants: 300 } } });
  assert.strictEqual(r.rows[2].routes, 120); assert.ok(r.acquires.some(a => a.week === 'W52'));
  const f = run('DII5', { fleet: { cohorts: [{ vendor: 'Merchants', kind: 'rental', end: '', count: 10 }] } });
  assert.strictEqual(f.startFleet.total, 44 + 1 + 10);
  assert.deepStrictEqual(run('DII5', {}).totals, run('DII5').totals);
});
t('repair vs return', () => {
  const a = VP.repair({ bill: 2255, repairCost: 1200, shopWeeks: 2, weeklyCost: 312.51, onSchedule: true });
  assert.strictEqual(a.recommend, 'repair'); assert.ok(Math.abs(a.repairTotal - 1825.02) < 0.01); assert.ok(Math.abs(a.breakEvenWeeks - 3.376) < 0.01);
  const b = VP.repair({ bill: 2255, repairCost: 1200, shopWeeks: 5, weeklyCost: 312.51, onSchedule: true }); assert.strictEqual(b.recommend, 'return');
  const c = VP.repair({ bill: 1000, repairCost: 1200, shopWeeks: 1, weeklyCost: 312.51, onSchedule: false }); assert.strictEqual(c.recommend, 'return');
  assert.ok(VP.repair({ vendor: 'LMR' }).noSelfRepair);
});
t('server version check: stale tab gets a conflict, fresh save bumps version', () => {
  const cur = { version: 4, savedBy: 'Orlando', stations: { DII5: { params: { spares: 1 } }, DII4: null } };
  const stale = AS.vtApplySave_(cur, { baseVersion: 3, by: 'Sam', data: { stations: { DII5: {} } } }, 'X');
  assert.strictEqual(stale.ok, false); assert.strictEqual(stale.conflict, true); assert.strictEqual(stale.current.version, 4);
  const ok = AS.vtApplySave_(cur, { baseVersion: 4, by: 'Sam', data: { stations: { DII5: { params: { spares: 3 } } } } }, '2026-12-07T15:00:00Z');
  assert.strictEqual(ok.state.version, 5); assert.strictEqual(ok.state.savedBy, 'Sam'); assert.strictEqual(ok.state.stations.DII5.params.spares, 3);
  const forced = AS.vtApplySave_(cur, { baseVersion: 1, force: true, by: 'Sam', data: { stations: {} } }, 'X'); assert.strictEqual(forced.state.version, 5);
  assert.deepStrictEqual(forced.state.stations.DII5, cur.stations.DII5);   // untouched station kept
  assert.strictEqual(AS.vtApplySave_(null, { baseVersion: 0, by: 'A', data: {} }, 'X').state.version, 1);
  assert.ok(VP.canSave(4, 4) && !VP.canSave(3, 4));
});
t('notes are cleaned and stamped; no name needed', () => {
  const n = AS.vtCleanNote_({ station: 'DII4', week: 'W02', text: '  hi  ' }, '2026-12-07T15:00:00.000Z');
  assert.strictEqual(n.text, 'hi'); assert.strictEqual(n.station, 'DII4'); assert.strictEqual(n.at, '2026-12-07T15:00:00.000Z'); assert.strictEqual(n.author, '');
  assert.strictEqual(AS.vtCleanNote_({ text: '  ' }, 'X'), null);
  assert.strictEqual(AS.vtApplySave_(null, { baseVersion: 0, data: {} }, 'X').state.savedBy, '');   // saving works with no name at all
});

/* ---- server notes round trip against a fake Sheet that "types" values the way Google Sheets does ---- */
function fakeSheets() {
  const cells = {}, fmt = {}; let last = 0;
  const typed = (v, text) => { if (text || typeof v !== 'string') return v; if (/^=/.test(v)) return { formula: v, shows: '#ERROR!' }; if (/^[+-]?\d+(\.\d+)?$/.test(v) || /^\+\d/.test(v)) return parseFloat(v) || 0; if (/^\d{1,2}\/\d{1,2}$/.test(v)) return new Date(2026, +v.split('/')[0] - 1, +v.split('/')[1]); return v; };
  const sheet = {
    getLastRow: () => last,
    getRange(r, c, nr, nc) { nr = nr || 1; nc = nc || 1; const a1 = typeof r === 'string'; if (a1) { r = 1; c = 1; }
      return { setNumberFormat(f) { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) fmt[(r + i) + ',' + (c + j)] = f; return this; },
        setValue(v) { cells[r + ',' + c] = typed(v, fmt[r + ',' + c] === '@'); last = Math.max(last, r); return this; },
        setValues(vs) { vs.forEach((row, i) => row.forEach((v, j) => { cells[(r + i) + ',' + (c + j)] = typed(v, fmt[(r + i) + ',' + (c + j)] === '@'); })); last = Math.max(last, r + vs.length - 1); return this; },
        setFontWeight() { return this; }, getValue() { const v = cells[r + ',' + c]; return v === undefined ? '' : v; },
        getValues() { const o = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const v = cells[(r + i) + ',' + (c + j)]; row.push(v === undefined ? '' : (v && v.formula ? v.shows : v)); } o.push(row); } return o; } }; },
    appendRow(vals) { last++; vals.forEach((v, j) => { cells[last + ',' + (j + 1)] = typed(v, false); }); },
    deleteRow(r) { const keys = Object.keys(cells).map(k => k.split(',').map(Number)).sort((a, b) => a[0] - b[0]); const next = {}; keys.forEach(([rr, cc]) => { if (rr < r) next[rr + ',' + cc] = cells[rr + ',' + cc]; else if (rr > r) next[(rr - 1) + ',' + cc] = cells[rr + ',' + cc]; }); Object.keys(cells).forEach(k => delete cells[k]); Object.assign(cells, next); last--; }
  };
  const book = { tab: null, getSheetByName(n) { return n === 'Van Planning' ? this.tab : null; }, insertSheet() { this.tab = sheet; return sheet; } };
  return { openById: () => book, book };
}
function loadServer(file) {
  const m = { exports: {} }, SA = fakeSheets();
  const LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  const ContentService = { createTextOutput: (s) => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 1 } };
  new Function('module', 'SpreadsheetApp', 'LockService', 'ContentService', fs.readFileSync(file, 'utf8') + '\n;module.exports.vanToolNotePost_ = vanToolNotePost_; module.exports.vanToolStateGet_ = vanToolStateGet_; module.exports.vanToolStatePost_ = vanToolStatePost_;')(m, SA, LockService, ContentService);
  const call = (fn, body) => JSON.parse(m.exports[fn](body).s);
  return { call };
}
t('notes: saved on the server, returned after a reload, and text that looks like a formula or date stays exactly as typed (NEW server)', () => {
  const S = loadServer(path.join(dir, 'apps-script.gs'));
  const texts = ['+3 add in W50 and W51: confirm with Merchants', '=W50 plus 3', '1/5', '-2 vans', 'plain note'];
  texts.forEach((x, i) => assert.ok(S.call('vanToolNotePost_', { op: 'add', note: { station: i % 2 ? 'DII4' : 'DII5', week: 'W50', text: x } }).ok));
  const reload = S.call('vanToolStateGet_', {}).data;             // what the page gets on Reload / page reload
  assert.deepStrictEqual(reload.notes.map(x => x.text), texts);
  assert.ok(reload.notes.every(x => x.author === '' && /^n\d+/.test(x.id) && /^2026-/.test(x.at)));
  const del = S.call('vanToolNotePost_', { op: 'delete', id: reload.notes[1].id });
  assert.deepStrictEqual(del.notes.map(x => x.text), texts.filter((_, i) => i !== 1));
  // a plan save does not disturb notes, and notes do not bump the plan version
  const sv = S.call('vanToolStatePost_', { baseVersion: 0, data: { stations: { DII5: { params: { spares: 3 } } } } });
  assert.ok(sv.ok); assert.strictEqual(sv.state.version, 1); assert.strictEqual(sv.state.notes.length, 4);
  S.call('vanToolNotePost_', { op: 'add', note: { station: 'DII5', text: 'later' } });
  assert.strictEqual(S.call('vanToolStateGet_', {}).data.version, 1);
});
t('notes: the OLD server code corrupted notes that start with = + - or look like a date (why the fix is needed)', () => {
  const S = loadServer(path.join(dir, 'pre-both-backup', 'apps-script.gs'));
  S.call('vanToolNotePost_', { op: 'add', note: { station: 'DII5', text: '+3 add in W50', author: 'x' } });
  S.call('vanToolNotePost_', { op: 'add', note: { station: 'DII5', text: '=W50 plus 3', author: 'x' } });
  S.call('vanToolNotePost_', { op: 'add', note: { station: 'DII5', text: 'fine note', author: 'x' } });
  const got = S.call('vanToolStateGet_', {}).data.notes.map(x => x.text);
  assert.notStrictEqual(got[0], '+3 add in W50'); assert.notStrictEqual(got[1], '=W50 plus 3'); assert.strictEqual(got[2], 'fine note');
});

/* ---- Both stations ---- */
const both = () => VP.combine([run('DII5'), run('DII4')]);
t('Both: every weekly number and every dollar is the DII5 + DII4 sum', () => {
  const r5 = run('DII5'), r4 = run('DII4'), C = VP.combine([r5, r4]);
  assert.strictEqual(C.rows.length, 14); assert.deepStrictEqual(C.stations, ['DII5', 'DII4']);
  C.rows.forEach((r, i) => ['routes', 'authorized', 'allowance', 'efr', 'need', 'onHand', 'gap', 'returned', 'added', 'bufferVans', 'bufferCost', 'pay', 'rent', 'ins', 'cost', 'net', 'holdNet', 'vsHold'].forEach(k =>
    assert.ok(Math.abs(r[k] - (r5.rows[i][k] + r4.rows[i][k])) < 1e-6, r.code + ' ' + k)));
  ['pay', 'rent', 'ins', 'cost', 'net', 'holdNet', 'vsHold', 'returned', 'added', 'buffer', 'rentSaved', 'insSaved', 'payDelta'].forEach(k => assert.ok(Math.abs(C.totals[k] - (r5.totals[k] + r4.totals[k])) < 1e-6, k));
  assert.strictEqual(C.startFleet.total, 155); assert.strictEqual(C.totals.returned, 49 + 24); assert.strictEqual(C.totals.added, 6);
  assert.strictEqual(Math.round(C.totals.vsHold), 153061 + 101677);   // new rules 12/10: flat insurance, leased vans paid as rentals
});
t('Both: dollars use each station\'s own PCS card, never one card for both', () => {
  const r5 = run('DII5'), r4 = run('DII4'), C = VP.combine([r5, r4]);
  const wrong = VP.compute(VP.merge(VP.defaults(D, 'DII5'), { params: { pcs: { rivian: 730, std: 670, cdv: 650, lmr: 1550, rentalBranded: 2070, rentalUnbranded: 1200, dspLease: 1200, dspOwned: 1200 } } }));   // DII5 priced with the DII4 card
  assert.ok(wrong.rows[0].pay > r5.rows[0].pay);                       // the DII4 card would overpay DII5 ...
  assert.strictEqual(Math.round(C.rows[0].pay), Math.round(r5.rows[0].pay + r4.rows[0].pay));   // ... the combined number does not
});
t('Both: returns and adds stay tagged with the station that owns the van', () => {
  const C = both();
  assert.ok(C.returns.every(g => g.station === 'DII5' || g.station === 'DII4'));
  assert.strictEqual(C.returns.filter(g => g.station === 'DII5').reduce((s, g) => s + g.count, 0), 49);
  assert.strictEqual(C.returns.filter(g => g.station === 'DII4').reduce((s, g) => s + g.count, 0), 24);
  assert.deepStrictEqual(C.acquires.map(a => a.station + a.week + a.count), ['DII5W503', 'DII5W513']);
  for (let i = 1; i < C.returns.length; i++) assert.ok(C.returns[i - 1].start <= C.returns[i].start);
});
t('Both: W50 shows DII4 (2 spare + 1 returning) could cover all 3 of DII5\'s adds, flagged only, not assumed', () => {
  const C = both(), w = C.rows[0];
  assert.strictEqual(w.by.DII5.added, 3); assert.strictEqual(w.by.DII4.gap, 2); assert.strictEqual(w.by.DII4.returned, 1);
  assert.deepStrictEqual(w.cross.map(x => [x.from, x.to, x.spare, x.returning, x.cover]), [['DII4', 'DII5', 2, 1, 3]]);
  assert.strictEqual(C.rows[1].cross.length, 0);                        // W51: DII4 has nothing spare
  assert.strictEqual(w.added, 3);                                       // the plan itself still adds 3 at DII5
});

/* ---- 12/10 decisions: sweepers %, spares, shop vans, fleet now / action / projected, breakdown, Amazon-pay order ---- */
t('sweepers: 5% of routes rounded up by default at each station; the % is editable per station', () => {
  ['DII5', 'DII4'].forEach(st => assert.strictEqual(VP.defaults(D, st).params.sweeperPct, 5));
  assert.strictEqual(run('DII5').rows[0].sweepers, 5); assert.strictEqual(run('DII4').rows[0].sweepers, 2);
  const r = run('DII5', { params: { sweeperPct: 10 } }); assert.strictEqual(r.rows[0].sweepers, 10); assert.strictEqual(r.rows[0].need, 97 + 10 + 2 + 6);
  assert.strictEqual(run('DII4', { params: { sweeperPct: 10 } }).rows[0].sweepers, 4);
  assert.strictEqual(run('DII5', { params: { sweeperPct: 0 } }).rows[0].sweepers, 0);
  const r4 = run('DII4', { params: { sweeperPct: 7.5 } }).rows[0]; assert.strictEqual(r4.sweepers, Math.ceil(38 * 0.075));
});
t('spares: manual per-station input, default 2; per-week override in the Spares column', () => {
  ['DII5', 'DII4'].forEach(st => { assert.strictEqual(VP.defaults(D, st).params.spares, 2); run(st).rows.forEach(r => assert.strictEqual(r.spares, 2)); });
  const r = run('DII5', { params: { spares: 4 } }); r.rows.forEach(x => assert.strictEqual(x.spares, 4)); assert.strictEqual(r.rows[0].need, 97 + 5 + 4 + 6);
  const w = run('DII5', { params: { spares: 4 }, weeks: { W52: { spares: 1 } } });
  assert.strictEqual(w.rows[2].spares, 1); assert.strictEqual(w.rows[1].spares, 4); assert.strictEqual(w.rows[3].spares, 4);
  assert.ok(w.rows[2].needParts.sparesEdited);
  const z = run('DII5', { weeks: { W50: { spares: 0 } } }); assert.strictEqual(z.rows[0].spares, 0); assert.strictEqual(z.rows[0].need, 108);
  const blank = run('DII5', { weeks: { W50: { spares: '' } } }); assert.strictEqual(blank.rows[0].spares, 2);   // cleared cell = station default
});
t('shop vans: editable per station, defaults 6 (DII5) and 3 (DII4), shown in the breakdown', () => {
  assert.strictEqual(VP.defaults(D, 'DII5').params.shop, 6); assert.strictEqual(VP.defaults(D, 'DII4').params.shop, 3);
  run('DII5').rows.forEach(r => assert.strictEqual(r.shop, 6)); run('DII4').rows.forEach(r => assert.strictEqual(r.shop, 3));
  const r = run('DII5', { params: { shop: 4 } }); r.rows.forEach(x => assert.strictEqual(x.shop, 4)); assert.strictEqual(r.rows[0].need, 108);
  assert.strictEqual(run('DII4', { params: { shop: 5 } }).rows[0].need, 38 + 2 + 2 + 5);
});
t('fleet now / action / projected fleet: DII5 W50 = 107, +3, 110; each week chains from the last', () => {
  ['DII5', 'DII4'].forEach(st => {
    const r = run(st); let prev = r.startFleet.total;
    r.rows.forEach(x => {
      assert.strictEqual(x.fleetBefore, prev, st + ' ' + x.code + ' fleet now');
      assert.strictEqual(x.action, x.added - x.returned);
      assert.strictEqual(x.fleetAfter, x.fleetBefore + x.action); assert.strictEqual(x.fleetAfter, x.onHand);
      prev = x.fleetAfter;
    });
  });
  const a = run('DII5').rows;
  assert.deepStrictEqual([a[0].fleetBefore, a[0].action, a[0].fleetAfter], [107, 3, 110]);
  assert.deepStrictEqual([a[1].fleetBefore, a[1].action, a[1].fleetAfter], [110, 3, 113]);
  assert.deepStrictEqual([a[2].fleetBefore, a[2].action, a[2].fleetAfter], [113, -9, 104]);
  const b = run('DII4').rows[0]; assert.deepStrictEqual([b.fleetBefore, b.action, b.fleetAfter], [48, -1, 47]);
});
t('van-need breakdown: routes + sweepers + spares + shop = need; extra vans = min(need, fleet) − EFR, not below 0', () => {
  ['DII5', 'DII4'].forEach(st => run(st).rows.forEach(r => {
    assert.strictEqual(r.routes + r.sweepers + r.spares + r.shop, r.need, st + ' ' + r.code);
    assert.strictEqual(r.extraVans, Math.max(0, Math.min(r.need, r.onHand) - r.efr));
  }));
  const w = run('DII5').rows[0]; assert.deepStrictEqual([w.routes, w.sweepers, w.spares, w.shop, w.need, w.extraVans], [97, 5, 2, 6, 110, 8]);
});
t('Amazon pays: fill order branded → LMR → DSP owned → rentals; vendor-leased vans counted with the rentals, never lost', () => {
  const leases = st => D.stations[st].cohorts.filter(c => c.kind === 'lease').reduce((s, c) => s + c.count, 0);
  assert.strictEqual(leases('DII5'), 3); assert.strictEqual(leases('DII4'), 3);          // 6 vendor-leased vans in the data
  ['DII5', 'DII4'].forEach(st => run(st).rows.forEach(r => {
    const p = r.paid, c = r.comp;
    assert.strictEqual(p.lease, 0);
    assert.strictEqual(p.rivian + p.std + p.cdv + p.lmr + p.owned + p.rental, p.total);
    assert.strictEqual(c.total, c.branded + c.owned + c.lmr + c.lease + c.rental);       // leased vans stay in the fleet
    assert.strictEqual(r.onHand, c.total);
    // priority: a later group only gets slots once every earlier group is fully paid
    if (p.lmr < c.lmr) assert.strictEqual(p.owned + p.rental, 0);
    if (p.owned < c.owned) assert.strictEqual(p.rental, 0);
    if (p.rivian + p.std + p.cdv < c.branded) assert.strictEqual(p.lmr + p.owned + p.rental, 0);
    const exp = p.rivian * VP.defaults(D, st).params.pcs.rivian + p.std * VP.defaults(D, st).params.pcs.std + p.cdv * VP.defaults(D, st).params.pcs.cdv
      + p.lmr * VP.defaults(D, st).params.pcs.lmr + p.owned * VP.defaults(D, st).params.pcs.dspOwned + p.rental * VP.defaults(D, st).params.pcs.rentalBranded;
    assert.ok(Math.abs(r.pay - exp * 7 / 30) < 1e-6, st + ' ' + r.code + ' pay');
  }));
  // synthetic: 1 branded, 1 LMR, 1 leased, 1 owned, 1 rental; EFR 4 -> branded, LMR, owned, then 1 rental slot (the leased van or the rental)
  const P = Object.assign(JSON.parse(JSON.stringify(VP.defaults(D, 'DII5').params)), { sweeperPct: 0, spares: 0, shop: 0 });   // no adds: keep the 5 vans
  const mk = efr => VP.compute({ station: 'DII5', params: P, weeks: [{ code: 'W50', start: '2026-12-06', routes: 5, authorized: efr, allowance: 0, supplemental: 0 }],
    fleet: { branded: { rivian: 1, std: 0, cdv: 0 }, owned: 1, cohorts: [{ vendor: 'LMR', kind: 'lmr', end: '', count: 1 }, { vendor: 'Merchants', kind: 'lease', end: '2027-06-01', count: 1 }, { vendor: 'Budget', kind: 'rental', end: '', count: 1 }] } }).rows[0];
  const a = mk(3); assert.deepStrictEqual([a.paid.rivian, a.paid.lmr, a.paid.owned, a.paid.rental], [1, 1, 1, 0]);
  assert.ok(Math.abs(a.pay - (600 + 1400 + 1125) * 7 / 30) < 1e-6);
  const b = mk(4); assert.deepStrictEqual([b.paid.rivian, b.paid.lmr, b.paid.owned, b.paid.rental], [1, 1, 1, 1]);
  assert.ok(Math.abs(b.pay - (600 + 1400 + 1125 + 1950) * 7 / 30) < 1e-6);          // leased van paid at the branded rental line
  assert.strictEqual(b.onHand, 5);
});
t('DII5 W50 under the new rules (flat insurance, new pay order)', () => {
  const w = run('DII5').rows[0];
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, a + ' vs ' + b);
  near(w.pay, 31984.17); near(w.rent, 20079.91); near(w.ins, 9532.60); near(w.cost, 29612.51);
  near(w.net, 2371.66); near(w.holdNet, 3569.17); near(w.vsHold, -1197.51);
  assert.strictEqual(w.paid.rental, 55); assert.strictEqual(w.paid.leasedInRentals, 3); assert.strictEqual(w.paid.total, 102);
});
t('server stores the new override fields (params sweeperPct/spares/shop, weeks.spares) unchanged; VanTool.gs unchanged', () => {
  const ov = { params: { sweeperPct: 6, spares: 3, shop: 5 }, weeks: { W51: { spares: 1 } } };
  const ok = AS.vtApplySave_({ version: 0, stations: {} }, { baseVersion: 0, data: { stations: { DII5: ov, DII4: { params: { shop: 2 } } } } }, 'X');
  assert.deepStrictEqual(ok.state.stations.DII5, ov); assert.deepStrictEqual(ok.state.stations.DII4, { params: { shop: 2 } });
  assert.ok(fs.readFileSync(path.join(dir, 'apps-script.gs')).equals(fs.readFileSync('/workspace/brdz-robot-script/VanTool.NEXT.gs')));
});
t('Both: new columns (sweepers, spares, shop, fleet now, action, projected fleet, extra vans) are the DII5 + DII4 sums, each station with its own settings', () => {
  const r5 = run('DII5', { params: { sweeperPct: 10, spares: 3, shop: 4 } }), r4 = run('DII4', { params: { spares: 1 }, weeks: { W50: { spares: 5 } } }), C = VP.combine([r5, r4]);
  C.rows.forEach((r, i) => ['sweepers', 'spares', 'shop', 'fleetBefore', 'action', 'fleetAfter', 'extraVans', 'leases'].forEach(k => assert.strictEqual(r[k], r5.rows[i][k] + r4.rows[i][k], r.code + ' ' + k)));
  assert.strictEqual(C.rows[0].sweepers, 10 + 2); assert.strictEqual(C.rows[0].spares, 3 + 5); assert.strictEqual(C.rows[1].spares, 3 + 1); assert.strictEqual(C.rows[0].shop, 4 + 3);
  const D0 = VP.combine([run('DII5'), run('DII4')]).rows[0];
  assert.deepStrictEqual([D0.fleetBefore, D0.action, D0.fleetAfter], [155, 2, 157]);
  assert.deepStrictEqual([D0.routes, D0.sweepers, D0.spares, D0.shop, D0.need, D0.extraVans], [135, 7, 4, 9, 155, 13]);
});

/* ---------- round 3: rolling weeks ---------- */
t('Amazon week codes: 12/6/26 = W50, 12/27/26 = W53, 1/3/27 = W01, 12/28/25 = W01, 3/7/27 = W10, same as the Offer Forecast', () => {
  assert.deepStrictEqual(['2026-12-06', '2026-12-27', '2027-01-03', '2025-12-28', '2027-03-07', '2026-12-09'].map(VP.weekCode), ['W50', 'W53', 'W01', 'W01', 'W10', 'W50']);
});
t('no "today" given: the snapshot window is unchanged (W50 to W10, 14 weeks)', () => {
  const i = VP.defaults(D, 'DII5'); assert.strictEqual(i.weeks.length, 14); assert.strictEqual(i.weeks[0].code, 'W50'); assert.strictEqual(i.weeks[13].code, 'W10'); assert.strictEqual(i.routesSource, 'snapshot');
});
t('today = Thu 12/10: window still starts W50 (this week stays); Wed 12/16: W50 drops off, window starts W51 with 13 weeks', () => {
  assert.strictEqual(VP.defaults(D, 'DII5', { today: '2026-12-10' }).weeks[0].code, 'W50');
  const i = VP.defaults(D, 'DII5', { today: '2026-12-16' }); assert.strictEqual(i.weeks[0].code, 'W51'); assert.strictEqual(i.weeks[0].routes, 100); assert.strictEqual(i.weeks.length, 13);
  assert.strictEqual(VP.compute(VP.merge(i, {})).rows[0].code, 'W51');
});
t('year change: Sunday 12/27 starts the window at W53, then W01, W02', () => {
  assert.deepStrictEqual(VP.defaults(D, 'DII5', { today: '2026-12-29' }).weeks.slice(0, 3).map((w) => w.code), ['W53', 'W01', 'W02']);
});
t('newly published weeks are added: Route Commitments with weeks to 3/14/27 (W11) extends both stations to the same 15 weeks', () => {
  const commitments = [{ station: 'DII5', weekOf: '2027-03-14', week: 'W11', routes: 90 }, { station: 'DII4', weekOf: '2027-03-14', week: 'W11', routes: 28 }];
  const a = VP.defaults(D, 'DII5', { commitments, today: '2026-12-10' }), b = VP.defaults(D, 'DII4', { commitments, today: '2026-12-10' });
  assert.strictEqual(a.weeks.length, 15); assert.strictEqual(b.weeks.length, 15); assert.strictEqual(a.weeks[14].code, 'W11'); assert.strictEqual(a.weeks[14].routes, 90); assert.strictEqual(b.weeks[14].routes, 28);
  assert.strictEqual(a.routesSource, 'cortex');
  const C = VP.combine([VP.compute(VP.merge(a, {})), VP.compute(VP.merge(b, {}))]); assert.strictEqual(C.rows.length, 15);
});
t('a gap between the snapshot end and a new week carries the last route number forward and says so', () => {
  const a = VP.defaults(D, 'DII5', { commitments: [{ station: 'DII5', weekOf: '2027-03-21', routes: 80 }], today: '2026-12-10' });
  assert.strictEqual(a.weeks.length, 16); assert.strictEqual(a.weeks[14].start, '2027-03-14'); assert.strictEqual(a.weeks[14].carried, true); assert.strictEqual(a.weeks[14].routes, a.weeks[13].routes); assert.strictEqual(a.weeks[15].routes, 80);
});
t('live peak-day routes replace the snapshot for the weeks they cover; Authorized/Allowance/Supplemental typed in the tab are used, blanks fall back to the snapshot', () => {
  const commitments = [{ station: 'DII5', weekOf: '2026-12-13', routes: 105, authorized: '', allowance: '', supplemental: '' }, { station: 'DII5', weekOf: '2026-12-20', routes: 99, authorized: 95, allowance: 3, supplemental: 2 }];
  const a = VP.defaults(D, 'DII5', { commitments, today: '2026-12-10' }), s0 = VP.defaults(D, 'DII5', { today: '2026-12-10' });
  assert.strictEqual(a.weeks[1].routes, 105); assert.strictEqual(a.weeks[1].authorized, s0.weeks[1].authorized); assert.strictEqual(a.weeks[1].allowance, s0.weeks[1].allowance);
  assert.deepStrictEqual([a.weeks[2].routes, a.weeks[2].authorized, a.weeks[2].allowance, a.weeks[2].supplemental], [99, 95, 3, 2]);
  assert.strictEqual(a.weeks[0].routes, s0.weeks[0].routes);
});
t('old-style commitments (week code only, no Week of date) still work and map through the snapshot weeks', () => {
  const a = VP.defaults(D, 'DII5', { commitments: [{ station: 'DII5', week: 'W52', routes: 77 }] }); assert.strictEqual(a.weeks[2].routes, 77);
});
t('saved per-week overrides keep working for weeks still in the window and are ignored (not lost) once the week drops off', () => {
  const ov = { weeks: { W52: { routes: 120, spares: 4 }, W50: { routes: 55 } } };
  const early = VP.compute(VP.merge(VP.defaults(D, 'DII5', { today: '2026-12-10' }), ov)), late = VP.compute(VP.merge(VP.defaults(D, 'DII5', { today: '2026-12-16' }), ov));
  assert.strictEqual(early.rows.find((r) => r.code === 'W50').routes, 55); assert.strictEqual(late.rows.find((r) => r.code === 'W52').routes, 120); assert.strictEqual(late.rows.find((r) => r.code === 'W52').spares, 4); assert.ok(!late.rows.find((r) => r.code === 'W50'));
});
t('a "today" after every week still gives one week (never an empty table)', () => { assert.ok(VP.defaults(D, 'DII5', { today: '2027-09-01' }).weeks.length >= 1); });
t('Cortex pull week rows (CortexPull.gs): Week of + Amazon week code + peak, manual Authorized/Allowance/Supplemental are kept, weeks without a peak are left out', () => {
  const m2 = { exports: {} }; new Function('module', fs.readFileSync('/workspace/brdz-offer-cortex/next/apps-script/CortexPull.NEXT.gs.txt', 'utf8'))(m2); const CP = m2.exports;
  assert.deepStrictEqual(['2026-12-06', '2026-12-27', '2027-01-03'].map(CP.cpAmzWeek_), ['W50', 'W53', 'W01']);
  const rows = CP.cpCommitmentRows_([{ station: 'DII5', week: '2026-12-13', peak: 100 }, { station: 'DII5', week: '2026-12-06', peak: 97 }, { station: 'DII4', week: '2026-12-06', peak: null }, { station: 'DII4', week: '2026-12-13', peak: 0 }], [{ station: 'DII5', weekOf: '2026-12-06', authorized: 100, allowance: 2 }], 'T');
  assert.deepStrictEqual(rows.map((r) => r.slice(0, 7)), [['DII5', 'W50', '2026-12-06', 97, 100, 2, ''], ['DII5', 'W51', '2026-12-13', 100, '', '', '']]);
});

/* ---------- 12/10: Fleet history (replaces the dropped Fleet P&L past numbers) ---------- */
const csvRows = (() => { const t = fs.readFileSync('/workspace/brdz-planning-notes/cortex/van-list.csv', 'utf8'); const rows = []; let r = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; } else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; } else if (c === '\n') { r.push(f); rows.push(r); r = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || r.length) { r.push(f); rows.push(r); } const h = rows.shift(); return rows.filter((x) => x.length > 1).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); })();
t('no Fleet P&L left: no past helpers in the engine, no pastPL in the snapshot or the sheet reads', () => {
  assert.ok(!VP.past && !VP.combinePast); assert.ok(!D.pastPL);
  assert.ok(!/VT_FLEET_PL_ID|vtParsePL_|P&L"/.test(fs.readFileSync(path.join(dir, 'apps-script.gs'), 'utf8').replace(/the Fleet P&L sheet is no longer read[^\n]*/, '')));
  assert.ok(!/pastPL|VP\.past|combinePast/.test(view));
});
t('history starts with the week of 12/13/2026 and the weekly code is W51', () => { assert.strictEqual(VP.HISTORY_START, '2026-12-13'); assert.strictEqual(AS.VT_HISTORY_START_ || '2026-12-13', '2026-12-13'); assert.strictEqual(AS.vtWeekCode_('2026-12-13'), 'W51'); });
t('Van History: nothing is recorded until a week has ended (Sat 12/19 still open, Sun 12/20 records W51 for both stations)', () => {
  const ctx = { snap: AS.VT_SNAPSHOT, commitments: [], vanList: [], state: {}, existing: {}, recorded: 'T' };
  assert.strictEqual(AS.vtHistoryRows_('2026-12-10', ctx).length, 0); assert.strictEqual(AS.vtHistoryRows_('2026-12-19', ctx).length, 0);
  const r = AS.vtHistoryRows_('2026-12-20', ctx); assert.deepStrictEqual(r.map((x) => x[0] + ' ' + x[1] + ' ' + x[2]), ['DII5 W51 2026-12-13', 'DII4 W51 2026-12-13']);
});
t('Van History: columns follow the tab header, the row is locked, source says the tool fleet is the 12/7 snapshot', () => {
  const r = AS.vtHistoryRows_('2026-12-20', { snap: AS.VT_SNAPSHOT, commitments: [], vanList: [], state: {}, existing: {}, recorded: 'T' })[0];
  assert.strictEqual(r.length, 22); assert.strictEqual(r[21], 'yes'); assert.ok(/snapshot 12\/7/.test(r[19]));
  assert.deepStrictEqual([r[3], r[4], r[5], r[6], r[7]], [100, 100, 2, 0, 102]);   // routes, authorized, allowance, supplemental, EFR = max(authorized 100, branded 44) + allowance 2
});
t('Van History: a rerun never duplicates or changes a recorded week; it only fills gaps (late fill adds every missing ended week)', () => {
  const base = { snap: AS.VT_SNAPSHOT, commitments: [], vanList: [], state: {}, recorded: 'T' };
  const first = AS.vtHistoryRows_('2026-12-20', Object.assign({ existing: {} }, base)), ex = {}; first.forEach((x) => { ex[x[0] + '|' + x[2]] = true; });
  assert.strictEqual(AS.vtHistoryRows_('2026-12-20', Object.assign({ existing: ex }, base)).length, 0);
  assert.strictEqual(AS.vtHistoryRows_('2026-12-27', Object.assign({ existing: ex }, base)).length, 2);   // W52 both stations
  const late = AS.vtHistoryRows_('2027-01-10', Object.assign({ existing: ex }, base)); assert.deepStrictEqual(late.filter((x) => x[0] === 'DII5').map((x) => x[1]), ['W52', 'W53', 'W01']);
  const some = Object.assign({}, ex, { 'DII4|2026-12-20': true }); assert.deepStrictEqual(AS.vtHistoryRows_('2026-12-27', Object.assign({ existing: some }, base)).map((x) => x[0]), ['DII5']);
});
t('Van History: week numbers come from saved overrides first, then the Route Commitments tab (peak day), then the snapshot', () => {
  const ctx = { snap: AS.VT_SNAPSHOT, vanList: [], existing: {}, recorded: 'T',
    commitments: [{ station: 'DII5', weekOf: '2026-12-13', routes: 105, authorized: 101, allowance: '', supplemental: 2 }],
    state: { stations: { DII5: { weeks: { W51: { allowance: 5 } } } } } };
  const r = AS.vtHistoryRows_('2026-12-20', ctx).find((x) => x[0] === 'DII5');
  assert.deepStrictEqual([r[3], r[4], r[5], r[6], r[7]], [105, 101, 5, 2, 101 + 5 + 2]);
});
t('Van History: a fleet edit saved on the page counts as the fleet the tool holds', () => {
  const ctx = { snap: AS.VT_SNAPSHOT, commitments: [], vanList: [], existing: {}, recorded: 'T', state: { stations: { DII5: { fleet: { owned: 4, branded: { rivian: 30 } } } } } };
  const r = AS.vtHistoryRows_('2026-12-20', ctx).find((x) => x[0] === 'DII5'); assert.strictEqual(r[8], 30); assert.strictEqual(r[12], 4); assert.ok(/saved fleet edits/.test(r[19]));
});
t('GS and engine agree on the vans held in a week (snapshot fleet, every station, W50 to W10)', () => {
  ['DII5', 'DII4'].forEach((st) => D.weeks.forEach((w) => {
    const g = AS.vtOnHand_(AS.VT_SNAPSHOT.stations[st], w.start), e = VP.onHandWeek(D.stations[st], w.start); assert.deepStrictEqual(g, e, st + ' ' + w.code);
  }));
});
t('GS reads a Cortex Vehicles export the same way as the engine (cohorts, branded types, owned), both stations', () => {
  ['DII5', 'DII4'].forEach((st) => { const g = AS.vtFleetFromRows_(csvRows, st), e = VP.fleetFromRows(csvRows, st);
    assert.deepStrictEqual(g.branded, e.branded); assert.strictEqual(g.owned, e.owned); assert.deepStrictEqual(g.cohorts.map((c) => [c.vendor, c.kind, c.end, c.count]).sort(), e.cohorts.map((c) => [c.vendor, c.kind, c.end, c.count]).sort());
    [ '2026-12-13', '2027-01-10' ].forEach((wk) => assert.deepStrictEqual(AS.vtOnHand_(g, wk), VP.onHandWeek(e, wk))); });
  const withList = AS.vtHistoryRows_('2026-12-20', { snap: AS.VT_SNAPSHOT, commitments: [], vanList: csvRows, state: {}, existing: {}, recorded: 'T' })[0]; assert.ok(/Van List tab/.test(withList[19]));
});
t('history pricing = the forecast pricing: W50 hold numbers from compute() equal history() of the same week (pay, rent, insurance)', () => {
  ['DII5', 'DII4'].forEach((st) => {
    const inp = VP.merge(VP.defaults(D, st), {}), res = VP.compute(inp), w = res.rows[0], c = VP.onHandWeek(D.stations[st], w.start);
    const row = { station: st, code: w.code, weekOf: w.start, routes: w.routes, efr: w.efr, rivian: c.rivian, std: c.std, cdv: c.cdv, lmr: c.lmr, owned: c.owned, budget: c.budget, merchants: c.merchants, other: c.other, leasedBudget: c.leasedBudget, leasedMerchants: c.leasedMerchants };
    const h = VP.history([row], inp.params)[0], near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, st + ' ' + a + ' vs ' + b);
    near(h.pay, w.holdPay); near(h.rent, w.holdRent); near(h.ins, w.holdIns); near(h.net, w.holdNet); assert.strictEqual(h.vans, res.startFleet.total);
  });
});
t('history: made money / lost, running total, branded rates, EFR fill order (hand-worked example)', () => {
  const P = VP.defaults(D, 'DII5').params;
  const A = { station: 'DII5', code: 'W51', weekOf: '2026-12-13', routes: 100, efr: 60, rivian: 10, std: 5, cdv: 0, lmr: 2, owned: 1, budget: 0, merchants: 50, other: 0, leasedBudget: 0, leasedMerchants: 0 };
  const B = Object.assign({}, A, { code: 'W52', weekOf: '2026-12-20', efr: 20 });
  const h = VP.runningTotal(VP.history([B, A], P));       // order given reversed on purpose: rows come back in week order
  assert.deepStrictEqual(h.map((r) => r.code), ['W51', 'W52']);
  const wk = 7 / 30, pay51 = (10 * P.pcs.rivian + 5 * P.pcs.std + 2 * P.pcs.lmr + 1 * P.pcs.dspOwned) * wk + 42 * (P.rentalLine === 'unbranded' ? P.pcs.rentalUnbranded : P.pcs.rentalBranded) * wk;   // 60 EFR slots: 18 branded/LMR/owned + 42 rentals
  assert.ok(Math.abs(h[0].pay - pay51) < 0.01, h[0].pay + ' vs ' + pay51);
  assert.ok(Math.abs(h[0].rent - (50 * P.cost.Merchants + 2 * P.cost.LMR)) < 0.01); assert.ok(Math.abs(h[0].ins - 68 * 12.38 * 7) < 0.01);
  assert.ok(h[0].net > 0 && h[1].net < h[0].net); assert.ok(Math.abs(h[1].running - (h[0].net + h[1].net)) < 0.01);
  assert.strictEqual(P.rentalLine, 'branded');
});
t('history: Both = the two stations summed by week; a week only one station has says stations = 1', () => {
  const P5 = VP.defaults(D, 'DII5').params, P4 = VP.defaults(D, 'DII4').params;
  const a = VP.history([{ station: 'DII5', code: 'W51', weekOf: '2026-12-13', routes: 100, efr: 60, rivian: 10, merchants: 40 }, { station: 'DII5', code: 'W52', weekOf: '2026-12-20', routes: 90, efr: 50, rivian: 10, merchants: 40 }], P5);
  const b = VP.history([{ station: 'DII4', code: 'W51', weekOf: '2026-12-13', routes: 30, efr: 20, rivian: 5, budget: 10 }], P4);
  const C = VP.combineHistory([a, b]); assert.strictEqual(C.length, 2); assert.strictEqual(C[0].stations, 2); assert.strictEqual(C[1].stations, 1);
  assert.ok(Math.abs(C[0].net - (a[0].net + b[0].net)) < 0.01); assert.strictEqual(C[0].comp.vBudget, 10); assert.strictEqual(C[0].comp.vMerch, 40);
});
t('the Cortex pull report records Van History after writing Route Commitments, and VanTool.gs has the function it calls', () => {
  const cp = fs.readFileSync('/workspace/brdz-offer-cortex/next/apps-script/CortexPull.NEXT.gs.txt', 'utf8');
  assert.ok(/cpWriteCommitments_\(body\.weeks[\s\S]*?vtHistoryCapture_\(\)/.test(cp)); assert.ok(typeof AS.vtHistoryRows_ === 'function' && /function vtHistoryCapture_\(/.test(fs.readFileSync(path.join(dir, 'apps-script.gs'), 'utf8')));
  assert.ok(/typeof vtHistoryCapture_ === 'function'/.test(cp));
});

/* ---------- round 4: Amazon Fleet dashboard capture ---------- */
const FX = JSON.parse(fs.readFileSync('/workspace/brdz-offer-cortex/next/test/fixture-fleet-2026-12-10.json', 'utf8'));   // 155 vans read from the dashboard 12/10, no VIN/plate/id
const fleetIn = (o) => Object.assign({ capturedAt: '2026-12-16T23:00:00Z', source: 'Fleet dashboard', dash: FX.dash, rows: FX.rows }, o || {});
t('dashboard capture: DII5 108 vans (35 Rivian, 7 Standard, 2 CDV, 2 LMR, 1 owned, 2 Budget, 56 Merchants, 3 leased), DII4 47, each station agrees with its own dashboard tile', () => {
  const c = AS.vtFleetCaptureRows_(fleetIn(), '2026-12-16'); assert.deepStrictEqual(c.notes, []);
  assert.deepStrictEqual(c.counts.map((r) => r[0] + ' ' + r[1] + ' ' + r[2] + ' ' + r[18]), ['DII5 W51 2026-12-13 ok', 'DII4 W51 2026-12-13 ok']);
  assert.deepStrictEqual(c.counts[0].slice(4, 18), [108, 98, 10, 35, 7, 2, 2, 1, 2, 56, 0, 0, 3, 108]); assert.deepStrictEqual(c.counts[1].slice(4, 18), [47, 44, 3, 16, 0, 0, 3, 0, 12, 13, 0, 3, 0, 47]);
  assert.strictEqual(c.vanList.length, 155); assert.deepStrictEqual(c.vanList[0].length, 9);
});
t('dashboard capture: the week is the Detroit date\'s Sunday (Sat 12/19 is still W51, Sun 12/20 is W52); the same week overwrites by key, a new week adds', () => {
  assert.strictEqual(AS.vtFleetCaptureRows_(fleetIn(), '2026-12-19').counts[0][2], '2026-12-13'); assert.strictEqual(AS.vtFleetCaptureRows_(fleetIn(), '2026-12-20').counts[0][2], '2026-12-20');
});
t('dashboard capture: counts equal the engine\'s own reading of the same vans (fleetFromRows), both stations', () => {
  ['DII5', 'DII4'].forEach((st, i) => { const e = VP.onHandWeek(VP.fleetFromRows(FX.rows, st), '2026-12-13', true), c = AS.vtFleetCaptureRows_(fleetIn(), '2026-12-16').counts[i];
    assert.deepStrictEqual([c[7], c[8], c[9], c[10], c[11], c[12], c[13], c[14], c[15], c[16]], [e.rivian, e.std, e.cdv, e.lmr, e.owned, e.budget, e.merchants, e.other, e.leasedBudget, e.leasedMerchants]); });
});
t('dashboard capture: a station whose list disagrees with the dashboard tile is not used and the Van List tab is left alone', () => {
  const bad = fleetIn({ dash: { DII5: { registered: 120, grounded: 10 }, DII4: FX.dash.DII4 } }), c = AS.vtFleetCaptureRows_(bad, '2026-12-16');
  assert.deepStrictEqual(c.counts.map((r) => r[0]), ['DII4']); assert.strictEqual(c.vanList, null); assert.ok(c.notes.some((n) => /DII5 MISMATCH dashboard 120 vs list 108/.test(n)) && c.notes.some((n) => /Van List left as it was/.test(n)));
  assert.strictEqual(AS.vtFleetCaptureRows_(fleetIn({ rows: FX.rows.filter((r) => r.stationCode === 'DII5') }), '2026-12-16').vanList, null);   // DII4 missing
  assert.strictEqual(AS.vtFleetCaptureRows_(null, '2026-12-16').counts.length, 0);
});
t('dashboard vans feed the van tool: the Van List rows make DII5 fleet 108 (grounded 10) and DII4 47, with the vendor end dates the engine returns by', () => {
  const rows = AS.vtFleetCaptureRows_(fleetIn(), '2026-12-16').vanList.map((r) => ({ stationCode: r[0], ownershipType: r[1], vehicleProvider: r[2], ownershipStartDate: r[3], ownershipEndDate: r[4], serviceType: r[5], operationalStatus: r[6], status: r[7], asOf: r[8] }));
  const i5 = VP.defaults(D, 'DII5', { vanList: rows }), i4 = VP.defaults(D, 'DII4', { vanList: rows });
  assert.deepStrictEqual([i5.fleet.total, i5.fleet.grounded, i5.fleetSource, i5.fleetVans], [108, 10, 'live', 108]); assert.deepStrictEqual([i4.fleet.total, i4.fleet.grounded], [47, 3]);
  assert.deepStrictEqual(i5.fleet.branded, { rivian: 35, std: 7, cdv: 2 }); assert.ok(i5.fleet.cohorts.length > 3 && i5.fleet.cohorts.every((c) => c.starts.length === c.count));
  assert.strictEqual(i5.fleetAsOf, '2026-12-16T23:00:00Z'); assert.strictEqual(VP.compute(VP.merge(i5, {})).startFleet.total, 108);
});
t('Van History uses the dashboard counts captured during that week, labelled; no capture that week -> the tool fleet, labelled as such', () => {
  const cap = (st, wk, o) => Object.assign({ station: st, weekOf: wk, asOf: '2026-12-17T04:00:00Z', check: 'ok', counts: { rivian: 35, std: 7, cdv: 2, lmr: 2, owned: 1, budget: 2, merchants: 99, other: 0, leasedBudget: 0, leasedMerchants: 3 } }, o || {});
  const base = { snap: AS.VT_SNAPSHOT, commitments: [], vanList: [], state: {}, existing: {}, recorded: 'T' };
  const rows = AS.vtHistoryRows_('2026-12-27', Object.assign({ fleetCounts: [cap('DII5', '2026-12-13')] }, base));   // W51 + W52 ended; only DII5 W51 has a capture
  const get = (st, code) => rows.find((r) => r[0] === st && r[1] === code);
  assert.deepStrictEqual([get('DII5', 'W51')[13], get('DII5', 'W51')[14], get('DII5', 'W51')[18]], [2, 99, 151]);
  assert.ok(/^Fleet dashboard capture 2026-12-17$/.test(get('DII5', 'W51')[19]));
  assert.ok(/^tool fleet, no dashboard capture that week \(tool fleet \(snapshot 12\/7\)\)$/.test(get('DII5', 'W52')[19])); assert.ok(/no dashboard capture that week/.test(get('DII4', 'W51')[19]));
  const bad = AS.vtHistoryRows_('2026-12-20', Object.assign({ fleetCounts: [cap('DII5', '2026-12-13', { check: 'MISMATCH dashboard 120 vs list 108' })] }, base)).find((r) => r[0] === 'DII5');
  assert.ok(/no dashboard capture/.test(bad[19]) && bad[14] !== 99);
  assert.ok(AS.vtCaptureFor_([cap('DII5', '2026-12-13', { check: 'list only' })], 'DII5', '2026-12-13'));
});
t('the Cortex pull report records the Fleet dashboard (before Van History, so a finished week can use this run\'s counts), and a failed read only leaves a note', () => {
  const cp = fs.readFileSync('/workspace/brdz-offer-cortex/next/apps-script/CortexPull.NEXT.gs.txt', 'utf8');
  assert.ok(/vtFleetCapture_\(body\.fleet[\s\S]*?vtHistoryCapture_\(\)/.test(cp)); assert.ok(/typeof vtFleetCapture_ === 'function'/.test(cp)); assert.ok(/fleetNote/.test(cp));
  assert.ok(/Fleet dashboard read failed/.test(AS_SRC) && /function vtFleetCapture_\(/.test(AS_SRC));
});

console.log('\nall ' + n + ' engine/server tests passed');

/* ===== LOOK BACK (12/14): the two weeks that just ended. Hand numbers from the 12/14 reads (Cortex weekly-summary + Fleet dashboard afs-summary). ===== */
{
  const FC = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-fleetcounts-w50.json'), 'utf8'));
  const lbFor = (st, live, today) => { const inp = VP.merge(VP.defaults(D, st, { today: today || '2026-12-14' }), {}); return VP.lookback(D, st, Object.assign({ fleetCounts: FC }, live || {}), inp.params, today || '2026-12-14'); };
  const pick = (r) => [r.code, r.peak, r.sweepers, r.spares, r.shop, r.need, r.efr, r.paidVans, r.overridden, r.vans, Math.round(r.pay), Math.round(r.rent), Math.round(r.ins), Math.round(r.net)];
  t('LOOKBACK: DII5 W49 and W50 match the hand numbers (peak, need, EFR, paid vans, fleet, money)', () => {
    const [a, b] = lbFor('DII5');
    assert.deepStrictEqual(pick(a), ['W49', 96, 5, 2, 6, 109, 101, 101, false, 107, 31529, 19142, 9273, 3114]);
    assert.deepStrictEqual(pick(b), ['W50', 97, 5, 2, 6, 110, 102, 102, false, 109, 31996, 19775, 9446, 2775]);
  });
  t('LOOKBACK: DII4 W49 and W50 match the hand numbers', () => {
    const [a, b] = lbFor('DII4');
    assert.deepStrictEqual(pick(a), ['W49', 37, 2, 2, 3, 44, 40, 40, false, 45, 14196, 9050, 3900, 1246]);
    assert.deepStrictEqual(pick(b), ['W50', 38, 2, 2, 3, 45, 40, 40, false, 50, 13454, 9861, 4333, -740]);
  });
  t('LOOKBACK: peak source and day are listed (Okami Mon 12/7 and Fri 12/11 for DII5 W50; Okami and Actual tie for DII4 W50)', () => {
    const b5 = lbFor('DII5')[1], b4 = lbFor('DII4')[1], a5 = lbFor('DII5')[0];
    assert.deepStrictEqual(b5.peakHits.map(h => h.src + ' ' + h.day), ['Okami Mon', 'Okami Fri']);
    assert.deepStrictEqual(b4.peakHits.map(h => h.src + ' ' + h.day).sort(), ['Actual Mon', 'Actual Wed', 'Okami Mon', 'Okami Wed']);
    assert.deepStrictEqual(a5.peakHits.map(h => h.src + ' ' + h.day), ['Okami Mon']);
    assert.strictEqual(b5.okamiPeak, 97); assert.strictEqual(b5.actualPeak, 90); assert.strictEqual(b5.scheduledPeak, 97);
    assert.strictEqual(lbFor('DII5')[0].scheduledPeak, 100);   // info only: not part of the peak (peak is 96)
  });
  t('LOOKBACK: Flex-up was never captured for these weeks, and the table says so instead of using a number', () => {
    lbFor('DII5').concat(lbFor('DII4')).forEach(r => { assert.strictEqual(r.flexPeak, null); assert.strictEqual(r.flexPublished, false); });
  });
  t('LOOKBACK: actual routes that beat EFR set the paid vans, flagged (DII5 W50 Friday 104 > EFR 102: paid 104, net 2775 + 910 = 3685)', () => {
    const live = { weekActuals: [{ station: 'DII5', code: 'W50', weekOf: '2026-12-06', asOf: '2026-12-14T19:00:00Z', okami: [88, 97, 94, 95, 96, 97, 89], flexUp: [], scheduled: [], completed: [83, 88, 89, 87, 88, 104, 86], efr: 102, efrBase: 100, allowance: 2, supplemental: 0 }] };
    const b = lbFor('DII5', live)[1];
    assert.strictEqual(b.overridden, true); assert.strictEqual(b.paidVans, 104); assert.strictEqual(b.efr, 102);
    assert.strictEqual(b.peak, 104); assert.deepStrictEqual(b.peakHits.map(h => h.src + ' ' + h.day), ['Actual Fri']);
    assert.strictEqual(b.sweepers, 6); assert.strictEqual(b.need, 118);
    assert.strictEqual(Math.round(b.pay), 32906); assert.strictEqual(Math.round(b.net), 3685); assert.strictEqual(Math.round(b.overrideWorth), 910);
    assert.strictEqual(Math.round(b.netAtEfr), 2775);
  });
  t('LOOKBACK: a live Week Actuals row replaces the embedded read; the newest asOf wins', () => {
    const mk = (asOf, efr) => ({ station: 'DII4', code: 'W49', weekOf: '2026-11-29', asOf, okami: [1, 1, 1, 1, 1, 1, 1], completed: [1, 1, 1, 1, 1, 1, 1], efr });
    const a = lbFor('DII4', { weekActuals: [mk('2026-12-14T10:00:00Z', 41), mk('2026-12-15T10:00:00Z', 43)] })[0];
    assert.strictEqual(a.efr, 43); assert.strictEqual(a.peak, 1);
  });
  t('LOOKBACK: a week with no read is reported as missing, with no invented numbers', () => {
    const r = lbFor('DII5', null, '2026-12-10')[0];     // today 12/10: the weeks are W48 (11/22) and W49
    assert.strictEqual(r.code, 'W48'); assert.strictEqual(r.peak, null); assert.strictEqual(r.efr, null); assert.strictEqual(r.paidVans, null); assert.strictEqual(r.net, undefined);
    assert.ok(r.missing.some(m => /no Cortex read/.test(m)) && r.missing.some(m => /EFR/.test(m)) && r.missing.some(m => /fleet on hand/.test(m)));
  });
  t('LOOKBACK: fleet for W49 is the 12/7 export only when it was taken within a week after the week ended; later it is missing', () => {
    assert.ok(/Cortex Vehicles export 12\/7/.test(lbFor('DII5')[0].fleetSource));
    assert.ok(/Fleet dashboard capture 12\/12 \(during the week\)/.test(lbFor('DII5')[1].fleetSource));
    const r = lbFor('DII5', { fleetCounts: [] }, '2026-12-14')[1];   // W50 with no capture and an export from before the week ended
    assert.ok(r.missing.some(m => /fleet on hand/.test(m))); assert.strictEqual(r.net, undefined);
  });
  t('LOOKBACK: Van History row beats the export when there is no capture', () => {
    const h = Object.assign({ station: 'DII5', code: 'W50', weekOf: '2026-12-06', source: 'tool fleet' }, { rivian: 30, std: 0, cdv: 0, lmr: 0, owned: 0, budget: 0, merchants: 0, other: 0, leasedBudget: 0, leasedMerchants: 0 });
    const r = lbFor('DII5', { fleetCounts: [], history: [h] })[1];
    assert.strictEqual(r.vans, 30); assert.ok(/Van History/.test(r.fleetSource));
  });
  t('LOOKBACK: both stations sum week by week (W50 net 2775 − 740 = 2035; W49 3114 + 1246 = 4360; two weeks 6395)', () => {
    const c = VP.combineLookback([lbFor('DII5'), lbFor('DII4')]);
    assert.deepStrictEqual(c.map(r => Math.round(r.net)), [4360, 2035]);
    assert.strictEqual(Math.round(c[0].net + c[1].net), 6395);
    assert.deepStrictEqual([c[1].peak, c[1].need, c[1].efr, c[1].paidVans, c[1].vans], [135, 155, 142, 142, 159]);
  });
  t('LOOKBACK: it rolls forward on its own (today 12/21 looks back at W50 and W51; W51 has no read yet so it is missing)', () => {
    const rs = lbFor('DII5', null, '2026-12-21');
    assert.deepStrictEqual(rs.map(r => r.code), ['W50', 'W51']);
    assert.ok(rs[1].peak === null && rs[1].missing.length > 0);
  });
  t('LOOKBACK: the page uses the same formulas as the plan (sweepers = ceil(peak × %), then + spares + shop)', () => {
    const inp = VP.merge(VP.defaults(D, 'DII5', { today: '2026-12-14' }), { params: { sweeperPct: 10, spares: 3, shop: 4 } });
    const b = VP.lookback(D, 'DII5', { fleetCounts: FC }, inp.params, '2026-12-14')[1];
    assert.strictEqual(b.sweepers, 10); assert.strictEqual(b.need, 97 + 10 + 3 + 4);
  });
}

/* ===== WEEK ACTUALS tab (12/14): Apps Script pure helpers + wiring ===== */
{
  const PAST = JSON.parse(fs.readFileSync('' + path.join(__dirname, 'fixture-past-weeks-2026-12-14.json') + '', 'utf8')).weeks;
  t('WEEK ACTUALS: rows have station, week code, Sunday, 7-day lists, EFR parts and type; a bad row is skipped with a note', () => {
    const r = AS.vtPastRows_(PAST.concat([{ station: 'DII9', weekOf: '2026-12-06', okami: [], completed: [] }, { station: 'DII5', weekOf: '2026-12-07', okami: [1, 2, 3, 4, 5, 6, 7], completed: [1, 2, 3, 4, 5, 6, 7] }, { station: 'DII5', weekOf: '2026-12-13', okami: [1], completed: [1] }]), '2026-12-14T19:00:00Z');
    assert.strictEqual(r.rows.length, 4); assert.strictEqual(r.notes.length, 3);
    const d5w50 = r.rows.find(x => x[0] === 'DII5' && x[2] === '2026-12-06');
    assert.deepStrictEqual(d5w50.slice(0, 4), ['DII5', 'W50', '2026-12-06', '2026-12-14T19:00:00Z']);
    assert.strictEqual(d5w50[4], '88,97,94,95,96,97,89'); assert.strictEqual(d5w50[5], ''); assert.strictEqual(d5w50[7], '83,88,89,87,88,90,86');
    assert.deepStrictEqual(d5w50.slice(8, 14), [102, 100, 2, 0, 'PLANNED', 90]);
  });
  t('WEEK ACTUALS: the list parser keeps blanks as null and reads back what was written', () => {
    assert.deepStrictEqual(AS.vtDaysList_('88,97,,95'), [88, 97, null, 95]); assert.deepStrictEqual(AS.vtDaysList_(''), []); assert.deepStrictEqual(AS.vtDaysList_(83), [83]);
  });
  t('WEEK ACTUALS: the Cortex pull report writes the tab (replace same station+week, keep others), a failed read only leaves a note; Van Planning reads it', () => {
    const cp = fs.readFileSync('/workspace/brdz-offer-cortex/next/apps-script/CortexPull.NEXT.gs.txt', 'utf8');
    assert.ok(/s\.pastNote = typeof vtPastCapture_ === 'function' \? vtPastCapture_\(body\.past \|\| null\)/.test(cp) && /catch \(e4\)/.test(cp) && /pastNote: s\.pastNote/.test(cp));
    assert.ok(/out\.weekActuals = vtReadActuals_\(\)/.test(AS_SRC) && /if \(!mine && String\(r\[iS\]\)\.trim\(\)\) keep\.push/.test(AS_SRC.slice(AS_SRC.indexOf('function vtPastCapture_'))));
    assert.ok(/function vtPastCapture_[\s\S]*?catch \(err\) \{ return 'Week Actuals not recorded/.test(AS_SRC));
  });
}
