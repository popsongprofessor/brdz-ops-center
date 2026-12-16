/* Box-side backup watchdog: the pure planning part (no I/O). scripts/watchdog.js runs it every few minutes.
   WHY (Dec 13 2026): runs of the Late RTS routine sometimes start without shell tools, so due leaderboards / text waves were only picked up by the parent.
   WHAT it does:
     - LEADERBOARDS: it can do them itself through the BRDZ Robot bot API (no agent needed). It waits GRACE_MIN after the slot so the routine goes first,
       defers while a Late RTS run holds the lock (runs/LOCK.json younger than LOCK_DEFER_MIN), never touches a slot already posted / missed / failed,
       and gives up (records 'missed', never posts late) once the data is stale or the slot is older than LB_WINDOW_END_MIN.
     - TEXT WAVES: Quo is reachable ONLY through the MCP connector inside an agent run, so the box cannot send them. It writes an OVERDUE marker with the exact pick-up command instead.
       A wave is overdue when its slot passed WAVE_GRACE_MIN ago, nothing is recorded for it (state.waves), texting is LIVE, enrolled drivers exist, it is before the 10:00 PM station cutoff, and it is not older than WAVE_WINDOW_END_MIN.
     - UNRECORDED SENDS: texts still 'sending' after SENDING_STALE_MIN mean a run built the wave and died before recording: OVERDUE item "check Quo, then record".
   Coordination with the routine = the same records: state/<date>-<ST>.json (leaderboards[].status, waves[], texts[]), the 'guard' claim, and the Late RTS lock. */
'use strict';
const E = require('./efficiency.js');
const SCH = require('./schedule.js');
const MIN = 60000;
const CFG = {
  LB_GRACE_MIN: 15,        // routine run gets first go: it starts at slot-15..slot+0 and usually finishes within 15 min
  LB_WINDOW_END_MIN: 40,   // never post a leaderboard later than this after its slot (data must also be < STALE_MIN old: eff.js checkLive)
  LB_GIVE_UP_MIN: 35,      // from here a still-failing leaderboard is recorded 'missed' (never posted late)
  POSTING_STALE_MIN: 10,   // a 'posting' claim older than this is checked against the channel
  LOCK_DEFER_MIN: 25,      // a Late RTS run lock younger than this = the routine is working: wait
  WAVE_GRACE_MIN: 10,
  WAVE_WINDOW_END_MIN: 60,
  SENDING_STALE_MIN: 15,
  CUTOFF_HOUR: 22
};
const slotStr = (S, st) => E.t(S, E.STATIONS[st].tz);

/** Leaderboards the watchdog should try now. Each { station, slot, slotMs, reclaim, giveUp }. */
function leaderboardActions(now, states, ctx) {
  const out = [], day = E.localDate(now, 'America/New_York');
  if (ctx && ctx.lockStartedAt && now - ctx.lockStartedAt < CFG.LOCK_DEFER_MIN * MIN) return out;
  SCH.LEADER_ET.forEach(hhmm => {
    const S = E.wallMs(day, hhmm, 'America/New_York');
    if (now < S + CFG.LB_GRACE_MIN * MIN || now >= S + CFG.LB_WINDOW_END_MIN * MIN) return;
    ['DII5', 'DII4'].forEach(st => {
      const slot = slotStr(S, st), rec = ((states[st] || {}).leaderboards || []).find(x => x.slot === slot);
      if (rec && rec.status !== 'posting' && rec.status !== 'missing') return;                    // posted / missed / failed / deleted: done, never again
      let reclaim = false;
      if (rec && rec.status === 'posting') { if (now - Date.parse(rec.at || 0) < CFG.POSTING_STALE_MIN * MIN) return; reclaim = true; }
      out.push({ station: st, slot, slotMs: S, reclaim, giveUp: now >= S + CFG.LB_GIVE_UP_MIN * MIN });
    });
  });
  return out;
}

/** Everything the box cannot do itself: [{ kind, station, slot, since, text }]. mode = 'live' | 'practice'. */
function overdue(now, states, mode) {
  const items = [];
  ['DII5', 'DII4'].forEach(st => {
    const s = states[st] || {}, tz = E.STATIONS[st].tz, w = SCH.WAVES[st], day = E.localDate(now, tz);
    if (mode === 'live' && (s.enrolled || []).length) {
      for (let h = w.h0; h <= w.h1; h++) {
        if (h >= CFG.CUTOFF_HOUR || E.hour24(now, tz) >= CFG.CUTOFF_HOUR) continue;   // never text after 10:00 PM station time
        const S = E.wallMs(day, String(h).padStart(2, '0') + ':' + w.mm, tz), slot = slotStr(S, st);
        if (now < S + CFG.WAVE_GRACE_MIN * MIN || now >= S + CFG.WAVE_WINDOW_END_MIN * MIN) continue;
        if ((s.waves || []).some(x => x.slot === slot)) continue;
        items.push({ kind: 'wave', station: st, slot, slotMs: S, since: new Date(S).toISOString(),
          text: st + ' ' + slot + ' text wave is OVERDUE (nothing recorded; ' + Math.round((now - S) / MIN) + ' min late). Run it now with Quo (never past 10:00 PM ' + (st === 'DII4' ? 'CT' : 'ET') + '): cd /workspace/brdz-discord-efficiency && EFF_RUN_START=' + S + ' node scripts/discord-tasks.js extras   (it builds the wave and prints LIVE QUO WAVE; send it via Quo, then run the AFTER: record lines it prints)' });
      }
    }
    const stale = (s.texts || []).filter(x => x.status === 'sending' && now - Date.parse(x.at || 0) > CFG.SENDING_STALE_MIN * MIN);
    if (stale.length) {
      const slot = stale[0].slot || '?';
      items.push({ kind: 'sending', station: st, slot, since: stale[0].at, text: st + ' ' + slot + ' wave: ' + stale.length + ' text(s) were claimed as sending ' + Math.round((now - Date.parse(stale[0].at)) / MIN) + '+ min ago and never recorded (' + stale.map(x => x.code).join(', ') + '). Check Quo to see what actually went out, then record each as sent or failed (never resend one that went out): node scripts/eff.js record --station ' + st + ' --what textsSent --status sent|failed --wave <the wave file under out/' + day + '/> --codes <codes>' });
    }
  });
  return items;
}

/** The whole plan for one tick. */
function plan(now, states, ctx) {
  ctx = ctx || {};
  return { leaderboards: leaderboardActions(now, states, ctx), overdue: overdue(now, states, ctx.mode || 'practice') };
}
module.exports = { CFG, plan, leaderboardActions, overdue };
