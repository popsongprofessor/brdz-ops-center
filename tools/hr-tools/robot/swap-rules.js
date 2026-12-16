/* =====================================================================
 * BRDZ HR Tools · swap-rules.js   (Node module; no dependencies)
 * Shift-swap checks used by the robot collector (before writing SwapQueue) and the executor
 * (re-check right before changing Cortex). "Strictest wins" (Clifford, Dec 8 2026): every rule
 * from the Claude Task 9 automation AND from the BRDZ policy guide is checked; any hard stop denies.
 *
 * Rules (severity):
 *   giver_has_shift   giver really has a working shift that date ............ deny (flag)
 *   receiver_free     receiver (gainer) already works that day ............... BLOCK   [Task 9 rule 2]
 *   week_40h          > 40 h in the Sun–Sat week after the swap ............... deny    [Task 9 overtime; v1.4.0: Sam may override]
 *   pay_period        trade's two dates fall in different Sun–Sat pay weeks ... deny    [v1.4.0, Clifford Dec 12 2026: Sam may override]
 *   rolling_60h       > 60 h in any rolling 7 days containing the date ........ BLOCK   [policy guide]
 *   rolling_7of7      7 work days in any rolling 7 days ....................... BLOCK   [Task 9 rule 4]
 *   streak_6          > 6 days in a row ...................................... BLOCK   [policy guide]
 *   rolling_6of7      6 of 7 days ............................................ caution [Task 9 rule 5]
 *   callout_week      gainer called out / NCNS earlier that Sun–Sat week ....... deny    [policy guide: no pick-ups rest of week]
 *   giver_block       giver's day has a WORK BLOCK -> robot can't make it ...... manual  [Task 9 rule 6]
 *   hours_known       a day in range has an unknown shift name (hours unknown) . unclear
 *   announcement      manager announcement covering the date (collector adds) .. deny
 * BLOCK = can't be made even if approved (dashboard refuses approval). deny = recommend DENY, Sam may override.
 * v1.4.0 (Clifford, Dec 12 2026): pay period = one Sun–Sat week. A trade across two pay weeks -> recommend DENY (overrideable).
 *   Over 40 h in a Sun–Sat week moved from BLOCK to recommend DENY (overrideable). Hard blocks stay: receiver_free, rolling_60h,
 *   rolling_7of7, streak_6 (and any check a caller marks severity 'block'). 6 of 7 stays a caution ("6-day warning").
 *   evaluateSwap also returns cardState ('approve' | 'warning' | 'deny' | 'block' | 'unclear') and overrideable.
 *   weekStrip(item, schedules, result?, driver?) builds the compact Sun..Sat strip for the dashboard card.
 *   toBool() normalises TRUE / "true" / true / "yes" / 1 (Hard Stop string-vs-boolean fix).
 * Day model: BUD = work day of 2 h. VTO = day off. CALL OUT = day off (and marks callout_week).
 * ===================================================================== */
'use strict';

const DAY = 86400000;
function d2s(d) { return d.toISOString().slice(0, 10); }
function s2d(s) { return new Date(s + 'T00:00:00Z'); }
function addDays(s, n) { return d2s(new Date(s2d(s).getTime() + n * DAY)); }
function dow(s) { return s2d(s).getUTCDay(); }               // 0 = Sunday
function weekStart(s) { return addDays(s, -dow(s)); }        // Sunday
function md(s) { const d = s2d(s); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); }
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function label(s) { return DOW[dow(s)] + ' ' + md(s); }

/** Hours from a Cortex shiftPosition like "Driver • 10:05 AM • 10h" or "… • 8.5h" or "… • 10h 30m". */
function hoursFromPosition(pos) {
  const m = String(pos || '').match(/(\d+(?:\.\d+)?)\s*h(?:\s*(\d+)\s*m)?/i);
  if (!m) return null;
  return +m[1] + (m[2] ? +m[2] / 60 : 0);
}
function startFromPosition(pos) { const m = String(pos || '').match(/(\d{1,2}:\d{2}\s*[AP]M)/i); return m ? m[1].toUpperCase() : ''; }

/**
 * One roster day -> { work, hours, unknown, block, calledOut, shift }.
 * reservations: [{durationInMinutes, serviceTypeName}]  (WORK BLOCKS)
 * shifts:       [{shiftName, shiftPosition, mappingStatus, comment}]  (SHIFTS)
 */
function dayFromRoster(reservations, shifts) {
  const res = (reservations || []);
  const sh = (shifts || []).filter(s => !s.mappingStatus || String(s.mappingStatus).toUpperCase() === 'ACTIVE');
  const day = { work: false, hours: 0, unknown: false, block: res.length > 0, calledOut: false, shift: null, names: [] };
  let shiftHours = null, working = false;
  sh.forEach(s => {
    const name = String(s.shiftName || '').trim(), up = name.toUpperCase();
    day.names.push(name);
    if (up === 'VTO') return;                                     // day off
    if (up === 'CALL OUT' || up === 'NCNS') { day.calledOut = true; return; }
    if (up === 'BUD') { working = true; shiftHours = Math.max(shiftHours || 0, 2); day.shift = day.shift || { name, start: startFromPosition(s.shiftPosition), hours: 2 }; return; }
    const h = hoursFromPosition(s.shiftPosition);
    working = true;
    if (h == null) { day.unknown = true; day.unknownName = name; }
    else shiftHours = Math.max(shiftHours || 0, h);
    if (!day.shift) day.shift = { name, start: startFromPosition(s.shiftPosition), hours: h, position: s.shiftPosition || '' };
  });
  const blockHours = res.reduce((m, r) => Math.max(m, (+r.durationInMinutes || 0) / 60), 0);
  if (day.calledOut && !working) { day.work = false; day.hours = 0; day.block = res.length > 0; return day; }
  if (working) { day.work = true; day.hours = shiftHours != null ? shiftHours : (blockHours || 0); if (shiftHours == null && blockHours) day.unknown = false; }
  else if (res.length) { day.work = true; day.hours = blockHours; }
  return day;
}

function clone(o) { return JSON.parse(JSON.stringify(o || {})); }

/**
 * item: { type: 'Pickup'|'Trade', giver, receiver, swapDate, tradeDate?, announcement? }
 *   Pickup: receiver takes giver's swapDate.  Trade: receiver takes giver's swapDate AND giver takes receiver's tradeDate.
 * schedules: { [driverName]: { 'YYYY-MM-DD': day } } covering at least swapDate-13 .. swapDate+13 (Sun–Sat weeks too).
 * Returns { checks:[{id,label,result,severity,detail,driver}], hardStop, recommendation, reasons, summary }.
 */
function evaluateSwap(item, schedules) {
  const checks = [];
  const add = (id, label, result, severity, detail, driver) => checks.push({ id, label, result, severity, detail: detail || '', driver: driver || '' });
  const before = clone(schedules), after = clone(schedules);
  const legs = [{ from: item.giver, to: item.receiver, date: item.swapDate }];
  if (String(item.type).toLowerCase() === 'trade' && item.tradeDate) legs.push({ from: item.receiver, to: item.giver, date: item.tradeDate });

  // 1. giver has the shift; work-block check; model the move
  legs.forEach(l => {
    const g = (before[l.from] || {})[l.date];
    if (!g || !g.work) add('giver_has_shift', 'Giver has a shift that day', 'fail', 'deny', l.from + ' has no working shift on ' + label(l.date) + ' in Cortex', l.from);
    else add('giver_has_shift', 'Giver has a shift that day', 'pass', 'ok', l.from + ': ' + (g.shift ? g.shift.name + (g.hours ? ' ' + g.hours + 'h' : '') : 'work block') + ' on ' + label(l.date), l.from);
    if (g && g.block) add('giver_block', 'Giver has no work block that day', 'manual', 'manual', l.from + "'s " + label(l.date) + ' has a WORK BLOCK: approving needs a manual work-block change (the robot never unassigns blocks)', l.from);
    after[l.from] = after[l.from] || {}; after[l.to] = after[l.to] || {};
    const hours = g && g.work ? g.hours : 10;
    after[l.from][l.date] = { work: false, hours: 0 };
    l.gainHours = hours;
  });
  // receiver_free must be judged on the BEFORE schedule, but a trade frees the day it gives away
  legs.forEach(l => {
    const r = (before[l.to] || {})[l.date];
    const freedByTrade = legs.some(o => o.from === l.to && o.date === l.date);
    if (r && r.work && !freedByTrade) add('receiver_free', 'Receiver is off that day', 'fail', 'block', l.to + ' already works ' + label(l.date), l.to);
    else add('receiver_free', 'Receiver is off that day', 'pass', 'ok', l.to + ' is off ' + label(l.date), l.to);
  });
  legs.forEach(l => { after[l.to][l.date] = { work: true, hours: l.gainHours, gained: true }; });

  // 2. limits for each driver who gains a day
  legs.forEach(l => {
    const who = l.to, sch = after[who], d = l.date;
    const day = s => sch[s] || { work: false, hours: 0 };
    // unknown hours anywhere we sum
    const ws = weekStart(d), range = [];
    for (let i = -6; i <= 6; i++) range.push(addDays(d, i));
    for (let i = 0; i < 7; i++) if (range.indexOf(addDays(ws, i)) < 0) range.push(addDays(ws, i));
    const unk = range.filter(s => day(s).unknown);
    if (unk.length) add('hours_known', 'All shift lengths known', 'unclear', 'unclear', who + ': unknown shift name on ' + unk.map(s => label(s) + ' (' + (day(s).unknownName || '?') + ')').join(', ') + ' — hours not guessed', who);
    // Sun–Sat 40 h
    let wk = 0; const wkParts = [];
    for (let i = 0; i < 7; i++) { const s = addDays(ws, i); if (day(s).work) { wk += +day(s).hours || 0; wkParts.push(label(s) + ' ' + (+day(s).hours || 0) + 'h'); } }
    wk = Math.round(wk * 100) / 100;
    add('week_40h', 'Not over 40 h in the Sun–Sat week', wk > 40 ? 'fail' : 'pass', wk > 40 ? 'deny' : 'ok',
      who + ' would have ' + wk + ' h Sun ' + md(ws) + '–Sat ' + md(addDays(ws, 6)) + (wkParts.length ? ' (' + wkParts.join(', ') + ')' : '') + (wk > 40 ? ' — over 40 h' : ''), who);
    // rolling windows containing d
    let worst7 = { n: 0 }, worstH = { h: 0 };
    for (let st = -6; st <= 0; st++) {
      const a = addDays(d, st); let n = 0, h = 0;
      for (let i = 0; i < 7; i++) { const s = addDays(a, i); if (day(s).work) { n++; h += +day(s).hours || 0; } }
      if (n > worst7.n) worst7 = { n, a, b: addDays(a, 6) };
      if (h > worstH.h) worstH = { h: Math.round(h * 100) / 100, a, b: addDays(a, 6) };
    }
    add('rolling_7of7', 'Not 7 work days in any 7', worst7.n >= 7 ? 'fail' : 'pass', worst7.n >= 7 ? 'block' : 'ok',
      who + ': most work days in a rolling 7 = ' + worst7.n + (worst7.a ? ' (' + md(worst7.a) + '–' + md(worst7.b) + ')' : ''), who);
    if (worst7.n === 6) add('rolling_6of7', '6 of 7 days', 'caution', 'caution', 'CAUTION – 6 of 7 days (' + md(worst7.a) + '–' + md(worst7.b) + ') for ' + who, who);
    add('rolling_60h', 'Not over 60 h in any 7 days (policy)', worstH.h > 60 ? 'fail' : 'pass', worstH.h > 60 ? 'block' : 'ok',
      who + ': most hours in a rolling 7 days = ' + worstH.h + (worstH.a ? ' h (' + md(worstH.a) + '–' + md(worstH.b) + ')' : ' h'), who);
    // consecutive streak through d
    let lo = d, hi = d;
    while (day(addDays(lo, -1)).work) lo = addDays(lo, -1);
    while (day(addDays(hi, 1)).work) hi = addDays(hi, 1);
    const streak = Math.round((s2d(hi) - s2d(lo)) / DAY) + 1;
    add('streak_6', 'Not more than 6 days in a row (policy)', streak > 6 ? 'fail' : 'pass', streak > 6 ? 'block' : 'ok',
      who + ': ' + streak + ' day(s) in a row (' + md(lo) + '–' + md(hi) + ')', who);
    // call-out earlier in the same week (policy: can't pick up shifts the rest of that week)
    const co = []; for (let s = ws; s < d; s = addDays(s, 1)) if ((before[who] || {})[s] && before[who][s].calledOut) co.push(label(s));
    if (co.length) add('callout_week', 'No call-out earlier this week (policy)', 'fail', 'deny', who + ' called out ' + co.join(', ') + ' — policy: no picking up shifts the rest of that week', who);
  });
  // v1.4.0 pay period (one Sun–Sat week): a trade whose two dates fall in different weeks -> recommend DENY (Sam may override)
  if (legs.length > 1) {
    const w1 = weekStart(item.swapDate), w2 = weekStart(item.tradeDate);
    const span = w => 'Sun ' + md(w) + ' – Sat ' + md(addDays(w, 6));
    if (w1 !== w2) add('pay_period', 'Both shifts in the same Sun–Sat pay period', 'fail', 'deny',
      'Different pay periods — ' + label(item.swapDate) + ' is in ' + span(w1) + ', ' + label(item.tradeDate) + ' is in ' + span(w2));
    else add('pay_period', 'Both shifts in the same Sun–Sat pay period', 'pass', 'ok', 'Same pay period: both shifts are in ' + span(w1));
  }
  if (item.announcement) add('announcement', 'Manager announcement', 'fail', 'deny', String(item.announcement));

  // de-duplicate identical passes per driver
  const seen = {}; const out = checks.filter(c => { const k = c.id + '|' + c.driver + '|' + c.result + '|' + c.detail; if (seen[k]) return false; seen[k] = 1; return true; });
  const has = sev => out.some(c => c.severity === sev);
  const hardStop = has('block');
  let recommendation;
  if (hardStop || has('deny')) recommendation = 'DENY';
  else if (has('unclear')) recommendation = 'UNCLEAR';
  else if (has('caution')) recommendation = 'APPROVE w/ CAUTION';
  else recommendation = 'APPROVE';
  const manual = has('manual');
  const reasons = out.filter(c => ['block', 'deny', 'caution', 'manual', 'unclear'].indexOf(c.severity) >= 0).map(c => (c.severity === 'block' ? "Can't be made: " : '') + c.detail);
  const summary = recommendation + (manual ? ' (needs manual work-block change)' : '') + (reasons.length ? ' – ' + reasons.join('; ') : '');
  const cardState = hardStop ? 'block' : has('deny') ? 'deny' : has('unclear') ? 'unclear' : has('caution') ? 'warning' : 'approve';
  const overrideable = !hardStop && recommendation === 'DENY';
  return { checks: out, hardStop, manual, recommendation, reasons, summary, cardState, overrideable };
}

/** TRUE / "true" / true / "yes" / 1 -> true; everything else false (sheet cells come back as strings or booleans). */
function toBool(v) {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  if (typeof v === 'number') return v !== 0;
  const s = String(v).trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === 'y' || s === '1';
}

/**
 * Compact Sun..Sat strip for one driver's week (default: the receiver, week of swapDate) for the dashboard card.
 * Returns 7 objects: { dow, date, label ('Sun 13'), hours, text ('10h' | 'Off' | '+10h'), state }.
 * state: 'off' | 'work' | 'pickup' (day gained) | 'give' (day given away, trades) | 'warn' (gained day makes 6 of 7) |
 *        'block' (gained day breaks a hard block for this driver).
 * result = evaluateSwap(...) output (computed if omitted).
 */
function weekStrip(item, schedules, result, driver) {
  const res = result || evaluateSwap(item, schedules);
  const who = driver || item.receiver;
  const isTrade = String(item.type).toLowerCase() === 'trade' && item.tradeDate;
  const gains = {}, gives = {};
  if (who === item.receiver) { gains[item.swapDate] = 1; if (isTrade) gives[item.tradeDate] = 1; }
  if (who === item.giver) { gives[item.swapDate] = 1; if (isTrade) gains[item.tradeDate] = 1; }
  const firstGain = Object.keys(gains)[0] || item.swapDate;
  const ws = weekStart(firstGain);
  const mine = res.checks.filter(c => c.driver === who && c.result !== 'pass');
  const blocked = mine.some(c => c.severity === 'block');
  const warned = mine.some(c => c.severity === 'caution');
  const sch = (schedules || {})[who] || {};
  const giverDay = d => { const g = ((schedules || {})[who === item.receiver ? item.giver : item.receiver] || {})[d]; return g && g.work ? +g.hours || 0 : 0; };
  const out = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i), day = sch[d] || { work: false, hours: 0 };
    let state = day.work ? 'work' : 'off', hours = day.work ? +day.hours || 0 : 0, text = day.work ? (hours ? hours + 'h' : 'Work') : 'Off';
    if (gives[d]) { state = 'give'; text = hours ? hours + 'h' : 'Off'; }
    if (gains[d]) {
      hours = giverDay(d) || hours;
      state = blocked ? 'block' : warned ? 'warn' : 'pickup';
      text = hours ? '+' + hours + 'h' : 'Pick up';
    }
    out.push({ dow: DOW[i], date: d, label: DOW[i] + ' ' + s2d(d).getUTCDate(), hours, text, state });
  }
  return out;
}

/**
 * v1.4.1 (Clifford, Dec 12 2026): labeled Sun..Sat strips for the dashboard card, BOTH drivers on a trade.
 * Returns [{ driver, days: [7 day objects] }, ...] — Trade: giver first, then receiver; Pickup: the receiver only.
 * Each driver's days are that driver's own Sun..Sat week around the shift THEY pick up, with their own states
 * (give / pickup / work / off / warn / block). Store this in the row's weekStrip field.
 */
function weekStrips(item, schedules, result) {
  const res = result || evaluateSwap(item, schedules);
  const isTrade = String(item.type).toLowerCase() === 'trade' && item.tradeDate;
  const who = isTrade ? [item.giver, item.receiver] : [item.receiver];
  return who.map(d => ({ driver: d, days: weekStrip(item, schedules, res, d) }));
}

/** Stable queue id: <STATION>-<YYYY-MM-DD>-<Giver>-<Receiver>-<PU|TR> */
function swapId(station, item) {
  return [station, item.swapDate, item.giver, item.receiver, String(item.type).toLowerCase() === 'trade' ? 'TR' : 'PU'].join('-');
}

/** Call-out classification (Task 10 table). Returns {code, violation, level, points, unclear?}.
 * v1.6.1 (Clifford, Dec 14 2026): when the type is unclear (blank, truncated, ambiguous, or both "early" and "late" in the comment)
 * the call-out is treated as an EARLY call-out (ECO), flagged unclear:true. It no longer returns UNK / "Needs Cliff". */
function classifyCallout(comment) {
  const c = String(comment || '').toLowerCase().trim();
  if (/\bncns\b|no[\s-]*call[\s-]*no[\s-]*show/.test(c)) return { code: 'NCNS', violation: 'No-Call-No-Show', level: '2-Point Infraction', points: 2 };
  if (/abandon|walked off|walk off|left route|route unfinished/.test(c)) return { code: 'WOJ', violation: 'Walked off Job', level: '2-Point Infraction', points: 2 };
  const late = /\blate\b/.test(c), early = /\bearly\b/.test(c);
  if (late && !early) return { code: 'LCO', violation: 'Late Call-out', level: '2-Point Infraction', points: 2 };
  if (early && !late) return { code: 'ECO', violation: 'Early Call-out', level: '1-Point Infraction', points: 1 };
  return { code: 'ECO', violation: 'Early Call-out', level: '1-Point Infraction', points: 1, unclear: true };
}

module.exports = { evaluateSwap, dayFromRoster, hoursFromPosition, swapId, classifyCallout, weekStart, addDays, label, toBool, weekStrip, weekStrips };
