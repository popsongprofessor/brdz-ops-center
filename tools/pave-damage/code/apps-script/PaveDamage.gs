/* =====================================================================
 * BRDZ Operations Center · Fleet → PAVE Damage   (server side)   v1.0.0
 *
 * WHERE IT GOES: two NEW files in the existing BRDZ Operations Center Apps Script project (the web app that backs the other
 * Ops Center tools and writes "BRDZ Ops Center Data"):
 *   PaveCore.gs    generated copy of shared/pave-core.js (do not edit; run `node build.mjs` and paste again)
 *   PaveDamage.gs  this file
 * Every name here is prefixed pd / PD / pave so nothing collides with the existing code, Vehicle Flags (vf*), Van tool (vt*) or HR (hr*).
 *
 * KEY (Script Property, long random string):
 *   PAVE_DAMAGE_DASH_KEY   the Operations Center page (Fleet → PAVE Damage). No PIN: the page sits behind the Squarespace page
 *                          password like the other Fleet tools. May be the SAME value as VEHICLE_FLAGS_DASH_KEY / the Ops Center key.
 * Optional Script Properties:
 *   PAVE_DAMAGE_SHEET_ID     override the data sheet (default: BRDZ Ops Center Data, PD_DATA_ID below)
 *   PAVE_OWNERSHIP_TYPES     comma list of Cortex ownershipType values in scope (default AMAZON_OWNED; add RENTAL etc. later)
 *   PAVE_NEW_DEPLOY_DAYS     a van whose ownershipStartDate is within this many days is labelled "New deployment"
 *                            (default 30; set 0 for no label). Display only: since 12/10/2026 such vans count toward the 70%
 *                            whenever they have a Completed PAVE.
 *   PAVE_NO_PAVE_RULE        exclude (default) = vans with no PAVE are left out of the %; notFair = counted as not Fair
 *   PAVE_GROUNDINGS_PAUSED   'true' shows the "WTG groundings paused" note (default true for Q4 2026)
 *   PAVE_IMPORT_FOLDER_ID    a PRIVATE Drive folder for paveImportFolder() (CSV / JSON bundles dropped there are imported)
 *
 * HOOK LINES (same as Vehicle Flags; add to the existing handlers BEFORE their own key check):
 *   doGet(e):   var pdg = pdHandleGet_(e);   if (pdg) return pdg;
 *   doPost:     (after the body is parsed as JSON)   var pdp = pdHandlePost_(body);  if (pdp) return pdp;
 * Or deploy as its own project with PaveDamageStandalone.gs.
 *
 * Actions (POST, text/plain JSON body):
 *   paveData            {key}                               -> everything the page needs (sessions, reports, fleet, triage, costs, settings)
 *   paveImportSessions  {key, csv, fileName?, by?}          PAVE fleet-dashboard "Export CSV" text. Upsert by Session Key.
 *   paveImportFleet     {key, csv, fileName?, by?}          Cortex Vehicles export (CSV text). Replaces the PaveFleet tab.
 *   paveSaveParsed      {key, reports:[report]}             condition-report JSON parsed in the browser (or by the box helper)
 *   paveSaveTriage      {key, vin, by, bucket?, owner?, shop?, targetDate?, notes?, lscInvoice?, quote?, overrides?}
 *   paveSaveCosts       {key, by, costs:{'Body|Replace': 900, ...}}
 * Run from the editor (not web actions): paveDamageSetup() creates the tabs; paveImportFolder() imports the Drive folder.
 * Writes only the Pave* tabs (and, for paveImportFolder, renames nothing and deletes nothing in Drive).
 * ===================================================================== */

var PD_VERSION = '1.0.0';
var PD_DATA_ID = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY';   // BRDZ Ops Center Data (same book as Vehicle Flags)
var PD_TZ = 'America/Detroit';
var PD_TABS = {
  sessions: ['PaveSessions', ['Session Key', 'VIN', 'License Plate', 'YMM', 'Status', 'PAVE Grade', 'Station', 'PAVE FCS', 'Has New Damage',
    'Grounding Risk', 'Created At', 'First Import', 'Completed Import', 'Updated At']],
  reports: ['PaveReports', ['Session Key', 'Parsed At', 'Parser Version', 'Grade', 'FCS Total', 'FCS Rows', 'Priority', 'Grounding Risk',
    'Previous Session', 'Previous Inspection', 'Inspection Date', 'YMM', 'Damages', 'Warnings']],
  fleet: ['PaveFleet', ['VIN', 'Station', 'Vehicle Name', 'License Plate', 'Make', 'Model', 'Year', 'Ownership Type', 'Type', 'Service Type',
    'Ownership Start', 'Status', 'Operational Status', 'Imported At']],
  triage: ['PaveTriage', ['VIN', 'Bucket', 'Owner', 'Shop', 'Target Date', 'Plan Notes', 'LSC Invoice', 'Quote', 'Overrides', 'Updated By', 'Updated At']],
  costs: ['PaveCosts', ['Group', 'Method', 'Typical Cost', 'Updated By', 'Updated At']],
  imports: ['PaveImports', ['Import ID', 'At', 'Kind', 'By', 'Source', 'Rows', 'New', 'Updated', 'Notes']]
};
var PD_LONG = { 'Damages': 45000, 'Warnings': 4000, 'Plan Notes': 4000, 'Overrides': 8000, 'Notes': 4000 };
var PD_MAX_CSV = 3 * 1024 * 1024, PD_MAX_REPORTS = 120, PD_MAX_DAMAGES = 120;

var PD_ACTIONS = {
  // action: [handler, needsLock]   (all use PAVE_DAMAGE_DASH_KEY)
  paveData: [pdData_, false],
  paveImportSessions: [pdImportSessions_, true],
  paveImportFleet: [pdImportFleet_, true],
  paveSaveParsed: [pdSaveParsed_, true],
  paveSaveTriage: [pdSaveTriage_, true],
  paveSaveCosts: [pdSaveCosts_, true]
};

/* ---------- entry helpers ---------- */
function pdHandleGet_(e) {
  if (e && e.parameter && e.parameter.action === 'paveDamageHealth') return pdOut_({ ok: true, app: 'BRDZ PAVE Damage', version: PD_VERSION, core: PaveCore.VERSION });
  return null;
}
function pdHandlePost_(body) {
  var spec = body && PD_ACTIONS.hasOwnProperty(body.action) ? PD_ACTIONS[body.action] : null;
  if (!spec) return null;
  try {
    if (!pdKeyEq_(pdProp_('PAVE_DAMAGE_DASH_KEY'), body.key)) return pdOut_({ ok: false, error: 'forbidden' });
    if (!spec[1]) return pdOut_(spec[0](body));
    var lock = LockService.getScriptLock(); lock.waitLock(30000);
    try { return pdOut_(spec[0](body)); } finally { lock.releaseLock(); }
  } catch (err) { return pdOut_({ ok: false, error: String((err && err.message) || err) }); }
}

/* ---------- helpers (same rules as Vehicle Flags) ---------- */
function pdOut_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function pdProp_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function pdKeyEq_(s, k) {
  if (!s || !k || typeof k !== 'string' || k.length !== s.length) return false;
  var d = 0; for (var i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ k.charCodeAt(i);
  return d === 0;
}
function pdNow_() { return Utilities.formatDate(new Date(), PD_TZ, "yyyy-MM-dd'T'HH:mm:ss"); }
function pdToday_() { return Utilities.formatDate(new Date(), PD_TZ, 'yyyy-MM-dd'); }
function pdSafe_(v, max) {
  var s = v === null || v === undefined ? '' : String(v);
  s = s.replace(/\r\n?/g, '\n').slice(0, max || 2000);
  if (/^[=+@]/.test(s) || /^-[^\d\s]/.test(s)) s = "'" + s;
  return s;
}
function pdUnsafe_(s) { s = String(s == null ? '' : s); return /^'[=+@-]/.test(s) ? s.slice(1) : s; }
function pdCell_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, tz || PD_TZ, "yyyy-MM-dd'T'HH:mm:ss");
  return v === null || v === undefined ? '' : String(v);
}
function pdClean_(v, n) { return String(v == null ? '' : v).replace(/[\r\n\t]/g, ' ').trim().slice(0, n || 200); }
function pdJson_(s, dflt) { try { return JSON.parse(pdUnsafe_(s)); } catch (e) { return dflt; } }
function pdNumOrBlank_(v) { return v === null || v === undefined || v === '' || !isFinite(Number(v)) ? '' : String(Number(v)); }
function pdSettings_() {
  var own = String(pdProp_('PAVE_OWNERSHIP_TYPES') || 'AMAZON_OWNED').split(',').map(function (s) { return s.trim().toUpperCase(); }).filter(Boolean);
  var days = Number(pdProp_('PAVE_NEW_DEPLOY_DAYS')); if (pdProp_('PAVE_NEW_DEPLOY_DAYS') === null || !isFinite(days)) days = 30;
  var paused = pdProp_('PAVE_GROUNDINGS_PAUSED'); paused = paused === null ? true : /^(true|yes|1)$/i.test(paused);
  return { ownershipTypes: own, newDeployDays: days, noPaveRule: pdProp_('PAVE_NO_PAVE_RULE') === 'notFair' ? 'notFair' : 'exclude', groundingsPaused: paused, today: pdToday_() };
}

/* ---------- storage ---------- */
function pdBook_() { return SpreadsheetApp.openById(pdProp_('PAVE_DAMAGE_SHEET_ID') || PD_DATA_ID); }
function pdTab_(which) {
  var spec = PD_TABS[which], ss = pdBook_(), sh = ss.getSheetByName(spec[0]);
  if (sh) return sh;
  sh = ss.insertSheet(spec[0]);
  sh.getRange(1, 1, sh.getMaxRows(), Math.max(sh.getMaxColumns(), spec[1].length)).setNumberFormat('@');
  sh.getRange(1, 1, 1, spec[1].length).setValues([spec[1]]).setFontWeight('bold').setBackground('#f1f3f4');
  sh.setFrozenRows(1);
  return sh;
}
function pdRead_(which) {
  var spec = PD_TABS[which], sh = pdTab_(which), lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), 1);
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var missing = spec[1].filter(function (h) { return head.indexOf(h) < 0; });
  if (missing.length) { sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]); head = head.concat(missing); }
  var vals = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, head.length).getValues() : [];
  var tz = PD_TZ; try { tz = sh.getParent().getSpreadsheetTimeZone() || PD_TZ; } catch (e) {}
  return { sheet: sh, head: head, rows: vals.map(function (r, i) { var o = { _row: i + 2 }; head.forEach(function (h, j) { if (h) o[h] = pdCell_(r[j], tz); }); return o; }) };
}
function pdRowVals_(t, obj) { return t.head.map(function (h) { return h in obj ? pdSafe_(obj[h], PD_LONG[h] || 2000) : ''; }); }
function pdWriteRow_(t, obj, rowNum) {
  if (!rowNum) rowNum = t.sheet.getLastRow() + 1;
  var rg = t.sheet.getRange(rowNum, 1, 1, t.head.length);
  rg.setNumberFormat('@'); rg.setValues([pdRowVals_(t, obj)]);
  return rowNum;
}
/** Writes many rows at once: updates (with _row) in place, new ones appended. */
function pdWriteMany_(t, objs) {
  var upd = objs.filter(function (o) { return o._row; }), add = objs.filter(function (o) { return !o._row; });
  upd.forEach(function (o) { pdWriteRow_(t, o, o._row); });
  if (add.length) {
    var start = t.sheet.getLastRow() + 1, rg = t.sheet.getRange(start, 1, add.length, t.head.length);
    rg.setNumberFormat('@'); rg.setValues(add.map(function (o) { return pdRowVals_(t, o); }));
  }
}
function pdLogImport_(kind, by, source, rows, nNew, nUpd, notes) {
  var t = pdRead_('imports'), id = 'IMP-' + Utilities.formatDate(new Date(), PD_TZ, 'yyMMdd-HHmmss') + '-' + Math.floor(Math.random() * 900 + 100);
  pdWriteRow_(t, { 'Import ID': id, At: pdNow_(), Kind: kind, By: pdClean_(by, 80), Source: pdClean_(source, 200), Rows: String(rows), New: String(nNew), Updated: String(nUpd), Notes: pdClean_(notes, 4000) });
  return id;
}

/* ---------- read everything ---------- */
function pdSessionPublic_(r) {
  return { sessionKey: r['Session Key'], vin: r.VIN, plate: r['License Plate'], ymm: r.YMM, status: r.Status, csvGrade: r['PAVE Grade'] === '' ? null : Number(r['PAVE Grade']),
    station: r.Station, csvFcs: r['PAVE FCS'] === '' ? null : Number(r['PAVE FCS']), hasNewDamage: r['Has New Damage'] === 'Yes', groundingRisk: r['Grounding Risk'] === 'Yes',
    createdAt: r['Created At'], firstImport: r['First Import'], completedImport: r['Completed Import'] };
}
function pdReportPublic_(r) {
  return { sessionKey: r['Session Key'], parsedAt: r['Parsed At'], parserVersion: r['Parser Version'], grade: r.Grade === '' ? null : Number(r.Grade),
    fcsTotal: r['FCS Total'] === '' ? null : Number(r['FCS Total']), priorityDetected: r.Priority === 'Yes', groundingRisk: r['Grounding Risk'] === 'Yes',
    prevSessionKey: r['Previous Session'], prevInspectionDate: r['Previous Inspection'], inspectionDate: r['Inspection Date'], ymm: r.YMM, damages: pdJson_(r.Damages, []), warnings: pdJson_(r.Warnings, []) };
}
function pdData_() {
  var sessions = pdRead_('sessions').rows.filter(function (r) { return r['Session Key']; }).map(pdSessionPublic_);
  var reports = {}; pdRead_('reports').rows.forEach(function (r) { if (r['Session Key']) reports[r['Session Key']] = pdReportPublic_(r); });
  var fleet = pdRead_('fleet').rows.filter(function (r) { return r.VIN; }).map(function (r) {
    return { vin: r.VIN, station: r.Station, name: r['Vehicle Name'], plate: r['License Plate'], make: r.Make, model: r.Model, year: r.Year === '' ? null : Number(r.Year),
      ownershipType: r['Ownership Type'], type: r.Type, serviceType: r['Service Type'], startDate: r['Ownership Start'], status: r.Status, operationalStatus: r['Operational Status'] };
  });
  var triage = {}; pdRead_('triage').rows.forEach(function (r) {
    if (!r.VIN) return;
    triage[r.VIN] = { bucket: r.Bucket, owner: r.Owner, shop: r.Shop, targetDate: r['Target Date'], notes: r['Plan Notes'], lscInvoice: r['LSC Invoice'] === 'Yes',
      quote: r.Quote === '' ? null : Number(r.Quote), overrides: pdJson_(r.Overrides, {}), updatedBy: r['Updated By'], updatedAt: r['Updated At'] };
  });
  var costs = {}; Object.keys(PaveCore.DEFAULT_COSTS).forEach(function (k) { costs[k] = PaveCore.DEFAULT_COSTS[k]; });
  var costsEdited = false, costsMeta = {};
  pdRead_('costs').rows.forEach(function (r) { var k = r.Group + '|' + r.Method; if (r.Group && r['Typical Cost'] !== '' && isFinite(Number(r['Typical Cost']))) { costs[k] = Number(r['Typical Cost']); costsEdited = true; costsMeta = { by: r['Updated By'], at: r['Updated At'] }; } });
  var imports = pdRead_('imports').rows.filter(function (r) { return r['Import ID']; });
  var lastSess = imports.filter(function (r) { return r.Kind === 'PAVE CSV' || r.Kind === 'Folder: PAVE CSV' || r.Kind === 'Bundle'; }).pop() || null;
  var lastFleet = imports.filter(function (r) { return /Fleet/.test(r.Kind); }).pop() || null;
  var newKeys = lastSess ? sessions.filter(function (s) { return s.completedImport === lastSess['Import ID']; }).map(function (s) { return s.sessionKey; }) : [];
  var pub = function (r) { return r ? { id: r['Import ID'], at: r.At, kind: r.Kind, by: r.By, source: r.Source, rows: Number(r.Rows) || 0, 'new': Number(r.New) || 0, updated: Number(r.Updated) || 0, notes: r.Notes } : null; };
  return { ok: true, version: PD_VERSION, now: pdNow_(), settings: pdSettings_(), sessions: sessions, reports: reports, fleet: fleet, triage: triage,
    costs: costs, costsEdited: costsEdited, costsMeta: costsMeta, newKeys: newKeys, lastImport: pub(lastSess), lastFleetImport: pub(lastFleet),
    imports: imports.slice(-15).reverse().map(pub) };
}

/* ---------- imports ---------- */
function pdImportSessionsCore_(csv, source, by, kind) {
  if (typeof csv !== 'string' || !csv) return { ok: false, error: 'No CSV text.' };
  if (csv.length > PD_MAX_CSV) return { ok: false, error: 'CSV is larger than 3 MB.' };
  var parsed = PaveCore.parsePaveCsv(csv);
  if (!parsed.isPave) return { ok: false, error: parsed.warnings[0] || 'Not a PAVE export.' };
  var t = pdRead_('sessions'), byKey = {};
  t.rows.forEach(function (r) { if (r['Session Key']) byKey[r['Session Key']] = r; });
  var importId = pdLogImport_(kind || 'PAVE CSV', by, source, parsed.sessions.length, 0, 0, '(running)');
  var now = pdNow_(), nNew = 0, nUpd = 0, newCompleted = [], out = [], seen = {};
  parsed.sessions.forEach(function (s) {
    if (seen[s.sessionKey]) return; seen[s.sessionKey] = 1;
    var r = byKey[s.sessionKey], isNew = !r;
    if (isNew) { r = { 'First Import': importId }; nNew++; }
    var wasCompleted = r.Status === 'Completed';
    var next = {
      'Session Key': s.sessionKey, VIN: s.vin, 'License Plate': s.plate, YMM: s.ymm, Status: s.status, 'PAVE Grade': s.csvGrade === null ? '' : String(s.csvGrade),
      Station: s.station, 'PAVE FCS': pdNumOrBlank_(s.csvFcs), 'Has New Damage': s.hasNewDamage ? 'Yes' : 'No', 'Grounding Risk': s.groundingRisk ? 'Yes' : 'No',
      'Created At': s.createdAt || r['Created At'] || ''
    };
    var changed = isNew || Object.keys(next).some(function (k) { return String(r[k] || '') !== String(next[k]); });
    if (!changed) return;
    Object.keys(next).forEach(function (k) { r[k] = next[k]; });
    if (s.status === 'Completed' && !wasCompleted) { r['Completed Import'] = importId; newCompleted.push(s.sessionKey); }
    if (!isNew) nUpd++;
    r['Updated At'] = now;
    out.push(r);
  });
  pdWriteMany_(t, out);
  // finish the log row
  var it = pdRead_('imports'), row = it.rows.filter(function (r) { return r['Import ID'] === importId; })[0];
  if (row) { row.New = String(newCompleted.length); row.Updated = String(nUpd); row.Notes = pdClean_(nNew + ' new session(s), ' + newCompleted.length + ' newly Completed. ' + parsed.warnings.slice(0, 10).join(' '), 4000); pdWriteRow_(it, row, row._row); }
  return { ok: true, importId: importId, rows: parsed.sessions.length, newSessions: nNew, updated: nUpd, newKeys: newCompleted, warnings: parsed.warnings };
}
function pdImportSessions_(body) { return pdImportSessionsCore_(body.csv, body.fileName || 'upload', body.by, 'PAVE CSV'); }

function pdImportFleetCore_(csv, source, by, kind) {
  if (typeof csv !== 'string' || !csv) return { ok: false, error: 'No CSV text.' };
  if (csv.length > PD_MAX_CSV) return { ok: false, error: 'CSV is larger than 3 MB.' };
  var tbl = PaveCore.csvObjects(csv);
  if (!PaveCore.isFleetCsv(tbl.headers)) return { ok: false, error: 'Not a Cortex Vehicles export: needs vin and ownershipType columns.' };
  var res = PaveCore.parseFleetRows(tbl.rows);
  if (!res.vans.length) return { ok: false, error: 'No vehicles in the file.' };
  // A fleet export covers whole stations: replace those stations' rows, keep other stations.
  var t = pdRead_('fleet'), stations = {};
  res.vans.forEach(function (v) { stations[v.station] = 1; });
  var keep = t.rows.filter(function (r) { return r.VIN && !stations[r.Station]; });
  var now = pdNow_(), byVin = {};
  res.vans.forEach(function (v) { byVin[v.vin] = v; });
  var rows = keep.map(function (r) { var o = {}; t.head.forEach(function (h) { o[h] = r[h]; }); return o; }).concat(Object.keys(byVin).map(function (k) {
    var v = byVin[k];
    return { VIN: v.vin, Station: v.station, 'Vehicle Name': v.name, 'License Plate': v.plate, Make: v.make, Model: v.model, Year: v.year === null ? '' : String(v.year),
      'Ownership Type': v.ownershipType, Type: v.type, 'Service Type': v.serviceType, 'Ownership Start': v.startDate, Status: v.status, 'Operational Status': v.operationalStatus, 'Imported At': now };
  }));
  var sh = t.sheet, last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, t.head.length).clearContent();
  if (rows.length) { var rg = sh.getRange(2, 1, rows.length, t.head.length); rg.setNumberFormat('@'); rg.setValues(rows.map(function (o) { return pdRowVals_(t, o); })); }
  var own = pdSettings_().ownershipTypes, inScope = res.vans.filter(function (v) { return own.indexOf(v.ownershipType) >= 0; }).length;
  var id = pdLogImport_(kind || 'Fleet CSV', by, source, res.vans.length, inScope, 0, 'Stations ' + Object.keys(stations).join(', ') + '. ' + inScope + ' in scope (' + own.join(', ') + ').');
  return { ok: true, importId: id, vans: res.vans.length, inScope: inScope, stations: Object.keys(stations), warnings: res.warnings };
}
function pdImportFleet_(body) { return pdImportFleetCore_(body.csv, body.fileName || 'upload', body.by, 'Fleet CSV'); }

/* ---------- parsed condition reports ---------- */
function pdCleanReport_(r) {
  if (!r || typeof r !== 'object') return null;
  var key = String(r.sessionKey || '').toUpperCase();
  if (!/^[A-Z]{2,8}-[A-Z0-9]{6,16}$/.test(key)) return null;
  var ds = (Array.isArray(r.damages) ? r.damages : []).slice(0, PD_MAX_DAMAGES).map(function (d) {
    var inc = !!d.included, sc = Number(d.score);
    return { id: pdClean_(d.id, 6), component: pdClean_(d.component, 80), damageType: pdClean_(d.damageType, 80), severity: pdClean_(d.severity, 60),
      method: pdClean_(d.method, 40), score: inc || !isFinite(sc) || d.score === null || d.score === '' ? null : Math.max(0, Math.min(10, Math.round(sc))),
      included: inc, priority: !!d.priority, isNew: !!d.isNew };
  });
  var num = function (v, lo, hi) { var n = Number(v); return v === null || v === '' || v === undefined || !isFinite(n) ? null : Math.max(lo, Math.min(hi, Math.round(n))); };
  var rep = { sessionKey: key, grade: num(r.grade, 0, 5), fcsTotal: num(r.fcsTotal, 0, 999), priorityDetected: !!r.priorityDetected, groundingRisk: !!r.groundingRisk,
    prevSessionKey: /^[A-Z]{2,8}-[A-Z0-9]{6,16}$/.test(String(r.prevSessionKey || '')) ? String(r.prevSessionKey) : '',
    prevInspectionDate: pdClean_(r.prevInspectionDate, 60), inspectionDate: pdClean_(r.inspectionDate, 60), ymm: pdClean_(r.ymm, 80), damages: ds,
    warnings: (Array.isArray(r.warnings) ? r.warnings : []).slice(0, 10).map(function (w) { return pdClean_(w, 300); }), parserVersion: pdClean_(r.parserVersion, 20) };
  rep.fcsRows = PaveCore.reportFcs(rep);
  return rep;
}
function pdSaveParsedCore_(list) {
  if (!Array.isArray(list) || !list.length) return { ok: false, error: 'No reports.' };
  if (list.length > PD_MAX_REPORTS) return { ok: false, error: 'At most ' + PD_MAX_REPORTS + ' reports per call.' };
  var t = pdRead_('reports'), byKey = {}, now = pdNow_(), saved = [], skipped = 0, out = [];
  t.rows.forEach(function (r) { if (r['Session Key']) byKey[r['Session Key']] = r; });
  list.forEach(function (raw) {
    var rep = pdCleanReport_(raw); if (!rep) { skipped++; return; }
    var r = byKey[rep.sessionKey] || {};
    r['Session Key'] = rep.sessionKey; r['Parsed At'] = now; r['Parser Version'] = rep.parserVersion; r.Grade = rep.grade === null ? '' : String(rep.grade);
    r['FCS Total'] = rep.fcsTotal === null ? '' : String(rep.fcsTotal); r['FCS Rows'] = String(rep.fcsRows); r.Priority = rep.priorityDetected ? 'Yes' : 'No';
    r['Grounding Risk'] = rep.groundingRisk ? 'Yes' : 'No'; r['Previous Session'] = rep.prevSessionKey; r['Previous Inspection'] = rep.prevInspectionDate; r['Inspection Date'] = rep.inspectionDate; r.YMM = rep.ymm;
    r.Damages = JSON.stringify(rep.damages); r.Warnings = JSON.stringify(rep.warnings);
    if (r.Damages.length > PD_LONG.Damages) { skipped++; return; }
    if (!byKey[rep.sessionKey]) byKey[rep.sessionKey] = r;
    if (out.indexOf(r) < 0) out.push(r);
    saved.push(rep.sessionKey);
  });
  pdWriteMany_(t, out);
  return { ok: true, saved: saved, skipped: skipped };
}
function pdSaveParsed_(body) { return pdSaveParsedCore_(body.reports); }

/* ---------- triage and costs ---------- */
function pdSaveTriage_(body) {
  var vin = PaveCore.normVin(body.vin);
  if (!vin || vin.length < 11) return { ok: false, error: 'Missing VIN.' };
  var by = pdClean_(body.by, 80);
  if (!by) return { ok: false, error: 'Enter your name (Updated by) before saving.' };
  if (body.bucket != null && body.bucket !== '' && PaveCore.BUCKETS.indexOf(body.bucket) < 0) return { ok: false, error: 'Unknown bucket.' };
  if (body.targetDate != null && body.targetDate !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(body.targetDate))) return { ok: false, error: 'Target date must be YYYY-MM-DD.' };
  var t = pdRead_('triage'), r = t.rows.filter(function (x) { return x.VIN === vin; })[0] || { VIN: vin };
  if (body.bucket != null) r.Bucket = body.bucket;
  if (body.owner != null) r.Owner = pdClean_(body.owner, 80);
  if (body.shop != null) r.Shop = pdClean_(body.shop, 120);
  if (body.targetDate != null) r['Target Date'] = String(body.targetDate);
  if (body.notes != null) r['Plan Notes'] = String(body.notes).replace(/\r\n?/g, '\n').slice(0, 4000);
  if (body.lscInvoice != null) r['LSC Invoice'] = body.lscInvoice ? 'Yes' : 'No';
  if (body.quote != null) r.Quote = pdNumOrBlank_(body.quote);
  if (body.overrides != null) {
    var ov = {}, src = body.overrides || {};
    Object.keys(src).slice(0, 60).forEach(function (k) { var v = Number(src[k]); if (src[k] !== '' && src[k] !== null && isFinite(v) && v >= 0) ov[PaveCore.componentKey(k).slice(0, 80)] = Math.round(v * 100) / 100; });
    r.Overrides = JSON.stringify(ov);
  }
  r['Updated By'] = by; r['Updated At'] = pdNow_();
  pdWriteRow_(t, r, r._row);
  return { ok: true, vin: vin, triage: { bucket: r.Bucket || '', owner: r.Owner || '', shop: r.Shop || '', targetDate: r['Target Date'] || '', notes: r['Plan Notes'] || '',
    lscInvoice: r['LSC Invoice'] === 'Yes', quote: r.Quote === '' || r.Quote == null ? null : Number(r.Quote), overrides: pdJson_(r.Overrides, {}), updatedBy: by, updatedAt: r['Updated At'] } };
}
function pdSaveCosts_(body) {
  var by = pdClean_(body.by, 80);
  if (!by) return { ok: false, error: 'Enter your name (Updated by) before saving.' };
  var src = body.costs || {}, t = pdRead_('costs'), now = pdNow_(), out = [], n = 0;
  Object.keys(src).forEach(function (k) {
    var p = k.split('|'); if (p.length !== 2 || PaveCore.GROUPS.indexOf(p[0]) < 0 || PaveCore.METHODS.indexOf(p[1]) < 0) return;
    var v = Number(src[k]); if (!isFinite(v) || v < 0 || v > 100000) return;
    var r = t.rows.filter(function (x) { return x.Group === p[0] && x.Method === p[1]; })[0] || { Group: p[0], Method: p[1] };
    r['Typical Cost'] = String(Math.round(v * 100) / 100); r['Updated By'] = by; r['Updated At'] = now;
    if (!r._row) t.rows.push(r);
    out.push(r); n++;
  });
  if (!n) return { ok: false, error: 'No valid costs.' };
  pdWriteMany_(t, out);
  return { ok: true, saved: n };
}

/* ---------- editor-only: setup and Drive folder import ---------- */
function paveDamageSetup() {
  Object.keys(PD_TABS).forEach(function (k) { pdRead_(k); });
  return 'PAVE Damage tabs ready in ' + pdBook_().getName();
}
/** Imports every new file in PAVE_IMPORT_FOLDER_ID: PAVE Export CSVs, Cortex Vehicles CSVs and pave-bundle JSON files made by
 *  box/pave-import.mjs. Files already imported (recorded by file id on PaveImports) are skipped. Nothing in Drive is changed.
 *  NOT scheduled. To automate later, add a time-driven trigger for this function (see HANDOFF). */
function paveImportFolder() {
  var folderId = pdProp_('PAVE_IMPORT_FOLDER_ID');
  if (!folderId) throw new Error('Set the Script Property PAVE_IMPORT_FOLDER_ID first.');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var done = {}; pdRead_('imports').rows.forEach(function (r) { var m = String(r.Source || '').match(/\[([A-Za-z0-9_-]{10,})\]$/); if (m) done[m[1]] = 1; });
    var files = DriveApp.getFolderById(folderId).getFiles(), list = [];
    while (files.hasNext()) list.push(files.next());
    list.sort(function (a, b) { return a.getDateCreated() - b.getDateCreated(); });
    var log = [];
    list.forEach(function (f) {
      var id = f.getId(), name = f.getName(); if (done[id]) return;
      var src = name + ' [' + id + ']', res;
      try {
        if (/\.json$/i.test(name)) {
          var b = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
          if (!b || b.type !== 'pave-bundle') { log.push(name + ': not a pave-bundle'); return; }
          res = { ok: true };
          if (b.fleetCsv) { var rf = pdImportFleetCore_(b.fleetCsv, src, 'Drive folder', 'Folder: Fleet CSV'); log.push(name + ' fleet: ' + (rf.ok ? rf.vans + ' vans' : rf.error)); }
          if (b.csv) { var rs = pdImportSessionsCore_(b.csv, src, 'Drive folder', 'Bundle'); log.push(name + ' sessions: ' + (rs.ok ? rs.rows + ' rows, ' + rs.newKeys.length + ' new' : rs.error)); }
          if (b.parsed && b.parsed.length) {
            for (var i = 0; i < b.parsed.length; i += PD_MAX_REPORTS) { var rp = pdSaveParsedCore_(b.parsed.slice(i, i + PD_MAX_REPORTS)); log.push(name + ' reports: ' + (rp.ok ? rp.saved.length : rp.error)); }
          }
          if (!b.csv && !b.fleetCsv) pdLogImport_('Folder: Bundle', 'Drive folder', src, (b.parsed || []).length, 0, 0, 'reports only');
          return;
        }
        if (/\.csv$/i.test(name) || f.getMimeType() === 'text/csv') {
          var text = f.getBlob().getDataAsString('UTF-8'), hdr = PaveCore.csvObjects(text.split(/\r?\n/).slice(0, 2).join('\n')).headers;
          res = PaveCore.isFleetCsv(hdr) ? pdImportFleetCore_(text, src, 'Drive folder', 'Folder: Fleet CSV') : pdImportSessionsCore_(text, src, 'Drive folder', 'Folder: PAVE CSV');
          log.push(name + ': ' + (res.ok ? 'imported' : res.error));
          if (!res.ok) pdLogImport_('Folder: skipped', 'Drive folder', src, 0, 0, 0, res.error);
          return;
        }
        pdLogImport_('Folder: skipped', 'Drive folder', src, 0, 0, 0, 'Not a CSV or JSON bundle (convert .xlsx with the box helper).');
        log.push(name + ': skipped');
      } catch (err) { log.push(name + ': ' + err); }
    });
    Logger.log(log.join('\n') || 'Nothing new.');
    return log;
  } finally { lock.releaseLock(); }
}
