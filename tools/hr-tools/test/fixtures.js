// Fake people only. Builds roster-style schedules and queue items for tests.
const R = require('../robot/swap-rules');
function sched(spec) {            // spec: { 'YYYY-MM-DD': 'D10' | 'BUD' | 'VTO' | 'CO' | 'BLK10' | 'D10+BLK' | '?' }
  const out = {};
  Object.entries(spec).forEach(([d, v]) => {
    const res = [], sh = [];
    if (/BLK(\d+)?/.test(v)) res.push({ durationInMinutes: (+(v.match(/BLK(\d+)/) || [0, 10])[1] || 10) * 60, serviceTypeName: 'Standard Parcel' });
    const m = v.match(/^D(\d+(?:\.\d+)?)/); if (m) sh.push({ shiftName: 'Driver', shiftPosition: 'Driver • 10:05 AM • ' + m[1] + 'h', mappingStatus: 'ACTIVE' });
    if (v === 'BUD') sh.push({ shiftName: 'BUD', shiftPosition: 'BUD • 9:00 AM', mappingStatus: 'ACTIVE' });
    if (v === 'VTO') sh.push({ shiftName: 'VTO', mappingStatus: 'ACTIVE' });
    if (v === 'CO') sh.push({ shiftName: 'CALL OUT', mappingStatus: 'ACTIVE', comment: 'late' });
    if (v === '?') sh.push({ shiftName: 'Mystery Shift', shiftPosition: 'Mystery Shift • 9:00 AM', mappingStatus: 'ACTIVE' });
    out[d] = R.dayFromRoster(res, sh);
  });
  return out;
}
function days(start, list) { const o = {}; list.forEach((v, i) => { if (v) o[R.addDays(start, i)] = v; }); return o; }
// Week of Sun 12/6/2026 .. Sat 12/12, next week to 12/19
const schedules = {
  'Avery Testdriver':  sched(days('2026-12-06', [0, 'D10', 'D10', 0, 'D10', 'D10', 0, 0, 'D10'])),            // gives Fri 12/11
  'Blake Sampleton':   sched(days('2026-12-06', [0, 'D10', 'D10', 'D10', 'D10', 0, 0])),                         // 40h -> +10 = 50 -> BLOCK
  'Casey Mockford':    sched(days('2026-12-06', [0, 0, 'D10', 'D10', 0, 0, 0])),                                 // 20h -> approve
  'Devon Fakerly':     sched(days('2026-12-06', ['D8', 'D8', 'D8', 'D8', 0, 0, 0, 'D8'])),                       // Sun–Wed + gain Fri? caution path below
  'Emery Placeholder': sched(days('2026-12-06', [0, 'D10', 0, 'D10', 'D10', 'D10+BLK', 0])),                     // giver with block Fri
  'Finley Notreal':    sched(days('2026-12-06', [0, 'CO', 0, 0, 0, 0, 0])),                                      // called out Mon
  'Gray Imaginary':    sched(days('2026-12-06', [0, 0, 0, 0, 'D10', 0, 'D10']))                                  // trade partner
};
module.exports = { sched, days, schedules };

function swapRow(station, it, extra) {
  const r = R.evaluateSwap(it, schedules);
  return Object.assign({
    'Item ID': R.swapId(station, it), Station: station, Type: it.type, 'Swap Date': it.swapDate, 'Trade Date': it.tradeDate || '',
    Giver: it.giver, Receiver: it.receiver, Shift: 'Driver 10:05 AM 10h', Request: it.request || (it.giver + ': can anyone take my ' + R.label(it.swapDate) + '? / ' + it.receiver + ': I got it'),
    'Discord Link': 'https://discord.com/channels/1338554115969781834/1338554116175167594/1' + Math.floor(Math.random() * 1e9),
    'Requested At': '2026-12-07T14:02:00', 'Accepted At': '2026-12-07T15:10:00',
    checks: r.checks, 'Hard Stop': r.hardStop, Recommendation: r.recommendation + (r.manual ? ' (needs manual work-block change)' : ''), Reasons: r.reasons.join('; ')
  }, extra || {});
}
function writeupRow(station, date, driver, comment, extra) {
  // v1.6.1: classifyCallout now maps unclear comments to ECO. The backend still has to handle LEGACY 'UNK' rows (written before 1.6.1),
  // so a blank comment here deliberately builds one (tests: 'UNK needs violation+level').
  const c = String(comment || '').trim() === '' ? { code: 'UNK', violation: '', level: '', points: '' } : R.classifyCallout(comment);
  return Object.assign({
    'Log ID': [station, date, driver, c.code].join('-'), Station: station, Driver: driver, 'Incident Date': date,
    'Cortex Event': 'CALL OUT: ' + (comment || '(no note)'), '9mo Violation': c.violation, '9mo Level': c.level, Points: String(c.points),
    'Prior Attendance Writeups (9mo)': '0', Recommendation: c.code === 'UNK' ? 'type unclear – no recommendation' : c.level.replace(' Infraction', '') + ' ' + c.violation
  }, extra || {});
}
module.exports.swapRow = swapRow; module.exports.writeupRow = writeupRow;
