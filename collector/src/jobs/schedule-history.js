'use strict';
// Schedule history for the Daily Dispatch Board's VTO ranking ("had VTO in the last 7 days"). Read only.
// Reads the Cortex Scheduling rosters (same in-page API as HR's roster reads) for today and the 7 days before, both stations,
// and replaces the "ScheduleHistory" tab of BRDZ Late RTS Data with one row per block:
//   station, date, driver, tid, kind (shift | block), label (exactly as Cortex names it: VTO, BUD, CALL OUT, Driver ...), status, pulledAt
// kind "shift" = a shift assignment (VTO, CALL OUT, BUD ... live here), "block" = a work-block reservation.
// One run covers both stations so the whole tab is written at once.
const { STATIONS, SHEETS } = require('../config');
const { parts } = require('../time');
const R = require('../hr/rules');
const { fetchRoster } = require('../hr/roster');
const TAB = 'ScheduleHistory', HEAD = ['station', 'date', 'driver', 'tid', 'kind', 'label', 'status', 'pulledAt'], DAYS = 7;

function rowsFor(st, people, from, to, pulledAt) {
  const out = [];
  for (const p of Object.values(people)) {
    const add = (kind, map) => { for (const [d, list] of Object.entries(map || {})) if (d >= from && d <= to) for (const s of list || [])
      out.push([st, d, p.name, String(p.tid || ''), kind, String(s.shiftName || '').trim(), String(s.mappingStatus || ''), pulledAt]); };
    add('shift', p.sh); add('block', p.res);
  }
  return out.sort((a, b) => a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]) || a[4].localeCompare(b[4]));
}

async function run({ browser, sink, log = () => {}, now = Date.now(), origin }) {
  const pulledAt = new Date(now).toISOString(), rows = [], done = [];
  for (const st of ['DII5', 'DII4']) {
    const to = parts(now, STATIONS[st].tz).date, from = R.addDays(to, -DAYS);
    const ros = await fetchRoster(browser, st, from, to, { origin });
    if (ros.signIn) { log(`schedule-history ${st}: Cortex sign-in needed; tab not written`); return { signIn: true }; }
    const r = rowsFor(st, ros.people, from, to, pulledAt);
    if (!r.length) { log(`schedule-history ${st}: no schedule rows ${from}..${to}; tab not written`); return { error: 'no rows for ' + st }; }
    rows.push(...r); done.push(`${st} ${from}..${to}: ${r.length} rows, VTO ${r.filter(x => /^VTO$/i.test(x[5])).length}`);
  }
  await sink.write(SHEETS.lateRts, [{ op: 'replaceRows', tab: TAB, startRow: 1, values: [HEAD, ...rows], width: HEAD.length }], 'schedule-history');
  log('schedule-history: ' + done.join('; '));
  return { rows: rows.length };
}
module.exports = { run, rowsFor, TAB, HEAD };
