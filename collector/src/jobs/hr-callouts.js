'use strict';
// HR Job C, write-up collector (Grok/Emeth: tools/hr-tools/ROBOT.md "Job C"). Mon & Thu 8:52 AM ET, per station.
//   1. 9mo: this station's Attendance write-ups (station = the driver's station in 9mo people). Window = the day after the
//      latest incident date there, through yesterday (Clifford, Dec 14), so missed days are caught up.
//   2. Cortex: CALL OUT / NCNS shifts in the window, classified with Grok's classifyCallout (unclear -> early, Clifford Dec 14).
//   3. Skip Log IDs already in the queue; "Skipped (already in 9mo)" when 9mo has an Attendance record for that driver + date;
//      prior Attendance write-ups in the last 90 days; repeat note. robotUpsert for Sam.
//   4. Unsigned tab: mirror this station's "Awaiting Signature" write-ups (robotSyncUnsigned; it protects dismissals).
// If 9mo can't be read, the window falls back to the last HR_CALLOUT_DAYS days and the Unsigned mirror is skipped (never sent
// empty, which would clear the tab).
const { STATIONS, env } = require('../config');
const { parts } = require('../time');
const R = require('../hr/rules');
const { ALL_WRITEUP } = require('../hr/api');
const { fetchRoster, callouts } = require('../hr/roster');
const { hrContext } = require('../hr/context');
const { NineMo, matchPerson } = require('../hr/ninemo');
const FIRST_DAY = '2026-11-20';   // Emeth: start here when a station has no Attendance write-ups in 9mo
const MAX_DAYS = 45;

function rowsFor(st, list, nine) {
  const perDriver = {};
  return list.map(c => {
    const k = R.classifyCallout(c.comment), n = (perDriver[c.driver] = (perDriver[c.driver] || 0) + 1);
    const row = { 'Log ID': `${st}-${c.date}-${c.driver}-${k.code}`, Station: st, Driver: c.driver, 'Incident Date': c.date,
      'Cortex Event': 'CALL OUT: ' + (String(c.comment || '').trim() || '(no note)'),
      '9mo Violation': k.violation, '9mo Level': k.level, Points: String(k.points), 'Prior Attendance Writeups (9mo)': '',
      Notes: k.unclear ? 'Dispatch comment blank/unclear; treated as an early call-out (Clifford, Dec 14)' : '',
      Recommendation: `${k.points}-Point ${k.violation}`, 'Repeat Note': n > 1 ? `${n === 2 ? '2nd' : n === 3 ? '3rd' : n + 'th'} call-out in this window` : '' };
    if (nine) {
      const p = matchPerson(nine.people, { name: c.driver, tid: c.tid, station: st });
      if (!p) row.Notes = [row.Notes, 'driver not matched in 9mo'].filter(Boolean).join(' · ');
      else {
        const mine = nine.rows.filter(r => r.driverId === p.id);
        if (mine.some(r => r.incidentDate === c.date)) row.Status = 'Skipped (already in 9mo)';
        const since = R.addDays(c.date, -90);
        row['Prior Attendance Writeups (9mo)'] = String(mine.filter(r => r.incidentDate >= since && r.incidentDate < c.date).length);
      }
    } else row.Notes = [row.Notes, '9mo not checked (could not read 9mo)'].filter(Boolean).join(' · ');
    return row;
  });
}

async function run({ browser, station, log, dataDir, now = Date.now(), ctx, nineOpen = NineMo.open }) {
  const { hr, dryRun } = ctx || hrContext({ dataDir, log });
  const st = station, today = parts(now, STATIONS[st].tz).date, to = R.addDays(today, -1);
  let nine = null, from = R.addDays(today, -(+env('HR_CALLOUT_DAYS', 7))), note = '';
  try {
    const n = await nineOpen(browser);
    try {
      const people = await n.people();
      const rows = (await n.disciplines({ area: 'Attendance' })).filter(r => (people[r.driverId] || {}).station === st);
      nine = { people, rows };
      const latest = rows.map(r => r.incidentDate).filter(Boolean).sort().pop();
      from = latest ? R.addDays(latest, 1) : FIRST_DAY;
      if (from < R.addDays(today, -MAX_DAYS)) from = R.addDays(today, -MAX_DAYS);
      note = `latest 9mo attendance date ${latest || 'none'}`;
      // Unsigned tab mirror: every "Awaiting Signature" write-up of this station, stable id = 9mo record id.
      const unsigned = rows.filter(r => r.status === 'sent').map(r => ({ id: r.id, driver: r.driverName, violation: (r.disciplineSubAreas || []).join(', '),
        level: r.disciplineType || '', incidentDate: r.incidentDate, sentAt: String(r.sentAt || '').slice(0, 19), source: '9mo' }));
      const s = await hr.call('robotSyncUnsigned', { station: st, items: unsigned });
      log(`hr-callouts ${st}: unsigned ${unsigned.length}` + (s.dryRun ? ' (dry run)' : `, kept dismissed ${s.keptDismissed || 0}, removed ${s.removed || 0}`));
    } finally { await n.close(); }
  } catch (e) { log(`hr-callouts ${st}: 9mo not read (${e.message}); using the last ${env('HR_CALLOUT_DAYS', 7)} days`); nine = null; }
  if (from > to) { log(`hr-callouts ${st}: nothing to review (${note})`); return { from, to, callouts: 0, added: 0 }; }
  const q = await hr.list('writeups', ALL_WRITEUP);
  const known = new Set(q.ids || (q.items || []).map(i => i['Log ID']));
  const ros = await fetchRoster(browser, st, from, to);
  if (ros.signIn) { log(`hr-callouts ${st}: Cortex sign-in needed`); return { signIn: true }; }
  const all = rowsFor(st, callouts(ros.people, from, to), nine), fresh = all.filter(r => !known.has(r['Log ID']));
  if (fresh.length) await hr.upsert('writeups', fresh);
  log(`hr-callouts ${st}: ${from}..${to} (${note || 'no 9mo'}): ${all.length} call-out(s), ${fresh.length} new, ${fresh.filter(r => r.Status).length} already in 9mo${dryRun ? ' (HR dry run)' : ''}`);
  return { from, to, callouts: all.length, added: fresh.length };
}
module.exports = { run, rowsFor };
