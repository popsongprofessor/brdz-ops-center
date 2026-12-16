/* UNUSED. The EDV map uses a link-shared Google Sheet, not this script. Do not deploy. See UNUSED.md. */
/* ============================================================
   BRDZ EDV Map Data: private store for the Operations Center "EDV Mileage Map" tool.
   Same design as the DVIC store (dvic/apps-script/Code.gs): private sheet owned by Clifford,
   web app that only answers requests carrying a key from Script Properties.
     PORTAL_KEY - pasted into the EDV Code Block (behind the page password): read today's map
     WRITE_KEY  - Lucy's morning routine: write the day's snapshot
   It does NOT touch the existing Offer Forecast script, the "BRDZ Ops Center Data" sheet, or the DVIC project.
   Deploy as Web app: Execute as = Me (Clifford), Who has access = Anyone.
   Run setup() once from the editor; it creates the sheet "BRDZ EDV Map Data (private)" and both keys.
   Stored: route codes, planned miles, route center points, van names, VIN last 4, charge readings.
   Never stored: driver names, transporter IDs, full VINs, van GPS.
   ============================================================ */

var TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
var KEEP_LOG_ROWS = 500;

function setup() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('SHEET_ID'), ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else { ss = SpreadsheetApp.create('BRDZ EDV Map Data (private)'); p.setProperty('SHEET_ID', ss.getId()); }
  ensure_(ss, 'Latest', ['station', 'date', 'builtAt', 'revision', 'json']);
  ensure_(ss, 'Log', ['at', 'action', 'detail']);
  ['PORTAL_KEY', 'WRITE_KEY'].forEach(function (k) {
    if (!p.getProperty(k)) p.setProperty(k, Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8));
  });
  Logger.log('Sheet: ' + ss.getUrl() + '  (keys are in Project Settings > Script Properties)');
}
function ensure_(ss, name, head) { var sh = ss.getSheetByName(name) || ss.insertSheet(name); if (sh.getLastRow() === 0) sh.appendRow(head); return sh; }
function sheet_(name) { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')).getSheetByName(name); }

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
var ALLOWED = { latest: ['portal', 'writer'], snapshot: ['writer'] };
function handle_(q) {
  var role = role_(String(q.key || '')), action = String(q.action || 'latest');
  if (!role) return out_({ ok: false, error: 'unauthorized' });
  if (!ALLOWED[action] || ALLOWED[action].indexOf(role) < 0) return out_({ ok: false, error: 'not allowed' });
  var lock = LockService.getScriptLock();
  if (action !== 'latest') lock.waitLock(20000);
  try {
    if (action === 'latest') return out_(latest_(q));
    return out_(snapshot_(q));
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err).slice(0, 200) });
  } finally { if (action !== 'latest') lock.releaseLock(); }
}

function today_(st) { return Utilities.formatDate(new Date(), TZ[st], 'yyyy-MM-dd'); }
function noRouteDay_(iso) {
  var p = iso.split('-'), y = +p[0], m = +p[1], d = +p[2];
  if (m === 7 && d === 4) return 'Independence Day';
  if (m === 12 && d === 25) return 'Christmas Day';
  if (m === 12 && d === 26) return 'the day after Christmas';
  if (m === 1 && d === 1) return "New Year's Day";
  if (m === 11) { var f = new Date(Date.UTC(y, 10, 1)).getUTCDay(); if (d === 1 + ((4 - f + 7) % 7) + 21) return 'Thanksgiving Day'; }
  return '';
}
function station_(s) { s = String(s || '').toUpperCase(); if (!TZ[s]) throw new Error('bad station'); return s; }
function log_(action, detail) {
  try { var sh = sheet_('Log'); sh.appendRow([new Date().toISOString(), action, String(detail || '').slice(0, 300)]);
        if (sh.getLastRow() > KEEP_LOG_ROWS + 50) sh.deleteRows(2, 50); } catch (e) {}
}

/* Current day only: returns the snapshot only if it is for today's station-local date. */
function latest_(q) {
  var st = station_(q.station), day = today_(st), snap = null;
  var v = sheet_('Latest').getDataRange().getValues(); v.shift();
  v.forEach(function (r) { if (r[0] === st && String(r[1]) === day) { try { snap = JSON.parse(r[4]); } catch (e) {} } });
  return { ok: true, station: st, date: day, noRouteDay: noRouteDay_(day), snapshot: snap, serverTime: new Date().toISOString() };
}

/* Only successful snapshots are accepted ("nothing in the portal" on failure). One row per station: overwrite. */
function snapshot_(q) {
  var s = q.snapshot; if (typeof s === 'string') s = JSON.parse(s);
  if (!s || s.v !== 1 || s.status !== 'ok') throw new Error('bad snapshot');
  var st = station_(s.station);
  if (String(s.date) !== today_(st)) throw new Error('snapshot is not for today');
  if (!s.routes || !s.routes.length || !s.stats) throw new Error('snapshot has no routes');
  var json = JSON.stringify(s);
  if (/"(vin|transporterId|driverName|firstName|lastName|latitude|longitude)"\s*:/i.test(json)) throw new Error('snapshot contains a forbidden field');
  if (json.length > 48000) throw new Error('snapshot too large');
  var sh = sheet_('Latest'), v = sh.getDataRange().getValues(), at = -1;
  for (var i = 1; i < v.length; i++) if (v[i][0] === st) at = i;
  var row = [st, s.date, s.builtAt, s.revision || 1, json];
  if (at >= 1) sh.getRange(at + 1, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  log_('snapshot', st + ' ' + s.date + ' rev ' + (s.revision || 1) + ' routes ' + s.routes.length);
  return { ok: true };
}
