/**
 * BRDZ Operations Center · Planning → Van Planning  (server side)
 * Add this as a NEW file (e.g. "VanTool.gs") in the SAME Apps Script project as the existing Operations Center web app.
 * All names are prefixed vt / vanTool so nothing collides with the existing code or the Driver tool.
 *
 * Hook lines (add to the existing handlers AFTER their key check):
 *   doGet:  if (e.parameter.action === 'vans')       return vanToolGet_(e);
 *           if (e.parameter.action === 'vansState')  return vanToolStateGet_(e);
 *   doPost: if (body.type === 'vansState')           return vanToolStatePost_(body);
 *           if (body.type === 'vansNote')            return vanToolNotePost_(body);
 *
 * Reads (never writes):  BRDZ Ops Center Data → "Weekly Routes", optional "Route Commitments", optional "Van List"
 *                        Fleet P&L → "DII5 P&L" / "DII4 P&L" (past weeks)
 * Writes only:           BRDZ Ops Center Data → "Van Planning" tab (created on first save):
 *                        A1 = state JSON {version, savedAt, savedBy, stations}, rows 3+ = notes (id, station, week, author, at, text)
 */
var VT_DATA_ID     = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY';   // BRDZ Ops Center Data
var VT_FLEET_PL_ID = '1jFe8slxvjPXwp_EZowukr8WZPdswbl1pZQ32hfMnCCs';   // Fleet P&L
var VT_TAB         = 'Van Planning';
var VT_NOTE_HEAD   = ['id', 'station', 'week', 'author', 'at', 'text'];

/* ---------- endpoints ---------- */
function vanToolGet_(e) {
  try { return vtJson_({ ok: true, data: vtReadInputs_() }); }
  catch (err) { return vtJson_({ ok: false, error: String(err && err.message || err) }); }
}
function vanToolStateGet_(e) {
  try { return vtJson_({ ok: true, data: vtReadAll_() }); }
  catch (err) { return vtJson_({ ok: false, error: String(err && err.message || err) }); }
}
function vanToolStatePost_(body) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var res = vtApplySave_(vtReadState_(), body, new Date().toISOString());
    if (res.ok) vtWriteState_(res.state);
    if (res.ok) res.state.notes = vtReadNotes_();
    if (!res.ok && res.current) res.current.notes = vtReadNotes_();
    return vtJson_(res);
  } catch (err) { return vtJson_({ ok: false, error: String(err && err.message || err) }); }
  finally { try { lock.releaseLock(); } catch (e2) {} }
}
function vanToolNotePost_(body) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var sh = vtSheet_();
    if (body.op === 'delete') {
      var vals = sh.getLastRow() >= 3 ? sh.getRange(3, 1, sh.getLastRow() - 2, 1).getValues() : [];
      for (var i = vals.length - 1; i >= 0; i--) if (String(vals[i][0]) === String(body.id)) sh.deleteRow(i + 3);
    } else {
      var n = vtCleanNote_(body.note, new Date().toISOString());
      if (!n) return vtJson_({ ok: false, error: 'Empty note.' });
      sh.appendRow(VT_NOTE_HEAD.map(function (k) { return n[k]; }));
    }
    return vtJson_({ ok: true, notes: vtReadNotes_() });
  } catch (err) { return vtJson_({ ok: false, error: String(err && err.message || err) }); }
  finally { try { lock.releaseLock(); } catch (e2) {} }
}

/* ---------- pure helpers (Node-tested) ---------- */
/** Version check: a stale tab (baseVersion behind the sheet) gets {ok:false, conflict:true, current} instead of overwriting. */
function vtApplySave_(cur, body, nowIso) {
  cur = cur || { version: 0, stations: {} };
  var base = Number(body.baseVersion || 0), have = Number(cur.version || 0);
  if (base !== have && !body.force) return { ok: false, conflict: true, error: 'Someone saved a newer version.', current: cur };
  var data = body.data || {};
  var next = { version: have + 1, savedAt: nowIso, savedBy: String(body.by || 'Unknown').slice(0, 60), stations: {} };
  var src = data.stations || {};
  ['DII5', 'DII4'].forEach(function (s) { next.stations[s] = src[s] !== undefined ? src[s] : ((cur.stations || {})[s] || null); });
  var len = JSON.stringify(next).length;
  if (len > 45000) return { ok: false, error: 'State is too large to save (' + len + ' chars).' };
  return { ok: true, state: next };
}
function vtCleanNote_(n, nowIso) {
  n = n || {};
  var text = String(n.text || '').trim().slice(0, 2000);
  if (!text) return null;
  return { id: 'n' + Date.parse(nowIso) + Math.floor(Math.random() * 1000), station: n.station === 'DII4' ? 'DII4' : 'DII5',
           week: String(n.week || '').slice(0, 4), author: String(n.author || 'Unknown').slice(0, 60), at: nowIso, text: text };
}
/** Parse a label-in-column-A weekly P&L tab (rows = metrics, columns = W2, W3, …). Keeps weeks with vans present. */
function vtParsePL_(values) {
  if (!values || !values.length) return [];
  var head = values[0], rows = {};
  values.forEach(function (r) { var k = String(r[0] || '').trim().toLowerCase(); if (k && !rows[k]) rows[k] = r; });
  function pick(label) { var k = Object.keys(rows).filter(function (x) { return x.indexOf(label) === 0; })[0]; return k ? rows[k] : []; }
  function money(v) { if (typeof v === 'number') return v; var s = String(v || '').replace(/[$,\s]/g, ''); var neg = /^-|\(/.test(s); s = s.replace(/[()\-]/g, ''); var x = parseFloat(s); return isFinite(x) ? (neg ? -x : x) : 0; }
  var R = { maxRoutes: pick('max routes'), vansPresent: pick('vans present'), edv: pick('wheels edv'), std: pick('wheels/element standard'), cdv: pick('wheels cdv'),
            lmr: pick('lmr/amazon rental'), budget: pick('budget'), merchants: pick('merchants'), hertz: pick('hertz'), enterprise: pick('enterprise'), uhaul: pick('uhaul'),
            owned: pick('owned'), insured: pick('vans on insurance'), afs: pick('adjusted afs'), sheetNet: pick('net') };
  var out = [];
  for (var c = 1; c < head.length; c++) {
    var code = String(head[c] || '').trim(); if (!/^W\d+$/i.test(code)) continue;
    var vp = money(R.vansPresent[c]); if (!vp) continue;
    out.push({ code: code.toUpperCase().replace(/^W(\d)$/, 'W0$1'), vansPresent: vp, edv: money(R.edv[c]), std: money(R.std[c]), cdv: money(R.cdv[c]), lmr: money(R.lmr[c]),
               budget: money(R.budget[c]), merchants: money(R.merchants[c]), other: money(R.hertz[c]) + money(R.enterprise[c]) + money(R.uhaul[c]), owned: money(R.owned[c]),
               insured: money(R.insured[c]), afs: money(R.afs[c]), maxRoutes: money(R.maxRoutes[c]), sheetNet: money(R.sheetNet[c]) });
  }
  return out;
}
/** Header-keyed rows → objects (header names kept as-is, trimmed). Dates become yyyy-mm-dd. */
function vtRowsToObjects_(values) {
  if (!values || values.length < 2) return [];
  var head = values[0].map(function (h) { return String(h).trim(); });
  return values.slice(1).filter(function (r) { return r.join('') !== ''; }).map(function (r) {
    var o = {}; head.forEach(function (h, i) { var v = r[i]; o[h] = (v instanceof Date) ? vtIso_(v) : v; }); return o;
  });
}
function vtIso_(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

/* ---------- sheet reads ---------- */
function vtReadInputs_() {
  var ss = SpreadsheetApp.openById(VT_DATA_ID), out = { readAt: new Date().toISOString(), weeklyRoutes: [], commitments: [], vanList: [], pastPL: {} };
  var wr = ss.getSheetByName('Weekly Routes');
  if (wr && wr.getLastRow() > 1) out.weeklyRoutes = vtRowsToObjects_(wr.getDataRange().getValues()).map(function (o) {
    return { station: String(o['Station'] || '').trim(), weekOf: String(o['Week of'] || '').slice(0, 10), routes: Number(o['Routes']) || 0 };
  });
  // Optional: paste Cortex route commitments here (headers: Station, Week, Routes, Authorized, Allowance, Supplemental)
  var rc = ss.getSheetByName('Route Commitments');
  if (rc && rc.getLastRow() > 1) out.commitments = vtRowsToObjects_(rc.getDataRange().getValues()).map(function (o) {
    return { station: String(o['Station'] || '').trim(), week: String(o['Week'] || '').trim().toUpperCase(), routes: o['Routes'], authorized: o['Authorized'], allowance: o['Allowance'], supplemental: o['Supplemental'] };
  });
  // Optional: paste the Cortex Vehicles export here (headers as in van-list.csv: stationCode, ownershipType, vehicleProvider, ownershipEndDate, serviceType, operationalStatus …)
  var vl = ss.getSheetByName('Van List');
  if (vl && vl.getLastRow() > 1) out.vanList = vtRowsToObjects_(vl.getDataRange().getValues());
  try {
    var pl = SpreadsheetApp.openById(VT_FLEET_PL_ID);
    ['DII5', 'DII4'].forEach(function (s) { var sh = pl.getSheetByName(s + ' P&L'); if (sh) out.pastPL[s] = vtParsePL_(sh.getDataRange().getValues()).slice(-9); });
  } catch (e) { out.pastPLError = String(e && e.message || e); }
  return out;
}
function vtSheet_() {
  var ss = SpreadsheetApp.openById(VT_DATA_ID), sh = ss.getSheetByName(VT_TAB);
  if (!sh) { sh = ss.insertSheet(VT_TAB); sh.getRange('A1').setValue('{"version":0,"stations":{}}'); sh.getRange(2, 1, 1, VT_NOTE_HEAD.length).setValues([VT_NOTE_HEAD]).setFontWeight('bold'); }
  return sh;
}
function vtReadState_() {
  var sh = SpreadsheetApp.openById(VT_DATA_ID).getSheetByName(VT_TAB);
  if (!sh) return { version: 0, stations: {} };
  try { return JSON.parse(sh.getRange('A1').getValue() || '{}'); } catch (e) { return { version: 0, stations: {} }; }
}
function vtWriteState_(st) { vtSheet_().getRange('A1').setValue(JSON.stringify(st)); }
function vtReadNotes_() {
  var sh = SpreadsheetApp.openById(VT_DATA_ID).getSheetByName(VT_TAB);
  if (!sh || sh.getLastRow() < 3) return [];
  return sh.getRange(3, 1, sh.getLastRow() - 2, VT_NOTE_HEAD.length).getValues().map(function (r) {
    var o = {}; VT_NOTE_HEAD.forEach(function (k, i) { o[k] = r[i] instanceof Date ? r[i].toISOString() : String(r[i]); }); return o;
  });
}
function vtReadAll_() { var s = vtReadState_(); s.notes = vtReadNotes_(); return s; }
function vtJson_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Run once from the editor to grant permissions and sanity-check the reads (read-only). */
function vanToolSelfTest() { var d = vtReadInputs_(); Logger.log('weeklyRoutes %s, commitments %s, vanList %s, pastPL DII5 %s', d.weeklyRoutes.length, d.commitments.length, d.vanList.length, (d.pastPL.DII5 || []).length); }

if (typeof module !== 'undefined') module.exports = { vtApplySave_: vtApplySave_, vtCleanNote_: vtCleanNote_, vtParsePL_: vtParsePL_, vtRowsToObjects_: vtRowsToObjects_ };
