'use strict';
// Morning Route & Shift Count (Dispatch). Grok ran this as an AI browser routine with no script; here it is plain code.
// At 8:30, 8:35, 8:40 and 8:45 station time: routes from the Cortex routes page, roster counts from the scheduling roster.
// Writes COUNTS ONLY (never names or ids) to "BRDZ Morning Count Data", tab = station, one row per update.
// Not ported yet: the Amazon reductions notices (Slack), which need a short summary of a message.
const { STATIONS, SHEETS } = require('../config');
const { parts } = require('../time');
const X = require('../cortex');

// Grok's rules (SPECS.md §1 C): per person, today's work blocks (reservationsMap) and shifts (shiftAssignmentsMap).
function countRoster(roster, day) {
  const people = (roster && Array.isArray(roster.data)) ? roster.data : [];
  const c = { drivers: 0, bud: 0, lead_da: 0, training: 0, van_maintenance: 0 }, tally = {}, seen = new Set();
  for (const d of people) {
    const id = d.driverPersonId || d.personId; if (id && seen.has(id)) continue; if (id) seen.add(id);
    const res = (d.reservationsMap || {})[day] || [], sh = (d.shiftAssignmentsMap || {})[day] || [];
    const names = sh.map(s => String(s.shiftName || '').trim());
    names.forEach(n => { if (n) tally[n] = (tally[n] || 0) + 1; });
    if (res.length || sh.some(s => String(s.shiftPosition || '').toUpperCase() === 'DRIVER')) c.drivers++;
    const lower = names.map(n => n.toLowerCase());
    if (lower.includes('bud')) c.bud++;
    if (lower.includes('lead da')) c.lead_da++;
    if (lower.includes('training')) c.training++;
    if (lower.some(n => n.startsWith('van maintenance'))) c.van_maintenance++;
  }
  return { counts: c, tally, people: people.length };
}

function countRoutes(routes) {
  const all = routes || [], addon = all.filter(r => /^A[XV]/i.test(r.routeCode)).length, cx = all.filter(r => /^CX/i.test(r.routeCode)).length;
  return { total: all.length, cx, addon };
}

const HEAD = ['date', 'update_time_local', 'update_type', 'routes', 'drivers', 'bud', 'lead_da', 'training', 'van_maintenance', 'reductions', 'notes'];

function row(day, slot, rc, roster, extraNotes) {
  const notes = [`CX ${rc.cx}, add-ons ${rc.addon}`].concat(extraNotes || []).join('; ');
  const k = roster ? roster.counts : {};
  const v = x => (roster && typeof x === 'number') ? x : '';
  return [day, slot, 'routes', rc ? rc.total : '', v(k.drivers), v(k.bud), v(k.lead_da), v(k.training), v(k.van_maintenance), '', notes];
}

async function run({ browser, sink, station, slot, log = () => {}, routeOpts = {} }) {
  const tz = STATIONS[station].tz, now = Date.now(), day = parts(now, tz).date;
  slot = slot || `${parts(now, tz).h}:${String(parts(now, tz).mi).padStart(2, '0')}`;
  const o = await X.openRoutes(browser, station, day, routeOpts);
  try {
    if (!o.ok) {
      const why = o.reason === 'SIGNIN' ? 'Cortex sign-in needed' : 'No routes loaded in Cortex';
      await sink.write(SHEETS.morningCount, [{ op: 'upsertRow', tab: station, keyCols: [0, 1, 2], keys: [day, slot, 'routes'], row: [day, slot, 'routes', '', '', '', '', '', '', '', 'Needs attention: ' + why] }], `morning-count-${station}`);
      log(`morning-count ${station} ${slot}: ${why}`);
      return { signIn: o.reason === 'SIGNIN' };
    }
    const rc = countRoutes(o.routes), notes = o.unstable ? ['route count still changing'] : [];
    let roster = null;
    try { roster = countRoster(await X.getJson(o.tab, X.rosterPath(station, day)), day); }
    catch (e) { notes.push(e.message === 'SIGNIN' ? 'roster: Cortex sign-in needed' : 'roster not read'); }
    const r = row(day, slot, rc, roster, notes);
    await sink.write(SHEETS.morningCount, [{ op: 'upsertRow', tab: station, keyCols: [0, 1, 2], keys: [day, slot, 'routes'], row: r }], `morning-count-${station}`);
    log(`morning-count ${station} ${slot}: routes ${rc.total} (CX ${rc.cx}, add-ons ${rc.addon})` + (roster ? `, drivers ${roster.counts.drivers}, BUD ${roster.counts.bud}, lead DA ${roster.counts.lead_da}, training ${roster.counts.training}, van maint ${roster.counts.van_maintenance}` : ', roster not read'));
    return { row: r, tally: roster && roster.tally };
  } finally { await o.tab.close(); }
}

module.exports = { countRoster, countRoutes, row, run, HEAD };
