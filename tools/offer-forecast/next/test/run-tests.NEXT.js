// node next/test/run-tests.NEXT.js — offline checks for the 12/10 NEXT changes. Nothing touches Google, Cortex or Squarespace.
//   box/push-routes.NEXT.js (max-of-three rule, 0 = absent, rolling window), box/pull-cdp.NEXT.js (flex-up row, published weeks),
//   block/offer-forecast-block.NEXT.html forecast math (rolling weeks, year rollover, 15-offer cap, variable week count).
// After deploy (files renamed into box/ and block/), point the three paths below at the deployed names.
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const { build, buildFleet, buildPast } = require('../box/push-routes.NEXT.js');
const { merge, isPublished, publishedCount, parseDashText, fleetRows, fleetChecks, pastSundays } = require('../box/pull-cdp.NEXT.js');
const BLOCK = path.join(__dirname, '../block/offer-forecast-block.NEXT.html');
const OLD_BLOCK = path.join(__dirname, '../../block/offer-forecast-block.READY-TO-PASTE.html');
const sun = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - d.getDay() + 7 * n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
let pass = 0; const t = (n, f) => { f(); pass++; console.log('PASS ' + n); };
const W = (i, o) => Object.assign({ date: sun(i), target: null, scheduled: null, flexUp: null }, o);

/* ---------- push-routes: the route rule ---------- */
t('max of three: Flex-up Route Target wins (DII5 W51 12/10 values 659 / 681 / 668) and is flagged', () => {
  const r = build({ weeks: [W(1, { target: 659, flexUp: 681, scheduled: 668 })] });
  assert.strictEqual(r.entries[0].routes, 681); assert.strictEqual(r.entries[0].from, 'Flex-up Route Target'); assert(r.entries[0].flagged); assert(/Flex-up Route Target 681 is the highest/.test(r.flags[0]));
});
t('max of three: Scheduled wins over target and flex-up; not flagged', () => {
  const r = build({ weeks: [W(1, { target: 659, flexUp: 660, scheduled: 688 })] });
  assert.strictEqual(r.entries[0].routes, 688); assert.strictEqual(r.entries[0].from, 'Scheduled'); assert.strictEqual(r.flags.length, 0);
});
t('max of three: Route Target wins; flex-up is NOT added to the target any more', () => {
  const r = build({ weeks: [W(1, { target: 700, flexUp: 12, scheduled: 650 })] });
  assert.strictEqual(r.entries[0].routes, 700); assert.strictEqual(r.entries[0].from, 'Route Target'); assert.strictEqual(r.flags.length, 0);
});
t('flex-up 0 or blank = absent (the "flex-up row of 0 added" FLAG from 12/10 is gone)', () => {
  const r = build({ weeks: [W(1, { target: 659, flexUp: 0, scheduled: 668 }), W(2, { target: 425, flexUp: null, scheduled: 437 })] });
  assert.deepStrictEqual(r.entries.map((e) => e.routes), [668, 437]); assert.strictEqual(r.flags.length, 0); assert.strictEqual(r.entries[0].flexUp, null);
});
t('ties go to Route Target (no flex-up flag on a tie)', () => {
  const r = build({ weeks: [W(1, { target: 100, flexUp: 100, scheduled: 90 })] }); assert.strictEqual(r.entries[0].from, 'Route Target'); assert.strictEqual(r.flags.length, 0);
});
t('blank / "-" / 0 scheduled is ignored -> target used', () => {
  const r = build({ weeks: [W(3, { target: 416, scheduled: null }), W(4, { target: 464, scheduled: 0 })] }); assert.deepStrictEqual(r.entries.map((e) => e.routes), [416, 464]);
});
t('all three blank or 0 -> skipped', () => {
  const r = build({ weeks: [W(0, { target: 100, scheduled: 90 }), W(4, {}), W(5, { target: 0, scheduled: 0, flexUp: 0 })] }); assert.strictEqual(r.entries.length, 1); assert.strictEqual(r.skipped.length, 2);
});
t('only a flex-up number -> used and flagged', () => { const r = build({ weeks: [W(2, { flexUp: 300 })] }); assert.strictEqual(r.entries[0].routes, 300); assert(r.entries[0].flagged); });
t('rolling window: weeks up to ~30 out are accepted (old 120-day limit dropped W18+); past and too-far weeks skipped', () => {
  const r = build({ weeks: [W(0, { target: 5 }), W(17, { target: 5 }), W(25, { target: 5 }), W(32, { target: 5 }), W(-2, { target: 5 })] });
  assert.deepStrictEqual(r.entries.map((e) => e.date), [sun(0), sun(17), sun(25)]); assert.strictEqual(r.skipped.length, 2);
});
t('over 3000 is skipped and flagged', () => { const r = build({ weeks: [W(0, { target: 3001 })] }); assert.strictEqual(r.entries.length, 0); assert(/over 3000/.test(r.skipped[0])); });
t('more than 2x up or down vs stored is skipped; 2x exactly is ok; tiny stored values are ignored', () => {
  const prev = { [sun(0)]: 400, [sun(1)]: 400, [sun(2)]: 400, [sun(3)]: 30 };
  const r = build({ weeks: [W(0, { target: 801 }), W(1, { target: 199 }), W(2, { target: 800 }), W(3, { target: 300 })] }, prev);
  assert.deepStrictEqual(r.entries.map((e) => e.routes), [800, 300]); assert.strictEqual(r.skipped.length, 2);
});
t('non-Sunday, non-number are skipped', () => {
  const r = build({ weeks: [W(0, { target: 5 }), { date: '2026-12-09', target: 5 }, W(1, { target: 'x' })] }); assert.strictEqual(r.entries.length, 1); assert.strictEqual(r.skipped.length, 2);
});
t('read error weeks are skipped', () => { const r = build({ weeks: [W(0, { error: 'no data' })] }); assert.strictEqual(r.entries.length, 0); });
t('domCheck false is flagged but API value used', () => { const r = build({ weeks: [W(0, { target: 100, scheduled: 90, domCheck: false })] }); assert.strictEqual(r.entries[0].routes, 100); assert(/disagreed/.test(r.flags[0])); });

/* ---------- pull-cdp: reading the page ---------- */
const api = [{ date: sun(0), target: 656, scheduled: 634, flexTypes: [] }, { date: sun(1), target: 659, scheduled: 668, flexTypes: [] }];
t('merge: "Flex-up Route Target" row with "-" Total uses the sum of its day cells (real 12/10 DII5 W51 layout)', () => {
  const m = merge(api, [{ labels: { 'Route Target (Okami)': 656, 'Scheduled routes': 634 }, daily: {} },
    { labels: { 'Route Target (Okami)': 659, 'Flex-up Route Target': null, 'My (DSP) available capacity': 681, 'Scheduled routes': 668, 'Additional associates': null, 'Completed routes': null },
      daily: { 'Flex-up Route Target': 92 + 103 + 101 + 98 + 94 + 99 + 94 } }]);
  assert.strictEqual(m.weeks[0].flexUp, null); assert.strictEqual(m.weeks[1].flexUp, 681); assert.deepStrictEqual(m.weeks[1].flexLabels, ['Flex-up Route Target']);
  assert.deepStrictEqual(m.weeks.map((w) => w.domCheck), [true, true]); assert.strictEqual(m.notes.length, 0);
  assert.strictEqual(build({ weeks: m.weeks }).entries[1].routes, 681);
});
t('merge: a flex row with a numeric Total uses the Total; unknown rows and mismatches are noted', () => {
  const m = merge(api, [{ labels: { 'Route Target (Okami)': 656, 'Scheduled routes': 634 } }, { labels: { 'Route Target (Okami)': 659, 'Flex Up': 12, 'Scheduled routes': 690, 'Mystery row': 3 } }]);
  assert.strictEqual(m.weeks[1].flexUp, 12); assert.strictEqual(m.weeks[1].domCheck, false); assert(m.notes.some((n) => /Mystery row/.test(n))); assert(m.notes.some((n) => /differs from API/.test(n)));
});
t('merge: flex row with no numbers at all -> flexUp null (absent)', () => {
  const m = merge([api[1]], [{ labels: { 'Route Target (Okami)': 659, 'Flex-up Route Target': null, 'Scheduled routes': 668 }, daily: { 'Flex-up Route Target': null } }]); assert.strictEqual(m.weeks[0].flexUp, null);
});
t('merge: blank scheduled on the page ("-") equals API null', () => {
  const m = merge([{ date: sun(3), target: 416, scheduled: null, flexTypes: [] }], [{ labels: { 'Route Target (Okami)': 416, 'Scheduled routes': null } }]); assert.strictEqual(m.weeks[0].domCheck, true);
});
t('published weeks: keeps through the last week with data (W10 3/7/27 appears; empty W11+ dropped)', () => {
  const wk = (t, s) => ({ target: t, scheduled: s });
  assert.strictEqual(publishedCount([wk(656, 634), wk(365, null), wk(null, null), wk(null, null)]), 2);
  assert.strictEqual(publishedCount([wk(1, null), wk(null, null), wk(0, 5), wk(0, 0)]), 3);
  assert.strictEqual(publishedCount([wk(null, null), wk(0, 0)]), 0);
  assert.strictEqual(isPublished({ error: 'no data', target: 5 }), false);
});

/* ---------- block forecast math ---------- */
function loadMath(file) {
  const src = fs.readFileSync(file, 'utf8');
  const a = src.indexOf('function iso(d)'), b = src.indexOf('function partTxt');
  const ctx = { MAX_OFFERS_PER_WEEK: 15, S: () => { throw new Error('S() must not be needed'); } };
  vm.createContext(ctx); vm.runInContext(src.slice(a, b) + ';this.api={iso,parseIso,sundayOf,amzWeek,compute,windowKeys:typeof windowKeys==="function"?windowKeys:null};', ctx);
  const x = ctx.api;   // vm arrays come from another realm; copy them so deepStrictEqual compares values
  return Object.assign({}, x, { compute: (...a) => Array.from(x.compute(...a)), windowKeys: (...a) => Array.from(x.windowKeys(...a)) });
}
const M = loadMath(BLOCK);
const shared = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-shared-2026-12-10.json'), 'utf8')).offerForecast;
const D = (y, m, d) => new Date(y, m - 1, d, 12);
const clone = (x) => JSON.parse(JSON.stringify(x));
const stWith = (weeks, ro, se) => ({ roster: Object.assign({ asOf: '2026-12-06', realFte: 100, trainees: 0, offersInProgress: 0, attritionPerWeek: 0 }, ro || {}),
  settings: Object.assign({ flexUp: 0, sweeperRoutes: 20, buffer: 0, seasonal: 0, daysNormal: 4, daysPeak: 5, traineeRate: 85, offerRate: 50, routesPerFte: 3.2, leadWeeks: 4 }, se || {}), weeks });
const weeksFrom = (y, m, d, list) => { const o = {}; list.forEach((r, i) => { const x = D(y, m, d); x.setDate(x.getDate() + 7 * i); o[M.iso(x)] = { routes: r, src: 'Cortex' }; }); return o; };

t('Amazon week labels and year rollover (W52 -> W53 -> W1; 2027 has no W53)', () => {
  assert.deepStrictEqual([D(2026, 12, 6), D(2026, 12, 20), D(2026, 12, 27), D(2027, 1, 3), D(2027, 2, 28), D(2027, 3, 7), D(2027, 12, 26), D(2028, 1, 2)].map(M.amzWeek),
    ['W50', 'W52', 'W53', 'W1', 'W9', 'W10', 'W52', 'W1']);
});
t('rolling: today Thu 12/10/26 with 14 published weeks -> W50 to W10 (3/7/27) shown', () => {
  const st = stWith(weeksFrom(2026, 12, 6, [656, 668, 437, 416, 464, 404, 386, 380, 378, 393, 360, 379, 365, 365]));
  const rows = M.compute(st, D(2026, 12, 10));
  assert.strictEqual(rows.length, 14); assert.strictEqual(rows[0].key, '2026-12-06'); assert.strictEqual(rows[13].key, '2027-03-07'); assert.strictEqual(M.amzWeek(rows[13].date), 'W10');
});
t('rolling: on Sun 12/13 the finished week (W50) drops off; on Sat 12/12 it is still shown', () => {
  const st = stWith(weeksFrom(2026, 12, 6, [656, 668, 437, 416, 464]));
  assert.strictEqual(M.compute(st, D(2026, 12, 12))[0].key, '2026-12-06');
  const r = M.compute(st, D(2026, 12, 13)); assert.strictEqual(r[0].key, '2026-12-13'); assert.strictEqual(r.length, 4);
});
t('rolling: older weeks in the shared copy are hidden, empty future weeks are not added, gaps are filled', () => {
  const w = weeksFrom(2026, 11, 22, [600, 610, 656, 0, 437]); w['2027-01-31'] = { routes: 0 }; delete w['2026-12-13'];
  const keys = M.windowKeys(w, '2026-12-06');
  assert.deepStrictEqual(keys, ['2026-12-06', '2026-12-13', '2026-12-20']);
  assert.deepStrictEqual(M.windowKeys({}, '2026-12-06'), ['2026-12-06']);
});
t('rolling across New Year: window from W52 2027 runs W52, W1 2028, W2 ... in order', () => {
  const st = stWith(weeksFrom(2027, 12, 19, [300, 300, 300, 300, 300, 300]));
  const rows = M.compute(st, D(2027, 12, 22));
  assert.deepStrictEqual(rows.map((r) => M.amzWeek(r.date)), ['W51', 'W52', 'W1', 'W2', 'W3', 'W4']);
});
t('cap: a huge shortfall suggests 15 (capped, raw number kept); typed numbers above 15 are allowed', () => {
  const st = stWith(weeksFrom(2026, 12, 6, [600, 600, 600, 600, 600, 600, 600, 600]), { realFte: 20 });
  let rows = M.compute(st, D(2026, 12, 10));
  assert.strictEqual(rows[0].suggested, 15); assert(rows[0].capped); assert(rows[0].suggestedRaw > 15); assert.strictEqual(rows[0].offers, 15);
  assert(rows.every((r) => r.suggested <= 15));
  st.weeks['2026-12-06'].offers = 40; rows = M.compute(st, D(2026, 12, 10));
  assert.strictEqual(rows[0].offers, 40); assert.strictEqual(rows[0].manual, 40);
});
t('cap: a small shortfall is not capped', () => {
  const st = stWith(weeksFrom(2026, 12, 6, [200, 200, 200, 200, 260, 260]), { realFte: 66 });
  const rows = M.compute(st, D(2026, 12, 10));
  assert(rows[0].suggested > 0 && rows[0].suggested < 15, 'got ' + rows[0].suggested); assert(!rows[0].capped);
});
t('variable week count: the last 4 rows have no week 4 out -> suggestion 0 and noLook', () => {
  const st = stWith(weeksFrom(2026, 12, 6, [600, 600, 600, 600, 600, 600]), { realFte: 20 });
  const rows = M.compute(st, D(2026, 12, 10));
  assert.deepStrictEqual(rows.map((r) => r.noLook), [false, false, true, true, true, true]);
  assert.deepStrictEqual(rows.slice(2).map((r) => r.suggested), [0, 0, 0, 0]);
});
t('no regression: on the real 12/10 shared copy, uncapped suggestions match the live block exactly', () => {
  const src = fs.readFileSync(OLD_BLOCK, 'utf8'); const a = src.indexOf('function iso(d)'), b = src.indexOf('function partTxt');
  ['DII4', 'DII5'].forEach((stn) => {
    const ctx = { cur: clone(shared[stn]) }; vm.createContext(ctx);
    vm.runInContext('function S(){return cur;}' + src.slice(a, b) + ';this.old=compute();', ctx);
    const nu = M.compute(clone(shared[stn]), D(2026, 12, 10));
    assert.strictEqual(nu.length, ctx.old.length);
    nu.forEach((r, i) => { const o = ctx.old[i]; assert.strictEqual(r.key, o.key); assert.strictEqual(r.suggestedRaw, o.suggested); assert.strictEqual(r.offers, r.capped ? Math.min(o.offers, r.manual !== null ? o.offers : 15) : o.offers); });
    console.log('   ' + stn + ' suggestions now: ' + nu.map((r) => M.amzWeek(r.date) + '=' + r.offers + (r.capped ? '(cap ' + r.suggestedRaw + ')' : '') + (r.manual !== null ? '(typed)' : '')).join(' '));
  });
});
/* ---------- 12/10 Clifford decisions: reset button removed, Chrome extension backup removed, manual Flex-up kept ---------- */
const blockSrc = fs.readFileSync(BLOCK, 'utf8');
t('reset button: "Reset this station to the Staffing Projections sheet" is gone (button, class and handler)', () => {
  assert(!/js-reset"/.test(blockSrc), 'js-reset button/handler still present');
  assert(!/\.js-reset'/.test(blockSrc), 'js-reset handler still present');
  assert(!/Reset this station/i.test(blockSrc) && !/Staffing Projections sheet<\/button>/i.test(blockSrc), 'reset button text still present');
  assert(!/js-import/.test(blockSrc), 'Import routes was removed on 12/12');
  assert(/class="js-reset-off"/.test(blockSrc), 'per-row offers "reset" link must stay');
  assert(/function seed\(\)/.test(blockSrc), 'seed() is shared and must stay');
});
t('Chrome extension backup: nothing in the NEXT block or the other staged NEXT files refers to it', () => {
  const files = [BLOCK, path.join(__dirname, '../HANDOFF.md'), path.join(__dirname, '../apps-script/CortexPull.NEXT.gs.txt'),
    ...fs.readdirSync(path.join(__dirname, '../box')).filter((f) => !f.endsWith('.diff')).map((f) => path.join(__dirname, '../box', f)),   // .diff files quote removed lines
    ...fs.readdirSync(path.join(__dirname, '../routines')).filter((f) => !f.endsWith('.diff')).map((f) => path.join(__dirname, '../routines', f))];
  files.forEach((f) => { const txt = fs.readFileSync(f, 'utf8'); assert(!/extension|brdz-ext|brdz-page/i.test(txt), path.basename(f) + ' still mentions the extension'); });
  assert(!fs.existsSync('/workspace/brdz-ops-center-notes/cortex-sync-extension'), 'extension folder is still in its old place');
  assert(fs.existsSync('/workspace/brdz-ops-center-notes/archive-retired-2026-12-10/cortex-sync-extension/brdz-cortex-sync.zip'), 'archived extension copy missing');
});
t('manual Flex-up column kept: column, per-week input, routes + flex math unchanged; labelled as manual extra on top of Routes', () => {
  assert(/<th title="Your manual extra flex-up[^"]*">Flex-up<\/th>/.test(blockSrc));
  assert(/data-f="flex"/.test(blockSrc) && /f === 'flex'\) w\.flex = \+inp\.value;/.test(blockSrc));
  assert(/routesPerDay = routes \? \(routes \+ flex\) \/ 7 : 0;/.test(blockSrc));
  assert(/The Flex-up column is your own manual extra flex-up, added on top of Routes\./.test(blockSrc));
});
t('job-site links still filled in (SmartRecruiters, Indeed)', () => {
  assert(/var SMARTRECRUITERS_URL = 'https:\/\/www\.smartrecruiters\.com\/app\/jobs\/all';/.test(blockSrc));
  assert(/var INDEED_URL = 'https:\/\/employers\.indeed\.com\/home';/.test(blockSrc));
});

/* ---------- ROUND 3: peak-day routes for Van Planning (same highest-of-three rule on each row's busiest day) ---------- */
t('pull merge carries peakTarget / peakScheduled from the API and peakFlexUp from the page table', () => {
  const m = merge([{ date: sun(1), target: 659, scheduled: 668, peakTarget: 97, peakScheduled: 99, flexTypes: [] }],
    [{ labels: { 'Route Target (Okami)': 659, 'Flex-up Route Target': null, 'Scheduled routes': 668 }, daily: { 'Flex-up Route Target': 681 }, peak: { 'Route Target (Okami)': 97, 'Flex-up Route Target': 100, 'Scheduled routes': 99 } }]);
  assert.deepStrictEqual([m.weeks[0].peakTarget, m.weeks[0].peakScheduled, m.weeks[0].peakFlexUp], [97, 99, 100]);
  assert.strictEqual(m.weeks[0].flexUp, 681); assert.strictEqual(m.weeks[0].target, 659);   // the weekly numbers are untouched
});
t('pull merge without peak data leaves the peak fields null (older page layout)', () => {
  const m = merge([{ date: sun(1), target: 659, scheduled: 668, flexTypes: [] }], []); assert.deepStrictEqual([m.weeks[0].peakTarget, m.weeks[0].peakScheduled, m.weeks[0].peakFlexUp], [null, null, null]);
});
t('push: peak = highest of the three peak-day numbers (DII5 W51 12/10 shape: 97 / 100 / 99 -> 100); weekly routes unchanged', () => {
  const r = build({ weeks: [W(1, { target: 659, flexUp: 681, scheduled: 668, peakTarget: 97, peakFlexUp: 100, peakScheduled: 99 })] });
  assert.strictEqual(r.entries[0].peak, 100); assert.strictEqual(r.entries[0].routes, 681);
});
t('push: peak with only a peak target works; no peak data gives peak null (the week is then left out of Route Commitments)', () => {
  assert.strictEqual(build({ weeks: [W(1, { target: 659, scheduled: 668, peakTarget: 97 })] }).entries[0].peak, 97);
  assert.strictEqual(build({ weeks: [W(1, { target: 659, scheduled: 668 })] }).entries[0].peak, null);
});
t('push sanity guards: a peak above the weekly total, or a peak x 7 far below it, is dropped with a flag (never written to Route Commitments)', () => {
  const hi = build({ weeks: [W(1, { target: 100, scheduled: 90, peakTarget: 150 })] }); assert.strictEqual(hi.entries[0].peak, null); assert(hi.flags.some((f) => /peak-day 150 is above/.test(f)));
  const lo = build({ weeks: [W(1, { target: 659, scheduled: 668, peakTarget: 40 })] }); assert.strictEqual(lo.entries[0].peak, null); assert(lo.flags.some((f) => /peak-day 40 x 7/.test(f)));
});

/* ---------- ROUND 4: Amazon Fleet dashboard read ---------- */
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-fleet-2026-12-10.json'), 'utf8'));
const dashTxt = (st) => fs.readFileSync(path.join(__dirname, 'fixture-fleet-dashtext-' + st + '.txt'), 'utf8');
t('dashboard tiles are read from the page text: DII5 108 registered / 98 operational / 10 grounded / 44 branded / 58 rentals / 2 LMR; DII4 47 / 44 / 3 / 16 / 25 / 3', () => {
  assert.deepStrictEqual(parseDashText(dashTxt('DII5')), { registered: 108, active: 108, operational: 98, grounded: 10, branded: 44, rentals: 58, lmr: 2 });
  assert.deepStrictEqual(parseDashText(dashTxt('DII4')), { registered: 47, active: 47, operational: 44, grounded: 3, branded: 16, rentals: 25, lmr: 3 });
  assert.deepStrictEqual(parseDashText('nothing here'), { registered: null, active: null, operational: null, grounded: null, branded: null, rentals: null, lmr: null });
});
t('fleetRows keeps only the fields the van tool needs: no VIN, plate, name or id; dates cut to yyyy-mm-dd; service type underscores become spaces', () => {
  const r = fleetRows([{ stationCode: 'DII5 ', ownershipType: 'AMAZON_OWNED', vehicleProvider: null, serviceType: 'STANDARD_PARCEL_CUSTOM_DELIVERY_VAN_14FT', operationalStatus: 'GROUNDED', status: 'ACTIVE', ownershipStartDate: '2025-10-30T00:00:00Z', ownershipEndDate: null, vin: 'X', registrationNo: 'Y' }]);
  assert.deepStrictEqual(r, [{ stationCode: 'DII5', ownershipType: 'AMAZON_OWNED', vehicleProvider: '', serviceType: 'STANDARD PARCEL CUSTOM DELIVERY VAN 14FT', operationalStatus: 'GROUNDED', status: 'ACTIVE', ownershipStartDate: '2025-10-30', ownershipEndDate: '' }]);
  assert.ok(FX.rows.every((x) => Object.keys(x).sort().join() === 'operationalStatus,ownershipEndDate,ownershipStartDate,ownershipType,serviceType,stationCode,status,vehicleProvider'));
});
t('fleetChecks: the 12/10 list agrees with both dashboard tiles; a different total, grounded or branded count is reported; missing tiles are reported', () => {
  assert.deepStrictEqual(fleetChecks('DII5', FX.rows, FX.dash.DII5), []); assert.deepStrictEqual(fleetChecks('DII4', FX.rows, FX.dash.DII4), []);
  assert(fleetChecks('DII5', FX.rows, { registered: 111, grounded: 10, branded: 44 }).some((n) => /111 registered vans, the list has 108/.test(n)));
  assert(fleetChecks('DII5', FX.rows, { registered: 108, grounded: 6, branded: 44 }).some((n) => /grounded 6/.test(n)));
  assert(fleetChecks('DII5', FX.rows, {}).some((n) => /tiles not found/.test(n))); assert(fleetChecks('DII9', FX.rows, {}).some((n) => /no vans/.test(n)));
});
t('push buildFleet: a fresh read with both stations is sent as is (no secrets, just rows + tiles)', () => {
  const b = buildFleet({ capturedAt: new Date().toISOString(), source: 'S', dash: FX.dash, rows: FX.rows, notes: [] }); assert(b.fleet); assert.strictEqual(b.fleet.rows.length, 155); assert.deepStrictEqual(b.notes, []);
});
t('push buildFleet: no file, a stale file, a station with no vans, or an absurd row count are NOT sent and leave a note (the route pull goes on)', () => {
  assert.strictEqual(buildFleet(null).fleet, null); assert(/no read/.test(buildFleet(null).notes[0]));
  assert.strictEqual(buildFleet({ capturedAt: '2020-01-01T00:00:00Z', rows: FX.rows }).fleet, null);
  const only5 = buildFleet({ capturedAt: new Date().toISOString(), rows: FX.rows.filter((r) => r.stationCode === 'DII5') }); assert.strictEqual(only5.fleet, null); assert(/DII4/.test(only5.notes[0]));
  assert.strictEqual(buildFleet({ capturedAt: new Date().toISOString(), rows: new Array(700).fill(FX.rows[0]) }).fleet, null);
  assert(buildFleet({ capturedAt: new Date().toISOString(), rows: FX.rows, notes: ['DII5: dashboard grounded 6 differs from the list'] }).notes[0].startsWith('Fleet dashboard: '));
});
t('the fleet read cannot change the route pull: the pull exits on routes only, the fleet read is in its own try/catch and writes fleet-error.json', () => {
  const src = fs.readFileSync(path.join(__dirname, '../box/pull-cdp.NEXT.js'), 'utf8'), push = fs.readFileSync(path.join(__dirname, '../box/push-routes.NEXT.js'), 'utf8');
  assert(/if \(FLEET_ON\) \{[\s\S]*?fleet-error\.json[\s\S]*?try \{\s*const f = await (?:withLimit\()?pullFleet[\s\S]*?catch \(e\) \{[\s\S]*?process\.exit\(bad \? 5 : 0\)/.test(src));
  assert(/fleet-error\.json[\s\S]*Fleet dashboard read failed/.test(push)); assert(!/fleet[^\n]*partial/i.test(push.replace(/\/\/[^\n]*/g, '')));
  assert(/never makes the pull partial|fleet notes never make the pull partial/.test(push));
});

/* ---------- 12/12 Clifford: new KPI cards, Import routes removed, less blank space ---------- */
const src1212 = fs.readFileSync(BLOCK, 'utf8');
function cards1212(rows) {
  // same formulas as renderOffers in the block
  const withRoutes = rows.filter((r) => r.routes);
  const offersNeeded = rows.reduce((a, r) => a + (+r.offers || 0), 0);
  const solved = withRoutes.filter((r) => r.final >= 0).length;
  return { offersNeeded, solved, n: withRoutes.length, pct: withRoutes.length ? Math.round(solved * 100 / withRoutes.length) : null };
}
t('12/12 cards: "Biggest shortfall ahead" and "Actual FTE this week" are gone (labels, elements and code)', () => {
  assert(!/Biggest shortfall ahead/.test(src1212)); assert(!/Actual FTE this week/.test(src1212));
  assert(!/js-c-gap|js-c-fte/.test(src1212));
});
t('12/12 cards: "Offers projected" and "Weeks solved (after offers)" are in the card row, with the code that fills them', () => {
  assert(/<div class="k"[^>]*>Offers projected<\/div><div class="v js-c-offers">/.test(src1212));
  assert(/<div class="k"[^>]*>Weeks solved \(after offers\)<\/div><div class="v js-c-solved">/.test(src1212));
  assert(/var offersNeeded = rows\.reduce\(function \(a, r\) \{ return a \+ \(\+r\.offers \|\| 0\); \}, 0\);/.test(src1212));
  assert(/var solved = withRoutes\.filter\(function \(r\) \{ return r\.final >= 0; \}\)\.length;/.test(src1212));
  assert(/Math\.round\(solved \* 100 \/ withRoutes\.length\) \+ '%'/.test(src1212));
  const cardsHtml = src1212.slice(src1212.indexOf('<div class="bd-cards">'), src1212.indexOf('<div class="bd-tablewrap">'));
  assert.strictEqual((cardsHtml.match(/class="bd-card[ "]/g) || []).length, 4);
});
t('12/12 cards on the 12/10 fixture (today Sat 12/12, week W50): DII5 68 offers needed, 7 of 13 weeks solved = 54%; DII4 34, 10 of 13 = 77%', () => {
  const exp = { DII5: { offersNeeded: 68, solved: 7, n: 13, pct: 54 }, DII4: { offersNeeded: 34, solved: 10, n: 13, pct: 77 } };
  ['DII5', 'DII4'].forEach((stn) => {
    const rows = M.compute(clone(shared[stn]), D(2026, 12, 12));
    assert.deepStrictEqual(cards1212(rows), exp[stn], stn);
    // cross-check: offers needed equals the sum of what the Offers to make column shows; solved equals the green After offers pills
    assert.strictEqual(rows.reduce((a, r) => a + (r.manual !== null ? r.manual : r.suggested), 0), exp[stn].offersNeeded);
    assert.strictEqual(rows.filter((r) => r.routes && !(r.final < 0)).length, exp[stn].solved);
    console.log('   ' + stn + ' After offers: ' + rows.map((r) => M.amzWeek(r.date) + '=' + (Math.round(r.final * 10) / 10)).join(' '));
  });
});
t('12/12 Offers projected: follows a typed number, and uses the capped suggestion (15) rather than the uncapped need', () => {
  const st = stWith(weeksFrom(2026, 12, 6, [600, 600, 600, 600, 600, 600, 600, 600]), { realFte: 20 });
  let rows = M.compute(st, D(2026, 12, 10));
  assert(rows[0].capped && rows[0].suggestedRaw > 15);
  const before = cards1212(rows).offersNeeded;
  assert.strictEqual(before, rows.reduce((a, r) => a + r.suggested, 0));
  st.weeks['2026-12-06'].offers = 40; rows = M.compute(st, D(2026, 12, 10));
  assert.strictEqual(cards1212(rows).offersNeeded, before - 15 + 40);
});
t('12/12 Weeks solved: a week at exactly 0 after offers counts as solved; weeks without routes are left out', () => {
  const rows = [{ routes: 1, offers: 2, final: 0 }, { routes: 1, offers: 0, final: -0.1 }, { routes: 0, offers: 0, final: 5 }, { routes: 1, offers: 3, final: 2 }];
  assert.deepStrictEqual(cards1212(rows), { offersNeeded: 5, solved: 2, n: 3, pct: 67 });
});
t('12/12 Import routes: panel, textarea, Import button, click handler, mergeRoutes and the toast it used are gone; the no-data note no longer mentions it', () => {
  assert(!/Import routes/i.test(src1212));
  assert(!/js-import|js-paste|mergeRoutes|function toast|bd-toast/.test(src1212));
  assert(/<textarea/.test(src1212) === false);
  assert(/or type them into the Routes column\./.test(src1212));
  assert(/data-f="routes"/.test(src1212), 'Routes can still be typed in the table');
});
t('12/12 kept: Refresh from Cortex, SmartRecruiters and Indeed links, manual Flex-up column, per-row offers reset; Reset button and Chrome add-on still gone', () => {
  assert(/class="bd-btn primary js-refresh"/.test(src1212) && /q\('\.js-refresh'\)\.addEventListener\('click', function \(\) \{ refreshAll\(\); \}\);/.test(src1212));
  assert(/var SMARTRECRUITERS_URL = 'https:\/\/www\.smartrecruiters\.com\/app\/jobs\/all';/.test(src1212));
  assert(/var INDEED_URL = 'https:\/\/employers\.indeed\.com\/home';/.test(src1212));
  assert(/<th title="Your manual extra flex-up[^"]*">Flex-up<\/th>/.test(src1212) && /data-f="flex"/.test(src1212));
  assert(/class="js-reset-off"/.test(src1212));
  assert(!/Reset this station/i.test(src1212) && !/brdz-ext/.test(src1212));
});
t('12/12 bottom space: Offer Forecast view gets smaller bottom padding and the empty Squarespace text block below it is hidden only while that view shows', () => {
  assert(/#brdz-dash:has\(> \.bd-body\[data-view="offers"\]:not\(\[hidden\]\)\) \{ padding-bottom: 12px; \}/.test(src1212));
  assert(/#brdz-dash \.bd-body\[data-view="offers"\] \{ padding-bottom: 12px; \}/.test(src1212));
  assert(/\.sqs-block-html:has\(\.sqs-html-content:empty\) \{ display: none !important; \}/.test(src1212));
});

/* ===== ROUND 5 (12/14): the two finished weeks for Van Planning's "Last 2 weeks" ===== */
const PX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-past-weeks-2026-12-14.json'), 'utf8'));
t('past weeks: the two Sundays before this week with their Amazon week number (12/14/2026 -> 11/29 W49, 12/6 W50; year change 1/5/2027 -> 12/20 W52, 12/27 W53)', () => {
  assert.deepStrictEqual(pastSundays(new Date(2026, 11, 14, 15), 2), [{ date: '2026-11-29', year: 2026, weekNo: 49 }, { date: '2026-12-06', year: 2026, weekNo: 50 }]);
  assert.deepStrictEqual(pastSundays(new Date(2027, 0, 5, 9), 2), [{ date: '2026-12-20', year: 2026, weekNo: 52 }, { date: '2026-12-27', year: 2026, weekNo: 53 }]);
  assert.deepStrictEqual(pastSundays(new Date(2027, 0, 12, 9), 2).map((x) => x.weekNo), [53, 1]);
});
t('push buildPast: a fresh read becomes 4 rows (2 stations x 2 weeks) with 7-day lists and EFR parts; nothing else is sent', () => {
  const b = buildPast(Object.assign({}, PX, { capturedAt: new Date().toISOString() })); assert.strictEqual(b.past.length, 4); assert.deepStrictEqual(b.notes, []);
  const r = b.past.find((x) => x.station === 'DII5' && x.weekOf === '2026-12-06');
  assert.deepStrictEqual(r.okami, [88, 97, 94, 95, 96, 97, 89]); assert.deepStrictEqual(r.completed, [83, 88, 89, 87, 88, 90, 86]);
  assert.deepStrictEqual([r.efr, r.efrBase, r.allowance, r.supplemental, r.efrType, r.maxExecuted], [102, 100, 2, 0, 'PLANNED', 90]);
  assert.deepStrictEqual(r.flexUp, []); assert.deepStrictEqual(Object.keys(r).sort(), ['allowance', 'completed', 'efr', 'efrBase', 'efrType', 'flexUp', 'maxExecuted', 'okami', 'scheduled', 'station', 'supplemental', 'weekOf']);
});
t('push buildPast: no file, a stale file, a week without 7 clean days, or a silly EFR are not trusted (note left, route pull goes on)', () => {
  assert.strictEqual(buildPast(null).past, null); assert(/no read/.test(buildPast(null).notes[0]));
  assert.strictEqual(buildPast(PX, new Date(Date.parse(PX.capturedAt) + 3 * 3600e3)).past, null);
  const bad = JSON.parse(JSON.stringify(PX)); bad.capturedAt = new Date().toISOString(); bad.weeks[0].completed = [1, 2, 3]; bad.weeks[1].efr = 99999;
  const b = buildPast(bad); assert.strictEqual(b.past.length, 3); assert(b.notes.some((n) => /no clean 7-day read/.test(n)) && b.notes.some((n) => /EFR 99999 looks wrong/.test(n)));
  assert.strictEqual(b.past.find((x) => x.weekOf === bad.weeks[1].weekOf && x.station === bad.weeks[1].station).efr, null);
});
t('pull-cdp: the past-weeks read is read-only GETs, runs after the routes, writes past-weeks.json / past-error.json, and a failure never changes the exit code; --no-past skips it', () => {
  const src = fs.readFileSync(path.join(__dirname, '../box/pull-cdp.NEXT.js'), 'utf8');
  assert(/const PAST_ON = !opt\('no-past'\)/.test(src) && /weekly-summary\?serviceAreaId=/.test(src) && /afs-summary\?year=/.test(src));
  assert(!/method: *'(POST|PUT|DELETE)'/.test(src.slice(src.indexOf('const PAST_FN'), src.indexOf('async function pullPast'))));
  assert(/if \(PAST_ON\) \{[\s\S]*?past-error\.json[\s\S]*?try \{\s*const f = await (?:withLimit\()?pullPast[\s\S]*?catch \(e\) \{[\s\S]*?process\.exit\(bad \? 5 : 0\)/.test(src));
});
t('push-routes: the report carries `past`; a missing or failed read only adds a note', () => {
  const src = fs.readFileSync(path.join(__dirname, '../box/push-routes.NEXT.js'), 'utf8');
  assert(/weeks: snapshot, fleet, past \}/.test(src) && /Past weeks read failed/.test(src) && /Past weeks: no read this run/.test(src));
});

/* ===== 12/15 hang fix: CDP calls and pull steps have time limits ===== */
t('hang fix: cdp-lite gives every command, the socket open and /json/list a time limit and rejects when the socket closes', () => {
  const src = fs.readFileSync(path.join(__dirname, '../box/cdp-lite.js'), 'utf8');
  assert(/CDP_TIMEOUT_MS/.test(src) && /got no answer within/.test(src) && /ws\.onclose/.test(src) && /did not open within/.test(src) && /AbortController/.test(src));
});
t('hang fix: pull-cdp limits each station read, the fleet read and the past-weeks read, closes leftover tabs, has an overall watchdog, and a failed station counts as bad', () => {
  const src = fs.readFileSync(path.join(__dirname, '../box/pull-cdp.NEXT.js'), 'utf8');
  assert(/withLimit\(pullStation\(br, pick\.port, st, first\), LIMITS\.station/.test(src) && /bad\+\+; continue; \}/.test(src));
  assert(/withLimit\(pullFleet\(br, pick\.port\), LIMITS\.fleet/.test(src) && /withLimit\(pullPast\(br, pick\.port\), LIMITS\.past/.test(src));
  assert(/WATCHDOG/.test(src) && /closeLeftovers/.test(src) && /Target\.closeTarget', \{ targetId \}, 10000\)/.test(src));
});
t('hang fix: live box copies are the same files as the NEXT copies', () => {
  for (const f of ['pull-cdp.js', 'push-routes.js', 'cdp-lite.js']) assert.strictEqual(fs.readFileSync('/workspace/brdz-offer-cortex/box/' + f, 'utf8'), fs.readFileSync(path.join(__dirname, '../box/' + (f === 'cdp-lite.js' ? f : f.replace('.js', '.NEXT.js'))), 'utf8'), f);
});

console.log(`\n${pass} passed`);
