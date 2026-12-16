// @ts-nocheck
/* Ported from the live Love Letter block. */
export const LLEngine = (function () {
  'use strict';
  var STATIONS = { DII5: { tz: 'America/New_York', zone: 'ET' }, DII4: { tz: 'America/Chicago', zone: 'CT' } };
  var POOR_PACE_CUTOFF = 60;                       // Clifford, Dec 11 2026: MORE than 60 min behind plan at finish
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var FIRST_DEFAULTS = { routes: '', c0: '', ld: '', sweeps: '', fdt: '', vto: '', buds: '', budNote: '', pickups: '', hub: '',
    early: '', late: '', ncns: '', lateArr: '', staging: 'Staging on time', lastVan: '', sched: 'Scheduling Updated' };
  var LAST_DEFAULTS = { endLine: 'Everyone ended work. All routes at 0 min.', ney: '', neyTail: ', called and coached', dvic: '', rts: '', rtsTail: ' - RTS team alerted',
    done: '', edv: '0', signin: '0', phones: '0', roster: '0', incidents: '', pace: '', sweeps: '', rescues: '', ovOn: '0', ovPickups: '', ovHub: '' };
  var REQUIRED = {
    First: [['routes', 'Total routes'], ['c0', 'C0 (cycle 0)'], ['sweeps', 'SWEEPS'], ['vto', 'VTO spots'], ['buds', 'BUDs given'], ['pickups', 'Pickups'], ['hub', 'HUB stops'], ['lastVan', 'Last van to leave']],
    Last: [['ney', 'Netradyne hits'], ['dvic', 'POST DVIC'], ['rts', 'Packages RTS'], ['done', 'Pickups completed']]
  };
  var CHECKLIST = [['edv', 'All EDVs Charging'], ['signin', 'Sign-in sheet uploaded'], ['phones', 'Phones charging'], ['roster', 'Rostering/Sign out sheet complete']];

  function t(s) { return s === undefined || s === null ? '' : String(s).trim(); }
  function blank(s) { return t(s) === '' ? '__' : t(s); }
  function orNA(s) { return t(s) === '' ? 'N/A' : t(s); }
  function nz(s) { return t(s) !== '' && t(s) !== '0'; }
  function num(s) { var n = parseInt(t(s), 10); return isNaN(n) ? null : n; }

  /* ---------- dates & times ---------- */
  function dayIn(ms, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
  function todayFor(st, ms) { return dayIn(ms === undefined ? Date.now() : ms, STATIONS[st].tz); }
  function hourIn(ms, tz) { var h = +new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)); return h % 24; }
  function clockIn(ms, tz) { var d = new Date(ms); return isNaN(d) ? '' : new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d); }
  function ordinal(n) { var v = n % 100; if (v >= 11 && v <= 13) return n + 'th'; return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'); }
  function ordinalDate(iso) { var p = String(iso || '').split('-'); if (p.length !== 3) return t(iso); return MONTHS[+p[1] - 1] + ' ' + ordinal(+p[2]) + ', ' + (+p[0]); }
  function clockMinutes(s) {
    var m = t(s).match(/^(\d{1,2}):(\d{2})\s*([AaPp])\.?\s*[Mm]?\.?$/);
    if (!m) return null;
    var h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
    if (h < 1 || h > 12 || mi > 59) return null;
    h = h % 12; if (m[3].toLowerCase() === 'p') h += 12;
    return h * 60 + mi;
  }
  /* minutes behind = completed time of the last completed stop - time assigned to the last stop in the route sequence.
     Wraps around midnight: the answer is always the nearest signed difference (-12h..+12h). */
  function behindMinutes(plannedLast, completedLast) {
    var p = clockMinutes(plannedLast), c = clockMinutes(completedLast);
    if (p === null || c === null) return null;
    var d = c - p;
    if (d < -720) d += 1440;
    if (d > 720) d -= 1440;
    return d;
  }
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

  /* ---------- sweeps ---------- */
  function sweepBlocks(text) {
    var lines = String(text || '').split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l !== ''; });
    var heads = lines.filter(function (l) { return /^SWEEPS?\b/i.test(l); });
    var n = heads.filter(function (l) { return /\(/.test(l); }).length;
    if (n === 0 && heads.length > 0) {
      var sw = {};
      lines.forEach(function (l) { var m = l.match(/^(.+?)\s*(?:>|->|→)\s*.+$/); if (m && !/^SWEEPS?\b/i.test(l)) sw[m[1].trim()] = true; });
      n = Object.keys(sw).length;
    }
    return n;
  }

  /* ---------- the letters (one standard format for DII5 and DII4) ---------- */
  function val(part, defs, f) { return part && Object.prototype.hasOwnProperty.call(part, f) ? part[f] : defs[f]; }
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
  /* Pickups total and HUB come from the First letter unless dispatch turned the override on. */
  function counts(lastVals, firstVals) {
    var gl = getter(lastVals, LAST_DEFAULTS), gf = getter(firstVals, FIRST_DEFAULTS), ov = gl('ovOn') === '1';
    return { overridden: ov, firstTotal: t(gf('pickups')), firstHub: t(gf('hub')),
      total: ov ? t(gl('ovPickups')) : t(gf('pickups')), hub: ov ? t(gl('ovHub')) : t(gf('hub')) };
  }
  function dvicText(s) { s = t(s); return /^\d+(\.\d+)?$/.test(s) ? s + '%' : s; }
  function buildLast(lastVals, firstVals, dateIso) {
    var g = getter(lastVals, LAST_DEFAULTS), c = counts(lastVals, firstVals), out = [];
    out.push('**Last Love Letter + ' + ordinalDate(dateIso) + '**');
    out.push('');
    out.push(blank(g('endLine')));
    out.push(blank(g('ney')) + ' Netradyne hits' + g('neyTail'));
    out.push(blank(dvicText(g('dvic'))) + ' POST DVIC completed');
    out.push(blank(g('rts')) + ' packages RTS' + g('rtsTail'));
    out.push(blank(g('done')) + '/' + blank(c.total) + ' pickups successfully completed.');
    out.push(blank(c.hub) + ' HUB deliveries completed');
    CHECKLIST.forEach(function (x) { if (g(x[0]) === '1') out.push(x[1]); });
    out.push('');
    out.push('INCIDENTS');
    out.push(orNA(g('incidents')));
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

  /* ---------- consistency checks ---------- */
  function missing(kind, vals) {
    var defs = kind === 'First' ? FIRST_DEFAULTS : LAST_DEFAULTS, g = getter(vals, defs);
    return REQUIRED[kind].filter(function (r) { return t(g(r[0])) === ''; }).map(function (r) { return r[1]; });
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
      if (!mf.length) add('ok', 'All required First letter fields are filled.');
      return out;
    }
    var gl = getter(lastVals, LAST_DEFAULTS), c = counts(lastVals, firstVals);
    var ml = missing('Last', lastVals);
    if (c.firstTotal === '' || c.firstHub === '') add('bad', 'The First letter has no ' + (c.firstTotal === '' && c.firstHub === '' ? 'pickups or HUB count' : c.firstTotal === '' ? 'pickups count' : 'HUB count') + '. Fill it on the First letter so the two letters match.');
    if (c.overridden) {
      if (c.total === '' || c.hub === '') ml.push('Override pickups total / HUB');
      add('warn', 'Override is on: this letter says ' + blank(c.total) + ' pickups and ' + blank(c.hub) + ' HUB, the First letter said ' + blank(c.firstTotal) + ' and ' + blank(c.firstHub) + '. Explain the change under INCIDENTS.');
    } else if (c.firstTotal !== '' && c.firstHub !== '') add('ok', 'Pickups total (' + c.firstTotal + ') and HUB (' + c.firstHub + ') match the First letter.');
    var done = num(gl('done')), total = num(c.total);
    if (done !== null && total !== null) {
      if (done < total) add('warn', 'Pickups completed is ' + done + ' of ' + total + '. Say why under INCIDENTS.');
      else if (done > total) add('bad', 'Pickups completed (' + done + ') is more than the total (' + total + ').');
      else add('ok', 'All ' + total + ' pickups completed.');
    }
    var fs = num(gf('sweeps')) || 0, blocks = sweepBlocks(gl('sweeps'));
    if (blocks !== fs) add('warn', 'The First letter said ' + fs + ' SWEEPS but this letter has ' + blocks + ' sweeper block' + (blocks === 1 ? '' : 's') + '. Fix one, or explain the change.');
    else add('ok', 'Sweeper blocks (' + blocks + ') match the First letter\'s SWEEPS.');
    var pace = splitPace(gl('pace'));
    add('info', pace.kept.length + ' driver' + (pace.kept.length === 1 ? '' : 's') + ' in POOR PACE (over ' + POOR_PACE_CUTOFF + ' min behind, longest first).');
    if (pace.dropped.length) add('warn', 'Left out of POOR PACE (' + POOR_PACE_CUTOFF + ' min or less): ' + pace.dropped.join('; ') + '.');
    if (pace.unreadable.length) add('warn', pace.unreadable.length + ' poor-pace line' + (pace.unreadable.length === 1 ? ' has' : 's have') + ' no time like 1h 20m, so ' + (pace.unreadable.length === 1 ? 'it was' : 'they were') + ' kept unsorted at the end: ' + pace.unreadable.join('; ') + '.');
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
  function unpackSnap(row) { var parts = +row.parts || 1, ch = []; for (var i = 1; i <= parts; i++) ch.push(row['json' + i] || ''); try { return JSON.parse(ch.join('')); } catch { return null; } }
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
  /* What the Late RTS snapshot can tell the Last letter. Only CX routes (no add-ons). behindMin on a FINISHED route is exactly
     Clifford's rule: completed time of the last completed stop vs planned time of the last stop in the planned sequence. */
  function liveFromSnapshot(snap) {
    if (!snap || !snap.routes) return null;
    var routes = snap.routes.filter(function (r) { return !r.addon; });
    var tz = (STATIONS[snap.station] || STATIONS.DII5).tz;
    var done = routes.filter(function (r) { return r.live && r.live.finished; });
    var open = routes.filter(function (r) { return !(r.live && r.live.finished); });
    var deps = routes.map(function (r) { return +r.dep || 0; }).filter(Boolean);
    var poor = done.filter(function (r) { return isPoorPace(r.live.behindMin); }).map(function (r) {
      var d = driversOf(r); return { code: r.code, drivers: d, driver: d[0] || '', behind: r.live.behindMin, multi: d.length > 1 };
    }).sort(function (a, b) { return b.behind - a.behind; });
    var notPoor = done.filter(function (r) { return r.live.behindMin !== null && r.live.behindMin !== undefined && !isPoorPace(r.live.behindMin); }).length;
    var onRoadBehind = open.filter(function (r) { return r.live && isPoorPace(r.live.behindMin); }).map(function (r) { return { code: r.code, driver: driversOf(r).join(' + '), behind: r.live.behindMin }; });
    var multi = routes.filter(function (r) { return driversOf(r).length > 1; }).map(function (r) { return { code: r.code, drivers: driversOf(r), finished: !!(r.live && r.live.finished) }; });
    return { station: snap.station, date: snap.date, mode: snap.mode, pulledAt: msOf(snap.pulledAt), snapClock: clockIn(msOf(snap.pulledAt), tz) + ' ' + ((STATIONS[snap.station] || {}).zone || ''),
      routes: routes.length, done: done.length, openRoutes: open.map(function (r) { return r.code; }), lastDep: deps.length ? Math.max.apply(null, deps) : 0,
      lastDepClock: deps.length ? clockIn(Math.max.apply(null, deps), tz) : '', poor: poor, notPoor: notPoor, onRoadBehind: onRoadBehind, multi: multi };
  }
  function hm(s) { var m = t(s).match(/^(\d{1,2}):(\d{1,2})/); return m ? (+m[1]) * 60 + (+m[2]) : -1; }
  function fmtHm(s) { var m = t(s).match(/^(\d{1,2}):(\d{1,2})/); return m ? (+m[1]) + ':' + ('0' + (+m[2])).slice(-2) : t(s); }
  /* Morning Count: latest 'routes' row for the date (counts only). */
  function morningFromRows(rows, date) {
    var c = rows.filter(function (r) { return r.date === date && String(r.update_type).toLowerCase() === 'routes'; })
      .sort(function (a, b) { return hm(b.update_time_local) - hm(a.update_time_local); });
    if (!c.length) return null;
    var r = c[0];
    return { time: fmtHm(r.update_time_local), routes: t(r.routes), bud: t(r.bud), lead_da: t(r.lead_da), training: t(r.training) };
  }
  /* fields the First letter can take straight from Morning Count */
  function firstLiveFields(mc) {
    if (!mc) return {};
    var out = {}, map = { routes: 'routes', ld: 'lead_da', fdt: 'training', buds: 'bud' };
    Object.keys(map).forEach(function (f) { if (t(mc[map[f]]) !== '') out[f] = t(mc[map[f]]); });
    return out;
  }

  /* ---------- draft storage (this browser only; per station + date) ---------- */
  var PREFIX = 'brdzLoveLetter:';
  function draftKey(st, date) { return PREFIX + st + ':' + date; }
  function emptyDraft(st, date) { return { v: 1, st: st, date: date, first: { vals: {}, src: {}, lbl: {}, seen: {} }, last: { vals: {}, src: {}, lbl: {}, seen: {} }, copied: {} }; }
  function loadDraft(store, st, date) {
    var d = null;
    try { d = JSON.parse(store.getItem(draftKey(st, date)) || 'null'); } catch { d = null; }
    var e = emptyDraft(st, date);
    if (!d || typeof d !== 'object') return e;
    ['first', 'last'].forEach(function (k) { var p = d[k] || {}; ['vals', 'src', 'lbl', 'seen'].forEach(function (x) { e[k][x] = p[x] && typeof p[x] === 'object' ? p[x] : {}; }); });
    e.copied = d.copied && typeof d.copied === 'object' ? d.copied : {};
    return e;
  }
  function saveDraft(store, d) { try { store.setItem(draftKey(d.st, d.date), JSON.stringify(d)); return true; } catch { return false; } }
  function resetDraft(store, st, date) { try { store.removeItem(draftKey(st, date)); } catch {} return emptyDraft(st, date); }
  function pruneDrafts(store, keepDays, nowMs) {
    var cutoff = dayIn((nowMs || Date.now()) - keepDays * 864e5, 'UTC'), gone = [];
    try { for (var i = store.length - 1; i >= 0; i--) { var k = store.key(i); if (k && k.indexOf(PREFIX) === 0) { var dt = k.split(':')[2] || ''; if (dt < cutoff) { store.removeItem(k); gone.push(k); } } } } catch {}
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
      if (part.vals[f] !== fields[f] || part.src[f] !== 'live') changed.push(f);
      part.vals[f] = fields[f]; part.src[f] = 'live'; part.lbl[f] = label;
    });
    return changed;
  }
  function useLive(part, f) { if (part.seen[f] === undefined) return false; part.vals[f] = part.seen[f]; part.src[f] = 'live'; return true; }

  var api = { STATIONS: STATIONS, POOR_PACE_CUTOFF: POOR_PACE_CUTOFF, FIRST_DEFAULTS: FIRST_DEFAULTS, LAST_DEFAULTS: LAST_DEFAULTS, REQUIRED: REQUIRED, CHECKLIST: CHECKLIST,
    dayIn: dayIn, todayFor: todayFor, hourIn: hourIn, clockIn: clockIn, ordinalDate: ordinalDate, clockMinutes: clockMinutes, behindMinutes: behindMinutes, isPoorPace: isPoorPace,
    fmtMinutes: fmtMinutes, paceMinutes: paceMinutes, splitPace: splitPace, paceLine: paceLine, sweepBlocks: sweepBlocks, buildFirst: buildFirst, buildLast: buildLast,
    counts: counts, missing: missing, checks: checks, blocking: blocking, parseCsv: parseCsv, objects: objects, unpackSnap: unpackSnap, pickSnapshot: pickSnapshot,
    shortName: shortName, liveFromSnapshot: liveFromSnapshot, morningFromRows: morningFromRows, firstLiveFields: firstLiveFields,
    draftKey: draftKey, emptyDraft: emptyDraft, loadDraft: loadDraft, saveDraft: saveDraft, resetDraft: resetDraft, pruneDrafts: pruneDrafts, setField: setField, applyLive: applyLive, useLive: useLive };
  return api;
})();
