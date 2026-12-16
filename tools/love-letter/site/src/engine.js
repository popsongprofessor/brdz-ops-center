/* Love Letter Builder: pure logic (no DOM). Shared by the code block (inlined by build.js) and the Node tests. */
/*ENGINE-START*/
var LLEngine = (function () {
  'use strict';
  var STATIONS = { DII5: { tz: 'America/New_York', zone: 'ET' }, DII4: { tz: 'America/Chicago', zone: 'CT' } };
  var POOR_PACE_CUTOFF = 60;                       // Clifford, Dec 11 2026: MORE than 60 min behind plan at finish
  var RESCUE_MIN = 2;                              // Clifford, Dec 14 2026: a rescue = MORE than 2 pulled from someone else's route (unit: PACKAGES since Clifford's Dec 14 11:19 PM answer; falls back to stops per rescuer when Late RTS has no package count)
  var STALE_MIN = 45;                              // Late RTS snapshot older than this while a route is unfinished -> yellow warning
  var OPS_DAY_CUTOFF_HOUR = 3;                     // before 3:00 AM station time the tool opens the previous ops day (Last letters go out around midnight)
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var FIRST_DEFAULTS = { routes: '', c0: '', ld: '', sweeps: '', fdt: '', vto: '', buds: '', budNote: '', pickups: '', hub: '',
    early: '', late: '', ncns: '', lateArr: '', staging: 'Staging on time', lastVan: '', sched: 'Scheduling Updated' };
  /* Last letter: pickups / hub = totals (default = First letter, stored only when dispatch types one); done / hubDone = completed. */
  var LAST_DEFAULTS = { endLine: 'Everyone ended work. All routes at 0 min.', ney: '', neyTail: ', called and coached', dvic: '', dvicPost: '', dvicPre: '', rts: '', rtsTail: ' - RTS team alerted',
    done: '', hubDone: '', edv: '0', signin: '0', phones: '0', roster: '0', incidents: '', pace: '', sweeps: '', rescues: '' };
  var REQUIRED = {
    First: [['routes', 'Total routes'], ['c0', 'C0 (cycle 0)'], ['sweeps', 'SWEEPS'], ['vto', 'VTO spots'], ['buds', 'BUDs given'], ['pickups', 'Pickups'], ['hub', 'HUB stops'], ['lastVan', 'Last van to leave']],
    Last: [['ney', 'Netradyne hits'], ['dvic', 'POST DVIC'], ['rts', 'Packages RTS'], ['done', 'Pickups completed'], ['hubDone', 'HUB completed']]
  };
  var CHECKLIST = [['edv', 'All EDVs Charging'], ['signin', 'Sign-in sheet uploaded'], ['phones', 'All phones charging'], ['roster', 'Rostering/Sign out sheet complete']];

  function t(s) { return s === undefined || s === null ? '' : String(s).trim(); }
  function blank(s) { return t(s) === '' ? '__' : t(s); }
  function orNA(s) { return t(s) === '' ? 'N/A' : t(s); }
  function nz(s) { return t(s) !== '' && t(s) !== '0'; }
  function num(s) { var n = parseInt(t(s), 10); return isNaN(n) ? null : n; }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }

  /* ---------- dates & times ---------- */
  function dayIn(ms, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
  function todayFor(st, ms) { return dayIn(ms === undefined ? Date.now() : ms, STATIONS[st].tz); }
  function hourIn(ms, tz) { var h = +new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)); return h % 24; }
  /* the ops day the tool opens by default: before 3:00 AM station time it is still yesterday's day (Last letter posted around midnight) */
  function opsDayFor(st, ms) { ms = ms === undefined ? Date.now() : ms; var tz = STATIONS[st].tz; return hourIn(ms, tz) < OPS_DAY_CUTOFF_HOUR ? dayIn(ms - (hourIn(ms, tz) + 1) * 36e5, tz) : dayIn(ms, tz); }
  function clockIn(ms, tz) { var d = new Date(ms); return isNaN(d) ? '' : new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d); }
  function ordinal(n) { var v = n % 100; if (v >= 11 && v <= 13) return n + 'th'; return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'); }
  function ordinalDate(iso) { var p = String(iso || '').split('-'); if (p.length !== 3) return t(iso); return MONTHS[+p[1] - 1] + ' ' + ordinal(+p[2]) + ', ' + (+p[0]); }
  function isPoorPace(min) { return min !== null && min !== undefined && min > POOR_PACE_CUTOFF; }
  function fmtMinutes(n) { n = Math.max(0, Math.round(n)); var h = Math.floor(n / 60), m = n % 60; return h > 0 ? h + 'h ' + m + 'm' : m + 'm'; }
  function paceMinutes(line) {
    var h = String(line).match(/(\d+)\s*h/i), m = String(line).match(/(\d+)\s*m(?!i)/i);
    if (!h && !m) return null;
    return (h ? parseInt(h[1], 10) * 60 : 0) + (m ? parseInt(m[1], 10) : 0);
  }
  function splitPace(raw) {
    var lines = String(raw || '').split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l !== ''; });
    var timed = [], dropped = [], unreadable = [];
    lines.forEach(function (l) { var n = paceMinutes(l); if (n === null) unreadable.push(l); else if (n > POOR_PACE_CUTOFF) timed.push({ l: l, n: n }); else dropped.push(l); });
    timed.sort(function (a, b) { return b.n - a.n; });
    return { kept: timed.map(function (x) { return x.l; }).concat(unreadable), dropped: dropped, unreadable: unreadable };
  }
  function paceLine(name, min) { return t(name) + ' (' + fmtMinutes(min) + ')'; }

  /* ---------- incidents: a list (one entry per Add); old drafts hold one plain-text value ---------- */
  function incidentList(v) {
    if (Array.isArray(v)) return v.map(function (x) { return t(x); }).filter(Boolean);
    var s = t(v);
    if (s === '') return [];
    if (s.charAt(0) === '[') { try { var a = JSON.parse(s); if (Array.isArray(a)) return incidentList(a); } catch (e) {} }
    return s.split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function addIncident(list, text) { list = incidentList(list); var x = t(text); if (x) list.push(x); return list; }
  function editIncident(list, i, text) { list = incidentList(list); if (i < 0 || i >= list.length) return list; var x = t(text); if (x) list[i] = x; else list.splice(i, 1); return list; }
  function removeIncident(list, i) { list = incidentList(list); if (i >= 0 && i < list.length) list.splice(i, 1); return list; }

  /* ---------- sweeps ---------- */
  function sweepBlocks(text) {
    var lines = String(text || '').split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l !== ''; });
    var heads = lines.filter(function (l) { return /^SWEEPS?\b/i.test(l); });
    var n = heads.filter(function (l) { return /\(/.test(l); }).length;
    if (n === 0 && heads.length > 0) {
      var sw = {};
      lines.forEach(function (l) { var m = l.match(/^(.+?)\s*(?:>|->|\u2192)\s*.+$/); if (m && !/^SWEEPS?\b/i.test(l)) sw[m[1].trim()] = true; });
      n = Object.keys(sw).length;
    }
    return n;
  }

  /* ---------- the letters (one standard format for DII5 and DII4) ---------- */
  function val(part, defs, f) { return part && has(part, f) ? part[f] : defs[f]; }
  function getter(part, defs) { return function (f) { var v = val(part, defs, f); return v === undefined || v === null ? '' : String(v); }; }
  function buildFirst(firstVals, dateIso) {
    var g = getter(firstVals, FIRST_DEFAULTS);
    var routes = blank(g('routes')) + ' total routes, including, ' + blank(g('c0')) + ' C0';
    if (nz(g('ld'))) routes += ' + ' + t(g('ld')) + ' LD';
    if (nz(g('sweeps'))) routes += ' + ' + t(g('sweeps')) + ' SWEEPS';
    if (nz(g('fdt'))) routes += ' + ' + t(g('fdt')) + ' FIRST DAY TRAINING';
    var vtoLine = t(g('vto')) === '0' && (t(g('buds')) === '0' || t(g('buds')) === '')
      ? 'NO VTO/BUD SPOTS GIVEN'
      : blank(g('vto')) + ' Spots of VTO, ' + blank(g('buds')) + ' BUDS given' + (t(g('budNote')) ? ' ' + t(g('budNote')) : '');
    return [
      '**First Love Letter + ' + ordinalDate(dateIso) + '**',
      routes,
      vtoLine,
      blank(g('pickups')) + ' total pickups, all DAs alerted',
      blank(g('hub')) + ' HUB stops, all DAs alerted',
      'Early call-outs: ' + orNA(g('early')),
      'Late call-outs: ' + orNA(g('late')),
      'NCNS: ' + orNA(g('ncns')),
      'Late arrivals: ' + orNA(g('lateArr')),
      blank(g('staging')),
      'Last van to leave was at ' + blank(g('lastVan')),
      blank(g('sched'))
    ].join('\n');
  }
  /* Last letter totals: default = the First letter's value; a total dispatch typed on the Last letter wins (and gets a warning if it differs). */
  function counts(lastVals, firstVals) {
    var gf = getter(firstVals, FIRST_DEFAULTS), ft = t(gf('pickups')), fh = t(gf('hub'));
    var total = has(lastVals, 'pickups') ? t(lastVals.pickups) : ft, hub = has(lastVals, 'hub') ? t(lastVals.hub) : fh;
    return { firstTotal: ft, firstHub: fh, total: total, hub: hub, totalOwn: has(lastVals, 'pickups'), hubOwn: has(lastVals, 'hub'),
      totalChanged: has(lastVals, 'pickups') && total !== ft, hubChanged: has(lastVals, 'hub') && hub !== fh };
  }
  /* POST DVIC: Fleet dashboard post-trip count against the pre-trip DVIC count ("41/44 POST DVIC completed (93%)"); a typed or fallback % alone prints the old "97% POST DVIC completed". */
  function dvicLine(g) {
    var po = t(g('dvicPost')), pr = t(g('dvicPre'));
    if (po !== '' && pr !== '') { var pct = /^\d+$/.test(po) && /^\d+$/.test(pr) && +pr > 0 ? ' (' + Math.round(100 * po / pr) + '%)' : ''; return po + '/' + pr + ' POST DVIC completed' + pct; }
    return blank(dvicText(g('dvic'))) + ' POST DVIC completed';
  }
  function dvicText(s) { s = t(s); return /^\d+(\.\d+)?$/.test(s) ? s + '%' : s; }
  function buildLast(lastVals, firstVals, dateIso) {
    var g = getter(lastVals, LAST_DEFAULTS), c = counts(lastVals, firstVals), out = [];
    out.push('**Last Love Letter + ' + ordinalDate(dateIso) + '**');
    out.push('');
    out.push(blank(g('endLine')));
    out.push(blank(g('ney')) + ' Netradyne hits' + g('neyTail'));
    out.push(dvicLine(g));
    out.push(blank(g('rts')) + ' packages RTS' + g('rtsTail'));
    out.push(blank(g('done')) + '/' + blank(c.total) + ' pickups successfully completed.');
    out.push(blank(g('hubDone')) + '/' + blank(c.hub) + ' HUB deliveries completed');
    CHECKLIST.forEach(function (x) { if (g(x[0]) === '1') out.push(x[1]); });
    out.push('');
    out.push('INCIDENTS');
    var inc = incidentList(lastVals && lastVals.incidents);
    out.push(inc.length ? inc.join('\n') : 'N/A');
    out.push('');
    out.push('POOR PACE');
    var pace = splitPace(g('pace'));
    out.push(pace.kept.length === 0 ? 'N/A' : pace.kept.join('\n'));
    out.push('');
    out.push(t(g('sweeps')) === '' ? 'SWEEPS\nN/A' : t(g('sweeps')));
    out.push('');
    out.push('RESCUES');
    out.push(orNA(g('rescues')));
    return out.join('\n');
  }

  /* ---------- consistency checks (warn, never block, except blanks and impossible numbers) ---------- */
  function missing(kind, vals) {
    var defs = kind === 'First' ? FIRST_DEFAULTS : LAST_DEFAULTS, g = getter(vals, defs);
    return REQUIRED[kind].filter(function (r) { if (kind === 'Last' && r[0] === 'dvic' && t(g('dvicPost')) !== '' && t(g('dvicPre')) !== '') return false; return t(g(r[0])) === ''; }).map(function (r) { return r[1]; });
  }
  function checks(kind, firstVals, lastVals, live) {
    var out = [], add = function (level, text) { out.push({ level: level, text: text }); };
    live = live || {};
    var gf = getter(firstVals, FIRST_DEFAULTS);
    if (kind === 'First') {
      var mf = missing('First', firstVals);
      if (mf.length) add('bad', 'Missing before copying: ' + mf.join(', ') + ' (prints as __).');
      var r = num(gf('routes')), c0 = num(gf('c0'));
      if (r !== null && c0 !== null && c0 > r) add('bad', 'C0 (' + c0 + ') is more than total routes (' + r + ').');
      if (live.morningRoutes && t(gf('routes')) !== '' && t(gf('routes')) !== String(live.morningRoutes)) add('warn', 'Total routes (' + t(gf('routes')) + ') differs from the latest Morning Count (' + live.morningRoutes + ').');
      if (live.oreVsTraining) add('warn', live.oreVsTraining);
      if (!mf.length) add('ok', 'All required First letter fields are filled.');
      return out;
    }
    var gl = getter(lastVals, LAST_DEFAULTS), c = counts(lastVals, firstVals);
    var ml = missing('Last', lastVals);
    if (c.total === '' && c.firstTotal === '' || c.hub === '' && c.firstHub === '') add('bad', 'The First letter has no ' + (c.firstTotal === '' && c.firstHub === '' ? 'pickups or HUB count' : c.firstTotal === '' ? 'pickups count' : 'HUB count') + '. Fill it on the First letter (or type the total here) so the two letters match.');
    if (c.totalChanged) add('warn', 'Pickups total is ' + blank(c.total) + ' here; the First letter said ' + blank(c.firstTotal) + '. Explain the change under INCIDENTS, or use the First letter value.');
    if (c.hubChanged) add('warn', 'HUB total is ' + blank(c.hub) + ' here; the First letter said ' + blank(c.firstHub) + '. Explain the change under INCIDENTS, or use the First letter value.');
    if (!c.totalChanged && !c.hubChanged && c.firstTotal !== '' && c.firstHub !== '') add('ok', 'Pickups total (' + c.total + ') and HUB (' + c.hub + ') match the First letter.');
    [['done', c.total, 'Pickups completed', 'pickups'], ['hubDone', c.hub, 'HUB completed', 'HUB deliveries']].forEach(function (x) {
      var d = num(gl(x[0])), tot = num(x[1]);
      if (d === null || tot === null) return;
      if (d < tot) add('warn', x[2] + ' is ' + d + ' of ' + tot + '. Say why under INCIDENTS.');
      else if (d > tot) add('bad', x[2] + ' (' + d + ') is more than the total (' + tot + ').');
      else add('ok', 'All ' + tot + ' ' + x[3] + ' completed.');
    });
    var dpo = num(gl('dvicPost')), dpr = num(gl('dvicPre'));
    if (dpo !== null && dpr !== null) {
      if (dpo > dpr) add('warn', 'POST DVIC (' + dpo + ') is more than the pre-trip DVIC count (' + dpr + '). Check both numbers.');
      else add('ok', 'POST DVIC ' + dpo + ' of ' + dpr + ' pre-trip' + (dpr ? ' (' + Math.round(100 * dpo / dpr) + '%)' : '') + '.');
    } else if ((dpo !== null) !== (dpr !== null)) add('warn', 'POST DVIC needs both the post-trip count and the pre-trip count; until both are filled the letter prints the % line.');
    else if (num(gl('dvic')) !== null && live.dvicFallback) add('warn', 'POST DVIC % is the computed DVIR fallback, not the Fleet dashboard figure (the Fleet dashboard read is not set up yet).');
    var fs = num(gf('sweeps')) || 0, det = live.detect;
    if (det && det.available) {
      var n = det.sweepers.length;
      if (n !== fs) add('warn', 'The First letter said ' + fs + ' SWEEPS; Late RTS detected ' + n + ' sweeper' + (n === 1 ? '' : 's') + ' (' + (live.detectClock || 'latest read') + '). Check the SWEEPS count or explain the change.');
      else add('ok', 'Sweepers detected (' + n + ') match the First letter\'s SWEEPS.');
    } else {
      var blocks = sweepBlocks(gl('sweeps'));
      if (blocks !== fs) add('warn', 'The First letter said ' + fs + ' SWEEPS but this letter has ' + blocks + ' sweeper block' + (blocks === 1 ? '' : 's') + '. Fix one, or explain the change.');
      else add('ok', 'Sweeper blocks (' + blocks + ') match the First letter\'s SWEEPS.');
    }
    var pace = splitPace(gl('pace'));
    add('info', pace.kept.length + ' driver' + (pace.kept.length === 1 ? '' : 's') + ' in POOR PACE (over ' + POOR_PACE_CUTOFF + ' min behind, longest first).');
    if (pace.dropped.length) add('warn', 'Left out of POOR PACE (' + POOR_PACE_CUTOFF + ' min or less): ' + pace.dropped.join('; ') + '.');
    if (pace.unreadable.length) add('warn', pace.unreadable.length + ' poor-pace line' + (pace.unreadable.length === 1 ? ' has' : 's have') + ' no time like 1h 20m, so ' + (pace.unreadable.length === 1 ? 'it was' : 'they were') + ' kept unsorted at the end: ' + pace.unreadable.join('; ') + '.');
    if (live.stale) add('warn', live.stale);
    if (live.openRoutes && live.openRoutes.length && /0 min/.test(gl('endLine'))) add('warn', live.openRoutes.length + ' route' + (live.openRoutes.length === 1 ? ' was' : 's were') + ' still open at the ' + live.snapClock + ' Late RTS read (' + live.openRoutes.join(', ') + '), but the opening line says all routes are at 0 min.');
    var unchecked = CHECKLIST.filter(function (x) { return gl(x[0]) !== '1'; }).map(function (x) { return x[1]; });
    if (unchecked.length) add('warn', 'Not confirmed, so left out of the letter: ' + unchecked.join(', ') + '.');
    if (ml.length) add('bad', 'Missing before copying: ' + ml.join(', ') + ' (prints as __).');
    return out;
  }
  function blocking(list) { return list.filter(function (c) { return c.level === 'bad'; }); }

  /* ---------- live sheet data (gviz CSV) ---------- */
  function parseCsv(text) {
    var rows = [], row = [], f = '', inQ = false, i = 0, c;
    text = String(text || '').replace(/^\uFEFF/, '');
    for (; i < text.length; i++) {
      c = text[i];
      if (inQ) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else inQ = false; } else f += c; }
      else if (c === '"') inQ = true; else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  function objects(rows) {
    if (!rows.length) return [];
    var head = rows[0].map(function (h) { return String(h).trim().toLowerCase(); }), out = [];
    for (var r = 1; r < rows.length; r++) { var o = {}; for (var c = 0; c < head.length; c++) if (head[c]) o[head[c]] = rows[r][c] === undefined ? '' : rows[r][c]; out.push(o); }
    return out;
  }
  function msOf(v) { if (v === undefined || v === null || v === '') return 0; var n = +v; if (!isNaN(n) && n > 1e11) return n; var p = Date.parse(v); return isNaN(p) ? 0 : p; }
  function unpackSnap(row) { var parts = +row.parts || 1, ch = []; for (var i = 1; i <= parts; i++) ch.push(row['json' + i] || ''); try { return JSON.parse(ch.join('')); } catch (e) { return null; } }
  /* newest ok snapshot for station + date; mode 'live' or 'pre' (or null = any) */
  function pickSnapshot(rows, st, date, mode) {
    var c = rows.filter(function (x) { return String(x.station).toUpperCase() === st && x.date === date && String(x.status).toLowerCase() === 'ok' && (!mode || x.mode === mode); })
      .sort(function (a, b) { return msOf(b.pulledat) - msOf(a.pulledat); });
    for (var i = 0; i < c.length; i++) { var s = unpackSnap(c[i]); if (s && s.routes && s.routes.length) { if (!s.pulledAt) s.pulledAt = msOf(c[i].pulledat); return s; } }
    return null;
  }
  var SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i;
  function shortName(full) {
    var p = t(full).split(/\s+/).filter(function (w) { return w && !SUFFIX.test(w); });
    if (p.length < 2) return p.join(' ');
    return p[0] + ' ' + p[p.length - 1].charAt(0).toUpperCase();
  }
  function driversOf(r) { return t(r.driver).split(/\s+\+\s+/).map(function (x) { return x.trim(); }).filter(Boolean); }
  /* The route's OWN driver by name (Dec 14 2026 fix: on a rescued route the first listed driver can be the rescuer, e.g. CX309 at DII5).
     1. route.ownName (published by Late RTS from Dec 14), 2. the name at live.rescue.primary's index in transporterIds, 3. the only/first driver. */
  function ownName(r) {
    if (t(r.ownName)) return t(r.ownName);
    var d = driversOf(r), tids = r.transporterIds || [], p = r.live && r.live.rescue && r.live.rescue.primary;
    if (p && d.length === tids.length) { var i = tids.indexOf(p); if (i >= 0) return d[i]; }
    return d[0] || '';
  }
  function ownKnown(r) { return driversOf(r).length <= 1 || !!t(r.ownName) || !!(r.live && r.live.rescue && r.live.rescue.primary && (r.transporterIds || []).indexOf(r.live.rescue.primary) >= 0); }

  /* Sweepers and rescuers (Clifford, Dec 14 2026). For every route R with live.rescue.separable, every rescuer T != R's own driver adds
     their stops to pulled[T][R]. T is a SWEEPER if T owns no route today (summary.ownTids, TX + AmFlex included), else a RESCUER when the
     sum of their stops over all routes is MORE than RESCUE_MIN. Victim = the route's own driver. */
  function byDetailOf(rs) {
    if (Array.isArray(rs.byDetail)) return rs.byDetail;
    if (Array.isArray(rs.by) && rs.by.length && rs.by.every(function (b) { return b && typeof b === 'object'; })) return rs.by;
    return null;
  }
  function detectCrew(snap) {
    var none = { available: false, sweepers: [], rescues: [], below: [], reason: '' };
    if (!snap || !snap.routes) { none.reason = 'No Late RTS read for this day yet.'; return none; }
    if (snap.mode !== 'live') { none.reason = 'Only a pre-loadout Late RTS read so far; sweeps and rescues show once routes are on the road.'; return none; }
    var routes = snap.routes.filter(function (r) { return r.live && r.live.rescue; });
    var res = { available: true, sweepers: [], rescues: [], below: [], reason: '', ownTidsKnown: !!(snap.summary && Array.isArray(snap.summary.ownTids)), multi: routes.length };
    if (!routes.length) return res;
    var sep = routes.filter(function (r) { return r.live.rescue.separable; });
    if (!sep.length) { none.reason = 'No rescue data for this day: this Late RTS capture has no per-stop driver ids.'; return none; }
    if (!sep.every(function (r) { return byDetailOf(r.live.rescue); })) { none.reason = 'Late RTS does not publish per-rescuer stop counts yet (pipeline update pending), so sweepers and rescuers cannot be told apart.'; return none; }
    var own = {};
    if (res.ownTidsKnown) snap.summary.ownTids.forEach(function (x) { own[x] = 1; });
    else snap.routes.forEach(function (r) { var tids = r.transporterIds || []; if (tids.length === 1) own[tids[0]] = 1; else if (r.live && r.live.rescue && r.live.rescue.primary) own[r.live.rescue.primary] = 1; });
    var pulled = {}, order = [];
    sep.forEach(function (r) {
      var p = r.live.rescue.primary, victim = ownName(r);
      byDetailOf(r.live.rescue).forEach(function (b) {
        if (!b || !b.tid || b.tid === p) return;
        var x = pulled[b.tid]; if (!x) { x = pulled[b.tid] = { tid: b.tid, name: t(b.name) || 'another driver', total: 0, routes: [], byStops: false }; order.push(b.tid); }
        var byPk = typeof b.pkgs === 'number' && b.pkgs >= 0, n = byPk ? b.pkgs : (+b.stops || 0); if (!byPk) x.byStops = true; x.total += n; x.routes.push({ code: r.code, victim: victim, stops: n, unit: byPk ? 'packages' : 'stops', done: +b.done || 0 });
      });
    });
    var byVictim = {}, vOrder = [];
    order.forEach(function (tid) {
      var x = pulled[tid];
      if (!own[tid]) { res.sweepers.push({ name: x.name, total: x.total, victims: x.routes.map(function (r) { return r.victim; }), routes: x.routes }); return; }
      if (x.total > RESCUE_MIN) x.routes.forEach(function (r) { var k = r.victim; if (!byVictim[k]) { byVictim[k] = { victim: k, rescuers: [], per: {}, stops: 0 }; vOrder.push(k); } if (byVictim[k].rescuers.indexOf(x.name) < 0) { byVictim[k].rescuers.push(x.name); byVictim[k].per[x.name] = 0; } byVictim[k].per[x.name] += r.stops; byVictim[k].stops += r.stops; });
      else res.below.push({ name: x.name, total: x.total, unit: x.byStops ? 'stops' : 'packages', victims: x.routes.map(function (r) { return r.victim; }) });
    });
    var nStops = 0, nAll = 0; order.forEach(function (tid) { nAll++; if (pulled[tid].byStops) nStops++; });
    res.basis = nAll === 0 ? 'packages' : nStops === 0 ? 'packages' : nStops === nAll ? 'stops' : 'mixed';
    res.basisNote = res.basis === 'packages' ? '' : res.basis === 'stops' ? 'counted by stops; package counts unavailable' : nStops + ' of ' + nAll + ' helpers counted by stops (package counts unavailable for those routes)';
    res.rescues = vOrder.map(function (k) { var v = byVictim[k], idx = {}; v.rescuers.forEach(function (n, i) { idx[n] = i; }); v.rescuers.sort(function (a, b) { return (v.per[b] - v.per[a]) || (idx[a] - idx[b]); }); return v; }); /* rescuers: most stops first */
    if (res.basisNote) res.reason = res.basisNote;
    if (!res.ownTidsKnown) res.reason = (res.reason ? res.reason + '. ' : '') + 'Late RTS does not list TX / AmFlex drivers yet, so a TX driver who rescued could show as a sweeper.';
    return res;
  }
  function crewName(n, full) { return full ? t(n) : shortName(n); }
  function sweepLines(det, full) { return (det && det.sweepers || []).map(function (s) { return { key: crewName(s.name, full).toLowerCase(), block: 'SWEEPS (' + crewName(s.name, full) + ')\n' + s.victims.map(function (v) { return '\u2192 ' + crewName(v, full); }).join('\n') }; }); }
  function rescueLines(det, full) { return (det && det.rescues || []).map(function (r) { return { key: crewName(r.victim, full).toLowerCase(), line: r.rescuers.map(function (x) { return crewName(x, full); }).join(' / ') + ' \u2192 ' + crewName(r.victim, full) }; }); }
  function paceCands(lrts, full) { return (lrts && lrts.poor || []).map(function (p) { var n = crewName(p.driver, full); return { key: n.toLowerCase(), line: paceLine(n, p.behind) }; }); }

  /* What the Late RTS snapshot can tell the letters. Only CX routes (no add-ons). behindMin on a FINISHED route = Clifford's rule: last completed
     stop's actual time vs the planned time of the same-position stop the driver still owns (rescued stops left out, Late RTS Dec 13 rebuild). */
  function liveFromSnapshot(snap) {
    if (!snap || !snap.routes) return null;
    var routes = snap.routes.filter(function (r) { return !r.addon; });
    var tz = (STATIONS[snap.station] || STATIONS.DII5).tz;
    var done = routes.filter(function (r) { return r.live && r.live.finished; });
    var open = routes.filter(function (r) { return !(r.live && r.live.finished); });
    var deps = routes.map(function (r) { return +r.dep || 0; }).filter(Boolean);
    var poor = done.filter(function (r) { return isPoorPace(r.live.behindMin); }).map(function (r) {
      var d = driversOf(r); return { code: r.code, drivers: d, driver: ownName(r), behind: r.live.behindMin, multi: d.length > 1, ownSure: ownKnown(r) };
    }).sort(function (a, b) { return b.behind - a.behind; });
    var notPoor = done.filter(function (r) { return r.live.behindMin !== null && r.live.behindMin !== undefined && !isPoorPace(r.live.behindMin); }).length;
    var onRoadBehind = open.filter(function (r) { return r.live && isPoorPace(r.live.behindMin); }).map(function (r) { return { code: r.code, driver: ownName(r), behind: r.live.behindMin }; });
    var multi = routes.filter(function (r) { return driversOf(r).length > 1; }).map(function (r) { return { code: r.code, drivers: driversOf(r), own: ownName(r), finished: !!(r.live && r.live.finished) }; });
    var sm = snap.summary || {};
    return { station: snap.station, date: snap.date, mode: snap.mode, pulledAt: msOf(snap.pulledAt), snapClock: clockIn(msOf(snap.pulledAt), tz) + ' ' + ((STATIONS[snap.station] || {}).zone || ''),
      routes: routes.length, done: done.length, openRoutes: open.map(function (r) { return r.code; }), lastDep: deps.length ? Math.max.apply(null, deps) : 0,
      lastDepClock: deps.length ? clockIn(Math.max.apply(null, deps), tz) : '', poor: poor, notPoor: notPoor, onRoadBehind: onRoadBehind, multi: multi,
      pickups: sm.pickups && typeof sm.pickups === 'object' ? sm.pickups : null, hub: sm.hub && typeof sm.hub === 'object' ? sm.hub : null, detect: detectCrew(snap) };
  }
  /* yellow warning text when the newest Late RTS read is older than STALE_MIN minutes and a CX route is still unfinished; '' otherwise */
  function staleNote(lrts, nowMs) {
    if (!lrts || lrts.mode !== 'live' || !lrts.pulledAt || !lrts.openRoutes || !lrts.openRoutes.length) return '';
    var age = Math.round(((nowMs || Date.now()) - lrts.pulledAt) / 60000);
    return age > STALE_MIN ? 'Late RTS was last read ' + age + ' min ago (' + lrts.snapClock + ') and ' + lrts.openRoutes.length + ' route' + (lrts.openRoutes.length === 1 ? ' is' : 's are') + ' still unfinished, so Late RTS numbers may be out of date.' : '';
  }
  function hm(s) { var m = t(s).match(/^(\d{1,2}):(\d{1,2})/); return m ? (+m[1]) * 60 + (+m[2]) : -1; }
  function fmtHm(s) { var m = t(s).match(/^(\d{1,2}):(\d{1,2})/); return m ? (+m[1]) + ':' + ('0' + (+m[2])).slice(-2) : t(s); }
  /* Morning Count: latest 'routes' row for the date (counts only). tx / ore columns (appended Dec 2026) come from the latest routes row that has them. */
  function morningFromRows(rows, date) {
    var c = rows.filter(function (r) { return r.date === date && String(r.update_type).toLowerCase() === 'routes'; })
      .sort(function (a, b) { return hm(b.update_time_local) - hm(a.update_time_local); });
    if (!c.length) return null;
    var r = c[0], tx = c.filter(function (x) { return t(x.tx) !== ''; })[0], ore = c.filter(function (x) { return t(x.ore) !== ''; })[0];
    return { time: fmtHm(r.update_time_local), routes: t(r.routes), bud: t(r.bud), lead_da: t(r.lead_da), training: t(r.training),
      tx: tx ? t(tx.tx) : '', txTime: tx ? fmtHm(tx.update_time_local) : '', ore: ore ? t(ore.ore) : '', oreTime: ore ? fmtHm(ore.update_time_local) : '' };
  }
  /* Driver Reminders (tab Reminders, compiled about 10:30 AM): pickups = customer-return STOPS (Q2 default), hub = first-leg / deliver-to-hub stops. */
  function remindersFromRows(rows, st, date) {
    var c = rows.filter(function (x) { return String(x.station).toUpperCase() === st && x.date === date && String(x.status || 'ok').toLowerCase() === 'ok'; })
      .sort(function (a, b) { return msOf(b.compiledat) - msOf(a.compiledat); });
    for (var i = 0; i < c.length; i++) {
      var s = unpackSnap(c[i]); if (!s || !Array.isArray(s.entries)) continue;
      var pk = {}, hb = {}, tasks = 0;
      s.entries.forEach(function (e) { (e.reasons || []).forEach(function (r) { var k = (e.route || '') + '#' + r.stop; if (r.kind === 'pickup' && !pk[k]) { pk[k] = 1; tasks += +r.count || 1; } if (r.kind === 'hub') hb[k] = 1; }); });
      return { pickups: String(Object.keys(pk).length), pickupTasks: String(tasks), hub: String(Object.keys(hb).length), compiledAt: msOf(s.compiledAt || c[i].compiledat) };
    }
    return null;
  }
  /* LetterStats tab (station, date, metric, value, total, asOf_iso, source, note): newest row per metric. Missing tab or rows -> {}. */
  var METRICS = { netradyne_events: 'ney', rts_packages: 'rts', post_trip_pct: 'dvic', fleet_post_trip: 'dvicPost' };   /* fleet_post_trip: value = Fleet dashboard post-trip DVIC count, total = pre-trip DVIC count (Clifford, Dec 14 2026) */
  function letterStatsFromRows(rows, st, date) {
    var out = {};
    (rows || []).forEach(function (x) {
      if (String(x.station).toUpperCase() !== st || x.date !== date || !METRICS[x.metric] || t(x.value) === '') return;
      var at = msOf(x.asof_iso);
      if (!out[x.metric] || at >= out[x.metric].asOf) out[x.metric] = { value: t(x.value), total: t(x.total), asOf: at, source: t(x.source), note: t(x.note) };
    });
    return out;
  }
  /* fields the First letter can take from live data, each with its own source label */
  function firstLiveFields(mc, rem) {
    var out = {};
    if (mc) {
      var map = { routes: 'routes', ld: 'lead_da', buds: 'bud' };
      Object.keys(map).forEach(function (f) { if (t(mc[map[f]]) !== '') out[f] = { v: t(mc[map[f]]), src: 'Morning Count ' + mc.time }; });
      if (t(mc.tx) !== '') out.c0 = { v: t(mc.tx), src: 'Morning Count ' + mc.txTime + ' (TX routes)' };
      if (t(mc.ore) !== '') out.fdt = { v: t(mc.ore), src: 'Morning Count ' + mc.oreTime + ' (ORE routes)' };
      else if (t(mc.training) !== '') out.fdt = { v: t(mc.training), src: 'Morning Count ' + mc.time + ' (Training shifts, not ORE routes)' };
    }
    if (rem) { out.pickups = { v: rem.pickups, src: 'Driver Reminders' }; out.hub = { v: rem.hub, src: 'Driver Reminders (suggested)' }; }
    return out;
  }
  function oreVsTraining(mc) { return mc && t(mc.ore) !== '' && t(mc.training) !== '' && t(mc.ore) !== t(mc.training) ? 'First day training: Morning Count has ' + t(mc.ore) + ' ORE route' + (t(mc.ore) === '1' ? '' : 's') + ' but ' + t(mc.training) + ' Training shift' + (t(mc.training) === '1' ? '' : 's') + '. The letter uses ORE routes.' : ''; }
  /* fields the Last letter can take from live data; and why each missing one is missing */
  function lastLiveFields(lrts, stats, zone) {
    var out = {}, why = {}; stats = stats || {};
    var lr = lrts && lrts.mode === 'live' ? lrts : null, lbl = lr ? 'Late RTS ' + lr.snapClock : '';
    if (lr && lr.pickups) out.done = { v: String(lr.pickups.done), src: lbl, note: lr.pickups.attempted && lr.pickups.attempted.length ? 'Attempted, not done: ' + lr.pickups.attempted.join(', ') : '' };
    else why.done = lr ? 'Pickups completed not captured yet (Late RTS pickup flags pending)' : 'No on-the-road Late RTS read yet';
    if (lr && lr.hub) out.hubDone = { v: String(lr.hub.done), src: lbl, note: lr.hub.attempted && lr.hub.attempted.length ? 'Attempted, not done: ' + lr.hub.attempted.join(', ') : '' };
    else why.hubDone = lr ? 'HUB completed not captured yet (Late RTS hub flags pending)' : 'No on-the-road Late RTS read yet';
    var lab = { ney: 'Netradyne not read yet', rts: 'Packages RTS not read yet', dvic: 'POST DVIC % not computed yet (late DVIC run)' };
    if (out.dvicPost) delete why.dvic;
    var fl = stats.fleet_post_trip;
    if (fl && /^\d+$/.test(fl.value) && /^\d+$/.test(fl.total || '')) {
      var fsrc = 'Fleet dashboard ' + (fl.asOf ? clockIn(fl.asOf, (STATIONS[zone] || STATIONS.DII5).tz) + ' ' + ((STATIONS[zone] || {}).zone || '') : '');
      out.dvicPost = { v: fl.value, src: fsrc, note: fl.note || '' }; out.dvicPre = { v: fl.total, src: fsrc, note: 'Pre-trip DVIC count' };
    } else why.dvicPost = fl ? 'Fleet dashboard row has no pre-trip count' : 'Fleet dashboard post-trip not read yet (discovery needed)';
    Object.keys(METRICS).forEach(function (m) {
      if (m === 'fleet_post_trip') return;
      var f = METRICS[m], s = stats[m];
      if (m === 'post_trip_pct' && out.dvicPost) return;   /* the Fleet dashboard figure wins; the computed DVIR % is only a fallback */
      if (s) out[f] = { v: s.value, src: (m === 'post_trip_pct' ? 'FALLBACK computed from DVIRs ' : 'LetterStats ') + (s.asOf ? clockIn(s.asOf, (STATIONS[zone] || STATIONS.DII5).tz) + ' ' + ((STATIONS[zone] || {}).zone || '') : ''), note: s.note || '' };
      else why[f] = lab[f];
    });
    return { fields: out, why: why };
  }

  /* ---------- merging machine lines into dispatch text (Autofill, Run Last Love Letter logic) ----------
     Adds missing lines, refreshes lines the machine added earlier (unchanged since), never deletes or rewrites a line dispatch typed or edited. */
  function paceKey(l) { return t(l).replace(/\s*\(.*$/, '').toLowerCase(); }
  function rescueKey(l) { var m = t(l).match(/(?:\u2192|->|>)\s*(.+)$/); return m ? m[1].replace(/\s*\(.*$/, '').trim().toLowerCase() : ''; }
  function mergeLines(text, cands, mach, keyOf) {
    mach = mach || {}; var lines = String(text || '').split('\n'), res = { added: [], updated: [], same: [], kept: [] };
    if (lines.length === 1 && lines[0].trim() === '') lines = [];
    cands.forEach(function (c) {
      var i = -1; for (var j = 0; j < lines.length; j++) if (keyOf(lines[j]) === c.key) { i = j; break; }
      if (i < 0) { lines.push(c.line); mach[c.key] = c.line; res.added.push(c.line); return; }
      var cur = lines[i].trim();
      if (cur === c.line) { mach[c.key] = c.line; res.same.push(c.line); return; }
      if (mach[c.key] && cur === mach[c.key]) { lines[i] = c.line; mach[c.key] = c.line; res.updated.push(c.line); return; }
      res.kept.push(cur);
    });
    res.text = lines.join('\n'); res.mach = mach; return res;
  }
  function blocksOf(text) { return String(text || '').split(/\n\s*\n/).map(function (b) { return b.trim(); }).filter(Boolean); }
  function sweepKey(b) { var m = t(b).split('\n')[0].match(/^SWEEPS?\s*\((.+?)\)/i); return m ? m[1].trim().toLowerCase() : ''; }
  function mergeBlocks(text, cands, mach) {
    mach = mach || {}; var blocks = blocksOf(text), res = { added: [], updated: [], same: [], kept: [] };
    cands.forEach(function (c) {
      var i = -1; for (var j = 0; j < blocks.length; j++) if (sweepKey(blocks[j]) === c.key) { i = j; break; }
      if (i < 0) { blocks.push(c.block); mach[c.key] = c.block; res.added.push(c.block); return; }
      if (blocks[i] === c.block) { mach[c.key] = c.block; res.same.push(c.block); return; }
      if (mach[c.key] && blocks[i] === mach[c.key]) { blocks[i] = c.block; mach[c.key] = c.block; res.updated.push(c.block); return; }
      res.kept.push(blocks[i]);
    });
    res.text = blocks.join('\n\n'); res.mach = mach; return res;
  }
  /* Autofill one list field of the Last letter part. kind: pace | sweeps | rescues. Returns the merge result (or null if nothing to merge). */
  function autofill(part, kind, lrts, full) {
    part.mach = part.mach || {}; part.mach[kind] = part.mach[kind] || {};
    var cur = has(part.vals, kind) ? String(part.vals[kind]) : '', r;
    if (kind === 'pace') r = mergeLines(cur, paceCands(lrts, full), part.mach.pace, paceKey);
    else if (kind === 'rescues') r = mergeLines(cur, rescueLines(lrts && lrts.detect, full), part.mach.rescues, rescueKey);
    else r = mergeBlocks(cur, sweepLines(lrts && lrts.detect, full), part.mach.sweeps);
    if (r.added.length || r.updated.length) { part.vals[kind] = r.text; if (part.src[kind] !== 'dispatch') part.src[kind] = 'auto'; }
    part.mach[kind] = r.mach;
    return r;
  }
  /* On-page "Pending" note: Last-letter data that is still waiting on a read (never invented). */
  function pendingNotes(lrts, stats, loaded) {
    var out = []; stats = stats || {};
    if (!stats.fleet_post_trip) out.push('Fleet dashboard POST DVIC (post-trip vs pre-trip count): not read yet' + (stats.post_trip_pct ? ' - showing the computed DVIR % as a labelled fallback' : '') + '. Type the numbers or the %.');
    if (!stats.netradyne_events) out.push('Netradyne hits: not read yet. Type the number.');
    if (!stats.rts_packages) out.push('Packages RTS: not read yet. Type the number.');
    var lr = lrts && lrts.mode === 'live' ? lrts : null;
    if (lr) {
      var D = lr.detect;
      if (!D || !D.available) out.push('Sweeps, rescues and package counts: waiting for the Late RTS pipeline update; type them by hand.');
      else if (D.basis && D.basis !== 'packages') out.push('Rescue package counts: ' + D.basisNote + '.');
      if (!lr.pickups || !lr.hub) out.push('Pickups and HUB completed: waiting for the Late RTS pipeline update; type them by hand.');
    }
    return out;
  }
  /* "Run Last Love Letter logic": fill every Last-letter field dispatch has not touched; report filled / skipped / missing. */
  function runLastLogic(part, lrts, stats, st, full) {
    var res = { filled: [], skipped: [], missing: [], lists: {} }, L = lastLiveFields(lrts, stats, st);
    var names = { done: 'Pickups completed', hubDone: 'HUB completed', dvicPost: 'POST DVIC (Fleet dashboard post-trip)', dvicPre: 'Pre-trip DVIC count', dvic: 'POST DVIC % (computed from DVIRs, fallback)', rts: 'Packages RTS', ney: 'Netradyne hits' };
    Object.keys(names).forEach(function (f) {
      var x = L.fields[f];
      if (!x) {
        if (f === 'dvicPre') return;
        if (f === 'dvic' && L.fields.dvicPost) return;
        if (f === 'dvicPost') { res.missing.push('POST DVIC (Fleet dashboard post-trip vs pre-trip count): ' + L.why.dvicPost + (L.fields.dvic ? '; the computed DVIR % is used as a labelled fallback' : '')); return; }
        if (f === 'dvic') { res.missing.push(names[f] + ': ' + L.why[f]); return; }
        res.missing.push(names[f] + ': ' + L.why[f]); return;
      }
      if (part.src[f] === 'dispatch') { part.seen[f] = x.v; res.skipped.push(names[f] + ' (dispatch edited it; Late data says ' + x.v + ')'); return; }
      var o = {}; o[f] = x.v; applyLive(part, o, x.src); res.filled.push(names[f] + ' ' + x.v);
    });
    var lr = lrts && lrts.mode === 'live' ? lrts : null;
    if (!lr) res.missing.push('Poor pace, sweeps and rescues: no on-the-road Late RTS read yet');
    else {
      var p = autofill(part, 'pace', lr, full); res.lists.pace = p;
      res.filled.push('Poor pace: ' + p.added.length + ' added, ' + p.updated.length + ' refreshed' + (p.kept.length ? ', ' + p.kept.length + ' dispatch line' + (p.kept.length === 1 ? '' : 's') + ' left alone' : ''));
      if (lr.detect && lr.detect.available) {
        var s = autofill(part, 'sweeps', lr, full), r = autofill(part, 'rescues', lr, full); res.lists.sweeps = s; res.lists.rescues = r;
        res.filled.push('Sweeps: ' + lr.detect.sweepers.length + ' sweeper' + (lr.detect.sweepers.length === 1 ? '' : 's') + ' (' + s.added.length + ' added, ' + s.updated.length + ' refreshed' + (s.kept.length ? ', ' + s.kept.length + ' edited block' + (s.kept.length === 1 ? '' : 's') + ' left alone' : '') + ')');
        res.filled.push('Rescues' + (lr.detect.basisNote ? ' [' + lr.detect.basisNote + ']' : ' [counted by packages]') + ': ' + lr.detect.rescues.length + ' (' + r.added.length + ' added, ' + r.updated.length + ' refreshed' + (r.kept.length ? ', ' + r.kept.length + ' dispatch line' + (r.kept.length === 1 ? '' : 's') + ' left alone' : '') + ')');
      } else res.missing.push('Sweeps and rescues: ' + ((lr.detect && lr.detect.reason) || 'no rescue data'));
      if (lr.openRoutes.length) res.missing.push(lr.openRoutes.length + ' route' + (lr.openRoutes.length === 1 ? ' is' : 's are') + ' still unfinished at the ' + lr.snapClock + ' read; run it again after the last route finishes');
    }
    return res;
  }
  function logicText(res) {
    var out = [];
    if (res.filled.length) out.push('Filled: ' + res.filled.join('; ') + '.');
    if (res.skipped.length) out.push('Skipped (dispatch edited): ' + res.skipped.join('; ') + '.');
    if (res.missing.length) out.push('Missing: ' + res.missing.join('; ') + '.');
    return out.join(' ');
  }

  /* ---------- draft storage (this browser only; per station + date) ---------- */
  var PREFIX = 'brdzLoveLetter:', IMPORT_PREFIX = '';
  /* review build: its own key prefix; on first open of a day it copies the production draft (read-only, production key never written) */
  function setPrefix(p, importFrom) { PREFIX = p; IMPORT_PREFIX = importFrom || ''; }
  function draftKey(st, date) { return PREFIX + st + ':' + date; }
  function emptyPart() { return { vals: {}, src: {}, lbl: {}, seen: {}, mach: {} }; }
  function emptyDraft(st, date) { return { v: 2, st: st, date: date, first: emptyPart(), last: emptyPart(), copied: {} }; }
  /* migration:begin */
  /* old drafts: override on -> its numbers become the Last letter totals (dispatch); the three override keys are dropped; incidents text -> list */
  function migrateDraft(e) {
    var OLD_OVERRIDE_KEYS = ['ovOn', 'ovPickups', 'ovHub'];
    var L = e.last, ov = L.vals.ovOn === '1' || L.vals.ovOn === 1 || L.vals.ovOn === true;
    if (ov) {
      if (t(L.vals.ovPickups) !== '') { L.vals.pickups = t(L.vals.ovPickups); L.src.pickups = 'dispatch'; }
      if (t(L.vals.ovHub) !== '') { L.vals.hub = t(L.vals.ovHub); L.src.hub = 'dispatch'; }
    }
    OLD_OVERRIDE_KEYS.forEach(function (k) { ['vals', 'src', 'lbl', 'seen'].forEach(function (x) { delete L[x][k]; }); });
    if (has(L.vals, 'incidents') && !Array.isArray(L.vals.incidents)) L.vals.incidents = incidentList(L.vals.incidents);
    e.v = 2; return e;
  }
  /* migration:end */
  function parseDraft(raw, st, date) {
    var d = null; try { d = JSON.parse(raw || 'null'); } catch (x) { d = null; }
    var e = emptyDraft(st, date);
    if (!d || typeof d !== 'object') return null;
    ['first', 'last'].forEach(function (k) { var p = d[k] || {}; ['vals', 'src', 'lbl', 'seen', 'mach'].forEach(function (x) { e[k][x] = p[x] && typeof p[x] === 'object' ? p[x] : {}; }); });
    e.copied = d.copied && typeof d.copied === 'object' ? d.copied : {};
    if (d.importedFrom) e.importedFrom = d.importedFrom;
    return migrateDraft(e);
  }
  function loadDraft(store, st, date) {
    var e = null; try { e = parseDraft(store.getItem(draftKey(st, date)), st, date); } catch (x) { e = null; }
    if (e) return e;
    if (IMPORT_PREFIX) { var imp = null; try { imp = parseDraft(store.getItem(IMPORT_PREFIX + st + ':' + date), st, date); } catch (x) { imp = null; } if (imp) { imp.importedFrom = IMPORT_PREFIX; imp.copied = {}; return imp; } }
    return emptyDraft(st, date);
  }
  function saveDraft(store, d) { try { store.setItem(draftKey(d.st, d.date), JSON.stringify(d)); return true; } catch (e) { return false; } }
  function resetDraft(store, st, date) { try { store.removeItem(draftKey(st, date)); } catch (e) {} var d = emptyDraft(st, date); d.noImport = true; return d; }
  function pruneDrafts(store, keepDays, nowMs) {
    var cutoff = dayIn((nowMs || Date.now()) - keepDays * 864e5, 'UTC'), gone = [];
    try { for (var i = store.length - 1; i >= 0; i--) { var k = store.key(i); if (k && k.indexOf(PREFIX) === 0) { var dt = k.slice(PREFIX.length).split(':')[1] || ''; if (dt < cutoff) { store.removeItem(k); gone.push(k); } } } } catch (e) {}
    return gone;
  }
  /* dispatcher typing: the field becomes the dispatcher's and live data never overwrites it */
  function setField(part, f, v) { part.vals[f] = v; part.src[f] = 'dispatch'; }
  /* live data fills only fields dispatch has not touched; remembers what live said for every field */
  function applyLive(part, fields, label) {
    var changed = [];
    Object.keys(fields).forEach(function (f) {
      part.seen[f] = fields[f];
      if (part.src[f] === 'dispatch') return;
      if (part.vals[f] !== fields[f] || part.src[f] !== 'live' || part.lbl[f] !== label) changed.push(f);
      part.vals[f] = fields[f]; part.src[f] = 'live'; part.lbl[f] = label;
    });
    return changed;
  }
  /* applies {f: {v, src}} (firstLiveFields / lastLiveFields shape), one label per field */
  function applyLiveSet(part, set) { var ch = []; Object.keys(set || {}).forEach(function (f) { var o = {}; o[f] = set[f].v; ch = ch.concat(applyLive(part, o, set[f].src)); }); return ch; }
  function useLive(part, f) { if (part.seen[f] === undefined) return false; part.vals[f] = part.seen[f]; part.src[f] = 'live'; return true; }
  /* Last-letter totals: drop the dispatcher's own total so the First letter's value is used again */
  function useFirstTotal(part, f) { delete part.vals[f]; delete part.src[f]; delete part.lbl[f]; return true; }

  var api = { STATIONS: STATIONS, POOR_PACE_CUTOFF: POOR_PACE_CUTOFF, RESCUE_MIN: RESCUE_MIN, STALE_MIN: STALE_MIN, FIRST_DEFAULTS: FIRST_DEFAULTS, LAST_DEFAULTS: LAST_DEFAULTS, REQUIRED: REQUIRED, CHECKLIST: CHECKLIST,
    dayIn: dayIn, todayFor: todayFor, opsDayFor: opsDayFor, hourIn: hourIn, clockIn: clockIn, ordinalDate: ordinalDate, isPoorPace: isPoorPace,
    fmtMinutes: fmtMinutes, paceMinutes: paceMinutes, splitPace: splitPace, paceLine: paceLine, sweepBlocks: sweepBlocks, buildFirst: buildFirst, buildLast: buildLast,
    incidentList: incidentList, addIncident: addIncident, editIncident: editIncident, removeIncident: removeIncident,
    counts: counts, missing: missing, checks: checks, blocking: blocking, parseCsv: parseCsv, objects: objects, unpackSnap: unpackSnap, pickSnapshot: pickSnapshot,
    shortName: shortName, ownName: ownName, detectCrew: detectCrew, sweepLines: sweepLines, rescueLines: rescueLines, paceCands: paceCands,
    liveFromSnapshot: liveFromSnapshot, staleNote: staleNote, morningFromRows: morningFromRows, remindersFromRows: remindersFromRows, letterStatsFromRows: letterStatsFromRows,
    firstLiveFields: firstLiveFields, oreVsTraining: oreVsTraining, lastLiveFields: lastLiveFields, pendingNotes: pendingNotes,
    mergeLines: mergeLines, mergeBlocks: mergeBlocks, paceKey: paceKey, rescueKey: rescueKey, sweepKey: sweepKey, autofill: autofill, runLastLogic: runLastLogic, logicText: logicText,
    setPrefix: setPrefix, draftKey: draftKey, emptyDraft: emptyDraft, migrateDraft: migrateDraft, loadDraft: loadDraft, saveDraft: saveDraft, resetDraft: resetDraft, pruneDrafts: pruneDrafts,
    setField: setField, applyLive: applyLive, applyLiveSet: applyLiveSet, useLive: useLive, useFirstTotal: useFirstTotal };
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LLEngine;
/*ENGINE-END*/
