/* =====================================================================
 * BRDZ Operations Center · Fleet → Vehicle Flags   (server side)   v2.1.0
 *
 * v2.1.0 (12/12/2026, Clifford): In Review has an automatic review due time, flaggedAt + 72h, which nobody enters or edits.
 * Saving as In Review needs no name and no date (a date sent for In Review is ignored and cleared); In Review is overdue only when
 * more than 72h have passed since the flag was posted. The first time a name and a date are needed is when the flag moves to In Progress.
 *
 * v2.0.0 (12/12/2026): statuses are In Review / In Progress / Resolved / Dismissed ("New" is gone: a flag from Discord starts In Review;
 * old rows that say New read as In Review). Every In Review / In Progress update needs an ETA date (EtaDate). Notes are an append-only history
 * (NotesHistory, a JSON array of {at, by, status, eta, note}); nothing in it is ever edited or deleted. Two columns, EtaDate and NotesHistory,
 * are added to an existing VehicleFlags tab on first read, without moving any existing row or column.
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
 *   vehicleFlagsCount   {key}                  -> {ok, counts:{DII4:{open,inReview,inProgress,overdue,groundable,new}, DII5:{...}}}   (tile badge; new = inReview, kept for the v1 page)
 *   vehicleFlagUpdate   {key, id, status?, handledBy, etaDate, note?}   status In Review|In Progress|Resolved|Dismissed (default: unchanged);
 *                        handledBy is required for In Progress / Resolved / Dismissed (optional for In Review); etaDate (YYYY-MM-DD) is required for
 *                        In Progress and ignored/cleared for In Review, Resolved and Dismissed; note (optional) and the change are APPENDED to the notes history.
 *   vehicleFlagPhoto    {key, fileId, size:'thumb'|'full'} -> {ok, name, mime, dataUrl}
 * Only the VehicleFlags tab is written (and Drive photos, if the folder is set). Nothing else in the project is touched.
 * ===================================================================== */

var VF_VERSION = '2.1.0';
var VF_DATA_ID = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY';   // BRDZ Ops Center Data (same book as the Van tool's VT_DATA_ID)
var VF_TAB = 'VehicleFlags';
var VF_TZ = 'America/Detroit';
var VF_STATUSES = ['In Review', 'In Progress', 'Resolved', 'Dismissed'];
var VF_OPEN_STATUSES = ['In Review', 'In Progress'];
var VF_OVERDUE_REVIEW_MS = 72 * 3600 * 1000;      // In Review for more than 72 hours without moving to In Progress = overdue (Clifford 12/12/2026)
var VF_STATIONS = ['DII4', 'DII5'];
var VF_GROUNDABLE = ['Yes', 'No', 'Not sure'];
var VF_ISSUE_TYPES = ['Mechanical', 'Brakes', 'Tires or wheels', 'Warning light', 'Body damage or accident', 'Lights or mirrors',
  'Fluids or leak', 'Interior or cleanliness', 'Missing equipment', 'Other'];
var VF_HEADERS = ['Flag ID', 'Flagged At', 'Station', 'Vehicle', 'Issue Type', 'Groundable', 'Status', 'Handled By', 'Resolution Notes',
  'Reviewed At', 'Flagger', 'Message Author', 'Message Text', 'Message Link', 'Context', 'Note', 'Photos', 'Photo Files', 'EtaDate', 'NotesHistory'];
var VF_LONG = { 'Message Text': 45000, 'Note': 45000, 'Photos': 20000, 'Photo Files': 20000, 'Resolution Notes': 4000, 'NotesHistory': 49000 };
var VF_NOTES_MAX_CHARS = 48000, VF_NOTE_MAX = 2000;   // a history that would not fit in one cell is refused, never truncated
var VF_LIST_OTHER_MAX = 300;       // closed flags (Resolved/Dismissed) returned per list, newest first; In Review / In Progress are always all returned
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

/** Statuses are the four VF_STATUSES. The old "New" (and an empty or unknown cell) reads as In Review. */
function vfStatus_(s) { s = String(s == null ? '' : s).trim(); return VF_STATUSES.indexOf(s) >= 0 ? s : 'In Review'; }
function vfIsOpen_(s) { return VF_OPEN_STATUSES.indexOf(vfStatus_(s)) >= 0; }
function vfEta_(r) { var m = String(r.EtaDate || '').match(/^(\d{4}-\d{2}-\d{2})/); return m ? m[1] : ''; }   // a date-formatted cell comes back as a datetime: keep the day
function vfValidDate_(s) {
  var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return false;
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
function vfNowMs_() { return new Date().getTime(); }
/** US Eastern (America/Detroit) helpers in plain JS, so the Apps Script and the page agree. DST: 2nd Sunday of March 07:00 UTC to 1st Sunday of November 06:00 UTC. */
function vfIsDst_(utcMs) {
  var y = new Date(utcMs).getUTCFullYear();
  var sun = function (month, n) { var first = new Date(Date.UTC(y, month, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + (n - 1) * 7; };
  return utcMs >= Date.UTC(y, 2, sun(2, 2), 7) && utcMs < Date.UTC(y, 10, sun(10, 1), 6);
}
/** Flag time as the Worker writes it ("MM/DD/YYYY HH:mm", Detroit wall clock; or "YYYY-MM-DDTHH:mm" from a date cell) -> epoch ms. NaN if unreadable. */
function vfDetroitMs_(s) {
  var m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/), y, mo, d, h, mi;
  if (m) { mo = +m[1]; d = +m[2]; y = +m[3]; h = +(m[4] || 0); mi = +(m[5] || 0); }
  else { m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/); if (!m) return NaN; y = +m[1]; mo = +m[2]; d = +m[3]; h = +(m[4] || 0); mi = +(m[5] || 0); }
  var wall = Date.UTC(y, mo - 1, d, h, mi);
  return wall + (vfIsDst_(wall + 4 * 3600000) ? 4 : 5) * 3600000;
}
function vfTodayDetroit_(nowMs) { return new Date(nowMs - (vfIsDst_(nowMs) ? 4 : 5) * 3600000).toISOString().slice(0, 10); }
/** Overdue per Clifford: In Review for more than 72h since it was flagged, OR a set ETA date that has passed (In Review or In Progress). Resolved/Dismissed never. */
function vfOverdue_(r, nowMs) {
  var st = vfStatus_(r.Status); if (VF_OPEN_STATUSES.indexOf(st) < 0) return false;
  if (st === 'In Progress') { var eta = vfEta_(r); if (eta && vfTodayDetroit_(nowMs) > eta) return true; }
  if (st === 'In Review') {   // v2.1: In Review is overdue only by the 72h rule (the review due time is always flaggedAt + 72h); an old v2 "Review by" date is ignored
    var t = vfDetroitMs_(r['Flagged At']); if (!isNaN(t) && nowMs - t > VF_OVERDUE_REVIEW_MS) return true; }
  return false;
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
    SpreadsheetApp.newDataValidation().requireValueInList(VF_STATUSES, true).setAllowInvalid(true).build());
  sh.setColumnWidth(VF_HEADERS.indexOf('Message Text') + 1, 380);
  sh.setColumnWidth(VF_HEADERS.indexOf('Resolution Notes') + 1, 260);
  sh.setColumnWidth(VF_HEADERS.indexOf('NotesHistory') + 1, 380);
  return sh;
}
/** Reads the tab by header name (so a re-ordered or extended tab keeps working). Missing known headers are appended. */
function vfRead_() {
  var sh = vfTab_(), lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), 1);
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var missing = VF_HEADERS.filter(function (h) { return head.indexOf(h) < 0; });
  if (missing.length) {      // an older VehicleFlags tab (v1): add the new headers at the far right; existing rows and columns do not move
    var need = head.length + missing.length;
    if (sh.getMaxColumns() < need) sh.insertColumnsAfter(sh.getMaxColumns(), need - sh.getMaxColumns());
    sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold').setBackground('#f1f3f4');
    sh.getRange(1, head.length + 1, sh.getMaxRows(), missing.length).setNumberFormat('@');
    head = head.concat(missing);
  }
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
    Status: 'In Review',                       // every flag from Discord starts In Review (whatever status the caller sent)
    'Handled By': f.handledBy || '', 'Resolution Notes': f.resolutionNotes || '', 'Reviewed At': '',
    Flagger: f.flagger || '', 'Message Author': f.messageAuthor || '', 'Message Text': f.messageText || '',
    'Message Link': f.messageLink || '', Context: f.context || '', Note: f.note || '', Photos: atts.join('\n'), 'Photo Files': '', EtaDate: '', NotesHistory: ''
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
/** The append-only notes history of a row: parsed NotesHistory; for a v1 row with only a Resolution Notes text, that text is shown as the first (legacy) entry. */
function vfNotes_(r) {
  var arr = []; try { arr = JSON.parse(r.NotesHistory || '[]'); } catch (e) { arr = []; }
  if (!Array.isArray(arr)) arr = [];
  arr = arr.filter(function (n) { return n && typeof n === 'object'; }).map(function (n) {
    return { at: String(n.at || ''), by: String(n.by || ''), status: String(n.status || ''), eta: String(n.eta || ''), note: String(n.note || ''), legacy: n.legacy ? true : undefined };
  });
  var legacy = String(r['Resolution Notes'] || '').trim();
  if (!arr.length && legacy) arr = [{ at: String(r['Reviewed At'] || ''), by: String(r['Handled By'] || ''), status: vfStatus_(r.Status), eta: '', note: legacy, legacy: true }];
  return arr;
}
function vfPublic_(r) {
  var files = []; try { files = JSON.parse(r['Photo Files'] || '[]'); } catch (e) {}
  var urls = String(r.Photos || '').split('\n').filter(Boolean);
  var photos = urls.map(function (u) { var f = files.filter(function (x) { return x.src === u; })[0]; return { url: u, fileId: f ? f.id : '', name: f ? f.name : '' }; });
  var text = String(r['Message Text'] || '');
  return {
    flagId: r['Flag ID'], flaggedAt: r['Flagged At'], station: r.Station, vehicle: r.Vehicle, issueType: r['Issue Type'], groundable: r.Groundable,
    status: vfStatus_(r.Status), etaDate: vfEta_(r), notesHistory: vfNotes_(r),
    handledBy: r['Handled By'], resolutionNotes: r['Resolution Notes'], reviewedAt: r['Reviewed At'],
    flagger: r.Flagger, messageAuthor: r['Message Author'], messageText: text.length > 3000 ? text.slice(0, 3000) + '…' : text,
    messageLink: r['Message Link'], context: r.Context, note: r.Note, photos: photos
  };
}
function vfList_(body) {
  var st = String(body.station || '').toUpperCase(); if (VF_STATIONS.indexOf(st) < 0) st = '';
  var rows = vfRead_().rows.filter(function (r) { return r['Flag ID'] && (!st || r.Station === st); });
  var open = [], closed = [];
  rows.forEach(function (r) { (vfIsOpen_(r.Status) ? open : closed).push(r); });
  var newest = function (a, b) { return vfSortKey_(b['Flagged At']).localeCompare(vfSortKey_(a['Flagged At'])); };
  open.sort(newest); closed.sort(newest);
  return { ok: true, station: st, flags: open.concat(closed.slice(0, VF_LIST_OTHER_MAX)).map(vfPublic_), closedTotal: closed.length,
    statuses: VF_STATUSES, issueTypes: VF_ISSUE_TYPES, now: vfNow_(), nowMs: vfNowMs_(), overdueReviewHours: 72 };
}
function vfSortKey_(s) {     // "12/10/2026 05:58" (Worker) or "2026-12-10T05:58:00" (Date cell fallback) -> sortable text
  s = String(s || ''); var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (m) return m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) + 'T' + ('0' + (m[4] || '0')).slice(-2) + ':' + (m[5] || '00');
  return s;
}
function vfCount_(body) {
  var blank = function () { return { open: 0, inReview: 0, inProgress: 0, overdue: 0, groundable: 0, 'new': 0 }; };
  var counts = { DII4: blank(), DII5: blank() }, now = vfNowMs_();
  vfRead_().rows.forEach(function (r) {
    var c = counts[r.Station]; if (!c || !r['Flag ID']) return;
    var s = vfStatus_(r.Status); if (VF_OPEN_STATUSES.indexOf(s) < 0) return;
    c.open++; if (s === 'In Review') { c.inReview++; c['new']++; } else c.inProgress++;   // "new" = inReview, an alias kept for the v1 page
    if (r.Groundable === 'Yes') c.groundable++;
    if (vfOverdue_(r, now)) c.overdue++;
  });
  return { ok: true, counts: counts };
}
/** Append one entry to the flag's permanent history and update its current status / ETA / handler. Nothing already in NotesHistory is changed or removed. */
function vfUpdate_(body) {
  var id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'Missing flag id.' };
  if (body.status != null && VF_STATUSES.indexOf(body.status) < 0) return { ok: false, error: 'Unknown status' };
  var t = vfRead_(), r = t.rows.filter(function (x) { return x['Flag ID'] === id; })[0];
  if (!r) return { ok: false, error: 'Not found' };
  var clean = function (v, n) { return String(v == null ? '' : v).replace(/[\r\n\t]/g, ' ').trim().slice(0, n); };
  var status = body.status != null ? body.status : vfStatus_(r.Status);
  var by = clean(body.handledBy, 80);
  // v2.1 (Clifford 12/12): In Review has an automatic due time (opened + 72h) and needs no name and no date. A name is required for In Progress / Resolved / Dismissed.
  if (status !== 'In Review' && !by) return { ok: false, error: 'Enter your name (Handled by) so the note shows who made the change.' };
  var eta = '';
  if (status === 'In Progress') {
    eta = String(body.etaDate == null ? '' : body.etaDate).trim();
    if (!eta) return { ok: false, error: 'Enter a Fix ETA date (YYYY-MM-DD) for In Progress.' };
    if (!vfValidDate_(eta)) return { ok: false, error: 'The Fix ETA date must be a real date like 2026-12-15.' };
  }
  var note = String(body.note == null ? '' : body.note).replace(/\r\n?/g, '\n').trim().slice(0, VF_NOTE_MAX);
  if (status === 'In Review' && !by && !note && vfStatus_(r.Status) === 'In Review') return { ok: true, flag: vfPublic_(r), unchanged: true };   // nothing to record: no history entry, nothing written
  var history = vfNotes_(r);    // includes a v1 row's old Resolution Notes as its first entry, so that text is kept
  history.push({ at: new Date().toISOString(), by: by, status: status, eta: eta, note: note });
  var json = JSON.stringify(history);
  if (json.length > VF_NOTES_MAX_CHARS) return { ok: false, error: 'This flag\'s notes history is full. Nothing was saved; ask the Fleet Manager to start a new flag.' };
  r.Status = status; if (by) r['Handled By'] = by;   // a nameless In Review note does not erase who last handled it
  r.EtaDate = eta;   // eta is '' for In Review / Resolved / Dismissed, which also drops an old v2 "Review by" date
  r.NotesHistory = json; r['Reviewed At'] = vfNow_();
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
  var t = vfRead_();      // also adds the EtaDate and NotesHistory columns to an older tab, without moving anything
  // v2: the Status column no longer has "New". Old "New" rows (and the sheet's drop-down list) become In Review. Only the Status cells are written.
  var sc = t.head.indexOf('Status') + 1, moved = 0;
  if (sc > 0 && t.rows.length) {
    var rg = t.sheet.getRange(2, sc, t.rows.length, 1), vals = rg.getValues();
    vals.forEach(function (v, i) { var st = String(v[0] == null ? '' : v[0]).trim(); if (st && VF_STATUSES.indexOf(st) < 0) { vals[i][0] = 'In Review'; moved++; } });
    if (moved) rg.setValues(vals);
  }
  if (sc > 0) t.sheet.getRange(2, sc, Math.max(t.sheet.getMaxRows() - 1, 1), 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(VF_STATUSES, true).setAllowInvalid(true).build());
  Logger.log('Status "New" -> "In Review" on %s row(s).', moved);
  Logger.log('VehicleFlags tab ready: %s rows. VEHICLE_FLAGS_KEY set: %s. VEHICLE_FLAGS_DASH_KEY set: %s. Photo folder set: %s.',
    t.rows.length, !!vfProp_('VEHICLE_FLAGS_KEY'), !!vfProp_('VEHICLE_FLAGS_DASH_KEY'), !!vfProp_('VEHICLE_FLAGS_PHOTO_FOLDER_ID'));
}
