'use strict';
// Station-local clock helpers (handles daylight saving through Intl).
function parts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const o = {}; f.formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; });
  return { date: `${o.year}-${o.month}-${o.day}`, h: +o.hour, mi: +o.minute, s: +o.second, mins: +o.hour * 60 + +o.minute };
}
const hm = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const localDate = (ms, tz) => parts(ms, tz).date;
module.exports = { parts, hm, localDate };
