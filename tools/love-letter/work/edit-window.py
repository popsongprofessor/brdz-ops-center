
def rep(p, old, new, cnt=1):
    s=open(p).read(); assert s.count(old)==cnt, (p, old[:60], s.count(old)); s=s.replace(old,new); open(p,'w').write(s)
rep('onroad-lib.js', "const PRE_WINDOW = {", """// Dec 14 2026 (Love Letter): after the core window, keep running until every CX route is finished or 1:00 AM station time, whichever is first.
// Runs after midnight belong to the PREVIOUS ops day (opsDate). onroad-prep.js reads the published live row to know "every route finished".
const LATE_TAIL_END_MIN = 60;                           // 1:00 AM station time (minutes after midnight, next calendar day)
const PRE_WINDOW = {""")
rep('onroad-lib.js', """function windowStatus(st, ms) {
  const p = parts(ms, TZ[st]), w = WINDOW[st];
  const nr = noRouteDay(p.date);
  return { station: st, date: p.date, min: p.min, local: clockTxt(ms, TZ[st]), inWindow: !nr && p.min >= w[0] && p.min <= w[1], noRoute: nr,
    earlyNoPace: p.min < EARLY_NO_PACE_UNTIL, windowTxt: '12:15 PM to ' + (st === 'DII5' ? '10:30 PM ET' : '11:00 PM CT') };
}""", """// ops day of a moment: station-local date, except 12:00-12:59 AM belongs to the day before (late tail of the on-road window)
function opsDate(st, ms) { const p = parts(ms, TZ[st]); return p.min < LATE_TAIL_END_MIN ? parts(ms - (p.min + 1) * 60000, TZ[st]).date : p.date; }
// opts.allFinished = the newest published live row for this ops day has every CX route finished (ends the late tail early)
function windowStatus(st, ms, opts) {
  const p = parts(ms, TZ[st]), w = WINDOW[st], d = opsDate(st, ms);
  const nr = noRouteDay(d), core = p.min >= w[0] && p.min <= w[1], tail = !core && (p.min > w[1] || p.min < LATE_TAIL_END_MIN), allDone = !!(opts && opts.allFinished);
  return { station: st, date: d, min: p.min, local: clockTxt(ms, TZ[st]), inWindow: !nr && (core || (tail && !allDone)), lateTail: tail, allFinished: allDone, noRoute: nr,
    earlyNoPace: !tail && p.min < EARLY_NO_PACE_UNTIL, windowTxt: '12:15 PM to ' + (st === 'DII5' ? '10:30 PM ET' : '11:00 PM CT') + ', then until every route is finished or 1:00 AM' };
}
// true when the newest ok live Snapshots row (rows = header + data arrays, as fetchTab returns) for st + date has every CX route finished
function allFinishedFromRows(rows, st, date) {
  if (!rows || rows.length < 2) return false;
  const h = rows[0].map(x => String(x).trim()), ix = k => h.indexOf(k);
  const cand = rows.slice(1).filter(r => r[ix('station')] === st && r[ix('date')] === date && r[ix('mode')] === 'live' && String(r[ix('status')]).toLowerCase() === 'ok')
    .sort((a, b) => (Date.parse(b[ix('pulledAt')]) || 0) - (Date.parse(a[ix('pulledAt')]) || 0));
  if (!cand.length) return false;
  const r = cand[0], n = +r[ix('parts')] || 1; let j = ''; for (let i = 1; i <= n; i++) j += r[ix('json' + i)] || '';
  let s; try { s = JSON.parse(j); } catch (e) { return false; }
  const cx = (s.routes || []).filter(o => !o.addon);
  return cx.length > 0 && cx.every(o => o.live && o.live.finished);
}""")
rep('onroad-lib.js', "nowMs, parts, clockTxt, noRouteDay, windowStatus,", "nowMs, parts, clockTxt, noRouteDay, windowStatus, opsDate, allFinishedFromRows, LATE_TAIL_END_MIN,")
rep('onroad-prep.js', "  const stations = L.ST_LIST.map(st => L.windowStatus(st, now));", """  let stations = L.ST_LIST.map(st => L.windowStatus(st, now));
  // Dec 14 2026 (Love Letter): in the late tail (after the core window, until 1:00 AM) stop as soon as the published live row shows every route finished
  if (stations.some(w => w.lateTail && !w.noRoute)) {
    let snapRows = null; try { snapRows = await L.fetchTab(L.SHEET_ID, 'Snapshots'); } catch (e) { snapRows = null; }
    if (snapRows) stations = stations.map(w => w.lateTail ? L.windowStatus(w.station, now, { allFinished: L.allFinishedFromRows(snapRows, w.station, w.date) }) : w);
  }""")
rep('onroad-prep.js', "-> ${w.noRoute ? 'NO-ROUTE DAY (' + w.noRoute + ')' : w.inWindow ? 'IN WINDOW' : 'outside window'}", "-> ${w.noRoute ? 'NO-ROUTE DAY (' + w.noRoute + ')' : w.inWindow ? (w.lateTail ? 'IN WINDOW (late tail, ops day ' + w.date + ')' : 'IN WINDOW') : (w.allFinished ? 'every route finished (late tail ends)' : 'outside window')}")
rep('onroad-post.js', "const now = L.nowMs(), tz = L.TZ[st], today = L.parts(now, tz).date,", "const now = L.nowMs(), tz = L.TZ[st], today = L.opsDate(st, now),")
rep('onroad-post.js', "if (L.parts(capEnd, tz).date !== today) refuse('capture date ' + L.parts(capEnd, tz).date + ' is not today", "if (L.opsDate(st, capEnd) !== today) refuse('capture date ' + L.opsDate(st, capEnd) + ' is not today")
rep('onroad-ctx.js', "const date = L.parts(L.nowMs(), L.TZ[st]).date,", "const date = L.opsDate(st, L.nowMs()),")
rep('onroad-requests.js', "today = L.parts(now, tz).date, work", "today = L.opsDate(st, now), work")
rep('onroad-capture.js', "dates[s] = opt('day', dates[s] || L.parts(now, L.TZ[s]).date);", "dates[s] = opt('day', dates[s] || L.opsDate(s, now));")
rep('onroad-request-check.js', "const tz = L.TZ[st], today = L.parts(now, tz).date, w = L.windowStatus(st, now);", "const tz = L.TZ[st], today = L.opsDate(st, now), w = L.windowStatus(st, now);")
rep('onroad-history.js', "stationDate: L.parts(opts.capEnd, L.TZ[st]).date,", "stationDate: L.opsDate(st, opts.capEnd),")
rep('build-snapshot.js', "  const day = C.localParts(now, C.CFG.STATIONS[station].tz).date;", """  // Dec 14 2026 (Love Letter): live runs after midnight (late tail, until 1:00 AM) belong to the previous ops day; --day overrides
  const day = arg('day') || (mode === 'live' ? require('./onroad-lib.js').opsDate(station, now) : C.localParts(now, C.CFG.STATIONS[station].tz).date);""")
print('ok')
