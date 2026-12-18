/* =====================================================================
 * BRDZ HR Tools · Code.gs   (its own Apps Script project: "BRDZ HR Tools")
 * Web app behind the Ops Center → Human Resources tools (Shift Swaps, Attendance Write Ups, HR Flags, Termination Rationale).
 * Sam approves in the dashboard; the robot only carries out what she approved.
 *
 * Script properties (Project Settings → Script properties):
 *   DATA_SHEET_ID   id of the private "BRDZ HR Tools Data" sheet (required)
 *   PIN             HR PIN, 4–12 digits (required; checked here only, never in the page)
 *   ROBOT_KEY       long random string for the robot collector/executor jobs (required for robot actions)
 *   WRITEUP_LOG_ID  optional; BRDZ Writeup Log (read-only here) for "older history". Default below.
 *   DISCORD_FLAGS_KEY  long random string for the Discord "Flag for HR" Cloudflare Worker (body.key; Worker secret SHEET_SHARED_KEY)
 *
 * Every request is POST with a text/plain JSON body {action, token? | robotKey?, …} (no CORS preflight).
 * GET only answers a health check.
 *
 * 1.2.0 (Clifford, Dec 8 2026): Shift Swaps is NOT behind the HR PIN. list/decide with queue 'swaps' work without a session;
 * swap decisions carry the reviewer's name in body.who (typed in the swaps view) and the server refuses a swap decision
 * without a name. Write-Ups and Discord Flags dashboard actions still need a valid PIN session. Robot and Discord Worker
 * auth are unchanged. No new Script Property.
 *
 * 1.2.1 (Clifford, Dec 8 2026): date fix. The data spreadsheet's time zone is Etc/GMT (UTC) while this script runs in
 * America/New_York, and Sheets had turned the written "yyyy-MM-dd" / "yyyy-MM-ddTHH:mm:ss" strings into real date cells.
 * getValues() returns such cells as Date objects at the SHEET's wall clock, but hrCell_ formatted them in Eastern, so
 * Swap Date 2026-12-11 came back as "2026-12-10T19:00:00" and timestamps came back 5 h early. Now:
 *   - reads format Date cells in the spreadsheet's own time zone (getSpreadsheetTimeZone), so the text matches the cell;
 *   - every row the script writes is set to plain-text format ('@') first, so date-looking strings stay text.
 * appsscript.json is unchanged (its timeZone stays America/New_York; "now" stamps are still Eastern).
 *
 * 1.3.0 (Clifford, Dec 10 2026): Termination Rationale. HR (PIN session) picks a driver (fuzzy match against the Drivers tab),
 * ticks reasons (Safety / Quality / Pace / Reliability), gives a requester email and an optional note, and queues a request in
 * TermRequests. The robot (ROBOT_KEY, Job E) builds the evidence PDF, uploads it here (robotTermUpload): the file goes into a
 * PRIVATE Drive folder owned by the deploying account (never shared by this script), the requester is emailed the PDF as an
 * attachment (MailApp), and the request becomes Ready. HR downloads it from the page through the PIN session (termDownload),
 * so nobody needs Drive access. New Script Properties (all optional):
 *   TERM_FOLDER_ID     Drive folder for the PDFs; created on first upload ("BRDZ HR – Termination Rationale (private)") and saved here
 *   TERM_WEBHOOK_URL   if set, termCreate POSTs {event,requestId,station} so the robot starts right away (failures are ignored)
 *   TERM_WEBHOOK_SECRET optional; sent as 'Authorization: Bearer <secret>' with that POST
 * New OAuth scopes in appsscript.json: drive, script.send_mail, script.external_request (re-authorise once on redeploy).
 *
 * 1.4.0 (Clifford, Dec 12 2026): Shift Swaps upgrade. No new OAuth scope (UrlFetchApp already in 1.3.0).
 *   triggerSwapScan (open, no PIN, like the rest of Shift Swaps): the big "Check Discord for new swaps" button. 180 s cooldown
 *     (Script Property LAST_SWAP_SCAN_TRIGGER_MS), sets SWAP_SCAN_STATE=running and POSTs {event:'swap_scan_requested',
 *     triggeredBy, triggeredAt} to SWAP_SCAN_WEBHOOK_URL (Bearer SWAP_SCAN_WEBHOOK_SECRET). Job A scans DII4 AND DII5.
 *   reportSwapScan (ROBOT_KEY): Job A always reports back; saved in SWAP_SCAN_LAST_RESULT, state -> idle | error.
 *   list (queue 'swaps') now also returns scanStatus.
 *   decide (swaps): after an Approved / Denied decision is saved, POSTs {event:'swap_decided', swapId, station, decision, note}
 *     to SWAP_DECIDE_WEBHOOK_URL (Bearer SWAP_DECIDE_WEBHOOK_SECRET) so Job B runs right away. Fail-soft: the decision is always saved.
 *     Approving an item the robot recommended DENY for is recorded as Override = Yes (Sam may override; hard blocks still refused).
 *   robotList (swaps, no statuses given): unexecuted Approved AND not-yet-posted Denied items, so Job B notifies drivers for both.
 *   SwapQueue gets optional columns at the far right (added automatically): Week Strip JSON, Giver Discord ID, Receiver Discord ID,
 *     Override, Decide Webhook Result. Older rows without them still work.
 *   Hard Stop: true / "true" / "TRUE" all count (hrBool_). When a row has checks, only checks with severity 'block' count, so rows
 *     written before 1.4.0 whose only block was week_40h (now an overrideable deny) can be approved.
 *   New Script Properties (all optional until the routines exist): SWAP_SCAN_WEBHOOK_URL, SWAP_SCAN_WEBHOOK_SECRET,
 *     SWAP_DECIDE_WEBHOOK_URL, SWAP_DECIDE_WEBHOOK_SECRET. Internal (written by the script): LAST_SWAP_SCAN_TRIGGER_MS,
 *     SWAP_SCAN_STATE, SWAP_SCAN_STARTED_AT, SWAP_SCAN_LAST_RESULT.
 *
 * 1.5.0 (Clifford, Dec 12 2026): Write-Ups "Unsigned" tab + text-the-driver button. No new OAuth scope.
 *   New tab UnsignedWriteups (auto-created): 9mo write-ups sent to the driver but not signed yet, kept in sync by the robot.
 *   list (queue 'writeups') also returns unsigned:[{id, station, driver, violation, level, incidentDate, sentAt, daysUnsigned,
 *     textCount, lastTextedAt, textStatus, textQueued, textError, textMessage, textQueuedAt}] for the requested station (oldest first).
 *   queueWriteupText (PIN session): {id, station, driver, message} -> saves the (editable) message on the row as Pending Text Status
 *     'Queued', then POSTs {event:'writeup_text_requested', id, station, driver, triggeredAt} to WRITEUP_TEXT_WEBHOOK_URL
 *     (Bearer WRITEUP_TEXT_WEBHOOK_SECRET) so BRDZ Robot sends it right away. Fail-soft: the text stays Queued if the hook fails
 *     (the Monday/Thursday robot run sends queued texts too). Returns {ok, id, textStatus:'Queued', webhookTriggered}.
 *   robotSyncUnsigned (ROBOT_KEY): {station, items:[{id, driver, violation, level, incidentDate, sentAt, ...}]} mirrors the current
 *     unsigned list of that station (adds / updates / removes signed ones); Text Count, Last Texted At and a Queued text are kept.
 *   robotListUnsigned (ROBOT_KEY): {station?, textStatuses?:['Queued','Error','']} -> {ok, items}
 *   robotMarkWriteupText (ROBOT_KEY): {id, status:'Sent'|'Error', sentAt?, error?}
 *   New Script Properties: WRITEUP_TEXT_WEBHOOK_URL, WRITEUP_TEXT_WEBHOOK_SECRET (optional; editor helper hrSetWriteupTextWebhookUrl).
 *
 * 1.6.0 (Clifford, Dec 12 2026): "Discord Flags" is now "HR Flags" (internals unchanged: tab DiscordFlags, queue 'flags', actions
 *   appendDiscordFlag / reviewFlag, route #/hr/discord-flags). No new OAuth scope, no new Script Property.
 *   Statuses: New, Reviewing, Investigating, Resolved. A legacy 'In Review' row reads (and is accepted as input) as Reviewing; a legacy
 *     'Dismissed' row reads as Resolved (it keeps its data); 'Dismissed' is rejected as an input status ('Unknown status').
 *   Overdue (computed here, returned on every flag as overdue / overdueReason / ageHours / limitHours / statusSince / clockBasis):
 *     New          > 72 h since it was flagged (Status Changed At, else Flagged At)
 *     Reviewing    > 48 h since the last response/update (latest of Status Changed At, Reviewed At, last notes-history entry; else Flagged At)
 *     Investigating > 7 days (168 h) since it entered Investigating (Status Changed At, else Reviewed At, else Flagged At). Notes do NOT reset this clock.
 *     Resolved     never overdue.   Exactly at the limit is not yet overdue.
 *   Review notes use the SAME method as Fleet Vehicle Flags (VehicleFlags.gs v2): column NotesHistory = JSON array [{at, by, status, note}]
 *     (at = ISO UTC). Every save that changes the status or adds a note APPENDS one entry; nothing in it is ever edited or deleted; a save that
 *     would overflow the cell is refused, never truncated. The old 'Review Notes' text of a pre-1.6.0 row is shown as the first ("Earlier note")
 *     entry and is copied into NotesHistory on that flag's first 1.6.0 save (the old column is no longer written). A save also sets
 *     Reviewed At = now (the "last response" time that restarts a Reviewing flag's 48 h clock). A save with no note and no status change records nothing.
 *   New DiscordFlags columns (appended at the far right automatically): Status Changed At, NotesHistory.
 *   reviewFlag { id, status?, reviewer?, reviewNotes? }: reviewNotes is now the NEW note to append (not a replacement of the old text).
 *   list (queue 'flags') returns flagStatuses, nowMs, flagLimitHours {New:72, Reviewing:48, Investigating:168}, overdueCount, and per flag notesHistory.
 *
 * 1.6.2 (Clifford, Dec 14 2026): Unsigned tab "Dismiss" button. No new OAuth scope, no new Script Property. Backward compatible
 *   (older blocks keep working; the extra fields are ignored by them).
 *   UnsignedWriteups gets 5 columns (appended at the far right automatically): Dismiss Status, Dismissed By, Dismissed At, Dismiss Note,
 *     Dismiss Processed At. Dismiss Status is '' (not dismissed) | 'Dismissed' (waiting for the next batch) | 'Processing' (BRDZ Robot has
 *     claimed it and is deleting it in 9mo; Undo is refused) | 'Deleted' (gone from 9mo; hidden on the page) | 'Failed' (see Dismiss Note).
 *   dismissUnsigned (PIN session): {id, station?, by?} -> status 'Dismissed', Dismissed By = by (the name typed in the confirm, else the
 *     session name), Dismissed At = now. Idempotent. Refused for Processing / Deleted rows. A Failed row can be dismissed again.
 *   undoDismissUnsigned (PIN session): {id} -> back to '' (clears By / At / Note). Allowed for Dismissed and Failed only.
 *   list (writeups) unsigned[] now also carries dismissStatus, dismissedBy, dismissedAt, dismissNote, dismissProcessedAt, dismissed (true for
 *     Dismissed / Processing). Deleted rows are never listed.
 *   queueWriteupText is refused for a dismissed (Dismissed / Processing) write-up.
 *   robotSyncUnsigned (the Mon/Thu collector mirror) RESPECTS dismissals: it never touches the dismiss columns, never removes a Dismissed or
 *     Processing row even when 9mo no longer lists it (the batch settles it), never re-shows a Deleted row (and drops it once 9mo stops listing it),
 *     and never resets a Failed row's note while 9mo still lists it. Rows with no dismissal behave exactly as in 1.5.0.
 *   robotListDismissals (ROBOT_KEY): {station?, statuses?:['Dismissed','Processing']} -> {ok, items:[{id, station, driver, violation, level,
 *     incidentDate, sentAt, dismissStatus, dismissedBy, dismissedAt, dismissNote}]} (oldest dismissal first).
 *   robotMarkDismissal (ROBOT_KEY): {id, status:'Processing'|'Deleted'|'Failed', note?, processedAt?} -> {ok, id, item}. Dismissed -> Processing |
 *     Deleted | Failed; Processing -> Deleted | Failed (Processing -> Processing is a no-op); Failed -> Deleted | Failed. Failed needs a note.
 * ===================================================================== */

var HR_VERSION = '1.7.0';
var HR_SWAP_SCAN_COOLDOWN_S = 180;    // 1.4.0: 3-minute cooldown on the "Check Discord for new swaps" button
var HR_SWAP_SCAN_STALE_S = 900;       // a "running" scan with no report after 15 min is shown as an error
var HR_SWAP_SOFT_DENY = ['week_40h', 'pay_period'];   // 1.4.0: recommend-deny checks Sam may override (never hard stops)
var HR_WRITEUP_LOG_DEFAULT = '1sHVU6BeBSP3O38AaB7DdhizCMkWVCEQAibGPJfRSCy8';   // BRDZ Writeup Log: READ ONLY from here
var HR_SESSION_SECONDS = 21600;    // 6 h (CacheService max), sliding
var HR_PIN_MAX_FAILS = 8;          // per 15 minutes, across all callers
var HR_TZ = 'America/New_York';
var HR_HISTORY_DAYS = 60;

var HR_TABS = {
  SwapQueue: ['Item ID', 'Station', 'Type', 'Swap Date', 'Trade Date', 'Giver', 'Receiver', 'Shift', 'Request', 'Discord Link',
    'Requested At', 'Accepted At', 'Checks JSON', 'Hard Stop', 'Recommendation', 'Reasons', 'Status', 'Decision', 'Decided By',
    'Decided At', 'Note', 'Executed At', 'Execution Result', 'Discord Posted At', 'Created At', 'Updated At', 'Updated By',
    // 1.4.0 (optional, appended at the far right automatically)
    'Week Strip JSON', 'Giver Discord ID', 'Receiver Discord ID', 'Override', 'Decide Webhook Result'],
  // A–P are the BRDZ Writeup Log columns, same names and meaning, so rows copy straight across.
  WriteupQueue: ['Log ID', 'Station', 'Driver', 'Incident Date', 'Cortex Event', '9mo Violation', '9mo Level', 'Points',
    'Prior Attendance Writeups (9mo)', 'Status', 'Sent to Sam (date)', "Sam's Item #", "Sam's Decision", "Sam's Note",
    'Issued in 9mo (date/time)', 'Notes',
    'Recommendation', 'Final Violation', 'Final Level', 'Decided By', 'Decided At', 'Prior Coaching (6 mo)', 'Repeat Note',
    'Created At', 'Updated At', 'Updated By', 'Copied to Writeup Log'],
  DiscordFlags: ['Flag ID', 'Flagged At', 'Flagger', 'Message Author', 'Message Text', 'Message Link', 'Context', 'Reason',
    'Status', 'Reviewer', 'Review Notes', 'Reviewed At', 'Note',
    'Solvable By Reporter', 'Solved By Reporter', 'Why Not Solved',
    // 1.6.0 HR Flags (appended at the far right automatically)
    'Status Changed At', 'NotesHistory'],
  // 1.5.0 Write-Ups: unsigned 9mo write-ups + driver text reminders
  UnsignedWriteups: ['Unsigned ID', 'Station', 'Driver', 'Violation', 'Level', 'Incident Date', 'Sent in 9mo', 'Source',
    'Text Count', 'Last Texted At', 'Pending Text Message', 'Pending Text Status', 'Pending Text Queued At', 'Pending Text Error',
    'Created At', 'Updated At', 'Updated By',
    // 1.6.2 Dismiss (appended at the far right automatically)
    'Dismiss Status', 'Dismissed By', 'Dismissed At', 'Dismiss Note', 'Dismiss Processed At'],
  Log: ['When', 'Who', 'Action', 'Queue', 'Item ID', 'Details'],
  // 1.3.0 Termination Rationale
  Drivers: ['Driver Key', 'Station', 'Name', 'Status', 'Aliases', 'Transporter ID', 'Source', 'Updated At'],
  TermRequests: ['Request ID', 'Station', 'Driver', 'Driver Key', 'Match Score', 'Reasons', 'Requester Email', 'Requested By', 'Note',
    'Status', 'Status Notes', 'PDF File ID', 'PDF Link', 'PDF Name', 'Emailed At', 'Email Result', 'Webhook Result',
    'Created At', 'Started At', 'Finished At', 'Updated At', 'Updated By',
    'Termination Date', 'Period From', 'Period To']
};
var HR_Q = {   // queue key -> tab, id column, statuses
  swaps: { tab: 'SwapQueue', id: 'Item ID', pending: ['Pending Sam'] },
  writeups: { tab: 'WriteupQueue', id: 'Log ID', pending: ['Pending Sam', 'Held (no reply)', 'Not sent'] },
  flags: { tab: 'DiscordFlags', id: 'Flag ID', pending: ['New', 'Reviewing', 'Investigating'] }
};
var HR_FLAG_STATUSES = ['New', 'Reviewing', 'Investigating', 'Resolved'];   // 1.6.0 (was New / In Review / Resolved / Dismissed)
var HR_FLAG_LIMIT_H = { 'New': 72, 'Reviewing': 48, 'Investigating': 168 };   // hours before a flag is overdue; Resolved never is
var HR_FLAG_NOTES_MAX_CHARS = 48000, HR_FLAG_NOTE_MAX = 2000;                 // a history that would not fit in one cell is refused, never truncated
var HR_LEVELS = ['Verbal Coaching', '1-Point Infraction', '2-Point Infraction', '3-Point Infraction', 'Suspension',
  'Required Improvement Plan', 'Termination Review'];
var HR_VIOLATIONS = ['Early Call-out', 'Late Call-out', 'No-Call-No-Show', 'Walked off Job'];
var HR_POINTS = { 'Verbal Coaching': 0, '1-Point Infraction': 1, '2-Point Infraction': 2, '3-Point Infraction': 3 };

/* ---------- entry points ---------- */
function doGet(e) { return hrOut_({ ok: true, app: 'BRDZ HR Tools', version: HR_VERSION }); }
function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return hrOut_({ ok: false, error: 'Bad request' }); }
  try { return hrOut_(hrHandle_(body)); }
  catch (err) { return hrOut_({ ok: false, error: String((err && err.message) || err) }); }
}
function hrOut_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

var HR_ACTIONS = {
  // action: [auth, handler, needsLock]
  // 'session': needs a valid PIN session token, EXCEPT the Shift Swaps queue (list/decide with queue 'swaps'), which is open (1.2.0).
  login:        ['none',    hrLogin_,       false],
  logout:       ['session', hrLogout_,      false],
  list:         ['session', hrList_,        false],
  decide:       ['session', hrDecide_,      true],
  robotUpsert:  ['robot',   hrRobotUpsert_, true],
  robotList:    ['robot',   hrRobotList_,   false],
  robotMark:    ['robot',   hrRobotMark_,   true],
  reviewFlag:   ['session', hrReviewFlag_,  true],
  appendDiscordFlag: ['flags', hrAppendDiscordFlag_, true],
  // 1.3.0 Termination Rationale (PIN session for HR; robot key for Job E)
  termDrivers:  ['session', hrTermDrivers_,  false],
  termCreate:   ['session', hrTermCreate_,   true],
  termList:     ['session', hrTermList_,     false],
  termDownload: ['session', hrTermDownload_, false],
  robotDriversUpsert: ['robot', hrRobotDriversUpsert_, true],
  robotTermList:      ['robot', hrRobotTermList_,      false],
  robotTermMark:      ['robot', hrRobotTermMark_,      true],
  robotTermUpload:    ['robot', hrRobotTermUpload_,    true],
  // 1.4.0 Shift Swaps: open refresh button (no PIN) + robot report
  triggerSwapScan:    ['open',  hrTriggerSwapScan_,    true],
  reportSwapScan:     ['robot', hrReportSwapScan_,     true],
  // 1.5.0 Write-Ups: Unsigned tab + driver text reminders
  queueWriteupText:   ['session', hrQueueWriteupText_, true],
  robotSyncUnsigned:  ['robot',   hrRobotSyncUnsigned_, true],
  robotListUnsigned:  ['robot',   hrRobotListUnsigned_, false],
  robotMarkWriteupText: ['robot', hrRobotMarkWriteupText_, true],
  // 1.6.2 Write-Ups: Dismiss on the Unsigned tab (deleted from 9mo by the Tue/Fri batch)
  dismissUnsigned:     ['session', hrDismissUnsigned_, true],
  undoDismissUnsigned: ['session', hrUndoDismissUnsigned_, true],
  robotListDismissals: ['robot',   hrRobotListDismissals_, false],
  robotMarkDismissal:  ['robot',   hrRobotMarkDismissal_, true],
  // 1.7.0 Collector polling: what the robot has to do now (read only)
  robotWork:           ['robot',   hrRobotWork_, false]
};
function hrHandle_(body) {
  var spec = HR_ACTIONS[body && body.action];
  if (!spec) return { ok: false, error: 'Unknown action' };
  var who = null;
  if (spec[0] === 'session') {
    who = hrCheckSession_(body.token);
    if (!who && !hrOpenSwap_(body)) return { ok: false, error: 'auth', message: 'Please enter the HR PIN again.' };
  }
  if (spec[0] === 'open') who = hrCleanWho_(body.who) || null;   // 1.4.0: open Shift Swaps action, no PIN
  if (spec[0] === 'flags') { if (!hrKeyEq_(hrProp_('DISCORD_FLAGS_KEY'), body.key)) return { ok: false, error: 'forbidden' }; who = 'Discord Flag for HR'; }
  if (spec[0] === 'robot') { if (!hrCheckRobot_(body.robotKey)) return { ok: false, error: 'auth' }; who = 'BRDZ Robot' + (body.job ? ' (' + String(body.job).slice(0, 30) + ')' : ''); }
  var ctx = { who: who, body: body };
  if (!spec[2]) return spec[1](ctx);
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { return spec[1](ctx); } finally { lock.releaseLock(); }
}

/* ---------- auth (same pattern as BRDZ Onboarding) ---------- */
function hrProp_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function hrLogin_(ctx) {
  var cache = CacheService.getScriptCache(), fails = +(cache.get('hr:pinfails') || 0);
  if (fails >= HR_PIN_MAX_FAILS) return { ok: false, error: 'locked', message: 'Too many wrong PINs. Try again in 15 minutes.' };
  var pin = hrProp_('PIN');
  if (!pin) return { ok: false, error: 'PIN is not set up yet (script property PIN).' };
  var who = String(ctx.body.who || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 40);
  if (!who) return { ok: false, error: 'Enter your name so decisions show who made them.' };
  if (String(ctx.body.pin || '') !== String(pin)) { cache.put('hr:pinfails', String(fails + 1), 900); return { ok: false, error: 'Wrong PIN.' }; }
  var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  cache.put('hr:tok:' + token, JSON.stringify({ who: who }), HR_SESSION_SECONDS);
  hrLog_(who, 'login', '', '', '');
  return { ok: true, token: token, who: who, expiresIn: HR_SESSION_SECONDS };
}
/** 1.2.0: Shift Swaps dashboard actions are open (no PIN). Only list/decide on queue 'swaps'. */
function hrOpenSwap_(body) {
  return (body.action === 'list' || body.action === 'decide') && body.queue === 'swaps';
}
function hrCleanWho_(v) { return String(v == null ? '' : v).replace(/[\r\n\t]/g, ' ').trim().slice(0, 40); }
function hrLogout_(ctx) { CacheService.getScriptCache().remove('hr:tok:' + ctx.body.token); return { ok: true }; }
function hrCheckSession_(token) {
  if (!token || typeof token !== 'string') return null;
  var cache = CacheService.getScriptCache(), raw = cache.get('hr:tok:' + token);
  if (!raw) return null;
  cache.put('hr:tok:' + token, raw, HR_SESSION_SECONDS);
  try { return JSON.parse(raw).who || 'HR'; } catch (e) { return 'HR'; }
}
function hrCheckRobot_(k) {
  return hrKeyEq_(hrProp_('ROBOT_KEY'), k);
}
function hrKeyEq_(s, k) {
  if (!s || !k || typeof k !== 'string' || k.length !== s.length) return false;
  var d = 0; for (var i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ k.charCodeAt(i);
  return d === 0;
}

/* ---------- storage ---------- */
function hrBook_() { var id = hrProp_('DATA_SHEET_ID'); if (!id) throw new Error('DATA_SHEET_ID script property is missing.'); return SpreadsheetApp.openById(id); }
function hrTab_(name) {
  var ss = hrBook_(), sh = ss.getSheetByName(name), head = HR_TABS[name];
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), Math.max(sh.getMaxColumns(), head.length)).setNumberFormat('@');
    sh.getRange(1, 1, 1, head.length).setValues([head]);
  }
  return sh;
}
function hrRead_(name) {
  var sh = hrTab_(name), lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), 1);
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var missing = HR_TABS[name].filter(function (h) { return head.indexOf(h) < 0; });
  if (missing.length) { sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]); head = head.concat(missing); }
  var rows = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, head.length).getValues() : [];
  var tz = hrBookTz_(sh.getParent ? sh.getParent() : null);
  return { sheet: sh, tz: tz, head: head, rows: rows.map(function (r, i) { var o = { _row: i + 2 }; head.forEach(function (h, j) { if (h) o[h] = hrCell_(r[j], tz); }); return o; }) };
}
/** 1.2.1: a date cell read with getValues() is a Date at the spreadsheet's wall clock, so format it in the spreadsheet's
 *  time zone (the data sheet is Etc/GMT), not the script's (America/New_York). Falls back to HR_TZ if unavailable. */
function hrBookTz_(ss) {
  try { var tz = ss && ss.getSpreadsheetTimeZone && ss.getSpreadsheetTimeZone(); if (tz) return String(tz); } catch (e) {}
  return HR_TZ;
}
function hrCell_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    tz = tz || HR_TZ;
    var t = Utilities.formatDate(v, tz, 'HH:mm:ss');
    return Utilities.formatDate(v, tz, t === '00:00:00' ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm:ss");
  }
  return v === null || v === undefined ? '' : String(v);
}
/** Text only; neutralise formula-looking input. */
function hrSafe_(v, max) {
  var s = v === null || v === undefined ? '' : String(v);
  s = s.replace(/\r\n?/g, '\n').slice(0, max || 2000);
  if (/^[=+@]/.test(s) || /^-[^\d\s]/.test(s)) s = "'" + s;
  return s;
}
function hrWriteRow_(t, obj, rowNum) {
  var vals = t.head.map(function (h) { return h in obj ? hrSafe_(obj[h], h === 'NotesHistory' ? 49000 : (h === 'Checks JSON' || h === 'Message Text' || h === 'Note') ? 45000 : 4000) : ''; });
  if (!rowNum) rowNum = t.sheet.getLastRow() + 1;
  var rg = t.sheet.getRange(rowNum, 1, 1, t.head.length);
  rg.setNumberFormat('@');   // 1.2.1: plain text first, so Sheets does not turn "2026-12-11" into a date cell
  rg.setValues([vals]);
  return rowNum;
}
function hrNow_() { return Utilities.formatDate(new Date(), HR_TZ, "yyyy-MM-dd'T'HH:mm:ss"); }
function hrToday_() { return Utilities.formatDate(new Date(), HR_TZ, 'yyyy-MM-dd'); }
function hrLog_(who, action, queue, id, details) {
  try { var t = hrRead_('Log'); hrWriteRow_(t, { When: hrNow_(), Who: who, Action: action, Queue: queue, 'Item ID': id, Details: String(details || '').slice(0, 1000) }); } catch (e) {}
}
function hrPublic_(o) {
  var c = {}; Object.keys(o).forEach(function (k) { if (k !== '_row') c[k] = o[k]; });
  if (c['Checks JSON']) { try { c.checks = JSON.parse(c['Checks JSON']); } catch (e) { c.checks = []; } delete c['Checks JSON']; }
  if ('Week Strip JSON' in c) { if (c['Week Strip JSON']) { try { c.weekStrip = JSON.parse(c['Week Strip JSON']); } catch (e) {} } delete c['Week Strip JSON']; }
  if ('Hard Stop' in c) { c.hardStop = hrSwapHard_(o); c['Hard Stop'] = c.hardStop ? 'TRUE' : 'FALSE'; }
  if (c['Giver Discord ID']) c.giverDiscordId = c['Giver Discord ID'];
  if (c['Receiver Discord ID']) c.receiverDiscordId = c['Receiver Discord ID'];
  return c;
}
/** 1.4.0: true / "true" / "TRUE" / "yes" / 1 -> true. */
function hrBool_(v) {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  if (typeof v === 'number') return v !== 0;
  v = String(v).trim().toLowerCase(); return v === 'true' || v === 'yes' || v === 'y' || v === '1';
}
/** 1.4.0: a swap is a hard stop if a check has severity 'block' (week_40h / pay_period never count: Sam may override those).
 *  Rows without checks fall back to the Hard Stop cell. */
function hrSwapHard_(r) {
  var checks = null;
  if (r && r['Checks JSON']) { try { checks = JSON.parse(r['Checks JSON']); } catch (e) { checks = null; } }
  if (Array.isArray(checks) && checks.length) return checks.some(function (c) { return c && c.severity === 'block' && c.result !== 'pass' && HR_SWAP_SOFT_DENY.indexOf(c.id) < 0; });
  return hrBool_(r && r['Hard Stop']);
}
function hrDiscordId_(v) { v = String(v == null ? '' : v).replace(/[<@!>\s]/g, ''); return /^\d{5,25}$/.test(v) ? v : ''; }
function hrQ_(q) { var Q = HR_Q[q]; if (!Q) throw new Error('Unknown queue'); return Q; }
function hrStation_(s) { s = String(s || '').toUpperCase(); return s === 'DII4' || s === 'DII5' ? s : ''; }

/* ---------- dashboard: list ---------- */
function hrList_(ctx) {
  var q = ctx.body.queue, Q = hrQ_(q), st = hrStation_(ctx.body.station);
  var t = hrRead_(Q.tab), since = Utilities.formatDate(new Date(Date.now() - HR_HISTORY_DAYS * 86400000), HR_TZ, 'yyyy-MM-dd');
  var rows = t.rows.filter(function (r) { return r[Q.id] && (!st || q === 'flags' || r.Station === st); });
  var pending = [], history = [], nowMs = new Date().getTime();
  rows.forEach(function (r) {
    var status = q === 'flags' ? hrFlagStatus_(r.Status) : r.Status;
    var pub = q === 'flags' ? hrFlagPublic_(r, nowMs) : hrPublic_(r);
    if (Q.pending.indexOf(status) >= 0) pending.push(pub);
    else {
      var when = r['Decided At'] || r['Reviewed At'] || r['Updated At'] || r['Created At'] || '';
      if (q === 'flags' || !when || when.slice(0, 10) >= since) history.push(pub);
    }
  });
  var dateKey = q === 'swaps' ? 'Swap Date' : q === 'writeups' ? 'Incident Date' : 'Flagged At';
  pending.sort(function (a, b) { return String(a[dateKey]).localeCompare(String(b[dateKey])); });
  history.sort(function (a, b) { return String(b['Decided At'] || b['Updated At'] || '').localeCompare(String(a['Decided At'] || a['Updated At'] || '')); });
  var out = { ok: true, queue: q, station: st, who: ctx.who, pending: pending, history: history.slice(0, 200), levels: HR_LEVELS, violations: HR_VIOLATIONS, now: hrNow_() };
  if (q === 'writeups') out.unsigned = hrUnsignedList_(st);   // 1.5.0
  if (q === 'writeups' && ctx.body.older) out.older = hrOlderWriteups_(st);
  if (q === 'flags') {
    out.flagStatuses = HR_FLAG_STATUSES; out.reviewers = hrReviewers_(t.rows);
    out.nowMs = nowMs; out.flagLimitHours = HR_FLAG_LIMIT_H;   // 1.6.0
    out.overdueCount = pending.filter(function (f) { return f.overdue; }).length;
  }
  if (q === 'swaps') { out.scanStatus = hrSwapScanStatus_(); out.cooldownSeconds = HR_SWAP_SCAN_COOLDOWN_S; }
  return out;
}
/** Older history straight from the BRDZ Writeup Log (read-only; skipped quietly if this account can't open it). */
function hrOlderWriteups_(st) {
  try {
    var ss = SpreadsheetApp.openById(hrProp_('WRITEUP_LOG_ID') || HR_WRITEUP_LOG_DEFAULT), sh = ss.getSheets ? ss.getSheets()[0] : ss.getSheetByName('Untitled');
    var v = sh.getDataRange().getValues(); if (v.length < 2) return [];
    var head = v[0].map(String), tz = hrBookTz_(ss);
    return v.slice(1).map(function (r) { var o = {}; head.forEach(function (h, j) { o[h] = hrCell_(r[j], tz); }); return o; })
      .filter(function (o) { return o['Log ID'] && (!st || o.Station === st); })
      .sort(function (a, b) { return String(b['Incident Date']).localeCompare(String(a['Incident Date'])); }).slice(0, 150);
  } catch (e) { return { error: 'Writeup Log not readable from this script: ' + String(e.message || e).slice(0, 120) }; }
}

/* ---------- dashboard: decide ----------
 * body: { queue:'swaps'|'writeups', items:[{ id, decision:'approve'|'deny'|'decline'|'hold'|'undo', note?, level?, violation? }] }
 * Decisions can be changed until the robot has executed the item.  */
function hrDecide_(ctx) {
  var q = ctx.body.queue, Q = hrQ_(q); if (q === 'flags') return { ok: false, error: 'Use reviewFlag for Discord flags.' };
  var items = ctx.body.items || (ctx.body.id ? [ctx.body] : []);
  if (!items.length) return { ok: false, error: 'Nothing to decide.' };
  if (q === 'swaps') {   // 1.2.0: no PIN session, so the reviewer's name comes from the swaps view's "Your name" field (body.who).
    var name = hrCleanWho_(ctx.body.who) || ctx.who;   // an older PIN-gated page may still rely on the session name
    if (!name) return { ok: false, error: 'Enter your name (top of the Shift Swaps page) so decisions show who made them.' };
    ctx.who = name;
  }
  var t = hrRead_(Q.tab), results = [], now = hrNow_();
  items.forEach(function (it) {
    var r = t.rows.filter(function (x) { return x[Q.id] === it.id; })[0];
    if (!r) { results.push({ id: it.id, ok: false, error: 'Not found' }); return; }
    var res = q === 'swaps' ? hrDecideSwap_(r, it, ctx.who, now) : hrDecideWriteup_(r, it, ctx.who, now);
    var wake;
    if (res.ok) {
      r['Updated At'] = now; r['Updated By'] = ctx.who; hrWriteRow_(t, r, r._row); hrLog_(ctx.who, 'decide:' + it.decision, q, it.id, (it.note || it.overrideNote || it.decisionNote || '') + (it.level ? ' level=' + it.level : '') + (it.violation ? ' violation=' + it.violation : '') + (r.Override === 'Yes' && q === 'swaps' ? ' (override)' : ''));
      // 1.4.0: wake BRDZ Robot (Job B) right away; fail-soft, the decision is already saved
      if (q === 'swaps' && (r.Status === 'Approved' || r.Status === 'Denied')) {
        wake = hrSwapDecideHook_(r);
        try { r['Decide Webhook Result'] = wake.result; hrWriteRow_(t, r, r._row); } catch (e) {}
      }
    }
    results.push({ id: it.id, ok: res.ok, error: res.error, item: res.ok ? hrPublic_(r) : undefined, wake: wake });
  });
  return { ok: results.every(function (x) { return x.ok; }), results: results, error: results.filter(function (x) { return !x.ok; }).map(function (x) { return x.id + ': ' + x.error; }).join('; ') || undefined };
}
function hrDecideSwap_(r, it, who, now) {
  var d = String(it.decision || '').toLowerCase(), open = ['Pending Sam', 'Approved', 'Denied'];
  if (open.indexOf(r.Status) < 0 || r['Executed At'] || r['Discord Posted At']) return { ok: false, error: 'Already ' + (r.Status || 'closed') + (r['Discord Posted At'] ? ' and posted in Discord' : '') + '; it can no longer be changed here.' };
  var note = it.note != null ? it.note : it.overrideNote != null ? it.overrideNote : it.decisionNote;   // 1.4.0 aliases
  if (d === 'approve') {
    if (hrSwapHard_(r)) return { ok: false, error: "Can't be approved: it breaks a hard limit (" + (r.Reasons || 'see checks') + ')' };
    r.Status = 'Approved'; r.Decision = 'Approved';
    r.Override = /^DENY/i.test(String(r.Recommendation || '')) ? 'Yes' : '';   // 1.4.0: Sam approved against a recommend-deny
  } else if (d === 'deny' || d === 'decline') { r.Status = 'Denied'; r.Decision = 'Denied'; r.Override = ''; }
  else if (d === 'undo') { r.Status = 'Pending Sam'; r.Decision = ''; r['Decided By'] = ''; r['Decided At'] = ''; r.Override = ''; r.Note = note != null ? String(note) : r.Note; return { ok: true }; }
  else return { ok: false, error: 'Unknown decision' };
  r['Decided By'] = who; r['Decided At'] = now; if (note != null) r.Note = String(note).slice(0, 1000);
  return { ok: true };
}
function hrDecideWriteup_(r, it, who, now) {
  var d = String(it.decision || '').toLowerCase(), open = ['Pending Sam', 'Held (no reply)', 'Not sent', 'Approved', 'Declined'];
  if (open.indexOf(r.Status) < 0 || r['Issued in 9mo (date/time)']) return { ok: false, error: 'Already ' + (r.Status || 'closed') + '; it can no longer be changed here.' };
  if (it.level && HR_LEVELS.indexOf(it.level) < 0) return { ok: false, error: 'Unknown level' };
  if (it.violation && HR_VIOLATIONS.indexOf(it.violation) < 0) return { ok: false, error: 'Unknown violation' };
  if (d === 'approve') {
    var viol = it.violation || r['Final Violation'] || r['9mo Violation'], lvl = it.level || r['Final Level'] || r['9mo Level'];
    if (!viol || !lvl) return { ok: false, error: 'Pick a violation and level first (no recommendation for this one).' };
    r.Status = 'Approved'; r["Sam's Decision"] = 'Approved'; r['Final Violation'] = viol; r['Final Level'] = lvl;
  } else if (d === 'decline' || d === 'deny') { r.Status = 'Declined'; r["Sam's Decision"] = 'Declined'; }
  else if (d === 'hold') { r.Status = 'Held (no reply)'; r["Sam's Decision"] = 'Held'; }
  else if (d === 'undo') { r.Status = 'Pending Sam'; r["Sam's Decision"] = ''; r['Decided By'] = ''; r['Decided At'] = ''; r['Final Violation'] = ''; r['Final Level'] = ''; return { ok: true }; }
  else return { ok: false, error: 'Unknown decision' };
  r['Decided By'] = who; r['Decided At'] = now; if (it.note != null) r["Sam's Note"] = String(it.note).slice(0, 1000);
  if (!r['Sent to Sam (date)']) r['Sent to Sam (date)'] = (r['Created At'] || now).slice(0, 10);
  return { ok: true };
}

/* ---------- robot: upsert new pending items ----------
 * body: { robotKey, job, queue, items:[ {column: value, …} | for swaps also checks:[…] ] }
 * New ids are added as 'Pending Sam' (unless the item carries another allowed initial status).
 * Existing undecided items get their facts refreshed; decided/executed items are never overwritten. */
var HR_ROBOT_INITIAL = {
  swaps: ['Pending Sam', 'Handled in channel', 'Withdrawn', 'Expired'],
  writeups: ['Pending Sam', 'Skipped (already in 9mo)', 'Needs Cliff'],
  flags: ['New']
};
var HR_DECISION_COLS = ['Status', 'Decision', 'Decided By', 'Decided At', 'Note', 'Executed At', 'Execution Result', 'Discord Posted At',
  "Sam's Decision", "Sam's Note", 'Final Violation', 'Final Level', 'Issued in 9mo (date/time)', 'Reviewer', 'Review Notes', 'Reviewed At', 'Copied to Writeup Log'];
function hrRobotUpsert_(ctx) {
  var q = ctx.body.queue, Q = hrQ_(q), items = ctx.body.items || [];
  if (!items.length) return { ok: true, added: 0, updated: 0, unchanged: 0 };
  if (items.length > 300) return { ok: false, error: 'Too many items (max 300 per call).' };
  var t = hrRead_(Q.tab), now = hrNow_(), byId = {}, added = 0, updated = 0, unchanged = 0, errors = [];
  t.rows.forEach(function (r) { if (r[Q.id]) byId[r[Q.id]] = r; });
  items.forEach(function (it) {
    var id = String(it[Q.id] || it.id || '').trim();
    if (!id) { errors.push('missing ' + Q.id); return; }
    if (q !== 'flags' && !hrStation_(it.Station)) { errors.push(id + ': Station must be DII4 or DII5'); return; }
    var clean = {}; Object.keys(it).forEach(function (k) { if (t.head.indexOf(k) >= 0 && HR_DECISION_COLS.indexOf(k) < 0) clean[k] = it[k]; });
    if (it.checks) clean['Checks JSON'] = JSON.stringify(it.checks);
    if ('Hard Stop' in it || 'hardStop' in it) clean['Hard Stop'] = hrBool_('Hard Stop' in it ? it['Hard Stop'] : it.hardStop) ? 'TRUE' : 'FALSE';
    if (q === 'swaps') {   // 1.4.0 optional fields
      if (it.weekStrip) clean['Week Strip JSON'] = JSON.stringify(it.weekStrip);
      if (it.giverDiscordId != null) clean['Giver Discord ID'] = hrDiscordId_(it.giverDiscordId);
      if (it.receiverDiscordId != null) clean['Receiver Discord ID'] = hrDiscordId_(it.receiverDiscordId);
      if (clean['Giver Discord ID'] != null) clean['Giver Discord ID'] = hrDiscordId_(clean['Giver Discord ID']);
      if (clean['Receiver Discord ID'] != null) clean['Receiver Discord ID'] = hrDiscordId_(clean['Receiver Discord ID']);
      delete clean.Override; delete clean['Decide Webhook Result'];
    }
    clean[Q.id] = id;
    var ex = byId[id];
    if (!ex) {
      var st = it.Status && HR_ROBOT_INITIAL[q].indexOf(it.Status) >= 0 ? it.Status : HR_ROBOT_INITIAL[q][0];
      var row = Object.assign({}, clean, { Status: st, 'Created At': now, 'Updated At': now, 'Updated By': ctx.who });
      if (q === 'flags') { delete row['Created At']; delete row['Updated At']; delete row['Updated By']; }
      if (it.Notes) row.Notes = it.Notes;
      hrWriteRow_(t, row); byId[id] = row; added++;
    } else if (Q.pending.indexOf(q === 'flags' ? hrFlagStatus_(ex.Status) : ex.Status) >= 0 && !ex['Decided At']) {
      var changed = false;
      Object.keys(clean).forEach(function (k) { if (String(ex[k] || '') !== String(clean[k] || '')) { ex[k] = clean[k]; changed = true; } });
      if (it.Status && it.Status !== ex.Status && HR_ROBOT_INITIAL[q].indexOf(it.Status) >= 0) { ex.Status = it.Status; changed = true; }
      if (changed) { ex['Updated At'] = now; ex['Updated By'] = ctx.who; hrWriteRow_(t, ex, ex._row); updated++; } else unchanged++;
    } else unchanged++;
  });
  if (added || updated) hrLog_(ctx.who, 'robotUpsert', q, '', 'added ' + added + ', updated ' + updated);
  return { ok: !errors.length, added: added, updated: updated, unchanged: unchanged, error: errors.join('; ') || undefined };
}

/* ---------- robot: list (e.g. approved & not executed) ----------
 * body: { robotKey, queue, statuses?:[…], station? }  (default statuses: Approved) */
function hrRobotList_(ctx) {
  var q = ctx.body.queue, Q = hrQ_(q), st = hrStation_(ctx.body.station);
  var explicit = !!(ctx.body.statuses && ctx.body.statuses.length);
  var want = explicit ? ctx.body.statuses : q === 'swaps' ? ['Approved', 'Denied'] : ['Approved'];
  var t = hrRead_(Q.tab), today = hrToday_();
  var items = t.rows.filter(function (r) {
    if (!r[Q.id] || want.indexOf(r.Status) < 0 || (st && q !== 'flags' && r.Station !== st)) return false;
    if (q === 'swaps' && !explicit) {   // 1.4.0 executor input: unexecuted Approved + Denied not yet posted to the drivers
      if (r.Status === 'Approved') return !r['Executed At'];
      if (r.Status === 'Denied') return !r['Discord Posted At'] && String(r['Swap Date'] || '').slice(0, 10) >= today;
    }
    return true;
  }).map(hrPublic_);
  return { ok: true, queue: q, items: items, ids: t.rows.map(function (r) { return r[Q.id]; }).filter(String) };
}

/* ---------- robot: mark an item executed (or not) ----------
 * swaps:    Approved -> Done | Could not make ;  Pending Sam -> Handled in channel | Withdrawn | Expired ; discordPostedAt on Done/Could not make/Denied
 * writeups: Approved -> Issued | Skipped (already in 9mo) | Needs Cliff ; Pending -> Skipped (already in 9mo) ; copiedToLog on any
 * body: { robotKey, queue, id, status?, result?, discordPostedAt?, issuedAt?, notes?, copiedToLog? } */
var HR_MARK = {
  swaps: { 'Approved': ['Done', 'Could not make'], 'Pending Sam': ['Handled in channel', 'Withdrawn', 'Expired'], 'Denied': [] },
  writeups: { 'Approved': ['Issued', 'Skipped (already in 9mo)', 'Needs Cliff'], 'Pending Sam': ['Skipped (already in 9mo)', 'Needs Cliff'], 'Held (no reply)': ['Skipped (already in 9mo)'] }
};
function hrRobotMark_(ctx) {
  var b = ctx.body, q = b.queue, Q = hrQ_(q); if (q === 'flags') return { ok: false, error: 'Not for flags.' };
  var t = hrRead_(Q.tab), r = t.rows.filter(function (x) { return x[Q.id] === b.id; })[0];
  if (!r) return { ok: false, error: 'Not found' };
  var now = hrNow_();
  if (b.status) {
    var allowed = (HR_MARK[q][r.Status] || []);
    if (allowed.indexOf(b.status) < 0) return { ok: false, error: 'Cannot move ' + r.Status + ' -> ' + b.status };
    r.Status = b.status;
    if (q === 'swaps') { r['Executed At'] = b.executedAt || now; if (b.result != null) r['Execution Result'] = String(b.result).slice(0, 2000); }
    else { if (b.status === 'Issued') r['Issued in 9mo (date/time)'] = b.issuedAt || now; if (b.notes != null) r.Notes = String(b.notes).slice(0, 2000); }
  } else if (b.result != null && q === 'swaps') r['Execution Result'] = String(b.result).slice(0, 2000);
  if (b.discordPostedAt && q === 'swaps') r['Discord Posted At'] = b.discordPostedAt;
  if (b.copiedToLog && q === 'writeups') r['Copied to Writeup Log'] = b.copiedToLog === true ? now : String(b.copiedToLog);
  r['Updated At'] = now; r['Updated By'] = ctx.who;
  hrWriteRow_(t, r, r._row);
  hrLog_(ctx.who, 'robotMark', q, b.id, (b.status || '') + ' ' + (b.result || b.notes || ''));
  return { ok: true, item: hrPublic_(r) };
}

/* ---------- editor helpers ---------- */
/** Run once from the editor: creates the tabs/headers in DATA_SHEET_ID (safe to re-run). */
function hrSetup() { Object.keys(HR_TABS).forEach(function (n) { hrRead_(n); }); Logger.log('BRDZ HR Tools sheet ready: ' + Object.keys(HR_TABS).join(', ')); }
/** Read-only self test from the editor. */
function hrSelfTest() {
  var lines = [];
  ['DATA_SHEET_ID', 'PIN', 'ROBOT_KEY', 'DISCORD_FLAGS_KEY'].forEach(function (k) { lines.push(k + (hrProp_(k) ? ' set' : ' MISSING')); });
  ['WRITEUP_TEXT_WEBHOOK_URL', 'WRITEUP_TEXT_WEBHOOK_SECRET', 'TERM_FOLDER_ID', 'TERM_WEBHOOK_URL', 'TERM_WEBHOOK_SECRET', 'SWAP_SCAN_WEBHOOK_URL', 'SWAP_SCAN_WEBHOOK_SECRET', 'SWAP_DECIDE_WEBHOOK_URL', 'SWAP_DECIDE_WEBHOOK_SECRET'].forEach(function (k) { lines.push(k + (hrProp_(k) ? ' set' : ' not set (optional)')); });
  try { var ss = hrBook_(); lines.push('✓ opened ' + ss.getName() + ' tabs: ' + ss.getSheets().map(function (s) { return s.getName(); }).join(', ')); } catch (e) { lines.push('✗ data sheet: ' + e.message); }
  try { var w = SpreadsheetApp.openById(hrProp_('WRITEUP_LOG_ID') || HR_WRITEUP_LOG_DEFAULT); lines.push('✓ Writeup Log readable (' + w.getName() + ')'); } catch (e) { lines.push('· Writeup Log not readable (older history hidden): ' + e.message); }
  lines.push('selfTest done'); Logger.log(lines.join('\n')); return lines.join('\n');
}

/* ---------- Discord Flags: worker -> sheet (merged from brdz-discord-flags/apps-script/DiscordFlags.gs) ----------
 * POST { action:'appendDiscordFlag', key:<DISCORD_FLAGS_KEY>, tab:'DiscordFlags', flag:{ flagId, flaggedAt, flagger, messageAuthor,
 *   messageText, messageLink, context, reason, note, status, solvableByReporter?, solvedByReporter?, whyNotSolved? } }
 * 1.3.0 follow-up: the three reporter answers (Worker v22611b33) go into the last three DiscordFlags columns.
 * Writes BY HEADER NAME (the tab's column order differs from the contract: 'Note' is the last column here).
 * Idempotent on flagId. Response: {ok:true, flagId, row} | {ok:true, flagId, duplicate:true, row} | {ok:false, error}. */
/** 'Yes' / 'No' / '' only (anything else is stored blank). */
function hrYesNo_(v) { v = String(v == null ? '' : v).trim().toLowerCase(); return v === 'yes' ? 'Yes' : v === 'no' ? 'No' : ''; }
function hrAppendDiscordFlag_(ctx) {
  var f = ctx.body.flag || {};
  var id = String(f.flagId || '').trim();
  if (!id) return { ok: false, error: 'missing flagId' };
  var t = hrRead_('DiscordFlags');
  for (var i = 0; i < t.rows.length; i++) if (t.rows[i]['Flag ID'] === id) return { ok: true, flagId: id, duplicate: true, row: t.rows[i]._row };
  var cap = function (v) { var x = v == null ? '' : String(v); return x.length > 45000 ? x.slice(0, 45000) + '…' : x; };
  var row = {
    'Flag ID': id, 'Flagged At': f.flaggedAt || f.flaggedAtIso || '', Flagger: f.flagger || '', 'Message Author': f.messageAuthor || '',
    'Message Text': cap(f.messageText), 'Message Link': f.messageLink || '', Context: f.context || '', Reason: f.reason || '',
    Note: cap(f.note), Status: hrFlagStatusIn_(f.status) || 'New', Reviewer: f.reviewer || '', 'Review Notes': f.reviewNotes || '',
    'Solvable By Reporter': hrYesNo_(f.solvableByReporter), 'Solved By Reporter': hrYesNo_(f.solvedByReporter), 'Why Not Solved': cap(f.whyNotSolved)
  };
  var n = hrWriteRow_(t, row);
  hrLog_(ctx.who, 'appendDiscordFlag', 'flags', id, 'reason: ' + String(f.reason || '').slice(0, 80) +
    (f.solvableByReporter ? ' · solvable: ' + hrYesNo_(f.solvableByReporter) + (f.solvedByReporter ? ' · solved: ' + hrYesNo_(f.solvedByReporter) : '') : ''));
  return { ok: true, flagId: id, row: n };
}

/* ---------- HR Flags: HR review (PIN session) ----------
 * POST { action:'reviewFlag', token, id, status?, reviewer?, reviewNotes? }
 * 1.6.0: same method as the Fleet Vehicle Flags tool. reviewNotes is the NEW note; each save that changes the status or adds a note appends one
 * entry {at, by, status, note} to NotesHistory (append-only, never edited or deleted). Reviewed At = now on every recorded save. */
function hrReviewers_(rows) {
  var seen = {}; rows.forEach(function (r) { var v = String(r.Reviewer || '').trim(); if (v) seen[v] = 1; });
  return Object.keys(seen).sort();
}
/** A stored status read as one of the four current statuses: 'In Review' -> Reviewing, legacy 'Dismissed' -> Resolved, blank/unknown -> New. */
function hrFlagStatus_(s) {
  var v = String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
  if (v === 'reviewing' || v === 'in review') return 'Reviewing';
  if (v === 'investigating') return 'Investigating';
  if (v === 'resolved' || v === 'dismissed') return 'Resolved';
  return 'New';
}
/** A status coming IN (reviewFlag, the Discord Worker): the four statuses, plus the old 'In Review' (an older open page); anything else (Dismissed included) -> ''. */
function hrFlagStatusIn_(s) {
  var v = String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
  return v === 'new' ? 'New' : (v === 'reviewing' || v === 'in review') ? 'Reviewing' : v === 'investigating' ? 'Investigating' : v === 'resolved' ? 'Resolved' : '';
}
/** US Eastern helpers in plain JS (same as the Fleet script). DST: 2nd Sunday of March 07:00 UTC to 1st Sunday of November 06:00 UTC. */
function hrIsDst_(utcMs) {
  var y = new Date(utcMs).getUTCFullYear();
  var sun = function (month, n) { var first = new Date(Date.UTC(y, month, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + (n - 1) * 7; };
  return utcMs >= Date.UTC(y, 2, sun(2, 2), 7) && utcMs < Date.UTC(y, 10, sun(10, 1), 6);
}
/** "12/08/2026 14:05" (Worker, Detroit), "2026-12-08T14:05:11" (this script, Eastern wall clock) or an ISO time with Z/offset -> epoch ms (NaN if unreadable). */
function hrEtMs_(s) {
  s = String(s == null ? '' : s).trim(); if (!s) return NaN;
  if (s.indexOf('T') > 0 && /(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return new Date(s).getTime();
  var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/), y, mo, d, h, mi;
  if (m) { mo = +m[1]; d = +m[2]; y = +m[3]; h = +(m[4] || 0); mi = +(m[5] || 0); }
  else { m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/); if (!m) return NaN; y = +m[1]; mo = +m[2]; d = +m[3]; h = +(m[4] || 0); mi = +(m[5] || 0); }
  var wall = Date.UTC(y, mo - 1, d, h, mi);
  return wall + (hrIsDst_(wall + 4 * 3600000) ? 4 : 5) * 3600000;
}
/** The append-only notes history of a flag row (parsed NotesHistory). A pre-1.6.0 row with only a Review Notes text shows that text as its first (legacy) entry. */
function hrFlagNotes_(r) {
  var arr = []; try { arr = JSON.parse(r.NotesHistory || '[]'); } catch (e) { arr = []; }
  if (!Array.isArray(arr)) arr = [];
  arr = arr.filter(function (n) { return n && typeof n === 'object'; }).map(function (n) {
    return { at: String(n.at || ''), by: String(n.by || ''), status: String(n.status || ''), note: String(n.note || ''), legacy: n.legacy ? true : undefined };
  });
  var legacy = String(r['Review Notes'] || '').trim();
  if (!arr.length && legacy) arr = [{ at: String(r['Reviewed At'] || ''), by: String(r.Reviewer || ''), status: hrFlagStatus_(r.Status), note: legacy, legacy: true }];
  return arr;
}
/** The overdue clock of one flag (see the 1.6.0 header). Exactly at the limit is not yet overdue. */
function hrFlagClock_(r, nowMs) {
  var st = hrFlagStatus_(r.Status), limit = HR_FLAG_LIMIT_H[st] || 0;
  var flagged = hrEtMs_(r['Flagged At']), changed = hrEtMs_(r['Status Changed At']), reviewed = hrEtMs_(r['Reviewed At']);
  var pick = function () { for (var i = 0; i < arguments.length; i++) if (!isNaN(arguments[i])) return arguments[i]; return NaN; };
  var lastResp = reviewed;
  hrFlagNotes_(r).forEach(function (n) { var t = hrEtMs_(n.at); if (!isNaN(t) && (isNaN(lastResp) || t > lastResp)) lastResp = t; });
  var since = NaN, basis = 'status';
  if (st === 'New') since = pick(changed, flagged, reviewed);
  else if (st === 'Investigating') since = pick(changed, reviewed, flagged);
  else if (st === 'Reviewing') { basis = 'update'; since = isNaN(changed) ? pick(lastResp, flagged) : (isNaN(lastResp) || changed > lastResp ? changed : lastResp); }
  var age = isNaN(since) ? NaN : nowMs - since;
  var over = !!limit && !isNaN(age) && age > limit * 3600000;
  return { status: st, limitHours: limit, sinceMs: since, ageMs: age, overdue: over, basis: basis };
}
function hrFlagAgeText_(ms) { var h = Math.floor(ms / 3600000); return h >= 48 ? Math.floor(h / 24) + 'd ' + (h % 24) + 'h' : h + 'h'; }
/** A flag row as the dashboard gets it: Status normalised, overdue fields, and the notes history. */
function hrFlagPublic_(r, nowMs) {
  var c = hrPublic_(r), clk = hrFlagClock_(r, nowMs);
  c.Status = clk.status; delete c.NotesHistory;
  c.notesHistory = hrFlagNotes_(r);
  c.limitHours = clk.limitHours; c.clockBasis = clk.basis; c.overdue = clk.overdue;
  c.statusSince = isNaN(clk.sinceMs) ? '' : new Date(clk.sinceMs).toISOString();
  c.ageHours = isNaN(clk.ageMs) ? null : Math.floor(clk.ageMs / 360000) / 10;
  c.overdueReason = '';
  if (clk.overdue) {
    var lim = clk.limitHours >= 72 && clk.limitHours % 24 === 0 ? (clk.limitHours / 24) + ' days' : clk.limitHours + 'h';
    c.overdueReason = clk.status === 'Reviewing' ? 'No update in ' + hrFlagAgeText_(clk.ageMs) + ' (limit ' + lim + ')'
      : clk.status === 'New' ? 'New for ' + hrFlagAgeText_(clk.ageMs) + ' (limit ' + lim + ')'
      : 'Investigating for ' + hrFlagAgeText_(clk.ageMs) + ' (limit ' + lim + ')';
  }
  return c;
}
function hrReviewFlag_(ctx) {
  var b = ctx.body, id = String(b.id || '').trim();
  if (!id) return { ok: false, error: 'Missing flag id.' };
  var inStatus = '';
  if (b.status != null) { inStatus = hrFlagStatusIn_(b.status); if (!inStatus) return { ok: false, error: 'Unknown status' }; }
  var t = hrRead_('DiscordFlags'), r = t.rows.filter(function (x) { return x['Flag ID'] === id; })[0];
  if (!r) return { ok: false, error: 'Not found' };
  var clean = function (v, n) { return String(v == null ? '' : v).replace(/[\r\n\t]/g, ' ').trim().slice(0, n); };
  var cur = hrFlagStatus_(r.Status), status = inStatus || cur, nowMs = new Date().getTime();
  var reviewer = b.reviewer != null ? clean(b.reviewer, 80) : '';
  var by = reviewer || clean(ctx.who, 80);
  var note = String(b.reviewNotes == null ? '' : b.reviewNotes).replace(/\r\n?/g, '\n').trim().slice(0, HR_FLAG_NOTE_MAX);
  var statusChanged = status !== cur;
  if (!statusChanged && !note) {   // nothing to record: no history entry, Reviewed At and the overdue clocks untouched (a reviewer-name change alone is still saved)
    if (reviewer && reviewer !== String(r.Reviewer || '')) { r.Reviewer = reviewer; hrWriteRow_(t, r, r._row); hrLog_(ctx.who, 'reviewFlag', 'flags', id, 'reviewer'); }
    return { ok: true, item: hrFlagPublic_(r, nowMs), unchanged: true };
  }
  var history = hrFlagNotes_(r);   // includes a pre-1.6.0 row's old Review Notes text as its first entry, so that text is kept
  history.push({ at: new Date().toISOString(), by: by, status: status, note: note });
  var json = JSON.stringify(history);
  if (json.length > HR_FLAG_NOTES_MAX_CHARS) return { ok: false, error: 'This flag\'s notes history is full. Nothing was saved.' };
  var now = hrNow_(), changes = [];
  if (statusChanged) { changes.push('status ' + cur + ' -> ' + status); r['Status Changed At'] = now; }
  r.Status = status;   // also rewrites a legacy 'In Review' cell as 'Reviewing'
  if (reviewer) r.Reviewer = reviewer; else if (!r.Reviewer) r.Reviewer = by;
  if (note) changes.push('note');
  r.NotesHistory = json; r['Reviewed At'] = now;
  hrWriteRow_(t, r, r._row);
  hrLog_(ctx.who, 'reviewFlag', 'flags', id, changes.join(', '));
  return { ok: true, item: hrFlagPublic_(r, nowMs) };
}

/* =====================================================================
 * 1.3.0 Termination Rationale
 * HR (PIN session): termDrivers, termCreate, termList, termDownload.   Robot (ROBOT_KEY, Job E): robotDriversUpsert,
 * robotTermList, robotTermMark, robotTermUpload.  Statuses: Queued -> Working -> Ready | Failed  (Ready only via robotTermUpload).
 * ===================================================================== */
var HR_TERM_REASONS = ['Safety', 'Quality', 'Pace', 'Reliability'];
var HR_TERM_STATUSES = ['Queued', 'Working', 'Ready', 'Failed'];
var HR_TERM_MARK = { 'Queued': ['Working', 'Failed'], 'Working': ['Working', 'Queued', 'Failed'], 'Failed': ['Queued', 'Working'], 'Ready': [] };
var HR_TERM_MATCH_MIN = 0.75;          // best match must score at least this to be accepted on create
var HR_TERM_SUGGEST_MIN = 0.45;        // suggestions shown below this are dropped
var HR_TERM_FOLDER_NAME = 'BRDZ HR – Termination Rationale (private)';
var HR_TERM_MAX_B64 = 28000000;        // ~20 MB PDF

/* ---------- fuzzy driver matching (same algorithm as the page's suggestion list) ---------- */
function hrNorm_(s) {
  s = String(s == null ? '' : s).toLowerCase();
  if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return s.replace(/[^a-z0-9]+/g, ' ').trim();
}
function hrLev_(a, b) {
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  var prev = [], cur, i, j; for (j = 0; j <= b.length; j++) prev[j] = j;
  for (i = 1; i <= a.length; i++) {
    cur = [i];
    for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function hrSim_(a, b) { var m = Math.max(a.length, b.length); return m ? 1 - hrLev_(a, b) / m : 1; }
/** 0..1. Exact (case/accents/punctuation ignored) = 1. Handles typos, partial names, "Last, First" and nicknames-as-prefix. */
function hrTermScore_(query, name) {
  var q = hrNorm_(query), n = hrNorm_(name);
  if (!q || !n) return 0;
  if (q === n) return 1;
  var qt = q.split(' '), nt = n.split(' ');
  var sorted = function (t) { return t.slice().sort().join(' '); };
  var best = Math.max(hrSim_(q, n), hrSim_(sorted(qt), sorted(nt)));
  if (n.indexOf(q) >= 0) best = Math.max(best, 0.8 + 0.15 * q.length / n.length);
  var tot = 0;
  qt.forEach(function (a) {
    var b = 0;
    nt.forEach(function (c) { b = Math.max(b, c.indexOf(a) === 0 ? 0.85 + 0.15 * a.length / c.length : hrSim_(a, c)); });
    tot += b;
  });
  best = Math.max(best, 0.97 * tot / qt.length);
  return Math.round(Math.min(best, 0.99) * 1000) / 1000;
}
function hrTermMatch_(query, drivers, limit) {
  var out = drivers.map(function (d) {
    var s = hrTermScore_(query, d.Name);
    String(d.Aliases || '').split(/[;,]/).forEach(function (a) { if (a.trim()) s = Math.max(s, hrTermScore_(query, a) - 0.01); });
    return { name: d.Name, station: d.Station, status: d.Status || 'Active', key: d['Driver Key'], score: s };
  }).filter(function (m) { return m.score >= HR_TERM_SUGGEST_MIN; });
  out.sort(function (a, b) { return b.score - a.score || a.name.localeCompare(b.name); });
  return out.slice(0, limit || 8);
}
function hrDriverKey_(station, name, tid) { tid = String(tid || '').trim(); return tid ? 'TID:' + tid : station + '|' + hrNorm_(name); }
function hrDriversFor_(st) { return hrRead_('Drivers').rows.filter(function (d) { return d.Name && (!st || d.Station === st); }); }
/** Strict YYYY-MM-DD that is a real calendar date. */
function hrDateOk_(s) {
  var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return false;
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
/** YYYY-MM-DD plus n months, clamped to the end of the target month (2026-08-31 - 6 mo -> 2026-02-28). */
function hrAddMonths_(s, n) {
  var p = String(s).split('-').map(Number), y = p[0], m = p[1] - 1 + n, d = p[2];
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); d = Math.min(d, last);
  return y + '-' + ('0' + (m + 1)).slice(-2) + '-' + ('0' + d).slice(-2);
}
function hrEmailOk_(e) { return /^[^\s@<>(),;:"\[\]]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(String(e || '')) && String(e).length <= 254; }
function hrTermPublic_(r) {
  var c = hrPublic_(r); c.reasons = String(r.Reasons || '').split(/\s*,\s*/).filter(String); c.hasPdf = !!r['PDF File ID'];
  return c;
}

/* ---------- HR: driver list + suggestions ----------
 * POST { action:'termDrivers', token, station, q?, limit? } -> { ok, drivers:[{name,station,status,key}], matches?, updatedAt } */
function hrTermDrivers_(ctx) {
  var st = hrStation_(ctx.body.station), rows = hrDriversFor_(st), upd = '';
  rows.forEach(function (d) { if (String(d['Updated At']) > upd) upd = String(d['Updated At']); });
  var drivers = rows.map(function (d) { return { name: d.Name, station: d.Station, status: d.Status || 'Active', key: d['Driver Key'], aliases: d.Aliases || '' }; })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
  var out = { ok: true, station: st, drivers: drivers, updatedAt: upd, reasons: HR_TERM_REASONS };
  if (ctx.body.q != null) out.matches = hrTermMatch_(String(ctx.body.q).slice(0, 80), rows, Math.min(+ctx.body.limit || 8, 25));
  return out;
}

/* ---------- HR: create a request ----------
 * POST { action:'termCreate', token, station, driver, reasons:[…], email, note?, terminationDate?:'YYYY-MM-DD' }
 * Stores the review period: Period To = termination date if given, else the request date; Period From = Period To minus 6 months. -> { ok, request } | { ok:false, error, suggestions? } */
function hrTermCreate_(ctx) {
  var b = ctx.body, st = hrStation_(b.station);
  if (!st) return { ok: false, error: 'Pick a station (DII4 or DII5).' };
  var typed = String(b.driver || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 80);
  if (typed.length < 2) return { ok: false, error: 'Type or pick the driver’s name.' };
  var reasons = HR_TERM_REASONS.filter(function (x) { return (b.reasons || []).indexOf(x) >= 0; });
  var bad = (b.reasons || []).filter(function (x) { return HR_TERM_REASONS.indexOf(x) < 0; });
  if (bad.length) return { ok: false, error: 'Unknown reason: ' + bad.join(', ') };
  if (!reasons.length) return { ok: false, error: 'Tick at least one reason (Safety, Quality, Pace, Reliability).' };
  var email = String(b.email || '').trim();
  if (!hrEmailOk_(email)) return { ok: false, error: 'Enter a valid email for the PDF.' };
  // 1.3.0 follow-up: optional termination date ends the review period; otherwise the request date (as before).
  var termDate = String(b.terminationDate || '').trim(), pTo, pFrom;
  if (termDate) {
    if (!hrDateOk_(termDate)) return { ok: false, error: 'Termination date must be a real date.' };
    if (termDate > hrToday_()) return { ok: false, error: 'Termination date can’t be in the future.' };
    if (termDate < hrAddMonths_(hrToday_(), -24)) return { ok: false, error: 'Termination date is more than 2 years ago; check it.' };
    pTo = termDate;
  } else pTo = hrToday_();
  pFrom = hrAddMonths_(pTo, -6);
  var drivers = hrDriversFor_(st), name = typed, key = '', score = 'unverified (driver list empty)';
  if (drivers.length) {
    var m = hrTermMatch_(typed, drivers, 5);
    if (!m.length || m[0].score < HR_TERM_MATCH_MIN) return { ok: false, error: 'No close match for "' + typed + '" in the ' + st + ' driver list. Pick one of the suggestions.', suggestions: m };
    if (m[0].score < 1 && m[1] && m[1].score >= HR_TERM_MATCH_MIN && m[0].score - m[1].score < 0.05)
      return { ok: false, error: 'More than one driver matches "' + typed + '". Pick the right one.', suggestions: m };
    name = m[0].name; key = m[0].key; score = String(m[0].score);
  }
  var t = hrRead_('TermRequests');
  var open = t.rows.filter(function (r) { return r.Station === st && (r.Status === 'Queued' || r.Status === 'Working') && (key ? r['Driver Key'] === key : hrNorm_(r.Driver) === hrNorm_(name)); })[0];
  if (open) return { ok: false, error: 'A request for ' + name + ' is already ' + open.Status + ' (' + open['Request ID'] + ').', existing: hrTermPublic_(open) };
  var now = hrNow_();
  var id = 'TR-' + Utilities.formatDate(new Date(), HR_TZ, 'yyyyMMdd').slice(2) + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 5).toUpperCase();
  var row = { 'Termination Date': termDate, 'Period From': pFrom, 'Period To': pTo,
    'Request ID': id, Station: st, Driver: name, 'Driver Key': key, 'Match Score': score, Reasons: reasons.join(', '),
    'Requester Email': email, 'Requested By': ctx.who, Note: String(b.note || '').slice(0, 2000), Status: 'Queued', 'Status Notes': '',
    'Created At': now, 'Updated At': now, 'Updated By': ctx.who };
  row._row = hrWriteRow_(t, row);
  hrLog_(ctx.who, 'termCreate', 'terms', id, st + ' ' + reasons.join('/'));
  var hook = hrProp_('TERM_WEBHOOK_URL');
  if (hook) {
    var res;
    try {
      if (!/^https:\/\//.test(hook)) throw new Error('TERM_WEBHOOK_URL must start with https://');
      var hookOpts = { method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: true,
        payload: JSON.stringify({ event: 'term_request_created', requestId: id, station: st }) };   // no driver name in the webhook
      var hookKey = hrProp_('TERM_WEBHOOK_SECRET');
      if (hookKey) hookOpts.headers = { Authorization: 'Bearer ' + hookKey };
      var resp = UrlFetchApp.fetch(hook, hookOpts);
      res = 'HTTP ' + resp.getResponseCode() + ' ' + now;
    } catch (e) { res = 'error: ' + String(e && e.message || e).slice(0, 200); }
    row['Webhook Result'] = res; hrWriteRow_(t, row, row._row);
  }
  return { ok: true, request: hrTermPublic_(row) };
}

/* ---------- HR: list requests (newest first) ----------
 * POST { action:'termList', token, station? } -> { ok, requests:[…], reasons, statuses, driverCount, driversUpdatedAt } */
function hrTermList_(ctx) {
  var st = hrStation_(ctx.body.station);
  var rows = hrRead_('TermRequests').rows.filter(function (r) { return r['Request ID'] && (!st || r.Station === st); });
  rows.sort(function (a, b) { return String(b['Created At']).localeCompare(String(a['Created At'])); });
  var drivers = hrDriversFor_(st), upd = '';
  drivers.forEach(function (d) { if (String(d['Updated At']) > upd) upd = String(d['Updated At']); });
  return { ok: true, station: st, who: ctx.who, requests: rows.slice(0, 200).map(hrTermPublic_), reasons: HR_TERM_REASONS, statuses: HR_TERM_STATUSES,
    driverCount: drivers.length, driversUpdatedAt: upd, now: hrNow_() };
}

/* ---------- HR: download a Ready PDF through the PIN session (no Drive sharing needed) ----------
 * POST { action:'termDownload', token, id } -> { ok, fileName, mimeType, base64 } */
function hrTermDownload_(ctx) {
  var id = String(ctx.body.id || '').trim();
  var r = hrRead_('TermRequests').rows.filter(function (x) { return x['Request ID'] === id; })[0];
  if (!r) return { ok: false, error: 'Not found' };
  if (r.Status !== 'Ready' || !r['PDF File ID']) return { ok: false, error: 'This PDF is not ready yet.' };
  var blob = DriveApp.getFileById(r['PDF File ID']).getBlob();
  hrLog_(ctx.who, 'termDownload', 'terms', id, '');
  return { ok: true, id: id, fileName: r['PDF Name'] || (id + '.pdf'), mimeType: 'application/pdf', base64: Utilities.base64Encode(blob.getBytes()) };
}

/* ---------- robot: refresh the Drivers tab (e.g. from Cortex Associates / rosters) ----------
 * body: { robotKey, station, drivers:[{name, status?, aliases?, transporterId?}], source?, markMissingInactive? }  (max 2000)
 * Upserts by Transporter ID (if given) else station + normalised name. One batched write. */
function hrRobotDriversUpsert_(ctx) {
  var b = ctx.body, st = hrStation_(b.station);
  if (!st) return { ok: false, error: 'station must be DII4 or DII5' };
  var list = b.drivers || [];
  if (!list.length) return { ok: false, error: 'No drivers.' };
  if (list.length > 2000) return { ok: false, error: 'Too many drivers (max 2000).' };
  var t = hrRead_('Drivers'), now = hrNow_(), src = String(b.source || 'robot').slice(0, 80);
  var byKey = {}, byName = {};
  t.rows.forEach(function (r) { if (r.Station === st) { byKey[r['Driver Key']] = r; byName[hrNorm_(r.Name)] = r; } });
  var seen = {}, added = 0, updated = 0, unchanged = 0, inactivated = 0, errors = [];
  list.forEach(function (d, i) {
    var name = String(d && d.name || '').replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name) { errors.push('item ' + i + ': no name'); return; }
    var key = hrDriverKey_(st, name, d.transporterId);
    var r = byKey[key] || byName[hrNorm_(name)];
    var want = { 'Driver Key': key, Station: st, Name: name, Status: String(d.status || 'Active').slice(0, 40),
      Aliases: [].concat(d.aliases || []).join('; ').slice(0, 300), 'Transporter ID': String(d.transporterId || '').slice(0, 40) };
    if (!r) { r = { _new: true }; t.rows.push(r); added++; }
    else {
      var same = Object.keys(want).every(function (k) { return String(r[k] || '') === String(want[k]); });
      if (same) { unchanged++; seen[r['Driver Key']] = 1; return; }
      updated++;
    }
    Object.keys(want).forEach(function (k) { r[k] = want[k]; }); r.Source = src; r['Updated At'] = now; r._dirty = true;
    seen[key] = 1; byKey[key] = r; byName[hrNorm_(name)] = r;
  });
  if (b.markMissingInactive) t.rows.forEach(function (r) {
    if (!r._new && r.Station === st && r.Name && !seen[r['Driver Key']] && r.Status !== 'Inactive') { r.Status = 'Inactive'; r['Updated At'] = now; r.Source = src; r._dirty = true; inactivated++; }
  });
  if (added || updated || inactivated) {
    var vals = t.rows.map(function (r) { return t.head.map(function (h) { return h in r ? hrSafe_(r[h], 4000) : ''; }); });
    var rg = t.sheet.getRange(2, 1, vals.length, t.head.length);
    rg.setNumberFormat('@'); rg.setValues(vals);
  }
  hrLog_(ctx.who, 'robotDriversUpsert', 'drivers', st, '+' + added + ' ~' + updated + ' inactive ' + inactivated);
  return { ok: !errors.length, station: st, added: added, updated: updated, unchanged: unchanged, inactivated: inactivated, error: errors.join('; ') || undefined };
}

/* ---------- robot: queued requests ----------
 * body: { robotKey, statuses? }  (default ['Queued']) -> { ok, items:[…oldest first] } */
function hrRobotTermList_(ctx) {
  var want = ctx.body.statuses && ctx.body.statuses.length ? ctx.body.statuses : ['Queued'];
  var rows = hrRead_('TermRequests').rows.filter(function (r) { return r['Request ID'] && want.indexOf(r.Status) >= 0; });
  rows.sort(function (a, b) { return String(a['Created At']).localeCompare(String(b['Created At'])); });
  return { ok: true, items: rows.map(hrTermPublic_) };
}

/* ---------- robot: status ----------
 * body: { robotKey, id, status?, notes? }   Queued -> Working | Failed ; Working -> Working | Queued | Failed ; Failed -> Queued | Working.
 * Ready is set only by robotTermUpload. */
function hrRobotTermMark_(ctx) {
  var b = ctx.body, t = hrRead_('TermRequests'), r = t.rows.filter(function (x) { return x['Request ID'] === b.id; })[0];
  if (!r) return { ok: false, error: 'Not found' };
  var now = hrNow_();
  if (b.status) {
    if ((HR_TERM_MARK[r.Status] || []).indexOf(b.status) < 0) return { ok: false, error: 'Can’t move ' + r.Status + ' -> ' + b.status + (b.status === 'Ready' ? ' (use robotTermUpload)' : '') };
    if (b.status === 'Working' && r.Status !== 'Working') r['Started At'] = now;
    if (b.status === 'Failed') r['Finished At'] = now;
    r.Status = b.status;
  }
  if (b.notes != null) r['Status Notes'] = String(b.notes).slice(0, 2000);
  r['Updated At'] = now; r['Updated By'] = ctx.who;
  hrWriteRow_(t, r, r._row);
  hrLog_(ctx.who, 'robotTermMark', 'terms', b.id, (b.status || '') + ' ' + String(b.notes || '').slice(0, 200));
  return { ok: true, item: hrTermPublic_(r) };
}

/* ---------- robot: upload the finished PDF ----------
 * body: { robotKey, id, pdfBase64, fileName?, notes?, replace? }
 * Saves into the private folder (never shared here), emails the requester the PDF (MailApp), sets Ready + link. */
function hrTermFolder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('TERM_FOLDER_ID'), f = null;
  if (id) { try { f = DriveApp.getFolderById(id); if (f.isTrashed && f.isTrashed()) f = null; } catch (e) { f = null; } }
  if (!f) { var it = DriveApp.getFoldersByName(HR_TERM_FOLDER_NAME); f = it.hasNext() ? it.next() : DriveApp.createFolder(HR_TERM_FOLDER_NAME); props.setProperty('TERM_FOLDER_ID', f.getId()); }
  return f;
}
function hrRobotTermUpload_(ctx) {
  var b = ctx.body, t = hrRead_('TermRequests'), r = t.rows.filter(function (x) { return x['Request ID'] === b.id; })[0];
  if (!r) return { ok: false, error: 'Not found' };
  if (r.Status === 'Ready' && !b.replace) return { ok: false, error: 'Already Ready (send replace:true to upload a new version).' };
  if (r.Status !== 'Working' && r.Status !== 'Ready') return { ok: false, error: 'Mark the request Working before uploading (it is ' + r.Status + ').' };
  var b64 = String(b.pdfBase64 || '').replace(/^data:application\/pdf;base64,/, '').replace(/\s+/g, '');
  if (!b64) return { ok: false, error: 'pdfBase64 missing' };
  if (b64.length > HR_TERM_MAX_B64) return { ok: false, error: 'PDF too large (max ~20 MB).' };
  var bytes; try { bytes = Utilities.base64Decode(b64); } catch (e) { return { ok: false, error: 'pdfBase64 is not valid base64' }; }
  if (!bytes || bytes.length < 5 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) return { ok: false, error: 'Not a PDF (missing %PDF header).' };
  var day = Utilities.formatDate(new Date(), HR_TZ, 'yyyy-MM-dd');
  var name = String(b.fileName || '').replace(/[\\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) ||
    ('Termination Rationale - ' + r.Driver + ' - ' + r.Station + ' - ' + day + ' (' + r['Request ID'] + ')').replace(/[\\\/:*?"<>|]+/g, ' ');
  if (!/\.pdf$/i.test(name)) name += '.pdf';
  var blob = Utilities.newBlob(bytes, 'application/pdf', name);
  var file = hrTermFolder_().createFile(blob);          // private: inherits the folder (owner only). Never setSharing here.
  var now = hrNow_();
  r['PDF File ID'] = file.getId(); r['PDF Link'] = file.getUrl(); r['PDF Name'] = name;
  r.Status = 'Ready'; r['Finished At'] = now; r['Updated At'] = now; r['Updated By'] = ctx.who;
  if (b.notes != null) r['Status Notes'] = String(b.notes).slice(0, 2000);
  try {
    MailApp.sendEmail({ to: r['Requester Email'], name: 'BRDZ HR Tools', subject: 'Termination rationale PDF: ' + r.Driver + ' (' + r.Station + ') ' + r['Request ID'],
      body: 'The termination rationale PDF you requested in the Big Red Operations Center is attached.\n\n' +
        'Driver: ' + r.Driver + '\nStation: ' + r.Station + '\nReasons reviewed: ' + r.Reasons + '\nRequest: ' + r['Request ID'] + '\nRequested by: ' + r['Requested By'] + '\n\n' +
        'It is also on the HR page: Operations Center > Human Resources > Termination Rationale.\n\n' +
        'Confidential personnel record. Share only as needed for the unemployment claim.\n— BRDZ HR Tools',
      attachments: [blob] });
    r['Emailed At'] = now; r['Email Result'] = 'sent to ' + r['Requester Email'];
  } catch (e) {
    r['Email Result'] = 'failed: ' + String(e && e.message || e).slice(0, 300);
  }
  hrWriteRow_(t, r, r._row);
  hrLog_(ctx.who, 'robotTermUpload', 'terms', b.id, name + ' · email ' + r['Email Result']);
  return { ok: true, item: hrTermPublic_(r), emailed: !!r['Emailed At'] && /^sent/.test(r['Email Result']) };
}


/* ---------- 1.4.0 Shift Swaps: "Check Discord for new swaps", scan status, decision webhook ---------- */
function hrSetProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }
/** POST a JSON event to the https URL in Script Property urlKey (Bearer secretKey if set). Never throws. */
function hrHook_(urlKey, secretKey, payload) {
  var url = hrProp_(urlKey);
  if (!url) return { ok: false, notSet: true, result: urlKey + ' not set ' + hrNow_() };
  // 1.7.0: 'poll' = the Mac mini collector asks for work every minute (robotWork / robotList) instead of being woken by a webhook.
  if (url === 'poll') return { ok: true, polled: true, result: 'collector will pick it up ' + hrNow_() };
  try {
    if (!/^https:\/\//.test(url)) throw new Error(urlKey + ' must start with https://');
    var opts = { method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: true, payload: JSON.stringify(payload) };
    var secret = hrProp_(secretKey);
    if (secret) opts.headers = { Authorization: 'Bearer ' + secret };
    var code = UrlFetchApp.fetch(url, opts).getResponseCode();
    return { ok: code >= 200 && code < 300, code: code, result: 'HTTP ' + code + ' ' + hrNow_() };
  } catch (e) { return { ok: false, result: 'error: ' + String(e && e.message || e).slice(0, 200) + ' ' + hrNow_() }; }
}
function hrSwapDecideHook_(r) {
  return hrHook_('SWAP_DECIDE_WEBHOOK_URL', 'SWAP_DECIDE_WEBHOOK_SECRET', {
    event: 'swap_decided', swapId: r['Item ID'], station: r.Station, decision: r.Status, note: String(r.Note || '').slice(0, 300) });
}
function hrSwapScanStatus_() {
  var last = {}; try { last = JSON.parse(hrProp_('SWAP_SCAN_LAST_RESULT') || '{}') || {}; } catch (e) { last = {}; }
  var state = hrProp_('SWAP_SCAN_STATE') || 'idle', startedAt = hrProp_('SWAP_SCAN_STARTED_AT') || '';
  var lastMs = +(hrProp_('LAST_SWAP_SCAN_TRIGGER_MS') || 0), nowMs = Date.now();
  var cool = lastMs ? Math.max(0, Math.ceil((lastMs + HR_SWAP_SCAN_COOLDOWN_S * 1000 - nowMs) / 1000)) : 0;
  var error = last.error || '';
  if (state === 'running' && lastMs && nowMs - lastMs > HR_SWAP_SCAN_STALE_S * 1000) { state = 'error'; error = 'BRDZ Robot did not report back within ' + Math.round(HR_SWAP_SCAN_STALE_S / 60) + ' minutes.'; }
  return { state: state, startedAt: startedAt, completedAt: last.completedAt || '', newCount: last.newCount != null ? +last.newCount : null,
    pendingCount: last.pendingCount != null ? +last.pendingCount : null, stations: last.stations || [], summary: last.summary || '',
    error: error, cooldownRemainingSec: cool, triggeredBy: hrProp_('SWAP_SCAN_TRIGGERED_BY') || '' };
}
/** POST { action:'triggerSwapScan', who? } (open, no PIN). */
function hrTriggerSwapScan_(ctx) {
  var lastMs = +(hrProp_('LAST_SWAP_SCAN_TRIGGER_MS') || 0), nowMs = Date.now();
  if (lastMs && nowMs - lastMs < HR_SWAP_SCAN_COOLDOWN_S * 1000) {
    return { ok: false, cooldown: true, retryAfterSec: Math.ceil((lastMs + HR_SWAP_SCAN_COOLDOWN_S * 1000 - nowMs) / 1000), scanStatus: hrSwapScanStatus_() };
  }
  if (!hrProp_('SWAP_SCAN_WEBHOOK_URL')) return { ok: false, error: 'The Check Discord button is not connected yet (SWAP_SCAN_WEBHOOK_URL is not set). The daily 4:00 PM ET check still runs.', scanStatus: hrSwapScanStatus_() };
  var triggeredAt = hrNow_(), by = ctx.who || 'Shift Swaps page';
  hrSetProp_('LAST_SWAP_SCAN_TRIGGER_MS', nowMs);
  hrSetProp_('SWAP_SCAN_STATE', 'running');
  hrSetProp_('SWAP_SCAN_STARTED_AT', triggeredAt);
  hrSetProp_('SWAP_SCAN_TRIGGERED_BY', by);
  var hook = hrHook_('SWAP_SCAN_WEBHOOK_URL', 'SWAP_SCAN_WEBHOOK_SECRET', { event: 'swap_scan_requested', triggeredBy: by, triggeredAt: triggeredAt });
  hrLog_(by, 'triggerSwapScan', 'swaps', '', hook.result);
  if (!hook.ok) {
    hrSetProp_('SWAP_SCAN_STATE', 'error');
    hrSetProp_('SWAP_SCAN_LAST_RESULT', JSON.stringify({ completedAt: hrNow_(), newCount: null, pendingCount: null, stations: [], summary: '', error: "Couldn't wake BRDZ Robot (" + hook.result + ')' }));
    return { ok: false, error: "Couldn't wake BRDZ Robot. Try again in 3 minutes.", status: 'error', triggeredAt: triggeredAt, cooldownSeconds: HR_SWAP_SCAN_COOLDOWN_S, scanStatus: hrSwapScanStatus_() };
  }
  return { ok: true, status: 'running', triggeredAt: triggeredAt, cooldownSeconds: HR_SWAP_SCAN_COOLDOWN_S, scanStatus: hrSwapScanStatus_() };
}
/** POST { action:'reportSwapScan', robotKey, completedAt?, newCount, pendingCount, stations:['DII4','DII5'], summary, error? } */
function hrReportSwapScan_(ctx) {
  var b = ctx.body, err = b.error ? String(b.error).slice(0, 500) : '';
  var stations = (Array.isArray(b.stations) ? b.stations : []).map(hrStation_).filter(String);
  var res = { completedAt: b.completedAt ? String(b.completedAt).slice(0, 30) : hrNow_(), newCount: b.newCount != null && b.newCount !== '' ? Math.max(0, +b.newCount || 0) : null,
    pendingCount: b.pendingCount != null && b.pendingCount !== '' ? Math.max(0, +b.pendingCount || 0) : null, stations: stations,
    summary: String(b.summary || '').slice(0, 500), error: err };
  hrSetProp_('SWAP_SCAN_LAST_RESULT', JSON.stringify(res));
  hrSetProp_('SWAP_SCAN_STATE', err ? 'error' : 'idle');
  hrLog_(ctx.who, 'reportSwapScan', 'swaps', '', (err ? 'error: ' + err : 'new ' + res.newCount + ', pending ' + res.pendingCount));
  return { ok: true, scanStatus: hrSwapScanStatus_() };
}


/* ---------- 1.5.0 Write-Ups: Unsigned tab + driver text reminders ---------- */
var HR_TEXT_MAX = 1000;
/** Days from a 'yyyy-MM-dd…' string to today (Eastern); null when the date is unreadable. */
function hrDaysSince_(s) {
  var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/), t = hrToday_().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m || !t) return null;
  return Math.max(0, Math.round((Date.UTC(+t[1], +t[2] - 1, +t[3]) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86400000));
}
/** Row -> the field names hr-codeblock-v1.5.0.html reads (id, driver, station, violation, level, incidentDate, sentAt, daysUnsigned,
 *  textCount, lastTextedAt, textStatus, textQueued). The pending message itself is included for the robot and the page. */
function hrUnsignedPublic_(r) {
  var status = String(r['Pending Text Status'] || '');
  return { id: r['Unsigned ID'], station: r.Station, driver: r.Driver, violation: r.Violation, level: r.Level,
    incidentDate: r['Incident Date'], sentAt: r['Sent in 9mo'], daysUnsigned: hrDaysSince_(r['Sent in 9mo']), source: r.Source,
    textCount: +r['Text Count'] || 0, lastTextedAt: r['Last Texted At'], textStatus: status, textQueued: status === 'Queued',
    textError: r['Pending Text Error'], textMessage: r['Pending Text Message'], textQueuedAt: r['Pending Text Queued At'],
    dismissStatus: String(r['Dismiss Status'] || ''), dismissed: hrIsDismissed_(r), dismissedBy: r['Dismissed By'] || '', dismissedAt: r['Dismissed At'] || '',
    dismissNote: r['Dismiss Note'] || '', dismissProcessedAt: r['Dismiss Processed At'] || '' };
}
function hrUnsignedList_(st) {
  var t = hrRead_('UnsignedWriteups');
  return t.rows.filter(function (r) { return r['Unsigned ID'] && (!st || r.Station === st) && String(r['Dismiss Status'] || '') !== 'Deleted'; })   // 1.6.2: Deleted rows drop off the tab
    .sort(function (a, b) { return String(a['Sent in 9mo'] || '').localeCompare(String(b['Sent in 9mo'] || '')) || String(a.Driver).localeCompare(String(b.Driver)); })
    .map(hrUnsignedPublic_);
}
function hrUnsignedRow_(t, id) { return t.rows.filter(function (r) { return r['Unsigned ID'] === id; })[0] || null; }

/** POST { action:'queueWriteupText', token, id, station, driver, message } (PIN session). */
function hrQueueWriteupText_(ctx) {
  var b = ctx.body, id = String(b.id == null ? '' : b.id).trim(), message = String(b.message == null ? '' : b.message).replace(/\r\n?/g, '\n').trim();
  if (!id) return { ok: false, error: 'Missing write-up id.' };
  if (!message) return { ok: false, error: 'Type a message before sending.' };
  if (message.length > HR_TEXT_MAX) return { ok: false, error: 'The message is too long (max ' + HR_TEXT_MAX + ' characters).' };
  var t = hrRead_('UnsignedWriteups'), r = hrUnsignedRow_(t, id);
  if (!r) return { ok: false, error: 'That write-up is no longer on the unsigned list. Refresh the page.' };
  var st = hrStation_(b.station);
  if (st && r.Station !== st) return { ok: false, error: 'Station does not match this write-up.' };
  if (hrIsDismissed_(r)) return { ok: false, error: 'This write-up is dismissed (waiting to be deleted from 9mo). Undo the dismissal first.' };   // 1.6.2
  var now = hrNow_();
  r['Pending Text Message'] = message; r['Pending Text Status'] = 'Queued'; r['Pending Text Queued At'] = now; r['Pending Text Error'] = '';
  r['Updated At'] = now; r['Updated By'] = ctx.who;
  hrWriteRow_(t, r, r._row);
  var hook = hrHook_('WRITEUP_TEXT_WEBHOOK_URL', 'WRITEUP_TEXT_WEBHOOK_SECRET', { event: 'writeup_text_requested', id: id, station: r.Station, driver: r.Driver, triggeredAt: now });
  hrLog_(ctx.who, 'queueWriteupText', 'writeups', id, hook.result);
  return { ok: true, id: id, textStatus: 'Queued', webhookTriggered: !!hook.ok };
}

/** POST { action:'robotSyncUnsigned', robotKey, station, items:[{id, driver, violation, level, incidentDate, sentAt, source?}] }
 *  Mirrors the unsigned list of ONE station: adds new, updates changed, removes the ones no longer listed (now signed).
 *  Text Count, Last Texted At and any Pending Text (Queued / Error) on still-unsigned items are kept. */
function hrRobotSyncUnsigned_(ctx) {
  var b = ctx.body, st = hrStation_(b.station);
  if (!st) return { ok: false, error: 'station must be DII4 or DII5' };
  if (!Array.isArray(b.items)) return { ok: false, error: 'items must be an array (use [] when nothing is unsigned).' };
  if (b.items.length > 500) return { ok: false, error: 'Too many items (max 500 per call).' };
  var t = hrRead_('UnsignedWriteups'), now = hrNow_(), errors = [], keep = {}, added = 0, updated = 0, unchanged = 0, removed = 0;
  var byId = {}; t.rows.forEach(function (r) { if (r['Unsigned ID']) byId[r['Unsigned ID']] = r; });
  var want = [];
  b.items.forEach(function (it) {
    var id = String((it && (it.id || it['Unsigned ID'])) || '').trim();
    if (!id) { errors.push('item without id'); return; }
    if (keep[id]) return;
    keep[id] = true; want.push({ id: id, it: it });
  });
  if (errors.length) return { ok: false, error: errors.join('; ') };   // refuse a partial mirror: it could remove rows by mistake
  want.forEach(function (w) {
    var it = w.it, id = w.id, ex = byId[id];
    var f = { 'Unsigned ID': id, Station: st, Driver: String(it.driver || it.Driver || '').trim(), Violation: String(it.violation || it.Violation || ''), Level: String(it.level || it.Level || ''),
      'Incident Date': String(it.incidentDate || it['Incident Date'] || ''), 'Sent in 9mo': String(it.sentAt || it['Sent in 9mo'] || ''), Source: String(it.source || it.Source || '') };
    if (!ex) {
      hrWriteRow_(t, Object.assign({}, f, { 'Text Count': 0, 'Created At': now, 'Updated At': now, 'Updated By': ctx.who })); added++;
    } else {
      var changed = false;
      Object.keys(f).forEach(function (k) { if (String(ex[k] || '') !== f[k] && (f[k] !== '' || k === 'Station')) { ex[k] = f[k]; changed = true; } });
      if (changed) { ex['Updated At'] = now; ex['Updated By'] = ctx.who; hrWriteRow_(t, ex, ex._row); updated++; } else unchanged++;
    }
  });
  // 1.6.2: a Dismissed / Processing row is never removed by the mirror (the Tue/Fri batch settles it); every other row 9mo no longer lists is removed as before
  var keptDismissed = t.rows.filter(function (r) { return r['Unsigned ID'] && r.Station === st && !keep[r['Unsigned ID']] && hrIsDismissed_(r); }).length;
  var gone = t.rows.filter(function (r) { return r['Unsigned ID'] && r.Station === st && !keep[r['Unsigned ID']] && !hrIsDismissed_(r); })
    .map(function (r) { return r._row; }).sort(function (a, c) { return c - a; });
  gone.forEach(function (n) { t.sheet.deleteRow(n); removed++; });
  if (added || updated || removed) hrLog_(ctx.who, 'robotSyncUnsigned', 'writeups', '', st + ': added ' + added + ', updated ' + updated + ', removed ' + removed);
  return { ok: true, station: st, added: added, updated: updated, unchanged: unchanged, removed: removed, count: want.length, keptDismissed: keptDismissed };
}

/** POST { action:'robotListUnsigned', robotKey, station?, textStatuses?:['Queued','Error',''] } ('' = no text pending). */
function hrRobotListUnsigned_(ctx) {
  var b = ctx.body, st = hrStation_(b.station), want = Array.isArray(b.textStatuses) && b.textStatuses.length ? b.textStatuses.map(String) : null;
  var items = hrUnsignedList_(st).filter(function (r) { return !want || want.indexOf(r.textStatus) >= 0; });
  return { ok: true, items: items };
}

/** POST { action:'robotMarkWriteupText', robotKey, id, status:'Sent'|'Error', sentAt?, error? } */
function hrRobotMarkWriteupText_(ctx) {
  var b = ctx.body, id = String(b.id == null ? '' : b.id).trim(), status = String(b.status || '');
  if (status !== 'Sent' && status !== 'Error') return { ok: false, error: "status must be 'Sent' or 'Error'" };
  var t = hrRead_('UnsignedWriteups'), r = hrUnsignedRow_(t, id);
  if (!r) return { ok: false, error: 'Not found' };
  var now = hrNow_();
  if (status === 'Sent') {
    r['Text Count'] = (+r['Text Count'] || 0) + 1;
    r['Last Texted At'] = b.sentAt ? String(b.sentAt).slice(0, 30) : now;
    r['Pending Text Status'] = ''; r['Pending Text Message'] = ''; r['Pending Text Error'] = ''; r['Pending Text Queued At'] = '';
  } else {
    r['Pending Text Status'] = 'Error'; r['Pending Text Error'] = String(b.error || 'Unknown error').slice(0, 500);
  }
  r['Updated At'] = now; r['Updated By'] = ctx.who;
  hrWriteRow_(t, r, r._row);
  hrLog_(ctx.who, 'robotMarkWriteupText', 'writeups', id, status + (status === 'Error' ? ' ' + r['Pending Text Error'] : ''));
  return { ok: true, id: id, item: hrUnsignedPublic_(r) };
}

/** Run once from the editor: sets WRITEUP_TEXT_WEBHOOK_URL (the secret is set by hand in Project Settings, never in code). */
function hrSetWriteupTextWebhookUrl() {
  hrSetProp_('WRITEUP_TEXT_WEBHOOK_URL', 'https://api2.cursor.sh/automations/webhook/f19a8ea0-263b-56af-8895-0c1567643639');
  Logger.log('WRITEUP_TEXT_WEBHOOK_URL set. WRITEUP_TEXT_WEBHOOK_SECRET is ' + (hrProp_('WRITEUP_TEXT_WEBHOOK_SECRET') ? 'set' : 'NOT set yet (Project Settings → Script properties)'));
}

/* ---------- 1.6.2 Write-Ups: Dismiss on the Unsigned tab (deleted from 9mo by the Tue/Fri batch) ---------- */
/** Dismissed = waiting for (or in the middle of) the batch. Such a row is protected from the collector's mirror and from texts. */
function hrIsDismissed_(r) { var s = String(r['Dismiss Status'] || ''); return s === 'Dismissed' || s === 'Processing'; }

/** POST { action:'dismissUnsigned', token, id, station?, by? } (PIN session). */
function hrDismissUnsigned_(ctx) {
  var b = ctx.body, id = String(b.id == null ? '' : b.id).trim();
  if (!id) return { ok: false, error: 'Missing write-up id.' };
  var by = hrCleanWho_(b.by) || hrCleanWho_(ctx.who);
  if (!by) return { ok: false, error: 'Type your name so the dismissal shows who made it.' };
  var t = hrRead_('UnsignedWriteups'), r = hrUnsignedRow_(t, id);
  if (!r || String(r['Dismiss Status'] || '') === 'Deleted') return { ok: false, error: 'That write-up is no longer on the unsigned list. Refresh the page.' };
  var st = hrStation_(b.station);
  if (st && r.Station !== st) return { ok: false, error: 'Station does not match this write-up.' };
  var cur = String(r['Dismiss Status'] || '');
  if (cur === 'Processing') return { ok: false, error: 'BRDZ Robot is deleting this write-up from 9mo right now. Refresh the page.' };
  if (cur === 'Dismissed') return { ok: true, id: id, already: true, item: hrUnsignedPublic_(r) };
  var now = hrNow_();
  r['Dismiss Status'] = 'Dismissed'; r['Dismissed By'] = by; r['Dismissed At'] = now; r['Dismiss Note'] = ''; r['Dismiss Processed At'] = '';
  r['Updated At'] = now; r['Updated By'] = ctx.who;
  hrWriteRow_(t, r, r._row);
  hrLog_(ctx.who, 'dismissUnsigned', 'writeups', id, 'Dismissed by ' + by + (cur === 'Failed' ? ' (again after a failed delete)' : ''));
  return { ok: true, id: id, dismissStatus: 'Dismissed', item: hrUnsignedPublic_(r) };
}

/** POST { action:'undoDismissUnsigned', token, id } (PIN session). Only until the batch picks it up. */
function hrUndoDismissUnsigned_(ctx) {
  var id = String(ctx.body.id == null ? '' : ctx.body.id).trim();
  if (!id) return { ok: false, error: 'Missing write-up id.' };
  var t = hrRead_('UnsignedWriteups'), r = hrUnsignedRow_(t, id);
  if (!r) return { ok: false, error: 'That write-up is no longer on the unsigned list. Refresh the page.' };
  var cur = String(r['Dismiss Status'] || '');
  if (cur === 'Deleted') return { ok: false, error: 'Already deleted from 9mo; it can no longer be undone.' };
  if (cur === 'Processing') return { ok: false, error: 'BRDZ Robot is deleting this write-up from 9mo right now; it can no longer be undone.' };
  if (cur !== 'Dismissed' && cur !== 'Failed') return { ok: true, id: id, already: true, item: hrUnsignedPublic_(r) };
  var now = hrNow_();
  r['Dismiss Status'] = ''; r['Dismissed By'] = ''; r['Dismissed At'] = ''; r['Dismiss Note'] = ''; r['Dismiss Processed At'] = '';
  r['Updated At'] = now; r['Updated By'] = ctx.who;
  hrWriteRow_(t, r, r._row);
  hrLog_(ctx.who, 'undoDismissUnsigned', 'writeups', id, 'Undid the dismissal');
  return { ok: true, id: id, dismissStatus: '', item: hrUnsignedPublic_(r) };
}

/** POST { action:'robotListDismissals', robotKey, station?, statuses?:['Dismissed','Processing'] }  Default = still to delete. */
function hrRobotListDismissals_(ctx) {
  var b = ctx.body, st = hrStation_(b.station);
  var want = Array.isArray(b.statuses) && b.statuses.length ? b.statuses.map(String) : ['Dismissed', 'Processing'];
  var t = hrRead_('UnsignedWriteups');
  var items = t.rows.filter(function (r) { return r['Unsigned ID'] && (!st || r.Station === st) && want.indexOf(String(r['Dismiss Status'] || '')) >= 0; })
    .sort(function (a, c) { return String(a['Dismissed At'] || '').localeCompare(String(c['Dismissed At'] || '')) || String(a.Driver).localeCompare(String(c.Driver)); })
    .map(function (r) { var p = hrUnsignedPublic_(r); return { id: p.id, station: p.station, driver: p.driver, violation: p.violation, level: p.level, incidentDate: p.incidentDate, sentAt: p.sentAt,
      dismissStatus: p.dismissStatus, dismissedBy: p.dismissedBy, dismissedAt: p.dismissedAt, dismissNote: p.dismissNote }; });
  return { ok: true, items: items };
}

/** POST { action:'robotMarkDismissal', robotKey, id, status:'Processing'|'Deleted'|'Failed', note?, processedAt? } */
function hrRobotMarkDismissal_(ctx) {
  var b = ctx.body, id = String(b.id == null ? '' : b.id).trim(), status = String(b.status || ''), note = String(b.note == null ? '' : b.note).replace(/\s+/g, ' ').trim().slice(0, 500);
  if (['Processing', 'Deleted', 'Failed'].indexOf(status) < 0) return { ok: false, error: "status must be 'Processing', 'Deleted' or 'Failed'" };
  if (status === 'Failed' && !note) return { ok: false, error: 'A Failed dismissal needs a note saying why.' };
  var t = hrRead_('UnsignedWriteups'), r = hrUnsignedRow_(t, id);
  if (!r) return { ok: false, error: 'Not found' };
  var cur = String(r['Dismiss Status'] || '');
  var allowed = { Dismissed: ['Processing', 'Deleted', 'Failed'], Processing: ['Processing', 'Deleted', 'Failed'], Failed: ['Deleted', 'Failed'] };
  if (!allowed[cur] || allowed[cur].indexOf(status) < 0) return { ok: false, error: 'Cannot mark a dismissal ' + status + ' when its status is ' + (cur || 'not dismissed') + '.' };
  var now = hrNow_();
  r['Dismiss Status'] = status;
  if (status === 'Processing') { r['Dismiss Processed At'] = ''; if (note) r['Dismiss Note'] = note; }
  else { r['Dismiss Processed At'] = b.processedAt ? String(b.processedAt).slice(0, 30) : now; r['Dismiss Note'] = note; }
  r['Updated At'] = now; r['Updated By'] = ctx.who;
  hrWriteRow_(t, r, r._row);
  hrLog_(ctx.who, 'robotMarkDismissal', 'writeups', id, status + (note ? ': ' + note : ''));
  return { ok: true, id: id, item: hrUnsignedPublic_(r) };
}


/* ---------- 1.7.0 Collector polling (Claude collector on the Mac mini replaces Grok's webhook routines) ---------- */
/** POST { action:'robotWork', robotKey } -> { ok, scan } : the Shift Swaps scan state (state 'running' = a person pressed the button). */
function hrRobotWork_(ctx) { return { ok: true, version: HR_VERSION, scan: hrSwapScanStatus_() }; }
