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
 * Names: nobody has to type a name. savedBy and the note author column are kept (empty) so older tabs and older page code still work.
 * Notes are written as plain text, so a note that starts with = + - @ or looks like a date or number is saved exactly as typed.
 *
 * Reads (never writes):  BRDZ Ops Center Data → "Weekly Routes", "Route Commitments" (filled by the Cortex pull), optional "Van List"
 *                        (the Fleet P&L sheet is no longer read: its past numbers were dropped 12/10)
 * Writes only:           BRDZ Ops Center Data → "Van Planning" tab (created on first save):
 *                        A1 = state JSON {version, savedAt, savedBy, stations}, rows 3+ = notes (id, station, week, author, at, text)
 *                        BRDZ Ops Center Data → "Van History" tab (created on first record): one row per station + week that has ENDED,
 *                        written by vtHistoryCapture_() (called at the end of every Cortex pull, scheduled or the Refresh button, and by vanHistoryRunNow in the editor).
 *                        A recorded week is locked: a rerun only adds weeks that are missing, it never changes a row.
 *                        BRDZ Ops Center Data → "Van List" and "Fleet Counts" tabs: rewritten by vtFleetCapture_() from the Amazon Fleet dashboard read that the Cortex pull sends
 *                        (Van List = one row per van, Fleet Counts = one row per station and week with the counts by type; the last capture of a week stays).
 */
var VT_DATA_ID     = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY';   // BRDZ Ops Center Data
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
      // Plain-text format BEFORE the values go in: otherwise Sheets "types" them (a note like "+3 add" or "=W50" becomes a formula or number, "1/5" a date).
      var rng = sh.getRange(sh.getLastRow() + 1, 1, 1, VT_NOTE_HEAD.length);
      rng.setNumberFormat('@');
      rng.setValues([VT_NOTE_HEAD.map(function (k) { return n[k]; })]);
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
  var next = { version: have + 1, savedAt: nowIso, savedBy: String(body.by || '').slice(0, 60), stations: {} };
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
           week: String(n.week || '').slice(0, 4), author: String(n.author || '').slice(0, 60), at: nowIso, text: text };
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
  var ss = SpreadsheetApp.openById(VT_DATA_ID), out = { readAt: new Date().toISOString(), weeklyRoutes: [], commitments: [], vanList: [], history: [], fleetCounts: [], weekActuals: [] };
  var wr = ss.getSheetByName('Weekly Routes');
  if (wr && wr.getLastRow() > 1) out.weeklyRoutes = vtRowsToObjects_(wr.getDataRange().getValues()).map(function (o) {
    return { station: String(o['Station'] || '').trim(), weekOf: String(o['Week of'] || '').slice(0, 10), routes: Number(o['Routes']) || 0 };
  });
  // Filled by the Cortex pull (CortexPull.gs, same run as the Offer Forecast) and rolling: headers Station, Week, Week of, Routes (peak day), Authorized, Allowance, Supplemental, Source, As of.
  // Can still be typed/pasted by hand (the old 6 headers work; 'Week of' is optional).
  var rc = ss.getSheetByName('Route Commitments');
  if (rc && rc.getLastRow() > 1) out.commitments = vtRowsToObjects_(rc.getDataRange().getValues()).map(function (o) {
    return { station: String(o['Station'] || '').trim(), week: String(o['Week'] || '').trim().toUpperCase(), weekOf: String(o['Week of'] || '').slice(0, 10), routes: o['Routes'], authorized: o['Authorized'], allowance: o['Allowance'], supplemental: o['Supplemental'], asOf: String(o['As of'] || '').slice(0, 40) };
  });
  // Optional: paste the Cortex Vehicles export here (headers as in van-list.csv: stationCode, ownershipType, vehicleProvider, ownershipEndDate, serviceType, operationalStatus …)
  var vl = ss.getSheetByName('Van List');
  if (vl && vl.getLastRow() > 1) out.vanList = vtRowsToObjects_(vl.getDataRange().getValues());
  out.history = vtReadHistory_();
  out.fleetCounts = vtReadFleetCounts_();
  out.weekActuals = vtReadActuals_();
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

/* =====================================================================================================================
 * FLEET DASHBOARD CAPTURE (12/10/2026, round 4): the Cortex pull also reads Amazon's Fleet dashboard and sends the vans (no VIN or plate) here.
 *   "Van List" tab   = one row per van, rewritten on every good capture (headers: stationCode, ownershipType, vehicleProvider, ownershipStartDate, ownershipEndDate,
 *                      serviceType, operationalStatus, status, asOf). The page uses it as the fleet "now"; the engine reads it exactly like the old pasted export.
 *   "Fleet Counts"   = one row per station + week (Sunday): the counts by type from the LAST capture made that week. Van History uses this row for the finished week.
 * A capture is used only when each station's van list agrees with the dashboard's own "Registered Vehicles" tile; otherwise nothing is overwritten and a note comes back.
 * ===================================================================================================================== */
var VT_FLEETCOUNTS_TAB = 'Fleet Counts';
var VT_FLEETCOUNTS_HEAD = ['Station', 'Week', 'Week of', 'As of', 'Total', 'Operational', 'Grounded', 'Rivian', 'Standard', 'CDV', 'LMR', 'DSP owned', 'Budget', 'Merchants', 'Other rentals', 'Leased Budget', 'Leased Merchants', 'Dashboard total', 'Check', 'Source'];
var VT_VANLIST_HEAD = ['stationCode', 'ownershipType', 'vehicleProvider', 'ownershipStartDate', 'ownershipEndDate', 'serviceType', 'operationalStatus', 'status', 'asOf'];
function vtSundayOf_(isoDay) { var p = String(isoDay).split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); }
var VT_COUNT_KEYS = ['rivian', 'std', 'cdv', 'lmr', 'owned', 'budget', 'merchants', 'other', 'leasedBudget', 'leasedMerchants'];
/** Pure (Node-tested). fleet = {capturedAt, source, dash:{DII5:{registered,...}}, rows:[...]}. Returns {counts:[rows for Fleet Counts], vanList:[rows for Van List] or null, notes:[]}. */
function vtFleetCaptureRows_(fleet, todayIso) {
  var out = { counts: [], vanList: null, notes: [] };
  if (!fleet || !fleet.rows || !fleet.rows.length) { out.notes.push('Fleet dashboard: nothing to record'); return out; }
  var weekOf = vtSundayOf_(todayIso), code = vtWeekCode_(weekOf), asOf = String(fleet.capturedAt || ''), allOk = true;
  ['DII5', 'DII4'].forEach(function (st) {
    var mine = fleet.rows.filter(function (r) { return String(r.stationCode).trim() === st; });
    if (!mine.length) { allOk = false; out.notes.push(st + ': no vans in the dashboard read'); return; }
    var F = vtFleetFromRows_(mine, st), c = vtOnHand_(F, '', true), dash = (fleet.dash || {})[st] || {};
    var grounded = mine.filter(function (r) { return /^GROUNDED$/i.test(r.operationalStatus); }).length, operational = mine.filter(function (r) { return /^OPERATIONAL$/i.test(r.operationalStatus); }).length;
    var check = dash.registered == null ? 'list only' : (dash.registered === mine.length ? 'ok' : 'MISMATCH dashboard ' + dash.registered + ' vs list ' + mine.length);
    if (dash.grounded != null && dash.grounded !== grounded) check = check === 'ok' ? 'MISMATCH grounded dashboard ' + dash.grounded + ' vs list ' + grounded : check;
    if (check !== 'ok' && check !== 'list only') { allOk = false; out.notes.push(st + ' ' + check + ': not used'); return; }
    out.counts.push([st, code, weekOf, asOf, mine.length, operational, grounded, c.rivian, c.std, c.cdv, c.lmr, c.owned, c.budget, c.merchants, c.other, c.leasedBudget, c.leasedMerchants, dash.registered == null ? '' : dash.registered, check, String(fleet.source || 'Fleet dashboard')]);
  });
  if (allOk) out.vanList = fleet.rows.filter(function (r) { return ['DII5', 'DII4'].indexOf(String(r.stationCode).trim()) >= 0; }).map(function (r) { return [String(r.stationCode).trim(), r.ownershipType || '', r.vehicleProvider || '', r.ownershipStartDate || '', r.ownershipEndDate || '', r.serviceType || '', r.operationalStatus || '', r.status || '', asOf]; });
  else out.notes.push('Van List left as it was (a station did not check out)');
  return out;
}
function vtReadFleetCounts_() {
  var sh = SpreadsheetApp.openById(VT_DATA_ID).getSheetByName(VT_FLEETCOUNTS_TAB);
  if (!sh || sh.getLastRow() < 2) return [];
  return vtRowsToObjects_(sh.getDataRange().getValues()).map(function (o) {
    return { station: String(o['Station'] || '').trim(), code: String(o['Week'] || ''), weekOf: String(o['Week of'] || '').slice(0, 10), asOf: String(o['As of'] || '').slice(0, 40), total: o['Total'], operational: o['Operational'], grounded: o['Grounded'], check: String(o['Check'] || ''), source: String(o['Source'] || ''),
      counts: { rivian: vtNum_(o['Rivian'], 0), std: vtNum_(o['Standard'], 0), cdv: vtNum_(o['CDV'], 0), lmr: vtNum_(o['LMR'], 0), owned: vtNum_(o['DSP owned'], 0), budget: vtNum_(o['Budget'], 0), merchants: vtNum_(o['Merchants'], 0), other: vtNum_(o['Other rentals'], 0), leasedBudget: vtNum_(o['Leased Budget'], 0), leasedMerchants: vtNum_(o['Leased Merchants'], 0) } };
  });
}
/** The capture that counts for a station + week (a usable check only). Pure. */
function vtCaptureFor_(list, st, weekOf) {
  var hit = null; (list || []).forEach(function (r) { if (r.station === st && r.weekOf === weekOf && (r.check === 'ok' || r.check === 'list only')) hit = { counts: r.counts, asOf: String(r.asOf || '').slice(0, 10) }; });
  return hit;
}
/** Writes Fleet Counts (this week's rows replaced, other weeks untouched) and, when every station checked out, the Van List tab. Caller holds the script lock. Never throws: returns a note. */
function vtFleetCapture_(fleet, fleetError) {
  try {
    if (!fleet) return fleetError ? 'Fleet dashboard read failed: ' + String(fleetError).slice(0, 160) + ' (van counts not updated)' : 'Fleet dashboard: no read this run (van counts not updated)';
    var today = Utilities.formatDate(new Date(), 'America/Detroit', 'yyyy-MM-dd'), cap = vtFleetCaptureRows_(fleet, today);
    if (!cap.counts.length) return 'Fleet dashboard not recorded: ' + cap.notes.join('; ');
    var ss = SpreadsheetApp.openById(VT_DATA_ID), keep = [];
    var sh = ss.getSheetByName(VT_FLEETCOUNTS_TAB);
    if (sh && sh.getLastRow() > 1) {
      var vals = sh.getDataRange().getValues(), hd = vals[0].map(function (h) { return String(h).trim(); }), iS = hd.indexOf('Station'), iW = hd.indexOf('Week of');
      vals.slice(1).forEach(function (r) {
        var wo = r[iW] instanceof Date ? vtIso_(r[iW]) : String(r[iW]).slice(0, 10), mine = false;
        cap.counts.forEach(function (c) { if (c[0] === String(r[iS]).trim() && c[2] === wo) mine = true; });
        if (!mine && String(r[iS]).trim()) keep.push(r.map(function (x, i) { return i === iW ? wo : x; }).slice(0, VT_FLEETCOUNTS_HEAD.length));
      });
    }
    var all = keep.concat(cap.counts); if (!sh) sh = ss.insertSheet(VT_FLEETCOUNTS_TAB);
    sh.clearContents(); sh.getRange(1, 1, all.length + 1, VT_FLEETCOUNTS_HEAD.length).setValues([VT_FLEETCOUNTS_HEAD].concat(all)); sh.setFrozenRows(1); sh.getRange(2, 3, all.length, 2).setNumberFormat('@');
    var note = 'Fleet counts: ' + cap.counts.map(function (c) { return c[0] + ' ' + c[4] + ' vans'; }).join(', ');
    if (cap.vanList) {
      var vl = ss.getSheetByName('Van List') || ss.insertSheet('Van List');
      vl.clearContents(); vl.getRange(1, 1, cap.vanList.length + 1, VT_VANLIST_HEAD.length).setNumberFormat('@').setValues([VT_VANLIST_HEAD].concat(cap.vanList)); vl.setFrozenRows(1);
      note += ' · Van List rewritten (' + cap.vanList.length + ' vans)';
    }
    return note + (cap.notes.length ? ' · ' + cap.notes.join('; ') : '');
  } catch (err) { return 'Fleet dashboard not recorded: ' + String(err && err.message || err).slice(0, 140); }
}

/* =====================================================================================================================
 * WEEK ACTUALS (12/14/2026): the two weeks that just ended, for the page's "Last 2 weeks" table. The Cortex pull sends them (body.past) and vtPastCapture_ writes the tab.
 *   Tab "Week Actuals" = one row per station + week (Sunday): Okami, Flex-up, Scheduled and Completed routes for the 7 days (Sun..Sat, comma separated, blank = not read),
 *   Amazon's EFR for the week (total, base, allowance, supplemental, type PLANNED|ADJUSTED) and its "max executed routes". A rerun REPLACES the row of the same station + week
 *   (a week's numbers can still settle until Amazon marks the EFR ADJUSTED), other weeks are left alone. Only real reads are written; nothing is estimated.
 * ===================================================================================================================== */
var VT_ACTUALS_TAB = 'Week Actuals';
var VT_ACTUALS_HEAD = ['Station', 'Week', 'Week of', 'As of', 'Okami (Sun..Sat)', 'Flex-up (Sun..Sat)', 'Scheduled (Sun..Sat)', 'Completed (Sun..Sat)', 'EFR', 'EFR base', 'Allowance', 'Supplemental', 'EFR type', 'Max executed', 'Source'];
function vtDays7_(a) { return (Array.isArray(a) ? a : []).map(function (x) { return (x === null || x === undefined || x === '' || !isFinite(+x)) ? '' : String(+x); }).join(','); }
/** Pure (Node-tested). past = [{station, weekOf, okami[], flexUp[], scheduled[], completed[], efr, efrBase, allowance, supplemental, efrType, maxExecuted}], asOfIso. Returns {rows, notes}. */
function vtPastRows_(past, asOfIso) {
  var rows = [], notes = [];
  (past || []).forEach(function (w) {
    if (!w || ['DII5', 'DII4'].indexOf(w.station) < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(w.weekOf))) { notes.push('a past-week row was skipped (bad station or date)'); return; }
    if (vtSundayOf_(w.weekOf) !== w.weekOf) { notes.push(w.station + ' ' + w.weekOf + ' is not a Sunday, skipped'); return; }
    if (!Array.isArray(w.okami) || w.okami.length !== 7 || !Array.isArray(w.completed) || w.completed.length !== 7) { notes.push(w.station + ' ' + w.weekOf + ' has no 7-day read, skipped'); return; }
    var n = function (v) { return v === null || v === undefined || v === '' || !isFinite(+v) ? '' : +v; };
    rows.push([w.station, vtWeekCode_(w.weekOf), w.weekOf, asOfIso, vtDays7_(w.okami), vtDays7_(w.flexUp), vtDays7_(w.scheduled), vtDays7_(w.completed), n(w.efr), n(w.efrBase), n(w.allowance), n(w.supplemental), String(w.efrType || '').slice(0, 12), n(w.maxExecuted), 'Cortex planning weekly-summary + Fleet dashboard EFR (afs-summary)']);
  });
  return { rows: rows, notes: notes };
}
function vtDaysList_(v) { var t = String(v === null || v === undefined ? '' : v).trim(); return t === '' ? [] : t.split(',').map(function (x) { x = x.trim(); return x === '' ? null : +x; }); }
function vtReadActuals_() {
  var sh = SpreadsheetApp.openById(VT_DATA_ID).getSheetByName(VT_ACTUALS_TAB);
  if (!sh || sh.getLastRow() < 2) return [];
  return vtRowsToObjects_(sh.getDataRange().getValues()).map(function (o) {
    var wo = o['Week of'] instanceof Date ? vtIso_(o['Week of']) : String(o['Week of'] || '').slice(0, 10);
    var blankNum = function (v) { return v === '' || v === null || v === undefined ? null : vtNum_(v, null); };
    return { station: String(o['Station'] || '').trim(), code: String(o['Week'] || ''), weekOf: wo, asOf: String(o['As of'] || '').slice(0, 40), okami: vtDaysList_(o['Okami (Sun..Sat)']), flexUp: vtDaysList_(o['Flex-up (Sun..Sat)']), scheduled: vtDaysList_(o['Scheduled (Sun..Sat)']), completed: vtDaysList_(o['Completed (Sun..Sat)']),
      efr: blankNum(o['EFR']), efrBase: blankNum(o['EFR base']), allowance: blankNum(o['Allowance']), supplemental: blankNum(o['Supplemental']), efrType: String(o['EFR type'] || ''), maxExecuted: blankNum(o['Max executed']), source: String(o['Source'] || '') };
  }).filter(function (r) { return r.station && r.weekOf; });
}
/** Writes this run's past weeks into the Week Actuals tab (same station + week replaced, others kept). Caller holds the script lock. Never throws: returns a note. */
function vtPastCapture_(past) {
  try {
    if (!past || !past.length) return 'Week Actuals: no read this run (Last 2 weeks not updated)';
    var cap = vtPastRows_(past, new Date().toISOString());
    if (!cap.rows.length) return 'Week Actuals not recorded: ' + cap.notes.join('; ');
    var ss = SpreadsheetApp.openById(VT_DATA_ID), sh = ss.getSheetByName(VT_ACTUALS_TAB), keep = [];
    if (sh && sh.getLastRow() > 1) {
      var vals = sh.getDataRange().getValues(), hd = vals[0].map(function (h) { return String(h).trim(); }), iS = hd.indexOf('Station'), iW = hd.indexOf('Week of');
      vals.slice(1).forEach(function (r) {
        var wo = r[iW] instanceof Date ? vtIso_(r[iW]) : String(r[iW]).slice(0, 10), mine = false;
        cap.rows.forEach(function (c) { if (c[0] === String(r[iS]).trim() && c[2] === wo) mine = true; });
        if (!mine && String(r[iS]).trim()) keep.push(r.map(function (x, i) { return i === iW ? wo : x; }).slice(0, VT_ACTUALS_HEAD.length));
      });
    }
    var all = keep.concat(cap.rows); if (!sh) sh = ss.insertSheet(VT_ACTUALS_TAB);
    sh.clearContents(); sh.getRange(1, 1, all.length + 1, VT_ACTUALS_HEAD.length).setNumberFormat('@').setValues([VT_ACTUALS_HEAD].concat(all)); sh.setFrozenRows(1);
    return 'Week Actuals: ' + cap.rows.map(function (r) { return r[0] + ' ' + r[1] + ' EFR ' + (r[8] === '' ? 'n/a' : r[8]); }).join(', ') + (cap.notes.length ? ' · ' + cap.notes.join('; ') : '');
  } catch (err) { return 'Week Actuals not recorded: ' + String(err && err.message || err).slice(0, 140); }
}

/* =====================================================================================================================
 * FLEET HISTORY (12/10/2026): a table of what the fleet actually did in weeks that have ended, kept separate from the forecast.
 * Tab "Van History" in BRDZ Ops Center Data, one row per station + week (Sunday date), tracking starts with the week of 12/13/2026.
 * Written by vtHistoryCapture_(): called at the end of every Cortex pull (the scheduled ones and the page's Refresh from Cortex button)
 * and by vanHistoryRunNow() in the editor. A week is recorded only after it has ended (Saturday is past, Detroit date). A recorded row is LOCKED:
 * a rerun adds missing weeks only and never changes or duplicates a row. Money is NOT stored: the page prices the counts with the same rate card as the forecast.
 * Fleet for the week = the fleet this tool holds (Van List tab when it has rows, otherwise the embedded 12/7 snapshot below, plus any fleet edits saved on the page),
 * keeping the vans that were activated by the end of that week and not past their end date before it started. That is the only part that is not automated yet:
 * paste a fresh Cortex Vehicles export into the "Van List" tab and the next recording uses it.
 * ===================================================================================================================== */
var VT_HISTORY_TAB = 'Van History', VT_HISTORY_START = '2026-12-13';
var VT_HISTORY_HEAD = ['Station', 'Week', 'Week of', 'Routes', 'Authorized', 'Allowance', 'Supplemental', 'EFR', 'Rivian', 'Standard', 'CDV', 'LMR', 'DSP owned', 'Budget', 'Merchants', 'Other rentals', 'Leased Budget', 'Leased Merchants', 'Fleet total', 'Fleet source', 'Recorded', 'Locked'];
/*VT-SNAPSHOT-START*/
// Generated by test/build-gs.js from the 12/7 Cortex van list. Do not edit by hand.
var VT_SNAPSHOT = {"asOf":"12/7","weeks":[{"code":"W50","start":"2026-12-06"},{"code":"W51","start":"2026-12-13"},{"code":"W52","start":"2026-12-20"},{"code":"W53","start":"2026-12-27"},{"code":"W01","start":"2027-01-03"},{"code":"W02","start":"2027-01-10"},{"code":"W03","start":"2027-01-17"},{"code":"W04","start":"2027-01-24"},{"code":"W05","start":"2027-01-31"},{"code":"W06","start":"2027-02-07"},{"code":"W07","start":"2027-02-14"},{"code":"W08","start":"2027-02-21"},{"code":"W09","start":"2027-02-28"},{"code":"W10","start":"2027-03-07"}],"stations":{"DII5":{"branded":{"rivian":35,"std":7,"cdv":2},"owned":1,"efrAllowance":2,"routes":[97,100,91,75,76,57,58,56,55,58,56,56,53,null],"authorized":[100,100,100,91,76,57,58,56,55,58,56,56,53,null],"cohorts":[{"vendor":"Budget","kind":"rental","end":"2027-01-31","count":2,"starts":["2026-11-05","2026-11-05"]},{"vendor":"Merchants","kind":"rental","end":"2026-12-08","count":1,"starts":["2026-10-08"]},{"vendor":"Merchants","kind":"rental","end":"2026-12-11","count":1,"starts":["2026-12-04"]},{"vendor":"Merchants","kind":"rental","end":"2026-12-29","count":2,"starts":["2026-10-24","2026-10-24"]},{"vendor":"Merchants","kind":"rental","end":"2026-12-30","count":3,"starts":["2025-04-17","2025-05-08","2026-11-30"]},{"vendor":"Merchants","kind":"rental","end":"2026-12-31","count":15,"starts":["2026-10-09","2026-10-12","2026-10-12","2026-10-12","2026-10-12","2026-10-12","2026-10-12","2026-10-12","2026-10-12","2026-10-27","2026-11-30","2026-11-30","2026-11-30","2026-11-30","2026-11-30"]},{"vendor":"Merchants","kind":"rental","end":"2027-01-24","count":1,"starts":["2026-11-03"]},{"vendor":"Merchants","kind":"rental","end":"2027-01-25","count":1,"starts":["2026-11-03"]},{"vendor":"Merchants","kind":"rental","end":"2027-01-31","count":19,"starts":["2026-11-03","2026-11-03","2026-11-03","2026-11-03","2026-11-03","2026-11-03","2026-11-03","2026-11-03","2026-11-03","2026-11-03","2026-11-03","2026-11-06","2026-11-09","2026-11-09","2026-11-09","2026-11-09","2026-11-09","2026-11-23","2026-11-28"]},{"vendor":"Merchants","kind":"rental","end":"2027-02-21","count":1,"starts":["2026-11-07"]},{"vendor":"Merchants","kind":"rental","end":"2027-02-24","count":1,"starts":["2026-10-24"]},{"vendor":"Merchants","kind":"rental","end":"2027-02-28","count":2,"starts":["2026-11-28","2026-11-30"]},{"vendor":"Merchants","kind":"rental","end":"2027-03-23","count":2,"starts":["2026-10-30","2026-11-07"]},{"vendor":"Merchants","kind":"rental","end":"2027-03-24","count":1,"starts":["2026-11-07"]},{"vendor":"Merchants","kind":"rental","end":"2027-04-28","count":1,"starts":["2026-10-27"]},{"vendor":"Merchants","kind":"rental","end":"2027-06-22","count":1,"starts":["2026-11-07"]},{"vendor":"Merchants","kind":"rental","end":"2027-12-30","count":3,"starts":["2026-04-23","2026-04-23","2026-04-24"]},{"vendor":"Merchants","kind":"lease","end":"2026-12-31","count":1,"starts":["2026-11-30"]},{"vendor":"Merchants","kind":"lease","end":"2027-01-28","count":1,"starts":["2026-10-28"]},{"vendor":"Merchants","kind":"lease","end":"2027-02-27","count":1,"starts":["2026-10-19"]},{"vendor":"LMR","kind":"lmr","end":"2026-12-24","count":1,"starts":["2026-09-24"]},{"vendor":"LMR","kind":"lmr","end":"2027-01-31","count":1,"starts":["2026-11-04"]}]},"DII4":{"branded":{"rivian":16,"std":0,"cdv":0},"owned":0,"efrAllowance":0,"routes":[38,40,33,24,24,20,19,19,18,19,18,18,18,null],"authorized":[40,40,40,33,24,20,19,19,18,19,18,18,18,null],"cohorts":[{"vendor":"Budget","kind":"rental","end":"2026-12-25","count":2,"starts":["2026-10-19","2026-10-19"]},{"vendor":"Budget","kind":"rental","end":"2026-12-31","count":2,"starts":["2026-10-15","2026-11-01"]},{"vendor":"Budget","kind":"rental","end":"2027-01-21","count":2,"starts":["2026-10-21","2026-10-21"]},{"vendor":"Budget","kind":"rental","end":"2027-01-31","count":4,"starts":["2026-11-01","2026-11-01","2026-11-01","2026-11-04"]},{"vendor":"Budget","kind":"rental","end":"2027-02-28","count":1,"starts":["2026-11-24"]},{"vendor":"Budget","kind":"rental","end":"2027-03-01","count":1,"starts":["2026-12-01"]},{"vendor":"Merchants","kind":"rental","end":"2026-12-30","count":1,"starts":["2026-11-29"]},{"vendor":"Merchants","kind":"rental","end":"2026-12-31","count":3,"starts":["2026-10-15","2026-10-30","2026-10-30"]},{"vendor":"Merchants","kind":"rental","end":"2027-01-03","count":1,"starts":["2026-11-03"]},{"vendor":"Merchants","kind":"rental","end":"2027-01-04","count":1,"starts":["2026-11-03"]},{"vendor":"Merchants","kind":"rental","end":"2027-01-16","count":1,"starts":["2026-10-16"]},{"vendor":"Merchants","kind":"rental","end":"2027-01-30","count":1,"starts":["2026-10-31"]},{"vendor":"Merchants","kind":"rental","end":"2027-01-31","count":3,"starts":["2026-11-09","2026-11-30","2026-11-30"]},{"vendor":"Merchants","kind":"rental","end":"2027-03-07","count":1,"starts":["2026-12-07"]},{"vendor":"Merchants","kind":"rental","end":"2027-03-31","count":1,"starts":["2026-11-29"]},{"vendor":"Merchants","kind":"rental","end":"2027-12-30","count":1,"starts":["2026-05-21"]},{"vendor":"Budget","kind":"lease","end":"2027-01-28","count":1,"starts":["2026-10-19"]},{"vendor":"Budget","kind":"lease","end":"2027-01-31","count":1,"starts":["2026-11-01"]},{"vendor":"Budget","kind":"lease","end":"2027-02-01","count":1,"starts":["2026-11-01"]},{"vendor":"LMR","kind":"lmr","end":"2027-01-25","count":1,"starts":["2026-10-30"]},{"vendor":"LMR","kind":"lmr","end":"2027-02-16","count":2,"starts":["2026-12-07","2026-12-07"]}]}}};
/*VT-SNAPSHOT-END*/
function vtAdd_(isoDay, n) { var p = String(isoDay).split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function vtWeekCode_(isoDay) {   // Amazon week code, same rule as the page and the Offer Forecast (12/6/26 = W50, 12/27/26 = W53, 1/3/27 = W01)
  var p = String(isoDay).split('-'), sun = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); sun.setUTCDate(sun.getUTCDate() - sun.getUTCDay());
  var thu = new Date(sun.getTime()); thu.setUTCDate(thu.getUTCDate() + 4);
  var jan1 = new Date(Date.UTC(thu.getUTCFullYear(), 0, 1)), ft = new Date(jan1.getTime()); ft.setUTCDate(1 + ((4 - jan1.getUTCDay() + 7) % 7));
  var w1 = new Date(ft.getTime()); w1.setUTCDate(w1.getUTCDate() - w1.getUTCDay());
  var n = Math.round((sun - w1) / (7 * 864e5)) + 1; return 'W' + (n < 10 ? '0' : '') + n;
}
function vtNum_(v, d) { if (v === '' || v === null || v === undefined) return d; var x = Number(v); return isFinite(x) ? x : d; }
function vtVendor_(v) { v = String(v || '').trim().toLowerCase(); return v === 'merchants' ? 'Merchants' : v === 'budget' ? 'Budget' : v === 'lmr' ? 'LMR' : v ? v.charAt(0).toUpperCase() + v.slice(1) : 'Unknown'; }
/** Fleet from Cortex Vehicles export rows (same rules as the page's engine, compared in the tests). */
function vtFleetFromRows_(rows, station) {
  var f = { branded: { rivian: 0, std: 0, cdv: 0 }, owned: 0, cohorts: [] }, key = {};
  rows.forEach(function (r) {
    if (String(r.stationCode).trim() !== station) return;
    var ot = String(r.ownershipType || '').toUpperCase(), kind, vendor = vtVendor_(r.vehicleProvider);
    if (ot === 'AMAZON_OWNED') { var sv = String(r.serviceType || ''); if (/rivian/i.test(sv)) f.branded.rivian++; else if (/custom delivery/i.test(sv)) f.branded.cdv++; else f.branded.std++; return; }
    if (ot === 'SELF_OWNED') { f.owned++; return; }
    if (ot === 'AMAZON_RENTAL') { kind = 'lmr'; vendor = 'LMR'; } else if (ot === 'LEASE') kind = 'lease'; else kind = 'rental';
    var end = String(r.ownershipEndDate || '').slice(0, 10), k = vendor + '|' + kind + '|' + end;
    if (!key[k]) { key[k] = { vendor: vendor, kind: kind, end: end, count: 0, starts: [] }; f.cohorts.push(key[k]); }
    key[k].count++; key[k].starts.push(String(r.ownershipStartDate || '').slice(0, 10));
  });
  f.cohorts.forEach(function (c) { c.starts.sort(); });
  return f;
}
/** Vans held in the week starting weekOf: activated by that week's Saturday and not past their end date before the Sunday. */
function vtOnHand_(F, weekOf, all) {   // all = true: count every van in F (the dashboard capture), no date filter
  var wEnd = all ? '' : vtAdd_(weekOf, 6), c = { rivian: vtNum_(F.branded.rivian, 0), std: vtNum_(F.branded.std, 0), cdv: vtNum_(F.branded.cdv, 0), lmr: 0, owned: vtNum_(F.owned, 0), budget: 0, merchants: 0, other: 0, leasedBudget: 0, leasedMerchants: 0 };
  (F.cohorts || []).forEach(function (co) {
    for (var i = 0; i < vtNum_(co.count, 0); i++) {
      var st = (co.starts && co.starts[i]) || '';
      if (!all && st && st > wEnd) continue;
      if (!all && co.end && co.end < weekOf) continue;
      if (co.kind === 'lmr') c.lmr++;
      else if (co.kind === 'lease') { if (co.vendor === 'Budget') c.leasedBudget++; else c.leasedMerchants++; }
      else if (co.vendor === 'Budget') c.budget++; else if (co.vendor === 'Merchants') c.merchants++; else c.other++;
    }
  });
  return c;
}
function vtHistoryFleet_(st, ctx, ov) {
  var rows = (ctx.vanList || []).filter(function (r) { return String(r.stationCode).trim() === st; }), snap = (ctx.snap.stations || {})[st] || { branded: {}, cohorts: [] }, f, src;
  if (rows.length) { f = vtFleetFromRows_(rows, st); src = 'Van List tab'; }
  else { f = { branded: { rivian: vtNum_(snap.branded.rivian, 0), std: vtNum_(snap.branded.std, 0), cdv: vtNum_(snap.branded.cdv, 0) }, owned: vtNum_(snap.owned, 0), cohorts: snap.cohorts || [] }; src = 'tool fleet (snapshot ' + (ctx.snap.asOf || '?') + ')'; }
  if (ov && ov.fleet) {   // fleet edits saved on the page ("Fleet today") count as what the tool holds
    var o = ov.fleet; if (o.branded) Object.keys(o.branded).forEach(function (k) { f.branded[k] = vtNum_(o.branded[k], f.branded[k]); });
    if (o.owned !== undefined) f.owned = vtNum_(o.owned, f.owned); if (o.cohorts) f.cohorts = o.cohorts; src += ' + saved fleet edits';
  }
  return { fleet: f, source: src };
}
function vtHistoryWeek_(st, weekOf, ctx, ov) {
  var code = vtWeekCode_(weekOf), w = (ov && ov.weeks && ov.weeks[code]) || {}, snap = (ctx.snap.stations || {})[st] || {};
  var cm = {}; (ctx.commitments || []).forEach(function (c) { if (String(c.station).trim() === st && (String(c.weekOf || '').slice(0, 10) === weekOf || (!c.weekOf && String(c.week || '').toUpperCase() === code))) cm = c; });
  var ix = -1; (ctx.snap.weeks || []).forEach(function (x, i) { if (x.start === weekOf) ix = i; });
  var sr = ix >= 0 && snap.routes ? snap.routes[ix] : null, sa = ix >= 0 && snap.authorized ? snap.authorized[ix] : null;
  function pick(a, b, c, d) { var v = [a, b, c]; for (var i = 0; i < v.length; i++) if (v[i] !== undefined && v[i] !== null && v[i] !== '') return vtNum_(v[i], d); return d; }
  return { code: code, routes: pick(w.routes, cm.routes, sr, ''), authorized: pick(w.authorized, cm.authorized, sa, 0), allowance: pick(w.allowance, cm.allowance, snap.efrAllowance, 0), supplemental: pick(w.supplemental, cm.supplemental, undefined, 0) };
}
/** Pure (Node-tested): the rows that are due and missing. ctx = {snap, commitments, vanList, state, existing: {'DII5|2026-12-13': true}, recorded}. */
function vtHistoryRows_(todayIso, ctx) {
  var out = [];
  ['DII5', 'DII4'].forEach(function (st) {
    var ov = (ctx.state && ctx.state.stations && ctx.state.stations[st]) || {}, fl = vtHistoryFleet_(st, ctx, ov);
    for (var wk = VT_HISTORY_START; vtAdd_(wk, 6) < todayIso; wk = vtAdd_(wk, 7)) {
      if (ctx.existing && ctx.existing[st + '|' + wk]) continue;
      var cap = vtCaptureFor_(ctx.fleetCounts, st, wk);
      var w = vtHistoryWeek_(st, wk, ctx, ov), c = cap ? cap.counts : vtOnHand_(fl.fleet, wk), srcLabel = cap ? 'Fleet dashboard capture ' + cap.asOf : 'tool fleet, no dashboard capture that week (' + fl.source + ')', branded = c.rivian + c.std + c.cdv;
      var total = branded + c.lmr + c.owned + c.budget + c.merchants + c.other + c.leasedBudget + c.leasedMerchants;
      var efr = Math.max(vtNum_(w.authorized, 0), branded) + vtNum_(w.allowance, 0) + vtNum_(w.supplemental, 0);
      out.push([st, w.code, wk, w.routes, w.authorized, w.allowance, w.supplemental, efr, c.rivian, c.std, c.cdv, c.lmr, c.owned, c.budget, c.merchants, c.other, c.leasedBudget, c.leasedMerchants, total, srcLabel, ctx.recorded || '', 'yes']);
    }
  });
  return out;
}
function vtReadHistory_() {
  var sh = SpreadsheetApp.openById(VT_DATA_ID).getSheetByName(VT_HISTORY_TAB);
  if (!sh || sh.getLastRow() < 2) return [];
  return vtRowsToObjects_(sh.getDataRange().getValues()).map(function (o) {
    return { station: String(o['Station'] || '').trim(), code: String(o['Week'] || '').trim(), weekOf: String(o['Week of'] || '').slice(0, 10), routes: o['Routes'], authorized: o['Authorized'], allowance: o['Allowance'], supplemental: o['Supplemental'], efr: o['EFR'],
      rivian: o['Rivian'], std: o['Standard'], cdv: o['CDV'], lmr: o['LMR'], owned: o['DSP owned'], budget: o['Budget'], merchants: o['Merchants'], other: o['Other rentals'], leasedBudget: o['Leased Budget'], leasedMerchants: o['Leased Merchants'], source: String(o['Fleet source'] || ''), recorded: String(o['Recorded'] || '').slice(0, 40) };
  });
}
/** Records every ended week that is missing. The caller holds the script lock (the Cortex pull report already does). Never throws into the pull: returns a note. */
function vtHistoryCapture_() {
  try {
    var today = Utilities.formatDate(new Date(), 'America/Detroit', 'yyyy-MM-dd'), d = vtReadInputs_(), existing = {};
    d.history.forEach(function (h) { existing[h.station + '|' + h.weekOf] = true; });
    var rows = vtHistoryRows_(today, { snap: VT_SNAPSHOT, commitments: d.commitments, vanList: d.vanList, state: vtReadState_(), existing: existing, fleetCounts: d.fleetCounts, recorded: new Date().toISOString() });
    if (!rows.length) return 'Van History: nothing to record (' + (today < vtAdd_(VT_HISTORY_START, 7) ? 'tracking starts with the week of ' + VT_HISTORY_START + ', which has not ended yet' : 'all ended weeks are already recorded') + ')';
    var ss = SpreadsheetApp.openById(VT_DATA_ID), sh = ss.getSheetByName(VT_HISTORY_TAB);
    if (!sh) { sh = ss.insertSheet(VT_HISTORY_TAB); sh.getRange(1, 1, 1, VT_HISTORY_HEAD.length).setValues([VT_HISTORY_HEAD]).setFontWeight('bold'); sh.setFrozenRows(1); }
    var r0 = sh.getLastRow() + 1; sh.getRange(r0, 3, rows.length, 1).setNumberFormat('@');
    sh.getRange(r0, 1, rows.length, VT_HISTORY_HEAD.length).setValues(rows);
    return 'Van History: recorded ' + rows.length + ' week' + (rows.length === 1 ? '' : 's') + ' (' + rows.map(function (r) { return r[0] + ' ' + r[1]; }).join(', ') + ')';
  } catch (err) { return 'Van History not updated: ' + String(err && err.message || err).slice(0, 140); }
}
/** Editor entry point: record any missing ended weeks now. */
function vanHistoryRunNow() { var lock = LockService.getScriptLock(); lock.waitLock(20000); try { var n = vtHistoryCapture_(); Logger.log(n); return n; } finally { lock.releaseLock(); } }

/** Run once from the editor to grant permissions and sanity-check the reads (read-only). */
function vanToolSelfTest() { var d = vtReadInputs_(); Logger.log('weeklyRoutes %s, commitments %s, vanList %s, history rows %s, week actuals %s', d.weeklyRoutes.length, d.commitments.length, d.vanList.length, d.history.length, d.weekActuals.length); }

if (typeof module !== 'undefined') module.exports = { vtPastRows_: vtPastRows_, vtDaysList_: vtDaysList_, vtFleetCaptureRows_: vtFleetCaptureRows_, vtCaptureFor_: vtCaptureFor_, vtSundayOf_: vtSundayOf_, vtHistoryRows_: vtHistoryRows_, vtOnHand_: vtOnHand_, vtFleetFromRows_: vtFleetFromRows_, vtWeekCode_: vtWeekCode_, vtAdd_: vtAdd_, VT_SNAPSHOT: VT_SNAPSHOT, vtApplySave_: vtApplySave_, vtCleanNote_: vtCleanNote_, vtRowsToObjects_: vtRowsToObjects_, vanToolNotePost_: vanToolNotePost_, vanToolStatePost_: vanToolStatePost_, vanToolStateGet_: vanToolStateGet_ };
