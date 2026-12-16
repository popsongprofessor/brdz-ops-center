/* Re-match of the day's opt-ins against the CURRENT on-road route data (Dec 13 2026, Clifford).
   Clifford: "check whether people are on routes for the opt-in later in the day, because sometimes they're switched into a route later in the day.
   Everybody should be on their assigned route by the time you start texting people ... If somebody gets swapped to a different route, start using
   their new route. That doesn't apply if they're going to go rescue somebody: if they finish their original route, we don't need to do anything."
   Then (t40u): "I only need you to rematch it or check it before the first text wave. After that ... there shouldn't be any more changes."
   So eff.js textwave runs this ONCE per station per day (state.rematch.ranAt), right before the station's first wave; later waves keep the routes set then.
   Pure functions only (no files, no phones, no network). Driver identity = Cortex transporter id.
   How swap / rescue show up in the on-road data (Dec 11-13 history, 587 multi-driver routes checked):
   - A RESCUE is additive: the rescuer keeps their own route and is ADDED to the rescued route ("Toney Randle + Sidney Forester III" on CX348 while Toney stays on CX347),
     or is put on a short-lived add-on route (SV/SA/AT codes, addon:true). The driver is still on the original route.
   - A SWAP removes the driver from the original route (another driver, or nobody, is on it) and puts them on a different standard route.
   - A multi-driver route lists names joined with " + " in the same order as transporterIds. */
'use strict';

function dedupe(a) { return Array.from(new Set(a)); }

/** One pseudo-route per (route, driver) so multi-driver routes can be name-matched. A multi-driver route whose names do not line up with its ids is left out. Add-on routes are never match candidates. */
function expandRoutes(routes) {
  const out = [];
  (routes || []).forEach(o => {
    if (!o || o.addon || !o.driver) return;
    const tids = o.transporterIds || [];
    if (tids.length === 1) { out.push(o); return; }
    const names = String(o.driver).split(' + ');
    if (tids.length > 1 && names.length === tids.length) names.forEach((n, i) => out.push(Object.assign({}, o, { driver: n.trim(), transporterIds: [tids[i]] })));
  });
  return out;
}

/** tid -> standard (non add-on) routes the driver is on right now. */
function routesByDriver(routes) {
  const m = {};
  (routes || []).forEach(o => { if (!o || o.addon) return; (o.transporterIds || []).forEach(t => { (m[t] = m[t] || []).push(o); }); });
  return m;
}

/** deps: { matchReactors, aliases, otherNames }
    in:   { enrolled, reactors (non-late, server nicks already filled), routes (live), preRoutes (pre-loadout snapshot routes, optional) }
    out:  { enrolled, unmatched, events, changed }
    events: { type: 'enrolled'|'swap'|'rescue'|'ambiguous'|'no-route'|'unmatched', driver, code?, from?, to?, also?, why? }  (names and route codes only) */
function rematch(input, deps) {
  const routes = input.routes || [], byCode = {}; routes.forEach(o => { byCode[o.code] = o; });
  const by = routesByDriver(routes), events = [];
  const enrolled = (input.enrolled || []).map(e => Object.assign({}, e));
  const addonsOf = tid => routes.filter(o => o.addon && (o.transporterIds || []).indexOf(tid) >= 0).map(o => o.code);

  // 1. already enrolled: swap / rescue / keep
  enrolled.forEach(e => {
    const orig = byCode[e.code], onOrig = !!(orig && (orig.transporterIds || []).indexOf(e.transporterId) >= 0);
    const others = (by[e.transporterId] || []).filter(o => o.code !== e.code).map(o => o.code);
    if (onOrig) { if (others.length || addonsOf(e.transporterId).length) events.push({ type: 'rescue', driver: e.driver, code: e.code, also: dedupe(others.concat(addonsOf(e.transporterId))), why: 'still on own route, also on another route (rescue): kept on ' + e.code + ', no text for the other route' }); return; }
    if (!orig) {
      if (others.length) { e.rematchSkip = 'original route ' + e.code + ' is not in the on-road data and the driver is on ' + others.join(', ') + ': not switched'; events.push({ type: 'ambiguous', driver: e.driver, code: e.code, also: others, why: e.rematchSkip }); }
      return;                                                           // not on any route and the route is gone: textwave reports it
    }
    if (!others.length) { events.push({ type: 'no-route', driver: e.driver, code: e.code, why: 'no longer on ' + e.code + ' and not on any other route yet' }); return; }
    if (others.length > 1) { e.rematchSkip = 'no longer on ' + e.code + ' but on ' + others.length + ' routes (' + others.join(', ') + '), no clear swap'; events.push({ type: 'ambiguous', driver: e.driver, code: e.code, also: others, why: e.rematchSkip }); return; }
    const n = byCode[others[0]], ownerNow = (orig.transporterIds || []).length ? 'now with another driver' : 'no driver now';
    events.push({ type: 'swap', driver: e.driver, from: e.code, to: n.code, why: 'swapped: left ' + e.code + ' (' + ownerNow + '), now on ' + n.code });
    e.prevCode = e.code; e.code = n.code; e.routeId = n.routeId || null; e.rematchNote = 'swapped from ' + e.prevCode;
  });
  // the same driver on the same route twice (two reactors, one person) -> keep the first
  const seen = {}, kept = [];
  enrolled.forEach(e => { const k = e.code + ':' + e.transporterId; if (seen[k]) { events.push({ type: 'ambiguous', driver: e.driver, code: e.code, why: 'duplicate enrollment dropped' }); return; } seen[k] = 1; kept.push(e); });

  // 2. late assignments: match every non-enrolled reactor against the live routes
  const have = {}; kept.forEach(e => { have[(e.reactor || '').toLowerCase()] = 1; });
  const haveTid = {}; kept.forEach(e => { haveTid[e.transporterId] = 1; });
  const m = deps.matchReactors(input.reactors || [], expandRoutes(routes), deps.aliases || {}, deps.otherNames || {});
  const preBy = routesByDriver(input.preRoutes || []);
  const unmatched = [];
  m.enrolled.forEach(r => {
    if (have[(r.reactor || '').toLowerCase()] || haveTid[r.transporterId]) return;       // already enrolled (by this reactor, or this driver via another reactor)
    const own = by[r.transporterId] || [];
    let pick = null, why = null;
    if (own.length === 1) pick = own[0];
    else if (own.length > 1) {                                                           // on several routes with no enrollment route: the driver's own route is the one they had in the pre-loadout snapshot
      const pre = (preBy[r.transporterId] || []).map(o => o.code), c = own.filter(o => pre.indexOf(o.code) >= 0);
      if (c.length === 1) pick = c[0]; else why = 'on ' + own.length + ' routes (' + own.map(o => o.code).join(', ') + ') and none is clearly their own';
    } else why = 'only on an add-on route';
    if (!pick) { unmatched.push({ reactor: r.reactor, reason: why + ', not enrolled' }); events.push({ type: 'ambiguous', driver: r.driver, also: own.map(o => o.code), why: r.reactor + ': ' + why + ', not enrolled' }); return; }
    kept.push({ reactor: r.reactor, driver: r.driver || pick.driver, code: pick.code, routeId: pick.routeId || null, transporterId: r.transporterId, matchedBy: r.matchedBy + ', late assignment', rematchNote: 'enrolled at the re-match (assigned after the morning snapshot)' });
    have[(r.reactor || '').toLowerCase()] = 1; haveTid[r.transporterId] = 1;
    events.push({ type: 'enrolled', driver: r.driver, code: pick.code, why: 'on ' + pick.code + ' now (was not on a route in the morning snapshot)' });
  });
  m.unmatched.forEach(u => { const first = String(u.reactor).split(' / ')[0].toLowerCase(); if (!have[first]) unmatched.push(u); });
  // off-route reactors (not working today) are dropped silently; see resemblesAnyDriver below
  const dayNames = (input.dayNames && input.dayNames.length) ? input.dayNames : namesOfRoutes([].concat(routes, input.preRoutes || []));
  const rxByLabel = {}; (input.reactors || []).forEach(rx => { rxByLabel[[rx.serverNick, rx.nickname, rx.display, rx.username].filter(Boolean).join(' / ')] = rx; });
  const offRoute = [];
  const stillUnmatched = unmatched.filter(u => {
    const rx = rxByLabel[u.reactor] || { display: String(u.reactor).split(' / ')[0], nickname: String(u.reactor).split(' / ')[1] };
    if (resemblesAnyDriver(rx, dayNames, deps.aliases || {})) return true;
    offRoute.push(u); return false;
  });
  unmatched.length = 0; stillUnmatched.forEach(u => unmatched.push(u));
  unmatched.forEach(u => events.push({ type: 'unmatched', driver: u.reactor, why: u.reason }));
  return { enrolled: kept, unmatched, offRoute, events: events.filter((x, i, a) => !(x.type === 'unmatched' && a.some(y => y.type === 'ambiguous' && String(y.why).indexOf(String(x.driver).split(' / ')[0]) === 0))), changed: events.some(x => x.type === 'swap' || x.type === 'enrolled') };
}

/** Short lines for chat / NOTE: output (no phones). */
function describe(events, short) {
  const sn = short || (n => n);
  return events.map(e => {
    if (e.type === 'swap') return sn(e.driver) + ' ' + e.from + ' -> ' + e.to + ' (swap)';
    if (e.type === 'enrolled') return sn(e.driver) + ' enrolled on ' + e.code + ' (late assignment)';
    if (e.type === 'rescue') return sn(e.driver) + ' kept on ' + e.code + ' (also on ' + e.also.join(', ') + ': rescue)';
    if (e.type === 'ambiguous') return sn(e.driver) + (e.code ? ' ' + e.code : '') + ': ' + e.why;
    if (e.type === 'no-route') return sn(e.driver) + ' ' + e.code + ': ' + e.why;
    return 'not matched: ' + e.driver + ' (' + e.why + ')';
  });
}

/* Off-route reactors (Dec 13 2026, Clifford: "he just isn't working today. He hearted it, but he doesn't have a matching route, so you don't need to worry
   about him anymore, or people in a similar situation when they're not on route"). "Not on any route" cannot be told apart from "name did not match", so a reactor whose
   name / nickname / display / username resembles NO driver on any of today's routes (morning snapshot, every on-road capture of the day, the current live routes) is treated as
   off-route and ignored silently. The resemblance test is deliberately loose, so a reactor who might be a driver on a route stays reported as unmatched. */
const SU = require('./standup-match.js');
const lev1 = (a, b) => { if (Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, e = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++e > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return e + (a.length - i) + (b.length - j) <= 1; };
/** Loose: does one reactor label look like this driver name? */
function labelResembles(label, driver, isHandle) {
  const rt = SU.tokens(label), dt = SU.tokens(driver);
  if (!rt.length || !dt.length) return false;
  const f = dt[0], sur = dt.slice(1);
  if (rt.length >= 2) {
    const rl = rt[rt.length - 1];
    const lastOk = sur.some(s => s === rl || (Math.min(s.length, rl.length) >= 4 && lev1(s, rl)) || (rl.length === 1 && s.charAt(0) === rl));
    const firstOk = SU.firstScore(f, rt[0]) > 0 || (rt[0].length === 1 && f.charAt(0) === rt[0]) || (Math.min(f.length, rt[0].length) >= 4 && lev1(f, rt[0]));
    if (lastOk && firstOk) return true;
  }
  const h = String(label).toLowerCase().replace(/[^a-z]/g, '');
  if (h.length >= 5 && sur.length) {                                   // handle "matthewcollett30": first name then a surname run together
    if (sur.some(s => s.length >= 3 && h.indexOf(f) === 0 && h.indexOf(s, f.length) >= 0)) return true;
    if (sur.some(s => h.indexOf(s) === 0 && h.length > s.length && f.indexOf(h.slice(s.length)) === 0)) return true;
  }
  if (rt.length === 1 && !isHandle && rt[0].length >= 3) return SU.firstScore(f, rt[0]) > 0 || sur.indexOf(rt[0]) >= 0;   // bare first name (or bare surname) that a driver on a route has
  return false;
}
/** reactor: {display, nickname, serverNick, username}; names: every driver name seen today; aliases: config/aliases.json. */
function resemblesAnyDriver(reactor, names, aliases) {
  aliases = aliases || {};
  const labels = [['serverNick', reactor.serverNick], ['nickname', reactor.nickname], ['display', reactor.display], ['username', reactor.username]].filter(x => x[1]);
  for (const [src, l] of labels) {
    const a = aliases[String(l).trim().toLowerCase()];
    const cands = a ? [[a, false]] : [[l, src === 'username' || (reactor.username && String(l).trim().toLowerCase() === String(reactor.username).trim().toLowerCase())]];
    for (const [lab, handle] of cands) if (names.some(n => labelResembles(lab, n, handle))) return true;
  }
  return false;
}
/** Every driver name on a list of routes (multi-driver "A + B" split), plus a capture's drivers map. */
function namesOfRoutes(routes, driversMap) {
  const out = [];
  (routes || []).forEach(o => String((o && o.driver) || '').split(' + ').forEach(n => { if (n.trim()) out.push(n.trim()); }));
  if (driversMap && typeof driversMap === 'object') Object.values(driversMap).forEach(n => { if (typeof n === 'string' && n.trim()) out.push(n.trim()); });
  return out;
}

module.exports = { rematch, expandRoutes, routesByDriver, describe, resemblesAnyDriver, labelResembles, namesOfRoutes };
