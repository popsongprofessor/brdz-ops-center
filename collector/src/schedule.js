'use strict';
// Turns the timetable into due jobs. Called every 30 s; each slot fires once per station per day,
// and a slot up to LATE_MIN minutes late (Mac asleep, restart) still fires. Older slots are skipped, not replayed.
const { parts, hm, noRouteDay } = require('./time');
const LATE_MIN = 10;
function dueSlots(timetable, stations, nowMs, fired) {
  const out = [];
  for (const entry of timetable) for (const st of entry.stations) {
    const p = parts(nowMs, stations[st].tz);
    if (noRouteDay(p.date) && !/^(hr-|ops-report)/.test(entry.job)) continue;
    if (entry.dow && !entry.dow.includes(new Date(p.date + 'T12:00:00Z').getUTCDay())) continue;   // 0 = Sunday
    for (const t of entry.at) {
      const m = hm(t), key = `${entry.job}:${st}:${p.date}:${t}`;
      if (fired.has(key)) continue;
      if (p.mins >= m && p.mins <= m + LATE_MIN) out.push({ key, job: entry.job, station: st, slot: t, date: p.date });
    }
  }
  return out;
}
module.exports = { dueSlots, LATE_MIN };
