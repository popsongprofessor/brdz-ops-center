/* What the efficiency tool has due at a given moment (pure; no I/O). Used by the morning runs and the Late RTS on-road run's extras hook (every 30 min at :15/:45 ET since Dec 11 2026).
   runStart = when this run started (the Late RTS lock's startedAt); now = current time. */
'use strict';
const E = require('./efficiency.js');
const ET = 'America/New_York';
const LEADER_ET = ['15:15', '18:15', '21:15', '22:30'];            // 3:15, 6:15, 9:15, 10:30 PM ET for BOTH stations (Claude 3B)
const ENROLL_DEADLINE = { DII5: '11:15', DII4: '12:00' };          // station-local (the opt-in text says "by 11:15am" / "by 12:00pm")
// Dec 12 2026 (Clifford): both stations' pace-text waves are on the :30 and go out as ONE combined Quo batch.
// Station-local: DII5 12:30p..9:30p ET, DII4 1:30p..9:30p CT. DII5 hour h ET and DII4 hour h-1 CT are the same instant (12:30p ET has DII5 only, 10:30p ET has DII4 only).
const WAVES = { DII5: { mm: 30, h0: 12, h1: 21 }, DII4: { mm: 30, h0: 13, h1: 21 } };
const MIN = 60000;
const RUN_SPACING_MIN = 30;   // Dec 11 2026: the Late RTS routine fires every 30 min (:15 and :45 ET). Was 15.

function leaderboardsDue(runStart, states) {
  const day = E.localDate(runStart, ET), out = [];
  LEADER_ET.forEach(hhmm => {
    const S = E.wallMs(day, hhmm, ET);
    if (runStart < S || runStart >= S + RUN_SPACING_MIN * MIN) return;  // only the run that starts in the 30 minutes after the slot (state stops a repeat)
    ['DII5', 'DII4'].forEach(st => {
      const slot = E.t(S, E.STATIONS[st].tz), rec = ((states[st] || {}).leaderboards || []).find(x => x.slot === slot);
      if (rec && rec.status === 'posted') return;
      out.push({ station: st, slot, slotMs: S, checkFirst: !!(rec && rec.status === 'posting') });
    });
  });
  return out;
}
function enrollmentsDue(now, states) {
  return ['DII5', 'DII4'].filter(st => {
    const s = states[st] || {}, tz = E.STATIONS[st].tz;
    const dl = E.wallMs(E.localDate(now, tz), ENROLL_DEADLINE[st], tz);
    return now >= dl && s.optIn && s.optIn.status === 'posted' && !s.enrolledAt;
  }).map(st => ({ station: st, messageId: states[st].optIn.messageId || null }));
}
function wavesDue(runStart, states) {
  const out = [];
  ['DII5', 'DII4'].forEach(st => {
    const s = states[st] || {}, tz = E.STATIONS[st].tz, w = WAVES[st], day = E.localDate(runStart, tz);
    if (!(s.enrolled || []).length) return;
    for (let h = w.h0; h <= w.h1; h++) {
      const S = E.wallMs(day, String(h).padStart(2, '0') + ':' + w.mm, tz), slot = E.t(S, tz);
      // the first run that starts from 15 min before the wave to 30 min after it (texts land near the wave time; state stops a repeat).
      // With :15/:45 ET runs: every :30 wave of BOTH stations -> the :15 ET run (or the :45 run if the :15 run was skipped), so both stations are due in the same run and are sent as one batch
      if (runStart < S - 15 * MIN || runStart >= S + RUN_SPACING_MIN * MIN) continue;
      if ((s.waves || []).some(x => x.slot === slot)) continue;
      out.push({ station: st, slot, slotMs: S });
    }
  });
  return out;
}
function due(runStart, now, states) {
  return { leaderboards: leaderboardsDue(runStart, states), enrollments: enrollmentsDue(now, states), waves: wavesDue(runStart, states) };
}
module.exports = { RUN_SPACING_MIN, due, leaderboardsDue, enrollmentsDue, wavesDue, LEADER_ET, ENROLL_DEADLINE, WAVES };
