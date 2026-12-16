const assert = require('assert');
const R = require('../robot/swap-rules');
const { sched, days, schedules } = require('./fixtures');
let pass = 0, fail = 0; const out = [];
function t(name, fn) { try { fn(); pass++; out.push('ok  ' + name); } catch (e) { fail++; out.push('FAIL ' + name + ': ' + e.message); } }
const ev = (it, s) => R.evaluateSwap(it, s || schedules);
const sev = (r, id) => (r.checks.find(c => c.id === id && c.result !== 'pass') || {}).severity;

t('dayFromRoster: BUD = 2h work, VTO off, CALL OUT off+flag, block hours used when no shift', () => {
  assert.deepStrictEqual([R.dayFromRoster([], [{ shiftName: 'BUD' }]).hours, R.dayFromRoster([], [{ shiftName: 'BUD' }]).work], [2, true]);
  assert.strictEqual(R.dayFromRoster([], [{ shiftName: 'VTO' }]).work, false);
  const co = R.dayFromRoster([], [{ shiftName: 'CALL OUT', mappingStatus: 'ACTIVE' }]); assert.strictEqual(co.work, false); assert.strictEqual(co.calledOut, true);
  assert.strictEqual(R.dayFromRoster([{ durationInMinutes: 600 }], []).hours, 10);
  assert.strictEqual(R.dayFromRoster([], [{ shiftName: 'Driver', shiftPosition: 'Driver • 10:05 AM • 10h', mappingStatus: 'INACTIVE' }]).work, false);
  assert.strictEqual(R.hoursFromPosition('Driver • 9:00 AM • 10h 30m'), 10.5);
});
t('Clean pickup -> APPROVE, no hard stop', () => {
  const r = ev({ type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' });
  assert.strictEqual(r.recommendation, 'APPROVE'); assert.strictEqual(r.hardStop, false);
});
t('Receiver already works that day -> hard stop', () => {
  const r = ev({ type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-10' });
  assert.strictEqual(sev(r, 'receiver_free'), 'block'); assert.strictEqual(r.hardStop, true); assert.strictEqual(r.recommendation, 'DENY');
});
t('Over 40h Sun–Sat -> recommend DENY, overrideable (v1.4.0: no longer a hard stop), hours shown', () => {
  const r = ev({ type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-11' });
  assert.strictEqual(sev(r, 'week_40h'), 'deny'); assert.ok(/50 h/.test(r.checks.find(c => c.id === 'week_40h').detail));
  assert.strictEqual(r.hardStop, false); assert.strictEqual(r.recommendation, 'DENY'); assert.strictEqual(r.overrideable, true); assert.strictEqual(r.cardState, 'deny');
});
t('6 of 7 -> caution (APPROVE w/ CAUTION)', () => {
  const s = { G: sched(days('2026-12-06', [0, 0, 0, 0, 0, 'D8', 0])), R: sched(days('2026-12-06', ['D6', 'D6', 'D6', 'D6', 'D6', 0, 0])) };
  const r = ev({ type: 'Pickup', giver: 'G', receiver: 'R', swapDate: '2026-12-11' }, s);
  assert.strictEqual(r.recommendation, 'APPROVE w/ CAUTION', r.summary); assert.ok(r.reasons.some(x => /6 of 7/.test(x)));
});
t('7 of 7 -> hard stop; >6 in a row (policy) also fails', () => {
  const s = { G: sched(days('2026-12-06', [0, 0, 0, 0, 0, 0, 'D4'])), R: sched(days('2026-12-06', ['D5', 'D5', 'D5', 'D5', 'D5', 'D5', 0])) };
  const r = ev({ type: 'Pickup', giver: 'G', receiver: 'R', swapDate: '2026-12-12' }, s);
  assert.strictEqual(sev(r, 'rolling_7of7'), 'block'); assert.strictEqual(sev(r, 'streak_6'), 'block'); assert.strictEqual(r.hardStop, true);
});
t('Policy 60h in rolling 7 days catches a cross-week stretch the 40h week rule misses', () => {
  // Thu–Sat 12/10–12/12: 3x12 = 36h (week 1 total 36) ; Sun 12/13–Tue 12/15: 2x12 + gain 12 on Wed 12/16? use Mon/Tue then gain Wed
  const s = { G: sched(days('2026-12-13', [0, 0, 0, 'D12'])), R: sched(Object.assign(days('2026-12-10', ['D12', 'D12', 'D12']), days('2026-12-14', ['D12', 'D12']))) };
  const r = ev({ type: 'Pickup', giver: 'G', receiver: 'R', swapDate: '2026-12-16' }, s);
  assert.notStrictEqual(sev(r, 'week_40h'), 'block', 'week rule should pass (36h)');
  assert.strictEqual(sev(r, 'rolling_60h'), 'block', r.summary);
});
t('Giver work block -> manual flag, still recommendable', () => {
  const r = ev({ type: 'Pickup', giver: 'Emery Placeholder', receiver: 'Casey Mockford', swapDate: '2026-12-11' });
  assert.strictEqual(sev(r, 'giver_block'), 'manual'); assert.strictEqual(r.manual, true); assert.ok(/manual work-block/.test(r.summary));
});
t('Giver has no shift -> deny (flag), not hard stop', () => {
  const r = ev({ type: 'Pickup', giver: 'Casey Mockford', receiver: 'Gray Imaginary', swapDate: '2026-12-07' });
  assert.strictEqual(sev(r, 'giver_has_shift'), 'deny'); assert.strictEqual(r.recommendation, 'DENY'); assert.strictEqual(r.hardStop, false);
});
t('Call-out earlier that week (policy) -> deny', () => {
  const r = ev({ type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Finley Notreal', swapDate: '2026-12-11' });
  assert.strictEqual(sev(r, 'callout_week'), 'deny'); assert.strictEqual(r.recommendation, 'DENY');
});
t('Trade checks both directions', () => {
  const r = ev({ type: 'Trade', giver: 'Avery Testdriver', receiver: 'Gray Imaginary', swapDate: '2026-12-11', tradeDate: '2026-12-12' });
  assert.ok(r.checks.some(c => c.driver === 'Gray Imaginary' && c.id === 'week_40h'));
  assert.ok(r.checks.some(c => c.driver === 'Avery Testdriver' && c.id === 'week_40h'));
  assert.strictEqual(r.recommendation, 'APPROVE', r.summary);
});
t('Unknown shift name -> UNCLEAR, hours not guessed', () => {
  const s = { G: sched(days('2026-12-06', [0, 0, 0, 0, 0, 'D10', 0])), R: sched(days('2026-12-06', [0, '?', 0, 0, 0, 0, 0])) };
  const r = ev({ type: 'Pickup', giver: 'G', receiver: 'R', swapDate: '2026-12-11' }, s);
  assert.strictEqual(r.recommendation, 'UNCLEAR', r.summary);
});
t('Manager announcement -> deny', () => {
  const r = ev({ type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11', announcement: "Per Orlando's 12/9 post, no swaps for 12/11" });
  assert.strictEqual(r.recommendation, 'DENY');
});
t('swapId + classifyCallout (Task 10 table)', () => {
  assert.strictEqual(R.swapId('DII5', { type: 'Pickup', swapDate: '2026-12-11', giver: 'A B', receiver: 'C D' }), 'DII5-2026-12-11-A B-C D-PU');
  assert.strictEqual(R.classifyCallout('Early Call Out').code, 'ECO'); assert.strictEqual(R.classifyCallout('late call out').points, 2);
  assert.strictEqual(R.classifyCallout('NCNS').code, 'NCNS'); assert.strictEqual(R.classifyCallout('walked off').code, 'WOJ');
  // v1.6.1: unclear (blank / truncated / ambiguous) -> EARLY call-out, flagged unclear
  ['8:30 am Call Out', '', 'Ea', 'early or late?'].forEach(c => { const x = R.classifyCallout(c); assert.strictEqual(x.code, 'ECO'); assert.strictEqual(x.points, 1); assert.strictEqual(x.unclear, true); });
  assert.strictEqual(R.classifyCallout('Early Call Out').unclear, undefined); assert.strictEqual(R.classifyCallout('late call out-Car issues').code, 'LCO');
});

/* ---------- v1.4.0: the 4 dashboard card states, pay period, toBool, weekStrip ---------- */
const CLEAN = { s: { 'Jordan Ellis': sched(days('2026-12-13', [0, 'D10', 'D10', 'D10', 0, 0, 0])), 'Devon Brooks': sched(days('2026-12-13', ['D10', 0, 0, 0, 'D10', 'D10', 'D10'])) },
  it: { type: 'Trade', giver: 'Jordan Ellis', receiver: 'Devon Brooks', swapDate: '2026-12-15', tradeDate: '2026-12-18' } };
const WARN = { s: { 'Quinn Harper': sched(days('2026-12-13', [0, 0, 0, 0, 0, 0, 'D6'])), 'Taylor Morales': sched(days('2026-12-13', ['D6', 'D6', 0, 'D6', 'D6', 'D6', 0])) },
  it: { type: 'Pickup', giver: 'Quinn Harper', receiver: 'Taylor Morales', swapDate: '2026-12-19' } };
const PAY = { s: { 'Casey Rivera': sched(days('2026-12-13', [0, 0, 0, 0, 0, 'D10', 0, 'D10', 0, 0, 0, 'D10'])), 'Morgan Hayes': sched(days('2026-12-13', [0, 0, 0, 0, 0, 0, 'D10', 'D10', 'D10', 'D10', 0, 0])) },
  it: { type: 'Trade', giver: 'Casey Rivera', receiver: 'Morgan Hayes', swapDate: '2026-12-18', tradeDate: '2026-12-21' } };
const OT = { s: { 'Avery Collins': sched(days('2026-12-13', [0, 0, 0, 0, 0, 'D10', 0])), 'Morgan Hayes': sched(days('2026-12-13', ['D10', 'D10', 0, 'D10', 'D10', 0, 0])) },
  it: { type: 'Pickup', giver: 'Avery Collins', receiver: 'Morgan Hayes', swapDate: '2026-12-18' } };
const HARD = { s: { 'Avery Collins': sched(days('2026-12-20', ['D6'])), 'Riley Grant': sched(days('2026-12-14', ['D6', 'D6', 'D6', 'D6', 'D6', 'D6'])) },
  it: { type: 'Pickup', giver: 'Avery Collins', receiver: 'Riley Grant', swapDate: '2026-12-20' } };
t('Card 1 · Clean Approve: same-week trade -> APPROVE, pay_period passes, cardState approve', () => {
  const r = ev(CLEAN.it, CLEAN.s);
  assert.strictEqual(r.recommendation, 'APPROVE', r.summary); assert.strictEqual(r.hardStop, false); assert.strictEqual(r.cardState, 'approve'); assert.strictEqual(r.overrideable, false);
  const pp = r.checks.find(c => c.id === 'pay_period'); assert.ok(pp && pp.result === 'pass' && /Sun 12\/13 – Sat 12\/19/.test(pp.detail), pp && pp.detail);
});
t('Card 2 · 6-day Warning: 6 of 7 -> APPROVE w/ CAUTION, cardState warning, not a block', () => {
  const r = ev(WARN.it, WARN.s);
  assert.strictEqual(r.recommendation, 'APPROVE w/ CAUTION', r.summary); assert.strictEqual(r.cardState, 'warning'); assert.strictEqual(r.hardStop, false);
  assert.strictEqual(sev(r, 'rolling_6of7'), 'caution');
});
t('Card 3a · Overrideable Deny: trade across two Sun–Sat pay periods -> DENY, not hard stop', () => {
  const r = ev(PAY.it, PAY.s);
  assert.strictEqual(sev(r, 'pay_period'), 'deny', r.summary); assert.strictEqual(r.hardStop, false);
  assert.strictEqual(r.recommendation, 'DENY'); assert.strictEqual(r.overrideable, true); assert.strictEqual(r.cardState, 'deny');
  assert.ok(/Different pay periods/.test(r.checks.find(c => c.id === 'pay_period').detail));
  assert.ok(!r.checks.some(c => c.severity === 'block'), 'no block expected: ' + r.summary);
});
t('Card 3b · Overrideable Deny: >40 h in the Sun–Sat week -> DENY, not hard stop', () => {
  const r = ev(OT.it, OT.s);
  assert.strictEqual(sev(r, 'week_40h'), 'deny', r.summary); assert.strictEqual(r.hardStop, false);
  assert.strictEqual(r.overrideable, true); assert.strictEqual(r.cardState, 'deny'); assert.ok(/50 h/.test(r.checks.find(c => c.id === 'week_40h' && c.result === 'fail').detail));
});
t('Card 4 · 7-day Hard Block: 7 days in a row / 7 of 7 -> hard stop, not overrideable, cardState block', () => {
  const r = ev(HARD.it, HARD.s);
  assert.strictEqual(sev(r, 'streak_6'), 'block'); assert.strictEqual(sev(r, 'rolling_7of7'), 'block');
  assert.strictEqual(r.hardStop, true); assert.strictEqual(r.overrideable, false); assert.strictEqual(r.cardState, 'block'); assert.strictEqual(r.recommendation, 'DENY');
});
t('Hard blocks unchanged: receiver_free and rolling_60h still block', () => {
  assert.strictEqual(sev(ev({ type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-10' }), 'receiver_free'), 'block');
  const s = { G: sched(days('2026-12-13', [0, 0, 0, 'D12'])), R: sched(Object.assign(days('2026-12-10', ['D12', 'D12', 'D12']), days('2026-12-14', ['D12', 'D12']))) };
  const r = ev({ type: 'Pickup', giver: 'G', receiver: 'R', swapDate: '2026-12-16' }, s); assert.strictEqual(sev(r, 'rolling_60h'), 'block'); assert.strictEqual(r.hardStop, true);
});
t('Call-out week stays overrideable DENY', () => {
  const r = ev({ type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Finley Notreal', swapDate: '2026-12-11' });
  assert.strictEqual(r.hardStop, false); assert.strictEqual(r.overrideable, true); assert.strictEqual(r.cardState, 'deny');
});
t('toBool: TRUE / "true" / true / "yes" / 1 are true; FALSE / "" / null / "no" / 0 are false', () => {
  [true, 'TRUE', 'true', 'True', ' true ', 'yes', 'Y', 1, '1'].forEach(v => assert.strictEqual(R.toBool(v), true, JSON.stringify(v)));
  [false, 'FALSE', 'false', '', null, undefined, 'no', 0, '0'].forEach(v => assert.strictEqual(R.toBool(v), false, JSON.stringify(v)));
});
t('weekStrip: 7 days Sun..Sat with label/date/state for each card state', () => {
  const ws = (c) => R.weekStrip(c.it, c.s);
  const a = ws(CLEAN); assert.strictEqual(a.length, 7); assert.deepStrictEqual(a.map(d => d.dow), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  assert.strictEqual(a[0].date, '2026-12-13'); assert.strictEqual(a[0].label, 'Sun 13');
  assert.deepStrictEqual(a.map(d => d.state), ['work', 'off', 'pickup', 'off', 'work', 'give', 'work']); assert.strictEqual(a[2].text, '+10h');
  const b = ws(WARN); assert.strictEqual(b[6].state, 'warn'); assert.deepStrictEqual(b.map(d => d.state), ['work', 'work', 'off', 'work', 'work', 'work', 'warn']);
  const d = ws(HARD); assert.strictEqual(d[0].date, '2026-12-20'); assert.strictEqual(d[0].state, 'block'); assert.ok(d.slice(1).every(x => x.state === 'off'));
  const g = R.weekStrip(CLEAN.it, CLEAN.s, null, 'Jordan Ellis'); assert.strictEqual(g[2].state, 'give'); assert.strictEqual(g[5].state, 'pickup');
  assert.ok(a.every(x => ['off', 'work', 'pickup', 'give', 'warn', 'block'].indexOf(x.state) >= 0));
});
t('v1.4.1 weekStrips: a Trade returns BOTH drivers\' labeled strips (giver, then receiver), each with own give/pickup states', () => {
  const ws = R.weekStrips(CLEAN.it, CLEAN.s);
  assert.strictEqual(ws.length, 2);
  assert.deepStrictEqual(ws.map(x => x.driver), ['Jordan Ellis', 'Devon Brooks']);
  ws.forEach(x => { assert.strictEqual(x.days.length, 7); assert.deepStrictEqual(x.days.map(d => d.dow), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']); });
  assert.deepStrictEqual(ws[1].days, R.weekStrip(CLEAN.it, CLEAN.s), 'receiver strip unchanged');
  assert.deepStrictEqual(ws[0].days, R.weekStrip(CLEAN.it, CLEAN.s, null, 'Jordan Ellis'), 'giver strip = giver\'s own week');
  assert.strictEqual(ws[0].days[2].state, 'give'); assert.strictEqual(ws[0].days[5].state, 'pickup');
  assert.strictEqual(ws[1].days[2].state, 'pickup'); assert.strictEqual(ws[1].days[5].state, 'give');
});
t('v1.4.1 weekStrips: a Pickup returns one labeled strip (the receiver); legacy weekStrip still returns the flat 7-day array', () => {
  const ws = R.weekStrips(WARN.it, WARN.s);
  assert.strictEqual(ws.length, 1); assert.strictEqual(ws[0].driver, 'Taylor Morales');
  assert.deepStrictEqual(ws[0].days, R.weekStrip(WARN.it, WARN.s));
  const flat = R.weekStrip(CLEAN.it, CLEAN.s); assert.strictEqual(flat.length, 7); assert.ok(flat[0].dow === 'Sun');
});
console.log(out.join('\n')); console.log(pass + ' pass, ' + fail + ' fail');
require('fs').writeFileSync(__dirname + '/rules-results.txt', out.join('\n') + '\n' + pass + ' pass, ' + fail + ' fail\n');
process.exit(fail ? 1 : 0);
