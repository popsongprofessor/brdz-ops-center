/* GENERATED from shared/pave-core.js by build.mjs. Do not edit here: edit the shared file and rebuild. */
/* =====================================================================
 * PaveCore v1.0.0: shared logic for Fleet → PAVE Damage (Amazon-owned)
 *
 * ONE source file, used in four places (do not edit the copies; edit this file and run `node build.mjs`):
 *   - the Squarespace Code Block (inlined between the PAVECORE markers)
 *   - the Apps Script project as PaveCore.gs (CSV parsing / validation for imports, incl. the Drive-folder import)
 *   - the box helper box/pave-import.mjs (PDF parsing from `pdftotext -bbox` words)
 *   - the unit tests
 * Plain ES5-style JavaScript, no dependencies, no I/O.
 *
 * Rules implemented (Amazon SOPs, as summarised by Clifford's reading, Dec 2026):
 *   Source A = Amazon Roadworthy and Wear & Tear Guidelines (updated 02/20/26)
 *   Source B = Wear and Tear Guidelines Enforcement (10/1/2026)
 *   - Fleet Condition Score (FCS) = sum of individual damage scores; lower is better (B p2).
 *   - Grade bands: 5 Great 1-3 (0 = no damage), 4 Good 4-9, 3 Fair 10-17, 2 Poor 18-27, 1 Very Poor 28-50, 0 Very Poor 51+ (B p2).
 *   - Compliant = Fair (3) or better = FCS <= 17 AND no priority damage (A p1, B p2).
 *   - Priority ("automatic Poor") damages force grade 2 whatever the FCS (A p2, B p2).
 *   - "Included" damages are on the same component and are not counted twice (B p3).
 *   - Repair order: all priority damages first, then the rest until FCS <= 17 (B p2).
 *   - Fleet: 70% of the deployed branded fleet at Fair or better on the latest PAVE per vehicle; interim target 90%;
 *     SOP says new deployments don't count, but Clifford (12/10/2026): a van deployed in the last 30 days still counts
 *     toward the 70% whenever it has a Completed PAVE. Only vans with no PAVE stay out (see compliance).
 * ===================================================================== */
var PaveCore = (function () {
  'use strict';
  var VERSION = '1.0.0';
  var FAIR_MAX = 17;
  var BANDS = [
    { grade: 5, name: 'Great', min: 0, max: 3 },
    { grade: 4, name: 'Good', min: 4, max: 9 },
    { grade: 3, name: 'Fair', min: 10, max: 17 },
    { grade: 2, name: 'Poor', min: 18, max: 27 },
    { grade: 1, name: 'Very Poor', min: 28, max: 50 },
    { grade: 0, name: 'Very Poor', min: 51, max: Infinity }
  ];
  var BUCKETS = ['Repair immediately', 'Repair later', 'Repair never'];

  /* ---------------- grading ---------------- */
  function gradeFromFcs(fcs) {
    var f = Number(fcs);
    if (!isFinite(f) || f < 0) return null;
    for (var i = 0; i < BANDS.length; i++) if (f <= BANDS[i].max) return BANDS[i].grade;
    return 0;
  }
  /** Grade under the SOP: the FCS band, capped at 2 (Poor) when any priority damage is present. */
  function grade(fcs, priority) {
    var g = gradeFromFcs(fcs);
    if (g === null) return null;
    return priority ? Math.min(g, 2) : g;
  }
  function gradeName(g) {
    for (var i = 0; i < BANDS.length; i++) if (BANDS[i].grade === g) return BANDS[i].name;
    return '';
  }
  function isFair(g) { return g !== null && g !== undefined && g !== '' && Number(g) >= 3; }

  /* ---------------- small utils ---------------- */
  function str(v) { return v === null || v === undefined ? '' : String(v); }
  function trim(v) { return str(v).replace(/^\s+|\s+$/g, ''); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function num(v) { if (v === null || v === undefined || v === '') return null; var n = Number(String(v).replace(/[$,\s]/g, '')); return isFinite(n) ? n : null; }
  function normVin(v) { return trim(v).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function ceilPct(n, pct) { return Math.ceil(n * pct / 100 - 1e-9); }   // avoids 10*0.7 = 7.0000000001 -> 8

  /* ---------------- CSV ---------------- */
  /** RFC 4180-ish CSV parser: quotes, doubled quotes, CRLF, BOM. Returns an array of string arrays. */
  function parseCsv(text) {
    var s = str(text).replace(/^\uFEFF/, ''), rows = [], row = [], cell = '', i = 0, q = false;
    while (i < s.length) {
      var c = s.charAt(i);
      if (q) {
        if (c === '"') { if (s.charAt(i + 1) === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
        cell += c; i++; continue;
      }
      if (c === '"') { q = true; i++; continue; }
      if (c === ',') { row.push(cell); cell = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
      cell += c; i++;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || trim(r[0]) !== ''; });
  }
  function headerKey(h) { return trim(h).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  /** Array of objects keyed by the normalised header (lowercase, letters and digits only). */
  function csvObjects(text) {
    var rows = parseCsv(text); if (!rows.length) return { headers: [], rows: [] };
    var hs = rows[0].map(headerKey), out = [];
    for (var r = 1; r < rows.length; r++) { var o = {}; for (var c = 0; c < hs.length; c++) o[hs[c]] = trim(rows[r][c]); out.push(o); }
    return { headers: hs, rows: out };
  }

  /* ---------------- PAVE fleet-dashboard "Export CSV" ---------------- */
  var PAVE_CSV_REQUIRED = ['vin', 'status', 'sessionkey', 'createdat'];
  /** "07/12/2026, 15:32:45" (DD/MM/YYYY, as the PAVE fleet dashboard exports it) -> "2026-12-07T15:32:45".
   *  The export carries no time zone; the value is kept as the dashboard printed it. */
  function parsePaveDate(s) {
    var m = trim(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!m) { var iso = trim(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/); return iso ? iso[1] + '-' + iso[2] + '-' + iso[3] + 'T' + (iso[4] || '00') + ':' + (iso[5] || '00') + ':' + (iso[6] || '00') : ''; }
    var d = +m[1], mo = +m[2];
    if (d < 1 || d > 31 || mo < 1 || mo > 12) return '';
    return m[3] + '-' + pad2(mo) + '-' + pad2(d) + 'T' + pad2(+(m[4] || 0)) + ':' + (m[5] || '00') + ':' + (m[6] || '00');
  }
  /** "2-Poor" -> 2 ; "" -> null */
  function parseGradeCell(s) { var m = trim(s).match(/^([0-5])/); return m ? +m[1] : null; }
  function yesNo(s) { return /^(y|yes|true|1)$/i.test(trim(s)); }
  /** Parses the PAVE Export CSV. Returns {sessions[], warnings[], isPave}. Rows without a Session Key are dropped. */
  function parsePaveCsv(text) {
    var t = csvObjects(text), warnings = [], sessions = [];
    var missing = PAVE_CSV_REQUIRED.filter(function (h) { return t.headers.indexOf(h) < 0; });
    if (missing.length) return { sessions: [], warnings: ['Not a PAVE export: missing column(s) ' + missing.join(', ')], isPave: false };
    t.rows.forEach(function (r, i) {
      var key = trim(r.sessionkey).toUpperCase();
      if (!/^[A-Z0-9]{2,8}-[A-Z0-9]{6,16}$/.test(key)) { warnings.push('Row ' + (i + 2) + ': no valid Session Key, skipped'); return; }
      var created = parsePaveDate(r.createdat);
      if (!created) warnings.push('Row ' + (i + 2) + ' (' + key + '): unreadable Created At "' + r.createdat + '"');
      sessions.push({
        sessionKey: key, vin: normVin(r.vin), plate: trim(r.licenseplate), ymm: trim(r.ymm), status: trim(r.status) || 'Unknown',
        csvGrade: parseGradeCell(r.fleetconditiongrade), csvGradeText: trim(r.fleetconditiongrade), station: trim(r.station).toUpperCase(),
        csvFcs: num(r.fleetconditionscore), hasNewDamage: yesNo(r.hasnewdamage), groundingRisk: yesNo(r.groundingrisk), createdAt: created
      });
    });
    return { sessions: sessions, warnings: warnings, isPave: true };
  }

  /* ---------------- Cortex fleet dashboard Vehicles export ---------------- */
  /** rows = array of objects keyed by normalised header (csvObjects().rows, or the same built from an xlsx sheet). */
  function parseFleetRows(rows) {
    var out = [], warnings = [];
    (rows || []).forEach(function (r, i) {
      var vin = normVin(r.vin); if (!vin) { warnings.push('Fleet row ' + (i + 2) + ': no VIN, skipped'); return; }
      out.push({
        vin: vin, station: trim(r.stationcode || r.station).toUpperCase(), name: trim(r.vehiclename), plate: trim(r.licenseplatenumber || r.licenseplate),
        make: trim(r.make), model: trim(r.model), year: num(r.year), ownershipType: trim(r.ownershiptype).toUpperCase(), type: trim(r.type),
        serviceType: trim(r.servicetype), startDate: trim(r.ownershipstartdate).slice(0, 10), status: trim(r.status), operationalStatus: trim(r.operationalstatus)
      });
    });
    return { vans: out, warnings: warnings };
  }
  function isFleetCsv(headers) { return headers.indexOf('vin') >= 0 && headers.indexOf('ownershiptype') >= 0; }
  /** Short vehicle type label for grouping, e.g. "Rivian EDV 700", "Ford Transit", "Ford Transit CDV". */
  function vehicleType(v) {
    var t = trim((v.make || '') + ' ' + (v.model || ''));
    if (/custom delivery van/i.test(v.serviceType || '')) t += ' CDV';
    return t || 'Unknown';
  }

  /* ---------------- quarters ---------------- */
  function quarterOf(iso) { var m = str(iso).match(/^(\d{4})-(\d{2})/); return m ? m[1] + '-Q' + (Math.floor((+m[2] - 1) / 3) + 1) : ''; }
  function quarterLabel(q) { var m = str(q).match(/^(\d{4})-Q(\d)$/); return m ? 'Q' + m[2] + ' ' + m[1] : q; }
  function prevQuarter(q) { var m = str(q).match(/^(\d{4})-Q(\d)$/); if (!m) return ''; var y = +m[1], n = +m[2] - 1; if (n < 1) { n = 4; y--; } return y + '-Q' + n; }

  /* ---------------- components, groups, typical costs ---------------- */
  // Cost group per component (for the typical-cost table only; PAVE sets the points). Editable via opts.groupRules.
  var DEFAULT_GROUP_RULES = [
    ['Glass', 'windshield|windscreen|window|glass'],
    ['Wheel/tire', 'wheel|tire|tyre|rim|hubcap'],
    ['Part/trim', 'light|lamp|taillight|headlight|taillamp|headlamp|sidelight|molding|moulding|trim|cladding|mirror|handle|emblem|badge|grille|grill|wiper|step|cap|antenna|reflector|camera|sensor|mud ?flap|garnish|license plate|plate bracket|horn|seal|weatherstrip']
  ];
  var GROUPS = ['Body', 'Part/trim', 'Glass', 'Wheel/tire'];
  var METHODS = ['Replace', 'Repair & Refinish', 'Repair', 'Other'];
  // STARTING VALUES ONLY (PAVE gives no dollar estimates). Edited in the dashboard and stored on the PaveCosts tab.
  var DEFAULT_COSTS = {
    'Body|Replace': 900, 'Body|Repair & Refinish': 450, 'Body|Repair': 300, 'Body|Other': 400,
    'Part/trim|Replace': 150, 'Part/trim|Repair & Refinish': 90, 'Part/trim|Repair': 60, 'Part/trim|Other': 100,
    'Glass|Replace': 450, 'Glass|Repair & Refinish': 150, 'Glass|Repair': 120, 'Glass|Other': 200,
    'Wheel/tire|Replace': 250, 'Wheel/tire|Repair & Refinish': 120, 'Wheel/tire|Repair': 80, 'Wheel/tire|Other': 150
  };
  function componentGroup(component, rules) {
    var c = str(component), rs = rules || DEFAULT_GROUP_RULES;
    for (var i = 0; i < rs.length; i++) if (new RegExp('\\b(' + rs[i][1] + ')', 'i').test(c)) return rs[i][0];
    return 'Body';
  }
  function normMethod(m) {
    var s = trim(m).toLowerCase().replace(/\s+/g, ' ');
    if (!s) return 'Other';
    if (/replace/.test(s)) return 'Replace';
    if (/refinish/.test(s)) return 'Repair & Refinish';
    if (/repair/.test(s)) return 'Repair';
    return 'Other';
  }
  var METHOD_RANK = { 'Replace': 3, 'Repair & Refinish': 2, 'Repair': 1, 'Other': 0 };
  function typicalCost(group, method, table) {
    var t = table || DEFAULT_COSTS, k = group + '|' + method;
    if (t[k] !== undefined && t[k] !== null && t[k] !== '') return Number(t[k]);
    if (DEFAULT_COSTS[k] !== undefined) return DEFAULT_COSTS[k];
    return DEFAULT_COSTS[group + '|Other'] || 0;
  }
  function componentKey(c) { return trim(c).toLowerCase().replace(/\s+/g, ' '); }
  /** Which SOP priority type a damage looks like (display only; the PDF's own "Priority Damages" mark decides). */
  function priorityType(d) {
    var c = str(d.component), t = str(d.damageType) + ' ' + str(d.severity);
    if (/hole|puncture/i.test(t)) return 'Hole through body';
    if (/bumper/i.test(c) && /missing|crack|break|dent/i.test(t)) return 'Bumper cover missing, cracked or dented';
    if (/missing/i.test(t) && /trim|molding|moulding|cladding/i.test(c)) return 'Missing trim, molding or cladding';
    if (/dent/i.test(t) && /> ?20|severe/i.test(t)) return 'Major dent over 20 in';
    if (/missing/i.test(t)) return 'Missing trim, molding or cladding';
    return 'Priority damage';
  }

  /** Group a parsed report's damages into repair units (one per component: fixing the component removes every damage on it,
   *  scored or "Included"). opts: {costs, overrides:{componentKey: dollars}, groupRules}. */
  function repairUnits(report, opts) {
    opts = opts || {};
    var map = {}, order = [];
    ((report && report.damages) || []).forEach(function (d) {
      var k = componentKey(d.component) || ('damage ' + d.id);
      if (!map[k]) { map[k] = { key: k, component: trim(d.component) || ('Damage ' + d.id), damages: [], points: 0, priority: false, isNew: false, method: 'Other' }; order.push(k); }
      var u = map[k], m = normMethod(d.method);
      u.damages.push(d);
      if (!d.included && d.score !== null && d.score !== undefined) u.points += Number(d.score) || 0;
      if (d.priority) u.priority = true;
      if (d.isNew) u.isNew = true;
      if (METHOD_RANK[m] > METHOD_RANK[u.method]) u.method = m;
    });
    var overrides = opts.overrides || {};
    return order.map(function (k) {
      var u = map[k];
      u.group = componentGroup(u.component, opts.groupRules);
      u.typicalCost = typicalCost(u.group, u.method, opts.costs);
      var ov = num(overrides[k]);
      u.override = ov;
      u.cost = ov !== null ? ov : u.typicalCost;
      u.priorityTypes = u.damages.filter(function (d) { return d.priority; }).map(priorityType).filter(function (x, i, a) { return a.indexOf(x) === i; });
      return u;
    });
  }
  /** FCS from a report: sum of scored (non-"Included") damages. Falls back to the printed total if no rows. */
  function reportFcs(report) {
    if (!report) return null;
    var ds = report.damages || [];
    if (!ds.length) return report.fcsTotal !== undefined ? report.fcsTotal : null;
    return ds.reduce(function (s, d) { return s + (!d.included && d.score !== null && d.score !== undefined ? Number(d.score) || 0 : 0); }, 0);
  }
  function reportPriority(report) {
    if (!report) return false;
    return !!report.priorityDetected || (report.damages || []).some(function (d) { return d.priority; });
  }

  /** Cheapest path to Fair: every priority unit is required; then the remaining units with the lowest cost per FCS point
   *  (ties: lower cost, then more points) until FCS <= 17. Units with 0 points are never added for points. */
  function cheapestPath(units, fairMax) {
    var max = fairMax === undefined ? FAIR_MAX : fairMax;
    var before = units.reduce(function (s, u) { return s + u.points; }, 0);
    var pri = units.some(function (u) { return u.priority; });
    var fix = [], pts = before, cost = 0;
    units.forEach(function (u, i) { if (u.priority) { fix.push(i); pts -= u.points; cost += u.cost; } });
    var rest = units.map(function (u, i) { return i; }).filter(function (i) { return !units[i].priority && units[i].points > 0; });
    rest.sort(function (a, b) {
      var A = units[a], B = units[b], ra = A.cost / A.points, rb = B.cost / B.points;
      return ra - rb || A.cost - B.cost || B.points - A.points || a - b;
    });
    while (pts > max && rest.length) { var i = rest.shift(); fix.push(i); pts -= units[i].points; cost += units[i].cost; }
    return {
      fix: fix, fixKeys: fix.map(function (i) { return units[i].key; }), cost: cost,
      fcsBefore: before, fcsAfter: pts, priorityBefore: pri,
      gradeBefore: grade(before, pri), gradeAfter: grade(pts, false), reachesFair: pts <= max, needed: grade(before, pri) < 3
    };
  }

  /* ---------------- per-van evaluation ---------------- */
  function sortByCreatedDesc(a, b) { return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : (a.sessionKey < b.sessionKey ? 1 : -1); }
  /** Score a session: parsed report wins; otherwise the CSV values. Returns {fcs, priority, grade, source, official, warnings}. */
  function scoreSession(s, report) {
    var w = [];
    if (report) {
      var fcs = reportFcs(report), pri = reportPriority(report), g = grade(fcs, pri);
      if (report.fcsTotal !== null && report.fcsTotal !== undefined && report.fcsTotal !== fcs) w.push('Report prints FCS ' + report.fcsTotal + ' but its damage rows add up to ' + fcs + '.');
      if (s && s.csvFcs !== null && s.csvFcs !== undefined && s.csvFcs !== fcs) w.push('PAVE export says FCS ' + s.csvFcs + ', report rows add up to ' + fcs + '.');
      var off = report.grade !== null && report.grade !== undefined ? report.grade : (s ? s.csvGrade : null);
      if (off !== null && off !== undefined && off !== g) w.push('PAVE grade ' + off + ' differs from the SOP calculation (' + g + '). PAVE\'s grade is shown.');
      return { fcs: fcs, priority: pri, grade: off !== null && off !== undefined ? off : g, calcGrade: g, source: 'report', warnings: w };
    }
    if (!s) return { fcs: null, priority: false, grade: null, calcGrade: null, source: 'none', warnings: w };
    var band = gradeFromFcs(s.csvFcs);
    var inferredPri = s.csvGrade !== null && band !== null && s.csvGrade <= 2 && band > 2;   // e.g. FCS 15 (Fair band) but graded Poor
    var g2 = s.csvGrade !== null ? s.csvGrade : band;
    return { fcs: s.csvFcs, priority: inferredPri, grade: g2, calcGrade: grade(s.csvFcs, inferredPri), source: 'export', warnings: w };
  }
  /** vans: fleet rows already filtered to the ownership types/station wanted.
   *  ctx: {sessions[], reports{key:report}, triage{vin:{...}}, costs, groupRules, today:'YYYY-MM-DD', newDeployDays, newKeys{key:true}}
   *  Returns one evaluated object per van. */
  function evaluateFleet(vans, ctx) {
    var byVin = {};
    (ctx.sessions || []).forEach(function (s) { if (s.status === 'Completed' && s.vin) (byVin[s.vin] = byVin[s.vin] || []).push(s); });
    Object.keys(byVin).forEach(function (k) { byVin[k].sort(sortByCreatedDesc); });
    var reports = ctx.reports || {}, triage = ctx.triage || {}, newKeys = ctx.newKeys || {};
    var today = ctx.today || '', days = ctx.newDeployDays === undefined ? 30 : ctx.newDeployDays;
    return vans.map(function (v) {
      var list = byVin[v.vin] || [], latest = list[0] || null, prev = list[1] || null;
      var rep = latest ? reports[latest.sessionKey] || null : null;
      var sc = scoreSession(latest, rep);
      var prevSc = prev ? scoreSession(prev, reports[prev.sessionKey] || null) : null;
      var t = triage[v.vin] || {};
      var units = rep ? repairUnits(rep, { costs: ctx.costs, overrides: t.overrides || {}, groupRules: ctx.groupRules }) : [];
      var plan = rep ? cheapestPath(units) : null;
      if (plan && t.quote !== null && t.quote !== undefined && t.quote !== '' && num(t.quote) !== null) plan.quote = num(t.quote);
      var planCost = plan ? (plan.quote !== undefined ? plan.quote : plan.cost) : null;
      var newDeploy = !!(v.startDate && today && days > 0 && daysBetween(v.startDate, today) < days);
      return {
        van: v, vin: v.vin, type: vehicleType(v), latest: latest, previous: prev, sessions: list, report: rep,
        fcs: sc.fcs, priority: sc.priority, grade: sc.grade, calcGrade: sc.calcGrade, source: sc.source, warnings: sc.warnings,
        prevFcs: prevSc ? prevSc.fcs : null, prevGrade: prevSc ? prevSc.grade : null,
        units: units, plan: plan, planCost: planCost, triage: t, bucket: t.bucket || '',
        isNew: !!(latest && newKeys[latest.sessionKey]), newDeployment: newDeploy, hasPave: !!latest,
        fair: isFair(sc.grade), below3: sc.grade !== null && sc.grade < 3,
        modelYear: v.year, selectable: !(v.year && v.year < 2020)
      };
    });
  }
  function daysBetween(a, b) {
    var pa = str(a).match(/^(\d{4})-(\d{2})-(\d{2})/), pb = str(b).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!pa || !pb) return Infinity;
    return Math.round((Date.UTC(+pb[1], +pb[2] - 1, +pb[3]) - Date.UTC(+pa[1], +pa[2] - 1, +pa[3])) / 86400000);
  }
  /** Ranking: new PAVEs since the last import first, then vans below 3 by cheapest path cost (unknown cost last),
   *  then the rest by grade (worst first) and FCS (highest first). */
  function rank(evals, mode) {
    var a = evals.slice();
    a.sort(function (x, y) {
      if (mode !== 'nopin' && x.isNew !== y.isNew) return x.isNew ? -1 : 1;
      if (x.below3 !== y.below3) return x.below3 ? -1 : 1;
      if (x.below3) {
        var cx = x.planCost === null ? Infinity : x.planCost, cy = y.planCost === null ? Infinity : y.planCost;
        if (cx !== cy) return cx - cy;
      }
      var gx = x.grade === null ? 99 : x.grade, gy = y.grade === null ? 99 : y.grade;
      if (gx !== gy) return gx - gy;
      return (y.fcs || 0) - (x.fcs || 0) || (x.vin < y.vin ? -1 : 1);
    });
    return a;
  }

  /* ---------------- fleet compliance ---------------- */
  /** opts: {t70:70, t90:90, noPave:'exclude'|'notFair'}. "Repair never" vans stay in the count (Clifford).
   *  Recently deployed vans count like any other (Clifford, 12/10/2026): a van deployed in the last 30 days is counted
   *  whenever it has a Completed PAVE. Only vans with no PAVE stay out (unless noPave = 'notFair'). */
  function compliance(evals, opts) {
    opts = opts || {};
    var t70 = opts.t70 || 70, t90 = opts.t90 || 90, noPave = opts.noPave || 'exclude';
    var counted = evals.filter(function (e) { return e.hasPave || noPave === 'notFair'; });
    var fair = counted.filter(function (e) { return e.fair; }).length, n = counted.length;
    var n70 = ceilPct(n, t70), n90 = ceilPct(n, t90);
    var need70 = Math.max(0, n70 - fair), need90 = Math.max(0, n90 - fair);
    // Cheapest vans to lift: below 3, report loaded, a plan that reaches Fair, not "Repair never".
    var candidates = counted.filter(function (e) { return e.below3 && e.plan && e.plan.reachesFair && e.bucket !== 'Repair never'; })
      .sort(function (a, b) { return a.planCost - b.planCost || (a.vin < b.vin ? -1 : 1); });
    function pick(k) { var c = candidates.slice(0, k); return { vans: c, cost: c.reduce(function (s, e) { return s + e.planCost; }, 0), short: Math.max(0, k - c.length) }; }
    return {
      counted: n, fair: fair, pct: n ? fair / n * 100 : 0, t70: t70, t90: t90, n70: n70, n90: n90, need70: need70, need90: need90,
      to70: pick(need70), to90: pick(need90),
      newDeployCounted: counted.filter(function (e) { return e.newDeployment && e.hasPave; }).length,
      noPave: evals.filter(function (e) { return !e.hasPave; }).length,
      noPaveRule: noPave
    };
  }

  /* ---------------- quarter comparison ---------------- */
  /** For each quarter with Completed sessions on these VINs: the latest session per VIN inside that quarter. */
  function quarterStats(vins, sessions, reports) {
    var want = {}; vins.forEach(function (v) { want[v] = true; });
    var byQ = {};
    (sessions || []).forEach(function (s) {
      if (s.status !== 'Completed' || !want[s.vin]) return;
      var q = quarterOf(s.createdAt); if (!q) return;
      var m = byQ[q] = byQ[q] || {};
      if (!m[s.vin] || sortByCreatedDesc(s, m[s.vin]) < 0) m[s.vin] = s;
    });
    return Object.keys(byQ).sort().reverse().map(function (q) {
      var list = Object.keys(byQ[q]).map(function (v) { var s = byQ[q][v]; return scoreSession(s, (reports || {})[s.sessionKey] || null); });
      var n = list.length, fair = list.filter(function (x) { return isFair(x.grade); }).length;
      var fcsList = list.filter(function (x) { return x.fcs !== null; });
      return {
        quarter: q, label: quarterLabel(q), inspected: n, fair: fair, pctFair: n ? fair / n * 100 : 0,
        below3: list.filter(function (x) { return x.grade !== null && x.grade < 3; }).length,
        priority: list.filter(function (x) { return x.priority; }).length,
        avgFcs: fcsList.length ? fcsList.reduce(function (s, x) { return s + x.fcs; }, 0) / fcsList.length : null
      };
    });
  }

  /* ---------------- damage-type grouping ---------------- */
  function damageCategory(d) {
    var t = str(d.damageType);
    if (/hole|puncture/i.test(t)) return 'Hole';
    if (/missing/i.test(t)) return 'Missing part';
    if (/dent/i.test(t)) return 'Dent';
    if (/scratch|scrape|scuff|chip|paint/i.test(t)) return 'Scratch / scrape / paint';
    if (/break|broken|crack|shatter/i.test(t)) return 'Broken / cracked';
    return 'Other';
  }

  /* ---------------- PDF condition report parser ----------------
   * Input: words = [{p: pageIndex (0-based), x: left, y: top (top-down), h: height, t: text}] from either
   *   pdftotext -bbox (box helper) or pdf.js getTextContent (dashboard). Layout facts used (PAVE "Vehicle Condition Report", Dec 2026):
   *   page 1: YMM, masked VIN, SESSION ID, INSPECTION DATE, big grade digit (left), "Priority Damages Detected", per-side scores and
   *   "Total Fleet Condition Score All Damages" (big digits), "at risk of grounding". Page 2+: "Condition Change Summary" (previous
   *   date + session), "New Damage", "Damages Details", "Repaired Damage" tables with columns COMPONENT · CROPPED PHOTO · DAMAGE TYPE ·
   *   SEVERITY · REPAIR METHOD · FLEET CONDITION SCORE; each row's score cell (a number or "Included") anchors the row; "NEW" and
   *   "Priority Damages" tags sit under the row they belong to. */
  var KEY_RE = /^[A-Z]{2,8}-[A-Z0-9]{6,16}$/;
  function cleanWord(t) { return str(t).replace(/[\uE000-\uF8FF\u0000-\u001F]/g, '').replace(/^\s+|\s+$/g, ''); }
  function linesOf(ws, tol) {
    var a = ws.slice().sort(function (p, q) { return p.y - q.y || p.x - q.x; }), out = [], cur = null;
    a.forEach(function (w) {
      if (!cur || w.y - cur.y > (tol || 3)) { cur = { y: w.y, words: [] }; out.push(cur); }
      cur.words.push(w);
    });
    out.forEach(function (l) { l.words.sort(function (p, q) { return p.x - q.x; }); l.text = l.words.map(function (w) { return w.t; }).join(' '); });
    return out;
  }
  function joinCol(ws) { return linesOf(ws, 3).map(function (l) { return l.text; }).join(' ').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, ''); }
  var TITLES = { 'new damage': 'new', 'damages details': 'details', 'damage details': 'details', 'repaired damage': 'repaired', 'forms': 'end', 'condition change summary': 'summary' };
  function parseReportWords(words) {
    var ws = (words || []).map(function (w) { return { p: w.p, x: +w.x, y: +w.y, h: +w.h || 0, t: cleanWord(w.t) }; }).filter(function (w) { return w.t; });
    var rep = { parserVersion: VERSION, sessionKey: '', ymm: '', vinMasked: '', inspectionDate: '', grade: null, gradeName: '', fcsTotal: null,
      sides: {}, priorityDetected: false, groundingRisk: false, prevSessionKey: '', prevInspectionDate: '', damages: [], repaired: [], newIds: [], warnings: [] };
    var pages = {}; ws.forEach(function (w) { (pages[w.p] = pages[w.p] || []).push(w); });
    var pageIdx = Object.keys(pages).map(Number).sort(function (a, b) { return a - b; });
    if (!pageIdx.length) { rep.warnings.push('No text found in the PDF.'); return rep; }

    /* ---- page 1 header ---- */
    var p0 = pages[pageIdx[0]], L0 = linesOf(p0, 3);
    var hs = p0.map(function (w) { return w.h; }).filter(function (h) { return h > 0; }).sort(function (a, b) { return a - b; });
    var medH = hs.length ? hs[Math.floor(hs.length / 2)] : 10;
    var keyW = p0.filter(function (w) { return KEY_RE.test(w.t); })[0]; if (keyW) rep.sessionKey = keyW.t;
    var vinW = p0.filter(function (w) { return /\*/.test(w.t) && w.t.length >= 10; })[0]; if (vinW) rep.vinMasked = vinW.t;
    var insW = p0.filter(function (w) { return w.t === 'INSPECTION'; })[0];
    var vinLbl = p0.filter(function (w) { return w.t === 'VIN'; })[0];
    var engW = p0.filter(function (w) { return /^English$/.test(w.t); })[0];
    if (insW) {
      var dl = L0.filter(function (l) { return l.y > insW.y + 4 && l.y < insW.y + 30; })[0];
      if (dl) rep.inspectionDate = dl.words.filter(function (w) { return w.x < insW.x + 220; }).map(function (w) { return w.t; }).join(' ');
      var top = engW ? engW.y + 4 : 0, xmax = vinLbl ? vinLbl.x - 15 : 400;
      rep.ymm = joinCol(p0.filter(function (w) { return w.y > top && w.y < insW.y - 4 && w.x < xmax && w.h >= medH * 1.3; }));
    }
    rep.priorityDetected = p0.some(function (w) { return w.t === 'Detected'; }) && p0.some(function (w) { return w.t === 'Priority'; });
    rep.groundingRisk = /risk of grounding/i.test(L0.map(function (l) { return l.text; }).join(' '));
    var big = p0.filter(function (w) { return /^\d{1,3}$/.test(w.t) && w.h >= medH * 1.6; });
    var gw = big.filter(function (w) { return w.x < 300 && +w.t <= 5; }).sort(function (a, b) { return a.y - b.y; })[0];
    if (gw) {
      rep.grade = +gw.t;
      var nm = p0.filter(function (w) { return w.y > gw.y && w.y < gw.y + gw.h + 30 && Math.abs(w.x - gw.x) < 40 && /^[A-Z ]+$/.test(w.t) && w.t.length > 2; })
        .sort(function (a, b) { return a.y - b.y || a.x - b.x; });
      rep.gradeName = nm.length ? nm.map(function (w) { return w.t; }).join(' ') : '';
    }
    var sideBig = big.filter(function (w) { return w !== gw; });
    var tot = sideBig.filter(function (w) { return w.x >= 480; }).sort(function (a, b) { return a.y - b.y; })[0];
    if (tot) rep.fcsTotal = +tot.t;
    var mids = sideBig.filter(function (w) { return w.x > 300 && w.x < 480; }).sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var rowsBig = linesOf(mids, 6);
    if (rowsBig[0] && rowsBig[0].words.length >= 2) { rep.sides.front = +rowsBig[0].words[0].t; rep.sides.back = +rowsBig[0].words[1].t; }
    if (rowsBig[1] && rowsBig[1].words.length >= 2) { rep.sides.left = +rowsBig[1].words[0].t; rep.sides.right = +rowsBig[1].words[1].t; }

    /* ---- tables ---- */
    var section = '', cols = null, rowsBySection = { 'new': [], details: [], repaired: [] };
    pageIdx.forEach(function (pi) {
      var pw = pages[pi], lines = linesOf(pw, 2);
      // previous session (Condition Change Summary)
      var prevHdr = lines.filter(function (l) { return /PREVIOUS INSPECTION DATE/.test(l.text) && /PREVIOUS SESSION/.test(l.text); })[0];
      if (prevHdr) {
        var secondPrev = prevHdr.words.filter(function (w) { return w.t === 'PREVIOUS'; })[1];
        var nl = lines.filter(function (l) { return l.y > prevHdr.y + 4 && l.y < prevHdr.y + 40; })[0];
        if (nl) {
          rep.prevInspectionDate = nl.words.filter(function (w) { return !secondPrev || w.x < secondPrev.x - 5; }).map(function (w) { return w.t; }).join(' ');
          var pk = nl.words.filter(function (w) { return KEY_RE.test(w.t); })[0]; if (pk) rep.prevSessionKey = pk.t;
        }
      }
      // events in y order: section titles, column headers, row anchors
      var events = [];
      lines.forEach(function (l) {
        var k = l.text.toLowerCase().replace(/\s+/g, ' ');
        if (l.words[0].x < 70 && TITLES[k]) events.push({ y: l.y, kind: 'title', sec: TITLES[k] });
      });
      var compW = pw.filter(function (w) { return w.t === 'COMPONENT'; });
      compW.forEach(function (cw) {
        var band = pw.filter(function (w) { return w.y >= cw.y - 12 && w.y <= cw.y + 16; });
        var find = function (t) { var f = band.filter(function (w) { return w.t === t; }); return f.length ? Math.min.apply(null, f.map(function (w) { return w.x; })) : null; };
        var dmg = find('DAMAGE'), sev = find('SEVERITY'), rep1 = find('REPAIR'), met = find('METHOD');
        var sc = [find('FLEET'), find('CONDITION'), find('SCORE')].filter(function (x) { return x !== null; });
        if (dmg === null || sev === null || !sc.length) return;
        var bottom = Math.max.apply(null, band.map(function (w) { return w.y; }));
        events.push({ y: cw.y - 12, kind: 'header', bottom: bottom, cols: {
          comp: cw.x, cropped: find('CROPPED'), damage: dmg, severity: sev,
          repair: Math.min(rep1 === null ? Infinity : rep1, met === null ? Infinity : met), score: Math.min.apply(null, sc) } });
      });
      events.sort(function (a, b) { return a.y - b.y; });
      // walk the page: anchors are only searched inside table regions
      var regions = [], curStart = 0, curCols = cols, curSec = section, hdrBottom = -1;
      function closeRegion(endY) { if (curCols && (curSec === 'new' || curSec === 'details' || curSec === 'repaired')) regions.push({ from: Math.max(curStart, hdrBottom + 1), to: endY, cols: curCols, sec: curSec }); }
      events.forEach(function (ev) {
        closeRegion(ev.y);
        if (ev.kind === 'title') { curSec = ev.sec; curStart = ev.y + 1; if (ev.sec !== 'new' && ev.sec !== 'details' && ev.sec !== 'repaired') curCols = curCols; }
        else { curCols = ev.cols; curStart = ev.y; hdrBottom = ev.bottom; }
      });
      closeRegion(Infinity);
      section = curSec; cols = curCols;
      regions.forEach(function (rg) {
        var c = rg.cols, inR = pw.filter(function (w) { return w.y >= rg.from && w.y < rg.to; });
        var anchors = inR.filter(function (w) { return w.x >= c.score - 15 && (/^\d{1,2}$/.test(w.t) || w.t === 'Included'); }).sort(function (a, b) { return a.y - b.y; });
        anchors.forEach(function (an, ai) {
          var y0 = an.y - 6, y1 = ai + 1 < anchors.length ? anchors[ai + 1].y - 6 : rg.to;
          var rw = inR.filter(function (w) { return w.y >= y0 && w.y < y1 && w !== an; });
          var compHi = (c.cropped !== null && c.cropped !== undefined ? c.cropped : c.damage) - 3;
          var d = { id: '', component: '', damageType: '', severity: '', method: '', score: null, included: an.t === 'Included', priority: false, isNew: false, section: rg.sec };
          if (!d.included) d.score = +an.t;
          var comp = [], dt = [], sv = [], me = [];
          rw.forEach(function (w) {
            if (w.x < c.comp - 8) { if (w.t === 'NEW') d.isNew = true; return; }
            if (w.x < compHi) {
              if (w.t === 'Priority') { d.priority = true; return; }
              if (w.t === 'Damages') return;
              if (!d.id && /^\d{1,3}$/.test(w.t)) { d.id = w.t; return; }
              comp.push(w); return;
            }
            if (w.x < c.damage - 5) return;                         // cropped photo column
            if (w.x < c.severity - 3) { dt.push(w); return; }
            if (w.x < c.repair - 5) { sv.push(w); return; }
            if (w.x < c.score - 15) { me.push(w); return; }
          });
          d.component = joinCol(comp); d.damageType = joinCol(dt); d.severity = joinCol(sv); d.method = joinCol(me);
          rowsBySection[rg.sec].push(d);
        });
      });
    });
    rep.newIds = rowsBySection['new'].map(function (d) { return d.id; }).filter(Boolean);
    var details = rowsBySection.details.length ? rowsBySection.details : rowsBySection['new'];
    if (!rowsBySection.details.length && rowsBySection['new'].length) rep.warnings.push('No "Damages Details" rows found; used the "New Damage" rows.');
    details.forEach(function (d) { if (d.id && rep.newIds.indexOf(d.id) >= 0) d.isNew = true; delete d.section; });
    rep.damages = details;
    rep.repaired = rowsBySection.repaired.map(function (d) { delete d.section; return d; });
    var rowSum = details.reduce(function (s, d) { return s + (d.included ? 0 : d.score || 0); }, 0);
    rep.fcsFromRows = rowSum;
    if (rep.fcsTotal !== null && rowSum !== rep.fcsTotal) rep.warnings.push('Damage rows add up to ' + rowSum + ' but the report total is ' + rep.fcsTotal + '.');
    if (rep.grade === null) rep.warnings.push('Grade not found on page 1.');
    if (!rep.sessionKey) rep.warnings.push('Session ID not found.');
    if (rep.priorityDetected && !details.some(function (d) { return d.priority; })) rep.warnings.push('Page 1 says priority damages were detected, but no row is marked.');
    return rep;
  }
  /** pdftotext -bbox XHTML -> words */
  function wordsFromBboxHtml(html) {
    var out = [], pages = str(html).split(/<page\b/).slice(1);
    var ent = function (s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); }).replace(/&amp;/g, '&'); };
    pages.forEach(function (pg, pi) {
      var re = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/word>/g, m;
      while ((m = re.exec(pg))) out.push({ p: pi, x: +m[1], y: +m[2], h: +m[4] - +m[2], t: ent(m[5]) });
    });
    return out;
  }
  /** pdf.js getTextContent() items of one page -> words (split on spaces; x spread by character width). */
  function wordsFromPdfjsItems(items, pageIndex, pageHeight) {
    var out = [], seen = {};
    (items || []).forEach(function (it) {
      if (!it || typeof it.str !== 'string' || !it.str.trim()) return;
      var tr = it.transform || [1, 0, 0, 1, 0, 0];
      // PAVE PDFs draw most text twice (a fake-bold overprint shifted by ~0.3 pt); drop the second copy.
      var prior = seen[it.str] = seen[it.str] || [];
      for (var k = 0; k < prior.length; k++) if (Math.abs(prior[k][0] - tr[4]) < 1.5 && Math.abs(prior[k][1] - tr[5]) < 1.5) return;
      prior.push([tr[4], tr[5]]);
      if (Math.abs(tr[0]) < 0.01 && Math.abs(tr[1]) > 0.01) {          // rotated text (the vertical "N E W" tag): one word
        var len = it.width || 0;
        out.push({ p: pageIndex, x: tr[4] - Math.abs(tr[1]), y: pageHeight - tr[5] - len, h: len, t: it.str.replace(/\s+/g, '') });
        return;
      }
      var size = Math.abs(it.height || tr[3] || 10), x0 = tr[4], top = pageHeight - tr[5] - size * 0.8;
      var s = it.str, cw = s.length ? (it.width || 0) / s.length : 0, re = /\S+/g, m;
      while ((m = re.exec(s))) out.push({ p: pageIndex, x: x0 + m.index * cw, y: top, h: size * 1.15, t: m[0] });
    });
    return out;
  }

  /* ---------------- links ---------------- */
  function pdfUrl(key) { return 'https://reports.paveapi.com/api/report/' + encodeURIComponent(key); }
  function parkUrl(key) { return 'https://dashboard.paveapi.com/park/' + encodeURIComponent(key); }
  function disputeUrl(key) { return 'https://dashboard.paveapi.com/park/' + encodeURIComponent(key) + '?dispute_guide=1'; }

  return {
    VERSION: VERSION, FAIR_MAX: FAIR_MAX, BANDS: BANDS, BUCKETS: BUCKETS, GROUPS: GROUPS, METHODS: METHODS, DEFAULT_COSTS: DEFAULT_COSTS, DEFAULT_GROUP_RULES: DEFAULT_GROUP_RULES,
    gradeFromFcs: gradeFromFcs, grade: grade, gradeName: gradeName, isFair: isFair,
    parseCsv: parseCsv, csvObjects: csvObjects, parsePaveDate: parsePaveDate, parsePaveCsv: parsePaveCsv, parseFleetRows: parseFleetRows, isFleetCsv: isFleetCsv,
    headerKey: headerKey, normVin: normVin, vehicleType: vehicleType, quarterOf: quarterOf, quarterLabel: quarterLabel, prevQuarter: prevQuarter,
    componentGroup: componentGroup, normMethod: normMethod, typicalCost: typicalCost, componentKey: componentKey, priorityType: priorityType,
    repairUnits: repairUnits, reportFcs: reportFcs, reportPriority: reportPriority, cheapestPath: cheapestPath, scoreSession: scoreSession,
    evaluateFleet: evaluateFleet, rank: rank, compliance: compliance, quarterStats: quarterStats, damageCategory: damageCategory, daysBetween: daysBetween,
    parseReportWords: parseReportWords, wordsFromBboxHtml: wordsFromBboxHtml, wordsFromPdfjsItems: wordsFromPdfjsItems,
    pdfUrl: pdfUrl, parkUrl: parkUrl, disputeUrl: disputeUrl, num: num
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PaveCore;
