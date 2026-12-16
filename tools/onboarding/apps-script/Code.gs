/* =====================================================================
 * BRDZ Onboarding Tool · Code.gs  (web app entry points + storage)
 * A NEW, separate Apps Script project. It never touches the existing Ops Center script
 * or "BRDZ Ops Center Data", and it only ever READS the Onboarding Checklist.
 *
 * Script properties (Project Settings → Script properties):
 *   DATA_SHEET_ID     id of the private "BRDZ Onboarding Data" sheet (required)
 *   PIN               onboarding PIN, 4–12 digits (required; checked here, never in the page)
 *   SYNC_TOKEN        long random string for machine writers: Cortex Sync extension + daily drug-test review (required for those)
 *   CHECKLIST_ID      optional; defaults to the Onboarding Checklist id below (read-only)
 *   QUO_API_KEY       Quo (OpenPhone) API key. Texting stays OFF (button disabled) until this is set.
 *   QUO_FROM          optional; defaults to the Quo "Operations" number +16163334085 (inbox PNX0ANYmnR)
 *   TEXTING_ENABLED   optional kill switch: set to 'false' to turn texting off without deleting the key
 *
 * Every request is POST with a text/plain JSON body {action, token?, …} (no CORS preflight).
 * GET only answers a health check.
 * ===================================================================== */

var OB_CHECKLIST_ID_DEFAULT = '1TAdmIE77cCQnuWyEHU0m0gXecHic7m4xTnsnIR03wig';   // Onboarding Checklist: READ ONLY
var OB_CHECKLIST_TABS = { DII5: 'DII5 ONBOARDING', DII4: 'DII4 ONBOARDING' };
var OB_SESSION_SECONDS = 21600;          // 6 h (CacheService maximum)
var OB_PIN_MAX_FAILS = 8;                // per 15 minutes, across all callers
var OB_TZ = 'America/New_York';

/* ---------- entry points ---------- */
function doGet(e) {
  return obOut_({ ok: true, app: 'BRDZ Onboarding', version: OB_VERSION });
}

function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return obOut_({ ok: false, error: 'Bad request' }); }
  try { return obOut_(obHandle_(body)); }
  catch (err) { return obOut_({ ok: false, error: String((err && err.message) || err) }); }
}

function obOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- routing ---------- */
var OB_ACTIONS = {
  // action: [authKind, handler, needsLock]
  login:              ['none',    obLogin_,             false],
  logout:             ['session', obLogout_,            false],
  list:               ['session', obList_,              false],
  get:                ['session', obGet_,               false],
  upsertCandidate:    ['session', obUpsertCandidate_,   true],
  updateStep:         ['session', obUpdateStep_,        true],
  completeOnboarding: ['session', obCompleteOnboarding_, true],
  intake:             ['session', obIntake_,            true],
  offboard:           ['session', obOffboard_,          true],
  settings:           ['session', obSettingsGet_,       false],
  saveSettings:       ['session', obSettingsSave_,      true],
  checklistCompare:   ['session', obChecklistCompare_,  false],
  drugTests:          ['session', obDrugTestsList_,     false],
  confirmDrugTest:    ['session', obConfirmDrugTest_,   true],
  rejectDrugTest:     ['session', obRejectDrugTest_,    true],
  createFromCortex:   ['session', obCreateFromCortex_,  true],
  nudgePreview:       ['session', obNudgePreview_,      false],
  nudgeSend:          ['session', obNudgeSend_,         true],
  cortexSnapshot:     ['sync',    obIngestCortex_,      true],
  drugTestProposals:  ['sync',    obIngestDrugTests_,   true]
};

function obHandle_(body) {
  var spec = OB_ACTIONS[body.action];
  if (!spec) return { ok: false, error: 'Unknown action' };
  var who = null;
  if (spec[0] === 'session') { who = obCheckSession_(body.token); if (!who) return { ok: false, error: 'auth', message: 'Please enter the onboarding PIN again.' }; }
  if (spec[0] === 'sync' && !obCheckSync_(body.syncToken)) return { ok: false, error: 'auth' };
  var ctx = { who: who || (spec[0] === 'sync' ? (body.by || 'Sync') : ''), body: body };
  if (!spec[2]) return spec[1](ctx);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return spec[1](ctx); } finally { lock.releaseLock(); }
}

/* ---------- auth ---------- */
function obProp_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function obLogin_(ctx) {
  var cache = CacheService.getScriptCache();
  var fails = +(cache.get('ob:pinfails') || 0);
  if (fails >= OB_PIN_MAX_FAILS) return { ok: false, error: 'locked', message: 'Too many wrong PINs. Try again in 15 minutes.' };
  var pin = obProp_('PIN');
  if (!pin) return { ok: false, error: 'PIN is not set up yet (script property PIN).' };
  var who = String(ctx.body.who || '').trim().slice(0, 40);
  if (!who) return { ok: false, error: 'Enter your name so changes show who made them.' };
  if (String(ctx.body.pin || '') !== String(pin)) {
    cache.put('ob:pinfails', String(fails + 1), 900);
    return { ok: false, error: 'Wrong PIN.' };
  }
  var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  cache.put('ob:tok:' + token, JSON.stringify({ who: who }), OB_SESSION_SECONDS);
  obLog_(who, 'login', '', '', '', '', '', '');
  return { ok: true, token: token, who: who, expiresIn: OB_SESSION_SECONDS };
}
function obLogout_(ctx) { CacheService.getScriptCache().remove('ob:tok:' + ctx.body.token); return { ok: true }; }
function obCheckSession_(token) {
  if (!token || typeof token !== 'string') return null;
  var cache = CacheService.getScriptCache(), raw = cache.get('ob:tok:' + token);
  if (!raw) return null;
  cache.put('ob:tok:' + token, raw, OB_SESSION_SECONDS);   // sliding
  try { return JSON.parse(raw).who || 'Specialist'; } catch (e) { return 'Specialist'; }
}
function obCheckSync_(t) { var s = obProp_('SYNC_TOKEN'); return !!(s && t && String(t) === String(s)); }

/* ---------- storage ---------- */
function obBook_() {
  var id = obProp_('DATA_SHEET_ID');
  if (!id) throw new Error('DATA_SHEET_ID script property is missing.');
  return SpreadsheetApp.openById(id);
}
function obTab_(name) {
  var ss = obBook_(), sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), Math.max(sh.getMaxColumns(), OB_TABS[name].length)).setNumberFormat('@');   // plain text: no date/number guessing
    sh.getRange(1, 1, 1, OB_TABS[name].length).setValues([OB_TABS[name]]);
  }
  return sh;
}
/** Reads a tab as objects. Adds any missing header columns (new steps) at the end. */
function obRead_(name) {
  var sh = obTab_(name), lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), 1);
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var missing = OB_TABS[name].filter(function (h) { return head.indexOf(h) < 0; });
  if (missing.length) {
    // new steps add columns at the end; make sure the grid is wide enough first
    var need = head.length + missing.length;
    if (sh.getMaxColumns() < need && sh.insertColumnsAfter) sh.insertColumnsAfter(sh.getMaxColumns(), need - sh.getMaxColumns());
    sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]); head = head.concat(missing);
  }
  var rows = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, head.length).getValues() : [];
  var objs = rows.map(function (r, i) {
    var o = { _row: i + 2 };
    head.forEach(function (h, j) { if (h) o[h] = obCell_(r[j]); });
    return o;
  });
  return { sheet: sh, head: head, rows: objs };
}
function obCell_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    var t = Utilities.formatDate(v, OB_TZ, "HH:mm:ss");
    return Utilities.formatDate(v, OB_TZ, t === '00:00:00' ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm:ss");
  }
  return v;
}
function obRowValues_(head, o) { return head.map(function (h) { var v = o[h]; return v === undefined || v === null ? '' : v; }); }
function obWriteRow_(t, o) {
  if (o._row) t.sheet.getRange(o._row, 1, 1, t.head.length).setValues([obRowValues_(t.head, o)]);
  else { t.sheet.appendRow(obRowValues_(t.head, o)); o._row = t.sheet.getLastRow(); }
}
function obAppend_(name, o) { var t = obRead_(name); obWriteRow_(t, o); return o; }
function obNow_() { return Utilities.formatDate(new Date(), OB_TZ, "yyyy-MM-dd'T'HH:mm:ss"); }
function obToday_() { return Utilities.formatDate(new Date(), OB_TZ, 'yyyy-MM-dd'); }
function obLog_(by, action, candidateId, station, field, from, to, details) {
  var t = obTab_('Events');
  t.appendRow([obNow_(), by, action, candidateId, station, field,
    from === undefined ? '' : String(from), to === undefined ? '' : String(to), details || '']);
}

/* ---------- settings ---------- */
function obSettings_() {
  var d = obDefaultSettings_(), t = obRead_('Settings');
  t.rows.forEach(function (r) { if (r.key && r.value !== '') { try { d[r.key] = JSON.parse(r.value); } catch (e) {} } });
  d.texting = d.texting || {};
  d.texting.connected = !!obProp_('QUO_API_KEY') && obProp_('TEXTING_ENABLED') !== 'false';
  d.texting.from = obQuoFrom_();
  return d;
}
function obSettingsGet_(ctx) { return { ok: true, settings: obSettings_(), steps: OB_STEPS, groups: OB_GROUPS, sections: OB_SECTIONS }; }
var OB_EDITABLE_SETTINGS = ['stallRules', 'nudgeTemplates', 'offboardReasons', 'intakeOptions'];
function obSettingsSave_(ctx) {
  var t = obRead_('Settings'), changed = [];
  OB_EDITABLE_SETTINGS.forEach(function (k) {
    if (!(k in (ctx.body.settings || {}))) return;
    var val = JSON.stringify(ctx.body.settings[k]);
    var row = null; t.rows.forEach(function (r) { if (r.key === k) row = r; });
    if (!row) row = { key: k };
    if (row.value === val) return;
    row.value = val; row.updatedAt = obNow_(); row.updatedBy = ctx.who;
    obWriteRow_(t, row); changed.push(k);
  });
  if (changed.length) obLog_(ctx.who, 'settings', '', '', changed.join(','), '', '', '');
  return { ok: true, changed: changed, settings: obSettings_() };
}

/* ---------- candidates ---------- */
function obCandidates_() { return obRead_('Candidates'); }
function obFind_(t, id) { for (var i = 0; i < t.rows.length; i++) if (String(t.rows[i].id) === String(id)) return t.rows[i]; return null; }
function obCtx_() {
  var snap = obRead_('Cortex Snapshot'), taken = {};
  snap.rows.forEach(function (r) { if (!taken[r.station] || r.takenAt > taken[r.station]) taken[r.station] = r.takenAt; });
  var cl = null;
  try { cl = JSON.parse(CacheService.getScriptCache().get('ob:checklistCmp') || 'null'); } catch (e) {}
  return { cortexTakenAt: taken, checklist: cl ? cl.byCandidate : null, checklistExtra: cl ? cl.extra : [], checklistAt: cl ? cl.at : '' ,
    cortexUnmatched: snap.rows.filter(function (r) { return !r.matchedCandidateId && /onboard/i.test(String(r.status)); }) };
}
function obClean_(c) { var o = {}; Object.keys(c).forEach(function (k) { if (k !== '_row') o[k] = c[k]; }); return o; }
function obList_(ctx) {
  var settings = obSettings_(), today = obToday_(), x = obCtx_();
  var t = obCandidates_();
  var st = ctx.body.station;
  var all = t.rows.filter(function (c) { return !st || c.station === st; })
    .filter(function (c) { return ctx.body.includeOffboarded || c.status !== 'Offboarded'; })
    .map(function (c) { return obDecorate_(obClean_(c), settings, today, x); });
  // Drop-off rule: everyone whose Onboarding section is fully complete leaves the Pipeline list (their rows stay in the sheet).
  var list = all.filter(function (c) { return ctx.body.includeCompleted || !c.onboardingComplete; });
  var hiddenComplete = all.length - list.length;
  var dt = obRead_('Drug Tests').rows.filter(function (r) { return r.status === 'proposed' && (!st || !r.station || r.station === st); }).map(obClean_);
  return { ok: true, today: today, who: ctx.who, candidates: list, hiddenComplete: hiddenComplete, settings: settings, steps: OB_STEPS, groups: OB_GROUPS, sections: OB_SECTIONS,
    cortex: { takenAt: x.cortexTakenAt, unmatched: x.cortexUnmatched.filter(function (r) { return !st || r.station === st; }).map(obClean_) },
    checklist: { at: x.checklistAt, extra: (x.checklistExtra || []).filter(function (r) { return !st || r.station === st; }) },
    drugTests: dt };
}
function obGet_(ctx) {
  var t = obCandidates_(), c = obFind_(t, ctx.body.id);
  if (!c) return { ok: false, error: 'Not found' };
  var ev = obRead_('Events').rows.filter(function (r) { return String(r.candidateId) === String(c.id); }).map(obClean_).reverse();
  var nudges = obRead_('Nudges').rows.filter(function (r) { return String(r.candidateId) === String(c.id); }).map(obClean_).reverse();
  var settings = obSettings_();
  return { ok: true, candidate: obDecorate_(obClean_(c), settings, obToday_(), obCtx_()), events: ev, nudges: nudges,
    cortexFields: obCortexFields_(c), defaultNudgeStep: obDefaultNudgeStep_(c, settings) };
}
function obNextId_(t, station) {
  var max = 0, pre = 'OB-' + station + '-';
  t.rows.forEach(function (r) { var s = String(r.id); if (s.indexOf(pre) === 0) max = Math.max(max, +s.slice(pre.length) || 0); });
  return pre + ('0000' + (max + 1)).slice(-4);
}
var OB_DETAIL_FIELDS = ['firstName', 'lastName', 'suffix', 'phone', 'loginEmail', 'preferredEmail', 'programType', 'role', 'qualification',
  'supervisorAlias', 'contractType', 'employmentType', 'interviewer', 'offerDate', 'offerLetterLink', 'i9Link', 'notes'];
function obUpsertCandidate_(ctx) {
  var f = ctx.body.candidate || {}, t = obCandidates_(), c = f.id ? obFind_(t, f.id) : null;
  if (!c) return { ok: false, error: 'Use the intake form to add a new person.' };
  if (f.version !== undefined && String(f.version) !== String(c.version)) return { ok: false, error: 'conflict', message: 'Someone else changed this person. Reload and try again.', candidate: obClean_(c) };
  var errs = obValidateIntake_(Object.assign({}, c, f, { station: c.station }));
  if (errs.length) return { ok: false, error: errs.join('; ') };
  OB_DETAIL_FIELDS.forEach(function (k) {
    if (!(k in f)) return;
    var v = k === 'offerDate' ? obParseDate_(f[k]) : String(f[k] === null ? '' : f[k]).trim();
    if (String(c[k] || '') === v) return;
    obLog_(ctx.who, 'edit', c.id, c.station, k, k === 'phone' ? obMask_(c[k]) : c[k], k === 'phone' ? obMask_(v) : v, '');
    c[k] = v;
  });
  c.updatedAt = obNow_(); c.version = (+c.version || 0) + 1;
  obWriteRow_(t, c);
  return obGet_({ body: { id: c.id } });
}
function obMask_(p) { var d = String(p || '').replace(/\D/g, ''); return d ? '***-***-' + d.slice(-4) : ''; }

function obUpdateStep_(ctx) {
  var b = ctx.body, s = obStep_(b.step), t = obCandidates_(), c = obFind_(t, b.id);
  if (!c) return { ok: false, error: 'Not found' };
  if (!s) return { ok: false, error: 'Unknown step' };
  if (s.owner === 'cortex' && c.cortexSeenAt) return { ok: false, error: 'Cortex owns "' + s.label + '". It updates from the daily Cortex sync.' };
  if (c.status === 'Offboarded') return { ok: false, error: 'This person is offboarded.' };
  var v = s.type === 'date' ? obParseDate_(b.value) : obTruthy_(b.value);
  if (s.type === 'date' && b.value && !v) return { ok: false, error: 'Not a date' };
  var old = c[s.key];
  if ((s.type === 'date' ? String(old || '') === v : obTruthy_(old) === v)) return obGet_({ body: { id: c.id } });
  c[s.key] = v;
  c[s.key + '_at'] = v ? (obParseDate_(b.at) || obToday_()) : '';
  c[s.key + '_by'] = v ? ctx.who : '';
  if (s.key === 'training_date') c.status = v ? 'Training' : 'Onboarding';
  c.updatedAt = obNow_(); c.version = (+c.version || 0) + 1;
  var wasComplete = obOnboardingComplete_(Object.assign({}, c, { [s.key]: old }));
  obWriteRow_(t, c);
  obLog_(ctx.who, 'step', c.id, c.station, s.key, old, v, b.note || '');
  if (!wasComplete && obOnboardingComplete_(c)) obLog_(ctx.who, 'onboardingComplete', c.id, c.station, '', '', '', 'Every Onboarding step is complete: removed from the Pipeline list');
  return obGet_({ body: { id: c.id } });
}

/** One click: tick every Onboarding step that is still open for this person (each tick is logged), which takes them off the Pipeline list. */
function obCompleteOnboarding_(ctx) {
  var t = obCandidates_(), c = obFind_(t, ctx.body.id);
  if (!c) return { ok: false, error: 'Not found' };
  if (c.status === 'Offboarded') return { ok: false, error: 'This person is offboarded.' };
  var day = obToday_(), n = 0;
  obOnboardingSteps_(c).forEach(function (s) {
    if (obStepDone_(c, s.key)) return;
    var old = c[s.key];
    if (s.type === 'date') return;
    c[s.key] = true; c[s.key + '_at'] = day; c[s.key + '_by'] = ctx.who; n++;
    obLog_(ctx.who, 'step', c.id, c.station, s.key, old, true, 'Mark onboarding complete');
  });
  if (n) {
    c.updatedAt = obNow_(); c.version = (+c.version || 0) + 1;
    obWriteRow_(t, c);
    obLog_(ctx.who, 'onboardingComplete', c.id, c.station, '', '', '', n + ' step(s) ticked: removed from the Pipeline list');
  }
  return obGet_({ body: { id: c.id } });
}

function obIntake_(ctx) {
  var f = ctx.body.form || {}, errs = obValidateIntake_(f);
  if (errs.length) return { ok: false, error: errs.join('; ') };
  var t = obCandidates_();
  var dup = obBestMatch_(f.firstName + ' ' + f.lastName, t.rows.filter(function (r) { return r.status !== 'Offboarded'; }), f.station, 0.95);
  if (dup && !ctx.body.allowDuplicate) return { ok: false, error: 'duplicate', message: dup.candidate.firstName + ' ' + dup.candidate.lastName + ' (' + dup.candidate.id + ') is already in the pipeline. Open that record, or submit again to add anyway.', id: dup.candidate.id };
  var c = { id: obNextId_(t, f.station), station: f.station, status: 'Onboarding', source: 'intake', createdAt: obNow_(), createdBy: ctx.who, updatedAt: obNow_(), version: 1 };
  OB_DETAIL_FIELDS.forEach(function (k) { if (k in f) c[k] = k === 'offerDate' ? obParseDate_(f[k]) : String(f[k] || '').trim(); });
  OB_STEPS.forEach(function (s) { c[s.key] = s.type === 'date' ? '' : false; });
  if (obTruthy_(f.contact_made)) { c.contact_made = true; c.contact_made_at = obToday_(); c.contact_made_by = ctx.who; }
  obWriteRow_(t, c);
  obLog_(ctx.who, 'intake', c.id, c.station, '', '', '', 'Created from intake form');
  var r = obGet_({ body: { id: c.id } }); r.created = true; return r;
}

function obOffboard_(ctx) {
  var f = ctx.body.form || {}, settings = obSettings_(), errs = obValidateOffboard_(f, settings);
  if (errs.length) return { ok: false, error: errs.join('; ') };
  var t = obCandidates_(), c = obFind_(t, f.id);
  if (!c) return { ok: false, error: 'Not found' };
  if (c.status === 'Offboarded') return { ok: false, error: 'Already offboarded.' };
  var prev = c.status;
  c.status = 'Offboarded'; c.finalDate = obParseDate_(f.finalDate); c.offboardReason = f.reason;
  c.removedFromCortexDrive = true; c.offboardedAt = obNow_(); c.offboardedBy = ctx.who;
  if (f.note) c.notes = (c.notes ? c.notes + '\n' : '') + 'Offboarding: ' + String(f.note).slice(0, 500);
  c.updatedAt = obNow_(); c.version = (+c.version || 0) + 1;
  obWriteRow_(t, c);
  obLog_(ctx.who, 'offboard', c.id, c.station, 'status', prev, 'Offboarded', f.reason + ' · final ' + c.finalDate + ' · removed from Cortex/Drive');
  return obGet_({ body: { id: c.id } });
}

/* ---------- checklist (READ ONLY) ---------- */
function obReadChecklist_() {
  var ss = SpreadsheetApp.openById(obProp_('CHECKLIST_ID') || OB_CHECKLIST_ID_DEFAULT), out = [];
  Object.keys(OB_CHECKLIST_TABS).forEach(function (st) {
    var sh = ss.getSheetByName(OB_CHECKLIST_TABS[st]);
    if (!sh) throw new Error('Checklist tab missing: ' + OB_CHECKLIST_TABS[st]);
    out = out.concat(obParseChecklistGrid_(sh.getDataRange().getDisplayValues(), st));   // getDisplayValues: read only
  });
  return out;
}
function obChecklistCompare_(ctx) {
  var entries = obReadChecklist_(), t = obCandidates_();
  var cmp = obCompareChecklist_(t.rows.map(obClean_), entries);
  cmp.at = obNow_();
  CacheService.getScriptCache().put('ob:checklistCmp', JSON.stringify(cmp), 21600);
  return { ok: true, at: cmp.at, mismatches: Object.keys(cmp.byCandidate).length, extra: cmp.extra.length };
}
/** Run once from the editor if Candidates is empty (the sheet was already seeded by the build). */
function obSeedFromChecklist() {
  var t = obCandidates_();
  if (t.rows.length) throw new Error('Candidates already has rows; not seeding again.');
  var day = obToday_(), n = { DII4: 0, DII5: 0 };
  obReadChecklist_().forEach(function (e) {
    n[e.station]++;
    var c = obCandidateFromChecklist_(e, 'OB-' + e.station + '-' + ('0000' + n[e.station]).slice(-4), day, 'seed');
    obWriteRow_(t, c);
  });
  obLog_('seed', 'seed', '', '', '', '', '', 'Seeded ' + (n.DII4 + n.DII5) + ' from the Onboarding Checklist (read-only)');
}

/* ---------- Cortex snapshot (from the BRDZ Cortex Sync extension) ---------- */
function obIngestCortex_(ctx) {
  var b = ctx.body;
  if (['DII4', 'DII5'].indexOf(b.station) < 0) return { ok: false, error: 'station must be DII4 or DII5' };
  if (!Array.isArray(b.associates)) return { ok: false, error: 'associates[] required' };
  var takenAt = b.takenAt || obNow_();
  var t = obCandidates_();
  var res = obReconcileCortex_(t.rows, { station: b.station, takenAt: takenAt, associates: b.associates }, 'Cortex');
  var touched = {};
  res.changes.forEach(function (ch) { touched[ch.candidateId] = 1; });
  t.rows.forEach(function (c) {
    if (c.station !== b.station) return;
    if (touched[c.id] || c.cortexSeenAt === takenAt) { c.updatedAt = obNow_(); c.version = (+c.version || 0) + (touched[c.id] ? 1 : 0); obWriteRow_(t, c); }
  });
  res.changes.forEach(function (ch) { obLog_('Cortex', 'cortex', ch.candidateId, b.station, ch.field, ch.from, ch.to, ''); });
  // replace this station's snapshot rows
  var s = obRead_('Cortex Snapshot'), keep = s.rows.filter(function (r) { return r.station !== b.station; });
  var rows = keep.map(function (r) { return obRowValues_(s.head, r); });
  b.associates.forEach(function (a) {
    rows.push(obRowValues_(s.head, { takenAt: takenAt, station: b.station, cortexId: a.cortexId || '', name: a.name || '', status: a.status || '',
      step: a.step || '', bgc: a.bgc || '', dtConfirmed: a.dtConfirmed === undefined ? '' : a.dtConfirmed, idExpiry: a.idExpiry || '',
      matchedCandidateId: res.matched[a.cortexId || a.name] || '' }));
  });
  if (s.sheet.getLastRow() > 1) s.sheet.getRange(2, 1, s.sheet.getLastRow() - 1, s.head.length).clearContent();
  if (rows.length) s.sheet.getRange(2, 1, rows.length, s.head.length).setValues(rows);
  obLog_(ctx.who || 'Cortex', 'cortexSnapshot', '', b.station, '', '', '', b.associates.length + ' associates, ' + res.changes.length + ' changes, ' + res.unmatched.length + ' not matched');
  return { ok: true, changes: res.changes.length, matched: Object.keys(res.matched).length, unmatched: res.unmatched.length };
}
function obCreateFromCortex_(ctx) {
  var s = obRead_('Cortex Snapshot'), a = null;
  s.rows.forEach(function (r) { if (String(r.cortexId) === String(ctx.body.cortexId) && r.station === ctx.body.station) a = r; });
  if (!a) return { ok: false, error: 'Not in the Cortex snapshot' };
  if (a.matchedCandidateId) return { ok: false, error: 'Already linked to ' + a.matchedCandidateId };
  var n = obSplitName_(a.name), t = obCandidates_();
  var c = { id: obNextId_(t, a.station), station: a.station, status: 'Onboarding', firstName: n.firstName, lastName: n.lastName, suffix: n.suffix,
    source: 'cortex', createdAt: obNow_(), createdBy: ctx.who, updatedAt: obNow_(), version: 1 };
  OB_STEPS.forEach(function (st) { c[st.key] = st.type === 'date' ? '' : false; });
  obReconcileCortex_([c], { station: a.station, takenAt: a.takenAt, associates: [{ cortexId: a.cortexId, name: a.name, status: a.status, step: a.step, bgc: a.bgc, dtConfirmed: a.dtConfirmed, idExpiry: a.idExpiry }] }, 'Cortex');
  obWriteRow_(t, c);
  a.matchedCandidateId = c.id; obWriteRow_(s, a);
  obLog_(ctx.who, 'createFromCortex', c.id, c.station, '', '', '', 'Created from Cortex snapshot ' + a.cortexId);
  return obGet_({ body: { id: c.id } });
}

/* ---------- drug tests (proposals from the daily inbox review; a specialist confirms) ---------- */
function obIngestDrugTests_(ctx) {
  var items = ctx.body.items || [], t = obRead_('Drug Tests'), cands = obCandidates_().rows.filter(function (c) { return c.status !== 'Offboarded'; });
  var seen = {}, added = 0;
  t.rows.forEach(function (r) { seen[[r.source, r.emailId, obNormName_(r.nameOnResult)].join('|')] = 1; });
  items.forEach(function (it) {
    var key = [it.source, it.emailId, obNormName_(it.nameOnResult)].join('|');
    if (seen[key] || !it.nameOnResult) return;
    seen[key] = 1;
    var m = obBestMatch_(it.nameOnResult, cands, it.station || '', 0.75);
    var row = { id: 'DT-' + Utilities.getUuid().slice(0, 8), receivedAt: it.receivedAt || obNow_(), source: it.source || '', emailId: it.emailId || '',
      nameOnResult: it.nameOnResult, result: it.result || '', resultDate: obParseDate_(it.resultDate) || '', station: it.station || (m ? m.candidate.station : ''),
      proposedCandidateId: m ? m.candidate.id : '', proposedName: m ? obFullName_(m.candidate) : '', score: m ? m.score : '', status: 'proposed' };
    obWriteRow_(t, row); added++;
  });
  if (added) obLog_(ctx.who || 'Drug test review', 'drugTestProposals', '', '', '', '', '', added + ' new result(s) to confirm');
  return { ok: true, added: added };
}
function obDrugTestsList_(ctx) {
  return { ok: true, items: obRead_('Drug Tests').rows.map(obClean_).reverse().slice(0, 200) };
}
function obConfirmDrugTest_(ctx) {
  var t = obRead_('Drug Tests'), r = null;
  t.rows.forEach(function (x) { if (x.id === ctx.body.id) r = x; });
  if (!r) return { ok: false, error: 'Not found' };
  if (r.status !== 'proposed') return { ok: false, error: 'Already ' + r.status };
  var cid = ctx.body.candidateId || r.proposedCandidateId;
  var ct = obCandidates_(), c = obFind_(ct, cid);
  if (!c) return { ok: false, error: 'Pick the person this result belongs to.' };
  r.status = 'confirmed'; r.confirmedCandidateId = c.id; r.confirmedBy = ctx.who; r.confirmedAt = obNow_();
  obWriteRow_(t, r);
  var negative = /^negative$/i.test(String(r.result).trim());
  if (negative && !obTruthy_(c.dt_passed)) {
    c.dt_passed = true; c.dt_passed_at = r.resultDate || obToday_(); c.dt_passed_by = ctx.who + ' (drug test ' + r.source + ')';
    if (!obTruthy_(c.dt_scheduled)) { c.dt_scheduled = true; c.dt_scheduled_at = c.dt_passed_at; c.dt_scheduled_by = c.dt_passed_by; }
    c.updatedAt = obNow_(); c.version = (+c.version || 0) + 1;
    obWriteRow_(ct, c);
    obLog_(ctx.who, 'step', c.id, c.station, 'dt_passed', false, true, 'Confirmed ' + r.source + ' result ' + r.id);
  } else {
    obLog_(ctx.who, 'drugTest', c.id, c.station, 'result', '', r.result, 'Confirmed ' + r.source + ' result ' + r.id + (negative ? '' : ' (not negative: no step changed)'));
  }
  return { ok: true, item: obClean_(r), candidateId: c.id, stepChanged: negative };
}
function obRejectDrugTest_(ctx) {
  var t = obRead_('Drug Tests'), r = null;
  t.rows.forEach(function (x) { if (x.id === ctx.body.id) r = x; });
  if (!r) return { ok: false, error: 'Not found' };
  r.status = 'rejected'; r.confirmedBy = ctx.who; r.confirmedAt = obNow_(); r.note = String(ctx.body.note || '').slice(0, 200);
  obWriteRow_(t, r);
  obLog_(ctx.who, 'drugTestReject', '', r.station, '', '', '', r.id);
  return { ok: true };
}

/* ---------- nudges: TEXT ONLY via Quo; phase 1 = preview only ---------- */
function obNudgePreview_(ctx) {
  var c = obFind_(obCandidates_(), ctx.body.id), settings = obSettings_();
  if (!c) return { ok: false, error: 'Not found' };
  var step = ctx.body.step || obDefaultNudgeStep_(c, settings);
  return { ok: true, step: step, text: obNudgeText_(c, step, settings), to: obMask_(c.phone), hasPhone: !!obE164_(c.phone),
    connected: settings.texting.connected, sentToday: obNudgeLimited_(obRead_('Nudges').rows, c.id, step, obToday_(), settings.texting.maxPerCandidateStepPerDay) };
}
function obNudgeSend_(ctx) {
  var settings = obSettings_();
  if (!settings.texting.connected) return { ok: false, error: 'Texting not connected yet' };
  if (!ctx.body.confirmed) return { ok: false, error: 'Confirm before sending' };
  var c = obFind_(obCandidates_(), ctx.body.id);
  if (!c) return { ok: false, error: 'Not found' };
  var step = ctx.body.step, to = obE164_(c.phone), text = obNudgeText_(c, step, settings);
  if (!to) return { ok: false, error: 'No valid phone number on this profile' };
  if (!text) return { ok: false, error: 'No text template for this step' };
  var nt = obRead_('Nudges');
  if (obNudgeLimited_(nt.rows, c.id, step, obToday_(), settings.texting.maxPerCandidateStepPerDay)) return { ok: false, error: 'Already texted about this step today' };
  var row = { id: 'NG-' + Utilities.getUuid().slice(0, 8), at: obNow_(), candidateId: c.id, station: c.station, step: step, to: obMask_(c.phone), text: text, by: ctx.who };
  try { row.providerId = obQuoSend_(to, text); row.status = 'sent'; }
  catch (e) { row.status = 'failed'; row.error = String(e.message || e).slice(0, 300); }
  obWriteRow_(nt, row);
  obLog_(ctx.who, 'nudge', c.id, c.station, step, '', row.status, row.error || 'Text sent via Quo');
  return row.status === 'sent' ? { ok: true, nudge: obClean_(row) } : { ok: false, error: 'Quo did not accept the text: ' + row.error };
}
/** Quo (formerly OpenPhone) public REST API: POST /v1/messages, Authorization = API key, 202 Accepted on success. */
var OB_QUO_URL = 'https://api.openphone.com/v1/messages';
var OB_QUO_FROM_DEFAULT = '+16163334085';   // Quo "Operations" inbox (PNX0ANYmnR)
function obQuoFrom_() { return obProp_('QUO_FROM') || OB_QUO_FROM_DEFAULT; }
function obQuoSend_(to, text) {
  var res = UrlFetchApp.fetch(OB_QUO_URL, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: obProp_('QUO_API_KEY') },
    payload: JSON.stringify({ content: text, from: obQuoFrom_(), to: [to] })
  });
  var code = res.getResponseCode();
  if (code !== 200 && code !== 201 && code !== 202) throw new Error('HTTP ' + code + ' ' + res.getContentText().slice(0, 200));
  try { var j = JSON.parse(res.getContentText()); return (j.data && j.data.id) || j.id || ''; } catch (e) { return ''; }
}
/* ---------- optional time-driven trigger (Triggers → Add → obDailyChecklistCompare, daily) ---------- */
function obDailyChecklistCompare() { obChecklistCompare_({ who: 'Daily check', body: {} }); }
