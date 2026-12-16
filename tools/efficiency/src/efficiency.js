/* BRDZ Discord efficiency tool: message generation (pure functions, no I/O, no sending).
   Replaces Claude automations 3A (Daily Route Plan post) and 3B (opt-in, progress texts, leaderboard).
   Data: Late RTS snapshots (BRDZ Late RTS Data > Snapshots) built by late-rts-core.js. Never invents a number:
   anything unknown is left out of the message rather than guessed. */
'use strict';
const SU = require('./standup-match.js');

const STATIONS = {
  DII5: { tz: 'America/New_York', zoneWord: 'Eastern time', optInBy: '11:15am',
          channel: 'BIG RED DII5 · #🕗-efficiency-aka-daily-progress', url: 'https://discord.com/channels/1338554115969781834/1338554116175167592' },
  DII4: { tz: 'America/Chicago', zoneWord: 'Central time', optInBy: '12:00pm',
          channel: 'BIG RED DII4 · #🕗-efficiency-aka-daily-progress', url: 'https://discord.com/channels/1532467808103829696/1532467811341828309' }
};
const CFG = {
  TEXT_SIGN: '- BRDZ Robot',        // Clifford's standing rule for texts (Claude's 3B texts used "~BRDZ Robot")
  POST_SIGN: '~BRDZ Robot',         // Claude's exact leaderboard sign-off (Discord)
  MAX_MSG: 1900, NAME_MAX: 18,
  TEXT_CUTOFF_HOUR: 22,             // never text after 10:00pm station-local
  PLAN_ALLOWANCE_MIN: 60,           // 15 pre-trip + 30 break + 15 RTS (Late RTS timing model, Dec 7)
  // Route plan Clock Out (Clifford, Dec 13 2026, FINAL, supersedes the earlier Dec 13 "sheet planned RTS + 15" = Departs + routed + 5):
  //   Cortex planned return to station (Departs + Cortex routed) + 15 min RTS = Departs + routed + 15. Both stations.
  //   Amazon wave sheets / Day of Ops sheet are not used for any times (their planned RTS is 10 min early at DII5, 15 at DII4).
  //   Excludes paid breaks; the intro tells drivers to add them mentally.
  PLAN_CLOCKOUT_RTS_MIN: 15,
  // Pace texts, projected clock-out (Dec 13 2026, FINAL): same rule as the route plan = projected Cortex return + 15 min RTS.
  //   Late RTS on-road projOut = projected last delivery + drive back to Cortex planned RTS + break added + 15, so projOut - break added
  //   already IS projected Cortex return + 15. No shift (the -10 shift belonged to the superseded sheet-based rule).
  TEXT_CLOCKOUT_SHIFT_MIN: 0,
  LEADER_N: 5,
  LEADER_SLOTS: { DII5: ['3:15p', '6:15p', '9:15p', '10:30p'], DII4: ['2:15p', '5:15p', '8:15p', '9:30p'] },   // station-local (= 3:15/6:15/9:15/10:30pm ET)
  STALE_MIN: 45                     // refuse to text / post a leaderboard from a capture older than this (35 -> 45 on Dec 11 2026: runs are 30 min apart)
};

/* ---------- time helpers ---------- */
function lp(ms, tz) {
  const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'short', day: 'numeric', weekday: 'long', hour: 'numeric', minute: '2-digit', hour12: true })
    .formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
  return p;
}
function t(ms, tz) {               // 11:15a / 7:56p
  if (ms == null || !isFinite(ms)) return null;
  const p = lp(Math.round(ms / 60000) * 60000, tz);
  return p.hour + ':' + p.minute + (p.dayPeriod || '').charAt(0).toLowerCase();
}
function hour24(ms, tz) { return +new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)); }
function dayTitle(ms, tz) { const p = lp(ms, tz); return p.weekday + ', ' + p.month + ' ' + p.day; }      // Tuesday, Dec 8
function localDate(ms, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(ms)); }
function wallMs(dateStr, hhmm, tz) {   // "2026-12-08", "14:15" in tz -> epoch ms
  const [y, m, d] = dateStr.split('-').map(Number), [H, M] = hhmm.split(':').map(Number);
  let guess = Date.UTC(y, m - 1, d, H, M);
  for (let i = 0; i < 3; i++) {
    const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(guess)).forEach(x => { p[x.type] = x.value; });
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
    guess += Date.UTC(y, m - 1, d, H, M) - shown;
  }
  return guess;
}

function toMs(v) { if (v == null || v === '') return null; if (typeof v === 'string') { const p = Date.parse(v); return isNaN(p) ? (isNaN(+v) ? null : toMs(+v)) : p; } return v < 1e11 ? v * 1000 : v; }

/* ---------- names ---------- */
const SUFFIX = ['jr', 'sr', 'ii', 'iii', 'iv'];
function tokens(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter(x => x && SUFFIX.indexOf(x) < 0); }
function trunc(s, n) { s = String(s || ''); return s.length <= n ? s : s.slice(0, n - 1) + '…'; }
function shortName(full) {          // "Josiah Y" (Claude's leaderboard style)
  const tk = String(full || '').trim().split(/\s+/).filter(x => SUFFIX.indexOf(x.toLowerCase().replace(/\./g, '')) < 0);
  if (!tk.length) return '?';
  return tk.length === 1 ? tk[0] : tk[0] + ' ' + tk[tk.length - 1].charAt(0).toUpperCase();
}
function routeNum(code) { const m = String(code).match(/\d+/); return m ? +m[0] : 1e9; }
function isExcluded(code) { return /^(TX|AX|AV)/i.test(String(code)); }

/* ---------- 3A: Daily Route Plan post ---------- */
const STANDUP_FOOTNOTE = '* = check VTO channel for stand-up time';   // Clifford, Dec 12 2026
const ROUTE_PLAN_INTRO = "Here are the projected times for today. These times do not include your two 15-minute breaks; you can mentally add those in yourself if you take them. If your clock out time is still earlier than 10 hours after that and you want to keep working, we'll find something for you to do.";

// Rows in Claude's exact column set, from a route-details capture (capture-routeplan.js).
function planRowsFromDetails(cap, tz) {
  const drivers = cap.drivers || {};
  let rows = (cap.routes || []).map(r => {
    const d = (cap.details || {})[r.routeCode];
    const names = (r.transporterIds || []).map(id => drivers[id]).filter(Boolean);
    const drops = d && d.stops ? d.stops.filter(s => s.drop !== false).map(s => Object.assign({}, s, { ps: toMs(s.ps), pe: toMs(s.pe) })) : [];
    const firstStop = drops.filter(s => s.ps).reduce((m, s) => (m == null || s.ps < m ? s.ps : m), null);
    const lastEndStop = drops.filter(s => s.pe).reduce((m, s) => (!m || s.pe > m.pe ? s : m), null);
    const lastDel = lastEndStop ? (lastEndStop.ps || null) : null;
    const dep = toMs((d && d.plannedDepartureTime) || r.plannedDepartureTime);
    const rts = d ? toMs(d.plannedRtsTime) : null;
    return { code: r.routeCode, driver: names.join(' + ') || null, tids: r.transporterIds || [], drops: drops.length,
      cells: [r.routeCode, names.join(' + ') || '(unassigned)', t(dep, tz), t(firstStop, tz), t(lastDel, tz), t(rts, tz), rts ? t(rts + 15 * 60000, tz) : null] };
  });
  return rows;
}
// PROPOSAL rows from the Late RTS pre-loadout snapshot (no stop details there): Route | Driver | Stand-up | Departs | Clock Out.
// Stand-up: only a stand-up time matched on the sign-out sheet is shown; otherwise Stand-up is just '*' (blank). No "departure - 15" default.
//   opts.standups (optional) = { rows, date, otherNames } with the sign-out TODAY rows from standup-match.parseSignoutRows(): the route plan
//   then matches names itself (src/standup-match.js), including rows whose STAND UP TIME cell is blank. Without it, the snapshot's own match
//   is used, and a stand-up the Late RTS builder rejected as "not fitting departure" (amazon-bad-standup) is still shown: it is what the sheet says.
// Clock Out (Clifford, Dec 13 2026, FINAL) = Cortex planned return to station + 15 min RTS = Departs + Cortex routed duration + 15.
//   "Cortex routed duration" = snapshot routedMin (from Cortex routeDuration). Excludes paid breaks.
//   It does not depend on the stand-up, so '*' rows get a Clock Out whenever Departs and the routed duration are known.
function planClockOut(dep, routedMin) {
  if (dep == null || routedMin == null || !isFinite(dep) || !isFinite(routedMin)) return null;
  return dep + (routedMin + CFG.PLAN_CLOCKOUT_RTS_MIN) * 60000;
}
// "11:20 AM" on date YYYY-MM-DD in tz -> epoch ms
function standupMs(date, text, tz) {
  const m = String(text || '').match(/(\d{1,2}):(\d{2})\s*([AaPp])?/); if (!m || !date) return null;
  let h = +m[1] % 12 + (/p/i.test(m[3] || '') ? 12 : 0); if (!m[3] && +m[1] >= 12) h = +m[1];
  return wallMs(date, String(h).padStart(2, '0') + ':' + m[2], tz);
}
function snapshotStandup(o, tz) {
  if (o.clockInSrc === 'standup' && o.clockIn) return o.clockIn;
  if (o.clockInSrc === 'amazon-bad-standup' && o.sheetStandup) return standupMs(localDate(o.dep || o.clockIn, tz), o.sheetStandup, tz);
  return null;
}
// Last Stop (Clifford, Dec 13 2026: "include when the last stop is scheduled to be complete by").
//   = Cortex's planned completion of the route's last delivery stop: the latest planned end (pe = plannedEndTime) among the route's
//   DROP_OFF stops in a Cortex route-details capture. NOT Departs + routed duration: that equals Cortex plannedRtsTime (planned return to
//   station), which is typically 20-60 min AFTER the last stop (checked on the Dec 11-13 on-road captures).
//   lastStops (optional) = { CODE: epoch ms }. A route missing there falls back to a plannedLastStop field on the snapshot route, if one
//   ever exists. Nothing known -> the cell is left BLANK (never computed from the routed duration).
function lastStopsFromDetails(details) {
  const out = {};
  Object.keys(details || {}).forEach(code => {
    const d = details[code], stops = (d && d.stops) || [];
    let m = null;
    stops.forEach(s => { if (s.drop === false) return; const pe = toMs(s.pe != null ? s.pe : s.plannedEndTime); if (pe && (m == null || pe > m)) m = pe; });
    // Clifford, Dec 13 2026: "If the final stop is a return to station, do the actual final delivery stop right before that."
    // On some routes (DII5 Dec 13: CX280, CX283, CX315, CX350) the final stop-list entry, flagged as a delivery, has the same planned time as
    // plannedRtsTime (gap 0; every other route has 17+ min), i.e. it is the station return. Such entries (planned end at or after plannedRtsTime)
    // are skipped and the latest delivery stop before them is used. Blank only if no delivery stop is left.
    const rts = d && d.plannedRtsTime != null ? toMs(d.plannedRtsTime) : null;
    if (rts && m != null && m >= rts) {
      m = null;
      stops.forEach(s => { if (s.drop === false) return; const pe = toMs(s.pe != null ? s.pe : s.plannedEndTime); if (pe && pe < rts && (m == null || pe > m)) m = pe; });
    }
    if (m != null) out[code] = m;
  });
  return out;
}
// Dec 14 2026 (Clifford): the Stand-up column is removed. Rows: Route | Driver | Departs | Last Stop | Clock Out.
//   Departs = Cortex plannedDepartureTime (snapshot dep) only; Last Stop = Cortex planned last delivery stop; Clock Out = Departs + routed + 15.
//   No sign-out sheet is read for the route plan. opts.standups is ignored if passed.
function planRowsFromSnapshot(snap, tz, withScorecard, su, lastStops) {
  const routes = (snap.routes || []).filter(o => !o.addon);
  return routes.map(o => {
    const out = planClockOut(o.dep, o.routedMin);
    const ls = (lastStops && lastStops[o.code] != null) ? toMs(lastStops[o.code]) : (o.plannedLastStop != null ? toMs(o.plannedLastStop) : null);
    return { code: o.code, driver: o.driver, tids: o.transporterIds || [], routedMin: o.routedMin,
      cells: [o.code, o.driver || '(unassigned)', t(o.dep, tz), ls ? t(ls, tz) : '', t(out, tz)] };
  });
}
// DII4 only: a driver on 2+ routes keeps only the route with the most DROP_OFF stops (snapshot fallback: longest routed time).
function onePerDriver(rows) {
  const best = {};
  rows.forEach(r => { if (r.tids.length !== 1) return; const k = r.tids[0], score = r.drops != null ? r.drops : (r.routedMin || 0);
    if (!best[k] || score > best[k].score) best[k] = { code: r.code, score }; });
  return rows.filter(r => r.tids.length !== 1 || best[r.tids[0]].code === r.code);
}
function sortPlan(rows) {
  return rows.slice().sort((a, b) => {
    if (!!a.driver !== !!b.driver) return a.driver ? -1 : 1;
    if (!a.driver) return routeNum(a.code) - routeNum(b.code);
    return a.driver.localeCompare(b.driver, 'en', { sensitivity: 'base' }) || routeNum(a.code) - routeNum(b.code);
  });
}
function table(head, rows) {
  // null = '—' (unknown Departs / Clock Out, as before); '' = deliberately blank (Last Stop not available for that route)
  const cells = rows.map(r => r.cells.map((c, i) => i === 1 ? trunc(c, CFG.NAME_MAX) : (c == null ? '—' : String(c))));
  const w = head.map((h, i) => Math.max(h.length, ...cells.map(c => c[i].length)));
  const line = c => c.map((x, i) => x.padEnd(w[i])).join(' | ').replace(/\s+$/, '');
  return { headLine: line(head), lines: cells.map(line) };
}
function splitTable(headLine, lines, max) {
  const parts = []; let cur = [];
  const size = arr => ('(99/99)\n```\n' + headLine + '\n' + arr.join('\n') + '\n```').length;
  lines.forEach(l => { if (cur.length && size(cur.concat([l])) > max) { parts.push(cur); cur = []; } cur.push(l); });
  if (cur.length) parts.push(cur);
  return parts.map((p, i) => (parts.length > 1 ? '(' + (i + 1) + '/' + parts.length + ')\n' : '') + '```\n' + headLine + '\n' + p.join('\n') + '\n```');
}
/** Returns { messages[], source, routes, notes[] }. opts: { station, dayMs, details (capture), snap (pre snapshot), withScorecard } */
function routePlanPost(opts) {
  const st = STATIONS[opts.station], tz = st.tz, notes = [];
  let rows, head, source;
  if (opts.details && opts.details.details && Object.keys(opts.details.details).length) {
    rows = planRowsFromDetails(opts.details, tz); head = ['Route', 'Driver', 'Departs', '1st Stop', 'Last Del', 'RTS', 'Clock Out']; source = 'route-details (Claude format)';
    const noDet = rows.filter(r => r.cells[3] == null || r.cells[5] == null).map(r => r.code);
    if (noDet.length) notes.push('No stop details for ' + noDet.join(', ') + ' (shown as —).');
  } else if (opts.snap) {
    rows = planRowsFromSnapshot(opts.snap, tz, !!opts.withScorecard, opts.standups, opts.lastStops); head = ['Route', 'Driver', 'Departs', 'Last Stop', 'Clock Out'];
    source = 'Cortex pre-loadout capture (snapshot), plan only; Departs = Cortex planned departure' + (opts.snap && opts.snap.pulledAt ? '; Cortex data captured at ' + t(opts.snap.pulledAt, tz) + ' ' + st.zoneWord : '');
  } else throw new Error('need a route-details capture or a pre-loadout snapshot');
  if (opts.station === 'DII4') { const n = rows.length; rows = onePerDriver(rows); if (rows.length < n) notes.push((n - rows.length) + ' duplicate route(s) for drivers on 2+ routes left out (DII4 rule).'); }
  rows = sortPlan(rows);
  if (/PROPOSED|Cortex pre-loadout capture/.test(source)) {
    const noLs = rows.filter(r => r.cells[3] === '').map(r => r.code);
    if (noLs.length) notes.push('Last Stop blank (no Cortex planned last-stop time available) for ' + noLs.length + ' route(s): ' + noLs.join(', ') + '.');
  }
  const title = '**' + opts.station + ' Route Plan – ' + dayTitle(opts.dayMs, tz) + '** (' + st.zoneWord + ')';
  const tb = table(head, rows);
  const footnote = '';   // Dec 14 2026: no stand-up column, so no VTO footnote
  const messages = [ROUTE_PLAN_INTRO + '\n' + title + footnote].concat(splitTable(tb.headLine, tb.lines, CFG.MAX_MSG));
  return { messages, source, routes: rows.length, notes };
}

/* ---------- 3B: opt-in post (Claude's exact text) ---------- */
function optInPost(station) {
  return "Do you want to track how closely your deliveries follow Amazon's plan? React to this post with a red heart emoji by " + STATIONS[station].optInBy +
    ", and you'll get texts sent to your work phone. Remember that the texts don't take your paid breaks into account.";
}

/* ---------- enrollment: match ❤️ reactors to today's drivers ---------- */
/* Dec 12 2026: enrollment uses the route plan's name-matching rules (src/standup-match.js): case / accents / punctuation / apostrophes,
   middle names and double last names (Jeremy Feliciano = Jeremy Feliciano Lopez), nicknames and short first names (Mike = Michael,
   Sid = Sidney, Bri = Briana), a one-letter typo on a 5+ letter first name (Eduard = Eduardo), last initials (Carson S), Scorecard
   "Other Names" aliases, Jr/Sr. Each reactor is tried by SERVER NICKNAME first, then global display name, then username.
   Safety: a match must be unique among today's drivers; a bare first name shared by 2+ drivers (Luke) stays unmatched; a driver already
   taken by another reactor is never given twice (the earlier / stronger claim keeps it), and one reactor never gets two routes.
   Global: all reactors' candidates are computed first and assigned strongest tier first, so list order only matters for equal claims. */
const EN_SUFFIX = ['jr', 'sr', 'ii', 'iii', 'iv', 'v'];
function enSuffix(t) { const l = t[t.length - 1]; return EN_SUFFIX.indexOf(l) >= 0 ? l : ''; }
function enSurnames(t) { const u = t.slice(1); return enSuffix(t) ? u.slice(0, -1) : u; }
function enLev(a, b) {
  let prev = []; for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) { const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] : 1 + Math.min(prev[j - 1], prev[j], cur[j - 1]);
    prev = cur; }
  return prev[b.length];
}
// standup-match firstScore plus a one-letter typo on 5+ letter names (Eduard / Eduardo, Nevaeh / Neveah); lowest strength.
function enFirstLoose(a, b) { const s = SU.firstScore(a, b); if (s) return s; return a && b && a[0] === b[0] && Math.min(a.length, b.length) >= 5 && enLev(a, b) <= 2 ? 1 : 0; }
// Score one reactor label (rt) against one driver name (dt). Returns { tier, score, by } or null. Lower tier = stronger.
//  tier 0 exact full name | 1 middle name / second surname, nickname / short first name | 2 spelling | 3 first initial + last, last initial, first name only
function enrollPair(rt, dt) {
  if (!rt.length || !dt.length) return null;
  const sd = enSuffix(dt), sr = enSuffix(rt);
  if (sd && sr && sd !== sr) return null;                                   // Jr vs Sr: different people
  // bare first name: exact / nickname group = tier 3; a mere prefix (Bryanna vs Bryan Benitez) = tier 4, used only if nothing stronger fits
  if (rt.length === 1) { const f = SU.firstScore(dt[0], rt[0]); return f ? { tier: f === 3 || dt[0] === rt[0] || (SU.NICK[rt[0]] || []).indexOf(dt[0]) >= 0 ? 3 : 4, score: f, by: 'unique first name' } : null; }
  const R = enSurnames(rt), D = enSurnames(dt);
  if (!R.length) return null;
  const rl = R[R.length - 1];
  if (rl.length === 1)                                                     // "Carson S", "Jake B": first name + last initial
    return D.some(x => x.charAt(0) === rl) && SU.firstScore(dt[0], rt[0]) ? { tier: 3, score: 1, by: 'nickname / last initial' } : null;
  if (rt[0].length === 1)                                                  // "J Smith"
    return rt[0] === dt[0].charAt(0) && SU.lastScore(dt, rt) >= 2 ? { tier: 3, score: 1, by: 'first initial + last' } : null;
  const ls = SU.lastScore(dt, rt); if (!ls) return null;
  const fs = ls === 1 ? SU.firstScore(dt[0], rt[0]) : enFirstLoose(dt[0], rt[0]);
  if (!fs) return null;
  if (ls === 1 && fs < 3) return null;                                     // a typo on the last name needs the exact first name
  const tier = ls === 3 && fs === 3 && sd === sr ? 0 : (ls >= 2 && fs >= 2 ? 1 : 2);
  return { tier, score: ls + fs, by: tier === 0 ? 'full name' : ls === 2 ? 'middle name / second surname' : fs === 2 ? 'nickname / short first name' : 'spelling' };
}
const EN_FIELDS = ['serverNick', 'nickname', 'display', 'username'];                      // priority order: server nickname first
/** reactors: [{ display, nickname?, username? }]; routes: snapshot routes (CX, single driver); aliases: { "<username or name lowercased>": "Driver Full Name" }
    otherNames: { "Driver Full Name": ["alt", ...] } from the scorecard "Other Names (for matching)" column.
    nickname = the SERVER nickname (eff.js enroll fills it from the BRDZ Robot member list when the browser read missed it). */
function matchReactors(reactors, routes, aliases, otherNames) {
  aliases = aliases || {}; otherNames = otherNames || {};
  const byTid = {};                                                  // one entry per DRIVER (transporter id), never per name
  routes.filter(o => o.driver && (o.transporterIds || []).length === 1).forEach(o => {
    const tid = o.transporterIds[0], cur = byTid[tid];
    const ax = /^(AX|AV)/i.test(o.code) ? 1 : 0;                     // skip AX/AV unless it is the driver's only route
    const score = o.live ? o.live.total : (o.routedMin || 0);         // 2+ routes -> the one with the most stops
    if (!cur || ax < cur.ax || (ax === cur.ax && score > cur.score)) byTid[tid] = { route: o, name: o.driver, score, ax };
  });
  const cands = Object.keys(byTid).map(k => byTid[k]);
  const aliasNames = c => {                                          // driver name + its Scorecard other names (matched on the key or any value)
    const out = [c.name], cn = SU.tokens(c.name).join(' ');
    Object.keys(otherNames).forEach(k => { const all = [k].concat(otherNames[k] || []);
      if (all.some(n => SU.tokens(n).join(' ') === cn)) all.forEach(n => { if (out.indexOf(n) < 0) out.push(n); }); });
    return out.map(SU.tokens).filter(t => t.length);
  };
  cands.forEach(c => { c.names = aliasNames(c); c.tid = c.route.transporterIds[0]; });
  const labelOf = rx => [rx.serverNick, rx.nickname, rx.display, rx.username].filter(Boolean);
  const RX = reactors.map((rx, i) => ({ i, rx, labels: labelOf(rx), cands: [], alias: null, aliasWhy: null }));
  // known aliases (config/aliases.json), keyed by nickname / display / username
  RX.forEach(x => {
    for (const l of x.labels) {
      const a = aliases[String(l).toLowerCase()]; if (!a) continue;
      const at = SU.tokens(a).join(' ');
      const m = cands.filter(c => c.names.some(n => n.join(' ') === at));
      if (m.length === 1) x.alias = m[0]; else x.aliasWhy = 'known as ' + a + (m.length ? ' (name not unique today)' : ', not on today\'s routes');
      break;
    }
  });
  // candidates per reactor: the strongest (tier, then label priority) hit per driver
  RX.forEach(x => {
    if (x.alias || x.aliasWhy) return;
    const seen = {};
    EN_FIELDS.forEach((src, pri) => {
      const l = x.rx[src]; if (!l) return;
      const key = String(l).trim().toLowerCase(); if (seen[key]) return; seen[key] = 1;   // same text captured twice: keep the first (nickname)
      const rt = SU.tokens(l); if (!rt.length) return;
      // A username is a handle, often first name + last name run together ("matthewcollett30"): never read a one-word username as a bare first name
      // ("brandonburtsfield" is not just "Brandon"), and also try splitting it into first + last.
      const tries = [rt];
      const handle = src === 'username' || (x.rx.username && key === String(x.rx.username).trim().toLowerCase());   // display/nickname that is just the username
      if (handle) {
        if (rt.length === 1) tries.length = 0;
        const h = String(l).toLowerCase().replace(/[^a-z]/g, '');
        if (h.length >= 6) cands.forEach(c => c.names.forEach(dt => { const f = dt[0], ln = enSurnames(dt).slice(-1)[0] || '';
          if (ln.length >= 3 && h.indexOf(f) === 0 && h.slice(f.length) === ln) tries.push([f, ln]);
          enSurnames(dt).forEach(sn => { if (sn.length >= 3 && sn !== ln && h.indexOf(f) === 0 && h.slice(f.length) === sn) tries.push([f, sn]); }); }));
      }
      cands.forEach(c => {
        let best = null;
        c.names.forEach((dt, k) => { let p = null; tries.forEach(t => { const q = enrollPair(t, dt); if (q && (!p || q.tier < p.tier || (q.tier === p.tier && q.score > p.score))) p = q; }); if (p && (!best || p.tier < best.tier || (p.tier === best.tier && p.score > best.score))) best = Object.assign({}, p, k ? { by: 'scorecard other name' } : {}); });
        if (!best) return;
        const rank = best.tier * 10 + pri, cur = x.cands.find(q => q.c === c);
        if (!cur) x.cands.push({ c, tier: best.tier, pri, rank, score: best.score, by: best.by, src });
        else if (rank < cur.rank || (rank === cur.rank && best.score > cur.score)) Object.assign(cur, { tier: best.tier, pri, rank, score: best.score, by: best.by, src });
      });
    });
  });
  const result = {}, owner = {};                                     // result[i] = { e, by } | { u }; owner[tid] = reactor index
  const nameOf = x => x.labels.join(' / ');
  const codesOf = qs => Array.from(new Set(qs.map(q => q.c.route.code)));
  // known aliases first (explicit mapping)
  RX.forEach(x => {
    if (x.aliasWhy) { result[x.i] = { u: { reactor: nameOf(x), reason: x.aliasWhy } }; return; }
    if (!x.alias) return;
    if (owner[x.alias.tid] != null) { result[x.i] = { u: { reactor: nameOf(x), reason: 'driver already matched to another reactor' } }; return; }
    owner[x.alias.tid] = x.i; result[x.i] = { e: x.alias, by: 'known alias' };
  });
  const open = () => RX.filter(x => !result[x.i]);
  for (let tier = 0; tier <= 4; tier++) {
    for (let pass = 0; pass < 50; pass++) {
      const opts = [];
      open().forEach(x => {
        const cs = x.cands.filter(q => q.tier === tier); if (!cs.length) return;
        const top = Math.max.apply(null, cs.map(q => q.score));
        opts.push({ x, best: cs.filter(q => q.score === top) });
      });
      if (!opts.length) break;
      // strongest label first (server nickname, display, username), then list order
      opts.sort((a, b) => Math.min.apply(null, a.best.map(q => q.pri)) - Math.min.apply(null, b.best.map(q => q.pri)) || a.x.i - b.x.i);
      const claims = {};                                             // tid -> opts whose best drivers include it and that are still open
      opts.forEach(o => { Array.from(new Set(o.best.map(q => q.c.tid))).forEach(tid => { (claims[tid] = claims[tid] || []).push(o); }); });
      let changed = false;
      for (const o of opts) {
        const x = o.x; if (result[x.i]) continue;
        const tids = Array.from(new Set(o.best.map(q => q.c.tid)));
        if (tids.length > 1) {                                       // several drivers fit equally well: never guess
          const codes = codesOf(o.best);
          result[x.i] = { u: { reactor: nameOf(x), reason: (o.best.every(q => q.by === 'unique first name') ? 'could be ' : 'name matches ') + codes.length + ' drivers (' + codes.slice(0, 4).join(', ') + ')' } };
          changed = true; continue;
        }
        const q = o.best[0], tid = tids[0];
        if (owner[tid] != null) { result[x.i] = { u: { reactor: nameOf(x), reason: 'driver already matched to another reactor' } }; changed = true; continue; }
        const rivals = (claims[tid] || []).filter(r => r !== o && !result[r.x.i] && new Set(r.best.map(z => z.c.tid)).size === 1);
        const myPri = q.pri;
        if (rivals.some(r => r.best[0].pri < myPri)) continue;        // a rival with a stronger label takes it first
        const samePerson = r => ['username', 'nickname', 'display'].some(f => x.rx[f] && r.x.rx[f] && String(x.rx[f]).trim().toLowerCase() === String(r.x.rx[f]).trim().toLowerCase());
        if (rivals.some(r => r.best[0].pri === myPri && !samePerson(r))) {   // equal claims on one driver by different reactors: nobody gets it
          const eq = rivals.filter(r => r.best[0].pri === myPri && !samePerson(r));
          [o].concat(eq).forEach(r => { result[r.x.i] = { u: { reactor: nameOf(r.x), reason: 'driver ' + q.c.route.code + ' claimed equally by ' + (eq.length + 1) + ' reactors' } }; });
          changed = true; continue;
        }
        owner[tid] = x.i;
        result[x.i] = { e: q.c, by: q.by + (q.src !== 'nickname' && q.src !== 'serverNick' && x.rx.nickname && String(x.rx.nickname).trim().toLowerCase() !== String(x.rx[q.src] || '').trim().toLowerCase() ? ', via ' + (q.src === 'display' ? 'display name' : 'username') : '') };
        changed = true;
      }
      if (!changed) break;
    }
  }
  open().forEach(x => {
    if (!x.cands.length) { result[x.i] = { u: { reactor: nameOf(x), reason: 'no confident unique match' } }; return; }
    const free = x.cands.filter(q => owner[q.c.tid] == null);
    result[x.i] = { u: { reactor: nameOf(x), reason: free.length ? 'no confident unique match' : 'driver already matched to another reactor' } };
  });
  const enrolled = [], unmatched = [];
  RX.forEach(x => { const r = result[x.i];
    if (r.e) { const o = r.e.route; enrolled.push({ reactor: x.labels[0], driver: o.driver, code: o.code, routeId: o.routeId || null, transporterId: o.transporterIds[0], matchedBy: r.by }); }
    else unmatched.push(r.u); });
  return { enrolled, unmatched };
}

/* ---------- live-route math (Claude 3B step 2, on Late RTS snapshot fields) ---------- */
// delta (+ = ahead) = planned − actual at the latest completed stop = −behindMin.
// pace % = round((1 − today's ratio) × 100); no pace % when today's ratio is unknown (planned span < 45 min or ratio outside 0.6–1.6).
// projected last delivery = Late RTS projLast. projected clock-out = projOut minus any break minutes Late RTS added (Claude adds nothing for breaks),
//   plus TEXT_CLOCKOUT_SHIFT_MIN (0 since the FINAL Dec 13 rule): on-road projOut - break added = projected Cortex return + 15 RTS, the route-plan rule.
function liveFigures(o, asOfMs) {
  const L = o.live; if (!L || L.notStarted || !L.done || L.behindMin == null) return null;
  const delta = -L.behindMin;
  const pace = L.todayRatio != null ? Math.round((1 - L.todayRatio) * 100) : null;
  const clockOut = o.projOut != null ? o.projOut - ((L.breakAdded || 0) + CFG.TEXT_CLOCKOUT_SHIFT_MIN) * 60000 : null;
  let projLast = L.projLast, co = clockOut;
  // An unfinished route can't finish before the data time (each route's details are read a few minutes apart during one capture).
  if (!L.finished && asOfMs && projLast != null && projLast < asOfMs) { const sh = asOfMs - projLast; projLast += sh; if (co != null) co += sh; }
  const blockEnd = o.clockIn && o.blockHrs ? o.clockIn + o.blockHrs * 3600000 : null;
  return { delta, pace, projLast, clockOut: co, blockEnd, margin: co && blockEnd ? Math.round((blockEnd - co) / 60000) : null,
    done: L.done, total: L.total, finished: !!L.finished, lastAt: L.lastAt, clockInSrc: o.clockInSrc };
}
function deltaWords(d, caps) { if (d === 0) return 'right on plan'; return '~' + Math.abs(d) + ' min ' + (caps ? (d > 0 ? 'AHEAD' : 'BEHIND') : (d > 0 ? 'ahead' : 'behind')); }

/* ---------- 3B: per-driver progress text ---------- */
/** Returns { skip?: reason, body?, final? }. asOfMs = when the data was read (snapshot pulledAt). */
function progressText(o, station, asOfMs, alreadyFinalTexted) {
  const tz = STATIONS[station].tz;
  if (hour24(asOfMs, tz) >= CFG.TEXT_CUTOFF_HOUR) return { skip: 'after 10:00pm ' + station + ' time' };
  if (alreadyFinalTexted) return { skip: 'route-complete text already sent' };
  const f = liveFigures(o, asOfMs);
  if (!f) return { skip: 'no completed deliveries yet' };
  if (f.finished) return { final: true, body: o.code + ': route complete at ' + t(f.lastAt, tz) + ', ' + f.total + '/' + f.total + ' stops. ' + CFG.TEXT_SIGN };
  // Trimmed check-in (Clifford, Dec 13 2026): one SMS segment, no pace %, no sign-off.
  let s = o.code + ' at ' + t(asOfMs, tz) + ': ' + f.done + '/' + f.total + ' stops. ' + (f.delta === 0 ? 'Right on plan' : deltaWords(f.delta, true) + ' plan') + '.';
  if (f.projLast) s += ' Last delivery ~' + t(f.projLast, tz) + '.';
  if (f.clockOut && f.blockEnd) {
    s += ' Clock-out ~' + t(f.clockOut, tz) + ' vs ' + o.blockHrs + '-hr block end ' + t(f.blockEnd, tz) + ' = ' +
      (f.margin === 0 ? 'right at block end' : '~' + Math.abs(f.margin) + ' min ' + (f.margin > 0 ? 'EARLY' : 'OVER')) + '.';
  }
  return { body: s };
}
function maskPhone(p) { const d = String(p || '').replace(/\D/g, ''); return d.length >= 4 ? '(***) ***-' + d.slice(-4) : '(unknown)'; }

/* ---------- 3B: leaderboard ---------- */
function leaderboardEntries(snap) {
  const skipped = { excluded: [], rescue: [], noDeliveries: [] };
  const list = [];
  (snap.routes || []).forEach(o => {
    if (o.addon || isExcluded(o.code) || !/^CX/i.test(o.code)) { skipped.excluded.push(o.code); return; }
    if ((o.transporterIds || []).length !== 1) { skipped.rescue.push(o.code); return; }
    const f = liveFigures(o); if (!f) { skipped.noDeliveries.push(o.code); return; }
    list.push({ code: o.code, driver: o.driver, delta: f.delta, pace: f.pace, done: f.finished, doneStops: f.done, total: f.total });
  });
  return { list, skipped };
}
/** Claude's exact leaderboard: top N by minutes ahead of Amazon's plan. Dec 13 2026 (Clifford): the second "Best pace today" (pace %) list was dropped; opts.withPace is accepted and ignored. */
function leaderboardPost(snap, station, asOfMs, opts) {
  opts = opts || {}; const tz = STATIONS[station].tz;
  const { list, skipped } = leaderboardEntries(snap);
  const top = list.slice().sort((a, b) => b.delta - a.delta || routeNum(a.code) - routeNum(b.code)).slice(0, CFG.LEADER_N);
  const lines = [station + ' top ' + CFG.LEADER_N + ' fastest vs. Amazon\'s plan (as of ' + t(asOfMs, tz) + '):'];
  top.forEach((e, i) => lines.push((i + 1) + '. ' + shortName(e.driver) + ' (' + e.code + ') ' + deltaWords(e.delta, false) + (e.done ? ' ✅ done' : '')));
  lines.push(CFG.POST_SIGN);
  return { message: lines.join('\n'), ranked: list.length, skipped };
}

/* ---------- end-of-day summary to Clifford ---------- */
function eodSummary(dayStates) {
  const out = [];
  dayStates.forEach(s => {
    const lines = [s.station + ' efficiency, ' + s.date + ':'];
    lines.push('- Route plan post: ' + (s.routePlan ? s.routePlan.status + (s.routePlan.status === 'deleted' ? ' (was posted, now gone from the channel)' : s.routePlan.status === 'missing' ? ' (NOT in the channel)' : '') + (s.routePlan.routes != null ? ' (' + s.routePlan.routes + ' routes, ' + s.routePlan.parts + ' message' + (s.routePlan.parts === 1 ? '' : 's') + ')' : '') : 'not run'));
    lines.push('- Opt-in post: ' + (s.optIn ? s.optIn.status + (s.optIn.status === 'deleted' ? ' (was posted, now gone from the channel)' : s.optIn.status === 'missing' ? ' (NOT in the channel)' : '') : 'not run'));
    const en = s.enrolled || [];
    lines.push('- Enrolled (' + en.length + '): ' + (en.length ? en.map(e => e.code + ' ' + shortName(e.driver)).join(', ') : 'nobody reacted'));
    if ((s.unmatched || []).length) lines.push('- Reactors not matched: ' + s.unmatched.map(u => u.reactor).join(', '));
    if (s.rematch && s.rematch.ranAt) { const ev = (s.rematch.events || []).filter(x => x.type === 'swap' || x.type === 'enrolled' || x.type === 'ambiguous' || x.type === 'rescue'); lines.push('- Re-match before the first wave (' + s.rematch.enrolledBefore + ' -> ' + s.rematch.enrolledAfter + ' enrolled)' + (ev.length ? ': ' + ev.map(x => shortName(x.driver) + ' ' + (x.type === 'swap' ? x.from + '->' + x.to : x.type === 'enrolled' ? 'enrolled ' + x.code : x.type === 'rescue' ? 'rescue, kept ' + x.code : 'skipped')).join(', ') : ': no changes')); }
    if ((s.lateOptIns || []).length) lines.push('- Late opt-ins (after the cutoff, not enrolled): ' + s.lateOptIns.join(', '));
    const tx = s.texts || [];
    const sent = tx.filter(x => x.status === 'sent').length, practice = tx.filter(x => x.status === 'practice').length;
    lines.push('- Progress texts: ' + sent + ' sent to drivers' + (practice ? ', ' + practice + ' practice texts to Clifford' : '') + ' (' + (s.waves || []).length + ' wave' + ((s.waves || []).length === 1 ? '' : 's') + ')');
    const lb = s.leaderboards || [], slots = CFG.LEADER_SLOTS[s.station] || [];
    const posted = lb.filter(x => x.status === 'posted').map(x => x.slot);
    const missing = slots.filter(x => posted.indexOf(x) < 0);
    lines.push('- Leaderboards: ' + posted.length + ' of ' + slots.length + ' posted' + (missing.length ? '; not posted: ' + missing.map(x => { const r = lb.find(y => y.slot === x); return x + (r ? ' (' + r.status + ')' : ''); }).join(', ') : ''));
    lines.push('- Failed or skipped: ' + ((s.failures || []).length ? s.failures.join('; ') : 'nothing'));
    (s.flags || []).forEach(f => lines.push('- ATTENTION: ' + f.note));
    out.push(lines.join('\n'));
  });
  return out.join('\n\n');
}

module.exports = { STATIONS, CFG, ROUTE_PLAN_INTRO, STANDUP_FOOTNOTE, planClockOut, standupMs, t, dayTitle, localDate, wallMs, hour24, shortName, tokens, trunc,
  routePlanPost, planRowsFromDetails, planRowsFromSnapshot, lastStopsFromDetails, onePerDriver, sortPlan, splitTable,
  optInPost, matchReactors, liveFigures, progressText, maskPhone, leaderboardEntries, leaderboardPost, eodSummary };
