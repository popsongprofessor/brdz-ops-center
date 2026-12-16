#!/usr/bin/env node
/* Night Roster step 3: build tomorrow's roster inputs for the Operations Center.
     node pipeline/compile.js DII5|DII4 [--day YYYY-MM-DD (rostered day; default tomorrow, station time)]
   Reads runs/<day>/cortex-<ST>.json (capture-roster.js), state/pace-history.json (backfill-pace.js) and VanHistory (gviz, read-only).
   Writes runs/<day>/roster-<ST>.json and runs/<day>/roster-<ST>-row.json (one RosterInputs row: names only, NO transporter ids,
   emails or phones), then prints the one write_range to make. Exit 3 no capture, 4 tab missing. */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js'), E = require('../src/engine.js');
const a = process.argv.slice(2), st = a[0];
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
const HEAD = ['station', 'date', 'tomorrowDate', 'compiledAt', 'status', 'parts', 'json1', 'json2', 'json3', 'json4'];
const PRIORITY = ['C0', 'LD', 'ORE', 'BUD', 'Driver'];

function buildInputs(st, day, cap, paceRows, vanRows, now, prevRoutes) {
  const set = E.DEFAULTS;
  const from42 = E.addDays(day, -set.paceDays), from30 = E.addDays(day, -set.affinityDays), from7 = E.addDays(day, -set.recentDays);
  // pace + last route by transporter id (fallback: name key)
  const paceBy = {}, lastBy = {};
  const keyOf = (tid, name) => tid ? 'T:' + tid : 'N:' + E.nameKey(name);
  paceRows.forEach(r => {
    const [date, s, tid, name, , svc, g, bm] = r; if (s !== st || date >= day) return;
    [keyOf(tid, name), 'N:' + E.nameKey(name)].forEach(k => {
      if ((g === 'EDV' || g === 'Gas') && date >= from42) { const p = paceBy[k] = paceBy[k] || { EDV: { s: 0, n: 0 }, Gas: { s: 0, n: 0 } }; p[g].s += +bm; p[g].n++; }
      if (!lastBy[k] || lastBy[k].date < date) lastBy[k] = { date, svc, g };
    });
  });
  const affBy = {};
  vanRows.slice(1).forEach(r => { const [date, s, tid, name, , , type] = r; if (s !== st || date < from30 || date >= day) return; const g = type === 'EDV' ? 'EDV' : 'Gas';
    [keyOf(tid, name), 'N:' + E.nameKey(name)].forEach(k => { const x = affBy[k] = affBy[k] || { EDV: {}, Gas: {} }; x[g][date] = 1; }); });
  const drivers = [], notSched = { callOut: [], vto: 0, other: 0 };
  cap.people.forEach(p => {
    const sh = (p.shifts[day] || []).filter(x => x.m === 'ACTIVE'), res = p.res[day] || [];
    const blocks = sh.map(x => E.shiftBlock(x.n));
    if (blocks.indexOf('CALL OUT') >= 0) { notSched.callOut.push(p.name); return; }
    if (blocks.indexOf('VTO') >= 0) { notSched.vto++; return; }
    res.forEach(r => { if (E.svcGroup(r.svc) === 'ORE') blocks.push('ORE'); });
    let block = PRIORITY.find(b => blocks.indexOf(b) >= 0);
    if (!block && res.length) block = 'Driver';
    if (!block) { if (sh.length) notSched.other++; return; }
    const shiftName = (sh.find(x => E.shiftBlock(x.n) === block) || sh[0] || { n: '' }).n;
    const m = /(\d{1,2}:\d{2}\s*[AP]M)/i.exec(shiftName);
    // most recent route before the rostered day (Cortex blocks in the captured two weeks, else Late RTS history)
    let last = null;
    Object.keys(p.res).filter(d => d < day && (p.res[d] || []).length).sort().forEach(d => { last = { date: d, svc: p.res[d][0].svc }; });
    const lk = lastBy['T:' + p.id] || lastBy['N:' + E.nameKey(p.name)];
    if (lk && (!last || lk.date > last.date)) last = { date: lk.date, svc: lk.svc };
    const todayRes = res[0] ? res[0].svc : '';
    const nursery = E.svcGroup(todayRes) === 'Nursery' ? { date: day, svc: todayRes + ' (already in Cortex)' } : (last && E.svcGroup(last.svc) === 'Nursery' ? last : null);
    const co = []; Object.keys(p.shifts).filter(d => d >= from7 && d < day).sort().forEach(d => (p.shifts[d] || []).forEach(x => { if (x.m === 'ACTIVE' && E.shiftBlock(x.n) === 'CALL OUT') co.push({ date: d, type: E.classifyCallout(x.c) }); }));
    const pc = paceBy['T:' + p.id] || paceBy['N:' + E.nameKey(p.name)];
    const pace = {}; if (pc) ['EDV', 'Gas'].forEach(g => { if (pc[g].n) pace[g] = { avg: Math.round(pc[g].s / pc[g].n * 10) / 10, n: pc[g].n }; });
    const af = affBy['T:' + p.id] || affBy['N:' + E.nameKey(p.name)] || { EDV: {}, Gas: {} };
    drivers.push({ name: String(p.name).replace(/\s+/g, ' ').trim(), block, shift: shiftName, start: m ? m[1].toUpperCase() : '',
      nursery, last: last ? { date: last.date, group: E.svcGroup(last.svc) } : null,
      co7: co, ncns7: co.some(x => x.type === 'NCNS'),
      pace, aff: { EDV: Object.keys(af.EDV).length, Gas: Object.keys(af.Gas).length },
      edvOk: (p.quals || []).length ? (p.quals.indexOf('EDV') >= 0) : null,
      cortexNow: todayRes ? { group: E.svcGroup(todayRes), svc: todayRes } : null });
  });
  // same name twice (two Cortex people): make names unique for the page
  const seen = {}; drivers.forEach(d => { if (seen[d.name]) d.name = d.name + ' (' + (++seen[d.name]) + ')'; else seen[d.name] = 1; });
  drivers.sort((x, y) => x.name.localeCompare(y.name));
  const counts = E.countsFromBuckets(cap.buckets || [], drivers);
  const countsByType = cap.buckets ? counts.byType : null; delete counts.byType;   // round 3: real XL / L / CDV (and EDV) block counts from the Cortex work blocks
  const bucketSum = (cap.buckets || []).reduce((n, b) => n + b.offered, 0);
  return { v: 1, station: st, date: E.dayIn(now, L.STATIONS[st].tz), tomorrowDate: day, compiledAt: now, status: 'ok', counts, countsByType,
    routes: E.buildRoutesBlock(cap.buckets, cap.people, day, now, prevRoutes || null),   // round 4: fingerprint, routes_changed_at (changedAt), list of changed routes (changes), for the page's "routes last changed" label and re-check badges
    countsSource: cap.buckets ? 'Cortex work blocks (' + bucketSum + ' offered)' : 'none: type the counts',
    drivers, notScheduled: { callOut: notSched.callOut.sort(), vto: notSched.vto, other: notSched.other },
    sources: { cortexAt: cap.capturedAt, paceRows: paceRows.filter(r => r[1] === st).length, paceFrom: from42, affinityFrom: from30, recentFrom: from7, vanRows: vanRows.length - 1 },
    settings: { recentDays: set.recentDays, paceDays: set.paceDays, affinityDays: set.affinityDays, affinityWeight: set.affinityWeight } };
}

if (require.main === module) (async () => {
  if (!L.STATIONS[st]) { console.error('usage: compile.js DII5|DII4'); process.exit(2); }
  const day = opt('day', L.tomorrow(st)), dir = L.runDir(day);
  const cap = L.readJson(path.join(dir, 'cortex-' + st + '.json'), null);
  if (!cap) { console.error('NO CAPTURE for ' + st + ' ' + day + ': run pipeline/capture-roster.js ' + st + ' first'); process.exit(3); }
  const pace = L.readJson(path.join(L.ROOT, 'state', 'pace-history.json'), { rows: [] });
  if (!pace.rows.length) console.log('NOTE: no pace history on the box; run pipeline/backfill-pace.js first');
  let van = [['date']]; try { van = await L.fetchTab(L.VA_SHEET_ID, 'VanHistory', 'van_type'); } catch (e) { console.log('NOTE: VanHistory not read (' + e.message + '); affinity days will be 0'); }
  const prev = L.readJson(path.join(dir, 'roster-' + st + '.json'), null);   // the previous compile for this station and day (this box); its routes block carries the change history forward
  const inp = buildInputs(st, day, cap, pace.rows, van, Date.now(), prev && prev.routes);
  L.writeJson(path.join(dir, 'roster-' + st + '.json'), inp);
  const row = L.packRow([st, inp.date, day, String(inp.compiledAt), 'ok'], inp, 4), rowFile = path.join(dir, 'roster-' + st + '-row.json');
  fs.writeFileSync(rowFile, JSON.stringify([row]));
  let rows = null; try { rows = await L.fetchTab(L.LRTS_SHEET_ID, 'RosterInputs', 'tomorrowDate'); } catch (e) { rows = null; }
  if (!rows) { console.log('ROSTERINPUTS TAB MISSING: create tab "RosterInputs" in ' + L.LRTS_SHEET_ID + ' with header ' + HEAD.join(',') + ' then run compile again.'); process.exit(4); }
  let at = rows.findIndex((r, i) => i > 0 && r[0] === st && r[2] === day); at = at > 0 ? at + 1 : rows.length + 1;
  const c = inp.counts, b = t => inp.drivers.filter(d => d.block === t).length;
  console.log('COMPILED ' + st + ' for ' + day + ': ' + inp.drivers.length + ' scheduled (' + b('Driver') + ' Driver, ' + b('C0') + ' C0, ' + b('LD') + ' LD, ' + b('ORE') + ' ORE, ' + b('BUD') + ' BUD); ' +
    inp.drivers.filter(d => d.nursery).length + ' nursery; ' + inp.drivers.filter(d => d.co7.length).length + ' with a call-out in 7 days (' + inp.drivers.filter(d => d.ncns7).length + ' NCNS); pace for ' + inp.drivers.filter(d => Object.keys(d.pace).length).length +
    '; routes EDV ' + c.edv + ', Gas ' + c.gas + ', Nursery ' + c.nursery + ', ORE ' + c.ore + '; ' + inp.notScheduled.callOut.length + ' called out for the day; row ' + (row[5]) + ' part(s)');
  console.log('write_range  : spreadsheetId ' + L.LRTS_SHEET_ID + ', sheet "RosterInputs", cells "A' + at + '", values "$file:' + rowFile + '", parseInput false   (one row; overwrites this station+day row if it exists)');
})().catch(e => { console.error('compile failed: ' + e.message); process.exit(1); });
module.exports = { buildInputs, HEAD };
