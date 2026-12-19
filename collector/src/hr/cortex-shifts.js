'use strict';
// The one place the collector CHANGES Cortex: moving a SHIFT from one driver to another for an approved swap (HR Job B).
// Same calls the Scheduling week page makes (read-only recon 2026-12-18, Mac mini ~/brdz-collector/data/recon/cortex-shift-writes.md):
//   add    POST /scheduling/home/api/v2/provisionalASMs   (receiver gets the same shift definition, state DRAFT like the page)
//   delete PUT  /scheduling/home/api/v2/provisionalASMs   with the giver's old* fields and no newShift* fields
// Rules: SHIFTS only, never work blocks; refuse recurring shifts, unavailable shift types, ambiguous drivers or more than one
// working shift that day; add first, read back, then delete, read back (a failure leaves an extra shift, never a gap);
// stop at the first surprise and report it for a person. Only runs with HR_CORTEX_WRITES=1.
const { STATIONS } = require('../config');
const { getJson, rosterPath } = require('../cortex');
const { calendarUrl } = require('./roster');
const BASE = '/scheduling/home/api/v2';
const OFF = new Set(['CALL OUT', 'NCNS', 'VTO']);

async function send(tab, method, path, body) {
  const r = await tab.evaluate(`fetch(${JSON.stringify(path)}, { method: ${JSON.stringify(method)}, credentials: 'include', mode: 'same-origin', redirect: 'manual',
    headers: { accept: 'application/json', 'content-type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))} })
    .then(async r => ({ status: r.status, type: r.type, body: await r.text().catch(() => '') })).catch(e => ({ status: 0, error: String(e) }))`);
  if (r.type === 'opaqueredirect' || r.status === 401) throw new Error('SIGNIN');
  let j = null; try { j = JSON.parse(r.body); } catch (e) {}
  if (r.status !== 200 || !j || j.errorReasonCode || j.error) throw new Error(`Cortex ${method} refused: HTTP ${r.status}${j && (j.errorReasonCode || j.message) ? ' ' + (j.errorReasonCode || j.message) : ''}`);
  return j;
}

function find(people, name) { const m = Object.values(people).filter(p => p.name === name); return m.length === 1 ? m[0] : null; }
const working = (p, d) => ((p.sh || {})[d] || []).filter(s => (!s.mappingStatus || String(s.mappingStatus).toUpperCase() === 'ACTIVE') && !OFF.has(String(s.shiftName || '').trim().toUpperCase()));

async function readDay(tab, st, d) {
  const j = await getJson(tab, rosterPath(st, d, d)); const out = {};
  for (const p of (j && j.data) || []) out[p.driverPersonId] = ((p.shiftAssignmentsMap || {})[d] || []);
  return out;
}

// legs: [{from, to, date}]. Returns {ok} or {ok:false, reason}.
async function moveSwap({ browser, station: st, legs, people, log = () => {}, origin }) {
  const sa = STATIONS[st].sa, tab = await browser.openTab(), done = [];
  try {
    await tab.goto(calendarUrl(st, legs[0].date, origin));
    if (tab.signInWall()) return { ok: false, reason: 'Cortex sign-in needed' };
    const defs = await getJson(tab, `${BASE}/shifts?serviceAreaId=${sa}`);
    const defList = (defs && (defs.data || defs.shifts || defs)) || [];
    // Check every leg before changing anything.
    const plan = [];
    for (const l of legs) {
      const g = find(people, l.from), r = find(people, l.to);
      if (!g || !r) return { ok: false, reason: `driver not matched uniquely in Cortex (${!g ? l.from : l.to})` };
      const gs = working(g, l.date);
      if (gs.length !== 1) return { ok: false, reason: `${l.from} has ${gs.length} working shifts on ${l.date}; needs a person` };
      if (working(r, l.date).length) return { ok: false, reason: `${l.to} already has a shift on ${l.date}` };
      const s = gs[0];
      if (!s.mappingId || !s.shiftId) return { ok: false, reason: `shift ids missing for ${l.from} on ${l.date}` };
      if (s.recurringASMMappingId) return { ok: false, reason: `${l.from}'s ${l.date} shift is a repeating shift; change it by hand` };
      const def = (Array.isArray(defList) ? defList : []).find(d => d.id === s.shiftId && (d.version == null || d.version === s.shiftVersion)) || (Array.isArray(defList) ? defList : []).find(d => d.id === s.shiftId);
      if (!def) return { ok: false, reason: `shift definition ${s.shiftName} not found` };
      if (/unavail/i.test(String(def.type || def.shiftType || ''))) return { ok: false, reason: `${s.shiftName} is an unavailable-type shift` };
      plan.push({ l, g, r, s, def });
    }
    for (const { l, g, r, s, def } of plan) {
      const add = { associateId: r.providerId, personId: r.personId, employeeId: r.employeeId == null ? null : r.employeeId, date: l.date, serviceAreaId: sa,
        shiftId: def.id, shiftVersion: def.version, shiftPosition: def.shiftPosition, startTimeMin: def.startTimeMin, startTimeMax: def.startTimeMin,
        durationMin: def.durationMax, durationMax: def.durationMax, bufferTimeInMinutes: def.bufferTimeInMinutes, assignmentType: 'PRIMARY',
        shiftQualification: 'STANDARD', comment: null, state: 'DRAFT' };
      await send(tab, 'POST', `${BASE}/provisionalASMs`, add);
      let day = await readDay(tab, st, l.date);
      if (!(day[r.personId] || []).some(x => x.shiftId === def.id)) return { ok: false, reason: `added ${s.shiftName} to ${l.to} on ${l.date} but it did not show on re-read; check Cortex` + (done.length ? ` (already moved: ${done.join(', ')})` : '') };
      log(`cortex-shifts: added ${s.shiftName} ${l.date} to receiver`);
      const del = { associateId: s.associateId || g.providerId, personId: g.personId, employeeId: g.employeeId == null ? null : g.employeeId, date: l.date,
        mappingId: s.mappingId, oldAssignmentType: s.assignmentType, oldComment: s.comment || null, oldQualification: s.associateQualification,
        oldShiftId: s.shiftId, oldShiftVersion: s.shiftVersion, recurringASMMappingId: null, serviceAreaId: sa, state: s.state, type: s.type };
      try { await send(tab, 'PUT', `${BASE}/provisionalASMs`, del); }
      catch (e) { return { ok: false, reason: `${l.to} now has the ${l.date} shift but removing it from ${l.from} failed (${e.message}); remove it by hand in Cortex` }; }
      day = await readDay(tab, st, l.date);
      if ((day[g.personId] || []).some(x => x.mappingId === s.mappingId && (!x.mappingStatus || String(x.mappingStatus).toUpperCase() === 'ACTIVE')))
        return { ok: false, reason: `${l.from}'s ${l.date} shift is still there after delete; ${l.to} also has it now; fix by hand in Cortex` };
      log(`cortex-shifts: removed ${s.shiftName} ${l.date} from giver`);
      done.push(l.date);
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e.message === 'SIGNIN' ? 'Cortex sign-in needed' : e.message + (done.length ? ` (already moved: ${done.join(', ')})` : '') };
  } finally { await tab.close(); }
}
module.exports = { moveSwap };
