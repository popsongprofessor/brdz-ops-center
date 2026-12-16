/* Late RTS sheet helpers: parse the scorecard and sign-out sheets, pack/unpack snapshots,
   and read shared statuses + refresh requests from the Form's Requests tab.
   Used by Lucy's routine (and tests). The portal has a matching copy of the CSV / status / refresh logic. */
'use strict';
const CHUNK = 45000, JSON_COLS = 8, REFRESH_DEDUPE_MIN = 5, REFRESH_EXPIRE_MIN = 45;   // expiry 20 -> 45 min on Dec 11 2026 (30-min runs)
const STATUS_VALUES = ['watch', 'rescue', 'ok'];
const SNAP_HEAD = ['station', 'date', 'mode', 'pulledAt', 'status', 'parts', 'json1', 'json2', 'json3', 'json4', 'json5', 'json6', 'json7', 'json8'];
const STATUS_HEAD = ['request_id', 'type', 'station', 'date', 'status', 'status_at_iso', 'detail'];
const REQ_HEAD = ['Timestamp', 'request_id', 'type', 'station', 'route_code', 'status', 'rescuer', 'mode', 'requested_by', 'client_epoch'];
const SHEET_ID = '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg';          // "BRDZ Late RTS Data" (Snapshots, RequestStatus)
const REQ_SHEET_ID = '1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk';       // "BRDZ Late RTS Requests" (Form responses). Routine reads this; never writes to it.
const SCORECARD_ID = '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc';       // "BRDZ Driver Ranking Scorecard"
const SIGNOUT = {
  DII5: '1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0',                     // "DII5 Sign Out Sheet"
  DII4: '1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk'                      // "DII4 Sign-Out Sheet"
};
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };

function col_(head, names) {
  for (let n = 0; n < names.length; n++) for (let i = 0; i < head.length; i++)
    if (String(head[i]).replace(/\s+/g, ' ').trim().toUpperCase().indexOf(names[n]) === 0) return i;
  return -1;
}
function nameKey_(n) {
  const t = String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019`]/g, '').replace(/[^a-z ]/g, ' ').split(/\s+/)
    .filter(x => x && ['jr', 'sr', 'ii', 'iii', 'iv', 'v'].indexOf(x) < 0);
  return t.length ? t[0] + '|' + t[t.length - 1] : '';
}
function num_(v) { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(/[+%,\s]/g, '')); return isNaN(n) ? null : n; }

function parseHistory(driversRows, settingsRows) {
  if (!driversRows || !driversRows.length) return null;
  const h = driversRows[0];
  const c = { id: col_(h, ['DRIVER ID']), name: col_(h, ['DRIVER']), st: col_(h, ['STATION']),
    days: col_(h, ['ROUTE DAYS']), eff: col_(h, ['EFFICIENCY']), ob: col_(h, ['OVER BLOCK %']), status: col_(h, ['STATUS']), other: col_(h, ['OTHER NAMES']) };
  for (let i = 0; i < h.length; i++) {
    const hu = String(h[i]).trim().toUpperCase();
    if (hu === 'STATUS') c.status = i;
    if (hu === 'DRIVER') c.name = i;
  }
  if (c.id < 0 || c.eff < 0) return null;
  const byId = {}, byName = {};
  for (let r = 1; r < driversRows.length; r++) {
    const id = String(driversRows[r][c.id] || '').trim(); if (!id) continue;
    const o = { name: driversRows[r][c.name], station: c.st >= 0 ? driversRows[r][c.st] : '', eff: num_(driversRows[r][c.eff]),
      obPct: c.ob >= 0 ? num_(driversRows[r][c.ob]) : null, routeDays: c.days >= 0 ? (num_(driversRows[r][c.days]) || 0) : 0,
      status: c.status >= 0 ? driversRows[r][c.status] : '' };
    byId[id] = o;
    const k = nameKey_(o.name); if (k && !byName[k]) byName[k] = o;
    if (c.other >= 0) String(driversRows[r][c.other] || '').split(/[,;]/).forEach(n => { const k2 = nameKey_(n); if (k2 && !byName[k2]) byName[k2] = o; });
  }
  let win = '';
  (settingsRows || []).forEach(row => { if (/Window start/i.test(row[0])) win = row[1] + win; if (/Window end/i.test(row[0])) win = win + ' – ' + row[1]; });
  return { window: win, byId, byName };
}

function parseStandups(todayRows) {
  if (!todayRows || !todayRows.length) return null;
  let hr = -1;
  for (let r = 0; r < Math.min(6, todayRows.length); r++) if (todayRows[r].some(x => /STAND UP TIME/i.test(x))) { hr = r; break; }
  if (hr < 0) return null;
  const h = todayRows[hr], cn = col_(h, ['DA NAME']), cs = col_(h, ['STAND UP TIME']), cw = col_(h, ['WAVE TIME']);
  if (cn < 0 || cs < 0) return null;
  const out = [];
  for (let i = hr + 1; i < todayRows.length; i++) {
    const name = String(todayRows[i][cn] || '').trim(), su = String(todayRows[i][cs] || '').trim();
    if (/^DA NAME$/i.test(name) || /^DA NAME$/i.test(String(todayRows[i][1] || '').trim())) break;
    if (!name || !/\d{1,2}:\d{2}/.test(su)) continue;
    const wave = cw >= 0 ? String(todayRows[i][cw] || '').replace(/\s+/g, ' ').trim() : '';
    name.split(/\s*[\/&]\s*|\s+and\s+/i).forEach(n => { if (n) out.push({ name: n, standup: su, wave }); });
  }
  return out;
}

function contextFromSheets(station, { drivers, settings, standups }) {
  const available = !!SIGNOUT[station] && !!standups;
  return { station, history: parseHistory(drivers, settings), standups: available ? parseStandups(standups) : null, standupsAvailable: available };
}

function packSnapshot(s) {
  if (!s || !TZ[s.station] || !/^\d{4}-\d{2}-\d{2}$/.test(String(s.date)) || (s.mode !== 'pre' && s.mode !== 'live')) throw new Error('bad snapshot');
  if (s.status !== 'ok' && s.status !== 'failed') throw new Error('bad status');
  const json = JSON.stringify(s), parts = [];
  for (let i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK));
  if (parts.length > JSON_COLS) throw new Error('snapshot too large for the sheet (' + json.length + ' chars)');
  const row = [s.station, s.date, s.mode, new Date(s.pulledAt || Date.now()).toISOString(), s.status, parts.length];
  for (let i = 0; i < JSON_COLS; i++) row.push(parts[i] || '');
  return { row, parts: parts.length, json };
}
function unpackSnapshot(row) {
  if (!row || !row.length) return null;
  const parts = +row[5] || 1;
  try { return JSON.parse(row.slice(6, 6 + parts).join('')); }
  catch (e) { return { status: 'failed', reason: 'stored data unreadable', station: row[0], date: String(row[1]), mode: row[2] }; }
}
function findSnapIndex(rows, st, date, mode) {
  for (let i = 1; i < rows.length; i++) if (rows[i][0] === st && String(rows[i][1]) === date && rows[i][2] === mode) return i;
  return -1;
}
// A failed pull never overwrites today's last good snapshot; it is stored as lastFailure on it.
function writeSnapshot(rows, snap) {
  const packed = packSnapshot(snap);
  let row = packed.row, idx = findSnapIndex(rows, snap.station, snap.date, snap.mode);
  if (snap.status === 'failed' && idx > 0 && rows[idx][4] === 'ok') {
    const prev = unpackSnapshot(rows[idx]);
    if (prev && prev.status === 'ok') {
      prev.lastFailure = { at: snap.pulledAt || Date.now(), reason: String(snap.reason || 'unknown').slice(0, 300) };
      const again = packSnapshot(prev); row = again.row; packed.parts = again.parts;
    }
  }
  if (idx > 0) rows[idx] = row; else rows.push(row);
  return { rows, parts: packed.parts, replaced: idx > 0 };
}

function today_(st, now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ[st], year: 'numeric', month: '2-digit', day: '2-digit' }).format(now ? new Date(now) : new Date());
}
function objects(rows) {
  if (!rows || !rows.length) return [];
  const head = rows[0].map(h => String(h).trim().toLowerCase());
  return rows.slice(1).map((r, i) => { const o = { _row: i + 2 }; head.forEach((k, j) => { o[k] = r[j] === undefined ? '' : r[j]; }); return o; });
}
function reqMs(r) { const c = Number(r.client_epoch); if (isFinite(c) && c > 1e11) return c; const t = Date.parse(r.timestamp || r.Timestamp || ''); return isFinite(t) ? t : NaN; }

function statusesFromRequests(reqRows, st, date, now) {
  const out = {}, tz = TZ[st], today = date || today_(st, now);
  (reqRows || []).forEach(r => {
    if (String(r.type).toLowerCase() !== 'status') return;
    if (String(r.station).toUpperCase() !== st) return;
    const ms = reqMs(r); if (isFinite(ms) && today_(st, ms) !== today) return;
    if (isFinite(ms) === false && String(r.date || '') && String(r.date) !== today) return;
    const code = String(r.route_code || '').toUpperCase(); if (!/^[A-Z]{1,3}\d{1,4}$/.test(code)) return;
    const s = String(r.status || '').toLowerCase();
    if (!s) { delete out[code]; return; }
    if (STATUS_VALUES.indexOf(s) < 0) return;
    const rescuer = String(r.rescuer || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 12);
    const by = String(r.requested_by || r.by || '').replace(/[<>]/g, '').slice(0, 40);
    out[code] = { s, rescuer: s === 'rescue' ? rescuer : '', by, at: isFinite(ms) ? new Date(ms).toISOString() : (r.timestamp || '') };
  });
  return out;
}

function pendingRefresh(reqRows, statusRows, st, date, now) {
  now = now || Date.now();
  const today = date || today_(st, now), by = {};
  (statusRows || []).forEach(s => { if (s.request_id) by[s.request_id] = s; });
  let best = null;
  (reqRows || []).forEach(r => {
    if (String(r.type).toLowerCase() !== 'refresh') return;
    if (String(r.station).toUpperCase() !== st) return;
    const ms = reqMs(r); if (isFinite(ms) && today_(st, ms) !== today) return;
    const stt = by[r.request_id], status = stt ? String(stt.status) : 'queued';
    if (['done', 'failed', 'expired', 'merged', 'rejected'].indexOf(status) >= 0) return;
    if (isFinite(ms) && now - ms > REFRESH_EXPIRE_MIN * 60000) return;
    if (!best || (isFinite(ms) && ms > best.requestedAtMs)) best = { id: r.request_id, mode: r.mode === 'live' ? 'live' : 'pre', requestedAt: isFinite(ms) ? new Date(ms).toISOString() : '', requestedAtMs: isFinite(ms) ? ms : 0, status, by: r.requested_by || '' };
  });
  return best;
}

function nextRefresh(reqRows, statusRows, now) {
  now = now || Date.now();
  const by = {}; (statusRows || []).forEach(s => { if (s.request_id) by[s.request_id] = s; });
  const seen = {};
  for (const r of reqRows || []) {
    if (String(r.type).toLowerCase() !== 'refresh' || !r.request_id || seen[r.request_id]) continue;
    seen[r.request_id] = 1;
    const st = String(r.station || '').toUpperCase(); if (!TZ[st]) continue;
    const ms = reqMs(r); if (!isFinite(ms)) continue;
    const cur = by[r.request_id] && by[r.request_id].status;
    if (cur && cur !== 'queued') continue;
    if (now - ms > REFRESH_EXPIRE_MIN * 60000) return { expire: { id: r.request_id, station: st, status: 'expired' } };
    // skip if a running/queued sibling for the same station was requested within the dedupe window and is already claimed
    return { request: { id: r.request_id, station: st, date: today_(st, ms), mode: r.mode === 'live' ? 'live' : 'pre' } };
  }
  return { request: null };
}

function shouldDedupe(reqRows, statusRows, st, now) {
  const p = pendingRefresh(reqRows, statusRows, st, today_(st, now), now);
  return !!(p && p.requestedAtMs && now - p.requestedAtMs < REFRESH_DEDUPE_MIN * 60000);
}

function toCsv(rows) {
  const cell = v => { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return (rows || []).map(r => r.map(cell).join(',')).join('\n') + (rows && rows.length ? '\n' : '');
}

module.exports = {
  CHUNK, JSON_COLS, REFRESH_DEDUPE_MIN, REFRESH_EXPIRE_MIN, STATUS_VALUES,
  SNAP_HEAD, STATUS_HEAD, REQ_HEAD, SHEET_ID, REQ_SHEET_ID, SCORECARD_ID, SIGNOUT, TZ,
  col_, nameKey_, num_, parseHistory, parseStandups, contextFromSheets,
  packSnapshot, unpackSnapshot, findSnapIndex, writeSnapshot,
  today_, objects, reqMs, statusesFromRequests, pendingRefresh, nextRefresh, shouldDedupe, toCsv
};
