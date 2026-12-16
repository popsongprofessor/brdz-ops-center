/* ============================================================
   BRDZ Late RTS Data: private store for the Operations Center "Late RTS Risk" tool.
   NEW standalone Apps Script project. It does NOT touch the Offer Forecast script, the DVIC script,
   or the "BRDZ Ops Center Data" sheet. Same key pattern as the DVIC store.
   Deploy as Web app: Execute as = Me (Clifford), Who has access = Anyone.
   The data sheet stays private to Clifford (it holds driver names). Every request must carry a key:
     PORTAL_KEY - in the Late RTS code block (behind the page password): read, set shared statuses, request a refresh
     WRITE_KEY  - Lucy's snapshot builder: read driver context, write snapshots, claim refresh requests
   Run setup() once from the editor; it creates the sheet and both keys (Project Settings > Script Properties).
   READ-ONLY sources (never written): the BRDZ Driver Ranking Scorecard and the station sign-out sheets.
   ============================================================ */

// IDs confirmed Dec 7 2026 by opening each file (title + tabs). Do not swap them to match a chat label:
//   1EX9EW…7Wtkc = "BRDZ Driver Ranking Scorecard" (Drivers, Rankings, Settings, …)
//   1B8bi6…mzP0  = "DII5 Sign Out Sheet" (TODAY, TOMORROW) — Clifford's labels for these two have been swapped
//   1J_zCY…43uCk = "DII4 Sign-Out Sheet" (TODAY, TOMORROW)
var SCORECARD_ID = '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc';     // "BRDZ Driver Ranking Scorecard" (Drivers tab)
var SIGNOUT = {
  DII5: '1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0',                 // "DII5 Sign Out Sheet", TODAY tab
  DII4: '1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk'                  // "DII4 Sign-Out Sheet", TODAY tab (shared Dec 7 2026)
};
var TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
var CHUNK = 45000, REFRESH_DEDUPE_MIN = 5, REFRESH_EXPIRE_MIN = 20;
var STATUS_VALUES = ['watch', 'rescue', 'ok'];
var STATUS_HEAD = ['station', 'date', 'routeCode', 'status', 'rescuer', 'by', 'at'];
var REFRESH_HEAD = ['id', 'station', 'date', 'mode', 'requestedBy', 'requestedAt', 'status', 'statusAt', 'detail'];

/* ---------- setup ---------- */
function setup() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('SHEET_ID'), ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else { ss = SpreadsheetApp.create('BRDZ Late RTS Data (private)'); p.setProperty('SHEET_ID', ss.getId()); }
  ensure_(ss, 'Snapshots', ['station', 'date', 'mode', 'pulledAt', 'status', 'parts', 'json1']);
  ensure_(ss, 'Statuses', STATUS_HEAD);
  ensure_(ss, 'RefreshRequests', REFRESH_HEAD);
  ensure_(ss, 'Log', ['at', 'action', 'detail']);
  ['PORTAL_KEY', 'WRITE_KEY'].forEach(function (k) {
    if (!p.getProperty(k)) p.setProperty(k, Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8));
  });
  Logger.log('Sheet: ' + ss.getUrl() + '  (keys are in Project Settings > Script Properties)');
}
function ensure_(ss, name, head) { var sh = ss.getSheetByName(name) || ss.insertSheet(name); if (sh.getLastRow() === 0) sh.appendRow(head); return sh; }
function sheet_(name) { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')).getSheetByName(name); }
function today_(st) { return Utilities.formatDate(new Date(), TZ[st], 'yyyy-MM-dd'); }
function log_(a, d) { try { sheet_('Log').appendRow([new Date().toISOString(), a, String(d || '').slice(0, 500)]); } catch (e) {} }

/* ---------- http ---------- */
function doGet(e) { return handle_(e && e.parameter ? e.parameter : {}); }
function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return out_({ ok: false, error: 'bad json' }); }
  return handle_(body);
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function role_(key) {
  var p = PropertiesService.getScriptProperties();
  if (!key) return '';
  if (key === p.getProperty('PORTAL_KEY')) return 'portal';
  if (key === p.getProperty('WRITE_KEY')) return 'writer';
  return '';
}
var ALLOWED = { latest: ['portal', 'writer'], setStatus: ['portal'], requestRefresh: ['portal'],
  context: ['writer'], snapshot: ['writer'], nextRefresh: ['writer'], refreshDone: ['writer'] };
function handle_(q) {
  var role = role_(String(q.key || '')), action = String(q.action || 'latest');
  if (!role) return out_({ ok: false, error: 'unauthorized' });
  if (!ALLOWED[action] || ALLOWED[action].indexOf(role) < 0) return out_({ ok: false, error: 'not allowed' });
  var st = String(q.station || '');
  if (['nextRefresh', 'snapshot', 'refreshDone'].indexOf(action) < 0 && !TZ[st]) return out_({ ok: false, error: 'bad station' });
  var lock = LockService.getScriptLock();
  if (action !== 'latest' && action !== 'context') lock.waitLock(20000);
  try {
    switch (action) {
      case 'latest': return out_(latest_(st));
      case 'setStatus': return out_(setStatus_(st, q));
      case 'requestRefresh': return out_(requestRefresh_(st, q));
      case 'context': return out_(context_(st));
      case 'snapshot': return out_(snapshot_(q));
      case 'nextRefresh': return out_(nextRefresh_());
      case 'refreshDone': return out_(refreshDone_(q));
    }
  } catch (err) {
    log_('error ' + action, err && err.message);
    return out_({ ok: false, error: 'server error' });
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

/* ---------- snapshots (one row per station+date+mode, JSON split over cells) ---------- */
function findSnapRow_(rows, st, date, mode) {
  for (var i = 1; i < rows.length; i++) if (rows[i][0] === st && String(rows[i][1]) === date && rows[i][2] === mode) return i;
  return -1;
}
function snapshot_(q) {
  var s = q.snapshot;
  if (!s || !TZ[s.station] || !/^\d{4}-\d{2}-\d{2}$/.test(String(s.date)) || (s.mode !== 'pre' && s.mode !== 'live')) return { ok: false, error: 'bad snapshot' };
  if (s.status !== 'ok' && s.status !== 'failed') return { ok: false, error: 'bad status' };
  var json = JSON.stringify(s), parts = [];
  for (var i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK));
  var sh = sheet_('Snapshots'), rows = sh.getDataRange().getValues();
  var r = findSnapRow_(rows, s.station, s.date, s.mode);
  var row = [s.station, s.date, s.mode, new Date(s.pulledAt || Date.now()).toISOString(), s.status, parts.length].concat(parts);
  // a failed pull never overwrites today's last good snapshot; it is stored as a flag on it
  if (s.status === 'failed' && r > 0 && rows[r][4] === 'ok') {
    var prev = JSON.parse(rows[r].slice(6, 6 + (+rows[r][5] || 1)).join(''));
    prev.lastFailure = { at: s.pulledAt || Date.now(), reason: String(s.reason || 'unknown').slice(0, 300) };
    json = JSON.stringify(prev); parts = [];
    for (var j = 0; j < json.length; j += CHUNK) parts.push(json.slice(j, j + CHUNK));
    row = rows[r].slice(0, 5).concat([parts.length]).concat(parts);
  }
  var width = Math.max(row.length, r > 0 ? rows[r].length : 0);
  while (row.length < width) row.push('');
  if (r > 0) sh.getRange(r + 1, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  log_('snapshot', s.station + ' ' + s.date + ' ' + s.mode + ' ' + s.status + ' ' + json.length + ' chars');
  return { ok: true, parts: parts.length };
}
function readSnap_(rows, st, date, mode) {
  var r = findSnapRow_(rows, st, date, mode); if (r < 0) return null;
  try { return JSON.parse(rows[r].slice(6, 6 + (+rows[r][5] || 1)).join('')); } catch (e) { return { status: 'failed', reason: 'stored data unreadable', station: st, date: date, mode: mode }; }
}

/* ---------- portal read ---------- */
function latest_(st) {
  var date = today_(st), rows = sheet_('Snapshots').getDataRange().getValues();
  return { ok: true, station: st, date: date, pre: readSnap_(rows, st, date, 'pre'), live: readSnap_(rows, st, date, 'live'),
    statuses: statuses_(st, date), refresh: pendingRefresh_(st, date) };
}
function statuses_(st, date) {
  var rows = sheet_('Statuses').getDataRange().getValues(), out = {};
  for (var i = 1; i < rows.length; i++) if (rows[i][0] === st && String(rows[i][1]) === date && rows[i][3])
    out[rows[i][2]] = { s: rows[i][3], rescuer: rows[i][4] || '', by: rows[i][5] || '', at: rows[i][6] || '' };
  return out;
}
function setStatus_(st, q) {
  var code = String(q.routeCode || '').toUpperCase(), s = String(q.status || ''), date = today_(st);
  if (!/^[A-Z]{1,3}\d{1,4}$/.test(code)) return { ok: false, error: 'bad route' };
  if (s && STATUS_VALUES.indexOf(s) < 0) return { ok: false, error: 'bad status' };
  var rescuer = String(q.rescuer || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 12), by = String(q.by || '').replace(/[<>]/g, '').slice(0, 40);
  var sh = sheet_('Statuses'), rows = sh.getDataRange().getValues(), row = [st, date, code, s, s === 'rescue' ? rescuer : '', by, new Date().toISOString()];
  for (var i = 1; i < rows.length; i++) if (rows[i][0] === st && String(rows[i][1]) === date && rows[i][2] === code) {
    sh.getRange(i + 1, 1, 1, row.length).setValues([row]); return { ok: true, statuses: statuses_(st, date) };
  }
  sh.appendRow(row);
  return { ok: true, statuses: statuses_(st, date) };
}

/* ---------- refresh requests (portal Refresh -> Lucy pulls Cortex again) ---------- */
function pendingRefresh_(st, date) {
  var rows = sheet_('RefreshRequests').getDataRange().getValues(), now = Date.now();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (rows[i][1] !== st || String(rows[i][2]) !== date) continue;
    if ((rows[i][6] === 'queued' || rows[i][6] === 'running') && now - Date.parse(rows[i][5]) < REFRESH_EXPIRE_MIN * 60000)
      return { id: rows[i][0], mode: rows[i][3], requestedAt: rows[i][5], status: rows[i][6] };
  }
  return null;
}
function requestRefresh_(st, q) {
  var date = today_(st), mode = q.mode === 'live' ? 'live' : 'pre', p = pendingRefresh_(st, date);
  if (p && Date.now() - Date.parse(p.requestedAt) < REFRESH_DEDUPE_MIN * 60000) return { ok: true, refresh: p, deduped: true };
  var id = Utilities.getUuid(), at = new Date().toISOString();
  sheet_('RefreshRequests').appendRow([id, st, date, mode, String(q.by || '').slice(0, 40), at, 'queued', at, '']);
  return { ok: true, refresh: { id: id, mode: mode, requestedAt: at, status: 'queued' } };
}
function nextRefresh_() {
  var sh = sheet_('RefreshRequests'), rows = sh.getDataRange().getValues(), now = Date.now();
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][6] !== 'queued') continue;
    if (now - Date.parse(rows[i][5]) > REFRESH_EXPIRE_MIN * 60000) { sh.getRange(i + 1, 7, 1, 2).setValues([['expired', new Date().toISOString()]]); continue; }
    sh.getRange(i + 1, 7, 1, 2).setValues([['running', new Date().toISOString()]]);
    return { ok: true, request: { id: rows[i][0], station: rows[i][1], date: String(rows[i][2]), mode: rows[i][3] } };
  }
  return { ok: true, request: null };
}
function refreshDone_(q) {
  var sh = sheet_('RefreshRequests'), rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) if (rows[i][0] === q.id) {
    sh.getRange(i + 1, 7, 1, 3).setValues([[q.failed ? 'failed' : 'done', new Date().toISOString(), String(q.detail || '').slice(0, 300)]]);
    return { ok: true };
  }
  return { ok: false, error: 'not found' };
}

/* ---------- driver context for the snapshot builder (READ-ONLY on source sheets) ---------- */
function context_(st) {
  return { ok: true, station: st, history: history_(), standups: standups_(st), standupsAvailable: !!SIGNOUT[st] };
}
function col_(head, names) {
  for (var n = 0; n < names.length; n++) for (var i = 0; i < head.length; i++)
    if (String(head[i]).replace(/\s+/g, ' ').trim().toUpperCase().indexOf(names[n]) === 0) return i;
  return -1;
}
function nameKey_(n) {
  var t = String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019`]/g, '').replace(/[^a-z ]/g, ' ').split(/\s+/)
    .filter(function (x) { return x && ['jr', 'sr', 'ii', 'iii', 'iv', 'v'].indexOf(x) < 0; });
  return t.length ? t[0] + '|' + t[t.length - 1] : '';
}
function num_(v) { if (v === '' || v == null) return null; var n = parseFloat(String(v).replace(/[+%,\s]/g, '')); return isNaN(n) ? null : n; }
function history_() {
  var ss = SpreadsheetApp.openById(SCORECARD_ID), sh = ss.getSheetByName('Drivers');
  if (!sh) return null;
  var v = sh.getDataRange().getDisplayValues(), h = v[0];
  var c = { id: col_(h, ['DRIVER ID']), name: col_(h, ['DRIVER']), st: col_(h, ['STATION']), amz: col_(h, ['AMAZON STATUS']),
    days: col_(h, ['ROUTE DAYS']), eff: col_(h, ['EFFICIENCY']), ob: col_(h, ['OVER BLOCK %']), status: col_(h, ['STATUS']), other: col_(h, ['OTHER NAMES']) };
  // "STATUS" also prefixes "STATUS #": pick the exact "Status" column
  for (var i = 0; i < h.length; i++) {
    var hu = String(h[i]).trim().toUpperCase();
    if (hu === 'STATUS') c.status = i;
    if (hu === 'DRIVER') c.name = i;
  }
  if (c.id < 0 || c.eff < 0) return null;
  var byId = {}, byName = {};
  for (var r = 1; r < v.length; r++) {
    var id = String(v[r][c.id] || '').trim(); if (!id) continue;
    var o = { name: v[r][c.name], station: c.st >= 0 ? v[r][c.st] : '', eff: num_(v[r][c.eff]), obPct: c.ob >= 0 ? num_(v[r][c.ob]) : null,
      routeDays: c.days >= 0 ? (num_(v[r][c.days]) || 0) : 0, status: c.status >= 0 ? v[r][c.status] : '' };
    byId[id] = o;
    var k = nameKey_(o.name); if (k && !byName[k]) byName[k] = o;
    if (c.other >= 0) String(v[r][c.other] || '').split(/[,;]/).forEach(function (n) { var k2 = nameKey_(n); if (k2 && !byName[k2]) byName[k2] = o; });
  }
  var win = '';
  try { var set = ss.getSheetByName('Settings').getRange('A1:B8').getDisplayValues(); set.forEach(function (row) { if (/Window start/i.test(row[0])) win = row[1] + win; if (/Window end/i.test(row[0])) win = win + ' – ' + row[1]; }); } catch (e) {}
  return { window: win, byId: byId, byName: byName };
}
function standups_(st) {
  if (!SIGNOUT[st]) return null;
  var sh = SpreadsheetApp.openById(SIGNOUT[st]).getSheetByName('TODAY'); if (!sh) return null;
  var v = sh.getDataRange().getDisplayValues(), hr = -1;
  for (var r = 0; r < Math.min(6, v.length); r++) if (v[r].some(function (x) { return /STAND UP TIME/i.test(x); })) { hr = r; break; }
  if (hr < 0) return null;
  var h = v[hr], cn = col_(h, ['DA NAME']), cs = col_(h, ['STAND UP TIME']), cw = col_(h, ['WAVE TIME']);
  if (cn < 0 || cs < 0) return null;
  var out = [];
  for (var i = hr + 1; i < v.length; i++) {
    var name = String(v[i][cn] || '').trim(), su = String(v[i][cs] || '').trim();
    if (/^DA NAME$/i.test(name) || /^DA NAME$/i.test(String(v[i][1] || '').trim())) break;   // DII4 has a second (sweeper/helper) table below
    if (!name || !/\d{1,2}:\d{2}/.test(su)) continue;
    var wave = cw >= 0 ? String(v[i][cw] || '').replace(/\s+/g, ' ').trim() : '';
    // "Ronald D/Caleb B" = two drivers sharing a van line: one entry each, same stand-up time
    name.split(/\s*[\/&]\s*|\s+and\s+/i).forEach(function (n) { if (n) out.push({ name: n, standup: su, wave: wave }); });
  }
  return out;          // only name + stand-up + wave are read; no phones, vans or other columns
}
