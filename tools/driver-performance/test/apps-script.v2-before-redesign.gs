/* =====================================================================
 * BRDZ Driver Performance tool — Apps Script additions
 * ---------------------------------------------------------------------
 * Paste this whole file as a NEW script file (e.g. "DriverTool.gs") in the
 * existing Ops Center Apps Script project (owner clifford.stumme@gmail.com).
 * Nothing here replaces existing code. Two one-line hooks are needed in the
 * existing doGet / doPost, AFTER their existing key check (see README):
 *
 *   doGet:  if (e.parameter.action === 'drivers')      return driverToolGet_(e);
 *           if (e.parameter.action === 'driversState') return driverToolStateGet_(e);
 *   doPost: if (body.type === 'driversState')          return driverToolStatePost_(body);
 *           if (body.type === 'driversAsana')          return driverToolAsanaPost_(body);
 *
 * Script Properties (Project Settings → Script properties):
 *   ASANA_PAT             Asana personal access token (REQUIRED for Send to Asana). Never put it in page code.
 *   ASANA_PROJECT_GID     optional, default 1220749872866861 ("Cliff's Tasks for People", found by gid so a rename doesn't matter)
 *   ASANA_USER_GERARDO    optional, Gerardo's Asana user gid (he was not found in Asana on 12/7)
 *   ASANA_SECTION_<OWNER> optional override of an owner's section gid, e.g. ASANA_SECTION_CLIFF (use this once
 *                         Cliff / Gerardo sections are created). Stored section gids: see DT_OWNER_SECTIONS.
 *
 * Reads:  BRDZ Driver Ranking Scorecard (Drivers, Route Days, Settings, optional "9mo Detail")
 * Writes: BRDZ Ops Center Data → tabs "Driver Tool" (list state JSON in A1) and "Driver Tool Log" (sent tasks)
 * ===================================================================== */

var DT_SCORECARD_ID = '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc';
var DT_DATA_ID      = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY';   // BRDZ Ops Center Data
var DT_ASANA_WORKSPACE = '1212728078212708';
var DT_ASANA_PROJECT_DEFAULT = '1220749872866861';                      // "Cliff's Tasks for People" (checked 12/7/2026; gid, not name)
/* Owner → section in that project. Sections on 12/7/2026: Orlando, Sam, Kate, Jared, Dispatch, Drew (no Cliff, no Gerardo). */
var DT_OWNER_SECTIONS = {
  Cliff:   '',                   // no Cliff section yet → task goes to the project default (first) section
  Gerardo: '',                   // no Gerardo section yet → project default (first) section
  Orlando: '1220749872866862',   // "Orlando"
  Sam:     '1220749872866864',   // "Sam"
  Drew:    '1221265387769592'    // "Drew"
};
/* Section-title aliases for the name-matching fallback (lower-case). */
var DT_SECTION_ALIASES = { Cliff: ['cliff', 'clifford'], Gerardo: ['gerardo'], Orlando: ['orlando'], Sam: ['sam', 'samantha'], Drew: ['drew'] };
var DT_OWNERS = {                                                       // Asana user gids (checked 12/7/2026)
  Cliff:   '1212728078212696',   // Clifford Stumme
  Gerardo: '',                   // not found in Asana: set Script Property ASANA_USER_GERARDO
  Orlando: '1212728082985577',   // Orlando Gillon
  Sam:     '1212728090380941',   // Samantha Hill
  Drew:    '1219519802449444'    // Drew Myers
};
var DT_ACTIONS = ['OK', 'Monitor', 'Coach', 'Downgrade', 'Improvement Plan', 'Termination Review'];

/* ---------------------------- rules ---------------------------------- */
var DT_RULES = {
  pace:      { blue: 30, green: 60, yellow: 100 },  // 6-wk AVERAGE min over adj. plan+60 (scorecard Settings; overridden by Settings tab if found)
  paceSevere: 150,                                   // avg pace this far over is Termination Review on its own
  rescued:   { warn: 0.25, high: 0.40 },             // share of route days the driver was rescued
  overPaid:  { warn: 0.35 },                         // share of eligible days over the paid block (10 h / 8 h)
  reliability: { warn: 0.25, bad: 0.50 },            // pts / week (above = flag) — Settings Green/Yellow
  awareness:   { warn: 1, bad: 2 },                  // 6-wk total (above = flag) — Settings Green/Yellow
  minDays: 5,                                        // fewer route days than this → at most Monitor
  populateFrom: 'Downgrade'                          // Populate fills drivers at this action or worse (UI can widen to Coach/Monitor)
};

/* ------------------------- HTTP handlers ----------------------------- */
function driverToolGet_(e) {
  try { return dtJson_({ ok: true, data: driverToolCompute_() }); }
  catch (err) { return dtJson_({ ok: false, error: String(err && err.message || err) }); }
}
function driverToolStateGet_(e) {
  try { return dtJson_({ ok: true, data: dtReadState_() }); }
  catch (err) { return dtJson_({ ok: false, error: String(err && err.message || err) }); }
}
function driverToolStatePost_(body) {
  try {
    var lock = LockService.getScriptLock(); lock.waitLock(10000);
    try { dtWriteState_(body.data || {}); } finally { lock.releaseLock(); }
    return dtJson_({ ok: true });
  } catch (err) { return dtJson_({ ok: false, error: String(err && err.message || err) }); }
}

/* Body: { type:'driversAsana', by, rows:[{driverId, driver, station, action, owner, due_on?, summary}] }
 * Creates one task per row in "Cliff's Tasks for People" (by gid), in the owner's section, assigned to the owner's user gid. */
function driverToolAsanaPost_(body) {
  var props = PropertiesService.getScriptProperties();
  var pat = props.getProperty('ASANA_PAT');
  if (!pat) return dtJson_({ ok: false, error: 'ASANA_PAT is not set in Script Properties.' });
  var project = props.getProperty('ASANA_PROJECT_GID') || DT_ASANA_PROJECT_DEFAULT;
  var owners = JSON.parse(JSON.stringify(DT_OWNERS));
  if (props.getProperty('ASANA_USER_GERARDO')) owners.Gerardo = props.getProperty('ASANA_USER_GERARDO');
  var sectionCfg = JSON.parse(JSON.stringify(DT_OWNER_SECTIONS));
  Object.keys(sectionCfg).forEach(function (o) { var v = props.getProperty('ASANA_SECTION_' + o.toUpperCase()); if (v) sectionCfg[o] = v; });

  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sections = null, sectionErr = '';
    try { sections = dtAsanaListSections_(project, pat); } catch (x) { sectionErr = String(x.message || x); }
    var sent = dtSentKeys_();
    var results = (body.rows || []).map(function (r) {
      var key = dtTaskKey_(r);
      if (!r.owner || !(r.owner in owners)) return { driverId: r.driverId, ok: false, error: 'Pick an owner (Cliff, Gerardo, Orlando, Sam or Drew).' };
      if (DT_ACTIONS.indexOf(r.action) < 1) return { driverId: r.driverId, ok: false, error: 'Pick an action other than OK.' };
      if (sent[key]) return { driverId: r.driverId, ok: true, skipped: true, url: sent[key] };
      var assignee = owners[r.owner];
      var sec = sections ? dtResolveSection_(r.owner, sectionCfg[r.owner], sections) : { gid: '', how: 'sections not read: ' + sectionErr };
      var task = {
        workspace: DT_ASANA_WORKSPACE,
        memberships: [sec.gid ? { project: project, section: sec.gid } : { project: project }],
        name: r.action + ': ' + r.driver + ' (' + r.station + ')',
        notes: (assignee ? '' : 'Owner: ' + r.owner + ' (no Asana account linked yet)\n\n') +
               (r.summary || '') + '\n\nCreated from the Big Red Operations Center → Planning → Driver Performance' +
               (body.by ? ' by ' + body.by : '') + '.'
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
      dtLogSent_(key, r, url, body.by, sec.gid ? (sec.name || sec.gid) : 'default section');
      return { driverId: r.driverId, ok: true, url: url, gid: j.data && j.data.gid, section: sec.name || '', sectionHow: sec.how };
    });
    return dtJson_({ ok: true, results: results });
  } catch (err) {
    return dtJson_({ ok: false, error: String(err && err.message || err) });
  } finally { lock.releaseLock(); }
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
  return dtCompute({
    drivers: vals('Drivers'), routeDays: vals('Route Days'), settings: vals('Settings'), nineDetail: vals('9mo Detail')
  }, { now: new Date() });
}

/* Pure function (no Apps Script services) so it can be tested in Node.
 * tabs: arrays of rows incl. header row, as returned by getValues(). */
function dtCompute(tabs, opts) {
  opts = opts || {};
  var R = JSON.parse(JSON.stringify(DT_RULES));
  var S = dtSettings_(tabs.settings || []);
  if (S.pace) R.pace = S.pace;
  if (S.rel) R.reliability = { warn: S.rel[1], bad: S.rel[2] };
  if (S.aw) R.awareness = { warn: S.aw[1], bad: S.aw[2] };

  var D = dtHeader_(tabs.drivers);
  var RD = dtHeader_(tabs.routeDays);
  var winStart = S.windowStart, latest = S.latest;
  if (!winStart || !latest) throw new Error('Settings tab: window dates not found');
  var ws = dtDay_(winStart), we = dtDay_(latest);

  // Per-driver aggregates from Route Days (6-week window, rows that count toward Efficiency)
  var agg = {};
  RD.rows.forEach(function (r) {
    var wk = dtDay_(r[RD.c['Week Start']]);
    if (wk === null || wk < ws || wk > we) return;
    if (r[RD.c['Counts: Efficiency']] !== true) return;
    var id = r[RD.c['Driver ID']]; if (!id) return;
    var a = agg[id] || (agg[id] = { days: 0, rescued: 0, weeks: {} });
    a.days++;
    if (Number(r[RD.c['Planned Min Rescued From Driver']]) > 0) a.rescued++;
    var w = a.weeks[wk] || (a.weeks[wk] = { s: 0, n: 0 });
    w.s += Number(r[RD.c['Min Over / (Under)']]) || 0; w.n++;
  });

  var nine = dtNineDetail_(tabs.nineDetail, ws, we);

  var out = [];
  D.rows.forEach(function (r) {
    var inRank = r[D.c['In Rankings']];
    if (!(inRank === true || String(inRank).toUpperCase() === 'TRUE')) return;
    var id = r[D.c['Driver ID']], a = agg[id] || { days: 0, rescued: 0, weeks: {} };
    var pace = dtNum_(r[D.c['Efficiency']]);
    var weeksOver = Object.keys(a.weeks).filter(function (k) { var w = a.weeks[k]; return w.n && w.s / w.n > R.pace.yellow; }).length;
    var d = {
      driverId: id,
      driver: r[D.c['Driver']],
      station: r[D.c['Station']] || '',
      routeDays: a.days || dtNum_(r[D.c['Route Days (6 wk)']]) || 0,
      pace: pace === null ? null : Math.round(pace * 10) / 10,
      weeksOver100: weeksOver,
      weeksWorked: Object.keys(a.weeks).length,
      rescuedPct: a.days ? a.rescued / a.days : null,
      overPaidPct: dtNum_(r[D.c['Over Block %']]),
      nineRating: r[D.c['9mo Ranking']] || '',
      nineScore: dtNum_(r[D.c['9mo Score']]),
      reliability: dtNum_(r[D.c['Reliability']]) || 0,
      awareness: dtNum_(r[D.c['Awareness']]) || 0,
      safetyQuality: dtNum_(r[D.c['Safety & Quality']])
    };
    d.nineDriver = dtNineSentence_(d, nine[id]);
    dtClassify(d, R);
    out.push(d);
  });

  out.sort(function (x, y) { return y.severity - x.severity || (y.pace || 0) - (x.pace || 0); });
  var counts = {};
  out.forEach(function (d) {
    counts[d.station] = counts[d.station] || {}; DT_ACTIONS.forEach(function (k) { counts[d.station][k] = counts[d.station][k] || 0; });
    counts[d.station][d.suggested]++;
  });
  return {
    window: { start: dtIso_(winStart), end: dtIso_(new Date(dtDate_(latest).getTime() + 6 * 864e5)) },
    rules: R, actions: DT_ACTIONS, owners: Object.keys(DT_OWNERS),
    populateFrom: R.populateFrom, drivers: out, counts: counts,
    nineDetailLoaded: !!(tabs.nineDetail && tabs.nineDetail.length > 1),
    generatedAt: (opts.now || new Date()).toISOString()
  };
}

/* The tiering rules. Mutates d: paceTier, flags[], suggested, severity, reasons[] */
function dtClassify(d, R) {
  var p = d.pace;
  d.paceTier = p === null ? 'none' : p <= R.pace.blue ? 'blue' : p <= R.pace.green ? 'green' : p <= R.pace.yellow ? 'yellow' : 'red';
  var resc = d.rescuedPct || 0, over = d.overPaidPct || 0;
  var rescHigh = resc >= R.rescued.high, rescWarn = resc >= R.rescued.warn;
  var overWarn = over > R.overPaid.warn;
  var nineLow = d.nineRating === 'Low', nineN2 = d.nineRating === 'Normal 2';
  var relBad = d.reliability > R.reliability.bad, relWarn = d.reliability > R.reliability.warn;
  var awBad = d.awareness > R.awareness.bad, awWarn = d.awareness > R.awareness.warn;
  var conductBad = relBad || awBad, conductWarn = relWarn || awWarn;
  var red = d.paceTier === 'red', yellow = d.paceTier === 'yellow', green = d.paceTier === 'green';
  var reasons = [];
  if (red || yellow) reasons.push('pace +' + Math.round(p) + ' min (' + d.paceTier + ')');
  if (rescWarn) reasons.push('rescued ' + Math.round(resc * 100) + '% of days');
  if (overWarn) reasons.push('over paid hours ' + Math.round(over * 100) + '% of days');
  if (nineLow || nineN2) reasons.push('9mo ' + d.nineRating);
  if (relWarn) reasons.push('reliability ' + d.reliability.toFixed(2) + ' pts/wk');
  if (awWarn) reasons.push('awareness ' + d.awareness + ' pts');

  var a = 'OK';
  if ((red && (p > R.paceSevere || rescHigh || nineLow || conductBad)) || (nineLow && conductBad && (red || yellow)))
    a = 'Termination Review';
  else if (red || (yellow && (rescHigh || nineLow || conductBad)) || (nineLow && conductWarn))
    a = 'Improvement Plan';
  else if ((yellow && (rescWarn || overWarn)) || nineLow)
    a = 'Downgrade';
  else if (yellow || nineN2 || conductWarn)
    a = 'Coach';
  else if (green && (rescWarn || overWarn))
    a = 'Monitor';

  if (d.routeDays < R.minDays && DT_ACTIONS.indexOf(a) > 1) { a = 'Monitor'; reasons.push('only ' + d.routeDays + ' route days, too few to judge'); }
  d.suggested = a;
  d.reasons = reasons;
  d.severity = DT_ACTIONS.indexOf(a) * 1000 + Math.max(0, Math.min(999, Math.round(p || 0) + 300));
  d.summary = dtSummary_(d);
  return d;
}

function dtSummary_(d) {
  function pct(x) { return x === null || x === undefined ? '—' : Math.round(x * 100) + '%'; }
  return [
    'Station: ' + d.station + ' · Route days (6 wk): ' + d.routeDays,
    'Pace (6-wk avg, min over plan+60): ' + (d.pace === null ? '—' : (d.pace > 0 ? '+' : '') + d.pace) + ' [' + d.paceTier + ']',
    'Weeks over +100 (of last 6): ' + d.weeksOver100 + ' of ' + d.weeksWorked,
    'Rescued: ' + pct(d.rescuedPct) + ' of route days · Over paid hours: ' + pct(d.overPaidPct) + ' of days',
    '9mo 6-wk rating: ' + (d.nineRating || 'none') + (d.nineScore !== null ? ' (' + d.nineScore + ')' : '') + (d.nineDriver ? ' — ' + d.nineDriver : ''),
    'Reliability: ' + d.reliability.toFixed(2) + ' pts/wk · Awareness: ' + d.awareness + ' pts (6 wk)',
    'Suggested: ' + d.suggested + (d.reasons.length ? ' — ' + d.reasons.join('; ') : '')
  ].join('\n');
}

/* ---------- 9mo "what's driving it" (optional "9mo Detail" tab) ----------
 * One row per driver-week, header names (any order; missing columns are skipped):
 * Driver ID | Week Start | FICO | Seatbelt | Speeding | Distraction | Following Distance | Signs/Signals |
 * Safety Def | CDF Def | DSB Def | DC Def | PSB Def
 */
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
function dtNineSentence_(d, n) {
  if (d.nineRating !== 'Low' && d.nineRating !== 'Normal 2') return '';
  if (!n) return '9mo detail not loaded yet (add the "9mo Detail" tab).';
  function top(obj) {
    return Object.keys(obj).filter(function (k) { return obj[k] > 0 && k !== 'Safety Def'; })
      .sort(function (a, b) { return obj[b] - obj[a]; }).slice(0, 2);
  }
  var sTot = 0, qTot = 0;
  Object.keys(n.s).forEach(function (k) { if (k !== 'Safety Def' || Object.keys(n.s).length === 1) sTot += n.s[k]; });
  Object.keys(n.q).forEach(function (k) { qTot += n.q[k]; });
  var fico = n.fico.length ? Math.round(n.fico.reduce(function (a, b) { return a + b; }, 0) / n.fico.length) : null;
  var ficoBad = fico !== null && fico < 800;
  if (sTot === 0 && qTot === 0 && !ficoBad) return 'No defects in the 9mo detail for this window.';
  var safetyWorse = sTot + (ficoBad ? 2 : 0) >= qTot;
  if (safetyWorse) {
    var s = top(n.s).map(function (k) { return k.toLowerCase(); });
    return 'Safety: ' + (s.length ? s.join(' and ') : 'safety defects') + (ficoBad ? ' (FICO ' + fico + ')' : '') + '.';
  }
  var q = top(n.q).map(function (k) { return k.replace(' Def', ''); });
  return 'Quality: ' + (q.length ? q.join('/') : 'delivery') + ' defects (' + qTot + ' in 6 wk).';
}

/* ------------------------ state + log storage ------------------------ */
function dtSheet_(name, header) {
  var ss = SpreadsheetApp.openById(DT_DATA_ID), sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); if (header) sh.appendRow(header); }
  return sh;
}
function dtReadState_() {
  var v = dtSheet_('Driver Tool').getRange('A1').getValue();
  try { return v ? JSON.parse(v) : {}; } catch (e) { return {}; }
}
/* state = { populatedAt, window, rows:{driverId:{driver,station,action,owner,due_on,sentUrl}}, dismissed:{driverId:windowStart} } */
function dtWriteState_(state) {
  dtSheet_('Driver Tool').getRange('A1').setValue(JSON.stringify(state));
}
function dtTaskKey_(r) { return [r.driverId, r.action, r.owner, r.windowStart || ''].join('|'); }
function dtSentKeys_() {
  var sh = dtSheet_('Driver Tool Log', ['When', 'Key', 'Driver ID', 'Station', 'Action', 'Owner', 'Asana URL', 'By', 'Section']);
  var out = {};
  sh.getDataRange().getValues().slice(1).forEach(function (r) { out[r[1]] = r[6]; });
  return out;
}
function dtLogSent_(key, r, url, by, section) {
  dtSheet_('Driver Tool Log').appendRow([new Date(), key, r.driverId, r.station, r.action, r.owner, url, by || '', section || '']);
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
  });
  return out;
}

/* Node test export (ignored by Apps Script) */
if (typeof module !== 'undefined') module.exports = { dtCompute: dtCompute, dtClassify: dtClassify, DT_RULES: DT_RULES, DT_ACTIONS: DT_ACTIONS, dtResolveSection_: dtResolveSection_, driverToolAsanaPost_: driverToolAsanaPost_, DT_OWNER_SECTIONS: DT_OWNER_SECTIONS, DT_ASANA_PROJECT_DEFAULT: DT_ASANA_PROJECT_DEFAULT };
