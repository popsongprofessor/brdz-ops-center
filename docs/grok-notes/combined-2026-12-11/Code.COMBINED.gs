/* =====================================================================
 * BRDZ Robot web app — Driver Performance + Van Planning (standalone project)
 * ---------------------------------------------------------------------
 * Owner of this Apps Script project: the BRDZ Robot Google account (brdzstummec@gmail.com).
 * It is NOT part of the Offer Forecast / Operations Center script (owned by clifford.stumme@gmail.com), which is untouched.
 *
 * Files in this project:   Code.gs (this file)  ·  DriverTool.gs  ·  VanTool.gs  ·  CortexPull.gs  ·  appsscript.json
 * DriverTool.gs and VanTool.gs are byte-for-byte copies of the tested tool files; this file only routes to them.
 *
 * Script Properties (Project Settings → Script properties):
 *   API_KEY     REQUIRED. Shared key the two Squarespace blocks send (GET ?key=… / POST body.key).
 *   CORTEX_WEBHOOK_URL / CORTEX_WEBHOOK_SECRET   for Refresh on the Offer Forecast (see CortexPull.gs)
 *   ASANA_PAT   REQUIRED for "Send to Asana" (Driver tool). Never put it in page code.
 *   ASANA_PROJECT_GID, ASANA_SECTION_<OWNER>   optional (see README in the driver tool).
 *
 * Routes (all need the key):
 *   GET  ?key=…&action=drivers | driversState | driversAsanaTasks | vans | vansState | cortexPull   (ping needs no key and returns no data)
 *   POST (Content-Type text/plain, JSON body with "key"):
 *        {type:'driversState'} {type:'driversAsana'} {type:'vansState'} {type:'vansNote'} {type:'cortexPullRequest'} {type:'cortexPullReport'}
 * Responses are JSON through ContentService. The blocks call this with a plain GET (key in the query string) and a
 * text/plain POST, both "simple" cross-origin requests, so no CORS preflight is needed; Apps Script web apps answer
 * with Access-Control-Allow-Origin: * after their redirect, the same pattern as the existing Offer Forecast block.
 * ===================================================================== */

var RS_VERSION = '2026-12-08-cortex';

function rsJson_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** True only when a key is configured AND the request carries exactly that key. A missing API_KEY property denies everything. */
function rsKeyOk_(given) {
  var want = PropertiesService.getScriptProperties().getProperty('API_KEY');
  if (!want || !String(want).trim()) return false;
  return String(given || '').trim() === String(want).trim();
}

function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    if (p.action === 'ping') return rsJson_({ ok: true, service: 'brdz-robot', version: RS_VERSION });   // no data, no key needed
    /* Fleet tools (Vehicle Flags, PAVE Damage) use their own keys; each hook returns null for anything that isn't theirs. Added 2026-12-11 combined deploy. */
    if (typeof vfHandleGet_ === 'function') { var vfg = vfHandleGet_(e); if (vfg) return vfg; }
    if (typeof pdHandleGet_ === 'function') { var pdg = pdHandleGet_(e); if (pdg) return pdg; }
    if (!rsKeyOk_(p.key)) return rsJson_({ ok: false, error: 'Unauthorized' });
    switch (p.action) {
      case 'drivers':      return driverToolGet_(e);
      case 'driversState': return driverToolStateGet_(e);
      case 'driversAsanaTasks': return driverToolAsanaTasksGet_(e);   // read-only Asana list (driver tool v4)
      case 'vans':         return vanToolGet_(e);
      case 'vansState':    return vanToolStateGet_(e);
      case 'cortexPull':   return cortexPullGet_(e);
      default:             return rsJson_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) { return rsJson_({ ok: false, error: String(err && err.message || err) }); }
}

function doPost(e) {
  try {
    var body = {};
    try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { return rsJson_({ ok: false, error: 'Bad JSON' }); }
    if (typeof vfHandlePost_ === 'function') { var vfp = vfHandlePost_(body); if (vfp) return vfp; }   // Vehicle Flags (own keys)
    if (typeof pdHandlePost_ === 'function') { var pdp = pdHandlePost_(body); if (pdp) return pdp; }   // PAVE Damage (own key)
    if (!rsKeyOk_(body && body.key)) return rsJson_({ ok: false, error: 'Unauthorized' });
    switch (body.type) {
      case 'driversState': return driverToolStatePost_(body);
      case 'driversAsana': return driverToolAsanaPost_(body);
      case 'vansState':    return vanToolStatePost_(body);
      case 'vansNote':     return vanToolNotePost_(body);
      case 'cortexPullRequest': return cortexPullRequest_(body);
      case 'cortexPullReport':  return cortexPullReport_(body);
      default:             return rsJson_({ ok: false, error: 'Unknown type' });
    }
  } catch (err) { return rsJson_({ ok: false, error: String(err && err.message || err) }); }
}

/* ------------------------------ self test ------------------------------ *
 * Run once from the editor (Run → selfTest) to grant permissions and check access. READ-ONLY:
 * it never creates a tab, writes a cell, calls Asana, or logs a secret. Read the result in View → Logs (Execution log).
 * Every spreadsheet / tab the two tools use is listed below. "optional" tabs may legitimately be missing.
 * "created on first save" tabs are created by the tools themselves the first time someone saves (the account needs EDIT access then).
 */
function rsSheets_() { return [
  { id: DT_SCORECARD_ID, name: 'BRDZ Driver Ranking Scorecard', access: 'read',
    tabs: ['Drivers', 'Route Days', 'Settings'], optional: ['9mo Detail', 'Reliability Log', 'Awareness Log'] },
  { id: DT_DATA_ID, name: 'BRDZ Ops Center Data', access: 'edit',
    tabs: ['Weekly Routes'], optional: ['Route Commitments', 'Van List'], createdOnFirstSave: ['Driver Tool', 'Driver Tool Log', 'Driver Tool History', 'Van Planning'] },
  { id: VT_FLEET_PL_ID, name: 'Fleet P&L', access: 'read', tabs: [], optional: ['DII5 P&L', 'DII4 P&L'] }
]; }
/* (a function, not a top-level var: Apps Script runs the project files in order, and the IDs live in DriverTool.gs / VanTool.gs) */

function selfTest() {
  var props = PropertiesService.getScriptProperties();
  Logger.log('Script Properties: API_KEY ' + (props.getProperty('API_KEY') ? 'set' : 'MISSING (all requests will be denied)') +
             ' · ASANA_PAT ' + (props.getProperty('ASANA_PAT') ? 'set' : 'MISSING (Send to Asana will fail)'));
  Logger.log('Script time zone: ' + Session.getScriptTimeZone());
  var problems = 0;
  rsSheets_().forEach(function (s) {
    var ss;
    try { ss = SpreadsheetApp.openById(s.id); }
    catch (err) { problems++; Logger.log('✗ ' + s.name + ' (' + s.id + '): cannot open: ' + (err && err.message || err)); return; }
    Logger.log('✓ ' + s.name + ' — "' + ss.getName() + '" (needs ' + s.access + ' access)');
    s.tabs.concat(s.optional || []).forEach(function (t) {
      var sh = ss.getSheetByName(t), req = s.tabs.indexOf(t) > -1;
      if (!sh) { if (req) problems++; Logger.log('   ' + (req ? '✗ MISSING required tab: ' : '– optional tab not present: ') + t); }
      else Logger.log('   ✓ ' + t + ': ' + sh.getLastRow() + ' rows × ' + sh.getLastColumn() + ' cols');
    });
    (s.createdOnFirstSave || []).forEach(function (t) {
      Logger.log('   ' + (ss.getSheetByName(t) ? '✓ ' + t + ' exists' : '– ' + t + ' not yet created (created on first save; needs edit access)'));
    });
  });
  // Read-only dry runs of the real logic on the real data
  try {
    var sc = SpreadsheetApp.openById(DT_SCORECARD_ID);
    function vals(n) { var sh = sc.getSheetByName(n); return sh ? sh.getDataRange().getValues() : null; }
    var d = dtCompute({ drivers: vals('Drivers'), routeDays: vals('Route Days'), settings: vals('Settings'), nineDetail: vals('9mo Detail') }, { now: new Date() });
    var listed = d.drivers.filter(function (x) { return x.severity || (x.suggested && x.suggested.length); }).length;
    Logger.log('✓ Driver tool dry run: window ' + d.window.start + ' – ' + d.window.end + ', ' + d.drivers.length + ' active drivers, ' + listed + ' on the list, 9mo detail loaded: ' + d.nineDetailLoaded + ', excluded (not Active): ' + JSON.stringify(d.excludedNotOnRoster));
  } catch (err) { problems++; Logger.log('✗ Driver tool dry run failed: ' + (err && err.message || err)); }
  try {
    var v = vtReadInputs_();
    Logger.log('✓ Van tool read: weeklyRoutes ' + v.weeklyRoutes.length + ', commitments ' + v.commitments.length + ', vanList ' + v.vanList.length + ', pastPL DII5 ' + ((v.pastPL.DII5 || []).length) + ' / DII4 ' + ((v.pastPL.DII4 || []).length) + (v.pastPLError ? ' · Fleet P&L error: ' + v.pastPLError : ''));
    if (v.pastPLError) problems++;
  } catch (err) { problems++; Logger.log('✗ Van tool read failed: ' + (err && err.message || err)); }
  Logger.log(problems ? 'selfTest finished with ' + problems + ' problem(s): fix them (usually: share the sheet with this account) and run again.' : 'selfTest OK: every sheet was readable.');
}

/** Optional, separate from selfTest: confirms the ASANA_PAT works (one read-only GET to Asana, nothing is created). */
function selfTestAsana() {
  var pat = PropertiesService.getScriptProperties().getProperty('ASANA_PAT');
  if (!pat) { Logger.log('ASANA_PAT is not set.'); return; }
  var res = UrlFetchApp.fetch('https://app.asana.com/api/1.0/users/me', { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + pat } });
  var j = {}; try { j = JSON.parse(res.getContentText()); } catch (x) {}
  Logger.log('Asana /users/me → HTTP ' + res.getResponseCode() + (j.data ? ' · connected as ' + j.data.name : ''));
}
