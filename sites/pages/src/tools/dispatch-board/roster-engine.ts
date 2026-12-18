// @ts-nocheck
/* Night roster math for the Daily Dispatch Board, ported from Grok's Rostering engine (tools/night-roster/src/engine.js).
   Change: drivers under 30 lifetime routes (newDriver) are placed right after nursery drivers. */
/* Night Roster engine: the SAME code runs on the box (compile + tests) and in the Operations Center page (inlined by build.js).
   No secrets, no ids, no phone numbers. Pure functions only. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const NREngine: any = (function () {
  'use strict';
  var STATIONS = { DII5: { tz: 'America/Detroit', zone: 'ET' }, DII4: { tz: 'America/Chicago', zone: 'CT' } };
  var DEFAULTS = { affinityWeight: 3, recentDays: 7, paceDays: 42, affinityDays: 30, unknownPenalty: 10, shrinkDays: 2, budDefault: 2 };
  var ROLE_ORDER = ['C0', 'LD', 'ORE Driver', 'ORE Trainer', 'Nursery', 'Sweeper', 'EDV', 'Gas', 'BUD', 'Not needed', 'Unrostered'];

  function dayIn(ms, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
  function addDays(d, n) { var t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
  function nameKey(n) { var t = String(n || '').toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/['-]/g, '').split(/\s+/).filter(function (x) { return x && ['jr', 'sr', 'ii', 'iii', 'iv'].indexOf(x) < 0; }); return t.length ? t[0] + ' ' + t[t.length - 1] : ''; }

  /* ---------- service type -> group ---------- */
  function svcGroup(svc) {
    var s = String(svc || '');
    if (/nursery/i.test(s)) return 'Nursery';
    if (/on-?road experience/i.test(s)) return /rider/i.test(s) ? 'ORE Rider' : 'ORE';
    if (/electric|rivian|\bedv\b/i.test(s)) return 'EDV';
    if (/extra large|large van|custom delivery|cdv|standard parcel/i.test(s)) return 'Gas';   // no step vans; Prime is not a van size (Clifford Dec 17 2026)
    if (/dsp initiated|cycle ?0|\btx\b/i.test(s)) return 'C0';
    return 'Other';
  }
  /* ---------- Cortex shift name -> block ---------- */
  function shiftBlock(name) {
    var n = String(name || '').trim();
    if (/cycle\s*0|\bc0\b/i.test(n)) return 'C0';
    if (/^lead\s*(da|driver)/i.test(n)) return 'LD';
    if (/^training|first.?day|\bore\b|on-?road/i.test(n)) return 'ORE';
    if (/^bud\b|back.?up/i.test(n)) return 'BUD';
    if (/^driver/i.test(n)) return 'Driver';
    if (/call\s*out/i.test(n)) return 'CALL OUT';
    if (/^vto\b/i.test(n)) return 'VTO';
    return 'Other';   // Dispatch, Management, Unavailable, Van Maintenance, Performance Ride Along, Light Mobility…
  }
  function classifyCallout(comment) { var c = String(comment || '').toLowerCase(); if (/\bncns\b|no[\s-]*call[\s-]*no[\s-]*show/.test(c)) return 'NCNS'; if (/abandon|walked off|walk off|left route/.test(c)) return 'WOJ'; if (/\blate\b/.test(c)) return 'LATE'; if (/\bearly\b/.test(c)) return 'EARLY'; return 'CALL OUT'; }

  /* Dec 14 2026 round 3: Cortex service type -> gas van size (XL / L / CDV) and nursery EDV (service types like 'Nursery Route Level 1 - Electric Vehicle'). */
  function gasType(svc) { var s = String(svc || ''); if (/extra large|\bxl\b/i.test(s)) return 'XL'; if (/custom delivery|\bcdv\b/i.test(s)) return 'CDV'; if (/large/i.test(s)) return 'L'; return ''; }
  function nurseryIsEdv(svc) { return /nursery/i.test(String(svc || '')) && /electric|rivian|\bev\b/i.test(String(svc || '')); }
  /* ---------- route counts from Cortex work buckets ---------- */
  function countsFromBuckets(buckets, drivers, budDefault) {
    var c = { edv: 0, gas: 0, nursery: 0, nurseryEdv: 0, ore: 0, c0: 0, ld: 0, bud: budDefault == null ? DEFAULTS.budDefault : budDefault, sweep: 0 };
    var bt = { EDV: 0, XL: 0, L: 0, CDV: 0, other: 0 };
    (buckets || []).forEach(function (b) { var g = svcGroup(b.svc), q = +b.offered || 0; if (g === 'EDV') { c.edv += q; bt.EDV += q; } else if (g === 'Gas') { c.gas += q; var t = gasType(b.svc); if (t) bt[t] += q; else bt.other += q; } else if (g === 'Nursery') { c.nursery += q; if (nurseryIsEdv(b.svc)) c.nurseryEdv += q; } else if (g === 'ORE') c.ore += q; });
    c.byType = bt;
    (drivers || []).forEach(function (d) { if (d.block === 'C0') c.c0++; if (d.block === 'LD') c.ld++; if (d.block === 'ORE') c.ore = Math.max(c.ore, (drivers || []).filter(function (x) { return x.block === 'ORE'; }).length); if (d.block === 'BUD') c.bud = Math.max(c.bud, (drivers || []).filter(function (x) { return x.block === 'BUD'; }).length); });
    return c;
  }

  /* ---------- fit score per vehicle group ---------- */
  function groupMeans(drivers) {
    var m = {}; ['EDV', 'Gas'].forEach(function (g) { var s = 0, n = 0; drivers.forEach(function (d) { var p = d.pace && d.pace[g]; if (p && p.n) { s += p.avg * p.n; n += p.n; } }); m[g] = n ? s / n : 0; });
    return m;
  }
  function paceFor(d, g, means, set) {
    var p = d.pace && d.pace[g];
    if (!p || !p.n) return means[g] + set.unknownPenalty;
    return (p.avg * p.n + means[g] * set.shrinkDays) / (p.n + set.shrinkDays);   // few days -> pulled toward the station average
  }
  function fit(d, g, means, set) {
    if (g === 'EDV' && d.edvOk === false) return -Infinity;   // not EDV-qualified in Cortex
    var aff = (d.aff && d.aff[g]) || 0;
    var base = -paceFor(d, g, means, set) + set.affinityWeight * aff;
    /* Dec 14 2026 (Clifford): per-driver vehicle preference flags EDV / Gas / CDV from the shared Driver Vehicle Prefs tab.
       CDV counts as Gas here (the XL / L / CDV split happens after the roster, in NPCore.splitGas). No flags = no change. */
    var pf = d.prefs;
    if (pf && (pf.EDV || pf.Gas || pf.CDV)) base += (g === 'EDV' ? pf.EDV : (pf.Gas || pf.CDV)) ? (set.prefBonus == null ? 25 : set.prefBonus) : -(set.prefPenalty == null ? 60 : set.prefPenalty);
    return base;
  }

  /* ---------- best split of one tier between EDV and Gas (optimal for two groups) ---------- */
  function splitTier(list, capE, capG, means, set, overrides, forcedMap) {
    var out = { E: [], G: [], left: [] };
    var forced = [], free = [];
    list.forEach(function (d) {
      var fe = fit(d, 'EDV', means, set), fg = fit(d, 'Gas', means, set), nat = fe >= fg ? 'EDV' : 'Gas';
      d._fe = fe; d._fg = fg; d._nat = nat;
      /* Dec 14 2026 round 2: an explicit EDV / Gas choice by dispatch (the van-type dropdown). Placed before everyone else, like an override. */
      var fz = forcedMap && forcedMap[d.name];
      if (fz === 'EDV' || fz === 'Gas') { if (fz === 'EDV' && fe === -Infinity) free.push(d); else { d._fz = fz; forced.push({ d: d, g: fz }); } }
      else if (overrides && overrides[d.name]) { var want = nat === 'EDV' ? 'Gas' : 'EDV'; if (want === 'EDV' && fe === -Infinity) free.push(d); else forced.push({ d: d, g: want }); }
      else free.push(d);
    });
    forced.forEach(function (x) { if (x.g === 'EDV' && capE > 0) { out.E.push(x.d); x.d._ov = !x.d._fz; capE--; } else if (x.g === 'Gas' && capG > 0) { out.G.push(x.d); x.d._ov = !x.d._fz; capG--; } else { x.d._ovFail = x.g; free.push(x.d); } });
    // more drivers than routes: keep the best fits (fastest); the rest are left for BUD / unrostered
    var best = function (d) { return Math.max(d._fe, d._fg); };
    free.sort(function (a, b) { return best(b) - best(a) || a.name.localeCompare(b.name); });
    // fill the room in best-fit order; drivers without the EDV qualification can only use Gas room
    var room = capE + capG, take = [], unqTaken = 0;
    free.forEach(function (d) {
      var unq = d._fe === -Infinity;
      if (take.length < room && (!unq || unqTaken < capG)) { take.push(d); if (unq) unqTaken++; } else out.left.push(d);
    });
    take.sort(function (a, b) { return (b._fe - b._fg) - (a._fe - a._fg) || a.name.localeCompare(b.name); });
    var m = take.length, unq = take.filter(function (d) { return d._fe === -Infinity; }).length;
    var lo = Math.max(0, m - capG), hi = Math.min(capE, m - unq);
    if (hi < lo) { hi = Math.min(capE, m); }
    var bestX = lo, bestS = -Infinity;
    for (var x = lo; x <= hi; x++) {
      var s = 0; for (var i = 0; i < m; i++) { var v = i < x ? take[i]._fe : take[i]._fg; s += (v === -Infinity ? -1e6 : v); }
      if (s > bestS) { bestS = s; bestX = x; }
    }
    take.forEach(function (d, i) { (i < bestX ? out.E : out.G).push(d); });
    return out;
  }

  /* ---------- the roster ---------- */
  function build(inputs, counts, picks, settings) {
    var set = {}; Object.keys(DEFAULTS).forEach(function (k) { set[k] = settings && settings[k] != null ? settings[k] : DEFAULTS[k]; });
    picks = picks || {}; var trainers = picks.trainers || {}, sweepers = picks.sweepers || {}, overrides = picks.overrides || {}, forcedPick = picks.forced || {};
    var c = {}; ['edv', 'gas', 'c0', 'ld', 'ore', 'nursery', 'sweep', 'bud'].forEach(function (k) { var v = parseInt(counts && counts[k], 10); c[k] = isNaN(v) || v < 0 ? 0 : v; });
    var drivers = (inputs.drivers || []).map(function (d) { var o = {}; for (var k in d) o[k] = d[k]; return o; });
    var means = groupMeans(drivers), rows = [], warn = [], taken = {};
    function put(d, role, why, extra) { taken[d.name] = 1; var r = { name: d.name, role: role, why: why, d: d }; if (extra) for (var k in extra) r[k] = extra[k]; rows.push(r); return r; }
    // 1) Cortex blocks: C0, LD, ORE driver (trainee), BUD
    drivers.forEach(function (d) {
      if (d.block === 'C0') put(d, 'C0', 'Cortex Cycle 0 shift');
      else if (d.block === 'LD') put(d, 'LD', 'Cortex Lead DA shift');
      else if (d.block === 'TRAINER') put(d, 'ORE Trainer', 'Cortex Training shift: rides along with a first-route driver (Rider block after 7 PM), no route block');
      else if (d.block === 'ORE') put(d, 'ORE Driver', 'Cortex ORE shift (driving)');
      else if (d.block === 'BUD') put(d, 'BUD', 'Cortex BUD shift');
    });
    // 2) Nursery: most recent route was a Nursery route
    //    Lowest Nursery level first (newest drivers); a nursery driver with no Nursery block left still gets a regular route block.
    var lvl = function (d) { var m = /level\s*(\d)/i.exec(d.nursery.svc || ''); return m ? +m[1] : 9; };
    var nurs = drivers.filter(function (d) { return !taken[d.name] && d.nursery; }).sort(function (a, b) { return lvl(a) - lvl(b) || String(b.nursery.date).localeCompare(String(a.nursery.date)) || a.name.localeCompare(b.name); });
    var nurseryExtra = 0;
    nurs.forEach(function (d, i) { if (i < c.nursery) put(d, 'Nursery', 'Most recent route was ' + (d.nursery.svc || 'a Nursery route') + (d.nursery.date ? ' (' + d.nursery.date + ')' : '')); else { d._nurseryExtra = true; nurseryExtra++; } });
    // 3) Dispatch picks: ORE trainers and Sweepers
    drivers.forEach(function (d) {
      if (taken[d.name]) return;
      if (trainers[d.name]) put(d, 'ORE Trainer', 'Picked by dispatch (ORE trainer)');
      else if (sweepers[d.name]) put(d, 'Sweeper', 'Picked by dispatch (sweeper)');
    });
    Object.keys(trainers).forEach(function (n) { if (trainers[n] && !rows.some(function (r) { return r.name === n && r.role === 'ORE Trainer'; }) && drivers.some(function (d) { return d.name === n; })) warn.push(n + ' was picked as ORE trainer but already has a locked block'); });
    Object.keys(sweepers).forEach(function (n) { if (sweepers[n] && !rows.some(function (r) { return r.name === n && r.role === 'Sweeper'; }) && drivers.some(function (d) { return d.name === n; })) warn.push(n + ' was picked as sweeper but already has a locked block'); });
    // 4) EDV / Gas routes by tier: reliable, then recent call-out, then recent NCNS
    /* Board (Clifford Dec 16 2026): drivers under 30 lifetime routes (d.newDriver) must get a route: tier -1, placed before everyone else. */
    /* Clifford Dec 17 2026: nursery drivers and drivers under 30 lifetime routes are ALWAYS rostered first; recent call-outs / NCNS never push them down. */
    var tier = function (d) { return (d.newDriver || d.nursery) ? -1 : d.ncns7 ? 2 : (d.co7 && d.co7.length) ? 1 : 0; };
    var capE = c.edv, capG = c.gas, leftovers = [];
    // 3b) Round 2: explicit EDV / Gas choices by dispatch are placed first, in any tier, so a swap (one driver up, one down) moves nobody else
    drivers.forEach(function (d) {
      var f = forcedPick[d.name]; if (taken[d.name] || (f !== 'EDV' && f !== 'Gas')) return;
      if (f === 'EDV' && fit(d, 'EDV', means, set) === -Infinity) { d._fzFail = 'not EDV-qualified in Cortex'; return; }
      if ((f === 'EDV' ? capE : capG) <= 0) { d._fzFail = f + ' routes already full'; return; }
      if (f === 'EDV') capE--; else capG--;
      put(d, f, 'Set by dispatch: ' + f, { forced: true, override: false });
    });
    /* Clifford Dec 17 2026: nursery drivers left without a Nursery block always get a gas route (gas van) before anyone else does. */
    drivers.forEach(function (d) {
      if (taken[d.name] || !d.nursery || forcedPick[d.name]) return;
      if (capG > 0) { capG--; put(d, 'Gas', 'Nursery driver: regular gas block first (Cortex makes it a Nursery route at 7:00 PM)'); }
      else d._nurseryNoGas = true;
    });
    [-1, 0, 1, 2].forEach(function (t) {
      var list = drivers.filter(function (d) { return !taken[d.name] && tier(d) === t; });
      if (!list.length) return;
      var s = splitTier(list, capE, capG, means, set, overrides, forcedPick);
      var noteFor = function (d) { return (d._nurseryNoGas ? ' · nursery driver but gas routes were full' : '') + (d._fzFail ? ' · your EDV / Gas choice was not possible: ' + d._fzFail : '') + (d._ovFail ? ' · override to ' + d._ovFail + ' not possible: ' + d._ovFail + ' routes already full' : ''); };
      var note = t === -1 ? ' · nursery or under 30 lifetime routes: placed first' : t === 2 ? ' · NCNS in last ' + set.recentDays + ' days: placed after reliable drivers' : t === 1 ? ' · call-out in last ' + set.recentDays + ' days: placed after reliable drivers' : '';
      s.E.forEach(function (d) { capE--; put(d, 'EDV', (d._fz ? 'Set by dispatch: EDV' : d._ov ? 'Override: building EDV affinity' : d._nat === 'EDV' ? 'Best fit EDV' : 'Gas routes full or better overall split') + note + noteFor(d), { override: !!d._ov, forced: !!d._fz }); });
      s.G.forEach(function (d) { capG--; put(d, 'Gas', (d._fz ? 'Set by dispatch: Gas' : d._ov ? 'Override: building Gas affinity' : d._nat === 'Gas' ? (d._fe === -Infinity ? 'Gas (not EDV-qualified in Cortex)' : 'Best fit Gas') : 'EDV routes full or better overall split') + note + noteFor(d), { override: !!d._ov, forced: !!d._fz }); });
      s.left.forEach(function (d) { leftovers.push(d); });
    });
    // 5) Leftovers: reliable -> BUD slots, then "Not needed"; recent call-out / NCNS -> Unrostered (never BUD)
    var budLeft = c.bud - rows.filter(function (r) { return r.role === 'BUD'; }).length;
    leftovers.sort(function (a, b) { return tier(a) - tier(b) || Math.max(b._fe, b._fg) - Math.max(a._fe, a._fg); });
    leftovers.forEach(function (d) {
      var t = tier(d);
      if (t > 0) put(d, 'Unrostered', (t === 2 ? 'NCNS' : 'Call-out') + ' in last ' + set.recentDays + ' days and routes were full: not put on a route or BUD');
      else if (budLeft > 0) { budLeft--; put(d, 'BUD', 'Routes full: BUD (slowest fit of the reliable drivers left)'); }
      else put(d, 'Not needed', 'Routes and BUD slots full (VTO candidate)');
    });
    // 6) Checks
    var n = function (role) { return rows.filter(function (r) { return r.role === role; }).length; };
    var newLeft = rows.filter(function (r) { return (r.d.newDriver || r.d.nursery) && (r.role === 'BUD' || r.role === 'Not needed' || r.role === 'Unrostered'); });
    if (newLeft.length) warn.push(newLeft.length + ' nursery / under-30 driver(s) without a route: ' + newLeft.map(function (r) { return r.name; }).join(', '));
    var nurseryNoGas = drivers.filter(function (d) { return d._nurseryNoGas; });
    if (nurseryNoGas.length) warn.push(nurseryNoGas.length + ' nursery driver(s) could not get a gas route (gas routes full): ' + nurseryNoGas.map(function (d) { return d.name; }).join(', '));
    if (capE > 0) warn.push(capE + ' EDV route' + (capE > 1 ? 's' : '') + ' still open');
    if (capG > 0) warn.push(capG + ' Gas route' + (capG > 1 ? 's' : '') + ' still open');
    if (n('Nursery') < c.nursery) warn.push((c.nursery - n('Nursery')) + ' Nursery block(s) without a nursery driver: give them to new drivers');
    if (n('ORE Trainer') < Math.max(c.ore, n('ORE Driver'))) warn.push((Math.max(c.ore, n('ORE Driver')) - n('ORE Trainer')) + ' ORE trainer(s) still to pick');
    if (n('Sweeper') < c.sweep) warn.push((c.sweep - n('Sweeper')) + ' sweeper(s) still to pick');
    if (n('Sweeper') > c.sweep) warn.push((n('Sweeper') - c.sweep) + ' more sweeper(s) picked than sweeper slots');
    if (budLeft > 0) warn.push(budLeft + ' BUD slot(s) open');
    if (n('C0') < c.c0) warn.push((c.c0 - n('C0')) + ' C0 block(s) without a C0 shift in Cortex');
    if (n('LD') < c.ld) warn.push((c.ld - n('LD')) + ' Lead Driver block(s) without a Lead DA shift in Cortex');
    rows.sort(function (a, b) { return ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name); });
    rows.forEach(function (r) { r.paceE = r.d.pace && r.d.pace.EDV || null; r.paceG = r.d.pace && r.d.pace.Gas || null; });
    var summary = { edv: n('EDV'), gas: n('Gas'), edvNeed: c.edv, gasNeed: c.gas, c0: n('C0'), ld: n('LD'), oreD: n('ORE Driver'), oreT: n('ORE Trainer'), nursery: n('Nursery'), sweep: n('Sweeper'), bud: n('BUD'), budNeed: c.bud, notNeeded: n('Not needed'), nurseryExtra: nurseryExtra, unrostered: n('Unrostered'), overrides: rows.filter(function (r) { return r.override; }).length, scheduled: drivers.length };
    return { rows: rows, warn: warn, summary: summary, means: means, counts: c };
  }

  function paceText(p) { if (!p || !p.n) return 'no history'; var v = Math.round(p.avg); return (v === 0 ? 'on plan' : v > 0 ? v + ' min behind' : (-v) + ' min ahead') + ' (' + p.n + 'd)'; }

  /* ---------- round 4: route fingerprint + diff (Amazon re-runs). Pure functions: the pipeline CLI and the page share them. ---------- */
  function hash53(str) { var h1 = 0xdeadbeef, h2 = 0x41c6ce57, ch; for (var i = 0; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0'); }
  function bucketType(svc) {
    var g = svcGroup(svc);
    if (g === 'EDV') return 'EDV';
    if (g === 'Gas') return gasType(svc) || 'Gas';
    if (g === 'Nursery') return nurseryIsEdv(svc) ? 'NurseryEDV' : 'Nursery';
    return g;
  }
  function startLabel(min) { var m = +min; if (!isFinite(m)) return ''; var h = Math.floor(m / 60) % 24, mm = m % 60; return (h % 12 || 12) + ':' + String(mm).padStart(2, '0') + ' ' + (h >= 12 ? 'PM' : 'AM'); }
  /* Amazon's route plan = the Cortex work buckets (service type, position, start, rescue, primary, how many routes offered). "assigned" is NOT part of it: it changes as people are scheduled. */
  function routeSet(buckets) {
    var m = {};
    (buckets || []).forEach(function (b) {
      var q = +b.offered || 0; if (q <= 0) return;
      var svc = String(b.svc || '').replace(/\s+/g, ' ').trim(), key = [svc, String(b.pos || ''), +b.start || 0, b.primary ? 1 : 0, b.rescue ? 1 : 0].join('|');
      var x = m[key] = m[key] || { key: key, svc: svc, type: bucketType(svc), pos: String(b.pos || ''), start: +b.start || 0, startLabel: startLabel(b.start), primary: !!b.primary, rescue: !!b.rescue, offered: 0 };
      x.offered += q;
    });
    return m;
  }
  function routeLines(set) { return Object.keys(set).sort().map(function (k) { return k + '=' + set[k].offered; }); }
  function routesFingerprint(buckets) { return hash53(routeLines(routeSet(buckets)).join('\n')); }
  /* what the roster inputs also use from the capture: who is scheduled on the day (names, ACTIVE shift names, blocks) */
  function rosterFingerprint(people, day) {
    var lines = (people || []).map(function (p) {
      var sh = ((p.shifts || {})[day] || []).filter(function (x) { return x.m === 'ACTIVE'; }).map(function (x) { return x.n; }).sort().join(','), res = ((p.res || {})[day] || []).map(function (r) { return r.svc; }).sort().join(',');
      return (sh || res) ? String(p.name || '').replace(/\s+/g, ' ').trim() + '|' + sh + '|' + res : '';
    }).filter(Boolean).sort();
    return hash53(lines.join('\n'));
  }
  function setFromRows(rows) { var m = {}; (rows || []).forEach(function (r) { var svc = r[0], key = [svc, r[1], r[2], r[3], r[4]].join('|'); m[key] = { key: key, svc: svc, type: bucketType(svc), pos: r[1], start: r[2], startLabel: startLabel(r[2]), primary: !!r[3], rescue: !!r[4], offered: r[5] }; }); return m; }
  function rowsFromSet(set) { return Object.keys(set).sort().map(function (k) { var x = set[k]; return [x.svc, x.pos, x.start, x.primary ? 1 : 0, x.rescue ? 1 : 0, x.offered]; }); }
  /* diff of two route sets (objects from routeSet). added / removed / modified (offered count changed) */
  function diffRoutes(prev, cur) {
    var out = { added: [], removed: [], modified: [] }, slim = function (x) { return { type: x.type, svc: x.svc, start: x.start, startLabel: x.startLabel, offered: x.offered, rescue: x.rescue }; };
    Object.keys(cur).sort().forEach(function (k) { if (!prev[k]) out.added.push(slim(cur[k])); else if (prev[k].offered !== cur[k].offered) { var s = slim(cur[k]); s.from = prev[k].offered; s.to = cur[k].offered; out.modified.push(s); } });
    Object.keys(prev).sort().forEach(function (k) { if (!cur[k]) out.removed.push(slim(prev[k])); });
    out.changed = !!(out.added.length || out.removed.length || out.modified.length);
    return out;
  }
  /* The "routes" block stored in RosterInputs (json). prev = the previous inputs' routes block or null. Keeps every earlier change (last 12) so the page can tell what changed since a dispatcher made picks. */
  function buildRoutesBlock(buckets, people, day, now, prev) {
    if (!buckets) return null;
    var set = routeSet(buckets), fp = hash53(routeLines(set).join('\n')), rfp = rosterFingerprint(people, day);
    var total = Object.keys(set).reduce(function (n, k) { return n + set[k].offered; }, 0), out = { fp: fp, rosterFp: rfp, total: total, firstAt: now, changedAt: now, rosterChangedAt: now, checkedAt: now, changes: [], set: rowsFromSet(set) };
    if (prev && prev.fp) {
      out.firstAt = prev.firstAt || prev.changedAt || now; out.changes = (prev.changes || []).slice();
      if (prev.fp === fp) { out.changedAt = prev.changedAt || now; }
      else { var d = diffRoutes(setFromRows(prev.set || []), set); out.changes.push({ at: now, fromFp: prev.fp, added: d.added, removed: d.removed, modified: d.modified }); out.changes = out.changes.slice(-12); out.changedAt = now; }
      out.rosterChangedAt = prev.rosterFp === rfp ? (prev.rosterChangedAt || now) : now;
    }
    return out;
  }
  var api = { STATIONS: STATIONS, DEFAULTS: DEFAULTS, ROLE_ORDER: ROLE_ORDER, dayIn: dayIn, addDays: addDays, nameKey: nameKey, svcGroup: svcGroup, shiftBlock: shiftBlock, classifyCallout: classifyCallout, countsFromBuckets: countsFromBuckets, gasType: gasType, nurseryIsEdv: nurseryIsEdv, groupMeans: groupMeans, fit: fit, build: build, paceText: paceText, hash53: hash53, bucketType: bucketType, startLabel: startLabel, routeSet: routeSet, routesFingerprint: routesFingerprint, rosterFingerprint: rosterFingerprint, diffRoutes: diffRoutes, setFromRows: setFromRows, buildRoutesBlock: buildRoutesBlock };
  return api;
})();
