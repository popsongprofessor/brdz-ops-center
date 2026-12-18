'use strict';
// HR Job C, write-up collector, Cortex part (Grok/Emeth: tools/hr-tools/ROBOT.md "Job C"). Mon & Thu 8:52 AM ET.
// Finds CALL OUT / NCNS shifts in Cortex, classifies dispatch's comment with Grok's classifyCallout (unclear -> early,
// Clifford Dec 14), skips Log IDs already in the WriteupQueue, and upserts the rest for Sam.
// Not yet here (next step, needs a 9mo sign-in in the collector's Chrome): the window start from the latest 9mo attendance
// write-up, the "already in 9mo" skip, prior write-up counts, and the Unsigned sync. Until then the window is the last
// HR_CALLOUT_DAYS days (default 7) through yesterday, and the rows say the 9mo check is still to do.
const { STATIONS, env } = require('../config');
const { parts } = require('../time');
const R = require('../hr/rules');
const { ALL_WRITEUP } = require('../hr/api');
const { fetchRoster, callouts } = require('../hr/roster');
const { hrContext } = require('../hr/context');

function rowsFor(st, list) {
  const perDriver = {};
  return list.map(c => {
    const k = R.classifyCallout(c.comment), n = (perDriver[c.driver] = (perDriver[c.driver] || 0) + 1);
    return { 'Log ID': `${st}-${c.date}-${c.driver}-${k.code}`, Station: st, Driver: c.driver, 'Incident Date': c.date,
      'Cortex Event': 'CALL OUT: ' + (String(c.comment || '').trim() || '(no note)'),
      '9mo Violation': k.violation, '9mo Level': k.level, Points: String(k.points), 'Prior Attendance Writeups (9mo)': '',
      Notes: [k.unclear ? 'Dispatch comment blank/unclear; treated as an early call-out (Clifford, Dec 14)' : '', '9mo check not done yet (collector)'].filter(Boolean).join(' · '),
      Recommendation: `${k.points}-Point ${k.violation}`, 'Repeat Note': n > 1 ? `${n === 2 ? '2nd' : n === 3 ? '3rd' : n + 'th'} call-out in this window` : '' };
  });
}

async function run({ browser, station, log, dataDir, now = Date.now(), ctx, days = +env('HR_CALLOUT_DAYS', 7) }) {
  const { hr, dryRun } = ctx || hrContext({ dataDir, log });
  const st = station, today = parts(now, STATIONS[st].tz).date, to = R.addDays(today, -1), from = R.addDays(today, -days);
  const q = await hr.list('writeups', ALL_WRITEUP);
  const known = new Set(q.ids || (q.items || []).map(i => i['Log ID']));
  const ros = await fetchRoster(browser, st, from, to);
  if (ros.signIn) { log(`hr-callouts ${st}: Cortex sign-in needed`); return { signIn: true }; }
  const all = rowsFor(st, callouts(ros.people, from, to)), fresh = all.filter(r => !known.has(r['Log ID']));
  if (fresh.length) await hr.upsert('writeups', fresh);
  log(`hr-callouts ${st}: ${from}..${to}: ${all.length} call-out(s), ${fresh.length} new${dryRun ? ' (HR dry run)' : ''}`);
  return { from, to, callouts: all.length, added: fresh.length };
}
module.exports = { run, rowsFor };
