/* Pace Check v2 enrichment (pure; no files, no network, no Cortex).
   Takes the v1 output of late-rts/pipeline/pace-check-core.js compute() plus the same Late RTS history record, and adds what Clifford asked for
   on Dec 11 2026 (t9u): long gaps between stops, the pace needed to make 10 hours, and the 60-minute "behind" cutoff. The v1 core is NOT modified. */
'use strict';
const LR = require('../../late-rts/pipeline/late-rts-core.js');
const S = require('../src/pc-shared.js');
const M = 60000, BREAK_GAP_MIN = 25, BREAK_MIN = 30, RTS_CHECKIN_MIN = 15;

/** Long gaps for one route at time T. detail = capture.details[code]. Returns {count, lostMin, longestMin, longestAt (min after midnight), stalledMin, breakAt}. */
function gapsFor(detail, T, mid, cfg) {
  cfg = cfg || S.CFG;
  const drops = (detail.stops || []).slice().sort((a, b) => a.seq - b.seq).filter(x => x.drop);
  const done = drops.filter(x => x.ae && x.ae <= T);
  const out = { count: 0, lostMin: 0, longestMin: 0, longestAt: null, stalledMin: 0, breakAt: null };
  if (done.length < 2) return out;
  const ae = done.map(x => x.ae).sort((a, b) => a - b), pe = drops.map(x => x.pe);
  const g = [];
  for (let i = 1; i < ae.length; i++) g.push({ i, act: (ae[i] - ae[i - 1]) / M, plan: Math.max(0, (pe[i] - pe[i - 1]) / M), at: (ae[i - 1] - mid) / M });
  // the single longest gap of 25+ min is treated as the 30-min break (it can still be "long" if it ran well past 30 min)
  const brk = g.filter(x => x.act >= BREAK_GAP_MIN).sort((a, b) => b.act - a.act)[0];
  if (brk) { brk.act = Math.max(0, brk.act - BREAK_MIN); out.breakAt = Math.round(brk.at); }
  g.forEach(x => {
    const excess = x.act - x.plan;
    if (excess >= cfg.GAP_EXCESS_MIN) { out.count++; out.lostMin += excess; if (x.act + (x === brk ? BREAK_MIN : 0) > out.longestMin) { out.longestMin = x.act + (x === brk ? BREAK_MIN : 0); out.longestAt = x.at; } }
  });
  // still sitting on a stop right now (route not finished): count the current stall too
  if (done.length < drops.length) {
    const nextPlan = Math.max(0, (pe[done.length] - pe[done.length - 1]) / M), idle = (T - ae[ae.length - 1]) / M, ex = idle - nextPlan;
    if (ex >= cfg.GAP_EXCESS_MIN) { out.stalledMin = Math.round(idle); out.count++; out.lostMin += ex; if (idle > out.longestMin) { out.longestMin = idle; out.longestAt = (ae[ae.length - 1] - mid) / M; } }
  }
  out.lostMin = Math.round(out.lostMin); out.longestMin = Math.round(out.longestMin); out.longestAt = out.longestAt == null ? null : Math.round(out.longestAt);
  return out;
}

/** Stops/hr needed from now so the projected clock-out lands on the 10-hour mark. null = cannot make it any more (or nothing left). */
function needSph(r, nowMin) {
  const left = r.total - r.done, tail = (r.driveBack || 0) + RTS_CHECKIN_MIN + (r.brkAdd || 0);
  const avail = (r.limit - tail) - nowMin;
  if (left <= 0 || !(avail > 5)) return null;
  return S.round1(left / (avail / 60));
}

/** v1 compute() output + history record -> v2 output (same shape, more fields). */
function enrich(v1, rec, cfg) {
  cfg = cfg || S.CFG;
  const out = JSON.parse(JSON.stringify(v1));
  const mid = LR.wallToMs(out.date, '12:00 AM', out.tz), cap = rec.capture || {}, capEnd = Date.parse((rec.meta || {}).capturedAt) || null;
  out.v = 2; out.cfg = Object.assign({}, out.cfg, { behindMin: cfg.BEHIND_MIN, cooldownMin: cfg.COOLDOWN_MIN, gapExcessMin: cfg.GAP_EXCESS_MIN, gapReasonMin: cfg.GAP_REASON_MIN });
  let behind = 0, near = 0;
  out.rows.forEach(r => {
    const v = cap.details && cap.details[r.code]; if (!v) return;
    const T = r.T || v.capturedAt || capEnd; if (!T) return;
    if (r.status === 'flag' || r.status === 'watch' || r.status === 'ok') {
      r.gaps = gapsFor(v, T, mid, cfg);
      if (isFinite(r.limit)) r.needSph = needSph(r, (T - mid) / M);
    }
    r.reasonKeys = S.isBehind(r, cfg) || S.isNear(r, cfg) ? S.reasonsFor(r, cfg).map(x => x.key) : undefined;
    if (S.isBehind(r, cfg)) behind++; else if (S.isNear(r, cfg)) near++;
  });
  out.count = Object.assign({}, out.count, { behind, near });
  out.allMsg = '';   // v2: the page builds the Discord text from the rows (first name + last initial)
  return out;
}
module.exports = { gapsFor, needSph, enrich };
