/* =====================================================================
 * BRDZ Driver Performance tool — Apps Script (BRDZ Robot Tools project)       NEXT v7 · 2026-12-13
 * ---------------------------------------------------------------------
 * v7 changes (Clifford, 12/13/2026, logic audit):
 *   - Communication is a FIFTH graded category (scorecard Settings cutoffs: Blue 4.0+, Green 3.0+, Yellow 2.0+, Red below 2.0).
 *   - Efficiency keeps its adjustments (AT ignored, below -300 dropped, fewer than 3 route days = not graded) but the single-day cap is now +/-300 (was 150).
 *   - A missing 9MO rating still falls back to the Safety & Quality average. Severity table (v9, same day): 2+ reds, or 1 red + 2+ yellows = 3; 1 red + 0-1 yellow, or no red + 3+ yellows = 2; no red + exactly 2 yellows = 1; no red + 0-1 yellow = not listed.
 *   - Asana body: 'last 2 wk' efficiency replaced by the last week's value.
 * ---------------------------------------------------------------------
 * v5 changes (Clifford, 12/10/2026, round 3):
 *   - Station = where the driver drives (>= 75% of counted route days, else DII5). AT routes ignored; impossible efficiency values dropped
 *     (below -300); out-of-order routes corrected (DT_ROUTE_FIXES / optional Route Days columns); single days capped at +/-300 (v7; was 150).
 *   - A missing 9mo rating no longer counts against a driver: the Safety & Quality average (Blue 94 / Green 90 / Yellow 80) stands in.
 *   - Names matched by Driver ID where the data has one; Awareness Log / Asana names matched fuzzily (flagged when unsure).
 *   - Asana titles "<Driver> – <Issue> – <Action>" with a link back to the tool (deep link to the driver).
 *   - Per-row Close (closed date + reason), greyed drivers, trend arrows (per category and overall).
 *   - Ops added: grey / ungrey / close / reopen. Populate (page) only ADDS flagged drivers and GREYS those who no longer qualify; it never removes.
 * ---------------------------------------------------------------------
 * v4 changes (Clifford, 12/10/2026):
 *   - No suggested actions. Each driver gets a SEVERITY from the four scorecard categories
 *     (9MO ranking, efficiency, reliability, awareness, communication), using the scorecard's own red/yellow cuts:
 *        Severity 3 = red in 2+ categories, or 1 red + 2+ yellows (v8) · Severity 2 = red in exactly 1 with 0-1 yellow, or no red and 3+ yellows (v9) · Severity 1 = no red and exactly 2 yellows
 *        (one yellow and no red = not listed). Humans decide what to do. (v7: Communication is the fifth category.)
 *   - Saved list edits can no longer be wiped: the list is saved as small per-row changes ("ops") merged
 *     server-side under a lock; a full-state save (old block) is MERGED, never replaces; a new data
 *     week no longer clears the list.
 *   - "Driver Tool History" tab: one row per driver per data week they qualified (or were added by hand).
 *     Written on every data load for the CURRENT week only; earlier weeks are never touched.
 *     driverToolHistoryBackfill() (run once from the editor) back-fills W45–W48 from Route Days,
 *     Reliability Log and Awareness Log (no 9mo history exists, so back-filled weeks use 3 categories).
 *   - Asana: GET action=driversAsanaTasks reads the "Cliff Assigned Tasks" project (same gid as the old
 *     "Cliff's Tasks for People") server-side with ASANA_PAT and returns tasks grouped by assignee and
 *     matched to drivers. Read-only.
 *
 * Routes (Code.gs): GET  drivers | driversState | driversAsanaTasks
 *                   POST driversState (ops or legacy data) | driversAsana
 * Script Properties: ASANA_PAT (required for Asana), ASANA_PROJECT_GID (optional), ASANA_SECTION_<OWNER> (optional)
 * Reads:  BRDZ Driver Ranking Scorecard (Drivers, Route Days, Settings, 9mo Detail; backfill also Reliability Log, Awareness Log)
 * Writes: BRDZ Ops Center Data → "Driver Tool" (list state JSON in A1), "Driver Tool Log" (sent tasks),
 *         "Driver Tool History" (weekly list membership)
 * ===================================================================== */

var DT_VERSION = '2026-12-13-round8';
var DT_TOOL_URL = 'https://ops.bigreddelivery.com/operations-center#/planning/drivers';
var DT_BACKFILL_SOURCE = 'backfill (S&Q for 9mo)';
var DT_SCORECARD_ID = '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc';
var DT_DATA_ID      = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY';   // BRDZ Ops Center Data
var DT_ASANA_WORKSPACE = '1212728078212708';
var DT_ASANA_PROJECT_DEFAULT = '1220749872866861';                      // "Cliff Assigned Tasks" (was "Cliff's Tasks for People"; found by gid)
var DT_OWNER_SECTIONS = {
  Cliff:   '1221265387769595',   // "Clifford"
  Orlando: '1220749872866862',   // "Orlando"
  Sam:     '1220749872866864',   // "Sam"
  Drew:    '1221265387769592',   // "Drew"
  Gerardo: '1221265387769596'    // "Gerardo"
};
var DT_SECTION_ALIASES = { Cliff: ['cliff', 'clifford'], Orlando: ['orlando'], Sam: ['sam', 'samantha'], Drew: ['drew'], Gerardo: ['gerardo'] };
var DT_OWNERS = {                                                       // Asana user gids (checked 12/7/2026)
  Cliff:   '1212728078212696',   // Clifford Stumme
  Orlando: '1212728082985577',   // Orlando Gillon
  Sam:     '1212728090380941',   // Samantha Hill
  Drew:    '1219519802449444',   // Drew Myers
  Gerardo: '1218030978408274'    // Asana account brdzmorang@gmail.com
};
var DT_HISTORY_TAB = 'Driver Tool History';
var DT_HISTORY_HEADER = ['Week', 'Window start', 'Driver ID', 'Driver', 'Station', 'Severity', 'Red', 'Yellow', 'Source', 'Recorded'];

/* ---------------------------- rules (v4 severity) ----------------------- *
 * Cuts come from the scorecard Settings tab ("Status tiers"); these are only the fallbacks.
 * Lower-is-better metrics: yellow if > Green cut and ≤ Yellow cut, red if > Yellow cut.        */
var DT_RULES = {
  pace:        { blue: 30, green: 60, yellow: 100 },   // Efficiency, avg min over adj. plan+60
  reliability: { warn: 0.25, bad: 0.50 },              // pts / week worked: yellow > 0.25, red > 0.50
  awareness:   { warn: 1, bad: 2 },                    // 6-wk points: yellow > 1 (i.e. 2), red > 2
  nine:        { yellowBelow: 11, redBelow: 5 },       // 9mo 6-wk score: Normal 2 = 5–10 yellow, Low < 5 red
  comm:        { blue: 4, green: 3, yellow: 2 },       // Communication avg 1-5 (higher is better): >= green ok, >= yellow yellow, below yellow red
  sq:          { blue: 94, green: 90, yellow: 80 },    // Safety & Quality %: standing in for a missing 9mo rating: >= green ok, >= yellow yellow, below red
  lowRoutes:   3,     // efficiency on fewer than 3 route days in 6 weeks is too noisy to count as a category
  recentWeeks: 2,     // "no route days in the last 2 weeks" → note "check they are still driving"
  rescued:     0.40,  // info only (shown in bold), not a category
  rescuedSev1: 0.25   // round 6 (Clifford 12/13): yellow efficiency AND rescued on more than 25% of counted route days = at least Severity 1
};
var DT_CATEGORIES = ['nine', 'eff', 'rel', 'aw', 'comm'];
var DT_CAT_LABEL = { nine: '9MO', eff: 'Efficiency', rel: 'Reliability', aw: 'Awareness', comm: 'Communication' };

/* ------------------------- HTTP handlers ----------------------------- */
function driverToolGet_(e) {
  try { return dtJson_({ ok: true, data: driverToolCompute_() }); }
  catch (err) { return dtJson_({ ok: false, error: String(err && err.message || err) }); }
}
function driverToolStateGet_(e) {
  try { return dtJson_({ ok: true, data: dtReadState_() }); }
  catch (err) { return dtJson_({ ok: false, error: String(err && err.message || err) }); }
}
/* POST {type:'driversState', ops:[...]}  → applies the ops to the SAVED state under a lock and returns the merged state.
 * POST {type:'driversState', data:{...}} → legacy (pre-v4 block): MERGED into the saved state, never replaces it. */
function driverToolStatePost_(body) {
  try {
    var lock = LockService.getScriptLock(); lock.waitLock(10000);
    var st;
    try {
      st = dtReadState_();
      var events = [], nowIso = new Date().toISOString();
      if (body.ops) st = dtApplyOps(st, body.ops, body.by, nowIso, events);
      else if (body.data) st = dtMergeLegacy(st, body.data);
      dtWriteState_(st);
      if (events.length) { try { dtHistoryWriteEvents_(events, nowIso); } catch (x) { st.historyError = String(x && x.message || x); } }
    } finally { lock.releaseLock(); }
    return dtJson_({ ok: true, data: st });
  } catch (err) { return dtJson_({ ok: false, error: String(err && err.message || err) }); }
}

/* Appends 'closed' / 'reactivated' event rows to the history tab (after the list state was saved). */
function dtHistoryWriteEvents_(events, nowIso) {
  var sh = dtSheet_(DT_HISTORY_TAB, DT_HISTORY_HEADER);
  var existing = sh.getDataRange().getValues().slice(1).filter(function (r) { return r[2]; });
  var add = [];
  events.forEach(function (e) {
    var r = dtHistoryEventRow_(e.kind, e.row, e.id, e.on, e.week || dtWeekSunday_(e.on), e.reason, e.severity, nowIso, existing.concat(add));
    if (r) add.push(r);
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, DT_HISTORY_HEADER.length).setValues(add);
}

/* Pure: apply list edits. Nothing here can remove a row except an explicit {op:'remove'} for that one driver.
 *   {op:'upsert', id, fields:{owner,due_on,note,manual,sentUrl,error,driver,station}}   (creates the row if missing)
 *   {op:'dismiss', id, window}   "Not a problem" for that data window (keeps the row's saved fields in row.dismissedRow)
 *   {op:'undismiss', id}         undo
 *   {op:'remove', id}            explicit delete of one row: the per-row Remove button (the ONLY way a row leaves the list, besides Close)
 *   {op:'grey', id, window, reason}   Populate: the driver no longer qualifies (not severity 1-3, or left the data). Row is kept, shown greyed.
 *   {op:'ungrey', id, window, week, severity}   (week = the data week, Sunday ISO, that requalified them)  Populate: a greyed driver qualifies again → active again, a NEW stay.
 *   {op:'close', id, on, week, reason, source, asanaGid}  per-row Close: closed date (YYYY-MM-DD, Detroit) + reason; the row moves to "Closed".
 *   {op:'reopen', id}            undo a close
 * events (optional array) receives {kind:'closed'|'reactivated', id, on, reason, severity, row} for the history tab. */
/* Actions a person can choose for a driver (Clifford 12/11: the earlier action choices come back). The tool never picks them:
 * they start empty and are saved only when someone ticks them. Rows saved before v4 still carry the OLD automatic suggestions in
 * `actions`; those are ignored until someone changes the row's actions (then `actionsSet` is true). */
var DT_ACTIONS = ['Monitor', 'Coach', 'Downgrade', 'Required Improvement Plan', 'Termination Review'];
var DT_ACTION_ORDER = ['Termination Review', 'Required Improvement Plan', 'Coach', 'Downgrade', 'Monitor'];
function dtCleanActions_(list) {
  if (!Array.isArray(list)) return [];
  return DT_ACTION_ORDER.filter(function (a) { return list.indexOf(a) > -1; });
}
function dtRowActions_(row) { return row && row.actionsSet === true ? dtCleanActions_(row.actions) : []; }
var DT_ROW_FIELDS = ['owner', 'due_on', 'note', 'actions', 'actionsSet', 'manual', 'sentUrl', 'sentGid', 'error', 'driver', 'station', 'added', 'addedWindow', 'severityAtAdd', 'sentAt', 'closeWarning'];
/* prevTasks and replacing are NOT in the list above: they are written only by the newtask / cancelnewtask ops and by the first send after a newtask. */
function dtApplyOps(st, ops, by, nowIso, events) {
  st = st || {}; st.rows = st.rows || {}; st.dismissed = st.dismissed || {}; st.parked = st.parked || {};
  (ops || []).forEach(function (o) {
    if (!o || !o.id) return;
    var id = String(o.id);
    if (o.op === 'upsert') {
      var row = st.rows[id] || (st.parked[id] ? st.parked[id] : { added: nowIso });
      delete st.parked[id];
      var hadUrl = row.sentUrl, fl = o.fields || {};
      // round 8: a sent link is never cleared and never replaced by a plain upsert. It changes only through {op:'newtask'} (which archives it
      // in prevTasks and unlocks the row) followed by a send that sets the NEW link.
      var urlLocked = !!row.sentUrl && Object.prototype.hasOwnProperty.call(fl, 'sentUrl') && fl.sentUrl !== row.sentUrl;
      Object.keys(fl).forEach(function (k) {
        if (DT_ROW_FIELDS.indexOf(k) < 0) return;
        if (k === 'actions') {                                   // only the known action choices, in severity order; a human picked them
          row.actions = dtCleanActions_(fl.actions); row.actionsSet = true; return;
        }
        if ((k === 'sentUrl' || k === 'sentGid' || k === 'sentAt') && urlLocked) return;
        if (k === 'sentUrl' && row.sentUrl && !fl.sentUrl) return;    // a sent link is never cleared
        if (k === 'actionsSet') return;                          // set only by an actions change above
        if (fl[k] === null) delete row[k]; else row[k] = fl[k];
      });
      if (!hadUrl && row.sentUrl) {                              // the row was just sent
        if (!fl.sentAt) row.sentAt = nowIso;
        if (row.replacing) {                                     // the new task replaced an archived one: link them
          (row.prevTasks || []).forEach(function (p) {
            if (p.url === row.replacing.url || (p.gid && p.gid === row.replacing.gid)) { p.supersededBy = { url: row.sentUrl, gid: row.sentGid ? String(row.sentGid) : dtGidFromUrl_(row.sentUrl), at: nowIso }; p.closed = !row.closeWarning; }
          });
          delete row.replacing;
        }
      }
      row.updatedAt = nowIso; if (by) row.updatedBy = by;
      st.rows[id] = row;
    } else if (o.op === 'newtask') {
      // "New task" on a sent row: archive the sent task in prevTasks, unlock the row (empty owner/due/note/actions), remember what it replaces.
      var nt = st.rows[id]; if (!nt || !nt.sentUrl) return;
      var snap = { url: nt.sentUrl, gid: nt.sentGid ? String(nt.sentGid) : dtGidFromUrl_(nt.sentUrl), actions: dtRowActions_(nt), actionsSet: nt.actionsSet === true, owner: nt.owner || '', due_on: nt.due_on || '', note: nt.note || '', sentAt: nt.sentAt || '', archivedAt: nowIso };
      nt.prevTasks = (nt.prevTasks || []).filter(function (p) { return p.url !== snap.url; }).concat([snap]).slice(-20);
      nt.replacing = { gid: snap.gid, url: snap.url, at: nowIso };
      ['sentUrl', 'sentGid', 'sentAt', 'owner', 'due_on', 'note', 'actions', 'actionsSet', 'error', 'closeWarning'].forEach(function (k) { delete nt[k]; });
      nt.updatedAt = nowIso; if (by) nt.updatedBy = by;
    } else if (o.op === 'cancelnewtask') {
      // Undo/Cancel before sending: back to the locked sent state, nothing changed.
      var cn = st.rows[id]; if (!cn || !cn.replacing || cn.sentUrl) return;
      var pv = (cn.prevTasks || []).filter(function (p) { return p.url === cn.replacing.url; })[0];
      if (pv) {
        cn.sentUrl = pv.url; if (pv.gid) cn.sentGid = pv.gid; else delete cn.sentGid;
        if (pv.sentAt) cn.sentAt = pv.sentAt; else delete cn.sentAt;
        ['owner', 'due_on', 'note'].forEach(function (k) { if (pv[k]) cn[k] = pv[k]; else delete cn[k]; });
        if (pv.actionsSet) { cn.actions = pv.actions; cn.actionsSet = true; } else { delete cn.actions; delete cn.actionsSet; }
        cn.prevTasks = cn.prevTasks.filter(function (p) { return p !== pv; }); if (!cn.prevTasks.length) delete cn.prevTasks;
      }
      delete cn.replacing; delete cn.error; delete cn.closeWarning;
      cn.updatedAt = nowIso; if (by) cn.updatedBy = by;
    } else if (o.op === 'dismiss') {
      // round 4b: Remove is the only way off the list, so sent rows can be removed too (the Asana task is not touched)
      if (st.rows[id]) { st.parked[id] = st.rows[id]; delete st.rows[id]; }
      st.dismissed[id] = o.window || '';
    } else if (o.op === 'undismiss') {
      delete st.dismissed[id];
      if (st.parked[id] && !st.rows[id]) st.rows[id] = st.parked[id];
      delete st.parked[id];
    } else if (o.op === 'remove') {
      delete st.rows[id];
    } else if (o.op === 'grey') {
      var g = st.rows[id];
      if (!g || g.closed || g.greyed || g.manual) return;                   // closed rows stay closed; hand-added rows are never greyed
      g.greyed = nowIso; g.greyedWindow = o.window || ''; g.greyReason = String(o.reason || '').slice(0, 200);
    } else if (o.op === 'ungrey') {
      var u = st.rows[id];
      if (!u || u.closed || !u.greyed) return;
      delete u.greyed; delete u.greyedWindow; delete u.greyReason;
      u.added = nowIso; u.addedWindow = o.window || u.addedWindow || ''; u.reactivatedAt = nowIso; u.stays = (u.stays || 1) + 1;
      if (o.severity) u.severityAtAdd = o.severity;
      if (events) events.push({ kind: 'reactivated', id: id, week: /^\d{4}-\d{2}-\d{2}$/.test(String(o.week || '')) ? o.week : '', on: dtDetroitDay_(new Date(nowIso)), severity: o.severity || 0, row: u });
    } else if (o.op === 'close') {
      var c = st.rows[id]; if (!c) return;
      var on = /^\d{4}-\d{2}-\d{2}$/.test(String(o.on || '')) ? o.on : dtDetroitDay_(new Date(nowIso));
      c.closed = { on: on, reason: String(o.reason || '').slice(0, 300), by: by || '', source: o.source === 'asana' ? 'asana' : 'manual', asanaGid: o.asanaGid ? String(o.asanaGid) : '', at: nowIso };
      c.updatedAt = nowIso;
      if (events) events.push({ kind: 'closed', id: id, week: /^\d{4}-\d{2}-\d{2}$/.test(String(o.week || '')) ? o.week : '', on: on, reason: c.closed.reason, severity: 0, row: c });
    } else if (o.op === 'reopen') {
      var ro = st.rows[id]; if (!ro || !ro.closed) return;
      ro.closedLog = (ro.closedLog || []).concat([ro.closed]).slice(-5); delete ro.closed; ro.reopenedAt = nowIso;
    }
  });
  st.updatedAt = nowIso;
  return st;
}
/* Pure: the pre-v4 block posts its whole state. Merge it: rows and dismissals are added/updated, never dropped. */
function dtMergeLegacy(st, incoming) {
  st = st || {}; st.rows = st.rows || {}; st.dismissed = st.dismissed || {};
  incoming = incoming || {};
  Object.keys(incoming.rows || {}).forEach(function (id) {
    var cur = st.rows[id] || {}, inc = incoming.rows[id] || {};
    Object.keys(inc).forEach(function (k) {
      if (k === 'prevTasks' || k === 'replacing') return;                                           // only the v8 ops write these
      if (k === 'sentUrl' && cur.sentUrl && !inc.sentUrl) return;                                     // a sent link is never cleared
      if ((k === 'sentUrl' || k === 'sentGid' || k === 'sentAt') && cur.sentUrl && inc.sentUrl && inc.sentUrl !== cur.sentUrl) return;   // nor replaced (only New task does that)
      cur[k] = inc[k];
    });
    st.rows[id] = cur;
  });
  Object.keys(incoming.dismissed || {}).forEach(function (id) { st.dismissed[id] = incoming.dismissed[id]; });
  if (incoming.populatedAt) st.populatedAt = incoming.populatedAt;
  return st;
}

/* Body: { type:'driversAsana', by, rows:[{driverId, driver, station, severity, owner, due_on?, note?, summary, windowStart}] }
 * One task per driver in "Cliff Assigned Tasks" (by gid), in the owner's section, assigned to the owner. */
function driverToolAsanaPost_(body) {
  var props = PropertiesService.getScriptProperties();
  var pat = props.getProperty('ASANA_PAT');
  if (!pat) return dtJson_({ ok: false, error: 'ASANA_PAT is not set in Script Properties.' });
  var project = props.getProperty('ASANA_PROJECT_GID') || DT_ASANA_PROJECT_DEFAULT;
  var owners = JSON.parse(JSON.stringify(DT_OWNERS));
  var sectionCfg = JSON.parse(JSON.stringify(DT_OWNER_SECTIONS));
  Object.keys(sectionCfg).forEach(function (o) { var v = props.getProperty('ASANA_SECTION_' + o.toUpperCase()); if (v) sectionCfg[o] = v; });

  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sections = null, sectionErr = '';
    try { sections = dtAsanaListSections_(project, pat); } catch (x) { sectionErr = String(x.message || x); }
    var sent = dtSentKeys_();
    var results = (body.rows || []).map(function (r) {
      if (!r.owner || !(r.owner in owners)) return { driverId: r.driverId, ok: false, error: 'Pick an owner (' + Object.keys(owners).join(', ') + ').' };
      r.action = dtTaskLabel(r);
      r.actions = dtCleanActions_(r.actions);
      // New task flow: the row replaces an earlier Asana task. The key includes that task, so the same owner can get a second task (RIP, then Term).
      var oldGid = r.replacesGid ? String(r.replacesGid) : (r.replacesUrl ? dtGidFromUrl_(r.replacesUrl) : '');
      var replaces = !!(r.replacesGid || r.replacesUrl);
      var key = dtTaskKey_(r) + (replaces ? '|replaces:' + (oldGid || r.replacesUrl) : '');
      if (sent[key]) {
        var out0 = { driverId: r.driverId, ok: true, skipped: true, url: sent[key], gid: dtGidFromUrl_(sent[key]) };
        if (replaces) dtCloseOld_(out0, pat, oldGid, sent[key]);      // safe to repeat: completing a completed task changes nothing
        return out0;
      }
      var assignee = owners[r.owner];
      var sec = sections ? dtResolveSection_(r.owner, sectionCfg[r.owner], sections) : { gid: '', how: 'sections not read: ' + sectionErr };
      var task = {
        workspace: DT_ASANA_WORKSPACE,
        memberships: [sec.gid ? { project: project, section: sec.gid } : { project: project }],
        name: dtAsanaTitle(r),
        notes: dtAsanaNotes(r, body.by)
      };
      if (assignee) task.assignee = assignee;
      if (r.due_on && /^\d{4}-\d{2}-\d{2}$/.test(r.due_on)) task.due_on = r.due_on;
      var res = UrlFetchApp.fetch('https://app.asana.com/api/1.0/tasks', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + pat },
        payload: JSON.stringify({ data: task })
      });
      var code = res.getResponseCode(), j = {};
      try { j = JSON.parse(res.getContentText()); } catch (x) {}
      if (code >= 300) return { driverId: r.driverId, ok: false, error: 'Asana ' + code + ': ' + ((j.errors && j.errors[0] && j.errors[0].message) || 'error') };
      var url = j.data && j.data.permalink_url || '';
      var out = { driverId: r.driverId, ok: true, url: url, gid: j.data && j.data.gid, section: sec.name || '', sectionHow: sec.how };
      // The new task exists. Now (and only now) complete the old one; a failure here never undoes or hides the new task.
      if (replaces) dtCloseOld_(out, pat, oldGid, url);
      try {
        dtLogSent_(key, r, url, body.by, sec.gid ? (sec.name || sec.gid) : 'default section');
        dtTaskLogAppend_({ sentAt: new Date().toISOString(), driverId: r.driverId, driver: r.driver, station: r.station, gid: String(out.gid || dtGidFromUrl_(url)), url: url, actions: r.actions, owner: r.owner,
          due_on: task.due_on || '', note: r.note, severity: r.severity, by: body.by, replacesGid: oldGid, oldClosed: replaces ? (out.closed ? 'yes' : 'no') : '', windowStart: r.windowStart });
      } catch (x) { out.logError = String(x && x.message || x); }
      sent[key] = url;
      return out;
    });
    return dtJson_({ ok: true, results: results });
  } catch (err) {
    return dtJson_({ ok: false, error: String(err && err.message || err) });
  } finally { lock.releaseLock(); }
}
/* Title: "<Driver Name> – <Issue> – <Action>". Issue = severity + the red categories; Action = the row's note (first line), default "Review". */
function dtAsanaIssue_(r) {
  var s = Number(r.severity) || 0, reds = (r.reds || []).map(function (c) { return DT_CAT_LABEL[c] || c; });
  return (s ? 'Severity ' + s : 'Driver review') + (reds.length ? ' (' + reds.join(', ') + ')' : '');
}
function dtAsanaTitle(r) {
  var picked = dtCleanActions_(r.actions);
  var action = picked.length ? picked.join(' + ') : (String(r.note || '').split(/\r?\n/)[0].replace(/\s+/g, ' ').trim().slice(0, 80) || 'Review');
  return String(r.driver || r.driverId || 'Driver').trim() + ' – ' + dtAsanaIssue_(r) + ' – ' + action;
}
/* Body: the note, the summary, then the link back to the tool (opens the page and highlights this driver). */
function dtAsanaNotes(r, by) {
  var picked = dtCleanActions_(r.actions);
  return (picked.length ? 'Action' + (picked.length > 1 ? 's' : '') + ' chosen: ' + picked.join(' + ') + '\n\n' : '') + (r.note ? 'Note: ' + r.note + '\n\n' : '') + (r.summary || '') +
    '\n\nOpen this driver in the tool: ' + DT_TOOL_URL + '?driver=' + encodeURIComponent(r.driverId || '') +
    '\nDriver Performance list: ' + DT_TOOL_URL +
    '\nCreated from the Big Red Operations Center → Planning → Driver Performance' + (by ? ' by ' + by : '') + '.';
}
/* Task label used only for the de-duplication key: "Driver review · Severity 2" (no action words; the humans' note goes in the task notes). */
function dtTaskLabel(r) { var s = Number(r.severity) || 0; return 'Driver review' + (s ? ' · Severity ' + s : ''); }

/* ------------------------ round 8: New task ------------------------ */
function dtGidFromUrl_(url) { var m = String(url || '').match(/(\d{10,})(?:\/f)?\/?$/); return m ? m[1] : ''; }
/* Marks the previous Asana task complete (PUT /tasks/{gid} {data:{completed:true}}, the same Bearer token that creates tasks) and leaves a
 * "Superseded by" comment first. Never throws; sets out.closed / out.closeError / out.commented / out.replacedGid. Nothing is deleted or edited. */
function dtCloseOld_(out, pat, oldGid, newUrl) {
  out.replacedGid = oldGid || ''; out.closed = false; out.commented = false;
  if (!/^\d{6,}$/.test(String(oldGid || ''))) { out.closeError = 'The earlier task id is unknown'; return out; }
  if (String(oldGid) === String(out.gid || '')) { out.closeError = 'Same task'; return out; }
  try {
    var c = UrlFetchApp.fetch('https://app.asana.com/api/1.0/tasks/' + oldGid + '/stories', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + pat },
      payload: JSON.stringify({ data: { text: 'Superseded by a new task: ' + newUrl } })
    });
    out.commented = c.getResponseCode() < 300;
  } catch (x) { /* the comment is optional */ }
  try {
    var p = UrlFetchApp.fetch('https://app.asana.com/api/1.0/tasks/' + oldGid, {
      method: 'put', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + pat },
      payload: JSON.stringify({ data: { completed: true } })
    });
    var pc = p.getResponseCode();
    if (pc < 300) out.closed = true;
    else { var pj = {}; try { pj = JSON.parse(p.getContentText()); } catch (y) {} out.closeError = 'Asana ' + pc + ': ' + ((pj.errors && pj.errors[0] && pj.errors[0].message) || 'error'); }
  } catch (x) { out.closeError = String(x && x.message || x); }
  return out;
}

/* Per-driver task log: one row per Asana task this tool created, kept in its own tab so it survives Remove, close and re-add (the saved
 * list only holds the CURRENT row). Append-only. "Replaces GID" links a task to the one it superseded; the reader derives "replaced by". */
var DT_TASKS_TAB = 'Driver Tool Tasks';
var DT_TASKS_HEADER = ['Sent at', 'Driver ID', 'Driver', 'Station', 'Task GID', 'Task URL', 'Actions', 'Owner', 'Due', 'Note', 'Severity', 'Sent by', 'Replaces GID', 'Old task completed', 'Window start'];
var DT_LOG_HEADER = ['When', 'Key', 'Driver ID', 'Station', 'Action', 'Owner', 'Asana URL', 'By', 'Section', 'Window start'];
function dtTaskLogRow_(e) {
  return [e.sentAt || '', e.driverId || '', e.driver || '', e.station || '', String(e.gid || ''), e.url || '', dtCleanActions_(e.actions).join(' + '), e.owner || '', e.due_on || '',
    String(e.note || '').slice(0, 300), Number(e.severity) || 0, e.by || '', e.replacesGid || '', e.oldClosed || '', e.windowStart || ''];
}
function dtTaskLogAppend_(e) { dtSheet_(DT_TASKS_TAB, DT_TASKS_HEADER).appendRow(dtTaskLogRow_(e)); }
function dtTsIso_(v) { return v instanceof Date ? v.toISOString() : String(v || ''); }
function dtDayStr_(v) { return v instanceof Date ? dtDetroitDay_(v) : String(v || '').slice(0, 10); }
/* Pure: task-log rows (+ the older Driver Tool Log rows) → { driverId: [task, …] } newest first. A task is {gid,url,sentAt,actions,owner,due_on,note,
 * severity,by,replacesGid,oldClosed,windowStart,replacedByGid,replacedByUrl,replacedAt,legacy}. Sends from before round 8 exist only in the older
 * log (no actions or due date: the page fills those from the live Asana task). */
function dtTasksByDriver(taskRows, sentLogRows) {
  var list = [], seen = {};
  (taskRows || []).forEach(function (r) {
    if (!r || !r[1] || !r[5]) return;
    var gid = String(r[4] || dtGidFromUrl_(r[5]));
    list.push({ sentAt: dtTsIso_(r[0]), driverId: String(r[1]), driver: String(r[2] || ''), station: String(r[3] || ''), gid: gid, url: String(r[5]), actions: dtCleanActions_(String(r[6] || '').split(/\s*\+\s*/)),
      owner: String(r[7] || ''), due_on: dtDayStr_(r[8]), note: String(r[9] || ''), severity: Number(r[10]) || 0, by: String(r[11] || ''), replacesGid: String(r[12] || ''), oldClosed: String(r[13] || ''), windowStart: dtDayStr_(r[14]) });
    seen[gid] = true;
  });
  (sentLogRows || []).forEach(function (r) {
    if (!r || !r[2] || !r[6]) return;
    var gid = dtGidFromUrl_(r[6]); if (gid && seen[gid]) return;
    if (gid) seen[gid] = true;
    list.push({ sentAt: dtTsIso_(r[0]), driverId: String(r[2]), driver: '', station: String(r[3] || ''), gid: gid, url: String(r[6]), actions: [], owner: String(r[5] || ''), due_on: '', note: '', severity: 0, by: String(r[7] || ''),
      replacesGid: '', oldClosed: '', windowStart: dtDayStr_(r[9]), legacy: true, label: String(r[4] || '') });
  });
  var byGid = {}; list.forEach(function (t) { if (t.gid) byGid[t.gid] = t; });
  list.forEach(function (t) { var o = t.replacesGid && byGid[t.replacesGid]; if (o && !o.replacedByGid) { o.replacedByGid = t.gid; o.replacedByUrl = t.url; o.replacedAt = t.sentAt; } });
  var out = {};
  list.sort(function (a, b) { if (a.sentAt !== b.sentAt) return a.sentAt < b.sentAt ? 1 : -1; var ga = String(a.gid), gb = String(b.gid); return ga.length !== gb.length ? gb.length - ga.length : ga < gb ? 1 : ga > gb ? -1 : 0; });   // same instant: the higher (newer) Asana id first
  list.forEach(function (t) { (out[t.driverId] = out[t.driverId] || []).push(t); });
  return out;
}
function dtAttachTasks(data, taskRows, sentLogRows) { data.taskLog = dtTasksByDriver(taskRows, sentLogRows); return data; }

/* GET action=driversAsanaTasks — READ-ONLY. Tasks in the Cliff Assigned Tasks project: open ones plus those completed in the
 * last 30 days. Returns { project, tasks:[{gid,name,assignee,section,due_on,completed,completed_at,url}], byAssignee:{name:[gid]},
 * byDriver:{driverId:[gid]} }. A task is linked to a driver when its title or notes contain the driver's full name
 * (scorecard name or Associates legal name, whole words) or Driver ID, or when this tool created it (Driver Tool Log). */
function driverToolAsanaTasksGet_(e) {
  try {
    var props = PropertiesService.getScriptProperties();
    var pat = props.getProperty('ASANA_PAT');
    if (!pat) return dtJson_({ ok: false, error: 'ASANA_PAT is not set in Script Properties.' });
    var project = props.getProperty('ASANA_PROJECT_GID') || DT_ASANA_PROJECT_DEFAULT;
    var since = new Date(Date.now() - 30 * 864e5).toISOString();
    var fields = 'name,notes,assignee.name,assignee.email,due_on,completed,completed_at,permalink_url,memberships.section.name,memberships.project.gid';
    var tasks = [], offset = '', guard = 0;
    do {
      var url = 'https://app.asana.com/api/1.0/projects/' + project + '/tasks?limit=100&completed_since=' + encodeURIComponent(since) +
                '&opt_fields=' + encodeURIComponent(fields) + (offset ? '&offset=' + encodeURIComponent(offset) : '');
      var res = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + pat } });
      if (res.getResponseCode() >= 300) throw new Error('Asana tasks ' + res.getResponseCode());
      var j = JSON.parse(res.getContentText());
      tasks = tasks.concat(j.data || []);
      offset = j.next_page && j.next_page.offset || '';
    } while (offset && ++guard < 10);
    var ssc = SpreadsheetApp.openById(DT_SCORECARD_ID);
    var drv = ssc.getSheetByName('Drivers').getDataRange().getValues();
    var extra = [];
    try {
      [['Route Days', 'Driver'], ['Safety & Quality', 'Name on Scorecard']].forEach(function (tn) {
        var sh = ssc.getSheetByName(tn[0]); if (!sh) return;
        var X = dtHeader_(sh.getDataRange().getValues());
        if (X.c['Driver ID'] === undefined || X.c[tn[1]] === undefined) return;
        X.rows.forEach(function (r) { if (r[X.c['Driver ID']] && r[X.c[tn[1]]]) extra.push({ id: String(r[X.c['Driver ID']]), name: String(r[X.c[tn[1]]]) }); });
      });
    } catch (x) {}
    var sentGids = {};
    try { var log = SpreadsheetApp.openById(DT_DATA_ID).getSheetByName('Driver Tool Log');
      if (log) log.getDataRange().getValues().slice(1).forEach(function (r) { var m = String(r[6] || '').match(/(\d{10,})\/?(?:f)?$/); if (m && r[2]) sentGids[m[1]] = String(r[2]); });
    } catch (x) {}
    return dtJson_({ ok: true, data: dtAsanaPrivate_(dtAsanaShape(tasks, drv, sentGids, project, extra), sentGids) });
  } catch (err) { return dtJson_({ ok: false, error: String(err && err.message || err) }); }
}
/* Pure: privacy filter (Clifford 12/11: Cliff's assigned tasks are private). Keeps only tasks this tool created (Driver Tool Log)
 * or tasks linked to a driver, drops the by-person grouping, and marks each kept task `sentByTool`. */
function dtAsanaPrivate_(shaped, sentGids) {
  var linked = {};
  Object.keys(shaped.byDriver || {}).forEach(function (id) { (shaped.byDriver[id] || []).forEach(function (g) { linked[g] = true; }); });
  var keep = {};
  shaped.tasks = (shaped.tasks || []).filter(function (t) {
    var sent = !!(sentGids && sentGids[String(t.gid)]);
    if (!sent && !linked[String(t.gid)]) return false;
    t.sentByTool = sent; keep[String(t.gid)] = true; return true;
  });
  var byDriver = {};
  Object.keys(shaped.byDriver || {}).forEach(function (id) {
    var g = shaped.byDriver[id].filter(function (x) { return keep[x]; });
    if (g.length) byDriver[id] = g;
  });
  shaped.byDriver = byDriver;
  shaped.byAssignee = {};
  shaped.ambiguous = (shaped.ambiguous || []).filter(function (a) { return keep[a.gid]; });
  shaped.privateView = true;
  return shaped;
}
/* Pure: shape + match. drvRows = Drivers tab incl. header. */
/* extraNames (optional): [{id, name}] spellings from Route Days / Safety & Quality, which carry the Driver ID. */
function dtAsanaShape(tasks, drvRows, sentGids, project, extraNames) {
  var H = dtHeader_(drvRows), people = [], owners = {};
  H.rows.forEach(function (r) {
    var id = r[H.c['Driver ID']]; if (!id) return;
    var raw = [r[H.c['Driver']], H.c['Legal Name (Associates)'] !== undefined ? r[H.c['Legal Name (Associates)']] : '']
      .concat(String(H.c['Other Names (for matching)'] !== undefined ? r[H.c['Other Names (for matching)']] || '' : '').split(/[;,]/)), forms = {};
    raw.forEach(function (n) {
      var t = dtNameTokens_(n); if (t.tokens.length < 2) return;
      forms[t.key] = true;                                                   // as written
      forms[t.tokens[0] + ' ' + t.tokens[t.tokens.length - 1] + (t.suffix ? ' ' + t.suffix : '')] = true;   // first + last (+ Jr/Sr)
    });
    people.push({ id: String(id), label: String(r[H.c['Driver']] || ''), forms: forms });
  });
  var pById = {}; people.forEach(function (p) { pById[p.id] = p; });
  (extraNames || []).forEach(function (x) {
    var p = pById[String(x.id)]; if (!p) return;
    var t = dtNameTokens_(x.name); if (t.tokens.length < 2) return;
    p.forms[t.key] = true;
    p.forms[t.tokens[0] + ' ' + t.tokens[t.tokens.length - 1] + (t.suffix ? ' ' + t.suffix : '')] = true;
  });
  // Partial spellings of a longer name ("Shawn Colter" for "Shawn Colter Regenos"): first name + one other word, only used when unique to one driver.
  people.forEach(function (p) {
    Object.keys(p.forms).forEach(function (k) {
      var t = dtNameTokens_(k); if (t.tokens.length < 3) return;
      for (var i = 1; i < t.tokens.length; i++) p.forms[t.tokens[0] + ' ' + t.tokens[i]] = true;
    });
    p.names = Object.keys(p.forms);
  });
  people.forEach(function (p) { p.names.forEach(function (k) { (owners[k] = owners[k] || {})[p.id] = true; }); });
  // A name form shared by two drivers (the two Brandon Johnsons) is never used to link a task; such tasks are listed under `ambiguous`.
  people.forEach(function (p) { p.shared = p.names.filter(function (k) { return Object.keys(owners[k]).length > 1; }); p.names = p.names.filter(function (k) { return Object.keys(owners[k]).length === 1; }); });
  var out = { project: project, tasks: [], byAssignee: {}, byDriver: {}, ambiguous: [], fetchedAt: new Date().toISOString() };
  (tasks || []).forEach(function (t) {
    var sec = (t.memberships || []).filter(function (m) { return !m.project || String(m.project.gid) === String(project); })[0];
    var who = t.assignee && t.assignee.name || 'Unassigned';
    out.tasks.push({ gid: String(t.gid), name: t.name || '', assignee: who, section: sec && sec.section ? sec.section.name : '',
      due_on: t.due_on || '', completed: !!t.completed, completed_at: t.completed_at || '', url: t.permalink_url || '' });
    (out.byAssignee[who] = out.byAssignee[who] || []).push(String(t.gid));
    var text = ' ' + (String(t.name || '') + ' ' + String(t.notes || '')).toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
    var hits = {};
    if (sentGids && sentGids[String(t.gid)]) hits[sentGids[String(t.gid)]] = true;
    people.forEach(function (p) {
      if (text.indexOf(' ' + p.id.toLowerCase() + ' ') > -1) { hits[p.id] = true; return; }
      p.names.forEach(function (n) { var k = ' ' + n.replace(/[^a-z0-9]+/g, ' ').trim() + ' '; if (text.indexOf(k) > -1) hits[p.id] = true; });
    });
    var amb = {};
    people.forEach(function (p) { if (!hits[p.id]) p.shared.forEach(function (n) { if (text.indexOf(' ' + n + ' ') > -1) amb[p.label] = true; }); });
    if (!Object.keys(hits).length && Object.keys(amb).length) out.ambiguous.push({ gid: String(t.gid), name: t.name || '', candidates: Object.keys(amb) });
    Object.keys(hits).forEach(function (id) { (out.byDriver[id] = out.byDriver[id] || []).push(String(t.gid)); });
  });
  return out;
}

/* Sections of the target project: [{gid, name}] */
function dtAsanaListSections_(project, pat) {
  var res = UrlFetchApp.fetch('https://app.asana.com/api/1.0/projects/' + project + '/sections?limit=100', {
    method: 'get', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + pat }
  });
  if (res.getResponseCode() >= 300) throw new Error('Asana sections ' + res.getResponseCode());
  return (JSON.parse(res.getContentText()).data || []);
}

/* Configured section gid first (only if it still exists in the project); else section whose title matches the owner. */
function dtResolveSection_(owner, configuredGid, sections) {
  var hit = configuredGid && sections.filter(function (s) { return String(s.gid) === String(configuredGid); })[0];
  if (hit) return { gid: hit.gid, name: hit.name, how: 'configured gid' };
  var aliases = (DT_SECTION_ALIASES[owner] || [String(owner).toLowerCase()]);
  var byName = sections.filter(function (s) {
    var t = String(s.name || '').trim().toLowerCase();
    return aliases.some(function (a) { return t === a || t.split(/[^a-z]+/).indexOf(a) > -1; });
  })[0];
  if (byName) return { gid: byName.gid, name: byName.name, how: configuredGid ? 'name match (configured gid gone)' : 'name match' };
  return { gid: '', name: '', how: 'no section for ' + owner + ' → project default section' };
}


/* ------------------------- compute (Sheets) -------------------------- */
function driverToolCompute_() {
  var ss = SpreadsheetApp.openById(DT_SCORECARD_ID);
  function vals(name) { var sh = ss.getSheetByName(name); return sh ? sh.getDataRange().getValues() : null; }
  var data = dtCompute({
    drivers: vals('Drivers'), routeDays: vals('Route Days'), settings: vals('Settings'), nineDetail: vals('9mo Detail'),
    reliabilityLog: vals('Reliability Log'), awarenessLog: vals('Awareness Log'), sqWeekly: vals('Safety & Quality')
  }, { now: new Date(), fixes: dtReadRouteFixes_() });
  // History: record THIS data week (earlier weeks are never rewritten), then attach each driver's history.
  try {
    var st = dtReadState_();
    var lock = LockService.getScriptLock(); lock.waitLock(10000);
    var hist;
    try { hist = dtHistoryRecord_(data, st); } finally { lock.releaseLock(); }
    dtAttachHistory(data, hist);
    data.historyAvailable = true;
  } catch (x) { data.historyAvailable = false; data.historyError = String(x && x.message || x); }
  // Per-driver task log (every Asana task this tool created, with actions / owner / due date), kept across Remove and re-add.
  try {
    dtAttachTasks(data, dtSheet_(DT_TASKS_TAB, DT_TASKS_HEADER).getDataRange().getValues().slice(1), dtSheet_('Driver Tool Log', DT_LOG_HEADER).getDataRange().getValues().slice(1));
  } catch (x) { data.taskLog = {}; data.taskLogError = String(x && x.message || x); }
  return data;
}

/* ------------------------ v5 data rules (Clifford 12/10 round 3) ------------------------ *
 * Efficiency is recomputed from the scorecard's Route Days rows so these rules can be applied; with all rules switched off it
 * equals the scorecard's own Efficiency column (checked in the tests).
 *   AT routes      Route name starts with "AT" (AT28 etc.). They are not route days and do not count toward efficiency.
 *                  The Route Days tab has no stop counts, so the route name is the marker. atIgnoreAll=true ignores every AT route
 *                  (Clifford: "you can always ignore those"). Set it to false to ignore only AT routes planned under atMaxPlanned minutes.
 *   Impossible     Min Over below `floor` (-300) is excluded (routes are ~600 min; -300 means finishing 5 h inside plan+60).
 *   Out of order   see DT_ROUTE_FIXES and the optional Route Days columns "Out Of Order" + "Last Stop Actual" + "Last Stop Planned".
 *   Outlier cap    every remaining day is capped to +/-`cap` (300) before averaging.
 *   Station        the station with >= stationMinShare (75%) of the driver's counted route days in the window; otherwise DII5.      */
var DT_EFF_RULES = {
  floor: -300, cap: 300,
  atPattern: /^AT\d*/i, atIgnoreAll: true, atMaxPlanned: 200,
  stationMinShare: 0.75, stationDefault: 'DII5',
  trendEff: 5, trendRel: 0.05, trendAw: 0, trendSq: 1
};
/* One-off corrections where the sheet cannot say (no last-stop times in Route Days). Min Over replaces the sheet's value.
 * More can be added without code in the optional tab "Driver Tool Route Fixes" of BRDZ Ops Center Data: Date | Route | Driver ID | Min Over | Why. */
var DT_ROUTE_FIXES = [
  { date: '2026-11-23', route: 'CX296', driverId: 'AYL7MFF8FMAEG', over: 12,
    why: 'Out of order: last stop completed 6:48 vs planned last stop 6:36 = +12 min (Clifford 12/10)' }
];
var DT_FIXES_TAB = 'Driver Tool Route Fixes';
function dtReadRouteFixes_() {
  var out = DT_ROUTE_FIXES.slice();
  try {
    var sh = SpreadsheetApp.openById(DT_DATA_ID).getSheetByName(DT_FIXES_TAB);
    if (sh) sh.getDataRange().getValues().slice(1).forEach(function (r) {
      var d = dtIso_(r[0]), v = dtNum_(r[3]);
      if (d && r[1] && r[2] && v !== null) out.push({ date: d, route: String(r[1]), driverId: String(r[2]), over: v, why: String(r[4] || 'Route fix tab') });
    });
  } catch (x) {}
  return out;
}

/* Parses Route Days into one record per route day (all rows; rules are applied by dtEffValue_). */
function dtParseRouteDays_(RD, fixes) {
  var c = RD.c, fx = {}, recs = [], names = {};
  (fixes || []).forEach(function (f) { fx[[f.date, String(f.route).toUpperCase(), f.driverId].join('|')] = f; });
  function tv(r, k) { return c[k] !== undefined ? r[c[k]] : ''; }
  RD.rows.forEach(function (r) {
    var w = dtDay_(r[c['Week Start']]); if (w === null) return;
    var id = r[c['Driver ID']]; if (!id) return;
    var day = c['Date'] !== undefined ? dtDay_(r[c['Date']]) : w;
    var route = String(tv(r, 'Route') || '').trim();
    var counts = r[c['Counts: Efficiency']]; counts = counts === true || String(counts).toUpperCase() === 'TRUE';
    var rec = { id: String(id), w: w, day: day === null ? w : day, station: String(tv(r, 'Station') || ''), route: route,
      planned: dtNum_(tv(r, 'Amazon Planned (min)')), over: dtNum_(r[c['Min Over / (Under)']]),
      resc: Number(r[c['Planned Min Rescued From Driver']]) || 0, counts: counts, fix: null };
    var f = fx[[dtIsoDay_(rec.day), route.toUpperCase(), rec.id].join('|')];
    if (f) rec.fix = { over: f.over, why: f.why };
    else if (String(tv(r, 'Out Of Order')).toUpperCase() === 'TRUE' && c['Last Stop Actual'] !== undefined && c['Last Stop Planned'] !== undefined) {
      var a = dtTimeMin_(r[c['Last Stop Actual']]), p = dtTimeMin_(r[c['Last Stop Planned']]);
      if (a !== null && p !== null) { var dl = a - p; if (dl < -720) dl += 1440; if (dl > 720) dl -= 1440; rec.fix = { over: Math.round(dl * 10) / 10, why: 'Out of order: last stop vs planned last stop' }; }
    }
    recs.push(rec);
    var nm = String(tv(r, 'Driver') || '').trim(); if (nm) (names[rec.id] = names[rec.id] || {})[nm] = true;
  });
  return { recs: recs, names: names, hasRoute: c['Route'] !== undefined };
}
/* Minutes since midnight from a Date (Sheets time cell), a day fraction, or "6:48 PM" / "18:48". */
function dtTimeMin_(v) {
  if (v instanceof Date) return v.getHours() * 60 + v.getMinutes();
  if (typeof v === 'number') return Math.round((v - Math.floor(v)) * 1440);
  var m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/);
  if (!m) return null;
  var h = Number(m[1]), mi = Number(m[2]), ap = m[3] && m[3].toLowerCase();
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  return h * 60 + mi;
}
/* What one route day contributes: { use, v, rule, was }. rule: '' (plain) | 'AT route' | 'impossible' | 'out of order' | 'capped'. */
function dtEffValue_(rec, E) {
  E = E || DT_EFF_RULES;
  if (!rec.counts) return { use: false, rule: 'not counted' };
  if (rec.route && E.atPattern.test(rec.route) && (E.atIgnoreAll || (rec.planned !== null && rec.planned < E.atMaxPlanned))) return { use: false, rule: 'AT route', was: rec.over };
  var v = rec.over, rule = '';
  if (rec.fix) { v = rec.fix.over; rule = 'out of order'; }
  if (v === null || v === undefined) return { use: false, rule: 'no value' };
  if (v < E.floor) return { use: false, rule: 'impossible', was: v };
  var was = v;
  if (v > E.cap) { v = E.cap; rule = rule || 'capped'; } else if (v < -E.cap) { v = -E.cap; rule = rule || 'capped'; }
  return { use: true, v: v, rule: rule, was: was };
}
/* Per-driver aggregate of route days in a set of weeks ({week: true}). */
function dtWindowAgg_(recs, weekSet, E) {
  var out = {};
  recs.forEach(function (r) {
    if (!weekSet[r.w]) return;
    var x = out[r.id] || (out[r.id] = { s: 0, n: 0, resc: 0, weeks: {}, stn: {}, adj: [] });
    var e = dtEffValue_(r, E);
    if (!e.use) { if (e.rule === 'AT route' || e.rule === 'impossible') x.adj.push({ day: dtIsoDay_(r.day), route: r.route, rule: e.rule, was: e.was === undefined ? null : Math.round(e.was * 10) / 10, now: null, station: r.station }); return; }
    x.s += e.v; x.n++; if (r.resc > 0) x.resc++;
    x.weeks[r.w] = (x.weeks[r.w] || 0) + 1;
    if (r.station) x.stn[r.station] = (x.stn[r.station] || 0) + 1;
    if (e.rule) x.adj.push({ day: dtIsoDay_(r.day), route: r.route, rule: e.rule, was: Math.round(e.was * 10) / 10, now: Math.round(e.v * 10) / 10, why: r.fix ? r.fix.why : '', station: r.station });
  });
  return out;
}
/* Everything the metrics need, parsed once: route days, reliability points, awareness points (names resolved), weekly S&Q. */
function dtBuildCtx_(tabs, opts) {
  opts = opts || {};
  var D = dtHeader_(tabs.drivers), RD = dtHeader_(tabs.routeDays);
  var P = dtParseRouteDays_(RD, opts.fixes === undefined ? DT_ROUTE_FIXES : opts.fixes);
  var ctx = { recs: P.recs, hasRoute: P.hasRoute, rel: {}, aw: {}, sq: {}, E: opts.rules || DT_EFF_RULES, hasRelLog: false, hasAwLog: false, hasSq: false,
    nameReport: { awareness: [], unmatchedAwareness: [], variants: [] }, weekSet: {} };
  P.recs.forEach(function (r) { ctx.weekSet[r.w] = true; });
  ctx.weekList = Object.keys(ctx.weekSet).map(Number).sort(function (a, b) { return a - b; });
  var sqNames = {};
  if (tabs.sqWeekly && tabs.sqWeekly.length > 1) { var SQ0 = dtHeader_(tabs.sqWeekly);
    SQ0.rows.forEach(function (r) { var id = r[SQ0.c['Driver ID']], nm = String(r[SQ0.c['Name on Scorecard']] || '').trim(); if (id && nm) (sqNames[id] = sqNames[id] || {})[nm] = true; }); }
  var allNames = {};
  [P.names, sqNames].forEach(function (src) { Object.keys(src).forEach(function (id) { Object.keys(src[id]).forEach(function (n) { (allNames[id] = allNames[id] || {})[n] = true; }); }); });
  var people = dtPeople_(D, allNames); ctx.people = people;
  if (tabs.reliabilityLog && tabs.reliabilityLog.length > 1) {
    ctx.hasRelLog = true; var RL = dtHeader_(tabs.reliabilityLog);
    RL.rows.forEach(function (r) { var w = dtDay_(r[RL.c['Week Start']]), id = r[RL.c['Driver ID']]; if (w === null || !id) return;
      var p = dtNum_(r[RL.c['Points Used']]); var a = (ctx.rel[id] = ctx.rel[id] || {}); a[w] = (a[w] || 0) + (p || 0); });
  }
  if (tabs.awarenessLog) {
    var hi = -1; tabs.awarenessLog.forEach(function (r, i) { if (hi < 0 && /^Week Start/i.test(String(r[0]))) hi = i; });
    if (hi > -1) {
      ctx.hasAwLog = true; var AW = dtHeader_(tabs.awarenessLog.slice(hi)), seenVar = {};
      var active = {}; P.recs.forEach(function (r) { (active[r.w] = active[r.w] || {})[r.id] = true; });
      AW.rows.forEach(function (r) {
        var w = dtDay_(r[0]); if (w === null) return;
        var name = String(r[AW.c['Driver']] || '').trim(); if (!name) return;
        var m = dtResolveName_(name, people, active[w]);
        if (!m.id) { ctx.nameReport.unmatchedAwareness.push({ name: name, week: dtIsoDay_(w), points: dtNum_(r[AW.c['Points']]) || 0, candidates: m.candidates, why: m.why }); return; }
        var a = (ctx.aw[m.id] = ctx.aw[m.id] || {}); a[w] = (a[w] || 0) + (dtNum_(r[AW.c['Points']]) || 0);
        if (m.method !== 'exact' && !seenVar[name + m.id]) { seenVar[name + m.id] = true;
          ctx.nameReport.awareness.push({ name: name, matchedTo: people.byId[m.id].label, id: m.id, method: m.method, week: dtIsoDay_(w) }); }
      });
    }
  }
  if (tabs.sqWeekly && tabs.sqWeekly.length > 1) {
    ctx.hasSq = true; var SQ = dtHeader_(tabs.sqWeekly);
    SQ.rows.forEach(function (r) { var w = dtDay_(r[SQ.c['Week Start']]), id = r[SQ.c['Driver ID']], v = dtNum_(r[SQ.c['Safety & Quality']]); if (w === null || !id || v === null) return;
      (ctx.sq[id] = ctx.sq[id] || {})[w] = v; });
  }
  ctx.nameReport.variants = dtNameVariants_(people, D, P.names, sqNames);
  return ctx;
}
/* Metrics of every driver for a set of weeks (array of week serials). */
function dtMetrics_(ctx, weeks) {
  var set = {}; weeks.forEach(function (w) { set[w] = true; });
  var M = { weeks: weeks, set: set, agg: dtWindowAgg_(ctx.recs, set, ctx.E) };
  function sumOver(src, id) { var o = src[id], s = 0, any = false; if (o) weeks.forEach(function (w) { if (o[w] !== undefined) { s += o[w]; any = true; } }); return any ? s : 0; }
  M.relPts = function (id) { return sumOver(ctx.rel, id); };
  M.awPts = function (id) { return sumOver(ctx.aw, id); };
  M.sqAvg = function (id) { var o = ctx.sq[id], s = 0, n = 0; if (o) weeks.forEach(function (w) { if (o[w] !== undefined) { s += o[w]; n++; } }); return n ? Math.round(s / n * 100) / 100 : null; };
  M.weeksWorked = function (id) { var x = M.agg[id]; return x ? Object.keys(x.weeks).length : 0; };
  return M;
}
/* One driver's metric set from dtMetrics_ (reliability/awareness/S&Q fall back to the Drivers tab values only when a source log is absent). */
function dtDriverMetrics_(M, ctx, id, tab) {
  var x = M.agg[id], ww = M.weeksWorked(id);
  var m = { pace: x && x.n ? x.s / x.n : null, days: x ? x.n : 0, resc: x && x.n ? x.resc / x.n : null, weeksWorked: ww, stn: x ? x.stn : {}, adj: x ? x.adj : [] };
  m.reliability = ctx.hasRelLog ? (ww ? M.relPts(id) / ww : null) : (tab ? tab.reliability : null);
  m.awareness = ctx.hasAwLog ? M.awPts(id) : (tab ? tab.awareness : 0);
  m.sqAvg = ctx.hasSq ? M.sqAvg(id) : (tab ? tab.sqAvg : null);
  return m;
}
/* Station by where the driver's counted route days were: >= stationMinShare at one station → that station, otherwise DII5. */
function dtAssignStation_(stn, label, E) {
  E = E || DT_EFF_RULES;
  var n4 = stn.DII4 || 0, n5 = stn.DII5 || 0, t = n4 + n5;
  if (!t) return { station: label, n4: n4, n5: n5, how: 'no counted route days: keeps the scorecard label' };
  if (n4 / t >= E.stationMinShare) return { station: 'DII4', n4: n4, n5: n5, how: n4 + ' of ' + t + ' route days at DII4' };
  if (n5 / t >= E.stationMinShare) return { station: 'DII5', n4: n4, n5: n5, how: n5 + ' of ' + t + ' route days at DII5' };
  return { station: E.stationDefault, n4: n4, n5: n5, how: 'mixed (' + n4 + ' DII4 / ' + n5 + ' DII5): defaults to ' + E.stationDefault };
}
/* "Better" per metric: efficiency, reliability, awareness: lower is better; S&Q (9mo): higher is better. dir: 'better' | 'worse' | 'flat' | null (no data). */
function dtTrendDir_(cur, prev, lowerIsBetter, tol) {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return null;
  var d = cur - prev; if (Math.abs(d) <= tol) return 'flat';
  return (lowerIsBetter ? d < 0 : d > 0) ? 'better' : 'worse';
}
function dtTrends_(cur, prev, E) {
  var t = {}, r = function (v) { return v === null || v === undefined ? null : Math.round(v * 100) / 100; };
  t.eff = { cur: r(cur.pace), prev: r(prev.pace), dir: dtTrendDir_(cur.pace, prev.pace, true, E.trendEff) };
  t.rel = { cur: r(cur.reliability), prev: r(prev.reliability), dir: dtTrendDir_(cur.reliability, prev.reliability, true, E.trendRel) };
  t.aw = { cur: r(cur.awareness), prev: r(prev.awareness), dir: dtTrendDir_(cur.awareness, prev.awareness, true, E.trendAw) };
  t.nine = { cur: r(cur.sqAvg), prev: r(prev.sqAvg), dir: dtTrendDir_(cur.sqAvg, prev.sqAvg, false, E.trendSq), basis: 'S&Q average' };
  return t;
}

/* Pure function (no Apps Script services) so it can be tested in Node.
 * tabs: arrays of rows incl. header row, as returned by getValues(). Optional: nineDetail, reliabilityLog, awarenessLog, sqWeekly. */
function dtCompute(tabs, opts) {
  opts = opts || {};
  var R = dtRulesFromSettings(tabs.settings);
  var S = dtSettings_(tabs.settings || []);
  var D = dtHeader_(tabs.drivers);
  if (D.c['Amazon Status'] === undefined) throw new Error('Drivers tab: "Amazon Status" column not found (needed to leave out drivers who are not on the Associates roster).');
  var winStart = S.windowStart, latest = S.latest;
  if (!winStart || !latest) throw new Error('Settings tab: window dates not found');
  var ws = dtDay_(winStart), we = dtDay_(latest);
  var ctx = dtBuildCtx_(tabs, opts);
  var weekList = ctx.weekList;
  var window = weekList.filter(function (w) { return w >= ws && w <= we; });
  var recent = window.slice(-R.recentWeeks);
  var lastWk = window.length ? window[window.length - 1] : we;
  var prior = weekList.filter(function (w) { return w >= ws - 7 && w <= we - 7; });
  var M6 = dtMetrics_(ctx, window), M2 = dtMetrics_(ctx, recent), M1 = dtMetrics_(ctx, [lastWk]), MP = dtMetrics_(ctx, prior);
  DT_NINE_LOADED = !!(tabs.nineDetail && tabs.nineDetail.length > 1);
  var nine = dtNineDetail_(tabs.nineDetail, ws, we);

  var out = [], excluded = {}, stationChanges = [], adjustments = [];
  D.rows.forEach(function (r) {
    var inRank = r[D.c['In Rankings']];
    if (!(inRank === true || String(inRank).toUpperCase() === 'TRUE')) return;
    var roster = String(r[D.c['Amazon Status']] || '').trim().toLowerCase();
    if (roster !== 'active') { excluded[roster || 'blank'] = (excluded[roster || 'blank'] || 0) + 1; return; }
    var id = r[D.c['Driver ID']];
    var tab = { reliability: dtNum_(r[D.c['Reliability']]), awareness: dtNum_(r[D.c['Awareness']]) || 0, sqAvg: dtNum_(r[D.c['Safety & Quality']]) };
    var A6 = dtDriverMetrics_(M6, ctx, id, tab), A2 = dtDriverMetrics_(M2, ctx, id, null), A1 = dtDriverMetrics_(M1, ctx, id, null), AP = dtDriverMetrics_(MP, ctx, id, null);
    var pace = A6.pace;
    var label = r[D.c['Station']] || '';
    var st = dtAssignStation_(A6.stn, label, ctx.E);
    var d = {
      driverId: id,
      driver: r[D.c['Driver']],
      station: st.station,
      stationLabel: label,
      stationDays: { DII4: st.n4, DII5: st.n5 },
      routeDays: A6.days,
      pace: pace === null ? null : Math.round(pace * 10) / 10,
      tabPace: dtNum_(r[D.c['Efficiency']]),
      recentPace: A2.pace === null ? null : Math.round(A2.pace * 10) / 10,
      recentDays: A2.days,
      latestPace: A1.pace === null ? null : Math.round(A1.pace * 10) / 10,
      weeksWorked: A6.weeksWorked,
      rescuedPct: A6.resc,
      overPaidPct: dtNum_(r[D.c['Over Block %']]),
      nineRating: r[D.c['9mo Ranking']] || '',
      nineScore: dtNum_(r[D.c['9mo Score']]),
      reliability: A6.reliability,
      awareness: A6.awareness,
      sqAvg: A6.sqAvg,
      comm: D.c['Communication'] !== undefined ? dtNum_(r[D.c['Communication']]) : null
    };
    d.sqTier = dtSqTier_(d.sqAvg, R);
    d.adjusted = A6.adj;
    dtSeverity(d, R);
    d.trend = dtTrends_(A6, AP, ctx.E);
    d.nineDriver = dtNineSentence_(d, nine[id]);
    d.summary = dtSummary_(d);
    if (st.station !== label) { d.stationNote = 'Scorecard label ' + label + '; ' + st.how; stationChanges.push({ driver: d.driver, id: id, from: label, to: st.station, DII4: st.n4, DII5: st.n5, severity: d.severity }); }
    A6.adj.forEach(function (a) { adjustments.push({ driver: d.driver, id: id, station: d.station, day: a.day, route: a.route, rule: a.rule, was: a.was, now: a.now, why: a.why || '' }); });
    out.push(d);
  });

  out.sort(function (x, y) { return y.severity - x.severity || y.reds.length - x.reds.length || y.yellows.length - x.yellows.length || (y.pace || 0) - (x.pace || 0); });
  var counts = {}, listed = {};
  out.forEach(function (d) {
    var c = counts[d.station] = counts[d.station] || { 1: 0, 2: 0, 3: 0 };
    if (d.severity) { c[d.severity]++; listed[d.station] = (listed[d.station] || 0) + 1; }
  });
  return {
    version: DT_VERSION,
    window: { start: dtIso_(winStart), end: dtIso_(new Date(dtDate_(latest).getTime() + 6 * 864e5)), lastWeek: dtIso_(latest) },
    priorWindow: { start: prior.length ? dtIsoDay_(prior[0]) : '', lastWeek: prior.length ? dtIsoDay_(prior[prior.length - 1]) : '' },
    rules: R, categories: DT_CATEGORIES, categoryLabels: DT_CAT_LABEL, owners: Object.keys(DT_OWNERS),
    dataRules: { floor: ctx.E.floor, cap: ctx.E.cap, atIgnoreAll: ctx.E.atIgnoreAll, atMaxPlanned: ctx.E.atMaxPlanned, atMarker: 'Route name starts with AT',
      stationMinShare: ctx.E.stationMinShare, stationDefault: ctx.E.stationDefault, sq: R.sq, hasRouteColumn: ctx.hasRoute },
    stationChanges: stationChanges, adjustments: adjustments, nameReport: ctx.nameReport,
    drivers: out, counts: counts, listed: listed,
    excludedNotOnRoster: excluded,
    nineDetailLoaded: DT_NINE_LOADED,
    generatedAt: (opts.now || new Date()).toISOString()
  };
}
function dtSqTier_(v, R) {
  if (v === null || v === undefined) return 'none';
  return v >= R.sq.blue ? 'blue' : v >= R.sq.green ? 'green' : v >= R.sq.yellow ? 'yellow' : 'red';
}

/* ---------------- names ----------------
 * Route Days, S&Q and the Drivers tab carry the Driver ID, so those never need name matching. The Awareness Log (and Asana text) has
 * names only. dtResolveName_: exact match to a known name form, else a conservative fuzzy match (same first token, query tokens all inside the
 * candidate's name, Jr/Sr must agree); more than one candidate → the one who actually drove that week, otherwise unmatched (flagged). */
var DT_SUFFIX = { jr: 'jr', sr: 'sr', ii: 'ii', iii: 'iii', iv: 'iv' };
function dtNameTokens_(s) {
  var t = String(s || '').toLowerCase().replace(/[.,'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean), suffix = '';
  if (t.length && DT_SUFFIX[t[t.length - 1]]) suffix = DT_SUFFIX[t.pop()];
  return { tokens: t, suffix: suffix, key: t.join(' ') + (suffix ? ' ' + suffix : '') };
}
function dtPeople_(D, routeNames) {
  var people = { list: [], byId: {}, exact: {}, nameForms: {} };
  D.rows.forEach(function (r) {
    var id = r[D.c['Driver ID']]; if (!id) return;
    var forms = [r[D.c['Driver']], D.c['Legal Name (Associates)'] !== undefined ? r[D.c['Legal Name (Associates)']] : '']
      .concat(String(D.c['Other Names (for matching)'] !== undefined ? r[D.c['Other Names (for matching)']] || '' : '').split(/[;,]/))
      .concat(Object.keys(routeNames && routeNames[id] || {}));
    var p = { id: String(id), label: String(r[D.c['Driver']] || ''), forms: [], station: r[D.c['Station']] || '' };
    var seen = {};
    forms.forEach(function (n) { var t = dtNameTokens_(n); if (t.tokens.length && !seen[t.key]) { seen[t.key] = true; p.forms.push(t); (people.exact[t.key] = people.exact[t.key] || {})[p.id] = true; } });
    people.list.push(p); people.byId[p.id] = p;
  });
  return people;
}
function dtResolveName_(name, people, activeIds) {
  var q = dtNameTokens_(name), ex = people.exact[q.key] ? Object.keys(people.exact[q.key]) : [];
  if (ex.length === 1) return { id: ex[0], method: 'exact' };
  if (ex.length > 1) return { id: null, candidates: ex.map(function (i) { return people.byId[i].label; }), why: 'name is shared by ' + ex.length + ' drivers' };
  var cands = {};
  people.list.forEach(function (p) {
    p.forms.forEach(function (t) {
      if (q.tokens.length < 2 || t.tokens.length < 2) return;
      if (q.suffix && t.suffix && q.suffix !== t.suffix) return;
      if (q.tokens[0] !== t.tokens[0]) return;
      var inside = q.tokens.every(function (x) { return t.tokens.indexOf(x) > -1; });
      var firstLast = q.tokens[q.tokens.length - 1] === t.tokens[t.tokens.length - 1];
      if (inside || firstLast) cands[p.id] = cands[p.id] || t.key;
    });
  });
  var ids = Object.keys(cands);
  if (ids.length === 1) return { id: ids[0], method: 'fuzzy (same first name; every word of "' + name + '" is in "' + cands[ids[0]] + '")' };
  if (ids.length > 1 && activeIds) {
    var drove = ids.filter(function (i) { return activeIds[i]; });
    if (drove.length === 1) return { id: drove[0], method: 'fuzzy + route overlap (only one candidate drove that week)' };
  }
  return { id: null, candidates: ids.map(function (i) { return people.byId[i].label; }), why: ids.length ? 'more than one possible driver' : 'no driver with this name' };
}
/* Drivers whose name in Route Days or the weekly Safety & Quality tab is spelled differently from the Drivers tab name. They are matched by Driver ID
 * (both tabs carry it), so nothing is guessed; the list is for review. A name used by two different drivers is flagged. */
function dtNameVariants_(people, D, routeNames, sqNames) {
  var out = [];
  people.list.forEach(function (p) {
    var tabKey = dtNameTokens_(p.label).key, others = {};
    [['Route Days', routeNames], ['Safety & Quality', sqNames]].forEach(function (src) {
      Object.keys((src[1] && src[1][p.id]) || {}).forEach(function (n) { if (dtNameTokens_(n).key !== tabKey) (others[n] = others[n] || []).push(src[0]); });
    });
    var names = Object.keys(others); if (!names.length) return;
    var row = D.rows.filter(function (r) { return String(r[D.c['Driver ID']]) === p.id; })[0];
    out.push({ id: p.id, tabName: p.label, legal: row && D.c['Legal Name (Associates)'] !== undefined ? String(row[D.c['Legal Name (Associates)']] || '') : '',
      spelledAs: names.map(function (n) { return n + ' (' + others[n].join(', ') + ')'; }), matchedBy: 'Driver ID' });
  });
  return out;
}

/* Rules with the scorecard Settings cuts applied. */
function dtRulesFromSettings(settingsRows) {
  var R = JSON.parse(JSON.stringify(DT_RULES));
  var S = dtSettings_(settingsRows || []);
  if (S.pace && S.pace.green !== null && S.pace.yellow !== null) R.pace = S.pace;
  if (S.rel) R.reliability = { warn: S.rel[1], bad: S.rel[2] };
  if (S.aw) R.awareness = { warn: S.aw[1], bad: S.aw[2] };
  if (S.nine) R.nine = { yellowBelow: S.nine[1], redBelow: S.nine[2] };
  if (S.comm && S.comm[0] !== null && S.comm[1] !== null && S.comm[2] !== null) R.comm = { blue: S.comm[0], green: S.comm[1], yellow: S.comm[2] };
  if (S.sq && S.sq[0] !== null && S.sq[1] !== null && S.sq[2] !== null) R.sq = { blue: S.sq[0], green: S.sq[1], yellow: S.sq[2] };
  return R;
}

/* One category's colour: 'red' | 'yellow' | 'ok' | 'none' (no data) | 'few' (efficiency on too few route days). */
function dtCatTier(cat, d, R) {
  var hi = function (v, warn, bad) { return v === null || v === undefined ? 'none' : v > bad ? 'red' : v > warn ? 'yellow' : 'ok'; };
  if (cat === 'eff') {
    if (d.pace === null || d.pace === undefined) return 'none';
    if ((d.routeDays || 0) < R.lowRoutes) return 'few';
    return hi(d.pace, R.pace.green, R.pace.yellow);
  }
  if (cat === 'rel') return hi(d.reliability, R.reliability.warn, R.reliability.bad);
  if (cat === 'aw') return hi(d.awareness, R.awareness.warn, R.awareness.bad);
  if (cat === 'nine') {
    if (d.nineScore !== null && d.nineScore !== undefined) return d.nineScore < R.nine.redBelow ? 'red' : d.nineScore < R.nine.yellowBelow ? 'yellow' : 'ok';
    if (d.nineRating === 'Low') return 'red';
    if (d.nineRating === 'Normal 2') return 'yellow';
    if (d.nineRating) return 'ok';
    // No 9mo rating or score: it does not count against the driver. Their Safety & Quality average stands in (scorecard cuts 94/90/80).
    if (d.sqAvg !== null && d.sqAvg !== undefined) return d.sqAvg < R.sq.yellow ? 'red' : d.sqAvg < R.sq.green ? 'yellow' : 'ok';
    return 'none';
  }
  if (cat === 'comm') {
    if (d.comm === null || d.comm === undefined) return 'none';
    return d.comm < R.comm.yellow ? 'red' : d.comm < R.comm.green ? 'yellow' : 'ok';
  }
  return 'none';
}
/* Severity (v4, Clifford 12/10; v7 adds Communication as the fifth category): 3 = red in 2+ categories, or exactly 1 red plus 2+ yellows (v8, 12/13); 2 = exactly 1 red with 0 or 1 yellow, or no red with 3+ yellows (v9, 12/13); 1 = no red with exactly 2 yellows; else 0. */
function dtSeverity(d, R) {
  d.cats = {}; d.reds = []; d.yellows = [];
  DT_CATEGORIES.forEach(function (c) {
    var t = dtCatTier(c, d, R); d.cats[c] = t;
    if (t === 'red') d.reds.push(c); else if (t === 'yellow') d.yellows.push(c);
  });
  d.severity = d.reds.length >= 2 ? 3 : d.reds.length === 1 ? (d.yellows.length >= 2 ? 3 : 2) : d.yellows.length >= 3 ? 2 : d.yellows.length === 2 ? 1 : 0;
  // round 6: yellow efficiency (not red) + rescued > rescuedSev1 on the counted 6-wk route days (the rescued % shown on the page) -> at least Severity 1; a higher v9 severity stays.
  var rcut = R.rescuedSev1 === undefined || R.rescuedSev1 === null ? 0.25 : R.rescuedSev1;
  d.rescuedSev1 = d.cats.eff === 'yellow' && d.rescuedPct !== null && d.rescuedPct !== undefined && d.rescuedPct > rcut + 1e-9;
  if (d.rescuedSev1 && d.severity < 1) d.severity = 1;
  d.paceTier = d.pace === null || d.pace === undefined ? 'none' : d.pace <= R.pace.blue ? 'blue' : d.pace <= R.pace.green ? 'green' : d.pace <= R.pace.yellow ? 'yellow' : 'red';
  d.notes = [];
  if (d.cats.eff === 'few') d.notes.push('efficiency not counted: only ' + (d.routeDays || 0) + ' route day' + (d.routeDays === 1 ? '' : 's') + ' in 6 wk');
  if (d.severity && d.recentDays === 0) d.notes.push('no route days in the last ' + R.recentWeeks + ' weeks: check they are still driving');
  d.nineBasis = (d.nineScore !== null && d.nineScore !== undefined) || d.nineRating ? 'rating' : (d.sqAvg !== null && d.sqAvg !== undefined ? 'sq' : 'none');
  if (d.nineBasis === 'sq') d.notes.push('no 9MO rating: showing the Safety & Quality average ' + d.sqAvg.toFixed(1) + '% instead');
  if (d.nineBasis === 'none') d.notes.push('no 9MO rating and no Safety & Quality average this window (9MO left out)');
  var m = function (v) { return v === null || v === undefined ? '—' : (v > 0 ? '+' : '') + Math.round(v); };
  var say = { nine: function () { return d.nineBasis === 'sq' ? 'S&Q ' + d.sqAvg.toFixed(1) + '% (no 9MO rating)' : '9MO ' + (d.nineRating || '') + (d.nineScore !== null && d.nineScore !== undefined ? ' (' + d.nineScore + ')' : ''); },
              eff: function () { return 'efficiency ' + m(d.pace); },
              rel: function () { return 'reliability ' + (d.reliability || 0).toFixed(2) + ' pts/wk'; },
              aw: function () { return 'awareness ' + d.awareness + ' pts'; },
              comm: function () { return 'communication ' + (d.comm === null || d.comm === undefined ? '—' : Number(d.comm).toFixed(2)) + ' (avg 1–5)'; } };
  if (d.rescuedSev1) d.notes.push('Yellow efficiency + rescued ' + Math.round(d.rescuedPct * 100) + '%');
  d.reasons = d.reds.map(function (c) { return 'Red: ' + say[c](); }).concat(d.yellows.map(function (c) { return 'Yellow: ' + say[c](); }));
  if (d.rescuedSev1) d.reasons.push('Yellow efficiency + rescued ' + Math.round(d.rescuedPct * 100) + '%');
  d.sortKey = d.severity * 1000 + d.reds.length * 100 + d.yellows.length * 10;
  d.suggested = d.severity ? ['Severity ' + d.severity] : [];      // compat for a page still running the pre-v4 block
  return d;
}

function dtSummary_(d) {
  function m2(v) { return v === null || v === undefined ? '—' : (v > 0 ? '+' : '') + v; }
  function pct(x) { return x === null || x === undefined ? '—' : Math.round(x * 100) + '%'; }
  return [
    'Severity: ' + (d.severity || 'not listed') + (d.reasons.length ? ' — ' + d.reasons.join('; ') : ''),
    'Station: ' + d.station + ' · Route days (6 wk): ' + d.routeDays,
    'Efficiency (6 wk): ' + m2(d.pace) + ' · last week: ' + m2(d.latestPace),
    'Rescued: ' + pct(d.rescuedPct) + ' of route days · Over block: ' + pct(d.overPaidPct) + ' of days',
    (d.nineBasis === 'sq' ? 'Safety & Quality avg (no 9MO rating): ' + d.sqAvg.toFixed(1) + '% (' + d.sqTier + ')' : '9MO 6-wk rating: ' + (d.nineRating || 'none')) + (d.nineScore !== null && d.nineScore !== undefined ? ' (' + d.nineScore + ')' : '') + (d.nineDriver ? ' — ' + d.nineDriver : ''),
    'Reliability: ' + (d.reliability || 0).toFixed(2) + ' pts/wk · Awareness: ' + d.awareness + ' pts (6 wk) · Communication: ' + (d.comm === null || d.comm === undefined ? '—' : Number(d.comm).toFixed(2)) + ' (avg 1–5)' +
      (d.notes.length ? '\nNote: ' + d.notes.join('; ') : '')
  ].join('\n');
}

/* ---------- 9mo "what's driving it" (optional "9mo Detail" tab) ----------
 * One row per driver-week: Driver ID | Week Start | FICO | Seatbelt | Speeding | Distraction | Following Distance |
 * Signs/Signals | Safety Def | CDF Def | DSB Def | DC Def | PSB Def (any order; missing columns are skipped). */
var DT_SAFETY_COLS  = ['Speeding', 'Following Distance', 'Distraction', 'Seatbelt', 'Signs/Signals', 'Safety Def'];
var DT_QUALITY_COLS = ['DC Def', 'CDF Def', 'DSB Def', 'PSB Def'];
function dtNineDetail_(rows, ws, we) {
  var out = {};
  if (!rows || rows.length < 2) return out;
  var H = dtHeader_(rows);
  H.rows.forEach(function (r) {
    var wk = dtDay_(r[H.c['Week Start']]); if (wk === null || wk < ws || wk > we) return;
    var id = r[H.c['Driver ID']]; if (!id) return;
    var o = out[id] || (out[id] = { fico: [], s: {}, q: {} });
    if (H.c.FICO !== undefined && dtNum_(r[H.c.FICO]) !== null) o.fico.push(dtNum_(r[H.c.FICO]));
    DT_SAFETY_COLS.forEach(function (k) { if (H.c[k] !== undefined) o.s[k] = (o.s[k] || 0) + (dtNum_(r[H.c[k]]) || 0); });
    DT_QUALITY_COLS.forEach(function (k) { if (H.c[k] !== undefined) o.q[k] = (o.q[k] || 0) + (dtNum_(r[H.c[k]]) || 0); });
  });
  return out;
}
var DT_NINE_LOADED = false;
function dtNineSentence_(d, n) {
  // Explain the 9mo when it is red or yellow, or the driver is on the list with a Normal 3.
  var below = d.cats && (d.cats.nine === 'red' || d.cats.nine === 'yellow');
  if (!below && !(d.nineRating === 'Normal 3' && d.severity)) return '';
  if (!n) return DT_NINE_LOADED ? 'No 9MO detail rows for this driver in this window.' : '9MO detail not loaded yet (add the "9mo Detail" tab).';
  function top(obj) {
    return Object.keys(obj).filter(function (k) { return obj[k] > 0 && k !== 'Safety Def'; })
      .sort(function (a, b) { return obj[b] - obj[a]; }).slice(0, 2);
  }
  var sTot = 0, qTot = 0;
  Object.keys(n.s).forEach(function (k) { if (k !== 'Safety Def' || Object.keys(n.s).length === 1) sTot += n.s[k]; });
  Object.keys(n.q).forEach(function (k) { qTot += n.q[k]; });
  var fico = n.fico.length ? Math.round(n.fico.reduce(function (a, b) { return a + b; }, 0) / n.fico.length) : null;
  var ficoBad = fico !== null && fico < 800;
  if (sTot === 0 && qTot === 0 && !ficoBad) return 'No defects in the 9MO detail for this window.';
  if (sTot + (ficoBad ? 2 : 0) >= qTot) {
    var s = top(n.s).map(function (k) { return k.toLowerCase(); });
    return 'Safety: ' + (s.length ? s.join(' and ') : 'safety defects') + (ficoBad ? ' (FICO ' + fico + ')' : '') + '.';
  }
  var q = top(n.q).map(function (k) { return k.replace(' Def', ''); });
  return 'Quality: ' + (q.length ? q.join('/') : 'delivery') + ' defects (' + qTot + ' in 6 wk).';
}

/* ------------------------------ history ------------------------------ *
 * Tab "Driver Tool History" (Ops Center Data): Week | Window start | Driver ID | Driver | Station | Severity | Red | Yellow | Source | Recorded
 * "Week" = the data week (Sunday) the 6-week window ends on. One row per driver per week they were on the list:
 *   Source "live"          qualified (severity 1–3) when the page loaded that week's data
 *   Source "added by hand" on the saved list that week without qualifying
 *   Source "backfill (no 9mo)" reconstructed by driverToolHistoryBackfill() for weeks before the tool existed */
function dtHistoryRowsForWeek(data, st) {
  var week = data.window.lastWeek, start = data.window.start, now = new Date().toISOString(), rows = [], seen = {};
  data.drivers.forEach(function (d) {
    if (!d.severity) return;
    seen[d.driverId] = true;
    rows.push([week, start, d.driverId, d.driver, d.station, d.severity, d.reds.map(function (c) { return DT_CAT_LABEL[c]; }).join(', '),
      d.yellows.map(function (c) { return DT_CAT_LABEL[c]; }).join(', '), 'live', now]);
  });
  var byId = {}; data.drivers.forEach(function (d) { byId[d.driverId] = d; });
  // Only rows somebody ADDED BY HAND and that are still active (not greyed, not closed) are recorded without qualifying.
  Object.keys((st && st.rows) || {}).forEach(function (id) {
    if (seen[id]) return; var d = byId[id], r = st.rows[id];
    if (!r.manual || r.greyed || r.closed) return;
    rows.push([week, start, id, d ? d.driver : (r.driver || ''), d ? d.station : (r.station || ''), 0, '', '', 'added by hand', now]);
  });
  return rows;
}
/* Event rows are written by the save handler, never by a data load: 'closed' (Window start = the closed date, Red = the reason)
 * and 'reactivated' (a greyed driver qualified again: a NEW stay starts that week). */
var DT_EVENT_SOURCES = ['closed', 'reactivated'];
function dtIsEventRow_(r) { return DT_EVENT_SOURCES.indexOf(String(r[8] || '')) > -1; }
/* Writes/refreshes ONLY the current week's rows. Returns all history rows (without header). */
function dtHistoryRecord_(data, st) {
  var sh = dtSheet_(DT_HISTORY_TAB, DT_HISTORY_HEADER);
  var all = sh.getDataRange().getValues();
  var body = all.slice(1).filter(function (r) { return r[2]; });
  var week = data.window.lastWeek;
  var fresh = dtHistoryRowsForWeek(data, st);
  var merged = dtHistoryMerge(body, fresh, week);
  if (merged.changed) {
    if (merged.rows.length) sh.getRange(2, 1, merged.rows.length, DT_HISTORY_HEADER.length).setValues(merged.rows);
    var extra = sh.getLastRow() - 1 - merged.rows.length;
    if (extra > 0) sh.getRange(2 + merged.rows.length, 1, extra, DT_HISTORY_HEADER.length).clearContent();
  }
  return merged.rows;
}
/* Pure: keep every row of every OTHER week exactly as it is (and every closed/reactivated event row of any week);
 * replace this week's data rows only if they changed. */
function dtHistoryMerge(existing, fresh, week) {
  var iso = function (v) { return v instanceof Date ? Utilities_formatIso_(v) : String(v || '').slice(0, 10); };
  var other = existing.filter(function (r) { return iso(r[0]) !== week || dtIsEventRow_(r); });
  var cur = existing.filter(function (r) { return iso(r[0]) === week && !dtIsEventRow_(r); });
  var sig = function (rows) { return rows.map(function (r) { return [r[2], r[5], r[6], r[7], r[8]].join('|'); }).sort().join('\n'); };
  if (cur.length && sig(cur) === sig(fresh)) return { rows: existing, changed: false };
  if (!cur.length && !fresh.length) return { rows: existing, changed: false };
  return { rows: other.concat(fresh), changed: true };
}
/* Pure: appends one event row to the history rows (used by the save handler). Returns the row, or null if an identical event exists. */
function dtHistoryEventRow_(kind, row, id, on, weekSunday, reason, severity, nowIso, existing) {
  var dup = (existing || []).some(function (r) { return String(r[2]) === String(id) && String(r[8]) === kind && String(r[1] instanceof Date ? Utilities_formatIso_(r[1]) : r[1]).slice(0, 10) === on; });
  if (dup) return null;
  return [weekSunday, on, id, (row && row.driver) || '', (row && row.station) || '', severity || 0, kind === 'closed' ? (reason || '') : '', '', kind, nowIso];
}
/* Sunday on or before an ISO date string. */
function dtWeekSunday_(iso) { var t = Date.parse(iso + 'T12:00:00Z'); var d = new Date(t); return Utilities_isoUtc_(new Date(t - d.getUTCDay() * 864e5)); }
function Utilities_isoUtc_(d) { return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2); }
/* Detroit calendar date of an instant (the server-side default for a close without a date). */
function dtDetroitDay_(d) {
  try { if (typeof Utilities !== 'undefined' && Utilities.formatDate) return Utilities.formatDate(d, 'America/Detroit', 'yyyy-MM-dd'); } catch (x) {}
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Detroit', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); } catch (x) {}
  return Utilities_isoUtc_(d);
}
/* Pure: per-driver history summary. Stays = runs of consecutive data weeks (7 days apart). A 'reactivated' event starts a new stay
 * in its week; a 'closed' event ends the stay it falls in (endDate = the closed date). */
function dtHistorySummary(rows) {
  var iso = function (v) { return v instanceof Date ? Utilities_formatIso_(v) : String(v || '').slice(0, 10); };
  var by = {}, ev = {};
  (rows || []).forEach(function (r) {
    var id = String(r[2] || ''); if (!id) return;
    var w = iso(r[0]);
    if (dtIsEventRow_(r)) { (ev[id] = ev[id] || []).push({ kind: String(r[8]), week: w, on: iso(r[1]), reason: String(r[6] || '') }); return; }
    var o = (by[id] = by[id] || {});
    var sev = Number(r[5]) || 0;
    if (!o[w] || sev > o[w].sev) o[w] = { sev: sev, src: String(r[8] || '') };
  });
  var out = {};
  Object.keys(by).forEach(function (id) {
    var weeks = Object.keys(by[id]).sort(), stays = [], cur = null;
    var react = {}; (ev[id] || []).forEach(function (e) { if (e.kind === 'reactivated') react[e.week] = true; });
    weeks.forEach(function (w) {
      var t = Date.parse(w + 'T12:00:00Z');
      if (cur && !react[w] && Math.round((t - cur.lastT) / 864e5) === 7) { cur.to = w; cur.lastT = t; cur.weeks++; cur.maxSeverity = Math.max(cur.maxSeverity, by[id][w].sev); if (by[id][w].src !== cur.source) cur.source = 'mixed'; }
      else { cur = { from: w, to: w, lastT: t, weeks: 1, maxSeverity: by[id][w].sev, source: by[id][w].src, reactivated: !!react[w] }; stays.push(cur); }
    });
    stays.forEach(function (s) {
      s.endDate = Utilities_formatIso_(new Date(Date.parse(s.to + 'T12:00:00Z') + 6 * 864e5)); delete s.lastT;
      (ev[id] || []).forEach(function (e) {
        if (e.kind === 'closed' && e.on >= s.from && e.on <= s.endDate) { s.closedOn = e.on; s.closeReason = e.reason; s.endDate = e.on; }
      });
    });
    var sev = {}; weeks.forEach(function (w) { sev[w] = by[id][w].sev; });
    out[id] = { times: stays.length, weeks: weeks.length, first: weeks[0], last: weeks[weeks.length - 1], stays: stays, sev: sev, events: ev[id] || [] };
  });
  Object.keys(ev).forEach(function (id) { if (!out[id]) out[id] = { times: 0, weeks: 0, first: '', last: '', stays: [], sev: {}, events: ev[id] }; });
  return out;
}
function dtAttachHistory(data, histRows) {
  var h = dtHistorySummary(histRows);
  var firstWeek = null, weekSet = {};
  (histRows || []).forEach(function (r) { if (dtIsEventRow_(r)) return; var w = r[0] instanceof Date ? Utilities_formatIso_(r[0]) : String(r[0]).slice(0, 10); weekSet[w] = true; if (!firstWeek || w < firstWeek) firstWeek = w; });
  data.historyFrom = firstWeek;
  data.history = h;                          // keyed by driver id (includes drivers no longer in the data)
  var prevWeek = data.window && data.window.lastWeek ? Utilities_isoUtc_(new Date(Date.parse(data.window.lastWeek + 'T12:00:00Z') - 7 * 864e5)) : '';
  data.prevHistoryWeek = prevWeek;
  data.drivers.forEach(function (d) {
    d.history = h[d.driverId] || { times: 0, weeks: 0, stays: [], sev: {}, events: [] };
    // Overall severity trend: this window vs the previous data week's recorded severity (0 = not listed). Unknown if that week was never recorded.
    if (weekSet[prevWeek]) {
      var prev = (d.history.sev && d.history.sev[prevWeek]) || 0;
      d.severityTrend = { prev: prev, cur: d.severity, dir: d.severity === prev ? 'flat' : d.severity < prev ? 'better' : 'worse' };
    } else d.severityTrend = { prev: null, cur: d.severity, dir: null };
  });
}

/* ---------------- one-time backfill (run from the editor) ---------------- *
 * Rebuilds the list for every earlier complete 6-week window in Route Days (first one: W40–W45, ends 11/1/2026)
 * from Route Days (efficiency), Reliability Log (points ÷ weeks worked) and Awareness Log (points by name).
 * The scorecard keeps no history of 9mo 6-week ratings, so back-filled weeks use 3 categories (Source "backfill (no 9mo)").
 * Writes only weeks that have NO rows yet. Never touches the current week or any existing row. */
function driverToolHistoryBackfill() {
  var ss = SpreadsheetApp.openById(DT_SCORECARD_ID);
  function vals(name) { var sh = ss.getSheetByName(name); return sh ? sh.getDataRange().getValues() : null; }
  var rows = dtBackfill({ drivers: vals('Drivers'), routeDays: vals('Route Days'), settings: vals('Settings'),
                          reliabilityLog: vals('Reliability Log'), awarenessLog: vals('Awareness Log'), sqWeekly: vals('Safety & Quality') }, { fixes: dtReadRouteFixes_() });
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = dtSheet_(DT_HISTORY_TAB, DT_HISTORY_HEADER);
    var have = {}; sh.getDataRange().getValues().slice(1).forEach(function (r) { if (r[2]) have[r[0] instanceof Date ? Utilities_formatIso_(r[0]) : String(r[0]).slice(0, 10)] = true; });
    var add = rows.filter(function (r) { return !have[r[0]]; });
    if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, DT_HISTORY_HEADER.length).setValues(add);
    Logger.log('Backfill: ' + add.length + ' rows added (' + (rows.length - add.length) + ' skipped: week already present).');
  } finally { lock.releaseLock(); }
}
/* Run from the editor AFTER deploying v5 (replaces the rows written by an earlier backfill, whose station / efficiency / 9mo rules differ).
 * Deletes ONLY earlier-week rows whose Source starts with "backfill"; "live", "added by hand", "closed" and "reactivated" rows are never touched. */
function driverToolHistoryBackfillRebuild() {
  var ss = SpreadsheetApp.openById(DT_SCORECARD_ID);
  function vals(name) { var sh = ss.getSheetByName(name); return sh ? sh.getDataRange().getValues() : null; }
  var rows = dtBackfill({ drivers: vals('Drivers'), routeDays: vals('Route Days'), settings: vals('Settings'), reliabilityLog: vals('Reliability Log'),
                          awarenessLog: vals('Awareness Log'), sqWeekly: vals('Safety & Quality') }, { fixes: dtReadRouteFixes_() });
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = dtSheet_(DT_HISTORY_TAB, DT_HISTORY_HEADER);
    var body = sh.getDataRange().getValues().slice(1).filter(function (r) { return r[2]; });
    var keep = dtHistoryKeepNonBackfill_(body);
    var all = keep.concat(rows.filter(function (r) { return !keep.some(function (k) { return dtWeekIso_(k[0]) === r[0] && !/^backfill/.test(String(k[8])); }); }));
    sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), DT_HISTORY_HEADER.length).clearContent();
    if (all.length) sh.getRange(2, 1, all.length, DT_HISTORY_HEADER.length).setValues(all);
    Logger.log('Backfill rebuilt: ' + rows.length + ' backfill rows; ' + keep.length + ' other rows kept.');
  } finally { lock.releaseLock(); }
}
function dtWeekIso_(v) { return v instanceof Date ? Utilities_formatIso_(v) : String(v || '').slice(0, 10); }
function dtHistoryKeepNonBackfill_(body) { return body.filter(function (r) { return !/^backfill/.test(String(r[8] || '')); }); }
/* Pure. Returns history rows for every complete earlier window (latest-week excluded). Uses the same rules and metric code as the live
 * list (dtMetrics_), with the weekly Safety & Quality average standing in for the 9mo rating, which the scorecard does not keep by week. */
function dtBackfill(tabs, opts) {
  var R = dtRulesFromSettings(tabs.settings);
  var S = dtSettings_(tabs.settings || []);
  var latest = dtDay_(S.latest);
  var D = dtHeader_(tabs.drivers), ctx = dtBuildCtx_(tabs, opts), info = {};
  D.rows.forEach(function (r) { var id = r[D.c['Driver ID']]; if (id) info[id] = { driver: r[D.c['Driver']], station: r[D.c['Station']] || '' }; });
  var out = [];
  for (var i = 5; i < ctx.weekList.length; i++) {
    var end = ctx.weekList[i]; if (end >= latest) continue;
    var win = ctx.weekList.slice(i - 5, i + 1);
    if (Math.round((win[5] - win[0]) / 7) !== 5) continue;                  // need 6 consecutive weeks
    var M = dtMetrics_(ctx, win);
    Object.keys(M.agg).forEach(function (id) {
      if (!M.agg[id].n) return;
      var m = dtDriverMetrics_(M, ctx, id, null);
      var d = { pace: m.pace === null ? null : Math.round(m.pace * 10) / 10, routeDays: m.days, reliability: m.reliability, awareness: m.awareness, sqAvg: m.sqAvg, nineRating: '', nineScore: null, recentDays: 1, rescuedPct: m.resc };
      dtSeverity(d, R);
      if (!d.severity) return;
      var inf = info[id] || { driver: '', station: '' };
      out.push([dtIsoDay_(end), dtIsoDay_(win[0]), id, inf.driver, dtAssignStation_(m.stn, inf.station, ctx.E).station, d.severity,
        d.reds.map(function (c) { return DT_CAT_LABEL[c]; }).join(', '), d.yellows.map(function (c) { return DT_CAT_LABEL[c]; }).join(', '),
        DT_BACKFILL_SOURCE, new Date().toISOString()]);
    });
  }
  out.awarenessUnmatched = ctx.nameReport.unmatchedAwareness.length;
  return out;
}
function dtIsoDay_(day) { var d = new Date(day * 864e5); return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2); }

/* ------------------------ state + log storage ------------------------ */
function dtSheet_(name, header) {
  var ss = SpreadsheetApp.openById(DT_DATA_ID), sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); if (header) sh.appendRow(header); }
  return sh;
}
/* Throws if the saved state can't be read or parsed, so a save never overwrites state it couldn't read. */
function dtReadState_() {
  var v = dtSheet_('Driver Tool').getRange('A1').getValue();
  if (!v) return { rows: {}, dismissed: {} };
  var st = JSON.parse(v);
  st.rows = st.rows || {}; st.dismissed = st.dismissed || {};
  return st;
}
/* state = { rows:{driverId:{owner,due_on,note,manual,sentUrl,driver,station,added,updatedAt,...}}, dismissed:{driverId:windowStart}, parked:{driverId:row} } */
function dtWriteState_(state) {
  var s = JSON.stringify(state);
  if (s.length > 49000) throw new Error('Saved list is too large for one cell (' + s.length + ' chars). Clear old sent rows first.');
  var sh = dtSheet_('Driver Tool');
  // Keep the previous version in B1 as a one-step backup.
  sh.getRange('B1').setValue(sh.getRange('A1').getValue());
  sh.getRange('A1').setValue(s);
}
function dtTaskKey_(r) { return [r.driverId, r.action, r.owner, r.windowStart || ''].join('|'); }
function dtSentKeys_() {
  var sh = dtSheet_('Driver Tool Log', DT_LOG_HEADER);
  var out = {};
  sh.getDataRange().getValues().slice(1).forEach(function (r) { out[r[1]] = r[6]; });
  return out;
}
function dtLogSent_(key, r, url, by, section) {
  dtSheet_('Driver Tool Log').appendRow([new Date(), key, r.driverId, r.station, r.action, r.owner, url, by || '', section || '', r.windowStart || '']);
}

/* ----------------------------- helpers ------------------------------- */
function dtJson_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function dtHeader_(rows) {
  if (!rows || !rows.length) throw new Error('Missing tab');
  var c = {}; rows[0].forEach(function (h, i) { if (h !== '' && h !== null) c[String(h).trim()] = i; });
  return { c: c, rows: rows.slice(1).filter(function (r) { return r.some(function (x) { return x !== '' && x !== null; }); }) };
}
function dtNum_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  var s = String(v).replace(/[+,\s]/g, ''); var pct = /%$/.test(s); var n = parseFloat(s);
  return isNaN(n) ? null : (pct ? n / 100 : n);
}
function dtDate_(v) {
  if (v instanceof Date) return v;
  if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + v * 864e5);
  if (v && typeof v === 'string') { var d = new Date(v); return isNaN(d) ? null : d; }
  return null;
}
function dtDay_(v) { var d = dtDate_(v); return d ? Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5) : null; }
function dtIso_(v) { var d = dtDate_(v); return d ? Utilities_formatIso_(d) : ''; }
function Utilities_formatIso_(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function dtSettings_(rows) {
  var out = {};
  rows.forEach(function (r) {
    var k = String(r[0] || '');
    if (/^Latest week in the data/i.test(k)) out.latest = r[1];
    else if (/^Window start/i.test(k)) out.windowStart = r[1];
    else if (/^Efficiency \(avg min over\)/i.test(k)) out.pace = { blue: dtNum_(r[1]), green: dtNum_(r[2]), yellow: dtNum_(r[3]) };
    else if (/^Reliability \(avg pts/i.test(k)) out.rel = [dtNum_(r[1]), dtNum_(r[2]), dtNum_(r[3])];
    else if (/^Awareness \(6-wk/i.test(k)) out.aw = [dtNum_(r[1]), dtNum_(r[2]), dtNum_(r[3])];
    else if (/^Communication \(avg/i.test(k)) out.comm = [dtNum_(r[1]), dtNum_(r[2]), dtNum_(r[3])];
    else if (/^Safety & Quality/i.test(k)) out.sq = [dtNum_(r[1]), dtNum_(r[2]), dtNum_(r[3])];
    else if (/^9mo 6-week score/i.test(k)) out.nine = [dtNum_(r[1]), dtNum_(r[2]), dtNum_(r[3])];
  });
  return out;
}

/* Node test export (ignored by Apps Script) */
if (typeof module !== 'undefined') module.exports = { dtCompute: dtCompute, dtSeverity: dtSeverity, dtCatTier: dtCatTier, dtRulesFromSettings: dtRulesFromSettings,
  DT_RULES: DT_RULES, DT_OWNERS: DT_OWNERS, dtResolveSection_: dtResolveSection_, driverToolAsanaPost_: driverToolAsanaPost_, DT_OWNER_SECTIONS: DT_OWNER_SECTIONS,
  DT_ASANA_PROJECT_DEFAULT: DT_ASANA_PROJECT_DEFAULT, dtApplyOps: dtApplyOps, dtMergeLegacy: dtMergeLegacy, dtAsanaShape: dtAsanaShape,
  dtHistoryRowsForWeek: dtHistoryRowsForWeek, dtHistoryMerge: dtHistoryMerge, dtHistorySummary: dtHistorySummary, dtAttachHistory: dtAttachHistory,
  dtBackfill: dtBackfill, dtTaskLabel: dtTaskLabel, DT_VERSION: DT_VERSION,
  DT_EFF_RULES: DT_EFF_RULES, DT_ROUTE_FIXES: DT_ROUTE_FIXES, dtParseRouteDays_: dtParseRouteDays_, dtEffValue_: dtEffValue_, dtWindowAgg_: dtWindowAgg_,
  dtBuildCtx_: dtBuildCtx_, dtMetrics_: dtMetrics_, dtDriverMetrics_: dtDriverMetrics_, dtAssignStation_: dtAssignStation_, dtTrendDir_: dtTrendDir_,
  dtResolveName_: dtResolveName_, dtPeople_: dtPeople_, dtNameTokens_: dtNameTokens_, dtTimeMin_: dtTimeMin_, dtSqTier_: dtSqTier_,
  dtAsanaTitle: dtAsanaTitle, dtAsanaNotes: dtAsanaNotes, dtCleanActions_: dtCleanActions_, dtRowActions_: dtRowActions_, dtAsanaPrivate_: dtAsanaPrivate_, DT_ACTIONS: DT_ACTIONS, DT_ACTION_ORDER: DT_ACTION_ORDER, dtHistoryEventRow_: dtHistoryEventRow_, dtHistoryKeepNonBackfill_: dtHistoryKeepNonBackfill_,
  dtWeekSunday_: dtWeekSunday_, dtGidFromUrl_: dtGidFromUrl_, dtTasksByDriver: dtTasksByDriver, dtAttachTasks: dtAttachTasks, dtTaskLogRow_: dtTaskLogRow_, dtCloseOld_: dtCloseOld_, DT_TASKS_HEADER: DT_TASKS_HEADER, DT_TASKS_TAB: DT_TASKS_TAB,
  driverToolStatePost_: driverToolStatePost_, driverToolCompute_: driverToolCompute_, dtDetroitDay_: dtDetroitDay_, DT_TOOL_URL: DT_TOOL_URL, DT_BACKFILL_SOURCE: DT_BACKFILL_SOURCE };
