/**
 * BRDZ Collector Sink: the only way the Mac mini collector writes to Google Sheets.
 * Deploy as a web app (Execute as: me (brdzstummec), Who has access: Anyone). Not deployed yet; needs Clifford's OK.
 * Script properties (Project settings > Script properties):
 *   SINK_KEY        long random key, also in the collector's .env (never in code)
 *   ALLOWED_SHEETS  comma-separated spreadsheet ids this sink may write (e.g. the BRDZ DVIC Data id)
 *   READ_SHEETS     comma-separated spreadsheet ids it may only read (e.g. the sign-out sheets, the scorecard)
 *   REPORT_TO       the one address the weekly Ops Manager report is emailed to (needs the "send email as you" permission)
 *   DISPATCH_REPORT_TO  comma-separated addresses for the daily Dispatcher checklist report (body.email.list = 'dispatcher'), only that report
 */
function doPost(e) {
  var out;
  try {
    var body = JSON.parse(e.postData.contents);
    var props = PropertiesService.getScriptProperties();
    var key = props.getProperty('SINK_KEY');
    if (!key || body.key !== key) return json({ ok: false, error: 'bad key' });
    if (body.email) {
      var id = String(body.email.id || ''), list = body.email.list || '';
      if (list && (list !== 'dispatcher' || !/^DII[45]:/.test(id))) return json({ ok: false, error: 'unknown report' });
      var toProp = list ? 'DISPATCH_REPORT_TO' : 'REPORT_TO', lastProp = list ? 'DISPATCH_LAST_' + id.slice(0, 4) : 'REPORT_LAST';
      var to = props.getProperty(toProp);
      if (!to) return json({ ok: false, error: toProp + ' is not set' });
      if (id && props.getProperty(lastProp) === id) return json({ ok: true, emailed: true, already: true });
      MailApp.sendEmail({ to: to, subject: String(body.email.subject || '').slice(0, 200), body: String(body.email.text || ''), htmlBody: String(body.email.html || ''), name: 'BRDZ Ops Center' });
      if (id) props.setProperty(lastProp, id);
      return json({ ok: true, emailed: true });
    }
    var allowed = String(props.getProperty('ALLOWED_SHEETS') || '').split(',').map(function (s) { return s.trim(); });
    var readOnly = String(props.getProperty('READ_SHEETS') || '').split(',').map(function (s) { return s.trim(); });
    var onlyReads = (body.ops || []).every(function (op) { return op.op === 'read'; });
    if (allowed.indexOf(body.sheetId) < 0 && !(onlyReads && readOnly.indexOf(body.sheetId) >= 0)) return json({ ok: false, error: 'sheet not allowed' });
    var lock = LockService.getScriptLock(); lock.waitLock(30000);
    try {
      var ss = SpreadsheetApp.openById(body.sheetId), results = [];
      (body.ops || []).forEach(function (op) { results.push(apply(ss, op) || null); });
      SpreadsheetApp.flush();   // write now, so a Sheets error comes back as JSON instead of failing after doPost returns
      out = { ok: true, ops: results.length, results: results };
    } finally { lock.releaseLock(); }
  } catch (err) { out = { ok: false, error: String(err && err.message || err) }; }
  return json(out);
}

function apply(ss, op) {
  var sh = ss.getSheetByName(op.tab);
  if (!sh) throw new Error('no tab ' + op.tab);
  if (op.op === 'replaceRows') {
    var start = op.startRow || 2, vals = op.values || [], width = op.width || (vals[0] ? vals[0].length : sh.getLastColumn());
    if (vals.length) raw(sh.getRange(start, 1, vals.length, width), vals.map(function (r) { return pad(r, width); }));
    var lastRow = sh.getLastRow(), clearFrom = start + vals.length;
    if (lastRow >= clearFrom) sh.getRange(clearFrom, 1, lastRow - clearFrom + 1, width).clearContent();
  } else if (op.op === 'read') {
    return { values: sh.getDataRange().getDisplayValues() };
  } else if (op.op === 'upsertRow') {
    // key: one column (keyCol + key) or several (keyCols + keys), compared as text, case-insensitive
    var data = sh.getDataRange().getDisplayValues(), cols = op.keyCols || [op.keyCol || 0], keys = op.keys || [op.key], at = -1;
    for (var i = 1; i < data.length && at < 0; i++) {
      var hit = cols.every(function (c, k) { return String(data[i][c]).toUpperCase() === String(keys[k]).toUpperCase(); });
      if (hit) at = i + 1;
    }
    if (at < 0) at = Math.max(sh.getLastRow(), 1) + 1;
    raw(sh.getRange(at, 1, 1, op.row.length), [op.row]);
  } else if (op.op === 'appendRows') {
    if (op.values && op.values.length) raw(sh.getRange(sh.getLastRow() + 1, 1, op.values.length, op.values[0].length), op.values);
  } else throw new Error('unknown op ' + op.op);
}
// Like the Sheets API's RAW input (what Grok used): text stays text (dates, times, "0012" are not converted), numbers stay numbers.
function raw(range, vals) {
  range.setNumberFormats(vals.map(function (r) { return r.map(function (v) { return typeof v === 'number' ? 'General' : '@'; }); }));
  range.setValues(vals);
}
function pad(r, n) { r = r.slice(0, n); while (r.length < n) r.push(''); return r; }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
