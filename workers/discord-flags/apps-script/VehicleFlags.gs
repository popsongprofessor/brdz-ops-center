/* =====================================================================
 * BRDZ Operations Center · Fleet → Vehicle Flags   (server side)   v1.0.0
 *
 * WHERE IT GOES: a NEW file ("VehicleFlags.gs") in the existing BRDZ Operations Center Apps Script project, the web app
 * that already backs the Offer Forecast, Driver tool and Van Planning (owner clifford.stumme@gmail.com, writes "BRDZ Ops Center Data").
 * Every name here is prefixed vf / VF / vehicleFlag so nothing collides with the existing code, the Van tool (vt*) or HR (hr*).
 *
 * TWO CALLERS, TWO KEYS (both Script Properties, both long random strings):
 *   VEHICLE_FLAGS_KEY       the Cloudflare Worker "brdz-discord-flags" (Worker secret FLEET_SHARED_KEY). Can ONLY append a flag.
 *   VEHICLE_FLAGS_DASH_KEY  the Operations Center page (Fleet → Vehicle Flags). Reads/reviews flags. There is NO separate PIN:
 *                           the page sits behind the Squarespace page password like every other Fleet/Ops Center tool, and the
 *                           page carries a key in its source. You may set this to the SAME value the Ops Center blocks already
 *                           use (VP_KEY / SHARED_KEY) so there is one page key; it just has to equal VF_KEY in the Code Block.
 * Optional:
 *   VEHICLE_FLAGS_SHEET_ID          override the data sheet (default: BRDZ Ops Center Data, VF_DATA_ID below)
 *   VEHICLE_FLAGS_PHOTO_FOLDER_ID   a PRIVATE Drive folder. When set, photos are copied there at flag time (Discord links expire
 *                                   within about a day) and the page shows them through this script. Needs the Drive scope.
 *
 * HOOK LINES (add to the existing handlers, BEFORE their own key check, because the Worker and the page use their own keys;
 * the helpers return null for anything that is not theirs, so the existing code runs as before):
 *   doGet(e):   var vfg = vfHandleGet_(e);   if (vfg) return vfg;
 *   doPost:     (after the body is parsed as JSON, before any key check)
 *               var vfp = vfHandlePost_(body);  if (vfp) return vfp;
 * If you would rather not touch the existing handlers, deploy this as its own small project instead: add
 * VehicleFlagsStandalone.gs (it supplies doGet/doPost) and set FLEET_WEBAPP_URL / VF_URL to that project's /exec URL.
 *
 * Actions (POST, text/plain JSON body, same style as the HR script):
 *   appendVehicleFlag   {key, flag:{flagId, flaggedAt, station, vehicle, issueType, groundable, flagger, messageAuthor,
 *                        messageText, messageLink, context, note, attachments[], status}}   Worker -> sheet. Idempotent on flagId.
 *   vehicleFlagsList    {key, station?}        -> {ok, flags[], statuses, issueTypes, now}
 *   vehicleFlagsCount   {key}                  -> {ok, counts:{DII4:{new,open,groundable}, DII5:{...}}}   (tile badge)
 *   vehicleFlagUpdate   {key, id, status?, handledBy?, resolutionNotes?}      (only the fields sent are changed)
 *   vehicleFlagPhoto    {key, fileId, size:'thumb'|'full'} -> {ok, name, mime, dataUrl}
 * Only the VehicleFlags tab is written (and Drive photos, if the folder is set). Nothing else in the project is touched.
 * ===================================================================== */

var VF_VERSION = '1.0.0';
var VF_DATA_ID = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY';   // BRDZ Ops Center Data (same book as the Van tool's VT_DATA_ID)
var VF_TAB = 'VehicleFlags';
var VF_TZ = 'America/Detroit';
var VF_STATUSES = ['New', 'In Review', 'Resolved', 'Dismissed'];
var VF_STATIONS = ['DII4', 'DII5'];
var VF_GROUNDABLE = ['Yes', 'No', 'Not sure'];
var VF_ISSUE_TYPES = ['Mechanical', 'Brakes', 'Tires or wheels', 'Warning light', 'Body damage or accident', 'Lights or mirrors',
  'Fluids or leak', 'Interior or cleanliness', 'Missing equipment', 'Other'];
var VF_HEADERS = ['Flag ID', 'Flagged At', 'Station', 'Vehicle', 'Issue Type', 'Groundable', 'Status', 'Handled By', 'Resolution Notes',
  'Reviewed At', 'Flagger', 'Message Author', 'Message Text', 'Message Link', 'Context', 'Note', 'Photos', 'Photo Files'];
var VF_LONG = { 'Message Text': 45000, 'Note': 45000, 'Photos': 20000, 'Photo Files': 20000, 'Resolution Notes': 4000 };
var VF_LIST_OTHER_MAX = 300;       // closed flags (Resolved/Dismissed) returned per list, newest first; New/In Review are always all returned
var VF_PHOTO_MAX_COUNT = 6, VF_PHOTO_MAX_BYTES = 8 * 1024 * 1024;

var VF_ACTIONS = {
  // action: [auth ('worker' | 'dash'), handler, needsLock]
  appendVehicleFlag: ['worker', vfAppend_, true],
  vehicleFlagsList: ['dash', vfList_, false],
  vehicleFlagsCount: ['dash', vfCount_, false],
  vehicleFlagUpdate: ['dash', vfUpdate_, true],
  vehicleFlagPhoto: ['dash', vfPhoto_, false]
};

/* ---------- entry helpers (call from the existing doGet / doPost, or use VehicleFlagsStandalone.gs) ---------- */
function vfHandleGet_(e) {
  if (e && e.parameter && e.parameter.action === 'vehicleFlagsHealth') return vfOut_({ ok: true, app: 'BRDZ Vehicle Flags', version: VF_VERSION });
  return null;
}
function vfHandlePost_(body) {
  var spec = body && VF_ACTIONS.hasOwnProperty(body.action) ? VF_ACTIONS[body.action] : null;
  if (!spec) return null;                                        // not ours: let the existing code handle it
  try {
    var prop = spec[0] === 'worker' ? 'VEHICLE_FLAGS_KEY' : 'VEHICLE_FLAGS_DASH_KEY';
    if (!vfKeyEq_(vfProp_(prop), body.key)) return vfOut_({ ok: false, error: 'forbidden' });
    if (!spec[2]) return vfOut_(spec[1](body));
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try { return vfOut_(spec[1](body)); } finally { lock.releaseLock(); }
  } catch (err) { return vfOut_({ ok: false, error: String((err && err.message) || err) }); }
}

/* ---------- small helpers ---------- */
function vfOut_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function vfProp_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function vfKeyEq_(s, k) {    // constant-time compare; a missing property refuses everything
  if (!s || !k || typeof k !== 'string' || k.length !== s.length) return false;
  var d = 0; for (var i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ k.charCodeAt(i);
  return d === 0;
}
function vfNow_() { return Utilities.formatDate(new Date(), VF_TZ, "yyyy-MM-dd'T'HH:mm:ss"); }
/** Text only; neutralise formula-looking input (same rule as the HR script). */
function vfSafe_(v, max) {
  var s = v === null || v === undefined ? '' : String(v);
  s = s.replace(/\r\n?/g, '\n').slice(0, max || 2000);
  if (/^[=+@]/.test(s) || /^-[^\d\s]/.test(s)) s = "'" + s;
  return s;
}
function vfCell_(v, tz) {    // a date-looking cell comes back as a Date at the SHEET's wall clock: format it in the sheet's own zone
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, tz || VF_TZ, "yyyy-MM-dd'T'HH:mm:ss");
  return v === null || v === undefined ? '' : String(v);
}

/* ---------- storage: the VehicleFlags tab (created on first use) ---------- */
function vfBook_() { return SpreadsheetApp.openById(vfProp_('VEHICLE_FLAGS_SHEET_ID') || VF_DATA_ID); }
function vfTab_() {
  var ss = vfBook_(), sh = ss.getSheetByName(VF_TAB);
  if (sh) return sh;
  sh = ss.insertSheet(VF_TAB);
  sh.getRange(1, 1, sh.getMaxRows(), Math.max(sh.getMaxColumns(), VF_HEADERS.length)).setNumberFormat('@');   // plain text, so "12/10/2026 05:58" stays text
  sh.getRange(1, 1, 1, VF_HEADERS.length).setValues([VF_HEADERS]).setFontWeight('bold').setBackground('#f1f3f4');
  sh.setFrozenRows(1);
  sh.getRange(2, VF_HEADERS.indexOf('Status') + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(VF_STATUSES, true).setAllowInvalid(false).build());
  sh.setColumnWidth(VF_HEADERS.indexOf('Message Text') + 1, 380);
  sh.setColumnWidth(VF_HEADERS.indexOf('Resolution Notes') + 1, 260);
  return sh;
}
/** Reads the tab by header name (so a re-ordered or extended tab keeps working). Missing known headers are appended. */
function vfRead_() {
  var sh = vfTab_(), lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), 1);
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var missing = VF_HEADERS.filter(function (h) { return head.indexOf(h) < 0; });
  if (missing.length) { sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]); head = head.concat(missing); }
  var vals = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, head.length).getValues() : [];
  var tz = VF_TZ; try { tz = sh.getParent().getSpreadsheetTimeZone() || VF_TZ; } catch (e) {}
  return { sheet: sh, head: head, rows: vals.map(function (r, i) { var o = { _row: i + 2 }; head.forEach(function (h, j) { if (h) o[h] = vfCell_(r[j], tz); }); return o; }) };
}
function vfWriteRow_(t, obj, rowNum) {
  var vals = t.head.map(function (h) { return h in obj ? vfSafe_(obj[h], VF_LONG[h] || 2000) : ''; });
  if (!rowNum) rowNum = t.sheet.getLastRow() + 1;
  var rg = t.sheet.getRange(rowNum, 1, 1, t.head.length);
  rg.setNumberFormat('@');          // plain text first, so Sheets does not turn date-looking strings into date cells (the HR 1.2.1 lesson)
  rg.setValues([vals]);
  return rowNum;
}

/* ---------- Worker -> sheet ---------- */
function vfAppend_(body) {
  var f = body.flag || {};
  var id = String(f.flagId || '').trim();
  if (!id) return { ok: false, error: 'missing flagId' };
  var t = vfRead_();
  for (var i = 0; i < t.rows.length; i++) if (t.rows[i]['Flag ID'] === id) return { ok: true, flagId: id, duplicate: true, row: t.rows[i]._row };   // Worker retry: acknowledged, not added twice
  var vehicle = String(f.vehicle || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!vehicle) return { ok: false, error: 'missing vehicle' };
  var station = String(f.station || '').toUpperCase();
  if (VF_STATIONS.indexOf(station) < 0) return { ok: false, error: 'bad station' };
  var atts = (f.attachments || []).map(String).filter(Boolean);
  var row = {
    'Flag ID': id, 'Flagged At': f.flaggedAt || f.flaggedAtIso || '', Station: station, Vehicle: vehicle,
    'Issue Type': VF_ISSUE_TYPES.indexOf(f.issueType) < 0 ? 'Other' : f.issueType,
    Groundable: VF_GROUNDABLE.indexOf(f.groundable) < 0 ? 'Not sure' : f.groundable,
    Status: VF_STATUSES.indexOf(f.status) < 0 ? 'New' : f.status,
    'Handled By': f.handledBy || '', 'Resolution Notes': f.resolutionNotes || '', 'Reviewed At': '',
    Flagger: f.flagger || '', 'Message Author': f.messageAuthor || '', 'Message Text': f.messageText || '',
    'Message Link': f.messageLink || '', Context: f.context || '', Note: f.note || '', Photos: atts.join('\n'), 'Photo Files': ''
  };
  var n = vfWriteRow_(t, row);
  // Best effort, AFTER the row is safe: copy photos to Drive while the Discord links are still fresh. Never fails the flag.
  try {
    var saved = vfSavePhotos_(id, atts);
    if (saved.length) { row['Photo Files'] = JSON.stringify(saved); vfWriteRow_(t, row, n); }
  } catch (e) {}
  return { ok: true, flagId: id, row: n };
}
function vfDiscordHost_(url) { return /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//.test(String(url || '')); }
function vfSavePhotos_(flagId, urls) {
  var folderId = vfProp_('VEHICLE_FLAGS_PHOTO_FOLDER_ID');
  if (!folderId) return [];
  var folder = DriveApp.getFolderById(folderId), out = [];
  urls.filter(vfDiscordHost_).slice(0, VF_PHOTO_MAX_COUNT).forEach(function (u, i) {
    try {
      var res = UrlFetchApp.fetch(u, { muteHttpExceptions: true, followRedirects: true });
      if (res.getResponseCode() !== 200) return;
      var blob = res.getBlob(), type = String(blob.getContentType() || '');
      if (!/^image\//.test(type) || blob.getBytes().length > VF_PHOTO_MAX_BYTES) return;
      var ext = (type.split('/')[1] || 'jpg').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'jpg';
      var file = folder.createFile(blob.setName(flagId + '-' + (i + 1) + '.' + ext));
      out.push({ id: file.getId(), name: file.getName(), src: u });
    } catch (e) {}
  });
  return out;
}

/* ---------- dashboard: list / count / update / photo ---------- */
function vfPublic_(r) {
  var files = []; try { files = JSON.parse(r['Photo Files'] || '[]'); } catch (e) {}
  var urls = String(r.Photos || '').split('\n').filter(Boolean);
  var photos = urls.map(function (u) { var f = files.filter(function (x) { return x.src === u; })[0]; return { url: u, fileId: f ? f.id : '', name: f ? f.name : '' }; });
  var text = String(r['Message Text'] || '');
  return {
    flagId: r['Flag ID'], flaggedAt: r['Flagged At'], station: r.Station, vehicle: r.Vehicle, issueType: r['Issue Type'], groundable: r.Groundable,
    status: r.Status || 'New', handledBy: r['Handled By'], resolutionNotes: r['Resolution Notes'], reviewedAt: r['Reviewed At'],
    flagger: r.Flagger, messageAuthor: r['Message Author'], messageText: text.length > 3000 ? text.slice(0, 3000) + '…' : text,
    messageLink: r['Message Link'], context: r.Context, note: r.Note, photos: photos
  };
}
function vfList_(body) {
  var st = String(body.station || '').toUpperCase(); if (VF_STATIONS.indexOf(st) < 0) st = '';
  var rows = vfRead_().rows.filter(function (r) { return r['Flag ID'] && (!st || r.Station === st); });
  var open = [], closed = [];
  rows.forEach(function (r) { ((r.Status === 'Resolved' || r.Status === 'Dismissed') ? closed : open).push(r); });
  var newest = function (a, b) { return vfSortKey_(b['Flagged At']).localeCompare(vfSortKey_(a['Flagged At'])); };
  open.sort(newest); closed.sort(newest);
  return { ok: true, station: st, flags: open.concat(closed.slice(0, VF_LIST_OTHER_MAX)).map(vfPublic_), closedTotal: closed.length,
    statuses: VF_STATUSES, issueTypes: VF_ISSUE_TYPES, now: vfNow_() };
}
function vfSortKey_(s) {     // "12/10/2026 05:58" (Worker) or "2026-12-10T05:58:00" (Date cell fallback) -> sortable text
  s = String(s || ''); var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (m) return m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) + 'T' + ('0' + (m[4] || '0')).slice(-2) + ':' + (m[5] || '00');
  return s;
}
function vfCount_(body) {
  var counts = { DII4: { 'new': 0, open: 0, groundable: 0 }, DII5: { 'new': 0, open: 0, groundable: 0 } };
  vfRead_().rows.forEach(function (r) {
    var c = counts[r.Station]; if (!c || !r['Flag ID']) return;
    var s = r.Status || 'New';
    if (s === 'New') c['new']++;
    if (s === 'New' || s === 'In Review') { c.open++; if (r.Groundable === 'Yes') c.groundable++; }
  });
  return { ok: true, counts: counts };
}
function vfUpdate_(body) {
  var id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'Missing flag id.' };
  if (body.status != null && VF_STATUSES.indexOf(body.status) < 0) return { ok: false, error: 'Unknown status' };
  var t = vfRead_(), r = t.rows.filter(function (x) { return x['Flag ID'] === id; })[0];
  if (!r) return { ok: false, error: 'Not found' };
  var clean = function (v, n) { return String(v == null ? '' : v).replace(/[\r\n\t]/g, ' ').trim().slice(0, n); };
  if (body.status != null) r.Status = body.status;
  if (body.handledBy != null) r['Handled By'] = clean(body.handledBy, 80);
  if (body.resolutionNotes != null) r['Resolution Notes'] = String(body.resolutionNotes).replace(/\r\n?/g, '\n').slice(0, 4000);
  // Like Shift Swaps in HR: no PIN session, so every decision must carry a name.
  if ((r.Status || 'New') !== 'New' && !String(r['Handled By'] || '').trim()) return { ok: false, error: 'Enter who is handling this (Handled by).' };
  r['Reviewed At'] = vfNow_();
  vfWriteRow_(t, r, r._row);
  return { ok: true, flag: vfPublic_(r) };
}
function vfPhoto_(body) {
  var fileId = String(body.fileId || ''), folderId = vfProp_('VEHICLE_FLAGS_PHOTO_FOLDER_ID');
  if (!fileId || !folderId) return { ok: false, error: 'Photos are not stored in Drive.' };
  // Only serve files that are in the photo folder AND recorded on a flag row: a key holder can't read arbitrary Drive files.
  var known = vfRead_().rows.some(function (r) { return String(r['Photo Files'] || '').indexOf(fileId) >= 0; });
  if (!known) return { ok: false, error: 'Not found' };
  var file = DriveApp.getFileById(fileId), inFolder = false, ps = file.getParents();
  while (ps.hasNext()) if (ps.next().getId() === folderId) inFolder = true;
  if (!inFolder) return { ok: false, error: 'Not found' };
  var blob = body.size === 'full' && file.getSize() <= 3 * 1024 * 1024 ? file.getBlob() : (file.getThumbnail() || file.getBlob());
  if (blob.getBytes().length > 3 * 1024 * 1024) return { ok: false, error: 'Photo too large to show here.' };
  var mime = String(blob.getContentType() || 'image/jpeg');
  return { ok: true, name: file.getName(), mime: mime, dataUrl: 'data:' + mime + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

/* ---------- run once from the editor ---------- */
/** Creates the VehicleFlags tab if needed and reports what is configured. Writes no flag rows. */
function vehicleFlagsSetup() {
  var t = vfRead_();
  Logger.log('VehicleFlags tab ready: %s rows. VEHICLE_FLAGS_KEY set: %s. VEHICLE_FLAGS_DASH_KEY set: %s. Photo folder set: %s.',
    t.rows.length, !!vfProp_('VEHICLE_FLAGS_KEY'), !!vfProp_('VEHICLE_FLAGS_DASH_KEY'), !!vfProp_('VEHICLE_FLAGS_PHOTO_FOLDER_ID'));
}
