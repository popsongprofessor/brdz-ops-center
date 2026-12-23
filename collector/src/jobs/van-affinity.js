'use strict';
// Van Affinity morning Fleet rebuild (Dispatch), both stations in one run. Grok: 7:45 AM ET routine (a) in
// tools/van-affinity/ROUTINE-PROMPTS.md. Here it is plain code reusing Grok's build-fleet.js:
//   1. one same-origin GET of the Cortex Fleet vehicle list (grounded status, service type; no names),
//   2. sign-out TODAY tabs (vans only; build-fleet never reads DA NAME),
//   3. build Fleet rows per station, replace the Fleet tab, upsert one Status row per station.
// If the Cortex read fails, Fleet is still rebuilt from the sign-out sheet plus the previous Fleet's Cortex status (--prev).
const path = require('path');
const { STATIONS, SHEETS, FLEET_URL, VAN_AFFINITY } = require('../config');
const { parts } = require('../time');
const X = require('../cortex');
const L = require(path.join(VAN_AFFINITY, 'pipeline', 'lib.js'));
const { build } = require(path.join(VAN_AFFINITY, 'pipeline', 'build-fleet.js'));

const STATUS_HEAD = ['station', 'date', 'built_at_iso', 'history_from', 'history_to', 'history_rows', 'history_days', 'backfill_done', 'fleet_updated_at', 'cortex_read_at', 'notes'];
const VEHICLES = '/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING';

// Same fields as Grok's capture-fleet-status.console.js (mode 'status').
function listOf(j) {
  return Array.isArray(j) ? j : (j && j.data && Array.isArray(j.data.vehicles)) ? j.data.vehicles : (j && Array.isArray(j.vehicles)) ? j.vehicles
    : (j && Array.isArray(j.data)) ? j.data : (j && Array.isArray(j.items)) ? j.items : null;
}
function slim(v) {
  const vin = String(v.vin || v.VIN || v.vehicleIdentifier || ''), m = String(v.stationCode || v.station || v.serviceAreaCode || '').toUpperCase().match(/DII[45]/);
  return { vin6: vin.slice(-6), vin4: vin.slice(-4), name: String(v.vehicleName || v.dspVehicleId || v.name || ''), serviceType: String(v.serviceType || ''),
    operationalStatus: String(v.operationalStatus || ''), status: String(v.status || v.vehicleStatus || ''), statusReasonCode: String(v.statusReasonCode || ''),
    stationCode: m ? m[0] : '', vin };
}

async function captureFleet(browser, { url = FLEET_URL } = {}) {
  const tab = await browser.openTab();
  try {
    await tab.goto(url);
    if (tab.signInWall()) return { ok: false, reason: 'Cortex sign-in needed' };
    const list = listOf(await X.getJson(tab, VEHICLES));
    if (!list) return { ok: false, reason: 'unexpected vehicles payload' };
    const vehicles = list.map(slim).filter(v => v.vin4.length === 4);
    if (!vehicles.length) return { ok: false, reason: 'Cortex fleet list empty' };
    return { ok: true, capture: { kind: 'van-affinity-fleet', mode: 'status', readAt: new Date().toISOString(), vehicles, vehicleFieldsSeen: list[0] ? Object.keys(list[0]) : [] } };
  } catch (e) { return { ok: false, reason: e.message === 'SIGNIN' ? 'Cortex sign-in needed' : e.message }; }
  finally { await tab.close(); }
}

const fleetRowsToObjects = grid => L.objects(grid || []);
const toArrays = rows => rows.map(r => L.FLEET_HEADER.map(k => r[k] == null ? '' : String(r[k])));

// Pure part: Fleet rows for both stations + the two Status rows. Throws if a sign-out sheet can't be read as vans.
function assemble({ signout, cortex, prevFleet, prevStatus, now, day, label = 'morning Fleet rebuild' }) {
  const iso = new Date(now).toISOString(), out = [], notes = {}, status = [];
  for (const st of ['DII5', 'DII4']) {
    const prev = cortex ? null : fleetRowsToObjects(prevFleet).filter(p => p.station === st);
    const rows = build(st, signout[st], cortex, prev && prev.length ? prev : null, now, null);
    out.push(...rows);
    const old = fleetRowsToObjects(prevStatus).filter(s => s.station === st && s.date === day).pop() || {};
    const keptCortexAt = cortex ? cortex.readAt : ((prev || []).map(p => p.cortex_read_at).filter(Boolean).sort().pop() || old.cortex_read_at || '');
    notes[st] = label + (cortex ? '' : '; no Cortex Fleet read this run');
    const s = Object.assign({}, old, { station: st, date: day, built_at_iso: iso, fleet_updated_at: iso, cortex_read_at: keptCortexAt, notes: notes[st] });
    status.push(STATUS_HEAD.map(k => s[k] == null ? '' : String(s[k])));
    notes[st] += ` (${rows.length} vans, ${rows.filter(r => r.grounded === 'TRUE').length} grounded, ${rows.filter(r => r.last_resort === 'TRUE').length} Last Resort)`;
  }
  return { fleet: toArrays(out), status, notes };
}

async function run({ browser, sink, log = () => {}, fleetUrl }) {
  const now = Date.now(), day = parts(now, STATIONS.DII5.tz).date;
  const signout = {};
  for (const st of ['DII5', 'DII4']) signout[st] = await sink.read(SHEETS.signout[st], 'TODAY');
  let prevFleet = [], prevStatus = [];
  try { prevFleet = await sink.read(SHEETS.vanAffinity, 'Fleet'); prevStatus = await sink.read(SHEETS.vanAffinity, 'Status'); }
  catch (e) { log('van-affinity: previous Fleet/Status not read (' + e.message + ')'); }
  const c = await captureFleet(browser, { url: fleetUrl });
  if (!c.ok) log('van-affinity: no Cortex Fleet read: ' + c.reason);
  const label = parts(now, STATIONS.DII5.tz).h >= 12 ? 'evening Fleet refresh' : 'morning Fleet rebuild';
  const a = assemble({ signout, cortex: c.ok ? c.capture : null, prevFleet, prevStatus, now, day, label });
  const ops = [{ op: 'replaceRows', tab: 'Fleet', startRow: 2, width: L.FLEET_HEADER.length, values: a.fleet }]
    .concat(a.status.map(r => ({ op: 'upsertRow', tab: 'Status', keyCols: [0, 1], keys: [r[0], r[1]], row: r })));
  await sink.write(SHEETS.vanAffinity, ops, 'van-affinity');
  log('van-affinity: ' + Object.entries(a.notes).map(([k, v]) => k + ' ' + v).join(' | '));
  return { signIn: !c.ok && /sign-in/.test(c.reason), fleetRows: a.fleet.length, notes: a.notes, cortexOk: c.ok };
}

module.exports = { run, assemble, captureFleet, slim, STATUS_HEAD };
