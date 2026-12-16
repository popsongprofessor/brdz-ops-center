#!/usr/bin/env node
/* Build a Late RTS snapshot from a Cortex capture + driver context.
   node build-snapshot.js --station DII5 --mode pre --capture cap.json --context ctx.json [--out snap.json] [--sheet-row row.json] [--fail "reason"]
   - capture: output of capture-cortex READ (saved by Lucy's browser run)
   - context: { history, standups, standupsAvailable, stationLL? } from sheet-store.contextFromSheets (scorecard + sign-out, via the Sheets connector)
   - --sheet-row: packed Snapshots tab row (plus lastFailure merge against --previous if a failed pull would overwrite a good one)
   - --previous: existing Snapshots tab as JSON array of rows (header + data), used only with --fail or to replace the same station+date+mode row
   Prints counts only. Deletes nothing; delete the capture file yourself after the run (it holds driver names). */
const fs = require('fs');
const C = require('./late-rts-core.js');
const S = require('./sheet-store.js');
const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const station = arg('station'), mode = arg('mode', 'pre');
if (!C.CFG.STATIONS[station] || !['pre', 'live'].includes(mode)) { console.error('usage: --station DII5|DII4 --mode pre|live'); process.exit(2); }
(async () => {
  // Live runs use the CAPTURE time (the newest route-details capture in the file), not the build time, so pulledAt is when Cortex was read.
  // --now <ms|ISO> overrides (tests). Pre-loadout and --fail runs use the clock.
  let now = Date.now();
  if (arg('now')) { const n = Number(arg('now')); now = isFinite(n) && n > 1e11 ? n : Date.parse(String(arg('now'))); }
  else if (mode === 'live' && arg('capture') && !arg('fail')) {
    try { const c0 = JSON.parse(fs.readFileSync(arg('capture'), 'utf8')); const ts = Object.values(c0.details || {}).map(d => +d.capturedAt).filter(t => t > 1e11); if (ts.length) now = Math.max.apply(null, ts); } catch (e) {}
  }
  // Dec 14 2026 (Love Letter): live runs after midnight (late tail, until 1:00 AM) belong to the previous ops day; --day overrides
  const day = arg('day') || (mode === 'live' ? require('./onroad-lib.js').opsDate(station, now) : C.localParts(now, C.CFG.STATIONS[station].tz).date);
  const prev = arg('previous') ? JSON.parse(fs.readFileSync(arg('previous'), 'utf8')) : [S.SNAP_HEAD.slice()];
  let snap;
  if (arg('fail')) snap = { v: 1, station, date: day, mode, status: 'failed', pulledAt: now, reason: String(arg('fail')) };
  else {
    const cap = JSON.parse(fs.readFileSync(arg('capture'), 'utf8'));
    const ctx = arg('context') ? JSON.parse(fs.readFileSync(arg('context'), 'utf8')) : {};
    if (arg('station-ll')) { const [la, ln] = String(arg('station-ll')).split(',').map(Number); if (!isNaN(la) && !isNaN(ln)) ctx.stationLL = { lat: la, lng: ln }; }
    const raw = { station, day, mode, pulledAt: now, routes: cap.routes, drivers: cap.drivers, details: cap.details, positions: cap.positions };
    snap = C.buildSnapshot(raw, ctx, now);
    console.log(JSON.stringify({ station, mode, date: day, routes: snap.summary.cxRoutes, high: snap.summary.high, watch: snap.summary.watch,
      zones: snap.zones.length, clockIn: snap.sources.clockIn, historyMatched: snap.sources.historyMatched, missingDetails: snap.missingDetails.length }));
  }
  if (arg('fail')) console.log('failure packed for', station, mode);
  if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify(snap));
  if (arg('sheet-row')) {
    const written = S.writeSnapshot(prev, snap);
    fs.writeFileSync(arg('sheet-row'), JSON.stringify({ row: written.rows[S.findSnapIndex(written.rows, snap.station, snap.date, snap.mode)], parts: written.parts, replaced: written.replaced }));
    console.log('sheet row', written.parts, 'part(s)');
  }
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
