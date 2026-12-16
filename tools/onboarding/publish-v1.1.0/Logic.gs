/* =====================================================================
 * BRDZ Onboarding Tool · Logic.gs  (pure functions, no Google services)
 * Shared by Code.gs. Also loaded by the Node tests (test/backend.test.js).
 * ===================================================================== */

var OB_VERSION = '1.1.0';

/* ---------- steps ----------
 * The Pipeline has THREE sections, left to right:
 *   cortex     = tracked and processed in Cortex  (Contact & Cortex invite, Drug test, Background check)
 *   ── solid dark line ──
 *   paperwork  = ONLY: Offer letter signed, Social Security number acquired, Briefed on training, Ready for training
 *   onboarding = everything after training is scheduled (ADP, I-9, documents, classroom, orientation ...)
 * A candidate whose Onboarding steps are ALL complete drops off the Pipeline list (record stays in the sheet).
 *
 * owner: 'cortex' = Cortex wins (sync overwrites, specialists can't once Cortex has seen the person)
 *        'manual' = specialists only (sync never touches)
 * group: board lane the step belongs to (see OB_GROUPS).  type: 'bool' | 'date'
 * checklist: row labels in the Onboarding Checklist ONBOARDING tabs (read-only seed/compare)
 * nudge: true = the candidate can do something about it, so a text template exists
 * afterTraining: true = only worth a text once a training date exists
 * stations: step only applies at these stations (otherwise every station) */
var OB_STEPS = [
  { key: 'contact_made',       label: 'Contact made',                       owner: 'manual', group: 'contact',   checklist: ['Contact Made', 'Contact Made?'] },
  { key: 'loaded_portal',      label: 'Loaded into Cortex',                  owner: 'cortex', group: 'contact',   checklist: ['Loaded into Portal'], nudge: true },
  { key: 'dt_scheduled',       label: 'Drug test scheduled',                 owner: 'manual', group: 'drug',      checklist: ['DT Scheduled'], nudge: true },
  { key: 'dt_passed',          label: 'Drug test passed',                    owner: 'manual', group: 'drug',      checklist: ['DT Passed'] },
  { key: 'dt_in_cortex',       label: 'Drug test confirmed in Cortex',       owner: 'cortex', group: 'drug',      checklist: ['DT Updated in Cortex'] },
  { key: 'bgc_started',        label: 'Background check started',            owner: 'cortex', group: 'bgc',       checklist: ['BGC Started'], nudge: true },
  { key: 'bgc_passed',         label: 'Background check passed',             owner: 'cortex', group: 'bgc',       checklist: ['BGC Passed'] },
  /* ---- Paperwork: exactly these four ---- */
  { key: 'offer_signed',       label: 'Offer letter signed',                 owner: 'manual', group: 'offer',     checklist: ['Offer Letters Signed'], nudge: true },
  { key: 'ssn_acquired',       label: 'Social Security number acquired',     owner: 'manual', group: 'ssn',       checklist: ['SSN Acquired'], nudge: true },
  { key: 'briefed_on_training',label: 'Briefed on training',                 owner: 'manual', group: 'briefed',   checklist: [] },
  { key: 'training_date',      label: 'Ready for training',                  owner: 'manual', group: 'training',  checklist: ['TRAINING DATE'], type: 'date', hint: 'Enter the training date once it is scheduled' },
  /* ---- Onboarding ---- */
  { key: 'logged_in',          label: 'Logged into email / Amazon Learn',    owner: 'manual', group: 'onboarding', checklist: ['Logged into Email/Amazon Learn'], nudge: true },
  { key: 'badge_photo',        label: 'Badge photo acceptable',              owner: 'manual', group: 'onboarding', checklist: ['Badge Photo "acceptable"', 'Badge Photo acceptable'], nudge: true, stations: ['DII4'] },
  { key: 'adp_onboarded',      label: 'Onboarded to ADP',                    owner: 'manual', group: 'onboarding', checklist: ['Onboarded to ADP'], nudge: true, afterTraining: true },
  { key: 'documents_uploaded', label: 'Documents uploaded',                  owner: 'manual', group: 'onboarding', checklist: ['Documents Uploaded'], nudge: true, afterTraining: true },
  { key: 'i9_section2',        label: 'I-9 Section 2',                       owner: 'manual', group: 'onboarding', checklist: ['I-9 Section 2'], nudge: true, afterTraining: true },
  { key: 'i9_verified',        label: 'I-9 verified',                        owner: 'manual', group: 'onboarding', checklist: ['I-9 Verified'] },
  { key: 'offer_saved',        label: 'Offer letter saved',                  owner: 'manual', group: 'onboarding', checklist: ['Offer Letters Saved'] },
  { key: 'dt_results_saved',   label: 'Drug test results saved',             owner: 'manual', group: 'onboarding', checklist: ['DT Results Saved'] },
  { key: 'classroom_completed',label: 'Classroom completed',                 owner: 'manual', group: 'onboarding', checklist: ['Classroom Completed'] },
  { key: 'dispatch_chat',      label: 'Added to dispatch chat',              owner: 'manual', group: 'onboarding', checklist: ['Dispatch Chat'] },
  { key: 'orientation',        label: 'Orientation',                         owner: 'manual', group: 'onboarding', checklist: ['Orientation'] },
  { key: 'phone_badge_saved',  label: 'Phone / badge # saved',               owner: 'manual', group: 'onboarding', checklist: ['Phone/Badge # Saved'] },
  { key: 'first_uniform',      label: 'First uniform',                       owner: 'manual', group: 'onboarding', checklist: ['First Uniform'] },
  { key: 'schedule_setup',     label: 'Schedule set up',                     owner: 'manual', group: 'onboarding', checklist: ['Schedule Set Up?'] },
  { key: 'timecard_edit',      label: 'Time card edit',                      owner: 'manual', group: 'onboarding', checklist: ['Time Card Edit'] }
];
/* Board lanes, left to right. section decides which band they sit under and where the dark line goes. */
var OB_SECTIONS = [
  { key: 'cortex',     label: 'Tracked in Cortex',  hint: 'Cortex updates these automatically' },
  { key: 'paperwork',  label: 'Paperwork',          hint: 'Mark these complete here' },
  { key: 'onboarding', label: 'Onboarding',         hint: 'Finish every step to leave the list' }
];
var OB_GROUPS = [
  { key: 'contact',    label: 'Contact & Cortex invite', section: 'cortex' },
  { key: 'drug',       label: 'Drug test',               section: 'cortex' },
  { key: 'bgc',        label: 'Background check',        section: 'cortex' },
  { key: 'offer',      label: 'Offer letter signed',     section: 'paperwork' },
  { key: 'ssn',        label: 'Social Security number acquired', section: 'paperwork' },
  { key: 'briefed',    label: 'Briefed on training',     section: 'paperwork' },
  { key: 'training',   label: 'Ready for training',      section: 'paperwork' },
  { key: 'onboarding', label: 'Onboarding',              section: 'onboarding' }
];

var OB_BASE_COLS = ['id', 'station', 'status', 'firstName', 'lastName', 'suffix', 'phone', 'loginEmail', 'preferredEmail',
  'programType', 'role', 'qualification', 'supervisorAlias', 'contractType', 'employmentType', 'interviewer', 'offerDate',
  'source', 'checklistName', 'cortexId', 'cortexStatus', 'cortexStep', 'cortexSeenAt', 'idExpiry',
  'offerLetterLink', 'i9Link', 'finalDate', 'offboardReason', 'removedFromCortexDrive', 'offboardedAt', 'offboardedBy',
  'notes', 'createdAt', 'createdBy', 'updatedAt', 'version'];

function obCandidateCols_() {
  var cols = OB_BASE_COLS.slice();
  OB_STEPS.forEach(function (s) { cols.push(s.key, s.key + '_at', s.key + '_by'); });
  return cols;
}

var OB_TABS = {
  Candidates:      obCandidateCols_(),
  Events:          ['at', 'by', 'action', 'candidateId', 'station', 'field', 'from', 'to', 'details'],
  'Drug Tests':    ['id', 'receivedAt', 'source', 'emailId', 'nameOnResult', 'result', 'resultDate', 'station', 'proposedCandidateId', 'proposedName', 'score', 'status', 'confirmedCandidateId', 'confirmedBy', 'confirmedAt', 'note'],
  'Cortex Snapshot': ['takenAt', 'station', 'cortexId', 'name', 'status', 'step', 'bgc', 'dtConfirmed', 'idExpiry', 'matchedCandidateId'],
  Nudges:          ['id', 'at', 'candidateId', 'station', 'step', 'to', 'text', 'status', 'by', 'providerId', 'error'],
  Settings:        ['key', 'value', 'updatedAt', 'updatedBy']
};

/* ---------- settings defaults ---------- */
var OB_OFFBOARD_REASONS = {
  'Before first delivery': ['No Show Drug Test', 'Failed Drug Test', 'Lost Contact/Ghosted', 'Invalid BGC', 'Changed Mind',
    'Failed Training Exam', 'Failed Road Test', 'No Showed Training', 'Other No Show', 'Previous DSP Input', 'Bad Vibes',
    'No Documentation', 'No Showed First Day', 'Wait Time Too Long', 'Unknown'],
  'After first delivery': ['Better Job', 'Attendance', 'Quit of Embarassment', 'Bad Attitude', 'Unsafe Driving', 'Job Abandonment',
    'Slowness', 'Route Abandonment', "Didn't Like the Job", 'Gross Misconduct', 'Personal', 'Poor Fit', 'CDF']
};

function obDefaultSettings_() {
  return {
    stallRules: [
      { id: 'no_contact',      label: 'No contact made',                    from: 'offerDate',     missing: 'contact_made',  days: 2 },
      { id: 'no_dt_scheduled', label: 'Drug test not scheduled',            from: 'offerDate',     missing: 'dt_scheduled',  days: 3 },
      { id: 'no_dt_passed',    label: 'No drug test pass',                  from: 'offerDate',     missing: 'dt_passed',     days: 7 },
      { id: 'no_bgc_passed',   label: 'No background check pass',           from: 'offerDate',     missing: 'bgc_passed',    days: 7 },
      { id: 'no_offer_signed', label: 'Offer letter not signed',            from: 'offerDate',     missing: 'offer_signed',  days: 7 },
      { id: 'no_training_date',label: 'No training date',                   from: 'offerDate',     missing: 'training_date', days: 10 },
      { id: 'no_adp',          label: 'Not onboarded to ADP after training', from: 'training_date', missing: 'adp_onboarded', days: 3 },
      { id: 'no_i9_section2',  label: 'I-9 Section 2 not done after training start', from: 'training_date', missing: 'i9_section2', days: 3 }
    ],
    nudgeTemplates: {
      loaded_portal:      'Hi {first}, this is Big Red Logistics. Please open the Amazon onboarding link we sent you and finish your personal info so we can keep your hiring moving. Reply here with any questions.',
      dt_scheduled:       'Hi {first}, this is Big Red Logistics. Please schedule your drug test as soon as you can. Reply here if you need the location or hours.',
      bgc_started:        'Hi {first}, this is Big Red Logistics. Please log back in to your Amazon onboarding account and start your background check. Reply here if you have trouble logging in.',
      badge_photo:        'Hi {first}, this is Big Red Logistics. Please upload a new badge photo: plain background, face the camera, no hat or sunglasses.',
      offer_signed:       'Hi {first}, this is Big Red Logistics. Please sign your offer letter so we can get you on the training schedule. Reply here if you can\'t find it.',
      ssn_acquired:       'Hi {first}, this is Big Red Logistics. Please bring your Social Security card to your next visit. Please don\'t text your number.',
      logged_in:          'Hi {first}, this is Big Red Logistics. Please log in to your Amazon email and Amazon Learn account before training. Reply here if you need help.',
      adp_onboarded:      'Hi {first}, this is Big Red Logistics. Please finish your ADP onboarding so you can get paid. Reply here if you didn\'t get the ADP email.',
      documents_uploaded: 'Hi {first}, this is Big Red Logistics. Please upload your onboarding documents. Reply here if you need the link again.',
      i9_section2:        'Hi {first}, this is Big Red Logistics. Please bring your I-9 identity documents (for example your driver\'s license and Social Security card or passport) to your next shift.'
    },
    offboardReasons: OB_OFFBOARD_REASONS,
    intakeOptions: {
      programType: ['Standard Parcel', 'Standard Parcel Extra Large', 'Electric Vehicle (EDV)'],
      role: ['Delivery Associate', 'Lead Delivery Associate', 'Dispatcher'],
      qualification: ['Standard Van', 'Step Van', 'EDV'],
      contractType: ['DSP Associate'],
      employmentType: ['Full-time', 'Part-time', 'Seasonal'],
      interviewer: ['C', 'P', 'S']
    },
    texting: { provider: 'Quo', enabled: false, maxPerCandidateStepPerDay: 1 }
  };
}

/* ---------- small helpers ---------- */
function obPad_(n) { return (n < 10 ? '0' : '') + n; }
function obIsoDate_(d) { return d.getFullYear() + '-' + obPad_(d.getMonth() + 1) + '-' + obPad_(d.getDate()); }
var OB_MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
/** Parse "November 30, 2026", "11/30/2026", "2026-11-30", Date → "2026-11-30" (or '' if not a date). */
function obParseDate_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : obIsoDate_(v);
  var s = String(v).trim(), m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + obPad_(+m[2]) + '-' + obPad_(+m[3]);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) { var y = +m[3]; if (y < 100) y += 2000; return y + '-' + obPad_(+m[1]) + '-' + obPad_(+m[2]); }
  if ((m = s.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/)) && OB_MONTHS[m[1].toLowerCase()]) return m[3] + '-' + obPad_(OB_MONTHS[m[1].toLowerCase()]) + '-' + obPad_(+m[2]);
  return '';
}
function obDaysBetween_(a, b) { // ISO dates, b - a in whole days
  var pa = a.split('-'), pb = b.split('-');
  return Math.round((Date.UTC(+pb[0], pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], pa[1] - 1, +pa[2])) / 86400000);
}
function obTruthy_(v) { return v === true || v === 'TRUE' || v === 'true' || v === 'Yes' || v === 'yes' || v === 1 || v === '1'; }
function obStep_(key) { for (var i = 0; i < OB_STEPS.length; i++) if (OB_STEPS[i].key === key) return OB_STEPS[i]; return null; }
function obStepDone_(c, key) {
  var s = obStep_(key);
  if (!s) return false;
  return s.type === 'date' ? !!obParseDate_(c[key]) : obTruthy_(c[key]);
}

/* ---------- names ---------- */
var OB_SUFFIXES = { jr: 1, sr: 1, ii: 1, iii: 1, iv: 1 };
function obNormName_(s) {
  var t = String(s || '').toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/['-]/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  return t.filter(function (w) { return w && !OB_SUFFIXES[w]; }).join(' ');
}
function obLev_(a, b) {
  var m = a.length, n = b.length, d = [], i, j;
  for (i = 0; i <= m; i++) d[i] = [i];
  for (j = 0; j <= n; j++) d[0][j] = j;
  for (i = 1; i <= m; i++) for (j = 1; j <= n; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
/** 0..1 similarity of two person names. */
function obNameScore_(a, b) {
  var x = obNormName_(a), y = obNormName_(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  var xs = x.split(' '), ys = y.split(' ');
  var xf = xs[0], xl = xs[xs.length - 1], yf = ys[0], yl = ys[ys.length - 1];
  if (xf === yf && xl === yl) return 0.95;
  if (x.replace(/ /g, '') === y.replace(/ /g, '')) return 0.95;
  // last name appears anywhere (double last names) and first names match
  if (xf === yf && (ys.indexOf(xl) >= 0 || xs.indexOf(yl) >= 0)) return 0.9;
  var sim = 1 - obLev_(x, y) / Math.max(x.length, y.length);
  if (xl === yl && xf.charAt(0) === yf.charAt(0)) return Math.max(0.8, sim);
  return Math.round(sim * 100) / 100;
}
function obFullName_(c) { return [c.firstName, c.lastName, c.suffix].filter(function (x) { return x; }).join(' '); }
/** Split "Cedric Suggs JR" → {firstName, lastName, suffix}. */
function obSplitName_(raw) {
  var t = String(raw || '').replace(/\s+/g, ' ').trim().split(' '), suffix = '';
  if (t.length > 2 && OB_SUFFIXES[t[t.length - 1].toLowerCase().replace(/\./g, '')]) suffix = t.pop();
  var first = t.shift() || '';
  return { firstName: first, lastName: t.join(' '), suffix: suffix };
}
/** Best candidate for a name within an optional station. Returns {candidate, score} or null. */
function obBestMatch_(name, candidates, station, minScore) {
  var best = null;
  candidates.forEach(function (c) {
    if (station && c.station && c.station !== station) return;
    var sc = Math.max(obNameScore_(name, obFullName_(c)), c.checklistName ? obNameScore_(name, c.checklistName) : 0);
    if (!best || sc > best.score) best = { candidate: c, score: sc };
  });
  return best && best.score >= (minScore || 0.8) ? best : null;
}

/* ---------- checklist parsing (read-only) ----------
 * The ONBOARDING tabs are transposed: one COLUMN per candidate. Row labels sit in column B
 * (INTERVIEWEE, FTE, OFFER DATE, INTERVIEWER) or column C (step names). */
function obParseChecklistGrid_(grid, station) {
  var rows = grid.map(function (r) { return r.map(function (v) { return v === null || v === undefined ? '' : String(v); }); });
  var label = function (r) { return (rows[r][2] || '').trim() || (rows[r][1] || '').trim(); };
  var nameRow = -1, offerRow = -1, interviewerRow = -1, stepRows = {};
  for (var r = 0; r < rows.length; r++) {
    var b = (rows[r][1] || '').trim().toUpperCase(), c = (rows[r][2] || '').trim();
    if (b === 'INTERVIEWEE' || b === 'NAME') nameRow = r;
    else if (b === 'OFFER DATE') offerRow = r;
    else if (b === 'INTERVIEWER') interviewerRow = r;
    if (c) OB_STEPS.forEach(function (s) { if (s.checklist.indexOf(c) >= 0) stepRows[s.key] = r; });
  }
  if (nameRow < 0) throw new Error('Checklist layout changed: no INTERVIEWEE row on ' + station);
  var out = [], width = 0;
  rows.forEach(function (rw) { width = Math.max(width, rw.length); });
  for (var col = 3; col < width; col++) {
    var name = (rows[nameRow][col] || '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    var rec = { station: station, name: name, column: col, offerDate: offerRow >= 0 ? obParseDate_(rows[offerRow][col]) : '',
      interviewer: interviewerRow >= 0 ? (rows[interviewerRow][col] || '').trim() : '', steps: {} };
    Object.keys(stepRows).forEach(function (k) {
      var v = rows[stepRows[k]][col];
      rec.steps[k] = obStep_(k).type === 'date' ? obParseDate_(v) : obTruthy_(v);
    });
    out.push(rec);
  }
  void label;
  return out;
}

/** Build a candidate record from a checklist entry (seed). seedDate marks every TRUE step's date. */
function obCandidateFromChecklist_(entry, id, seedDate, by) {
  var n = obSplitName_(entry.name);
  var c = { id: id, station: entry.station, status: 'Onboarding', firstName: n.firstName, lastName: n.lastName, suffix: n.suffix,
    interviewer: entry.interviewer, offerDate: entry.offerDate, source: 'checklist-seed', checklistName: entry.name,
    createdAt: seedDate, createdBy: by, updatedAt: seedDate, version: 1, removedFromCortexDrive: false };
  OB_STEPS.forEach(function (s) {
    var v = entry.steps[s.key];
    if (s.type === 'date') { c[s.key] = v || ''; c[s.key + '_at'] = v ? seedDate : ''; c[s.key + '_by'] = v ? 'seed' : ''; }
    else { c[s.key] = !!v; c[s.key + '_at'] = v ? seedDate : ''; c[s.key + '_by'] = v ? 'seed' : ''; }
  });
  c.status = c.training_date ? 'Training' : 'Onboarding';
  return c;
}

/* ---------- derived state: lane, flags ---------- */
/** Steps that make up the Onboarding section for this person (a few only apply at some stations, e.g. badge photo = DII4). */
function obOnboardingSteps_(c) {
  return OB_STEPS.filter(function (s) { return s.group === 'onboarding' && (!s.stations || s.stations.indexOf(c.station) >= 0); });
}
/** {done, total} for the Onboarding section. */
function obOnboardingProgress_(c) {
  var steps = obOnboardingSteps_(c), done = steps.filter(function (s) { return obStepDone_(c, s.key); }).length;
  return { done: done, total: steps.length };
}
/** THE DROP-OFF RULE: a person has made it through Onboarding when EVERY step in the Onboarding section is complete.
 *  They then leave the Pipeline list (the record and its history stay in the sheet). */
function obOnboardingComplete_(c) {
  var p = obOnboardingProgress_(c);
  return p.total > 0 && p.done === p.total;
}
/** Which lane a person sits in = the first step they haven't finished, in board order. 'complete' = left the list. */
function obLane_(c) {
  if (c.status === 'Offboarded') return 'offboarded';
  if (obOnboardingComplete_(c)) return 'complete';
  if (obStepDone_(c, 'training_date')) return 'onboarding';
  // a lane is finished when its deciding steps are done (a passed BGC implies it was started, etc.)
  var gates = [['contact', ['contact_made', 'loaded_portal']], ['drug', ['dt_passed']], ['bgc', ['bgc_passed']],
    ['offer', ['offer_signed']], ['ssn', ['ssn_acquired']], ['briefed', ['briefed_on_training']]];
  for (var g = 0; g < gates.length; g++)
    for (var i = 0; i < gates[g][1].length; i++) if (!obStepDone_(c, gates[g][1][i])) return gates[g][0];
  return 'training';   // everything before is done: waiting for a training date ("Ready for training")
}

function obReadyForTraining_(c) {
  return c.status !== 'Offboarded' && obStepDone_(c, 'dt_passed') && obStepDone_(c, 'bgc_passed') &&
    obStepDone_(c, 'offer_signed') && !obStepDone_(c, 'training_date');
}

/** Flags for one candidate. today = ISO date. Returns [{type, id, label, days?}] */
function obFlags_(c, settings, today, ctx) {
  var flags = [];
  if (c.status === 'Offboarded') {
    if (c.cortexStatus && /active|onboarding/i.test(c.cortexStatus) && !obTruthy_(c.removedFromCortexDrive))
      flags.push({ type: 'cortex', id: 'offboarded_still_in_cortex', label: 'Offboarded here but still ' + c.cortexStatus + ' in Cortex' });
    return flags;
  }
  (settings.stallRules || []).forEach(function (r) {
    if (!r.days || r.days <= 0) return;
    var start = r.from === 'offerDate' ? obParseDate_(c.offerDate) : obParseDate_(c[r.from]);
    if (!start || obStepDone_(c, r.missing)) return;
    if (r.from === 'offerDate' && r.missing !== 'training_date' && obStepDone_(c, 'training_date') && obStep_(r.missing).group !== 'onboarding') {
      // already has a training date: pre-hire stall rules still apply only to BGC / drug test
      if (['dt_passed', 'bgc_passed'].indexOf(r.missing) < 0) return;
    }
    var days = obDaysBetween_(start, today);
    if (days >= r.days) flags.push({ type: 'stall', id: r.id, label: r.label + ' · ' + days + ' days', days: days });
  });
  if (obReadyForTraining_(c)) flags.push({ type: 'ready', id: 'ready_training', label: 'Ready to schedule training' });
  // Cortex
  if (ctx && ctx.cortexTakenAt && ctx.cortexTakenAt[c.station]) {
    if (!c.cortexSeenAt || c.cortexSeenAt < ctx.cortexTakenAt[c.station])
      flags.push({ type: 'cortex', id: 'not_in_cortex', label: 'Not found in the latest Cortex snapshot' });
    else if (c.cortexStatus && /offboard|inactive|deactivat|terminat/i.test(c.cortexStatus))
      flags.push({ type: 'cortex', id: 'cortex_inactive', label: 'Cortex says ' + c.cortexStatus });
  }
  if (c.idExpiry && obParseDate_(c.idExpiry) && obParseDate_(c.idExpiry) < today)
    flags.push({ type: 'cortex', id: 'id_expired', label: 'ID expired ' + obParseDate_(c.idExpiry) });
  // Checklist mismatch (computed elsewhere and passed in)
  if (ctx && ctx.checklist && ctx.checklist[c.id]) ctx.checklist[c.id].forEach(function (m) { flags.push({ type: 'checklist', id: 'cl_' + m.field, label: m.label }); });
  return flags;
}

/* ---------- checklist comparison (flags only, never writes the checklist) ---------- */
function obCompareChecklist_(candidates, entries) {
  var byCand = {}, extra = [], used = {};
  entries.forEach(function (e) {
    var pool = candidates.filter(function (c) { return c.station === e.station; });
    var m = null;
    pool.forEach(function (c) { if (c.checklistName && obNormName_(c.checklistName) === obNormName_(e.name)) m = { candidate: c, score: 1 }; });
    if (!m) m = obBestMatch_(e.name, pool, e.station, 0.85);
    if (!m) { extra.push({ station: e.station, name: e.name, label: 'On the checklist but not in this tool' }); return; }
    var c = m.candidate; used[c.id] = 1;
    var diffs = [];
    OB_STEPS.forEach(function (s) {
      if (!(s.key in e.steps)) return;
      var mine = s.type === 'date' ? obParseDate_(c[s.key]) : obTruthy_(c[s.key]);
      var theirs = e.steps[s.key];
      if (s.type === 'date' ? (mine || '') !== (theirs || '') : !!mine !== !!theirs)
        diffs.push({ field: s.key, label: 'Checklist differs: ' + s.label + ' (checklist ' + (s.type === 'date' ? (theirs || 'blank') : (theirs ? 'yes' : 'no')) + ', here ' + (s.type === 'date' ? (mine || 'blank') : (mine ? 'yes' : 'no')) + ')' });
    });
    if (diffs.length) byCand[c.id] = diffs;
  });
  candidates.forEach(function (c) {
    if (c.status === 'Offboarded' || used[c.id]) return;
    (byCand[c.id] = byCand[c.id] || []).push({ field: 'missing', label: 'Not on the checklist ONBOARDING tab' });
  });
  return { byCandidate: byCand, extra: extra };
}

/* ---------- Cortex reconciliation (Cortex wins for Cortex-owned fields) ----------
 * snapshot: {station, takenAt, associates:[{cortexId, name, status, step, bgc, dtConfirmed, idExpiry}]}
 * Returns {changes:[{candidateId, field, from, to}], matched:{cortexId: candidateId}, unmatched:[assoc]} and mutates candidates. */
function obReconcileCortex_(candidates, snapshot, by) {
  var changes = [], matched = {}, unmatched = [];
  var day = obParseDate_(snapshot.takenAt) || String(snapshot.takenAt).slice(0, 10);
  var pool = candidates.filter(function (c) { return c.station === snapshot.station; });
  (snapshot.associates || []).forEach(function (a) {
    var c = null;
    if (a.cortexId) pool.forEach(function (x) { if (x.cortexId && String(x.cortexId) === String(a.cortexId)) c = x; });
    if (!c) { var m = obBestMatch_(a.name, pool.filter(function (x) { return !x.cortexId; }), snapshot.station, 0.9); if (m) c = m.candidate; }
    if (!c) { unmatched.push(a); return; }
    matched[a.cortexId || a.name] = c.id;
    var set = function (field, val) {
      var cur = c[field];
      var same = typeof val === 'boolean' ? obTruthy_(cur) === val : String(cur === undefined ? '' : cur) === String(val === undefined ? '' : val);
      if (same) return;
      changes.push({ candidateId: c.id, field: field, from: cur, to: val });
      c[field] = val;
      if (obStep_(field)) { c[field + '_at'] = day; c[field + '_by'] = by || 'Cortex'; }
    };
    if (a.cortexId) set('cortexId', String(a.cortexId));
    set('cortexStatus', a.status || '');
    set('cortexStep', a.step || '');
    set('loaded_portal', true);
    var bgc = String(a.bgc || '').toLowerCase();
    if (bgc) {
      set('bgc_started', !/not started|^$/.test(bgc));
      set('bgc_passed', /pass|clear|complete|eligible/.test(bgc) && !/not eligible|fail/.test(bgc));
    }
    if (a.dtConfirmed !== undefined && a.dtConfirmed !== null && a.dtConfirmed !== '') set('dt_in_cortex', obTruthy_(a.dtConfirmed));
    if (a.idExpiry !== undefined) set('idExpiry', obParseDate_(a.idExpiry));
    c.cortexSeenAt = snapshot.takenAt;
  });
  return { changes: changes, matched: matched, unmatched: unmatched };
}

/* ---------- drug-test email parsing (used by the daily inbox review) ----------
 * Returns [{source, nameOnResult, result, resultDate}] from one email {from, subject, body, date}. */
function obParseDrugTestEmail_(msg) {
  var from = String(msg.from || '').toLowerCase(), subject = String(msg.subject || ''), body = String(msg.body || '');
  var date = obParseDate_(msg.date) || String(msg.date || '').slice(0, 10), out = [];
  if (from.indexOf('questdiagnostics.com') >= 0 && /result/i.test(subject)) {
    var text = body.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ');
    var section = '';
    text.split(/\n/).forEach(function (line) {
      var l = line.trim(), h = l.match(/^(Negative Results|Non-?Negative Results|Positive Results|Other|Cancelled|Dilute[^()]*)\s*\(\d+\)/i);
      if (h) { section = h[1]; return; }
      var parts = l.split(/\s+--\s+/);
      if (parts.length >= 3 && section) {
        var name = parts.length >= 4 ? parts[2] : parts[1];
        out.push({ source: 'Quest', nameOnResult: name.trim(), result: /^negative/i.test(section) ? 'Negative' : (/other/i.test(section) ? 'Other (review)' : section), resultDate: date });
      }
    });
  } else if (from.indexOf('corporatecareclinic.com') >= 0 && /drug screen/i.test(subject) && !/invoice|receipt/i.test(subject)) {
    var nm = subject.replace(/\s*drug screen.*$/i, '').trim();
    var res = /sent to lab|confirmation/i.test(body) ? 'Sent to lab (pending)' : (/negative/i.test(body) ? 'Negative' : 'See PDF (review)');
    out.push({ source: 'Corporate Care Clinic', nameOnResult: nm, result: res, resultDate: date });
  } else if (from.indexOf('drsmro.com') >= 0 && /result/i.test(subject)) {
    out.push({ source: 'DRS (MRO)', nameOnResult: msg.pdfName || '', result: msg.pdfResult || 'See PDF (review)', resultDate: date });
  }
  return out;
}

/* ---------- nudges ---------- */
function obNudgeText_(c, stepKey, settings) {
  var t = (settings.nudgeTemplates || {})[stepKey];
  if (!t) return '';
  return t.replace(/\{first\}/g, c.firstName || 'there').replace(/\{station\}/g, c.station || '');
}
/** First step the candidate can act on that isn't done (for the default nudge). */
function obDefaultNudgeStep_(c, settings) {
  var t = settings.nudgeTemplates || {};
  for (var i = 0; i < OB_STEPS.length; i++) {
    var s = OB_STEPS[i];
    if (s.nudge && t[s.key] && !obStepDone_(c, s.key)) {
      if (s.afterTraining && !obStepDone_(c, 'training_date')) continue;
      if (s.stations && s.stations.indexOf(c.station) < 0) continue;
      return s.key;
    }
  }
  return '';
}
function obE164_(phone) {
  var d = String(phone || '').replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d.charAt(0) === '1') return '+' + d;
  return '';
}
/** true if a nudge for this candidate+step was already sent on `day`. */
function obNudgeLimited_(nudges, candidateId, step, day, max) {
  var n = nudges.filter(function (x) { return x.candidateId === candidateId && x.step === step && x.status === 'sent' && String(x.at).slice(0, 10) === day; }).length;
  return n >= (max || 1);
}

/* ---------- intake / offboarding validation ---------- */
var OB_INTAKE_REQUIRED = ['station', 'firstName', 'lastName', 'phone', 'offerDate'];
function obValidateIntake_(f) {
  var errs = [];
  OB_INTAKE_REQUIRED.forEach(function (k) { if (!String(f[k] || '').trim()) errs.push(k + ' is required'); });
  if (f.station && ['DII4', 'DII5'].indexOf(f.station) < 0) errs.push('station must be DII4 or DII5');
  if (f.phone && !obE164_(f.phone)) errs.push('phone must be a 10-digit US number');
  ['loginEmail', 'preferredEmail'].forEach(function (k) { if (f[k] && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f[k])) errs.push(k + ' is not an email'); });
  if (f.offerDate && !obParseDate_(f.offerDate)) errs.push('offerDate is not a date');
  if (/\b\d{3}-?\d{2}-?\d{4}\b/.test(JSON.stringify(f))) errs.push('Looks like an SSN was typed. SSNs are never stored here.');
  return errs;
}
function obValidateOffboard_(f, settings) {
  var errs = [], all = [];
  var r = settings.offboardReasons || OB_OFFBOARD_REASONS;
  Object.keys(r).forEach(function (k) { all = all.concat(r[k]); });
  if (!obParseDate_(f.finalDate)) errs.push('Final date is required');
  if (!f.reason || all.indexOf(f.reason) < 0) errs.push('Pick a reason from the list');
  if (!obTruthy_(f.removedFromCortexDrive)) errs.push('Confirm the person was removed from Cortex and Drive');
  return errs;
}

/** Copy-ready values for Cortex > Administration > Associates > Add Delivery Associate. */
function obCortexFields_(c) {
  return [
    ['Legal first name', c.firstName], ['Legal last name', c.lastName], ['Suffix', c.suffix || ''],
    ['Login email', c.loginEmail || ''], ['Preferred email', c.preferredEmail || ''], ['Phone', c.phone || ''],
    ['Program type', c.programType || ''], ['Role', c.role || ''], ['Qualification', c.qualification || ''],
    ['Station', c.station], ['Supervisor alias', c.supervisorAlias || ''], ['Contract type', c.contractType || ''],
    ['Employment type', c.employmentType || '']
  ];
}

/** Public view of a candidate for the page (adds lane/flags). */
function obDecorate_(c, settings, today, ctx) {
  var d = {};
  Object.keys(c).forEach(function (k) { d[k] = c[k]; });
  d.name = obFullName_(c);
  d.lane = obLane_(c);
  d.flags = obFlags_(c, settings, today, ctx);
  d.ready = obReadyForTraining_(c);
  d.onboarding = obOnboardingProgress_(c);
  d.onboardingComplete = obOnboardingComplete_(c);
  d.daysSinceOffer = obParseDate_(c.offerDate) ? obDaysBetween_(obParseDate_(c.offerDate), today) : null;
  d.cortexLocked = !!c.cortexSeenAt;
  return d;
}

if (typeof module !== 'undefined') module.exports = { OB_STEPS: OB_STEPS, OB_TABS: OB_TABS };
