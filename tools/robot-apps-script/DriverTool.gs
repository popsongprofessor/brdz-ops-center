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
 *   ASANA_SECTION_<OWNER> optional override of an owner's section gid, e.g. ASANA_SECTION_GERARDO. Stored section gids: see DT_OWNER_SECTIONS.
 *
 * Reads:  BRDZ Driver Ranking Scorecard (Drivers, Route Days, Settings, optional "9mo Detail")
 * Writes: BRDZ Ops Center Data → tabs "Driver Tool" (list state JSON in A1) and "Driver Tool Log" (sent tasks)
 * ===================================================================== */

var DT_SCORECARD_ID = '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc';
var DT_DATA_ID      = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY';   // BRDZ Ops Center Data
var DT_ASANA_WORKSPACE = '1212728078212708';
var DT_ASANA_PROJECT_DEFAULT = '1220749872866861';                      // "Cliff's Tasks for People" (checked 12/7/2026; gid, not name)
/* Owner → section in that project. Sections on 12/7/2026: Orlando, Sam, Kate, Jared, Drew, Gerardo, Dispatch, Clifford. */
var DT_OWNER_SECTIONS = {
  Cliff:   '1221265387769595',   // "Clifford" (added by Clifford 12/7/2026)
  Orlando: '1220749872866862',   // "Orlando"
  Sam:     '1220749872866864',   // "Sam"
  Drew:    '1221265387769592',   // "Drew"
  Gerardo: '1221265387769596'    // "Gerardo" (added by Clifford 12/7/2026)
};
/* Section-title aliases for the name-matching fallback (lower-case). */
var DT_SECTION_ALIASES = { Cliff: ['cliff', 'clifford'], Orlando: ['orlando'], Sam: ['sam', 'samantha'], Drew: ['drew'], Gerardo: ['gerardo'] };
var DT_OWNERS = {                                                       // Asana user gids (checked 12/7/2026)
  Cliff:   '1212728078212696',   // Clifford Stumme
  Orlando: '1212728082985577',   // Orlando Gillon
  Sam:     '1212728090380941',   // Samantha Hill
  Drew:    '1219519802449444',   // Drew Myers
  Gerardo: '1218030978408274'    // Asana account brdzmorang@gmail.com (confirmed by Clifford 12/7/2026)
};
var DT_ACTIONS = ['Monitor', 'Coach', 'Downgrade', 'Required Improvement Plan', 'Termination Review'];   // a driver can carry several at once
var DT_ACTION_ORDER = ['Termination Review', 'Required Improvement Plan', 'Coach', 'Downgrade', 'Monitor'];   // for titles / default owner

/* ---------------------------- rules (high-urgency list, v3) ------------- */
var DT_RULES = {
  pace:        { blue: 30, green: 60, yellow: 100 }, // 6-wk AVERAGE min over adj. plan+60 (scorecard Settings; read from Settings tab)
  trPace:      120,   // 6-wk avg pace over +120 alone → Termination Review (Clifford, 12/7)
  recentRed:   100,   // "still bad recently" = avg pace over the last 2 weeks > +100
  coachRecent: 150,   // Coach (Drew): last-2-week pace over +150 with a yellow 6-wk average (≥ +80)
  coachP6:     80,
  rescued:     0.40,  // share of route days rescued: "another bad metric" for Termination Review
  rescuedDG:   0.50,  // rescued on ≥ 50% of route days → Downgrade
  newWeeks:    4,     // first route day within the last 4 weeks = new driver → gets chances (Coach, not RIP)
  lowRoutes:   3,     // fewer than 3 route days in 6 weeks → never Termination Review (data-anomaly guard)
  recentWeeks: 2,     // "recent weeks" for the data-anomaly guard = last 2 weeks; 0 route days → never TR
  improvedLatest: 60, // most recent week pace ≤ +60 = doing better → Monitor if they were flagged before
  reliability: { bad: 0.50 },  // pts / week (above = bad)
  awareness:   { bad: 2 }      // 6-wk total (above = bad)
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

/* Body: { type:'driversAsana', by, rows:[{driverId, driver, station, actions:[..], owner, due_on?, summary}] }
 * One task per DRIVER, listing all of that driver's actions in the title ("Termination Review + Downgrade: Jane D. (DII5)").
 * One task keeps the owner's column short and keeps the driver's whole metric summary together.
 * Creates one task per row in "Cliff's Tasks for People" (by gid), in the owner's section, assigned to the owner's user gid. */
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
      if (!r.owner || !(r.owner in owners)) return { driverId: r.driverId, ok: false, error: 'Pick an owner (Cliff, Gerardo, Orlando, Sam or Drew).' };
      var acts = (r.actions && r.actions.length ? r.actions : (r.action ? [r.action] : [])).filter(function (a) { return DT_ACTIONS.indexOf(a) > -1; });
      if (!acts.length) return { driverId: r.driverId, ok: false, error: 'Pick at least one action.' };
      r.actions = DT_ACTION_ORDER.filter(function (a) { return acts.indexOf(a) > -1; });
      r.action = r.actions.join(' + ');
      var key = dtTaskKey_(r);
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
  var prior = dtPriorListed_();
  var data = dtCompute({
    drivers: vals('Drivers'), routeDays: vals('Route Days'), settings: vals('Settings'), nineDetail: vals('9mo Detail')
  }, { now: new Date(), priorListed: prior.byId });
  data.historyAvailable = prior.available;
  return data;
}

/* Drivers that were on the high-urgency list before: sent to Asana (Driver Tool Log) or on the saved list
 * (Driver Tool!A1) in an EARLIER data window. Used for Monitor. */
function dtPriorListed_() {
  var out = {}, available = false;
  try {
    var ss = SpreadsheetApp.openById(DT_DATA_ID);
    var ss0 = SpreadsheetApp.openById(DT_SCORECARD_ID).getSheetByName('Settings'); var stt = dtSettings_(ss0.getDataRange().getValues()); var cur = dtDay_(stt.windowStart);
    var log = ss.getSheetByName('Driver Tool Log');
    if (log) log.getDataRange().getValues().slice(1).forEach(function (r) {
      if (!r[2]) return;
      available = true;
      var ws = r[9] ? dtDay_(r[9]) : null;
      if (ws === null || ws < cur) out[r[2]] = true;
    });
    var st = dtReadState_(), stw = st.window && st.window.start ? dtDay_(new Date(st.window.start)) : null;
    if (stw === null || stw < cur) Object.keys(st.rows || {}).forEach(function (id) { out[id] = true; });
  } catch (e) {}
  return { byId: out, available: available };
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
  if (D.c['Amazon Status'] === undefined) throw new Error('Drivers tab: "Amazon Status" column not found (needed to leave out drivers who are not on the Associates roster).');
  var RD = dtHeader_(tabs.routeDays);
  var winStart = S.windowStart, latest = S.latest;
  if (!winStart || !latest) throw new Error('Settings tab: window dates not found');
  var ws = dtDay_(winStart), we = dtDay_(latest);

  // Per-driver, per-week aggregates from ALL Route Days rows that count toward Efficiency.
  var wk = {};        // id → { weekDay → {s, n, resc} }
  var allWeeks = {};
  RD.rows.forEach(function (r) {
    var w = dtDay_(r[RD.c['Week Start']]); if (w === null) return;
    allWeeks[w] = true;
    if (r[RD.c['Counts: Efficiency']] !== true) return;
    var id = r[RD.c['Driver ID']]; if (!id) return;
    var a = (wk[id] || (wk[id] = {}));
    var x = a[w] || (a[w] = { s: 0, n: 0, resc: 0 });
    x.s += Number(r[RD.c['Min Over / (Under)']]) || 0; x.n++;
    if (Number(r[RD.c['Planned Min Rescued From Driver']]) > 0) x.resc++;
  });
  var weekList = Object.keys(allWeeks).map(Number).sort(function (a, b) { return a - b; });
  var latestIdx = weekList.indexOf(we);
  var window = weekList.filter(function (w) { return w >= ws && w <= we; });          // 6-wk window
  var recent = window.slice(-R.recentWeeks);                                           // last 2 weeks
  var earlier = window.slice(0, Math.max(0, window.length - R.recentWeeks));           // first 4 weeks
  var lastWk = window.length ? window[window.length - 1] : we;
  function aggOver(id, ws_) {
    var s_ = 0, n = 0, resc = 0;
    ws_.forEach(function (w) { var x = wk[id] && wk[id][w]; if (x) { s_ += x.s; n += x.n; resc += x.resc; } });
    return { pace: n ? s_ / n : null, days: n, resc: n ? resc / n : null };
  }
  function firstWeek(id) {
    var ks = Object.keys(wk[id] || {}).map(Number).sort(function (a, b) { return a - b; });
    return ks.length ? ks[0] : null;
  }
  var prior = opts.priorListed || {};

  DT_NINE_LOADED = !!(tabs.nineDetail && tabs.nineDetail.length > 1);
  var nine = dtNineDetail_(tabs.nineDetail, ws, we);

  var out = [], excluded = {};
  D.rows.forEach(function (r) {
    var inRank = r[D.c['In Rankings']];
    if (!(inRank === true || String(inRank).toUpperCase() === 'TRUE')) return;
    // Roster check: only drivers whose Amazon Associates status is "Active". "Not in Associates" / "Inactive" = left BRDZ.
    var roster = String(r[D.c['Amazon Status']] || '').trim().toLowerCase();
    if (roster !== 'active') { excluded[roster || 'blank'] = (excluded[roster || 'blank'] || 0) + 1; return; }
    var id = r[D.c['Driver ID']];
    var A6 = aggOver(id, window), A2 = aggOver(id, recent), AE = aggOver(id, earlier), A1 = aggOver(id, [lastWk]);
    var pace = dtNum_(r[D.c['Efficiency']]);
    if (pace === null) pace = A6.pace;
    var weeksOver = window.filter(function (w) { var x = wk[id] && wk[id][w]; return x && x.n && x.s / x.n > R.pace.yellow; }).length;
    var fw = firstWeek(id);
    var tenure = fw === null ? null : Math.round((we - fw) / 7) + 1;     // weeks since first route day in the data
    var d = {
      driverId: id,
      driver: r[D.c['Driver']],
      station: r[D.c['Station']] || '',
      routeDays: A6.days,
      pace: pace === null ? null : Math.round(pace * 10) / 10,
      recentPace: A2.pace === null ? null : Math.round(A2.pace * 10) / 10,
      recentDays: A2.days,
      latestPace: A1.pace === null ? null : Math.round(A1.pace * 10) / 10,
      earlierPace: AE.pace === null ? null : Math.round(AE.pace * 10) / 10,
      weeksOver100: weeksOver,
      weeksWorked: window.filter(function (w) { return wk[id] && wk[id][w] && wk[id][w].n; }).length,
      tenureWeeks: tenure,
      tenureCapped: fw !== null && fw === weekList[0],     // first seen in the first week of data → tenure is a minimum
      rescuedPct: A6.resc,
      overPaidPct: dtNum_(r[D.c['Over Block %']]),
      nineRating: r[D.c['9mo Ranking']] || '',
      nineScore: dtNum_(r[D.c['9mo Score']]),
      reliability: dtNum_(r[D.c['Reliability']]) || 0,
      awareness: dtNum_(r[D.c['Awareness']]) || 0,
      safetyQuality: dtNum_(r[D.c['Safety & Quality']])
    };
    // "On the list recently" (for Monitor): the tool's own history; before it exists, the earlier weeks of this window.
    d.listedBefore = (id in prior);
    d.listedBeforeSource = d.listedBefore ? 'tool history' : (d.earlierPace !== null && d.earlierPace > R.recentRed ? 'earlier weeks of this window' : '');
    d.nineDriver = dtNineSentence_(d, nine[id]);
    dtClassify(d, R);
    out.push(d);
  });

  out.sort(function (x, y) { return y.severity - x.severity || (y.pace || 0) - (x.pace || 0); });
  var counts = {}, listed = {};
  out.forEach(function (d) {
    counts[d.station] = counts[d.station] || {}; DT_ACTIONS.forEach(function (k) { counts[d.station][k] = counts[d.station][k] || 0; });
    d.suggested.forEach(function (t) { counts[d.station][t]++; });
    if (d.suggested.length) listed[d.station] = (listed[d.station] || 0) + 1;
  });
  return {
    window: { start: dtIso_(winStart), end: dtIso_(new Date(dtDate_(latest).getTime() + 6 * 864e5)) },
    rules: R, actions: DT_ACTIONS, owners: Object.keys(DT_OWNERS),
    drivers: out, counts: counts, listed: listed,
    excludedNotOnRoster: excluded,
    nineDetailLoaded: !!(tabs.nineDetail && tabs.nineDetail.length > 1),
    generatedAt: (opts.now || new Date()).toISOString()
  };
}

/* The tiering rules. Mutates d: paceTier, flags[], suggested, severity, reasons[] */
/* The high-urgency rules (v3). Mutates d: paceTier, suggested[] (several actions allowed), notes[],
 * defaultOwner, reasons[], severity, summary.
 *   Termination Review  – actively bad enough that it may not be worth keeping them
 *   Required Improvement Plan – paper trail / last-warning step before a termination
 *   Coach               – really bad in one or more metrics but not ready for termination (often new / not lately)
 *   Downgrade           – slipping in one category; can overlap with RIP and Termination Review
 *   Monitor             – was bad before / on the list before, doing better lately                         */
function dtClassify(d, R) {
  var g = function (v, t) { return v !== null && v !== undefined && v > t; };
  var p6 = d.pace, p2 = d.recentPace, p1 = d.latestPace, pe = d.earlierPace;
  var resc = d.rescuedPct || 0;
  d.paceTier = p6 === null || p6 === undefined ? 'none' : p6 <= R.pace.blue ? 'blue' : p6 <= R.pace.green ? 'green' : p6 <= R.pace.yellow ? 'yellow' : 'red';
  var isNew = d.tenureWeeks !== null && d.tenureWeeks !== undefined && d.tenureWeeks <= R.newWeeks;
  var red6 = g(p6, R.pace.yellow), recRed = g(p2, R.recentRed);
  var nineLow = d.nineRating === 'Low';
  var conduct = (d.reliability || 0) > R.reliability.bad || (d.awareness || 0) > R.awareness.bad;
  var other = resc >= R.rescued || nineLow || conduct;
  // Data-anomaly guard: too few routes to trust the numbers → never Termination Review
  var low = (d.routeDays || 0) < R.lowRoutes || (d.recentDays || 0) === 0;
  d.flags = [];

  var trRaw = g(p6, R.trPace) || (red6 && recRed && !isNew && other);
  var tr = trRaw && !low;
  // Low-route drivers: never Termination Review or Required Improvement Plan; Coach at most, with the note
  var rip = !tr && !low && ((red6 && recRed && !isNew) || (red6 && recRed && isNew && other));
  var coach = !tr && !rip && (red6 || trRaw || (g(p2, R.coachRecent) && g(p6, R.coachP6)) || (nineLow && (g(p6, R.pace.green) || conduct || resc >= R.rescued)));
  var core = tr || rip || coach;
  var improving = p1 !== null && p1 !== undefined && p1 <= R.improvedLatest;
  var prior = !!d.listedBefore || g(pe, R.pace.yellow) || red6;
  var mon = prior && improving && !rip && !tr;
  var dg = (core || mon) && ((recRed && g(p6, R.pace.green)) || resc >= R.rescuedDG || nineLow);

  var tags = [];
  if (mon) tags.push('Monitor');
  if (dg) tags.push('Downgrade');
  if (coach) tags.push('Coach');
  if (rip) tags.push('Required Improvement Plan');
  if (tr) tags.push('Termination Review');

  var notes = [];
  if ((trRaw || (red6 && recRed)) && low && tags.length) d.flags.push('Held at Coach: low route count, check data before escalating');
  if (low && tags.length && !d.flags.some(function (f) { return /Held at Coach/.test(f); })) notes.push('low route count, check data (' + (d.routeDays || 0) + ' route days in 6 wk, ' + (d.recentDays || 0) + ' in last ' + R.recentWeeks + ')');

  var m = function (v) { return v === null || v === undefined ? '—' : (v > 0 ? '+' : '') + Math.round(v); };
  var reasons = [];
  if (tags.length || red6 || recRed || nineLow || conduct || resc >= R.rescued) {
    if (p6 !== null && p6 !== undefined) reasons.push('6-wk pace ' + m(p6));
    if (p2 !== null && p2 !== undefined) reasons.push('last ' + R.recentWeeks + ' wk ' + m(p2));
    if (p1 !== null && p1 !== undefined) reasons.push('latest wk ' + m(p1));
    if (resc >= R.rescued) reasons.push('rescued ' + Math.round(resc * 100) + '% of days');
    if (nineLow || d.nineRating === 'Normal 2') reasons.push('9mo ' + d.nineRating);
    if ((d.reliability || 0) > R.reliability.bad) reasons.push('reliability ' + d.reliability.toFixed(2) + ' pts/wk');
    if ((d.awareness || 0) > R.awareness.bad) reasons.push('awareness ' + d.awareness + ' pts');
    if (isNew) reasons.push('new driver (' + d.tenureWeeks + ' wk)');
  }
  if (tr && g(p6, R.trPace)) d.flags.push('6-wk pace over +' + R.trPace);

  d.suggested = tags;
  d.notes = notes;
  d.reasons = reasons;
  d.defaultOwner = (coach || mon) && !tr && !rip ? 'Drew' : '';
  var rank = -1; DT_ACTION_ORDER.forEach(function (t, i) { if (tags.indexOf(t) > -1 && rank < 0) rank = DT_ACTION_ORDER.length - i; });
  d.severity = (rank + 1) * 1000 + Math.max(0, Math.min(999, Math.round(p6 || 0) + 300));
  d.summary = dtSummary_(d);
  return d;
}

function dtSummary_(d) {
  function m2(v) { return v === null || v === undefined ? '—' : (v > 0 ? '+' : '') + v; }
  function pct(x) { return x === null || x === undefined ? '—' : Math.round(x * 100) + '%'; }
  return [
    'Station: ' + d.station + ' · Route days (6 wk): ' + d.routeDays,
    'Pace (6-wk avg, min over plan+60): ' + (d.pace === null ? '—' : (d.pace > 0 ? '+' : '') + d.pace) + ' [' + d.paceTier + ']' +
      ' · last 2 wk: ' + m2(d.recentPace) + ' · latest wk: ' + m2(d.latestPace),
    'Weeks over +100 (of last 6): ' + d.weeksOver100 + ' of ' + d.weeksWorked,
    'Rescued: ' + pct(d.rescuedPct) + ' of route days · Over paid hours: ' + pct(d.overPaidPct) + ' of days',
    '9mo 6-wk rating: ' + (d.nineRating || 'none') + (d.nineScore !== null ? ' (' + d.nineScore + ')' : '') + (d.nineDriver ? ' — ' + d.nineDriver : ''),
    'Reliability: ' + d.reliability.toFixed(2) + ' pts/wk · Awareness: ' + d.awareness + ' pts (6 wk)',
    'Suggested: ' + (d.suggested.length ? d.suggested.join(' + ') : 'OK') + (d.reasons.length ? ' — ' + d.reasons.join('; ') : '') +
      (d.notes.length ? '\nNote: ' + d.notes.join('; ') : '')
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
var DT_NINE_LOADED = false;
function tabs9Loaded_() { return DT_NINE_LOADED; }
function dtNineSentence_(d, n) {
  // v3: explain the 9mo whenever it's below Normal 1, or the driver is on the list with a Normal 2
  var below = d.nineRating === 'Low' || d.nineRating === 'Normal 2' || d.nineRating === 'Normal 3';
  if (!below) return '';
  if (d.nineRating === 'Normal 3' && !(d.suggested && d.suggested.length)) return '';
  if (!n) return tabs9Loaded_ ? 'No 9mo detail rows for this driver in this window.' : '9mo detail not loaded yet (add the "9mo Detail" tab).';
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
  var sh = dtSheet_('Driver Tool Log', ['When', 'Key', 'Driver ID', 'Station', 'Action', 'Owner', 'Asana URL', 'By', 'Section', 'Window start']);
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
  });
  return out;
}

/* Node test export (ignored by Apps Script) */
if (typeof module !== 'undefined') module.exports = { dtCompute: dtCompute, dtClassify: dtClassify, DT_RULES: DT_RULES, DT_ACTIONS: DT_ACTIONS, DT_ACTION_ORDER: DT_ACTION_ORDER, DT_OWNERS: DT_OWNERS, dtResolveSection_: dtResolveSection_, driverToolAsanaPost_: driverToolAsanaPost_, DT_OWNER_SECTIONS: DT_OWNER_SECTIONS, DT_ASANA_PROJECT_DEFAULT: DT_ASANA_PROJECT_DEFAULT };
