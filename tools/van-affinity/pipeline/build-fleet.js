#!/usr/bin/env node
/* Build the Fleet tab rows for one station. NO BROWSER for the sign-out part; Cortex grounded status comes from the
   optional browser capture file (capture-fleet-vehicles.console.js). Prints CSV rows; writes nothing to Sheets.
   Usage: node build-fleet.js --station DII5 --signout <read_range json|csv> [--cortex fleet-vehicles.json] [--prev Fleet.csv] [--vinlookup vin-lookup.json] [--out file.csv]
   vin (column N, appended Dec 11 2026 for the route-sheet overlay) = full 17-char VIN: Cortex capture `vin`, else the --prev row's vin, else overlay/data/vin-lookup.json; kept only when its last 4 match vin4.
   Rules:
     grounded    = Cortex operationalStatus GROUNDED, or sign-out OPERATIONAL STATUS "Down"
     last_resort = sign-out "Last Resort" (used only after every other van of that type is taken)
     unavailable = sign-out status naming the other station (on loan), or a Cortex van of this station that is not on the sign-out sheet
     van_type    = Cortex serviceType when known, else sign-out VAN SIZE (EDV / XL / L / CDV) */
'use strict';
const L = require('./lib.js');
const a = process.argv.slice(2), arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
function build(station, grid, cortex, prev, now, lookup) {
  const other = L.STATIONS[station].other, iso = new Date(now).toISOString();
  const so = L.signoutVans(grid, station);
  const cx = {};
  ((cortex && cortex.vehicles) || []).forEach(v => { const l4 = String(v.vin4 || v.vin6 || '').slice(-4); if (l4) cx[l4] = v; });
  const prevBy = {}; (prev || []).forEach(p => { prevBy[p.vin4] = p; });
  const vinOf = (l4, c, p) => { const ok = x => /^[A-HJ-NPR-Z0-9]{17}$/i.test(String(x || '')) && String(x).slice(-4) === l4; return (c && ok(c.vin) && c.vin) || (p && ok(p.vin) && p.vin) || (lookup && ok(lookup[station + ':' + l4]) && lookup[station + ':' + l4]) || ''; };
  const rows = [], seen = {};
  so.forEach(v => {
    seen[v.vin4] = 1;
    const c = cx[v.vin4], p = prevBy[v.vin4];
    const cStatus = c ? String(c.operationalStatus || '').toUpperCase() : (p ? p.cortex_status : '');
    const s = v.signout.toUpperCase();
    const onLoan = s === other || s.indexOf(other) === 0;
    rows.push({ station, vin4: v.vin4, van_name: v.name, van_type: (c && L.E.vanType(c.serviceType)) || v.type,
      cortex_status: cStatus, signout_status: v.signout,
      grounded: (cStatus === 'GROUNDED' || s === 'DOWN') ? 'TRUE' : 'FALSE',
      last_resort: s === 'LAST RESORT' ? 'TRUE' : 'FALSE',
      unavailable: onLoan ? 'TRUE' : 'FALSE', unavailable_reason: onLoan ? 'On loan to ' + other : '', vin: vinOf(v.vin4, c, p), van_no: v.vanNo || '',
      cortex_read_at: c ? (cortex.readAt || iso) : (p ? p.cortex_read_at : ''), signout_read_at: iso, updated_at: iso });
  });
  Object.keys(cx).forEach(l4 => {
    const c = cx[l4];
    if (seen[l4] || String(c.stationCode || '').toUpperCase() !== station) return;
    const t = L.E.vanType(c.serviceType); if (!t) return;
    rows.push({ station, vin4: l4, van_name: c.name || '#' + l4, van_type: t, cortex_status: String(c.operationalStatus || '').toUpperCase(), signout_status: '',
      grounded: String(c.operationalStatus || '').toUpperCase() === 'GROUNDED' ? 'TRUE' : 'FALSE', last_resort: 'FALSE',
      unavailable: 'TRUE', unavailable_reason: 'Not on the sign-out sheet', vin: vinOf(l4, c, prevBy[l4]), van_no: (prevBy[l4] && prevBy[l4].van_no) || '', cortex_read_at: cortex.readAt || iso, signout_read_at: iso, updated_at: iso });
  });
  return rows;
}
module.exports = { build };
if (require.main === module) {
  const st = arg('station');
  if (!L.STATIONS[st] || !arg('signout')) { console.error('usage: --station DII5|DII4 --signout file [--cortex file] [--prev Fleet.csv] [--out file]'); process.exit(2); }
  const cortex = arg('cortex') ? JSON.parse(L.fs.readFileSync(arg('cortex'), 'utf8')) : null;
  const prev = arg('prev') ? L.objects(L.readGrid(arg('prev'))).filter(p => p.station === st) : null;
  const lkFile = arg('vinlookup') || __dirname + '/../overlay/data/vin-lookup.json';
  const lookup = L.fs.existsSync(lkFile) ? JSON.parse(L.fs.readFileSync(lkFile, 'utf8')) : null;
  const rows = build(st, L.readGrid(arg('signout')), cortex, prev, Date.now(), lookup);
  const csv = L.toCsv(L.FLEET_HEADER, rows);
  if (arg('out')) L.fs.writeFileSync(arg('out'), csv); else process.stdout.write(csv);
  console.error(st + ': ' + rows.length + ' vans, ' + rows.filter(r => r.grounded === 'TRUE').length + ' grounded, ' + rows.filter(r => r.last_resort === 'TRUE').length + ' Last Resort' + (cortex ? '' : ' (no Cortex capture: grounded = sign-out "Down" only)'));
}
