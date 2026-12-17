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
// Not ported yet: the Rivian FleetOS charge check (the map publishes with "charge unavailable", as Grok's does on failure).
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { STATIONS, SHEETS, LEGACY, env } = require('../config');
const { parts, hm } = require('../time');
const X = require('../cortex');
const { Slack } = require('../slack');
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

async function run({ browser, sink, station: st, slot, log = () => {}, dataDir = env('DATA_DIR', '/tmp'), slack, routeOpts = {}, now = Date.now(), python }) {
  const tz = STATIONS[st].tz, p = parts(now, tz), day = p.date, sf = stateFile(dataDir, st, day), state = readState(sf);
  slack = slack || new Slack({ token: env('SLACK_BOT_TOKEN') });
  const pastGiveUp = p.mins >= hm(GIVE_UP);
  // 1. Slack: today's xlsx files newer than the one already used
  let files;
  try { files = (await slack.filesSince(CHANNEL[st], localMidnightMs(now, tz))).filter(f => f.filetype === 'xlsx' || /\.xlsx$/i.test(f.name)); }
  catch (e) { log(`edv ${st}: Slack read failed: ${e.message}`); return { error: e.message }; }
  const fresh = files.filter(f => !state.postedMs || f.postedMs > state.postedMs);
  if (!fresh.length) {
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
    const res = B.build({ station: st, date: day, nowMs: now, revision, miles: { rows: mres.rows, file: used.name, postedAt: used.postedAt, fileId: used.id },
      cortex: { routes, readAt: new Date().toISOString() }, charge: { unavailable: 'charge check not set up in the collector yet' } });
    if (!res.ok) { log(`edv ${st}: build refused: ${res.reason}`); return { error: res.reason }; }
    const s = res.snapshot, json = JSON.stringify(s);
    if (json.length > MAX_JSON) { log(`edv ${st}: snapshot too big (${json.length})`); return { error: 'too big' }; }
    const row = [s.date, s.builtAt, s.revision, json];
    await sink.write(SHEETS.edv, [{ op: 'upsertRow', tab: st, keyCols: [0], keys: [day], row }], `edv-${st}`);
    Object.assign(state, { fileId: used.id, postedMs: used.postedMs, revision: s.revision }); save(sf, state);
    log(`edv ${st}: map revision ${s.revision}: ${s.stats.n} EDV routes, miles ${s.stats.lo}-${s.stats.hi}, long ${s.longRoutes.length}, fileOnly [${s.mismatches.fileOnly.join(' ')}] cortexOnly [${s.mismatches.cortexOnly.join(' ')}]`);
    return { row, snapshot: s };
  } finally { await o.tab.close(); }
}
function save(f, s) { fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify(s), { mode: 0o600 }); }

module.exports = { run, readMiles, CHANNEL, localMidnightMs };
