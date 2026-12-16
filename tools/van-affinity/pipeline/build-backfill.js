#!/usr/bin/env node
/* One-time 30-day backfill: va-fleet-backfill.json (browser capture) -> VanHistory rows (CSV). Writes nothing to Sheets.
   Usage: node build-backfill.js --capture va-fleet-backfill.json --fleet Fleet.csv[,Fleet2.csv] --drivers Drivers.read.json [--snaps dir] [--today YYYY-MM-DD] [--out rows.csv]
   One row per (station-local date, van, driver). Station = the van's station on the Fleet tab (else Cortex stationCode).
   transporter_id from the scorecard Drivers tab (exact name / first+last / first initial+last; ambiguous -> blank),
   plus Late RTS snapshots (route driver names + transporterIds), plus the single-reporter rule from inspection-stats. */
'use strict';
const L = require('./lib.js'), N = require('./names.js'), path = require('path');
const a = process.argv.slice(2), arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };

function snapDrivers(dir) {
  const out = [];
  if (!dir || !L.fs.existsSync(dir)) return out;
  L.fs.readdirSync(dir).filter(f => /^snap-.*\.json$/.test(f)).forEach(f => {
    try { const s = JSON.parse(L.fs.readFileSync(path.join(dir, f), 'utf8')); (s.routes || []).forEach(r => { if (r.driver && r.transporterIds && r.transporterIds.length === 1) out.push({ name: r.driver, tid: r.transporterIds[0], station: s.station }); }); } catch (e) {}
  });
  return out;
}
function build(capture, fleetRows, driverRows, extraNames, today) {
  const fleet = {}; fleetRows.forEach(f => { fleet[f.vin4] = f; });
  const idx = N.buildIndex(driverRows, extraNames);
  // single-reporter rule: a van with exactly one reporterName and exactly one reporterId in the window -> that pairing
  (capture.vehicles || []).forEach(v => {
    const names = [...new Set((v.inspections || []).map(x => x.reporterName).filter(Boolean))], ids = Object.keys(v.reporterIds || {});
    if (names.length === 1 && ids.length === 1 && !N.match(idx, names[0])) (idx[N.variants(names[0])[0]] = idx[N.variants(names[0])[0]] || new Set()).add(ids[0] + '|');
  });
  const out = [], seen = {}, unmatched = {}, skipped = { noStation: 0, outOfWindow: 0, noName: 0 };
  const from = L.E.addDays(today, -30);
  (capture.vehicles || []).forEach(v => {
    const f = fleet[v.vin4], st = (f && f.station) || v.stationCode;
    if (!L.STATIONS[st]) { skipped.noStation += (v.inspections || []).length; return; }
    const type = (f && f.van_type) || L.E.vanType(v.serviceType);
    (v.inspections || []).forEach(x => {
      if (!x.reporterName) { skipped.noName++; return; }
      const ms = +x.startDate; if (!isFinite(ms)) return;
      const date = L.dayIn(ms, L.STATIONS[st].tz);
      if (date < from || date >= today) { skipped.outOfWindow++; return; }
      const tid = N.match(idx, x.reporterName, st);
      if (!tid) unmatched[x.reporterName] = (unmatched[x.reporterName] || 0) + 1;
      const k = date + '|' + v.vin4 + '|' + (tid || L.E.normName(x.reporterName));
      if (seen[k]) return; seen[k] = 1;
      out.push({ date, station: st, transporter_id: tid, driver_name: x.reporterName, vin4: v.vin4, van_name: (f && f.van_name) || v.name, van_type: type,
        route_code: '', route_type: '', source: 'backfill', inspected_at_iso: new Date(ms).toISOString() });
    });
  });
  out.sort((p, q) => p.date.localeCompare(q.date) || p.station.localeCompare(q.station) || p.vin4.localeCompare(q.vin4));
  return { rows: out, unmatched, skipped };
}
module.exports = { build };
if (require.main === module) {
  if (!arg('capture') || !arg('fleet')) { console.error('usage: --capture file --fleet a.csv[,b.csv] [--drivers file] [--snaps dir] [--today YYYY-MM-DD] [--out file]'); process.exit(2); }
  const cap = JSON.parse(L.fs.readFileSync(arg('capture'), 'utf8'));
  if (cap.mode !== 'backfill') { console.error('REFUSED: not a backfill capture'); process.exit(4); }
  const fleetRows = arg('fleet').split(',').flatMap(f => L.objects(L.readGrid(f)));
  const drivers = arg('drivers') ? L.objects(L.readGrid(arg('drivers'))) : [];
  const today = arg('today') || L.dayIn(Date.now(), 'America/New_York');
  const r = build(cap, fleetRows, drivers, snapDrivers(arg('snaps')), today);
  const csv = L.toCsv(L.HISTORY_HEADER, r.rows);
  if (arg('out')) L.fs.writeFileSync(arg('out'), csv); else process.stdout.write(csv);
  const days = new Set(r.rows.map(x => x.date)).size, tidPct = r.rows.length ? Math.round(100 * r.rows.filter(x => x.transporter_id).length / r.rows.length) : 0;
  console.error('backfill: ' + r.rows.length + ' driver-van-days over ' + days + ' days; ' + tidPct + '% with a transporter ID; unmatched names: ' + Object.keys(r.unmatched).length + '; skipped ' + JSON.stringify(r.skipped));
  if (Object.keys(r.unmatched).length) console.error('unmatched (add to "Other Names (for matching)"): ' + Object.keys(r.unmatched).slice(0, 40).join('; '));
}
