// node test/run-tests.js — offline checks for box/push-routes.js (rules) and box/pull-cdp.js (merge). Nothing touches Google, Cortex or Squarespace.
const assert = require('assert');
const { build } = require('../box/push-routes.js');
const { merge } = require('../box/pull-cdp.js');
const sun = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - d.getDay() + 7 * n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
let pass = 0; const t = (n, f) => { f(); pass++; console.log('PASS ' + n); };
const W = (i, o) => Object.assign({ date: sun(i), target: null, scheduled: null, flexUp: null }, o);

t('higher of target and scheduled (clifford 12/7 values)', () => {
  const r = build({ weeks: [W(0, { target: 656, scheduled: 623 }), W(1, { target: 659, scheduled: 688 }), W(2, { target: 425, scheduled: 437 })] });
  assert.deepStrictEqual(r.entries.map((e) => e.routes), [656, 688, 437]); assert.strictEqual(r.skipped.length, 0); assert.strictEqual(r.flags.length, 0);
});
t('blank / "-" scheduled counts as 0 -> target used', () => {
  const r = build({ weeks: [W(3, { target: 416, scheduled: null })] }); assert.strictEqual(r.entries[0].routes, 416); assert.strictEqual(r.entries[0].from, 'Route Target');
});
t('target and scheduled both blank -> skipped', () => {
  const r = build({ weeks: [W(0, { target: 100, scheduled: 90 }), W(4, {})] }); assert.strictEqual(r.entries.length, 1); assert(/both blank/.test(r.skipped[0]));
});
t('flex-up is added to the target, then max with scheduled; week flagged', () => {
  let r = build({ weeks: [W(1, { target: 659, flexUp: 12, scheduled: 650 })] }); assert.strictEqual(r.entries[0].routes, 671); assert(/flex-up 12 added/.test(r.flags[0])); assert.strictEqual(r.entries[0].from, 'Target + Flex Up');
  r = build({ weeks: [W(1, { target: 659, flexUp: 12, scheduled: 688 })] }); assert.strictEqual(r.entries[0].routes, 688); assert.strictEqual(r.flags.length, 1);
});
t('over 3000 is skipped and flagged', () => { const r = build({ weeks: [W(0, { target: 3001 })] }); assert.strictEqual(r.entries.length, 0); assert(/over 3000/.test(r.skipped[0])); });
t('more than 2x up or down vs stored is skipped; 2x exactly is ok; tiny stored values are ignored', () => {
  const prev = { [sun(0)]: 400, [sun(1)]: 400, [sun(2)]: 400, [sun(3)]: 30 };
  const r = build({ weeks: [W(0, { target: 801 }), W(1, { target: 199 }), W(2, { target: 800 }), W(3, { target: 300 })] }, prev);
  assert.deepStrictEqual(r.entries.map((e) => e.routes), [800, 300]); assert.strictEqual(r.skipped.length, 2);
});
t('non-Sunday, past window, non-number are skipped', () => {
  const r = build({ weeks: [W(0, { target: 5 }), { date: '2026-12-09', target: 5 }, W(-5, { target: 5 }), W(1, { target: 'x' })] }); assert.strictEqual(r.entries.length, 1); assert.strictEqual(r.skipped.length, 3);
});
t('read error weeks are skipped', () => { const r = build({ weeks: [W(0, { error: 'no data' })] }); assert.strictEqual(r.entries.length, 0); });
t('domCheck false is flagged but API value used', () => { const r = build({ weeks: [W(0, { target: 100, scheduled: 90, domCheck: false })] }); assert.strictEqual(r.entries[0].routes, 100); assert(/disagreed/.test(r.flags[0])); });

const api = [{ date: sun(0), target: 656, scheduled: 623, flexTypes: [] }, { date: sun(1), target: 659, scheduled: 688, flexTypes: [] }];
t('merge: table agrees -> domCheck true, no flex', () => {
  const m = merge(api, [{ labels: { 'Route Target (Okami)': 656, 'My (DSP) available capacity': 666, 'Scheduled routes': 623, 'Additional associates': 2, 'Completed routes': 83 } }, { labels: { 'Route Target (Okami)': 659, 'Scheduled routes': 688 } }]);
  assert.deepStrictEqual(m.weeks.map((w) => w.domCheck), [true, true]); assert.strictEqual(m.weeks[0].flexUp, null); assert.strictEqual(m.notes.length, 0);
});
t('merge: a "Flex Up" row on the page becomes flexUp; unknown rows and mismatches are noted', () => {
  const m = merge(api, [{ labels: { 'Route Target (Okami)': 656, 'Scheduled routes': 623 } }, { labels: { 'Route Target (Okami)': 659, 'Flex Up': 12, 'Scheduled routes': 690, 'Mystery row': 3 } }]);
  assert.strictEqual(m.weeks[1].flexUp, 12); assert.strictEqual(m.weeks[1].domCheck, false); assert(m.notes.some((n) => /Mystery row/.test(n))); assert(m.notes.some((n) => /differs from API/.test(n)));
});
t('merge: blank scheduled on the page ("-") equals API null', () => {
  const m = merge([{ date: sun(3), target: 416, scheduled: null, flexTypes: [] }], [{ labels: { 'Route Target (Okami)': 416, 'Scheduled routes': null } }]); assert.strictEqual(m.weeks[0].domCheck, true);
});
console.log(`\n${pass} passed`);
