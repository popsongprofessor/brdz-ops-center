/**
 * BRDZ Collector Sink: the only way the Mac mini collector writes to Google Sheets.
 * Deploy as a web app (Execute as: me (brdzstummec), Who has access: Anyone). Not deployed yet; needs Clifford's OK.
 * Script properties (Project settings > Script properties):
 *   SINK_KEY        long random key, also in the collector's .env (never in code)
 *   ALLOWED_SHEETS  comma-separated spreadsheet ids this sink may write (e.g. the BRDZ DVIC Data id)
 */
function doPost(e) {
  var out;
  try {
    var body = JSON.parse(e.postData.contents);
    var props = PropertiesService.getScriptProperties();
    var key = props.getProperty('SINK_KEY');
    if (!key || body.key !== key) return json({ ok: false, error: 'bad key' });
    var allowed = String(props.getProperty('ALLOWED_SHEETS') || '').split(',').map(function (s) { return s.trim(); });
    if (allowed.indexOf(body.sheetId) < 0) return json({ ok: false, error: 'sheet not allowed' });
    var lock = LockService.getScriptLock(); lock.waitLock(30000);
    try {
      var ss = SpreadsheetApp.openById(body.sheetId), done = 0;
      (body.ops || []).forEach(function (op) { apply(ss, op); done++; });
      out = { ok: true, ops: done };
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
  } else if (op.op === 'upsertRow') {
    var data = sh.getDataRange().getValues(), col = op.keyCol || 0, at = -1;
    for (var i = 1; i < data.length; i++) if (String(data[i][col]).toUpperCase() === String(op.key).toUpperCase()) { at = i + 1; break; }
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
