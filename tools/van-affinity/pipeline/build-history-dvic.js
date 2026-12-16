#!/usr/bin/env node
/* Nightly: today's DVIC rows -> VanHistory rows to add. NO BROWSER (all inputs are Sheets connector reads).
   Usage: node build-history-dvic.js [--drivers Drivers.read.json] --dvic Rows_DII5.read.json[,Rows_DII4.read.json] --snaps snapDII5.json[,snapDII4.json] --fleet Fleet.csv[,Fleet2.csv] [--out rows.csv]
   Uses lists passed / under90 / unavailable that carry a vin4 (route drivers who did a pre-trip). Sweepers are skipped.
   transporter_id + route type come from that day's Late RTS snapshot by route_code (the DVIC name is the Cortex route name). */
'use strict';
const L = require('./lib.js');
const a = process.argv.slice(2), arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
function build(dvicRows, snaps, fleetRows, driverRows) {
  const fleet = {}; fleetRows.forEach(f => { fleet[f.station + '|' + f.vin4] = f; });
  /* Pass the day's newest snapshot last (live after pre). Drivers get swapped after pre-loadout, so the transporter ID is
     taken by NAME (that day's route drivers), never by route code alone. */
  const N = require('./names.js');
  const routes = {}, nameIdx = {};
  snaps.forEach(s => {
    const extra = [];
    (s.routes || []).forEach(r => { routes[s.station + '|' + s.date + '|' + r.code] = r; if (r.driver && r.transporterIds && r.transporterIds.length === 1) extra.push({ name: r.driver, tid: r.transporterIds[0], station: s.station }); });
    nameIdx[s.station + '|' + s.date] = N.buildIndex([], extra);
    nameIdx[s.station + '|' + s.date + '|sc'] = N.buildIndex(driverRows || [], []);
  });
  const out = [], seen = {}, miss = { noVin: 0, sweeper: 0, noRoute: 0, noVan: 0 };
  dvicRows.forEach(d => {
    if (!d.vin4 || d.list === 'notInspected') { miss.noVin++; return; }
    if (String(d.sweeper).toUpperCase() === 'TRUE') { miss.sweeper++; return; }
    const r = routes[d.station + '|' + d.date + '|' + d.route_code], f = fleet[d.station + '|' + d.vin4];
    if (!r) miss.noRoute++;
    if (!f) miss.noVan++;
    const idx = nameIdx[d.station + '|' + d.date];
    const tid = (idx ? N.match(idx, d.name, d.station) : '') || (nameIdx[d.station + '|' + d.date + '|sc'] ? N.match(nameIdx[d.station + '|' + d.date + '|sc'], d.name, d.station) : '');
    if (r && tid && r.transporterIds && r.transporterIds.indexOf(tid) < 0) miss.swapped = (miss.swapped || 0) + 1;
    const k = d.date + '|' + d.station + '|' + d.vin4 + '|' + (tid || L.E.normName(d.name));
    if (seen[k]) return; seen[k] = 1;
    const rule = r ? L.E.routeRule(r) : null;
    out.push({ date: d.date, station: d.station, transporter_id: tid, driver_name: d.name, vin4: d.vin4, van_name: f ? f.van_name : '', van_type: f ? f.van_type : '',
      route_code: d.route_code, route_type: rule ? rule.kind : '', source: 'dvic', inspected_at_iso: '' });
  });
  return { rows: out, miss };
}
module.exports = { build };
if (require.main === module) {
  if (!arg('dvic') || !arg('fleet')) { console.error('usage: --dvic a[,b] --snaps a[,b] --fleet a[,b] [--out file]'); process.exit(2); }
  const dv = arg('dvic').split(',').flatMap(f => L.readGrids(f).flatMap(g => L.objects(g)));
  const snaps = (arg('snaps') || '').split(',').filter(Boolean).map(f => JSON.parse(L.fs.readFileSync(f, 'utf8')));
  const fleetRows = arg('fleet').split(',').flatMap(f => L.objects(L.readGrid(f)));
  const drivers = arg('drivers') ? L.objects(L.readGrid(arg('drivers'))) : [];
  const r = build(dv, snaps, fleetRows, drivers);
  const csv = L.toCsv(L.HISTORY_HEADER, r.rows);
  if (arg('out')) L.fs.writeFileSync(arg('out'), csv); else process.stdout.write(csv);
  console.error('dvic: ' + r.rows.length + ' driver-van rows; ' + JSON.stringify(r.miss));
}
