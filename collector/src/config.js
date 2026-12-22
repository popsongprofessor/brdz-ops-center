'use strict';
// Shared settings for the collector. No secrets here: those live in .env on the Mac mini.
const path = require('path'), os = require('os');

const COMPANY_ID = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const STATIONS = {
  DII5: { sa: 'ee398185-5f7b-4242-b63b-7defc3651b01', tz: 'America/New_York', zone: 'ET' },
  DII4: { sa: '010acaed-66b1-44e8-983f-2165ee4604e3', tz: 'America/Chicago', zone: 'CT' }
};
const CORTEX = 'https://logistics.amazon.com';
const routesUrl = (st, day) => `${CORTEX}/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${day}&serviceAreaId=${STATIONS[st].sa}`;
const FLEET_URL = `${CORTEX}/fleet-management?navMenuVariant=external`;

// Grok's tested tool code, reused as-is so the new collector produces the same output as the old routines.
const LEGACY = path.resolve(__dirname, '..', '..', 'sites', 'squarespace-blocks', 'ops-center-build');

// Sheets the site already reads (unchanged, so the site keeps working).
const SHEETS = {
  dvic: '1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M',  // "BRDZ DVIC Data": tabs Status + Rows_<station>
  lateRts: '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg', // "BRDZ Late RTS Data": tab Snapshots
  morningCount: '1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs', // "BRDZ Morning Count Data": tabs DII5, DII4
  vanAffinity: '1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0', // "BRDZ Van Affinity Data": tabs Fleet, VanHistory, Status (owned by Clifford's personal Gmail)
  edv: '1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw', // "BRDZ EDV Data": tabs DII5, DII4 (date, builtAt, revision, json)
  signout: { DII5: '1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0', DII4: '1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk' }
};
function fiveMin(from, to) {
  const out = [], hm = s => s.split(':').map(Number).reduce((h, m) => h * 60 + m);
  for (let m = hm(from); m <= hm(to); m += 5) out.push(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`);
  return out;
}
// every 30 min at :15 and :45, station-local, from..to inclusive ("H:MM")
function halfHours(from, to) {
  const out = [], hm = s => s.split(':').map(Number).reduce((h, m) => h * 60 + m);
  for (let m = hm(from); m <= hm(to); m += 30) out.push(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`);
  return out;
}

// Timetable, station-local "H:MM" (24 h). Clifford, 2026-12-16: DVIC at 11:30, 12:00, 12:30, 1:00, 1:30, 2:00 local per station.
const TIMETABLE = [
  // Van Affinity morning Fleet rebuild: one run for both stations (Grok: 7:45 AM ET), keyed on DII5's clock.
  // + evening refresh before the night roster builds (Clifford, 2026-12-17): 5:05 PM ET, ahead of DII5's 5:15 PM roster pull.
  { job: 'van-affinity', stations: ['DII5'], at: ['7:45', '17:05'] },
  // Routes + roster at 8:30-8:45 and 9:00 (DII5) / 9:05 (DII4); reductions from Slack at 8:40, 8:50 and 9:00 / 9:05 (Grok's times).
  { job: 'morning-count', stations: ['DII5'], at: ['8:30', '8:35', '8:40', '8:45', '8:50', '9:00'] },
  { job: 'morning-count', stations: ['DII4'], at: ['8:30', '8:35', '8:40', '8:45', '8:50', '9:05'] },
  // EDV map (Grok: start 8:40, re-check Slack every 3 min to 9:15, revision watch every 15 min to 10:30). Slack-only unless a new file is there.
  { job: 'edv', stations: ['DII5', 'DII4'], at: ['8:40', '8:45', '8:50', '8:55', '9:00', '9:05', '9:10', '9:15', '9:30', '9:45', '10:00', '10:15', '10:30'] },
  // Keep the Rivian FleetOS session warm (it signs out when idle). One quick page visit, nothing read.
  { job: 'fleetos-keepalive', stations: ['DII5'], at: halfHours('6:00', '22:30') },
  // Night-before roster (Dispatch Board): PaceHistory refresh first, then the roster pull every 5 min 5:15-7:00 PM station-local.
  // Lifetime routes (TWF Dashboard, Tenured Workforce DAs): checked daily, written only when a newer week appears.
  { job: 'lifetime-routes', stations: ['DII5'], at: ['6:15'] },
  { job: 'pace-history', stations: ['DII5'], at: ['16:45'] },
  { job: 'roster', stations: ['DII5', 'DII4'], at: fiveMin('17:15', '19:00') },
  // Schedule history for the Dispatch Board's VTO ranking (last 7 days + today, both stations in one run, ET clock):
  // 7:30 AM, then every 15 min 8:00-10:30 AM ET (covers 8:00-9:30 local at both stations).
  { job: 'schedule-history', stations: ['DII5'], at: ['7:30', '8:00', '8:15', '8:30', '8:45', '9:00', '9:15', '9:30', '9:45', '10:00', '10:15', '10:30'] },
  // Late RTS pre-loadout map, right after the 8:45 Morning Count reading (Grok folded it into Morning Count), station-local.
  { job: 'late-rts-pre', stations: ['DII5', 'DII4'], at: ['8:47'] },
  // Day-of-ops pads + waves (Dispatch Board Step 4) from the Amazon Slack day-of-ops xlsx, station-local:
  // DII5 C0-Info 4:00-7:15 AM, Sendout every 5 min 8:30-10:00 ET; DII4 wave sheets every 5 min 7:30-8:30 + 9:45-11:00 ET (= 6:30-7:30 + 8:45-10:00 CT).
  { job: 'day-of-ops', stations: ['DII5'], at: ['4:00', '4:30', '5:30', '6:30', '7:15'].concat(fiveMin('8:30', '10:00')) },   // C0-Info landed as late as 3:46 AM; extra early tries cost one Slack call each
  { job: 'day-of-ops', stations: ['DII4'], at: fiveMin('6:30', '7:30').concat(fiveMin('8:45', '10:00')) },
  // Driver Reminders compile (Grok: 10:30 AM local per station). Practice mode: no phones, no texts.
  { job: 'reminders', stations: ['DII5', 'DII4'], at: ['10:30', '11:45'] },   // 11:45 = CDF re-check (Amazon's CDF post often comes after 10:30)
  // Efficiency Discord posts (Grok/Moonwood), station-local: route plan + opt-in (DII5 10:25 so it goes ahead of the 10:30 reminders
  // capture), ❤️ sign-ups after the opt-in cutoff, end-of-day summary 11:20 PM ET. Leaderboards ride on the Late RTS updates.
  { job: 'eff-morning', stations: ['DII5'], at: ['10:25'] },
  { job: 'eff-morning', stations: ['DII4'], at: ['11:00'] },
  { job: 'eff-signups', stations: ['DII5', 'DII4'], at: ['12:15'] },
  { job: 'eff-eod', stations: ['DII5'], at: ['23:20'] },
  // 9mo weekly pull -> Driver Ranking Scorecard "9mo" + "9mo Detail" (Grok/Aravis times, ET): Tue 9 PM, Wed 8 AM, 12 PM, 1:30 PM, 6 PM.
  { job: 'ninemo-weekly', stations: ['DII5'], at: ['21:00'], dow: [2] },
  { job: 'ninemo-weekly', stations: ['DII5'], at: ['8:00', '12:00', '13:30', '18:00'], dow: [3] },
  { job: 'ninemo-refresh', stations: ['DII5'], at: ['8:00'], dow: [4] },   // Thu: re-read that week (9mo can still fill Safety/CDF late)
  // Van Affinity history: append today's DVIC driver-van rows (Grok: 3:05 PM ET). No browser.
  { job: 'van-history', stations: ['DII5'], at: ['15:05'] },
  { job: 'love-letter', stations: ['DII5', 'DII4'], at: ['22:30', '1:00'] },
  // Offer Forecast / Van Planning Cortex route pull (both stations in one run, ET clock): Wed 9 PM, Thu + Fri 7 AM. Refresh button polled in main.js.
  { job: 'offer-routes', stations: ['DII5'], at: ['21:00'], dow: [3] },
  { job: 'offer-routes', stations: ['DII5'], at: ['7:00'], dow: [4, 5] },
  { job: 'dvic', stations: ['DII5', 'DII4'], at: ['11:30', '12:00', '12:30', '13:00', '13:30', '14:00'] },
  // Late RTS on the road (Grok's windows): DII5 12:15 PM to 10:30 PM ET, DII4 12:15 PM to 11:00 PM CT
  { job: 'late-rts', stations: ['DII5'], at: halfHours('12:15', '22:15') },
  { job: 'late-rts', stations: ['DII4'], at: halfHours('12:15', '22:45') },
  // HR (Grok/Emeth's times, ET): swap collector daily 4:00 PM for both stations (one run, keyed on DII5's clock);
  // write-up collector Mon & Thu 8:52 AM ET (DII4 a few minutes later, same ET time = 7:52 CT).
  { job: 'hr-swaps', stations: ['DII5'], at: ['16:00'] },
  { job: 'hr-callouts', stations: ['DII5'], at: ['8:52'], dow: [1, 4] },
  { job: 'hr-callouts', stations: ['DII4'], at: ['7:55'], dow: [1, 4] },
  // Write-up executor: the Mon & Thu night batch, Tue & Fri 12:05 AM ET (issue approved write-ups in 9mo, texts, dismissals).
  { job: 'hr-writeups-exec', stations: ['DII5'], at: ['0:05'], dow: [2, 5] },
  // Driver list for the Termination Rationale driver search (Cortex Associates, both stations), once a day.
  { job: 'hr-drivers', stations: ['DII5'], at: ['5:40'] },
  // Weekly Ops Manager report (Clifford, 2026-12-21): email Monday 6:00 AM ET about the Sun-Sat week before; the pull runs first.
  { job: 'ops-report-pull', stations: ['DII5'], at: ['5:30'], dow: [1] },
  { job: 'ops-report', stations: ['DII5'], at: ['6:00', '6:20', '7:00'], dow: [1] },
  // Weekly dispatcher red flags (Clifford, 2026-12-21): Monday 6:00 AM ET, both stations in one email to Clifford and Orlando.
  { job: 'dispatch-week', stations: ['DII5'], at: ['6:00', '6:20', '7:00'], dow: [1] },
  // Netradyne hits for Safety Downgrades (Clifford, 2026-12-22), station-local: before the day, mid-afternoon, after routes.
  { job: 'safety-feed', stations: ['DII5', 'DII4'], at: ['6:35', '14:40', '21:50'] }
];

const home = p => String(p || '').replace(/^~(?=\/|$)/, os.homedir());
function env(name, dflt) { const v = process.env[name]; return v === undefined || v === '' ? dflt : v; }

const VAN_AFFINITY = path.join(__dirname, '..', '..', 'tools', 'van-affinity');
module.exports = { VAN_AFFINITY, COMPANY_ID, STATIONS, CORTEX, routesUrl, FLEET_URL, LEGACY, SHEETS, TIMETABLE, home, env };
