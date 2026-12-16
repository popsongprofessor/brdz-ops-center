/* ============================================================
   BRDZ Late RTS Risk: analysis core (pure functions, no I/O).
   Used by Lucy's snapshot builder (Node). The portal only renders the snapshot this produces.
   Inputs come from: Cortex route-summaries / route-details (captured in Lucy's signed-in browser),
   the BRDZ Driver Ranking Scorecard (Drivers tab). Clock-in = Cortex planned departure - 40 min (Dec 13 2026); the sign-out sheet is not used.
   Never invents a number: anything unknown stays null and is labeled on screen.
   ============================================================ */
(function (root) {
  'use strict';
  var TOWNS = (typeof module !== 'undefined' && module.exports) ? require('./towns.js') : root.LR_TOWNS;
  var RECS = (typeof module !== 'undefined' && module.exports) ? require('./lr-recs.js') : root.LRRecs;   // sweeper hotspots + all-day swaps (Dec 13 2026), same code as the page

  var CFG = {
    STATIONS: {
      // ll = station building lat/lng, used only to keep slow drivers near the station in swap ideas.
      // Left null until a live check confirms the coordinates (see LIVE-CHECKS.md); no guessing.
      // Dec 13 2026: station building positions (public addresses, OpenStreetMap): DII5 2675 Aeroplex Dr, Elkhart IN; DII4 9751 Massachusetts Dr, Crown Point IN.
      // Used only to weight sweeper hotspots by distance from the station (lr-recs.js REMOTE_*).
      DII5: { tz: 'America/New_York', zone: 'ET', ll: { lat: 41.7166, lng: -86.0108 } },
      DII4: { tz: 'America/Chicago', zone: 'CT', ll: { lat: 41.4420, lng: -87.3324 } }
    },
    HARD_LIMIT_MIN: 600,          // everyone clocked out within 10 hours of clock-in (Clifford, Dec 7 2026)
    AMZ_PRE_MIN: 15, AMZ_BREAK_MIN: 30, AMZ_RTS_MIN: 15,   // Amazon plan: 15 before + routed + 30 unpaid break + 15 RTS (allowance math, unchanged)
    // Dec 13 2026 (Clifford, t235u/t237u): clock-in = Cortex planned departure minus 40 min (25 load-out + 15 stand-up/prep). The sign-out sheet is no longer used for clock-in.
    CLOCK_IN_BEFORE_DEP_MIN: 40, STANDUP_MIN: 15, LOADOUT_MIN: 25,   // clock-in = departure - (15 stand-up + 25 loadout)
    SWAP_RECENT: 5,   // wrong-route correction: the last 5 completed stops must all be by the same other driver
    PACE_MIN_PLANNED: 45, PACE_MIN_RATIO: 0.6, PACE_MAX_RATIO: 1.6,   // view 4 current pace needs 45+ planned minutes of completed stops, ratio within 0.6-1.6
    RESCUE_OVERHEAD_MIN: 30,      // scorecard Settings: 20 pickup + 10 hassle per rescue
    WATCH_MARGIN_MIN: 20,         // old rule (within 20 min of the limit); unused for risk since Dec 13 2026 (t260u)
    HIGH_MIN_OVER: 60,            // High = projected 60+ min past the 10-hour limit (margin <= -60)
    LOW_MAX_SPARE: 20,          // Low risk = from 20 min under to 19 min over (-19 <= margin <= +20); more than 20 min to spare = on track (Clifford, t261u)
    WATCH_MIN_OVER: 20,           // Watch = projected 20-59 min past the limit (-59 <= margin <= -20); less than 20 over or not over = on track (Clifford, t260u)
    HELPER_MARGIN_MIN: 60,        // a route projected to finish 60+ min before its limit can help
    HIST_SHRINK_DAYS: 5,          // unused since Dec 13 2026 (t253u): the modifier is the full scorecard efficiency
    HIST_RATIO_MIN: 0.85, HIST_RATIO_MAX: 1.35,
    LIVE_FULL_WEIGHT_MIN: 180,    // after 180 planned minutes of work, today's pace fully replaces history
    // APPLIED Dec 11 2026 (Clifford): projection basis switches at a fixed station-local time.
    // Before PACE_SWITCH_LOCAL_MIN: driver's historical (scorecard) ratio only. From it on: today's pace only (history only as a fallback
    // when today's pace can't be computed yet). Set to null to go back to the old 0-180 planned-minute blend.
    PACE_SWITCH_LOCAL_MIN: 14 * 60,   // Dec 13 2026 rebuild: 2:00 PM in the station's own time zone (ET for DII5, CT for DII4): view 3 before, view 4 from
    // APPLIED Dec 11 2026: pre-loadout pace-swap recommender (fast drivers on long routes; nursery routes locked)
    PACE_SWAP_MIN_GAIN: 5, PACE_SWAP_LATE_PENALTY: 30, PACE_SWAP_MAX: 12,
    BEHIND_CLOCK: 'lastStop',     // minutes behind = latest completed stop's finish vs planned finish of the N-th planned stop ('now' = capture time instead)
    STALL_MIN: 45, NOT_STARTED_MIN: 45, BEHIND_PLAN_MIN: 30,
    GROUP_MI: 8, HELP_MI: 10, MPH: 30,
    SLOW_EFF_MIN: 60              // scorecard Settings: Efficiency above +60 = Yellow/Red tier ("slow")
  };

  /* ---------- small helpers ---------- */
  function ms(t) { if (t == null || t === '') return null; if (typeof t === 'string') { var p = Date.parse(t); return isNaN(p) ? (isNaN(+t) ? null : ms(+t)) : p; } return t < 1e11 ? t * 1000 : t; }
  function miles(a, b) {
    if (!a || !b || a.lat == null || b.lat == null) return null;
    var R = 3958.8, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
    var x = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) * Math.sin(dg / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function avg(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; }
  function nameTokens(n) {
    return String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019`]/g, '').replace(/[^a-z ]/g, ' ').split(/\s+/)
      .filter(function (x) { return x && ['jr', 'sr', 'ii', 'iii', 'iv', 'v'].indexOf(x) < 0; });
  }
  function nameKey(n) {
    var t = nameTokens(n);
    return t.length ? t[0] + '|' + t[t.length - 1] : '';
  }
  function uniq_(a) { var o = {}, out = []; a.forEach(function (x) { if (x && !o[x]) { o[x] = 1; out.push(x); } }); return out; }
  function levenshtein(a, b) {
    if (a === b) return 0; if (!a) return b.length; if (!b) return a.length;
    var i, j, prev = [], cur = [];
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (j = 1; j <= b.length; j++) cur[j] = a.charAt(i - 1) === b.charAt(j - 1) ? prev[j - 1] : 1 + Math.min(prev[j - 1], prev[j], cur[j - 1]);
      prev = cur; cur = [];
    }
    return prev[b.length];
  }
  function jaroWinkler(a, b) {
    if (a === b) return 1; if (!a || !b) return 0;
    var mmax = Math.floor(Math.max(a.length, b.length) / 2) - 1; if (mmax < 0) mmax = 0;
    var aH = [], bH = [], m = 0, i, j, k, t = 0;
    for (i = 0; i < a.length; i++) {
      var lo = Math.max(0, i - mmax), hi = Math.min(i + mmax + 1, b.length);
      for (j = lo; j < hi; j++) if (!bH[j] && a.charAt(i) === b.charAt(j)) { aH[i] = bH[j] = 1; m++; break; }
    }
    if (!m) return 0;
    k = 0; for (i = 0; i < a.length; i++) if (aH[i]) { while (!bH[k]) k++; if (a.charAt(i) !== b.charAt(k)) t++; k++; }
    var jaro = (m / a.length + m / b.length + (m - t / 2) / m) / 3, pre = 0;
    for (i = 0; i < 4 && i < a.length && i < b.length && a.charAt(i) === b.charAt(i); i++) pre++;
    return jaro + pre * 0.1 * (1 - jaro);
  }
  function closeName(a, b, isLast) {
    if (!a || !b) return false; if (a === b) return true;
    var d = levenshtein(a, b), jw = jaroWinkler(a, b), n = Math.min(a.length, b.length);
    if (isLast) return jw >= 0.93 || (d <= 1 && n >= 4) || (d <= 2 && n >= 6);
    return jw >= 0.92 || (d <= 1 && n >= 3) || (d <= 2 && n >= 6);
  }
  /* Common English nickname groups. Each name maps to the whole group (Mike = Michael). */
  var NICK_GROUPS = [
    ['michael', 'mike', 'mikey'], ['christopher', 'chris'], ['christian', 'chris'],
    ['anthony', 'tony', 'antony'], ['william', 'will', 'bill', 'billy', 'liam'],
    ['robert', 'rob', 'bob', 'bobby'], ['richard', 'rick', 'ricky', 'rich'],
    ['james', 'jim', 'jimmy', 'jamie'], ['john', 'johnny', 'jack'],
    ['jonathan', 'jon', 'johnathan'], ['joseph', 'joe', 'joey'],
    ['matthew', 'matt'], ['nicholas', 'nick', 'nicky'],
    ['daniel', 'dan', 'danny'], ['david', 'dave', 'davey'],
    ['thomas', 'tom', 'tommy'], ['steven', 'stephen', 'steve'],
    ['edward', 'ed', 'eddie', 'ted', 'teddy'], ['charles', 'chuck', 'charlie', 'chas'],
    ['benjamin', 'ben', 'benny'], ['samuel', 'sam', 'sammy'],
    ['alexander', 'alex'], ['andrew', 'andy', 'drew'],
    ['gregory', 'greg'], ['kenneth', 'ken', 'kenny'], ['ronald', 'ron', 'ronnie'],
    ['lawrence', 'larry', 'lorenzo'], ['raymond', 'ray'], ['patrick', 'pat', 'paddy'],
    ['timothy', 'tim', 'timmy'], ['philip', 'phillip', 'phil'],
    ['victor', 'vic'], ['vincent', 'vince'], ['joshua', 'josh'],
    ['nathan', 'nate'], ['nathaniel', 'nathan', 'nate'], ['zachary', 'zach', 'zack'],
    ['jacob', 'jake'], ['gabriel', 'gabe'], ['antonio', 'tony'],
    ['francisco', 'frank', 'cisco'], ['frederick', 'fred', 'freddy'],
    ['gerald', 'jerry'], ['harold', 'harry'], ['henry', 'hank', 'hal'],
    ['louis', 'lou', 'louie'], ['eugene', 'gene'], ['walter', 'walt'],
    ['douglas', 'doug'], ['peter', 'pete'], ['samuel', 'sam'],
    ['jennifer', 'jen', 'jenny', 'jenn'], ['jessica', 'jess'],
    ['elizabeth', 'liz', 'lizzy', 'beth', 'eliza'],
    ['katherine', 'catherine', 'kate', 'katie', 'kathy', 'cathy'],
    ['stephanie', 'steph'], ['samantha', 'sam', 'sammie'],
    ['patricia', 'pat', 'patty', 'trish'], ['margaret', 'maggie', 'meg', 'peggy'],
    ['deborah', 'deb', 'debbie'], ['susan', 'sue', 'susie'], ['barbara', 'barb'],
    ['alexandra', 'alex', 'ali'], ['christina', 'christine', 'chris', 'chrissy', 'tina'],
    ['nicole', 'nikki'], ['michelle', 'shelly'], ['rebecca', 'becky', 'becca'],
    ['victoria', 'vicki', 'vicky', 'tory'], ['caroline', 'carol', 'carrie', 'lynn'],
    ['abigail', 'abby'], ['amanda', 'mandy'], ['melissa', 'missy', 'mel'],
    ['kimberly', 'kim'], ['jacqueline', 'jackie', 'jac'],
    ['geraldine', 'geri', 'gerry'], ['theodore', 'ted', 'teddy', 'theo'],
    ['abraham', 'abe'], ['albert', 'al', 'bert'], ['alfred', 'al', 'alfie'],
    ['bernard', 'bernie'], ['clifford', 'cliff'], ['donald', 'don', 'donnie'],
    ['edwin', 'ed'], ['franklin', 'frank'], ['leonard', 'leo', 'len'],
    ['mitchell', 'mitch'], ['raymond', 'ray'], ['russell', 'russ'],
    ['terence', 'terry'], ['terrance', 'terry'], ['tyrone', 'ty'],
    ['wesley', 'wes'], ['zachariah', 'zach'], ['isaiah', 'izaiah'],
  ];
  var NICK = {};
  NICK_GROUPS.forEach(function (g) { g.forEach(function (n) { NICK[n] = uniq_((NICK[n] || []).concat(g)); }); });
  function firstRelated(a, b) {
    if (!a || !b) return false; if (a === b) return true;
    if (NICK[a] && NICK[a].indexOf(b) >= 0) return true;
    return closeName(a, b, false);
  }
  function lastVariants(toks) {
    if (!toks.length) return [];
    var last = toks[toks.length - 1], out = [last];
    if (toks.length >= 2) {
      out.push(toks.slice(1).join(''));
      out.push(toks[toks.length - 2] + last);
    }
    return uniq_(out);
  }
  function lastsRelated(aToks, bToks) {
    var A = lastVariants(aToks), B = lastVariants(bToks), i, j;
    for (i = 0; i < A.length; i++) for (j = 0; j < B.length; j++) {
      if (A[i] === B[j] || closeName(A[i], B[j], true)) return true;
    }
    return false;
  }
  function lastsExactVariant(aToks, bToks) {
    var A = lastVariants(aToks), B = lastVariants(bToks), i, j;
    for (i = 0; i < A.length; i++) for (j = 0; j < B.length; j++) if (A[i] === B[j]) return true;
    return false;
  }
  var EXACT_BY = { name: 1 };
  function localParts(t, tz) {
    var p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(t)).forEach(function (x) { p[x.type] = x.value; });
    return { date: p.year + '-' + p.month + '-' + p.day, min: (+p.hour) * 60 + (+p.minute) };
  }
  // epoch ms for a station-local wall time "10:50 AM" on date YYYY-MM-DD
  function wallToMs(day, text, tz) {
    var m = String(text || '').match(/(\d{1,2}):(\d{2})\s*([AaPp])?/); if (!m) return null;
    var h = +m[1] % 12 + (/[Pp]/.test(m[3] || '') ? 12 : 0); if (!m[3] && +m[1] >= 12) h = +m[1];
    var target = h * 60 + (+m[2]);
    var d = day.split('-').map(Number), guess = Date.UTC(d[0], d[1] - 1, d[2], h, +m[2]);
    for (var i = 0; i < 3; i++) { var lp = localParts(guess, tz); var dd = lp.date === day ? 0 : (lp.date < day ? 1440 : -1440); guess += (target - lp.min + dd) * 60000; }
    return guess;
  }
  function nearestTown(p) {
    var best = null; (TOWNS || []).forEach(function (t) { var d = miles(p, t); if (best == null || d < best.d) best = { name: t.name, lat: t.lat, lng: t.lng, d: d }; });
    return best;
  }
  function dirWord(from, to) {
    var dy = to.lat - from.lat, dx = (to.lng - from.lng) * Math.cos(from.lat * Math.PI / 180);
    var a = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
    return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(a / 45) % 8];
  }
  function areaName(c) {
    var t = nearestTown(c); if (!t) return 'Unnamed area';
    return t.d <= 3 ? t.name : '~' + Math.round(t.d) + ' mi ' + dirWord(t, c) + ' of ' + t.name;
  }

  /* ---------- driver history from the scorecard ---------- */
  function histFor(history, tid, name) {
    if (!history) return null;
    var h = (tid && history.byId && history.byId[tid]) || (name && history.byName && history.byName[nameKey(name)]) || null;
    if (!h && name && history.byName) {
      var hits = [], kn;
      for (kn in history.byName) if (Object.prototype.hasOwnProperty.call(history.byName, kn)) {
        var dTok = nameTokens(name), sTok = kn.split('|');
        if (sTok.length < 2) sTok = nameTokens(kn);
        else sTok = [sTok[0]].concat(sTok.slice(-1));
        var nick = dTok[0] && sTok[0] && ((NICK[dTok[0]] && NICK[dTok[0]].indexOf(sTok[0]) >= 0) || dTok[0] === sTok[0] || closeName(dTok[0], sTok[0], false));
        if (nick && lastsRelated(dTok, sTok)) hits.push(history.byName[kn]);
      }
      if (hits.length === 1) h = hits[0];
    }
    if (!h) return null;
    var days = +h.routeDays || 0, eff = (h.eff === '' || h.eff == null || isNaN(+h.eff)) ? null : +h.eff;
    return { status: h.status || null, eff: eff, obPct: h.obPct == null || h.obPct === '' ? null : +h.obPct, routeDays: days,
      effAdj: eff == null ? 0 : eff };   // Dec 13 2026 (Clifford, t253u): full scorecard efficiency, no days/(days+5) shrink
  }

  /* ---------- route kind / block ---------- */
  function routeKind(r) {
    var svc = String(r.serviceTypeName || ''), lvl = (svc.match(/Nursery Route Level\s*(\d)/i) || [])[1];
    var addon = svc === 'AmFlex Vehicle' || /^A[XV]\d/i.test(r.routeCode);
    var hrs = null;
    if (lvl) hrs = 10;                           // any nursery route = 10h block
    else if (r.blockMin) hrs = r.blockMin >= 540 ? 10 : r.blockMin >= 420 ? 8 : Math.round(r.blockMin / 60);
    else if (!addon) hrs = 10;                   // CX (and other non-AmFlex): 10h when Cortex omits blockDurationInMinutes
    // never swappable (Clifford, Dec 11 2026): every nursery route (any service type naming "Nursery", EV variants included) and
    // On-Road Experience (new-driver training) routes
    var swapLocked = /nursery/i.test(svc) ? 'nursery' : /on-?road experience/i.test(svc) ? 'on-road experience' : '';
    return { addon: addon, nurseryLevel: lvl ? +lvl : 0, swapLocked: swapLocked, blockHrs: hrs, blockKnown: hrs != null };
  }

  /* ---------- clock-in ---------- */
  // NOT in the clock-in path since Dec 13 2026 (clock-in = Cortex departure - 40). Kept and exported only because pipeline/pace-check-core.js still uses it.
  // Sign-out sheet names are typed by hand: "First Last", sometimes "First L" or just "First".
  // Full first|last match first; a short entry is used only when exactly one of today's Cortex drivers fits it.
  function standupIndex(standups, cortexNames) {
    var idx = { full: {}, short: {} };
    var put = function (map, k, s) { if (map.hasOwnProperty(k)) { if (map[k] && map[k].standup !== s.standup) map[k] = null; } else map[k] = s; };
    (standups || []).forEach(function (s) {
      var k = nameKey(s.name); if (!k || !s.standup) return;
      var parts = k.split('|'), toks = nameTokens(s.name);
      if (toks.length === 1) put(idx.short, parts[0] + '|*', s);
      else if (parts[1].length === 1) put(idx.short, parts[0] + '|' + parts[1], s);
      else put(idx.full, k, s);
    });
    var count = {};
    (cortexNames || []).forEach(function (n) { var p = nameKey(n).split('|'); if (!p[0]) return; [p[0] + '|*', p[0] + '|' + (p[1] || '').charAt(0)].forEach(function (k) { count[k] = (count[k] || 0) + 1; }); });
    var assigned = assignStandups(standups || [], cortexNames || [], idx, count);
    idx.lookup = function (name) { return assigned[name] || null; };
    return idx;
  }
  /* Pair each Cortex driver name to at most one stand-up row. Exact first|last first, then
     unique short sheet entries, then best-guess (nicknames, hyphenated last names, first
     initial + last, spelling, unique last name). A stand-up row is never given to two drivers.
     Ambiguous candidates are left unmatched. */
  function assignStandups(standups, cortexNames, idx, count) {
    var out = {}, usedSu = {}, usedDr = {};
    var suId = function (s) { return nameKey(s.name) + '\t' + (s.standup || '') + '\t' + (s.wave || ''); };
    var drivers = uniq_(cortexNames.filter(function (n) { return nameKey(n); }));
    var rows = standups.filter(function (s) { return nameKey(s.name) && s.standup; });
    function take(name, rec) {
      if (!rec || !rec.s || usedDr[name] || usedSu[suId(rec.s)]) return false;
      usedDr[name] = 1; usedSu[suId(rec.s)] = 1; out[name] = rec; return true;
    }
    drivers.forEach(function (name) {
      var k = nameKey(name); if (!k) return;
      if (idx.full[k]) take(name, { s: idx.full[k], by: 'name' });
    });
    drivers.forEach(function (name) {
      if (usedDr[name]) return;
      var k = nameKey(name), p = k.split('|'), ki = p[0] + '|' + p[1].charAt(0), kf = p[0] + '|*';
      if (idx.full.hasOwnProperty(k) && !idx.full[k]) return;
      if (idx.short[ki] && count[ki] === 1) take(name, { s: idx.short[ki], by: 'first name + initial' });
      else if (idx.short[kf] && count[kf] === 1) take(name, { s: idx.short[kf], by: 'first name only' });
    });
    function remainingDrivers() { return drivers.filter(function (n) { return !usedDr[n]; }); }
    function remainingRows() { return rows.filter(function (s) { return !usedSu[suId(s)]; }); }
    function uniquePairs(kind, ok) {
      var recs = [], i, j, d, s, dTok, sTok;
      var D = remainingDrivers(), S = remainingRows();
      for (i = 0; i < D.length; i++) {
        d = D[i]; dTok = nameTokens(d);
        var hits = [];
        for (j = 0; j < S.length; j++) {
          s = S[j]; sTok = nameTokens(s.name);
          if (ok(dTok, sTok, d, s)) hits.push(s);
        }
        if (hits.length === 1) recs.push({ name: d, s: hits[0] });
      }
      var suHits = {};
      recs.forEach(function (r) { var id = suId(r.s); suHits[id] = (suHits[id] || 0) + 1; });
      recs.forEach(function (r) { if (suHits[suId(r.s)] === 1) take(r.name, { s: r.s, by: kind }); });
    }
    uniquePairs('nickname', function (dTok, sTok) {
      if (!dTok.length || !sTok.length) return false;
      if (dTok[0] === sTok[0]) return false;
      var nick = (NICK[dTok[0]] && NICK[dTok[0]].indexOf(sTok[0]) >= 0) || (NICK[sTok[0]] && NICK[sTok[0]].indexOf(dTok[0]) >= 0);
      return nick && lastsExactVariant(dTok, sTok);
    });
    uniquePairs('hyphenated last', function (dTok, sTok) {
      if (!dTok.length || !sTok.length) return false;
      if (nameKey(dTok.join(' ')) === nameKey(sTok.join(' '))) return false;
      if (!(dTok[0] === sTok[0] || (NICK[dTok[0]] && NICK[dTok[0]].indexOf(sTok[0]) >= 0))) return false;
      return lastsExactVariant(dTok, sTok);
    });
    uniquePairs('first initial + last', function (dTok, sTok) {
      if (dTok.length < 2 || sTok.length < 2) return false;
      if (!lastsExactVariant(dTok, sTok)) return false;
      var df = dTok[0], sf = sTok[0];
      if (df === sf) return false;
      return (df.length === 1 && sf.charAt(0) === df) || (sf.length === 1 && df.charAt(0) === sf);
    });
    uniquePairs('spelling', function (dTok, sTok) {
      if (!dTok.length || !sTok.length) return false;
      if (nameKey(dTok.join(' ')) === nameKey(sTok.join(' '))) return false;
      var firstOk = dTok[0] === sTok[0] || (NICK[dTok[0]] && NICK[dTok[0]].indexOf(sTok[0]) >= 0) || closeName(dTok[0], sTok[0], false);
      return firstOk && lastsRelated(dTok, sTok);
    });
    uniquePairs('unique last name', function (dTok, sTok) {
      if (!dTok.length || !sTok.length) return false;
      if (!lastsExactVariant(dTok, sTok)) return false;
      var df = dTok[0], sf = sTok[0];
      var firstOk = firstRelated(df, sf) || (df.length <= 2 && sf.indexOf(df) === 0) || (sf.length <= 2 && df.indexOf(sf) === 0);
      if (!firstOk) return false;
      var nD = 0, nS = 0;
      remainingDrivers().forEach(function (n) { if (lastsExactVariant(nameTokens(n), dTok)) nD++; });
      remainingRows().forEach(function (s) { if (lastsExactVariant(nameTokens(s.name), dTok)) nS++; });
      return nD === 1 && nS === 1;
    });
    return out;
  }
  // Clock-in (Clifford, Dec 13 2026): Cortex planned departure minus 40 min (25 load-out + 15 stand-up/prep). Cortex is the only source;
  // the sign-out sheet stand-up is never read here (a bad sheet row once gave CX322 a 10:50 AM stand-up instead of 11:20 AM). The 10-hour limit = clock-in + 600.
  function clockIn(dep) {
    if (dep) return { at: dep - CFG.CLOCK_IN_BEFORE_DEP_MIN * 60000, src: 'cortex-departure' };
    return { at: null, src: 'unknown' };
  }

  /* ---------- one route ---------- */
  /* Late RTS calculation rebuild (Clifford, Dec 13 2026, FINAL; t237u-t248u). Station-local times (DII5 ET, DII4 CT).
     R           = Cortex routeDuration floored to whole minutes (CX322: 31311 s -> 521), like Cortex's route overview. It runs from planned
                   departure to planned return to station, so it already includes the return stem (never added again).
     Clock-in    = planned departure - 40 (15 stand-up + 25 loadout). 10-hour limit = clock-in + 600.
     Planned day = 15 stand-up + 25 loadout + R + 15 RTS + 30 break = R + 85 minutes from clock-in (CX322: 606).
     Percent     = projected day / day target. Day target = route target + 60: 10-hr 600, 8-hr 480, 10-hr nursery L1/L2/L3 465/519/557
                   (lr-recs.js lrRecsTarget). Margin = limit - projected clock-out (= 600 - day). Projected clock-out = clock-in + day.
     Views:  1 pre-loadout unadjusted        day = R + 85
             2 pre-loadout adjusted          day = R + 85 + modifier (full scorecard Efficiency, minutes vs plan+60; 0 with no history)
             3 on the road before 2 PM local = view 2
             4 on the road from 2 PM local   current pace (first -> latest completed stop, out-of-order aware, 0.6-1.6, 45+ planned min, else view 2):
                                             projected last stop = latest completed stop + time lost since + remaining planned stop minutes x ratio;
                                             projected return = projected last stop + planned stem (planned RTS - planned last stop, NOT scaled);
                                             route = projected return - departure; remaining break = 30 x remaining / (done + remaining) delivery minutes
                                             (delivery minutes = from the first completed stop); day = 40 + route + 15 + remaining break.
     The snapshot's top-level projOut / margin / risk / lenMin (= day) are the AUTO view: pre-loadout = 2, on the road = 3 before 2 PM, 4 from 2 PM.
     Every view is also stored in route.views[1..4] so the page can show any of them. */
  var MIN_ = 60000;
  function dayTargetFor(o) { return RECS.target(o); }
  function mkView(o, n, day, parts) {
    var v = { view: n, day: Math.round(day * 10) / 10, target: o.dayTarget, pct: o.dayTarget ? Math.round(1000 * day / o.dayTarget) / 10 : null,
      projOut: o.clockIn + day * MIN_, margin: Math.round(CFG.HARD_LIMIT_MIN - day) + 0 };
    for (var k in parts) if (Object.prototype.hasOwnProperty.call(parts, k)) v[k] = parts[k];
    return v;
  }
  function planView(o, n, R, mod, basis, plannedLastPe) {
    var day = CFG.STANDUP_MIN + CFG.LOADOUT_MIN + R + CFG.AMZ_RTS_MIN + CFG.AMZ_BREAK_MIN + mod;
    return mkView(o, n, day, { basis: basis, routeMin: Math.round((R + mod) * 10) / 10, cortexRouteMin: R, modifier: Math.round(mod * 10) / 10, breakMin: CFG.AMZ_BREAK_MIN,
      ratio: null, projReturn: o.dep + (R + mod) * MIN_, projLast: plannedLastPe ? plannedLastPe + mod * MIN_ : null, fallback: false });
  }
  function buildRoute(r, raw, ctx, now) {
    var st = CFG.STATIONS[raw.station], tz = st.tz, k = routeKind(r);
    var tids = r.transporterIds || [];
    var names = tids.map(function (id) { return (raw.drivers || {})[id]; }).filter(Boolean);
    var name = names.join(' + ') || null;
    var hist = tids.length === 1 ? histFor(ctx.history, tids[0], names[0]) : null;
    if (!hist && tids.length > 1 && raw.mode === 'live' && raw.details && raw.details[r.routeCode]) {   // rescued route: the route's own driver (most stops) keeps their scorecard
      var ri = rescueInfo({ transporterIds: tids, swappedFrom: r.swappedFrom }, (raw.details[r.routeCode].stops || []).filter(function (x) { return x.drop !== false; }), raw);
      if (ri.summary && ri.summary.separable && ri.summary.primary) hist = histFor(ctx.history, ri.summary.primary, (raw.drivers || {})[ri.summary.primary]);
    }
    var R0 = r.routeDuration ? r.routeDuration / 60 : null;
    var R = R0 == null ? null : Math.floor(R0 + 1e-9);   // whole minutes, truncated, like Cortex's route overview (CX322 31311 s = 521.85 -> 521)
    var d = raw.details && raw.details[r.routeCode];
    var dep = ms((d && d.plannedDepartureTime) || r.plannedDepartureTime);
    var ci = clockIn(dep);
    var o = {
      code: r.routeCode, routeId: r.routeId || null, driver: name, transporterIds: tids,
      swappedFrom: r.swappedFrom || undefined, swappedFromName: r.swappedFrom ? r.swappedFrom.map(function (t) { return (raw.drivers || {})[t] || ''; }).join(' + ') : undefined,   // wrong-route correction (Cortex stop data); absent otherwise
      svc: r.serviceTypeName || '',
      lat: r.lat, lng: r.lng, addon: k.addon, nurseryLevel: k.nurseryLevel, swapLocked: k.swapLocked, blockHrs: k.blockHrs, blockKnown: k.blockKnown,
      routedMin: R, pct: null, dep: dep, clockIn: ci.at, clockInSrc: ci.src, clockInMatch: null, sheetStandup: null, wave: null,   // clockInMatch / sheetStandup / wave kept (always null) so the snapshot schema stays backward compatible
      limit: ci.at ? ci.at + CFG.HARD_LIMIT_MIN * MIN_ : null, blockEnd: null, projOut: null, margin: null, marginBlock: null,
      dayTarget: null, dayMin: null, dayPct: null, lenMin: null, view: null, views: null,
      hist: hist, risk: 'none', reasons: [], live: null, amz: r.progressStatus || null, pos: null
    };
    if (k.blockHrs && R0 != null) o.pct = Math.round(100 * R0 / (k.blockHrs * 60 - 60));   // legacy field: Amazon routed vs (block - 60); the page uses dayPct
    if (!k.addon && k.blockHrs) o.dayTarget = dayTargetFor(o);
    if (ci.at && k.blockHrs) o.blockEnd = ci.at + k.blockHrs * 60 * MIN_;
    if (k.addon || R == null || !ci.at || !o.dayTarget) { o.pos = { lat: r.lat, lng: r.lng, src: 'route center' }; return o; }

    var effAdj = hist ? hist.effAdj : 0;
    var drops = d && d.stops ? d.stops.slice().sort(function (a, b) { return a.seq - b.seq; }).filter(function (s) { return s.drop !== false && ms(s.pe); }) : [];
    var plannedLastPe = drops.length ? ms(drops[drops.length - 1].pe) : null;
    var V = o.views = {};
    V[1] = planView(o, 1, R, 0, 'plan', plannedLastPe);
    V[2] = planView(o, 2, R, effAdj, hist ? 'plan + scorecard' : 'plan (no scorecard history)', plannedLastPe);
    V[3] = planView(o, 3, R, effAdj, hist ? 'plan + scorecard (before 2 PM)' : 'plan (no scorecard history)', plannedLastPe);
    V[4] = null;
    var auto = 2;
    if (raw.mode === 'live') {
      var t = ms(d && d.capturedAt) || now;   // each route is read at the moment its details were captured
      if (d && d.stale) { o.stale = true; o.staleAt = t; }   // Dec 14 2026: details over the per-route time limit, carried from the previous update (numbers as of staleAt)
      auto = localParts(t, tz).min < CFG.PACE_SWITCH_LOCAL_MIN ? 3 : 4;
      if (d && d.stops && d.stops.length) V[4] = live(o, d, R, effAdj, raw, t);
      else o.pos = { lat: r.lat, lng: r.lng, src: 'route center' };
      if (!V[4]) { V[4] = planView(o, 4, R, effAdj, 'no current pace yet: plan + scorecard', plannedLastPe); V[4].fallback = true; }
    } else o.pos = { lat: r.lat, lng: r.lng, src: 'route center' };
    applyView(o, auto);
    var L = o.live;
    if (L) { L.reasonsLive.forEach(function (x) { o.reasons.push(x); }); delete L.reasonsLive; }
    if (L && L.finished) o.risk = 'done';
    if (o.risk !== 'done') {
      if (o.margin < 0) o.reasons.push('Projected ' + (-o.margin) + ' min past the 10-hour limit');
      if (o.marginBlock != null && o.marginBlock < 0) o.reasons.push('Projected ' + (-o.marginBlock) + ' min over its ' + k.blockHrs + '-hour block');
      if (hist && hist.eff != null && hist.eff >= CFG.SLOW_EFF_MIN) o.reasons.push('Driver averages +' + Math.round(hist.eff) + ' min vs plan+60 (scorecard)');
    }
    return o;
  }
  // Puts view n's numbers on the route's top-level fields (what the snapshot summary, risk and recommendations use).
  /* Risk (Clifford, Dec 13 2026, t257u/t259u): High = 60+ min over the 10-hour limit, Watch = 20-59 min over, on track otherwise (incl. 1-19 over). t260u
     over = -margin, rounded to whole minutes like the stored margin. */
  function riskFor(margin) {
    if (margin == null) return 'none';
    var over = -Math.round(margin);
    return over >= CFG.HIGH_MIN_OVER ? 'high' : over >= CFG.WATCH_MIN_OVER && over < CFG.HIGH_MIN_OVER ? 'watch' : Math.round(margin) <= CFG.LOW_MAX_SPARE ? 'low' : 'ok';
  }

  function applyView(o, n) {
    var v = o.views[n]; o.view = n;
    o.projOut = v.projOut; o.margin = v.margin; o.dayMin = v.day; o.dayPct = v.pct; o.lenMin = v.day;
    o.projBasis = n === 1 ? 'plan' : n === 4 && !v.fallback ? 'today' : (o.hist ? 'scorecard' : 'plan');
    if (o.blockEnd && o.blockHrs < 10) o.marginBlock = Math.round((o.blockEnd - o.projOut) / MIN_) + 0;
    o.risk = riskFor(o.margin);
    if (o.live) {   // consumers (Moonwood's efficiency texts) read live.projLast and live.breakAdded: projOut - breakAdded = projected return + 15 RTS
      o.live.breakAdded = Math.round(v.breakMin);
      if (v.projLast != null) o.live.projLast = v.projLast;
    }
  }

  // Out-of-order completion handling (on the road). Default on; set LR_OOO=0 in the environment to fall back to the old span method.
  var LR_OUT_OF_ORDER = !(typeof process !== 'undefined' && process.env && process.env.LR_OOO === '0');
  function plannedSegments(drops, dep) {
    var out = [], prev = dep || null;
    drops.forEach(function (s) {
      var pe = ms(s.pe), seg = 0;
      if (pe != null && prev != null) seg = Math.max(0, (pe - prev) / 60000);
      else if (pe != null && prev == null) seg = null;        // first stop with no departure time: fill with the typical segment below
      if (pe != null) prev = pe;
      out.push(seg);
    });
    var vals = out.filter(function (x) { return x != null && x > 0; }).sort(function (a, b) { return a - b; });
    var med = vals.length ? vals[Math.floor(vals.length / 2)] : 0;
    return out.map(function (x) { return x == null ? med : x; });
  }

  /* Per-stop driver (Cortex route-details stops[].transporterId, kept as stop.tid). The route's own driver = its only Cortex driver, or on a
     multi-driver (rescued) route the listed driver with the most stops. Stops carrying another driver's id are the rescued ones. */
  function stopsHaveTid(drops) { return drops.some(function (x) { return x.tid; }); }
  /* Rescuer rule (Clifford, Dec 13 2026, t254u): a rescuer is judged only on their own original route. raw.rescueIdx (built once per
     snapshot) maps each rescuer's driver id to the routes they rescue on. A stop counts for a route only if it belongs to that route:
     - stop.rc (the stop's own Cortex routeCode, kept by the capture) names another route -> not this route's stop (a rescued stop copied onto
       the rescuer's route keeps the rescued route's code);
     - no rc: a stop on the rescuer's own route with the same planned end time AND location as a stop of a route they
       rescue on -> that rescued stop (planned times alone repeat across routes, so location is required). */
  function fk(x) { return ms(x.pe) + '|' + (+x.lat).toFixed(4) + '|' + (+x.lng).toFixed(4); }   // planned end + location: planned times alone repeat across routes
  function buildRescueIdx(raw) {
    var idx = { byDriver: {} };
    (raw.routes || []).forEach(function (r) {
      if (/^TX/i.test(r.routeCode) || routeKind(r).addon) return;
      var t = r.transporterIds || []; if (t.length < 2) return;
      var d = raw.details && raw.details[r.routeCode]; if (!d || !d.stops) return;
      var own = ownDriver(r, d, raw);
      t.forEach(function (x) { if (x !== own) (idx.byDriver[x] = idx.byDriver[x] || []).push(r.routeCode); });
    });
    return idx;
  }
  /* The route's own driver: its only driver; on a multi-driver (rescued) route, the listed driver who has no other CX route of their own
     (rescuers come from their own route: 641 of 879 multi-driver route captures, Dec 11-13), else the listed driver with the most stops. */
  function ownDriver(r, d, raw) {
    var t = r.transporterIds || [];
    if (t.length <= 1) return t[0] || null;
    var others = {};
    (raw.routes || []).forEach(function (x) { if (x.routeCode !== r.routeCode && /^CX/i.test(x.routeCode)) (x.transporterIds || []).forEach(function (id) { others[id] = 1; }); });
    var noOther = t.filter(function (id) { return !others[id]; });
    if (noOther.length === 1) return noOther[0];
    var cnt = {}; ((d && d.stops) || []).forEach(function (x) { if (x.drop !== false && x.tid && t.indexOf(x.tid) >= 0) cnt[x.tid] = (cnt[x.tid] || 0) + 1; });
    return t.slice().sort(function (a, b) { return (cnt[b] || 0) - (cnt[a] || 0); })[0] || null;
  }
  function rescueInfo(o, drops, raw) {
    var tids = o.transporterIds || [], out = {}, sum = { separable: false, primary: null, stops: 0, done: 0, by: [] };
    var d0 = raw.details && raw.details[o.code];
    var primary = ownDriver({ routeCode: o.code, transporterIds: tids }, d0 || { stops: drops }, raw);
    var idx = raw.rescueIdx, rescuedOn = idx && primary ? (idx.byDriver[primary] || []) : [], peSet = null;
    if (rescuedOn.length) { peSet = {}; rescuedOn.forEach(function (c) { var dd = raw.details[c]; ((dd && dd.stops) || []).forEach(function (x) { if (x.drop !== false && ms(x.pe) && x.lat != null && x.lng != null) peSet[fk(x)] = 1; }); }); }
    drops.forEach(function (x) {
      if ((x.rc && x.rc !== o.code) || (!x.rc && peSet && x.lat != null && x.lng != null && peSet[fk(x)] && (!x.tid || x.tid === primary))) { out[x.seq] = 'foreign'; sum.foreign = (sum.foreign || 0) + 1; }
    });

    if (!stopsHaveTid(drops)) { sum.separable = false; if (tids.length > 1) sum.note = 'rescue on this route: this capture has no per-stop driver, so rescued stops still count'; return { out: out, summary: tids.length > 1 ? sum : null }; }
    sum.separable = true;
    sum.primary = primary;
    if (!primary) return { out: out, summary: null };
    var by = {};
    // after a wrong-route swap, Cortex still lists the swapped-out driver on the route's open stops: those are not rescues
    var own = {}; own[primary] = 1; (o.swappedFrom || []).forEach(function (t) { own[t] = 1; });
    drops.forEach(function (x) { if (!out[x.seq] && x.tid && !own[x.tid]) { out[x.seq] = 1; sum.stops++; var b = by[x.tid] = by[x.tid] || { stops: 0, done: 0, pkgs: 0, pkgsDone: 0, pkgsMissing: 0 }; b.stops++; var fin = !!(x.ae || x.status === 'COMPLETE'); if (fin) { sum.done++; b.done++; } if (typeof x.pkgs === 'number' && x.pkgs >= 0) { b.pkgs += x.pkgs; if (fin) b.pkgsDone += x.pkgs; } else b.pkgsMissing++; } });
    sum.by = Object.keys(by).map(function (t) { return (raw.drivers || {})[t] || 'another driver'; });   // names only (the Late RTS page prints them)
    // Love Letter (Dec 14 2026): per-rescuer stop counts so the page can tell sweepers from rescuers (RESCUE_MIN rule). Ids stay in the
    // Snapshots JSON like routes[].transporterIds already do; no phones. byNames = the same names as by (spec alias).
    sum.byDetail = Object.keys(by).map(function (t) { return { tid: t, name: (raw.drivers || {})[t] || 'another driver', stops: by[t].stops, done: by[t].done, pkgs: by[t].pkgsMissing ? null : by[t].pkgs, pkgsDone: by[t].pkgsMissing ? null : by[t].pkgsDone }; });   /* pkgs = packages (DROP_OFF tasks) on the stops this driver took from the route; null when any of those stops has no package count (older capture) */
    sum.byNames = sum.by.slice();
    if (sum.foreign) sum.rescuedOn = rescuedOn;
    return { out: out, summary: sum.stops || sum.foreign || tids.length > 1 ? sum : null };
  }
  /* Wrong-route correction (Clifford, Dec 13 2026: "If you ever see somebody assigned to the wrong route, just go ahead and swap the information
     for them and swap their name on that other route"). Signal: Cortex's per-stop driver. If ALL of route A's last SWAP_RECENT completed delivery
     stops were done by driver T, T is not on A in Cortex, and T is the only driver of another CX route B, then A's and B's drivers are swapped
     (names, scorecard modifier and every projection input follow the driver; clock-in stays with the route's departure). Skipped when B's own
     recent stops point at a third driver. A rescue never qualifies: the route's own driver keeps completing stops alongside the rescuer.
     Never uses the sign-out sheet. Mutates raw.routes[].transporterIds; returns notes. */
  function correctWrongRoutes(raw) {
    var notes = [], corr = [];
    if (raw.mode !== 'live' || !raw.details) return { notes: notes, corrections: corr };
    var cx = (raw.routes || []).filter(function (r) { return !/^TX/i.test(r.routeCode) && !routeKind(r).addon; });
    var doer = {}, owner = {}, by = {};
    cx.forEach(function (r) {
      by[r.routeCode] = r;
      var t = r.transporterIds || []; if (t.length === 1) (owner[t[0]] = owner[t[0]] || []).push(r.routeCode);
      var d = raw.details[r.routeCode]; if (!d || !d.stops) return;
      var comp = d.stops.filter(function (x) { return x.drop !== false && x.tid && ms(x.ae); }).sort(function (a, b) { return ms(b.ae) - ms(a.ae); }).slice(0, CFG.SWAP_RECENT);
      if (comp.length < CFG.SWAP_RECENT) return;
      if (comp.every(function (x) { return x.tid === comp[0].tid; })) doer[r.routeCode] = comp[0].tid;
    });
    var done = {}, nm = function (t) { return (raw.drivers || {})[t] || 'unknown driver'; };
    cx.forEach(function (A) {
      var T = doer[A.routeCode], ta = A.transporterIds || [];
      if (!T || done[A.routeCode] || ta.length !== 1 || ta.indexOf(T) >= 0) return;
      var Bs = (owner[T] || []).filter(function (c) { return c !== A.routeCode && !done[c]; });
      if (Bs.length !== 1) { notes.push(A.routeCode + ': its last ' + CFG.SWAP_RECENT + ' completed stops were done by ' + nm(T) + (Bs.length ? ', who is on ' + Bs.length + ' routes' : ', who is not on another CX route') + ' in Cortex. Not changed.'); return; }
      var B = by[Bs[0]], x = ta[0];
      if (doer[B.routeCode] && doer[B.routeCode] !== x) { notes.push(A.routeCode + ': last stops done by ' + nm(T) + ' (Cortex has them on ' + B.routeCode + '), but ' + B.routeCode + '\'s last stops were done by ' + nm(doer[B.routeCode]) + '. Not changed.'); return; }
      A.transporterIds = [T]; B.transporterIds = [x]; A.swappedFrom = [x]; B.swappedFrom = [T]; done[A.routeCode] = done[B.routeCode] = 1;
      corr.push({ type: 'swap', routes: [A.routeCode, B.routeCode], drivers: [nm(T), nm(x)], evidence: 'Cortex stop data: last ' + CFG.SWAP_RECENT + ' completed stops' });
      notes.push('Swapped: ' + nm(T) + ' now ' + A.routeCode + ', ' + nm(x) + ' now ' + B.routeCode + ' (Cortex stop data).');
    });
    return { notes: notes, corrections: corr };
  }

  /* On the road: progress, minutes behind, position, and view 4 (current pace). Returns view 4, or null when there is no usable current pace
     (no completed stop yet, or under 45 planned minutes done, or a ratio outside 0.6-1.6): the caller then falls back to view 2. */
  function live(o, d, R, effAdj, raw, now) {
    var stops = d.stops.slice().sort(function (a, b) { return a.seq - b.seq; });
    var dropsAll = stops.filter(function (s) { return s.drop !== false; });
    // Rescues (Clifford, Dec 13 2026): stops done by (or reassigned to) another driver are no longer part of this route: left out of the stop
    // counts, pace, remaining planned minutes, minutes behind and the projected last stop. Needs the per-stop transporter id (stop.tid, kept by the
    // capture since the Dec 13 rebuild). Without it the rescued stops can't be told apart and still count (live.rescue.separable = false).
    var R_ = rescueInfo(o, dropsAll, raw);
    var segAll = plannedSegments(dropsAll, o.dep);
    var drops = dropsAll.filter(function (x) { return !R_.out[x.seq]; });
    var segKept = drops.map(function (x) { return segAll[dropsAll.indexOf(x)]; });
    var isDone = function (s) { return s.status === 'COMPLETE' || ((s.status === 'ATTEMPTED' || s.status === 'COMPLETED') && s.ae); };
    var done = drops.filter(isDone), comp = done.filter(function (s) { return ms(s.ae) && ms(s.pe); });
    var lastDrop = drops.filter(function (s) { return ms(s.pe); }).pop();
    var rts = ms(d.plannedRtsTime) || (o.dep ? o.dep + R * MIN_ : null), finished = d.routeStatus === 'COMPLETED' || (drops.length && done.length === drops.length);
    var L = o.live = { done: done.length, total: drops.length, ratio: null, todayRatio: null, histRatio: null, weight: 0, projLast: null, lastAt: null,
      behindMin: null, finished: !!finished, notStarted: false, stalledMin: null, breakAdded: 0, reasonsLive: [], rescue: R_.summary };
    // Love Letter (Dec 14 2026): the route's own driver by name on a multi-driver route, so poor pace is never attributed to a rescuer
    if (R_.summary && R_.summary.separable && R_.summary.primary && (o.transporterIds || []).length > 1) o.ownName = (raw.drivers || {})[R_.summary.primary] || undefined;
    L.histRatio = R ? Math.round(Math.max(CFG.HIST_RATIO_MIN, Math.min(CFG.HIST_RATIO_MAX, (R + effAdj) / R)) * 100) / 100 : 1;   // informational only (view 3 uses the plan + modifier)
    L.switchAt = '2:00 PM ' + CFG.STATIONS[raw.station].zone;
    var last = comp.length ? comp.reduce(function (a, b) { return ms(a.ae) >= ms(b.ae) ? a : b; }) : null;
    var gps = raw.positions && o.transporterIds.length && raw.positions[o.transporterIds[0]];
    if (gps && gps.lat != null) o.pos = { lat: gps.lat, lng: gps.lng, src: 'gps', at: ms(gps.at) };
    else if (last && last.lat != null) o.pos = { lat: last.lat, lng: last.lng, src: 'last stop', at: ms(last.ae) };
    else o.pos = { lat: o.lat, lng: o.lng, src: 'route center' };
    if (!last || !lastDrop) {
      L.notStarted = true;
      if (o.dep && now - o.dep > CFG.NOT_STARTED_MIN * MIN_ && !finished) L.reasonsLive.push('No delivery yet, ' + Math.round((now - o.dep) / MIN_) + ' min after planned departure');
      return null;
    }
    var first = comp.reduce(function (a, b) { return ms(a.ae) <= ms(b.ae) ? a : b; });
    var plannedDone, plannedLeft, segs = null;
    if (LR_OUT_OF_ORDER) {
      segs = segKept;
      var doneSet = {}; done.forEach(function (s) { doneSet[s.seq] = true; });
      var sumDone = 0, sumOpen = 0;
      drops.forEach(function (s, i) { if (doneSet[s.seq]) sumDone += segs[i]; else sumOpen += segs[i]; });
      plannedDone = Math.max(0, sumDone - (segs[drops.indexOf(first)] || 0));   // from the first completed stop's end (the drive out is not pace)
      plannedLeft = sumOpen;
    } else {
      plannedDone = (ms(last.pe) - ms(first.pe)) / MIN_;
      plannedLeft = Math.max(0, (ms(lastDrop.pe) - ms(last.pe)) / MIN_);
    }
    var actualDone = (ms(last.ae) - ms(first.ae)) / MIN_;
    var today = plannedDone >= CFG.PACE_MIN_PLANNED ? actualDone / plannedDone : null;
    if (today != null && (today < CFG.PACE_MIN_RATIO || today > CFG.PACE_MAX_RATIO)) today = null;
    L.todayRatio = today == null ? null : Math.round(today * 100) / 100;
    L.ratio = L.todayRatio; L.weight = today == null ? 0 : 1;
    L.lastAt = ms(last.ae);
    // Minutes behind, Clifford's method (Dec 11 2026, t137u): latest completed stop's finish vs planned finish of the N-th planned delivery stop (N = deliveries done). + = behind.
    L.behindMinOld = Math.round((ms(last.ae) - ms(last.pe)) / MIN_);
    var plannedWithPe = drops.filter(function (s) { return ms(s.pe); });
    var nDone = Math.min(done.length, plannedWithPe.length), nth = nDone > 0 ? plannedWithPe[nDone - 1] : null;
    L.behindRef = nth ? { n: done.length, seq: nth.seq } : null;
    L.behindMin = nth ? Math.round(((CFG.BEHIND_CLOCK === 'now' ? now : ms(last.ae)) - ms(nth.pe)) / MIN_) : null;
    // planned drive back: planned RTS - planned time of the route's ORIGINAL last delivery stop (rescued stops included), never scaled.
    // Clifford, Dec 13 2026 (t252u): after a rescue keep the original stem; don't re-estimate the drive from the driver's new last stop.
    var origLast = dropsAll.filter(function (s) { return ms(s.pe) && R_.out[s.seq] !== 'foreign'; }).pop() || lastDrop;   // foreign (rescued elsewhere) stops are not this route's stops
    var stem = Math.max(0, (rts - ms(origLast.pe)) / MIN_);
    if (!finished) {
      var idle = (now - ms(last.ae)) / MIN_;
      if (idle >= CFG.STALL_MIN) { L.stalledMin = Math.round(idle); L.reasonsLive.push('No stop completed in ' + Math.round(idle) + ' min'); }
      if (L.behindMin != null && L.behindMin >= CFG.BEHIND_PLAN_MIN) L.reasonsLive.push(L.behindMin + ' min behind Amazon\'s plan');
      if (o.amz === 'AT_RISK' || o.amz === 'BEHIND') L.reasonsLive.push('Amazon flags it ' + o.amz.replace('_', ' ').toLowerCase());
    }
    var projLast, lost = 0;
    if (finished) projLast = ms(last.ae);
    else {
      if (today == null) { L.projLast = null; return null; }      // not enough completed work for a current pace: view 2
      // a stalled van: time already lost since the last stop (beyond the normal gap to the next one) is added
      var next = drops.filter(function (s) { return !isDone(s) && ms(s.pe) && ms(s.pe) >= ms(last.pe); })[0];
      var gap = next ? Math.max(0, (ms(next.pe) - ms(last.pe)) / MIN_) * today : 0;
      if (LR_OUT_OF_ORDER && !next) {          // the driver went back: the next open stop is earlier in the planned order
        var back = drops.filter(function (s) { return !isDone(s) && ms(s.pe); }).pop();
        if (back) gap = Math.max(0, segs[drops.indexOf(back)] || 0) * today;
      }
      lost = Math.max(0, (now - ms(last.ae)) / MIN_ - gap);
      L.lostMin = Math.round(lost);
      projLast = ms(last.ae) + (lost + today * plannedLeft) * MIN_;
    }
    var remain = (projLast - ms(last.ae)) / MIN_;                    // projected remaining delivery minutes (incl. time lost)
    var brk = finished ? 0 : (actualDone + remain > 0 ? CFG.AMZ_BREAK_MIN * remain / (actualDone + remain) : CFG.AMZ_BREAK_MIN);
    var projReturn = projLast + stem * MIN_, route = (projReturn - o.dep) / MIN_;
    var day = CFG.STANDUP_MIN + CFG.LOADOUT_MIN + route + CFG.AMZ_RTS_MIN + brk;
    return mkView(o, 4, day, { basis: finished ? 'finished (actual)' : 'current pace', routeMin: Math.round(route * 10) / 10, cortexRouteMin: R, modifier: null,
      breakMin: Math.round(brk * 10) / 10, ratio: today == null ? null : Math.round(today * 100) / 100, projLast: projLast, projReturn: projReturn,
      stemMin: Math.round(stem * 10) / 10, plannedLeftMin: Math.round(plannedLeft * 10) / 10, lostMin: Math.round(lost), deliveredMin: Math.round(actualDone * 10) / 10,
      remainingMin: Math.round(remain * 10) / 10, fallback: false });
  }

  /* ---------- sweeper hotspots (Dec 13 2026, Clifford): pipeline/lr-recs.js lrHotspots, the same code the page runs ----------
     Route length as a % of target (pre = scorecard pace, live = today's projection), 2+ elevated routes close together, weighted by
     distance from the station and by short routes nearby that can help. Single long routes are listed separately (swap candidates). */
  function zones(routes, mode, stationLL) {
    var H = RECS.hotspots(routes, { basis: mode === 'live' ? 'live' : 'pace', stationLL: stationLL || null, name: areaName,
      pos: function (o) { return mode === 'live' && o.pos ? o.pos : o; } });
    var circled = H.areas.map(function (a) { return { n: a.n, center: a.center, radiusMi: a.radiusMi, area: a.area, sev: a.over100 ? 2 : 1, routes: a.routes, helperCount: a.helperCount, kind: 'sweeper' }; });
    return { circled: circled, covered: [], H: H, singles: H.singles };
  }

  /* ---------- possible sweeper areas (dispatch picks how many to send) ---------- */
  function sweeperAreas(Z, routes) {
    var by = {};
    (routes || []).forEach(function (o) { by[o.code] = o; });
    return Z.H.areas.map(function (a) {
      var rs = a.routes.map(function (c) { return by[c]; }).filter(Boolean);
      var high = rs.filter(function (o) { return o.risk === 'high'; }).length, watch = rs.filter(function (o) { return o.risk === 'watch'; }).length;
      var worst = rs.reduce(function (m, o) { return o.margin != null && o.margin < m ? o.margin : m; }, 999);
      var slow = rs.filter(function (o) { return o.hist && o.hist.eff != null && o.hist.eff >= CFG.SLOW_EFF_MIN; });
      var why = a.why + (worst < 999 ? (worst < 0 ? ' Worst projected clock-out is ' + (-worst) + ' min past the 10-hour limit.' : ' Worst projected clock-out is ' + worst + ' min before the 10-hour limit.') : '');
      var out = {}; for (var k in a) if (Object.prototype.hasOwnProperty.call(a, k)) out[k] = a[k];
      out.zone = a.n; out.high = high; out.watch = watch; out.worstMargin = worst === 999 ? null : worst; out.why = why;
      out.slowDrivers = slow.map(function (o) { return { driver: o.driver, code: o.code, eff: o.hist.eff }; });
      out.minutesNeeded = a.minutesAbove;
      return out;
    });
  }
  function projFor(route, driverRoute) {      // clock-out if driverRoute's driver ran route (same wave)
    var effAdj = driverRoute.hist ? driverRoute.hist.effAdj : 0;
    var ci = driverRoute.clockIn;
    return route.clockIn + (route.routedMin + CFG.STANDUP_MIN + CFG.LOADOUT_MIN + CFG.AMZ_BREAK_MIN + CFG.AMZ_RTS_MIN + effAdj) * 60000;   // clock-in follows the route's departure
  }
  /* Driver swaps (Dec 13 2026, Clifford): any CX route with any other CX route, any wave (lr-recs.js lrSwapPairs). Nursery and
     On-Road Experience routes, 2-driver routes and AmFlex add-ons stay put; TX routes are never in the snapshot. */
  function swapRecs(routes, stationLL) {
    var by = {}; routes.forEach(function (o) { by[o.code] = o; });
    return RECS.swapPairs(routes, { stationLL: stationLL || null }).map(function (p) {
      p.driverNotes = p.swap.map(function (c) { var o = by[c]; return o.hist ? o.driver + ': ' + (o.hist.eff >= 0 ? '+' : '') + o.hist.eff + ' min vs plan avg, ' + o.hist.routeDays + ' route days' : o.driver + ': no scorecard history'; });
      return p;
    });
  }

  /* ---------- pre-loadout pace-swap recommender (applied Dec 11 2026) ----------
     Fastest drivers (lowest scorecard effAdj) onto the longest routes (routed minutes), slowest onto the shortest.
     Only within the same wave (departure within 5 min), block length and van type. Nursery routes, rescues/2-driver routes and
     routes without a known clock-in are locked. A driver's 10-hour limit follows the driver, so margin(driver d on route x)
     = 540 - routed(x) - effAdj(d): clock-in cancels out. Pairwise swaps are applied greedily while each cuts
     (minutes over + 30 per late route) by at least PACE_SWAP_MIN_GAIN. Pre-loadout only. */
  function paceSwapPlan(routes, pairs) {        // Dec 13 2026: the overlay behind "Show recommended swaps" = the all-day pair swaps above
    pairs = pairs || RECS.swapPairs(routes);
    var ov = RECS.applySwaps(routes, pairs), by = {}, moves = [], overlay = {}, before = 0, after = 0, lateB = 0, lateA = 0;
    routes.forEach(function (o) { by[o.code] = o; });
    routes.forEach(function (x) {
      if (x.addon || x.margin == null) return;
      var v = ov[x.code], ma = v ? v.margin : x.margin;
      before += Math.max(0, -x.margin); after += Math.max(0, -ma); if (x.margin < 0) lateB++; if (ma < 0) lateA++;
      if (v) { var d = by[v.from]; overlay[x.code] = { driver: v.driver, margin: ma, projOut: x.limit != null ? x.limit - ma * 60000 : null }; moves.push({ driver: v.driver, from: v.from, to: x.code, marginBefore: d ? d.margin : null, marginAfter: ma }); }
    });
    return { moves: moves, overlay: overlay, lateBefore: lateB, lateAfter: lateA, overMinBefore: before, overMinAfter: after,
      locked: routes.filter(function (o) { return !o.addon && (o.nurseryLevel || o.swapLocked); }).map(function (o) { return o.code; }),
      lockedWhy: routes.filter(function (o) { return !o.addon && (o.nurseryLevel || o.swapLocked); }).map(function (o) { return { route: o.code, why: o.swapLocked || 'nursery' }; }) };
  }

  /* ---------- on-road rescue recommendations ---------- */
  function rescueRecs(routes) {
    var atRisk = routes.filter(function (o) { return o.risk === 'high' && o.live && !o.live.finished; }).sort(function (a, b) { return a.margin - b.margin; });
    var helpers = routes.filter(function (o) { return !o.addon && o.margin != null && o.live && (o.live.finished || o.margin >= CFG.HELPER_MARGIN_MIN) && o.risk !== 'high'; });
    var used = {};
    return atRisk.map(function (a) {
      var need = -a.margin + CFG.RESCUE_OVERHEAD_MIN;
      var perStop = a.live.total && a.routedMin ? a.routedMin / a.live.total : null;
      var cands = helpers.filter(function (h) { return !used[h.code]; }).map(function (h) {
        var mi = miles(h.pos, a.pos); var travel = mi == null ? null : Math.round(mi / CFG.MPH * 60);
        return { h: h, mi: mi, travel: travel, spare: h.margin - (travel || 0) - need };
      }).filter(function (c) { return c.mi != null && c.spare >= 0; }).sort(function (x, y) { return x.mi - y.mi; });
      var c = cands[0];
      var stops = perStop ? Math.max(2, Math.ceil(-a.margin / perStop)) : null;
      if (c) used[c.h.code] = true;
      return { route: a.code, driver: a.driver, shortMin: -a.margin, area: areaName(a.pos), stopsToMove: stops,
        helper: c ? { code: c.h.code, driver: c.h.driver, mi: Math.round(c.mi * 10) / 10, travelMin: c.travel, spareMin: c.spare, finished: c.h.live.finished } : null,
        text: c ? c.h.driver + ' (' + c.h.code + ', ' + (Math.round(c.mi * 10) / 10) + ' mi away) takes ' + (stops ? '~' + stops + ' stops' : 'stops') + ' from ' + a.code
                : 'No route close enough with spare time. Send the sweeper, or a driver from the station.' };
    });
  }

  /* ---------- stored-number rounding (Dec 12 2026) ----------
     Long unrounded floats (15+ digit effAdj, 10+ digit zone centers) can by chance contain a digit run that the
     secret redactor masks as [REDACTED], which breaks the JSON stored on the Snapshots tab. Round what we store:
     lat/lng to 4 decimals (~11 m), every other non-integer number below 1e9 (scores, ratios, percents, miles) to 2 decimals.
     Epoch-ms timestamps (>= 1e11) and integers are left exactly as they are. Calculations above use full precision. */
  function roundStored(v, key) {
    if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) v[i] = roundStored(v[i], key); return v; }
    if (v && typeof v === 'object') { for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) v[k] = roundStored(v[k], k); return v; }
    if (typeof v !== 'number' || !isFinite(v) || Math.floor(v) === v || Math.abs(v) >= 1e11) return v;
    var f = (key === 'lat' || key === 'lng') ? 10000 : 100;
    var r = Math.round(v * f) / f;
    return r === 0 ? 0 : r;
  }

  // Auto view of the snapshot (most routes'): 2 pre-loadout; 3 / 4 on the road before / from 2 PM local. High / Watch counts for every view.
  function autoView(routes, mode) { if (mode !== 'live') return 2; var c = { 3: 0, 4: 0 }; routes.forEach(function (o) { if (o.view === 3 || o.view === 4) c[o.view]++; }); return c[4] > c[3] ? 4 : 3; }
  function byViewCounts(routes) {
    var out = {};
    [1, 2, 3, 4].forEach(function (n) {
      var h = 0, w = 0, lo = 0, okc = 0, any = false;
      routes.forEach(function (o) { var v = o.views && o.views[n]; if (!v || o.addon || o.risk === 'done') return; any = true; var rk = riskFor(v.margin); if (rk === 'high') h++; else if (rk === 'watch') w++; else if (rk === 'low') lo++; else okc++; });
      out[n] = any ? { high: h, watch: w, low: lo, ok: okc } : null;
    });
    return out;
  }

  /* ---------- whole snapshot ---------- */
  /* Stored form of route.views (Dec 13 2026): only what can't be derived, so the snapshot stays inside the sheet's 8 x 45,000 chars.
       1: { day, margin }   2: { day, margin, modifier }   3: { sameAs: 2 } (or like 2)   4: { day, margin, routeMin, breakMin, ratio, projLast, projReturn, stemMin,
       plannedLeftMin, lostMin, deliveredMin, remainingMin [, basis: 'finished (actual)'] }.
     expandViews(route) (exported; the page has the same function) puts back view, target, pct, margin, projOut, routeMin, breakMin and basis. */
  var VIEW_BASIS = { 1: 'plan', 2: 'plan + scorecard', 3: 'plan + scorecard (before 2 PM)', 4: 'current pace' };
  function compactViews(o) {
    if (!o.views) return;
    var V = o.views, out = {};
    [1, 2, 3, 4].forEach(function (n) { var v = V[n]; if (!v) return;
      if (n < 4) { out[n] = { day: v.day, margin: v.margin }; if (v.modifier) out[n].modifier = v.modifier; return; }
      var c = {}; ['day', 'margin', 'routeMin', 'breakMin', 'ratio', 'projLast', 'projReturn', 'stemMin', 'plannedLeftMin', 'lostMin', 'deliveredMin', 'remainingMin'].forEach(function (k) {
        if (v[k] != null) c[k] = (k === 'projLast' || k === 'projReturn') ? Math.round(v[k]) : v[k]; });
      if (v.basis !== VIEW_BASIS[4]) c.basis = v.basis;
      out[4] = c;
    });
    if (out[2] && out[3] && out[2].day === out[3].day && out[2].margin === out[3].margin && out[2].modifier === out[3].modifier) out[3] = { sameAs: 2 };
    o.views = out;
  }
  function expandViews(o) {
    if (!o || !o.views) return o;
    var V = o.views, T = o.dayTarget || null, R = o.routedMin, full = {};
    [1, 2, 3, 4].forEach(function (n) { var c = V[n]; if (!c) return; if (c.sameAs) c = V[c.sameAs]; if (!c) return;
      var v = {}; for (var k in c) if (Object.prototype.hasOwnProperty.call(c, k)) v[k] = c[k];
      v.view = n; v.target = T; v.pct = T ? Math.round(1000 * v.day / T) / 10 : null; if (v.margin == null) v.margin = Math.round(CFG.HARD_LIMIT_MIN - v.day) + 0;
      v.projOut = o.clockIn != null ? Math.round(o.clockIn + v.day * MIN_) : null;
      if (n < 4) { v.modifier = v.modifier || 0; v.routeMin = R != null ? Math.round((R + v.modifier) * 10) / 10 : null; v.breakMin = CFG.AMZ_BREAK_MIN;
        v.projReturn = o.dep != null && v.routeMin != null ? Math.round(o.dep + v.routeMin * MIN_) : null; }
      v.basis = c.basis || VIEW_BASIS[n];
      full[n] = v;
    });
    o.views = full; return o;
  }

  /* Love Letter (Dec 14 2026). Pickup (customer-return) and hub (first-leg / deliver-to-hub) stops from the capture's per-stop pk / hub flags
     (capture-onroad.js, same rule as pickup-cdf-reminder capture-sniffer.js). Stop 1 (station) and stops that belong to another route (rc) are
     left out. done = Cortex status COMPLETE; ATTEMPTED stays not done and is listed. null when the capture has no pk/hub flags (older capture). */
  function stopFlagSummary(raw) {
    if (raw._flagSum !== undefined) return raw._flagSum;
    var known = false, pk = { stops: 0, tasks: 0, done: 0, attempted: [] }, hb = { stops: 0, done: 0, attempted: [] };
    var codes = {}; (raw.routes || []).forEach(function (r) { codes[r.routeCode] = 1; });
    Object.keys(raw.details || {}).forEach(function (code) {
      if (!codes[code]) return;
      ((raw.details[code] || {}).stops || []).forEach(function (x) {
        if (x.pk !== undefined || x.hub !== undefined) known = true;
        if (x.seq === 1 || (x.rc && x.rc !== code)) return;
        var st = String(x.status || '').toUpperCase(), done = st === 'COMPLETE';
        if (+x.pk > 0) { pk.stops++; pk.tasks += +x.pk; if (done) pk.done++; else if (st === 'ATTEMPTED') pk.attempted.push(code + ' stop ' + x.seq); }
        if (x.hub) { hb.stops++; if (done) hb.done++; else if (st === 'ATTEMPTED') hb.attempted.push(code + ' stop ' + x.seq); }
      });
    });
    raw._flagSum = known ? { pickups: pk, hub: hb } : { pickups: null, hub: null };
    return raw._flagSum;
  }
  /* every transporter id that is the OWN driver of a BRDZ route today, TX and AmFlex included (rescuers vs sweepers) */
  function ownTidsOf(raw) {
    var out = {};
    (raw.routes || []).forEach(function (r) {
      var t = r.transporterIds || []; if (!t.length) return;
      var own = t.length === 1 ? t[0] : ownDriver(r, raw.details && raw.details[r.routeCode], raw);
      if (own) out[own] = 1;
    });
    return Object.keys(out).sort();
  }

  function buildSnapshot(raw, ctx, now) {
    ctx = ctx || {}; now = now || raw.pulledAt || Date.now();
    var st = CFG.STATIONS[raw.station]; if (!st) throw new Error('unknown station');
    raw = Object.assign({}, raw, { routes: (raw.routes || []).map(function (r) { var c = {}; for (var k in r) if (Object.prototype.hasOwnProperty.call(r, k)) c[k] = r[k]; c.transporterIds = (r.transporterIds || []).slice(); return c; }) });
    var WR = correctWrongRoutes(raw);
    raw.rescueIdx = raw.mode === 'live' ? buildRescueIdx(raw) : null;
    var routes = (raw.routes || []).filter(function (r) { return !/^TX/i.test(r.routeCode) && r.lat != null && r.lng != null; })
      .map(function (r) { return buildRoute(r, raw, ctx, now); });
    var scored = routes.filter(function (o) { return !o.addon && o.margin != null; });
    var Z = zones(routes, raw.mode, ctx.stationLL || st.ll || null);
    var withMin = routes.filter(function (o) { return !o.addon && !o.nurseryLevel && o.routedMin != null; });   // Dec 13 2026: average non-nursery route length
    var liveR = scored.filter(function (o) { return o.live && o.live.todayRatio != null; });
    var srcCount = function (s) { return routes.filter(function (o) { return o.clockInSrc === s; }).length; };
    var snap = {
      v: 1, station: raw.station, date: raw.day, mode: raw.mode, pulledAt: raw.pulledAt || now, builtAt: now, status: 'ok',
      sources: {
        standups: 'not used (clock-in = Cortex departure - 40 min)',
        standupNote: null,
        sheetNotes: [],
        routeNotes: WR.notes,   // wrong-route swaps made from Cortex stop data (shown on the page)
        stopDrivers: (function () { var any = false; Object.keys(raw.details || {}).forEach(function (c) { var d = raw.details[c]; if (d && d.stops && d.stops.some(function (x) { return x.tid; })) any = true; }); return raw.mode === 'live' ? (any ? 'per-stop driver available' : 'no per-stop driver in this capture') : null; })(),
        history: ctx.history ? ('scorecard ' + (ctx.history.window || '')).trim() : 'unavailable',
        positions: raw.mode === 'live' ? (raw.positions && Object.keys(raw.positions).length ? 'Cortex GPS' : 'last completed stop') : null,
        // old sheet counters stay (all 0) for backward compatibility; cortexDeparture = routes whose clock-in is Cortex departure - 40
        clockIn: { standup: 0, amazonNoMatch: 0, amazonNoSheet: 0, amazonBadStandup: 0, standupShortName: 0, exact: 0, bestGuess: 0, other: srcCount('unknown'), cortexDeparture: srcCount('cortex-departure'), beforeDepartureMin: CFG.CLOCK_IN_BEFORE_DEP_MIN },
        historyMatched: routes.filter(function (o) { return o.hist; }).length
      },
      summary: {
        cxRoutes: routes.filter(function (o) { return !o.addon; }).length, addons: routes.filter(function (o) { return o.addon; }).length,
        avgRoutedMin: withMin.length ? Math.round(avg(withMin.map(function (o) { return o.routedMin; }))) : null,
        high: scored.filter(function (o) { return o.risk === 'high'; }).length, watch: scored.filter(function (o) { return o.risk === 'watch'; }).length, low: scored.filter(function (o) { return o.risk === 'low'; }).length, ok: scored.filter(function (o) { return o.risk === 'ok'; }).length,
        done: scored.filter(function (o) { return o.risk === 'done'; }).length,
        view: autoView(routes, raw.mode), switchAt: '2:00 PM ' + st.zone, byView: byViewCounts(routes),
        avgPace: liveR.length ? Math.round(avg(liveR.map(function (o) { return o.live.todayRatio; })) * 100) / 100 : null, paceRoutes: liveR.length,
        // Love Letter (Dec 14 2026): end-of-day pickup / hub completion and every route's own driver (incl. TX + AmFlex) for the sweeper rule
        pickups: raw.mode === 'live' ? stopFlagSummary(raw).pickups : null, hub: raw.mode === 'live' ? stopFlagSummary(raw).hub : null,
        ownTids: raw.mode === 'live' ? ownTidsOf(raw) : null
      },
      corrections: WR.corrections, routes: routes, zones: Z.circled, covered: Z.covered,
      recs: raw.mode === 'live'
        ? { areas: sweeperAreas(Z, routes), rescues: rescueRecs(routes) }
        : (function () { var sw = swapRecs(routes, ctx.stationLL || st.ll || null); return { areas: sweeperAreas(Z, routes), singles: Z.singles, flags: Z.H.flags || [], swaps: sw, paceSwaps: paceSwapPlan(routes, sw) }; })(),   // Dec 13 2026: hotspots + all-day swaps
      alerts: raw.mode === 'live' ? routes.filter(function (o) { return o.reasons.length && o.risk !== 'done' && (o.risk !== 'ok' || o.live && (o.live.stalledMin || o.live.notStarted)); })
        .map(function (o) { return { route: o.code, driver: o.driver, risk: o.risk, reasons: o.reasons }; }) : [],
      missingDetails: raw.mode === 'live' ? routes.filter(function (o) { return !o.addon && !(raw.details && raw.details[o.code]); }).map(function (o) { return o.code; }) : []
    };
    if (raw.mode === 'live') { var staleCodes = routes.filter(function (o) { return o.stale; }).map(function (o) { return o.code; }); if (staleCodes.length) snap.staleDetails = staleCodes; }   // only present when some route is stale
    routes.forEach(compactViews);
    return roundStored(snap, null);
  }

  var API = { CFG: CFG, buildSnapshot: buildSnapshot, stopFlagSummary: stopFlagSummary, ownTidsOf: ownTidsOf, nameKey: nameKey, nameTokens: nameTokens, levenshtein: levenshtein, jaroWinkler: jaroWinkler, standupIndex: standupIndex, wallToMs: wallToMs, localParts: localParts, miles: miles, areaName: areaName, routeKind: routeKind, histFor: histFor, roundStored: roundStored, expandViews: expandViews, riskFor: riskFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.LRCore = API;
})(this);
