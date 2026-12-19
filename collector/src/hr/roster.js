'use strict';
// Cortex weekly rosters for HR (swap checks, call-outs). Read only. Opens the station's Scheduling calendar (needed for the
// signed-in session), then fetches /schedulingV2/home/api/v4/rosters in 7-day chunks inside that page, as Emeth did.
// Emails and phone numbers in the response are never kept: only name, person id, work blocks and shifts.
const { STATIONS, CORTEX } = require('../config');
const { getJson, rosterPath } = require('../cortex');
const R = require('./rules');
const calendarUrl = (st, d, origin = CORTEX) => `${origin}/scheduling/calendar-view/week?date=${d}&serviceAreaId=${STATIONS[st].sa}`;

// -> { people: { personId: { name, tid, res: {date: [...]}, sh: {date: [...]} } } }
async function fetchRoster(browser, st, from, to, { origin } = {}) {
  const tab = await browser.openTab();
  try {
    await tab.goto(calendarUrl(st, from, origin));
    if (tab.signInWall()) return { signIn: true };
    const people = {};
    for (let d = from; d <= to; d = R.addDays(d, 7)) {
      const end = R.addDays(d, 6) < to ? R.addDays(d, 6) : to;
      const j = await getJson(tab, rosterPath(st, d, end));
      for (const p of (j && j.data) || []) {
        const id = p.driverPersonId || p.driverName; if (!id) continue;
        const m = people[id] || (people[id] = { name: String(p.driverName || '').replace(/\s+/g, ' ').trim(), tid: p.transporterId || '', res: {}, sh: {},
          personId: p.driverPersonId, providerId: p.driverProviderId, employeeId: p.employeeId == null ? null : p.employeeId });
        // ids kept only in memory, for the swap executor's Cortex change (hr/cortex-shifts.js); never written anywhere
        const keep = a => (a || []).map(s => ({ shiftName: s.shiftName, shiftPosition: s.shiftPosition || s.shiftName, mappingStatus: s.mappingStatus, comment: s.comment || '',
          durationInMinutes: s.durationInMinutes, serviceTypeName: s.serviceTypeName, startTime: s.startTime, endTime: s.endTime,
          mappingId: s.mappingId, shiftId: s.shiftId, shiftVersion: s.shiftVersion, assignmentType: s.assignmentType, associateQualification: s.associateQualification,
          recurringASMMappingId: s.recurringASMMappingId == null ? null : s.recurringASMMappingId, state: s.state, type: s.type, associateId: s.associateId }));
        for (const [k, v] of Object.entries(p.reservationsMap || {})) m.res[k] = keep(v);
        for (const [k, v] of Object.entries(p.shiftAssignmentsMap || {})) m.sh[k] = keep(v);
      }
    }
    return { people };
  } catch (e) {
    if (e.message === 'SIGNIN') return { signIn: true };
    throw e;
  } finally { await tab.close(); }
}

// schedules[name][date] = dayFromRoster(...) for evaluateSwap. Names that appear twice keep both people apart (", 2").
function schedulesFrom(people) {
  const out = {};
  for (const p of Object.values(people)) {
    let n = p.name; if (out[n]) n = n + ', 2';
    const s = out[n] = {};
    for (const d of new Set([...Object.keys(p.res), ...Object.keys(p.sh)])) s[d] = R.dayFromRoster(p.res[d], p.sh[d]);
  }
  return out;
}

// Call-outs: active "CALL OUT" (or NCNS) shifts with dispatch's comment, between from..to inclusive.
function callouts(people, from, to) {
  const out = [];
  for (const p of Object.values(people)) for (const [d, shifts] of Object.entries(p.sh)) {
    if (d < from || d > to) continue;
    for (const s of shifts) {
      const up = String(s.shiftName || '').trim().toUpperCase();
      if ((up === 'CALL OUT' || up === 'NCNS') && (!s.mappingStatus || String(s.mappingStatus).toUpperCase() === 'ACTIVE'))
        out.push({ driver: p.name, tid: p.tid, date: d, shiftName: s.shiftName, comment: up === 'NCNS' && !s.comment ? 'NCNS' : s.comment });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.driver.localeCompare(b.driver));
}
module.exports = { fetchRoster, schedulesFrom, callouts, calendarUrl };
