'use strict';
// Station-local clock helpers (handles daylight saving through Intl).
function parts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const o = {}; f.formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; });
  return { date: `${o.year}-${o.month}-${o.day}`, h: +o.hour, mi: +o.minute, s: +o.second, mins: +o.hour * 60 + +o.minute };
}
const hm = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const localDate = (ms, tz) => parts(ms, tz).date;
// No-route days (Grok's list, Clifford Dec 6 2026): Jul 4, Thanksgiving, Dec 25, Dec 26, Jan 1.
function noRouteDay(date) {
  const [y, m, d] = date.split('-').map(Number);
  if ((m === 7 && d === 4) || (m === 12 && (d === 25 || d === 26)) || (m === 1 && d === 1)) return true;
  if (m === 11) { const first = new Date(Date.UTC(y, 10, 1)).getUTCDay(); return d === 1 + ((4 - first + 7) % 7) + 21; }
  return false;
}
module.exports = { parts, hm, localDate, noRouteDay };
