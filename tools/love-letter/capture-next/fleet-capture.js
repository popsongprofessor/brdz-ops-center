#!/usr/bin/env node
/* Fleet dashboard POST DVIC capture for the Last Love Letter (Dec 14 2026, after Lucy's discovery: fleet-dashboard-discovery.md).
   Clifford (Dec 14, 11:19 PM): POST DVIC = "Fleet dashboard figure compared to pre dvic trip count".

   node fleet-capture.js [DII5|DII4] [--date YYYY-MM-DD] [--json <saved file>] [--rows-file <LetterStats rows.json>] [--port N] [--now ISO]

   LIVE (no --json): needs the shared browser lock held (job fleet-<ST> or fleet). Opens its OWN tab on the Cortex origin, loads the
   Fleet dashboard page (so the same-origin session applies), then makes the same two same-origin GETs the dashboard itself makes:
     GET /fleet-management/api/inspection-stats?startTimestamp=<midnight ET of the ops date, epoch ms>
     GET /fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING
   Never clicks anything, never Save/Submit/Assign/Edit. Closes its tab.
   OFFLINE (--json): reads a saved file instead: {inspectionStats, vehicles} or a probe file {seen:[{u,j}]} (Lucy's probe format), or a DVIC capture
   file that has inspectionStats + vehicles[].stationCode.

   FORMULA (the dashboard card "Today\'s completed DVIC & VSA", from the page bundle): for every vehicle, count the DISTINCT
   (reporterId + "-" + serviceAreaId) pairs in its PRE_TRIP_DVIC details (= pre) and POST_TRIP_DVIC details (= post); sum per station.
   Station = the vehicle\'s home station (vehicles[].serviceStation.stationCode, or stationCode in a DVIC capture), which is what the
   dashboard\'s station filter uses. Not vans and not a percent.

   DAY: the ops date is the station-local date, except before 3:00 AM station-local, which counts as the previous day (the 1 AM catch-up).
   startTimestamp = MIDNIGHT EASTERN of that ops date for BOTH stations, because that is what the dashboard itself sends (browser zone ET)
   and the response is DSP-wide; using Central midnight for DII4 would be a different window than the dashboard card.
   Limits: the API has no end time, so a read returns everything since startTimestamp. After midnight ET the dashboard rolls to the new day;
   whether passing the previous day\'s midnight still returns only that day was NOT tested. The 1 AM ET catch-up is after midnight ET, and
   DII4\'s 1 AM CT catch-up is 2 AM ET. Run the catch-up only if it reproduces the evening figures; otherwise keep the 10-11 PM read.

   OUTPUT: prints, never writes, the LetterStats plan per station: metric fleet_post_trip, value = post-trip count, total = pre-trip count,
   note "Fleet dashboard: P of Q pre-trip". Prints counts only: no VINs, names, reporter ids or phones.
   Exit 0 plan printed, 2 usage, 3 LetterStats tab missing, 4 refused / no lock / sign-in needed, 1 error. */
'use strict';
const fs = require('fs');
const S = require('./letterstats-lib.js');
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const ET = 'America/New_York';
const OPS_CUTOFF_HOUR = 3;
const DASH_URL = 'https://logistics.amazon.com/fleet-management?navMenuVariant=external';
const VEH_URL = '/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING';

function localParts(ms, tz) {
  const p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
  return { date: p.year + '-' + p.month + '-' + p.day, hour: +p.hour };
}
function addDays(d, n) { return new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
function opsDate(st, ms) { const p = localParts(ms, TZ[st]); return p.hour < OPS_CUTOFF_HOUR ? addDays(p.date, -1) : p.date; }
/* epoch ms of midnight in tz on date d (DST-safe: tries the offsets that US zones use) */
function midnight(d, tz) {
  for (const off of ['-05:00', '-04:00', '-06:00']) { const ms = Date.parse(d + 'T00:00:00' + off); const p = localParts(ms, tz); const h = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms)); if (p.date === d && h === '00:00') return ms; }
  throw new Error('cannot find midnight for ' + d);
}
const startTimestampFor = d => midnight(d, ET);

/* ---- input normalisation ---- */
function vehicleList(v) { return Array.isArray(v) ? v : (v && v.data && Array.isArray(v.data.vehicles) ? v.data.vehicles : (v && Array.isArray(v.vehicles) ? v.vehicles : [])); }
function homeStation(v) { const s = v.serviceStation; if (s && typeof s === 'object') return s.stationCode || ''; if (typeof s === 'string') return s; return v.stationCode || ''; }
function normalize(j) {
  if (!j || typeof j !== 'object') return null;
  if (Array.isArray(j.seen)) {
    const a = j.seen.find(s => /inspection-stats/.test(s.u)), b = j.seen.find(s => /api\/vehicles/.test(s.u));
    return a && b ? { inspectionStats: a.j, vehicles: b.j, statsUrl: a.u } : null;
  }
  if (j.inspectionStats) return { inspectionStats: j.inspectionStats, vehicles: j.vehicles, statsUrl: j.statsUrl || '' };
  if (Array.isArray(j.inspectionsStatList)) return null;   // inspection-stats alone: no vehicle list to split by station
  return null;
}

/* ---- the dashboard formula ---- */
function distinctPairs(stat) { return stat && Array.isArray(stat.inspectionDetails) ? new Set(stat.inspectionDetails.map(x => x.reporterId + '-' + x.serviceAreaId)).size : 0; }
function dashboardCounts(input) {
  const list = (input.inspectionStats && input.inspectionStats.inspectionsStatList) || [];
  const home = {}; vehicleList(input.vehicles).forEach(v => { if (v && v.vin) home[v.vin] = homeStation(v); });
  const out = { ALL: { pre: 0, post: 0, remaining: 0 }, unknownStation: 0, vehiclesWithStats: list.length };
  list.forEach(e => {
    const t = {}; (e.inspectionStats || []).forEach(s => { t[s.inspectionType] = s; });
    const a = distinctPairs(t.PRE_TRIP_DVIC), b = distinctPairs(t.POST_TRIP_DVIC), r = a > b ? a - b : 0;
    const st = home[e.vehicleIdentifier] || '?';
    if (!out[st]) out[st] = { pre: 0, post: 0, remaining: 0 };
    [out.ALL, out[st]].forEach(o => { o.pre += a; o.post += b; o.remaining += r; });
    if (st === '?') out.unknownStation++;
  });
  return out;
}

/* Build the LetterStats row for one station. Returns {ok,row,counts,reason}. */
function stationRow(st, counts, date, asOfMs) {
  const c = counts[st];
  if (!c || !c.pre) return { ok: false, reason: 'no pre-trip DVIC counted for ' + st + ' (capture incomplete or wrong day)' };
  if (c.post > c.pre) return { ok: false, reason: st + ' post-trip count (' + c.post + ') is more than its pre-trip count (' + c.pre + ')' };
  const row = S.makeRow({ station: st, date, metric: 'fleet_post_trip', value: String(c.post), total: String(c.pre), asOf: new Date(asOfMs).toISOString(), source: 'fleet-dashboard', note: 'Fleet dashboard: ' + c.post + ' of ' + c.pre + ' pre-trip' });
  return { ok: true, row, counts: c };
}
module.exports = { dashboardCounts, normalize, opsDate, startTimestampFor, midnight, stationRow, TZ };

if (require.main === module) {
  const a = process.argv.slice(2), only = a.find(x => /^DII[45]$/.test(x));
  const opt = k => { const i = a.indexOf('--' + k); return i < 0 ? '' : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : ''); };
  const stations = only ? [only] : ['DII5', 'DII4'];
  const now = opt('now') ? Date.parse(opt('now')) : Date.now();
  const refuse = (m, code) => { console.log('REFUSED: ' + m + '. Nothing written.'); process.exit(code || 4); };

  async function liveRead(startTs) {
    const L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
    if (!L.readLock()) { console.log('NO BROWSER LOCK HELD: take it first (job fleet). Nothing done.'); process.exit(4); }
    const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
    const br = await CDP.connect({ port: opt('port') ? +opt('port') : undefined });
    const tab = await br.openTab();
    try {
      await tab.navigate(DASH_URL);
      await new Promise(r => setTimeout(r, 8000));
      const href = await tab.url(); let hu = null; try { hu = new URL(href); } catch (e) {}
      if (!hu || hu.host !== 'logistics.amazon.com' || /signin|\/ap\/|login/i.test(hu.pathname)) { console.log('SIGN-IN NEEDED: the Fleet page is not signed in. Nothing written.'); process.exit(4); }
      const expr = '(async function(){ var g = async function(u){ var r = await fetch(u, { credentials: "same-origin", cache: "no-store" }); if (!r.ok) throw new Error("HTTP " + r.status + " " + u.split("?")[0]); return r.json(); };' +
        ' var s = await g("/fleet-management/api/inspection-stats?startTimestamp=' + startTs + '"); var v = await g(' + JSON.stringify(VEH_URL) + '); return JSON.stringify({ inspectionStats: s, vehicles: v }); })()';
      const txt = await tab.evaluate(expr, 60000);
      if (!txt) throw new Error('the page returned nothing');
      return JSON.parse(txt);
    } finally { await tab.close(); await br.close(); }
  }

  (async () => {
    if (!isFinite(now)) { console.error('bad --now'); process.exit(2); }
    const dates = {}; stations.forEach(st => { dates[st] = opt('date') || opsDate(st, now); });
    if (stations.some(st => !/^\d{4}-\d{2}-\d{2}$/.test(dates[st]))) { console.error('bad --date'); process.exit(2); }
    if (stations.length === 2 && dates.DII5 !== dates.DII4 && !opt('date')) console.log('NOTE: the two stations are on different ops dates (' + dates.DII5 + ' / ' + dates.DII4 + '); run one station at a time.');
    const opsD = dates[stations[0]], startTs = startTimestampFor(opsD);

    let raw, asOf = now;
    if (opt('json')) { try { raw = JSON.parse(fs.readFileSync(opt('json'), 'utf8')); } catch (e) { refuse('file is missing or not JSON'); } if (raw && raw.capturedAt && isFinite(Date.parse(raw.capturedAt))) asOf = Date.parse(raw.capturedAt); }
    else raw = await liveRead(startTs);
    const input = normalize(raw);
    if (!input) refuse('no inspection-stats + vehicle list found in the data (a DVIC capture without vehicles cannot be split by station)');
    if (!vehicleList(input.vehicles).length) refuse('vehicle list is empty');
    if (!((input.inspectionStats || {}).inspectionsStatList || []).length) refuse('inspection-stats is empty');
    if (input.statsUrl) { const m = /startTimestamp=(\d+)/.exec(input.statsUrl); if (m && +m[1] !== startTs) refuse('the saved inspection-stats was read with startTimestamp ' + new Date(+m[1]).toISOString() + ', not midnight ET of ' + opsD); }

    const counts = dashboardCounts(input);
    console.log('FLEETDASH ' + opsD + ' (startTimestamp ' + startTs + ' = midnight ET): All pre ' + counts.ALL.pre + ' / post ' + counts.ALL.post +
      ['DII5', 'DII4'].map(st => '; ' + st + ' pre ' + ((counts[st] || {}).pre || 0) + ' / post ' + ((counts[st] || {}).post || 0)).join('') + (counts['?'] ? '; ' + counts['?'].vehiclesWithStats + ' vehicles with stats have no home station' : ''));
    if (counts.ALL.pre !== ((counts.DII5 || {}).pre || 0) + ((counts.DII4 || {}).pre || 0) || counts.ALL.post !== ((counts.DII5 || {}).post || 0) + ((counts.DII4 || {}).post || 0)) console.log('WARNING: station counts do not add up to All (some vehicles have no DII4/DII5 home station). Check before writing.');

    let got;
    if (opt('rows-file')) got = { missing: false, rows: JSON.parse(fs.readFileSync(opt('rows-file'), 'utf8')) };
    else if (opt('no-sheet-read')) got = { missing: false, rows: [] };
    else { try { got = await S.fetchRows(); } catch (e) { console.log('Could not read LetterStats: ' + e.message + '. Plans below assume an empty tab.'); got = { missing: false, rows: [], unread: true }; } }
    if (got.missing) { console.log('LetterStats tab not found. Create it first (see LUCY-HANDOFF.md). Nothing written.'); process.exit(3); }
    let bad = 0;
    for (const st of stations) {
      const r = stationRow(st, counts, dates[st], asOf);
      if (!r.ok) { console.log('REFUSED ' + st + ': ' + r.reason + '. Do NOT write a LetterStats row for ' + st + '.'); bad++; continue; }
      console.log(S.planText(S.planWrite(got.rows, r.row), st + ' ' + dates[st] + ' fleet_post_trip'));
    }
    process.exit(bad && bad === stations.length ? 4 : 0);
  })().catch(e => { console.error('fleet-capture failed: ' + e.message); process.exit(1); });
}
