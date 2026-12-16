/**
 * BRDZ HR Tools Data — "DiscordFlags" tab handler.
 * Merge into the Apps Script project bound to the sheet "BRDZ HR Tools Data".
 *
 * If your project already has a doPost(e), do NOT keep two. Add the branch from "MERGE NOTE" below to
 * the existing one and keep the other functions in this file as-is.
 *
 * Setup:
 *  1. Project Settings (gear) -> Script properties -> Add: DISCORD_FLAGS_KEY = <long random value>.
 *     The same value goes into the Worker as the secret SHEET_SHARED_KEY. Nothing is hardcoded here.
 *  2. Deploy -> New deployment (or Manage deployments -> pencil -> New version) -> Web app,
 *     Execute as: Me, Who has access: Anyone. The key is what keeps others out.
 *
 * MERGE NOTE — if doPost already exists, add this at its top:
 *     var body = JSON.parse(e.postData.contents);
 *     if (body.action === 'appendDiscordFlag') return handleDiscordFlag_(body);
 */

var FLAGS_TAB = 'DiscordFlags';
var FLAGS_HEADERS = [
  'Flag ID', 'Flagged At', 'Flagger', 'Message Author', 'Message Text', 'Message Link',
  'Context', 'Reason', 'Note', 'Status', 'Reviewer', 'Review Notes'
];
var FLAG_STATUSES = ['New', 'In Review', 'Resolved', 'Dismissed'];

// Stand-alone doPost. Delete this function if you merge into an existing doPost.
function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return flagsOut_({ ok: false, error: 'bad json' });
  }
  if (body.action === 'appendDiscordFlag') return handleDiscordFlag_(body);
  return flagsOut_({ ok: false, error: 'unknown action' });
}

function handleDiscordFlag_(body) {
  var expected = PropertiesService.getScriptProperties().getProperty('DISCORD_FLAGS_KEY');
  if (!expected || body.key !== expected) return flagsOut_({ ok: false, error: 'forbidden' });

  var f = body.flag || {};
  if (!f.flagId) return flagsOut_({ ok: false, error: 'missing flagId' });

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = flagsSheet_();

    // Idempotent: a repeated flagId (retry) is acknowledged but not added twice.
    var last = sh.getLastRow();
    if (last >= 2) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (ids[i][0] === f.flagId) return flagsOut_({ ok: true, flagId: f.flagId, duplicate: true, row: i + 2 });
      }
    }

    var status = FLAG_STATUSES.indexOf(f.status) === -1 ? 'New' : f.status;
    var row = [
      f.flagId, f.flaggedAt, f.flagger, f.messageAuthor, cap_(f.messageText), f.messageLink,
      f.context, f.reason, cap_(f.note), status, f.reviewer || '', f.reviewNotes || ''
    ].map(flagSafe_);
    sh.appendRow(row);
    return flagsOut_({ ok: true, flagId: f.flagId, row: sh.getLastRow() });
  } finally {
    lock.releaseLock();
  }
}

// Gets the tab, creating it (headers, status dropdown, colors) the first time.
function flagsSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(FLAGS_TAB);
  if (sh) return sh;
  sh = ss.insertSheet(FLAGS_TAB);
  sh.getRange(1, 1, 1, FLAGS_HEADERS.length).setValues([FLAGS_HEADERS]).setFontWeight('bold').setBackground('#f1f3f4');
  sh.setFrozenRows(1);
  var statusCol = FLAGS_HEADERS.indexOf('Status') + 1;
  sh.getRange(2, statusCol, sh.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(FLAG_STATUSES, true).setAllowInvalid(false).build()
  );
  sh.setColumnWidth(5, 380);
  sh.setColumnWidth(9, 260);
  sh.setColumnWidth(12, 260);
  return sh;
}

// Stops text like "=IMPORTXML(...)" being treated as a formula.
function flagSafe_(v) {
  var s = v == null ? '' : String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// Sheet cells hold at most 50,000 characters.
function cap_(v) {
  var s = v == null ? '' : String(v);
  return s.length > 45000 ? s.slice(0, 45000) + '…' : s;
}

function flagsOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
