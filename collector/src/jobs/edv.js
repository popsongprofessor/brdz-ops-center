'use strict';
// EDV mileage map, morning build + revision watch (Dispatch). Grok: daily-routines/SPECS.md §3-§5 and edv-map/ROUTINE.md.
// Plain code reusing Grok's read_miles.py (xlsx -> miles rows) and edv-snapshot.js (the map snapshot):
//   1. Slack (read-only): the station's Amazon channel, every .xlsx posted since local midnight. File names change by
//      who pulls the file, so files are NOT matched by name: read_miles.py checks the sheet and columns and uses the
//      newest file that has EDV routes with miles (a DII4 TX-only wave sheet is "not yet").
//   2. Cortex routes page: route centers from the page's own route-summaries (shared hook in cortex.js).
//   3. edv-snapshot.build -> one row [date, builtAt, revision, json] on the station's tab of "BRDZ EDV Data".
// No browser and no download unless Slack has a file newer than the one already used today.
// The downloaded xlsx (it has driver names) is deleted right after reading; only three columns are read.
// Charge check: Cortex Fleet van list (one GET) + sign-out vans (name + VIN last 4) + Rivian FleetOS tracker, read last so
// readings are fresh. If any part fails the map still publishes with "charge unavailable: <reason>", as Grok's did.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { STATIONS, SHEETS, LEGACY, env } = require('../config');
const { parts, hm } = require('../time');
const X = require('../cortex');
const { Slack } = require('../slack');
const F = require('../fleetos');
const { alertOnce } = require('../alert');
const PIPE = path.join(LEGACY, 'edv-map', 'pipeline');
const B = require(path.join(PIPE, 'edv-snapshot.js'));

const CHANNEL = { DII5: 'C0AF27EULAY', DII4: 'C0BHHGLTVSA' };   // #dii5-brdz, #ext-dii4-brdz (Amazon workspace, read-only)
const GIVE_UP = '9:15', MAX_JSON = 49000;

function localMidnightMs(nowMs, tz) {
  const p = parts(nowMs, tz); return nowMs - (p.mins * 60 + new Date(nowMs).getUTCSeconds()) * 1000 - new Date(nowMs).getUTCMilliseconds();
}
const stateFile = (dataDir, st, day) => path.join(dataDir, 'edv', `state-${st}-${day}.json`);
const readState = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return {}; } };

function readMiles(st, files, day, { python = env('PYTHON', 'python3') } = {}) {
  try { return JSON.parse(cp.execFileSync(python, [path.join(PIPE, 'read_miles.py'), st].concat(files, [day]), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); }
  catch (e) { const o = String(e.stdout || ''); try { return JSON.parse(o); } catch (x) { return { ok: false, reason: 'read_miles.py failed: ' + (String(e.stderr || e.message).trim().split('\n').pop() || '').slice(0, 200) }; } }
}

// force (the page's "Refresh map" button): rebuild from today's newest usable file even if it was already used.
async function run({ browser, sink, station: st, slot, log = () => {}, dataDir = env('DATA_DIR', '/tmp'), slack, routeOpts = {}, fleetosOpts = {}, now = Date.now(), python, alert = alertOnce, force = false }) {
  const tz = STATIONS[st].tz, p = parts(now, tz), day = p.date, sf = stateFile(dataDir, st, day), state = readState(sf);
  slack = slack || new Slack({ token: env('SLACK_BOT_TOKEN') });
  const pastGiveUp = p.mins >= hm(GIVE_UP);
  // 1. Slack: today's xlsx files newer than the one already used
  let files;
  try { files = (await slack.filesSince(CHANNEL[st], localMidnightMs(now, tz))).filter(f => f.filetype === 'xlsx' || /\.xlsx$/i.test(f.name)); }
  catch (e) { log(`edv ${st}: Slack read failed: ${e.message}`); return { error: e.message }; }
  const fresh = force ? files : files.filter(f => !state.postedMs || f.postedMs > state.postedMs);
  if (!fresh.length) {
    if (force) { log(`edv ${st}: refresh asked but no miles file in Slack today`); return { error: 'no miles file in Slack today' }; }
    if (!state.fileId && pastGiveUp && !state.gaveUp) { state.gaveUp = true; save(sf, state); log(`edv ${st}: NO MILES FILE in Slack by ${GIVE_UP} — map not built`); return { gaveUp: true }; }
    log(`edv ${st} ${slot || ''}: ${state.fileId ? 'no newer miles file' : 'no miles file yet'} (${files.length} xlsx today)`); return { waiting: !state.fileId };
  }
  // 2. download (private folder), read three columns, delete
  fs.mkdirSync(path.join(dataDir, 'edv'), { recursive: true, mode: 0o700 });
  const tmp = fs.mkdtempSync(path.join(dataDir, 'edv', 'dl-'));
  let mres, byPath = {};
  try {
    for (const f of fresh) { try { byPath[await slack.download(f, tmp)] = f; } catch (e) { log(`edv ${st}: ${e.message}`); } }
    if (!Object.keys(byPath).length) return { error: 'no file downloaded' };
    mres = readMiles(st, Object.keys(byPath), day, { python });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  if (!mres.ok) {
    log(`edv ${st}: ${mres.notYet ? 'NOT YET' : 'miles file refused'}: ${mres.reason}`);
    return { notYet: !!mres.notYet, error: mres.notYet ? null : mres.reason };
  }
  const used = byPath[mres.file] || fresh[0];
  // 3. Cortex route centers
  const o = await X.openRoutes(browser, st, day, routeOpts);
  try {
    if (!o.ok) { const why = o.reason === 'SIGNIN' ? 'Cortex sign-in needed' : 'no Cortex routes'; log(`edv ${st}: ${why}; map not built`); return { signIn: o.reason === 'SIGNIN', error: why }; }
    const routes = o.routes.filter(r => r.lat != null && r.lng != null).map(r => ({ code: r.routeCode, svc: r.serviceTypeName, lat: r.lat, lng: r.lng }));
    // revision: the sheet when the sink can read it (stays in step with Grok), else today's local state
    let revision = (state.revision || 0) + 1;
    try { const rows = await sink.read(SHEETS.edv, st); const top = rows.filter(r => r[0] === day).map(r => +r[2] || 0).sort((a, b) => b - a)[0]; if (top) revision = top + 1; } catch (e) {}
    const charge = await chargeInput({ browser, sink, tab: o.tab, st, fleetosOpts, log });
    if (charge.unavailable && /sign-in/.test(charge.unavailable)) await alert('fleetos-signin', `Rivian FleetOS signed out, so the ${st} EDV map has no charge panel. Please sign in again on the Mac mini.`, { dataDir, log });
    const res = B.build({ station: st, date: day, nowMs: now, revision, miles: { rows: mres.rows, file: used.name, postedAt: used.postedAt, fileId: used.id },
      cortex: { routes, readAt: new Date().toISOString() }, charge });
    if (!res.ok) { log(`edv ${st}: build refused: ${res.reason}`); return { error: res.reason }; }
    const s = res.snapshot, json = JSON.stringify(s);
    if (json.length > MAX_JSON) { log(`edv ${st}: snapshot too big (${json.length})`); return { error: 'too big' }; }
    const row = [s.date, s.builtAt, s.revision, json];
    await sink.write(SHEETS.edv, [{ op: 'upsertRow', tab: st, keyCols: [0], keys: [day], row }], `edv-${st}`);
    Object.assign(state, { fileId: used.id, postedMs: used.postedMs, revision: s.revision }); save(sf, state);
    log(`edv ${st}: map revision ${s.revision}: ${s.stats.n} EDV routes, miles ${s.stats.lo}-${s.stats.hi}, long ${s.longRoutes.length}, charge ${s.charge.status === 'ok' ? `ok (charged ${s.charge.charged}, partly ${s.charge.partly}, uncharged ${s.charge.uncharged}, no reading ${s.charge.counts.noreading})` : 'unavailable: ' + s.charge.reason}, fileOnly [${s.mismatches.fileOnly.join(' ')}] cortexOnly [${s.mismatches.cortexOnly.join(' ')}]`);
    return { row, snapshot: s };
  } finally { await o.tab.close(); }
}
// Charge inputs for edv-snapshot.chargeCheck: { fleetos, vehicles, signout, readAt } or { unavailable }.
async function chargeInput({ browser, sink, tab, st, fleetosOpts, log }) {
  let vehicles = [], signout = [];
  try {
    const j = await X.getJson(tab, '/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING');
    const list = Array.isArray(j) ? j : (j && j.data && Array.isArray(j.data.vehicles)) ? j.data.vehicles : (j && Array.isArray(j.vehicles)) ? j.vehicles : (j && Array.isArray(j.data)) ? j.data : [];
    vehicles = list.map(v => { const vin = String(v.vin || v.VIN || ''), m = String(v.stationCode || v.station || v.serviceAreaCode || v.deliveryStation || '').toUpperCase().match(/DII[45]/);
      return { name: String(v.dspVehicleId || v.vehicleName || v.name || ''), vin6: vin.slice(-6), status: String(v.status || v.vehicleStatus || ''), station: m ? m[0] : '' }; }).filter(v => v.vin6.length >= 4);
  } catch (e) { log(`edv ${st}: Cortex van list not read (${e.message})`); }
  try { signout = signoutVans(await sink.read(SHEETS.signout[st], 'TODAY')); } catch (e) { log(`edv ${st}: sign-out not read (${e.message})`); }
  const f = await F.readCharge(browser, fleetosOpts);
  if (!f.ok) { log(`edv ${st}: ${f.reason}`); return { unavailable: f.reason }; }
  if (f.partial) log(`edv ${st}: FleetOS showed ${f.showing} vans but ${f.rows.length} were read (pages ${f.pages}, new per page ${(f.perPage || []).join('/')}, stopped: ${f.stop})`);
  return { fleetos: f.rows, vehicles, signout, readAt: f.readAt };
}
// Sign-out TODAY grid -> [{ vanName, last4 }] (same rule as Grok's edv-lib parseSignout; never reads DA NAME).
function signoutVans(rows) {
  let h = -1, cName = -1, cVin = -1;
  for (let i = 0; i < Math.min(6, rows.length); i++) {
    const up = rows[i].map(c => String(c).trim().toUpperCase()), n = up.indexOf('VAN NAME'), v = up.findIndex(c => c.includes('VIN'));
    if (n >= 0 && v >= 0) { h = i; cName = n; cVin = v; break; }
  }
  if (h < 0) throw new Error('VAN NAME / VIN header not found');
  const vans = [];
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i], up = r.map(c => String(c).trim().toUpperCase());
    if (up.indexOf('VAN NAME') >= 0 || up.indexOf('DA NAME') >= 0) break;
    const name = String(r[cName] || '').trim(), l4 = String(r[cVin] || '').replace(/\D/g, '');
    if (name && l4.length >= 4) vans.push({ vanName: name, last4: l4.slice(-4) });
  }
  return vans;
}
// The page's "Refresh charge" button: new FleetOS read for today's published map; everything else on the row is kept
// (Grok's edv-charge-post.js rules: same van mapping, refuse if fewer than 70% of the morning's vans match).
const KEEP = ['v', 'station', 'date', 'status', 'builtAt', 'revision', 'miles', 'cortexReadAt', 'routes', 'stats', 'longRoutes', 'mismatches', 'rules', 'example'];
async function chargeRefresh({ browser, sink, station: st, log = () => {}, fleetosOpts = {}, now = Date.now(), dataDir = env('DATA_DIR', '/tmp'), alert = alertOnce }) {
  const R = require(path.join(PIPE, 'edv-refresh-lib.js'));
  const day = parts(now, STATIONS[st].tz).date, rows = await sink.read(SHEETS.edv, st);
  const top = R.topRow(rows, day), snap = R.okSnap(top, st, day);
  if (!snap) return { error: 'no map yet for today (use Refresh map)' };
  const old = snap.charge;
  if (!old || old.status !== 'ok' || !(old.vans || []).length) return { error: "today's map has no charge data to refresh (use Refresh map)" };
  const f = await F.readCharge(browser, fleetosOpts);
  if (!f.ok) {
    if (/sign-in/.test(f.reason)) await alert('fleetos-signin', `Rivian FleetOS signed out, so the ${st} charge refresh failed. Please sign in again on the Mac mini.`, { dataDir, log });
    return { error: f.reason };
  }
  const readAtMs = Date.parse(f.readAt || '') || Date.now();
  const prior = {}; old.vans.forEach(v => { prior[v.last4] = v; });
  const vehicles = old.vans.map(v => ({ name: v.name, vin6: v.last4, status: v.inMaintenance ? 'MAINTENANCE' : String(v.cortexStatus || '').toUpperCase(), station: st }));
  const signout = old.vans.map(v => ({ vanName: v.name, last4: v.last4 }));
  const ch = B.chargeCheck(st, snap.stats, { fleetos: f.rows, vehicles, signout }, readAtMs);
  if (ch.status !== 'ok') return { error: 'no ' + st + ' vans matched in the new FleetOS read' };
  ch.vans.forEach(v => { const p = prior[v.last4]; if (p) { v.name = p.name; v.matchedBy = p.matchedBy; v.cortexStatus = p.cortexStatus || ''; v.inMaintenance = !!p.inMaintenance; } });
  if (old.ambiguous && !ch.ambiguous) ch.ambiguous = old.ambiguous;
  if (ch.vans.length < Math.ceil(old.vans.length * 0.7)) return { error: `FleetOS matched only ${ch.vans.length} of ${old.vans.length} vans` };
  const next = JSON.parse(JSON.stringify(snap));
  next.charge = ch; next.recommend = B.recommend(snap.longRoutes || [], ch);
  next.chargeRefresh = { n: ((snap.chargeRefresh && snap.chargeRefresh.n) || 0) + 1, at: new Date(now).toISOString(), mode: 'charge' };
  const lost = KEEP.filter(k => JSON.stringify(next[k]) !== JSON.stringify(snap[k]));
  if (lost.length) return { error: 'internal check: ' + lost.join(', ') + ' changed' };
  const json = JSON.stringify(next);
  if (json.length > MAX_JSON) return { error: 'snapshot too big' };
  const row = [top.r[0], top.r[1], top.r[2], json];
  await sink.write(SHEETS.edv, [{ op: 'upsertRow', tab: st, keyCols: [0, 2], keys: [top.r[0], top.r[2]], row }], `edv-charge-${st}`);
  log(`edv ${st}: charge refresh #${next.chargeRefresh.n}: ${JSON.stringify(old.counts)} -> ${JSON.stringify(ch.counts)}, ${ch.vans.length} vans`);
  return { row, snapshot: next };
}
function save(f, s) { fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify(s), { mode: 0o600 }); }

module.exports = { run, chargeRefresh, readMiles, CHANNEL, localMidnightMs, signoutVans };
