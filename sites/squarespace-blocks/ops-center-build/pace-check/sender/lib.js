/* Pace Check sender helpers (box only). Reads link-shared tabs by gviz (read-only); never writes a sheet itself (prints write_range calls). */
'use strict';
const fs = require('fs'), path = require('path');
const S = require('../src/pc-shared.js');
const ROOT = path.join(__dirname, '..');
const RUNS = process.env.PC_RUNS || path.join(ROOT, 'runs');
const TEXTS_HEAD = ['request_id', 'station', 'date', 'route', 'driver_key', 'status', 'status_at_iso', 'detail'];
const REQ_HEAD = ['timestamp', 'request_id', 'type', 'station', 'route_code', 'driver_key', 'phone_type', 'message', 'requested_by', 'client_epoch'];
function settings() { const f = process.env.PC_SETTINGS || path.join(ROOT, 'config', 'settings.json'); return JSON.parse(fs.readFileSync(f, 'utf8')); }
function privateDir(st) { const d = process.env.PC_PRIVATE || st.privateDir; fs.mkdirSync(d, { recursive: true, mode: 0o700 }); try { fs.chmodSync(d, 0o700); } catch (e) {} return d; }
function writePrivate(set, name, obj) { const f = path.join(privateDir(set), name); fs.writeFileSync(f, JSON.stringify(obj), { mode: 0o600 }); try { fs.chmodSync(f, 0o600); } catch (e) {} return f; }
function today(st, now) { return new Intl.DateTimeFormat('en-CA', { timeZone: S.STATIONS[st].tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now)); }
function runDir(day) { const d = path.join(RUNS, day); fs.mkdirSync(d, { recursive: true }); return d; }
function readJson(f, dflt) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return dflt; } }
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false; text = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function objects(rows) { if (!rows.length) return []; const h = rows[0].map(x => String(x).trim().toLowerCase()); return rows.slice(1).map(r => { const o = {}; h.forEach((k, i) => { o[k] = r[i] === undefined ? '' : r[i]; }); return o; }); }
async function fetchTab(id, tab) {
  if (process.env.PC_GVIZ_FIXTURES) { const f = path.join(process.env.PC_GVIZ_FIXTURES, id + '__' + tab + '.csv'); return fs.existsSync(f) ? parseCsv(fs.readFileSync(f, 'utf8')) : []; }
  const u = 'https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv&headers=1&sheet=' + encodeURIComponent(tab) + '&_=' + Date.now();
  const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error('gviz ' + tab + ' HTTP ' + r.status);
  const t = await r.text(); if (/^\s*<(!doctype|html)/i.test(t)) throw new Error('gviz ' + tab + ': not link-shared'); return parseCsv(t);
}
/** Requests come through the existing Late RTS Form (no new Form, no login): its generic columns carry the Pace Check fields.
    settings.reqFields maps Pace Check field -> Requests column (default: driver_key<-rescuer, phone_type<-mode, message<-status). */
function mapReq(r, set) {
  const m = Object.assign({ driver_key: 'rescuer', phone_type: 'mode', message: 'status' }, set.reqFields || {}), o = Object.assign({}, r);
  Object.keys(m).forEach(k => { if (m[k] && m[k] !== k) o[k] = r[m[k]] === undefined ? '' : r[m[k]]; });
  return o;
}
/** Phone maps for one station/day. Returns {route: {CX: raw}, personal: {tid: raw}, notes: []}. Numbers stay in memory only. */
function loadPhones(set, st, day, now) {
  const fill = p => p.replace('{ST}', st).replace('{DAY}', day).replace('{PRIVATE}', process.env.PC_PRIVATE || set.privateDir);
  const out = { route: {}, routeByTid: {}, routeByRouteTid: {}, routeByTidRoute: {}, personal: {}, notes: [] };   // routeByTid / routeByRouteTid (Dec 12 2026): each driver's OWN route phone, also on multi-driver routes
  const perDriver = j => {   // first source wins (same as byRoute); a driver pinned to another route today is not used on this one (checked in planSend through routeByTidRoute)
    Object.keys(j.byTransporter || {}).forEach(t => { if (!(t in out.routeByTid)) { out.routeByTid[t] = j.byTransporter[t]; if ((j.transporterRoute || {})[t]) out.routeByTidRoute[t] = j.transporterRoute[t]; } });
    Object.keys(j.byRouteTransporter || {}).forEach(k => { if (!(k in out.routeByRouteTid)) out.routeByRouteTid[k] = j.byRouteTransporter[k]; });
  };
  (set.phoneSources.route || []).forEach(src => {
    const f = fill(src.path), j = readJson(f, null); if (!j) return;
    if (src.kind === 'lrts-transient') {
      if (j.station && j.station !== st) return out.notes.push(path.basename(f) + ' is for another station');
      if (j.day && j.day !== day) return out.notes.push(path.basename(f) + ' is from another day');
      const age = (now - (j.capturedAt || 0)) / 60000; if (!(age <= (src.maxAgeMin || 60))) return out.notes.push(path.basename(f) + ' is too old');
      Object.keys(j.phones || {}).forEach(c => { if (!(c in out.route)) { const p = j.phones[c]; out.route[c] = typeof p === 'string' ? p : p && (p.to || p.phone); } });
      perDriver(j);
    } else { Object.keys(j.byRoute || {}).forEach(c => { if (!(c in out.route)) out.route[c] = j.byRoute[c]; }); perDriver(j); }
  });
  (set.phoneSources.personal || []).forEach(src => { const j = readJson(fill(src.path), null); if (j) Object.keys(j.byTid || {}).forEach(t => { if (!(t in out.personal)) out.personal[t] = j.byTid[t]; }); });
  return out;
}
module.exports = { mapReq, S, ROOT, RUNS, TEXTS_HEAD, REQ_HEAD, settings, privateDir, writePrivate, today, runDir, readJson, parseCsv, objects, fetchTab, loadPhones };
