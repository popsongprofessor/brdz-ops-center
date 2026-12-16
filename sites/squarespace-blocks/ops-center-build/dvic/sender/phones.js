'use strict';
/* Resolves a driver's PERSONAL phone (Cortex Administration > Associates) from today's private file: by TRANSPORTER ID first, then by name.
   Dec 14 2026: the transporter id comes from <private>/driver-ids-<ET date>.json = { day, updatedAt, byName: { "<first last key>": ["<transporter id>", ...] } } (names + ids, NO phones; written by pipeline/dvic-post.js
   from the Cortex route / Fleet data of the DVIC check). A name that maps to exactly one transporter id that is in the Associates file resolves by that id; anything else falls back to the name rules below.
   File: <private>/personal-phones-<ET date>.json = { day, updatedAt, rows, associates: [ { tid, name, phone, status? } ] }  (written by pipeline/dvic-associates.js, mode 0600)
   Matching (same spirit as the checker): exact first|last name key, unique; several -> the one ACTIVE associate; else not unique -> refuse (never guess);
   none -> unique same last name + same first initial; else refuse. Never returns a number for an ambiguous match, and never the Operations number itself. */
const S = require('./store.js');
function keyOf(name) {
  const t = String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').split(/\s+/).filter(x => x && !['jr', 'sr', 'ii', 'iii', 'iv', 'v'].includes(x));
  return t.length ? { first: t[0], last: t[t.length - 1], all: t.join(' ') } : null;
}
function loadIds(day) { const f = S.readJson('driver-ids-' + day + '.json', null); return f && f.byName && typeof f.byName === 'object' ? f : null; }
// the one transporter id Cortex gave this driver name today ('' when unknown or ambiguous)
function tidFor(ids, driverName) { const k = keyOf(driverName), l = ids && ids.byName && k ? ids.byName[k.all] : null; const u = Array.isArray(l) ? Array.from(new Set(l.filter(Boolean))) : []; return u.length === 1 ? u[0] : ''; }
// "complete" is written by dvic-associates.js; a file without it (read before Dec 14 2026 2:00 PM) is treated as possibly incomplete
const isComplete = file => !!(file && file.complete === true);
const NOT_FOUND = file => isComplete(file) ? "No phone on file for this driver in today's Associates list, so no text was sent" : "No phone on file in today's Associates list (list may be incomplete), so no text was sent";
function load(day) { const f = S.readJson('personal-phones-' + day + '.json', null); return f && Array.isArray(f.associates) ? f : null; }
function resolve(file, driverName, opts) {
  const k = keyOf(driverName); if (!file) return { ok: false, why: 'no-file' }; if (!k) return { ok: false, why: 'The driver name is empty' };
  const rows = file.associates.map(a => ({ a, k: keyOf(a.name) })).filter(x => x.k);
  const tid = (opts && opts.tid) || tidFor(opts && opts.ids, driverName);
  let c = tid ? file.associates.filter(a => a.tid === tid).map(a => ({ a, k: keyOf(a.name) || k })) : [];   // 1. transporter id
  if (c.length === 1) return finish(c[0].a);
  c = rows.filter(x => x.k.first === k.first && x.k.last === k.last);                                       // 2. name
  if (c.length > 1) { const exact = c.filter(x => x.k.all === k.all); if (exact.length >= 1) c = exact; }
  if (c.length > 1) { const act = c.filter(x => /^active$/i.test(String(x.a.status || ''))); if (act.length === 1) c = act; }
  if (c.length === 0) { c = rows.filter(x => x.k.last === k.last && x.k.first[0] === k.first[0]); if (c.length > 1) return { ok: false, why: 'The name matches more than one associate in Cortex, so no text was sent' }; }
  if (c.length > 1) return { ok: false, why: 'The name matches more than one associate in Cortex, so no text was sent' };
  if (c.length === 0) return { ok: false, why: NOT_FOUND(file), notFound: true };
  return finish(c[0].a);
  function finish(a) {
    const to = S.normalizePhone(a.phone);
    if (!to) return { ok: false, why: 'No usable personal phone on file in Cortex Associates' };
    if (to === S.QUO.from) return { ok: false, why: 'The personal phone on file is the Operations number, so no text was sent' };
    return { ok: true, to, last4: S.last4(to) };
  }
}
module.exports = { keyOf, load, loadIds, tidFor, isComplete, NOT_FOUND, resolve };
