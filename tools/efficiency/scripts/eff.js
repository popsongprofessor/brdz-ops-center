#!/usr/bin/env node
/* BRDZ Discord efficiency CLI. Generates message text and keeps the day's state. It NEVER posts, sends or writes to any sheet.
   Usage:
     node scripts/eff.js routeplan   --station DII5 [--details brdz-routeplan-DII5.json] [--snap pre.json | --fetch | --auto] [--fresh] [--scorecard]
                                     --fresh: always exit 6 (NEED CAPTURE) so a new Cortex capture is made. Otherwise the snapshot must be <= 30 min old at build time, else exit 6 STALE DATA (--allow-stale overrides)
     node scripts/eff.js optin       --station DII5
     node scripts/eff.js enroll      --station DII5 --reactors reactors.json [--snap live-or-pre.json | --fetch]
     node scripts/eff.js textwave    --station DII5 --slot 1:30p [--snap live.json | --fetch] [--now <iso|ms>] [--allow-stale] [--practice]
                                     LIVE mode (EFF_TEXTING=live or config/texting.json) also needs --slot and this run's route-phone capture; it writes a transient Quo send file (see RUNBOOK 3.5)
     node scripts/eff.js rematch     --station DII5 --fetch [--apply [--force]]   re-match the day's opt-ins against the live routes (dry run unless --apply); textwave does it ONCE per day before the first wave
     node scripts/eff.js texting     [--set live|practice]   show / switch the texting mode saved in config/texting.json (env EFF_TEXTING and --practice override it)
     node scripts/eff.js leaderboard --station DII5 --slot 3:15 [--snap live.json | --fetch] [--now ..] [--allow-stale]   (--pace is accepted and ignored: the pace % list was dropped Dec 13 2026)
     node scripts/eff.js record      --station DII5 --what optIn|routePlan|leaderboard|textsSent --status posted|failed|sent|sending|practice [--slot 3:15] [--message-id ..] [--note ..] [--wave file --codes CX1,CX2] [--no-verify]
                   (--status posted for optIn/routePlan/leaderboard is VERIFIED through the bot API first: a message that is not in the channel is recorded 'missing', never 'posted', and flagged; exit 7)
     node scripts/eff.js verify      [--station DII5] [--force]   daily check: is each recorded opt-in / route plan still in its channel (bot API)? A vanished one is set to 'deleted' and flagged ONCE (FLAG: line, end-of-day summary)
     node scripts/eff.js eod         [--date YYYY-MM-DD]
     node scripts/eff.js guard       --station DII5 --what routePlan|optIn|leaderboard [--slot 3:15p]   exit 0 = OK to post now (marks "posting"); 20 = already posted; 21 = a post may be half-done (check the channel!)
     node scripts/eff.js status      --station DII5            prints the day's state (what was posted, enrolled count)
     node scripts/eff.js due         [--now ..]                prints which text waves are due now (exit 0 = something due, 1 = nothing)
   routeplan: --auto uses data/snap-<ST>-<date>-pre.json if present, else today's pre row in the Late RTS Snapshots sheet, else exit 6 = capture needed.
   Output: the message text on stdout and a JSON copy in out/<date>/. State: state/<date>-<ST>.json (names + routes only, never phones). */
'use strict';
const fs = require('fs'), path = require('path');
const ROUTEPLAN_MAX_AGE_MIN = 30;
const DC = require('../src/discord.js'), E = require('../src/efficiency.js'), SN = require('../src/server-nicks.js'), TX = require('../src/texting.js'), SU = require('../src/standup-match.js'), SCH = require('../src/schedule.js'), RM = require('../src/rematch.js');
const ROOT = path.join(__dirname, '..');
const DATA = process.env.EFF_DATA_DIR || path.join(ROOT, 'data');
const argv = process.argv.slice(2), cmd = argv[0];
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const station = arg('station');
const nowMs = (() => { const n = arg('now') || process.env.EFF_FAKE_NOW; if (!n) return Date.now(); return /^\d+$/.test(n) ? +n : Date.parse(n); })();
function die(msg, code) { console.error('REFUSED: ' + msg); process.exit(code || 4); }
if (cmd !== 'eod' && cmd !== 'due' && cmd !== 'texting' && cmd !== 'verify' && cmd !== 'flags' && !E.STATIONS[station]) die('--station DII5 or DII4 is required');
const tz = station && E.STATIONS[station] ? E.STATIONS[station].tz : 'America/New_York';
const today = arg('date') || E.localDate(nowMs, tz);
const STATE = process.env.EFF_STATE_DIR || path.join(ROOT, 'state');
const stateFile = st => path.join(STATE, today + '-' + st + '.json');
function loadState(st) { try { return JSON.parse(fs.readFileSync(stateFile(st), 'utf8')); } catch (e) { return { station: st, date: today, enrolled: [], unmatched: [], lateOptIns: [], texts: [], waves: [], leaderboards: [], failures: [], finalTexted: {}, flags: [] }; } }
function saveState(s) { fs.mkdirSync(path.dirname(stateFile(s.station)), { recursive: true }); fs.writeFileSync(stateFile(s.station), JSON.stringify(s, null, 2)); }
/** Attention flags (kept in the day state, listed in the end-of-day summary, printed once as 'FLAG:' for the routine/parent to relay). Returns true when the flag is new. */
function addFlag(s, f) { s.flags = s.flags || []; if (s.flags.some(x => x.kind === f.kind && x.what === f.what && String(x.ref || '') === String(f.ref || ''))) return false; s.flags.push(Object.assign({ at: new Date(nowMs).toISOString(), reported: false }, f)); return true; }
function printNewFlags(s) { if (process.env.EFF_NO_REPORT) return; (s.flags || []).filter(x => !x.reported).forEach(x => { console.log('FLAG: ' + s.station + ' ' + x.note); x.reported = true; }); }
function outFile(name, obj) { const d = path.join(process.env.EFF_OUT_DIR || path.join(ROOT, 'out'), today); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, name); fs.writeFileSync(f, JSON.stringify(obj, null, 2)); return f; }

// Dec 14 2026 (Clifford): the route plan no longer shows stand-ups, so it no longer reads the sign-out sheet (loadStandups removed).
// Last Stop column (Clifford, Dec 13 2026): Cortex planned completion of each route's last delivery stop.
// The morning pre-loadout capture reads only the Cortex route list (no stop details), and the pre snapshot has no last-stop field, so the
// planned stop times come from a Cortex route-details capture of the SAME station and day. Sources, in order:
//   1. --last-stops <file>: a capture JSON with .details (e.g. a saved brdz-pre-<ST>.json / on-road capture), or { stops: { CODE: ms } }.
//   2. data/laststop-<ST>-<date>.json: same formats (a saved copy of such a capture's details).
//   3. The Late RTS on-road history /workspace/ops-center-build/late-rts/history/<date>/<ST>-HHMM.json.gz (dir: EFF_LRTS_HISTORY): the
//      EARLIEST capture of the day that has route details (planned stop times did not change between captures on Dec 11-13).
// Read-only. Nothing found -> {} and the Last Stop cells stay blank. Never derived from Departs + routed duration (= planned RTS).
const LRTS_HISTORY = process.env.EFF_LRTS_HISTORY || '/workspace/ops-center-build/late-rts/history';
function lastStopsOf(obj, st, date) {
  if (!obj || typeof obj !== 'object') return null;
  const meta = obj.captureMeta || (obj.capture && obj.capture.captureMeta) || obj.meta || {};
  const mSt = meta.station || obj.station, mDay = meta.day || meta.stationDate || obj.date;
  if ((mSt && mSt !== st) || (mDay && mDay !== date)) return null;
  if (obj.stops && typeof obj.stops === 'object' && !Array.isArray(obj.stops)) return obj.stops;
  const det = obj.details || (obj.capture && obj.capture.details);
  if (det && Object.keys(det).length) { const m = E.lastStopsFromDetails(det); return Object.keys(m).length ? m : null; }
  return null;
}
function loadLastStops(st, date) {
  const zlib = require('zlib');
  const tryFile = (f, from) => { try { let b = fs.readFileSync(f); if (/\.gz$/.test(f)) b = zlib.gunzipSync(b); const m = lastStopsOf(JSON.parse(b.toString('utf8')), st, date); return m ? { map: m, from } : null; } catch (e) { return null; } };
  if (arg('last-stops')) { const r = tryFile(arg('last-stops'), '--last-stops ' + arg('last-stops')); if (!r) console.error('NOTE: --last-stops file has no usable route details for ' + st + ' ' + date + '; trying the other sources.'); else return r; }
  const side = path.join(DATA, 'laststop-' + st + '-' + date + '.json');
  if (fs.existsSync(side)) { const r = tryFile(side, side); if (r) return r; }
  const hd = path.join(LRTS_HISTORY, date);
  try {
    for (const f of fs.readdirSync(hd).filter(x => new RegExp('^' + st + '-\\d+\\.json\\.gz$').test(x)).sort()) { const r = tryFile(path.join(hd, f), path.join(hd, f)); if (r) return r; }
  } catch (e) {}
  return { map: {}, from: null };
}
// Every driver name seen today for a station: morning pre snapshot, every Late RTS on-road capture of the day, plus extra route lists given. Used to tell off-route reactors apart.
function dayDriverNames(st, extra) {
  const zlib = require('zlib'), names = [];
  const add = (routes, dm) => RM.namesOfRoutes(routes, dm).forEach(n => names.push(n));
  (extra || []).forEach(r => add(r));
  try { add(JSON.parse(fs.readFileSync(path.join(DATA, 'snap-' + st + '-' + today + '-pre.json'), 'utf8')).routes); } catch (e) {}
  const hd = path.join(LRTS_HISTORY, today);
  try { fs.readdirSync(hd).filter(x => new RegExp('^' + st + '-\\d+\\.json\\.gz$').test(x)).forEach(f => { try { const c = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(hd, f))).toString('utf8')); add(c.routes, c.capture && c.capture.drivers); } catch (e) {} }); } catch (e) {}
  return names;
}
// Re-match of the day's opt-ins against the CURRENT on-road routes (src/rematch.js; RUNBOOK "Re-match before the first text wave"). ONCE per station per day:
// s.rematch.ranAt is the idempotence marker, so later waves keep the routes set here. Needs an enrollment (s.enrolledAt) first. Mutates s only when it applies; never phones.
function doRematch(s, snap, opts) {
  opts = opts || {};
  if (!opts.force && s.rematch && s.rematch.ranAt) return { skipped: 'already ran at ' + s.rematch.ranAt };
  if (!s.enrolledAt) return { skipped: 'no enrollment recorded yet for ' + station + ' ' + today + ' (nothing to re-match; will run before the first wave after enrollment)' };
  let reactors = []; try { reactors = JSON.parse(fs.readFileSync(path.join(STATE, 'reactors-' + station + '-' + today + '.json'), 'utf8')); } catch (e) {}
  reactors = SN.fillServerNicks(reactors.filter(x => !x.late), station).reactors;
  let aliases = {}; try { aliases = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'aliases.json'), 'utf8')); } catch (e) {}
  let other = {}; for (const d of [STATE, path.join(ROOT, 'state')]) { try { other = JSON.parse(fs.readFileSync(path.join(d, 'other-names.json'), 'utf8')); break; } catch (e) {} }
  let pre = null; try { pre = JSON.parse(fs.readFileSync(path.join(DATA, 'snap-' + station + '-' + today + '-pre.json'), 'utf8')); } catch (e) {}
  const r = RM.rematch({ enrolled: s.enrolled || [], reactors, routes: snap.routes || [], preRoutes: pre ? pre.routes : [], dayNames: dayDriverNames(station, [snap.routes || [], pre ? pre.routes : []]) }, { matchReactors: E.matchReactors, aliases, otherNames: other });
  const lines = RM.describe(r.events, E.shortName).filter(x => x);
  const rec = { ranAt: new Date(nowMs).toISOString(), slot: opts.slot || null, dataAt: new Date(snap.pulledAt).toISOString(), enrolledBefore: (s.enrolled || []).length, enrolledAfter: r.enrolled.length, events: r.events.map(e => ({ type: e.type, driver: e.driver, code: e.code || null, from: e.from || null, to: e.to || null, also: e.also || null, why: e.why || null })) };
  if (opts.apply) { s.enrolled = r.enrolled; s.unmatched = r.unmatched; s.rematch = rec; }
  return { r, lines, rec };
}
// Off-route reactors (Clifford, Dec 13 2026): a reactor whose name/nickname resembles no driver on any of today's routes is not working today and is not reported as unmatched.
function dropOffRoute(st, reactors, unmatched) {
  try {
    const names = dayDriverNames(st, []); if (!names.length || !(unmatched || []).length) return unmatched;
    let al = {}; try { al = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'aliases.json'), 'utf8')); } catch (e) {}
    const byLabel = {}; (reactors || []).forEach(x => { byLabel[[x.serverNick, x.nickname, x.display, x.username].filter(Boolean).join(' / ')] = x; });
    return unmatched.filter(u => { const parts = String(u.reactor).split(' / '); return RM.resemblesAnyDriver(byLabel[u.reactor] || { display: parts[0], nickname: parts[1], username: parts[2] }, names, al); });
  } catch (e) { return unmatched; }
}
function sendFile(name, text) { const d = path.join(process.env.EFF_OUT_DIR || path.join(ROOT, 'out'), today, 'send'); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, name); fs.writeFileSync(f, text); return f; }
async function autoSnap(modes) {            // local file first, then the Late RTS Snapshots sheet (read-only)
  for (const m of modes) {
    const lf = path.join(DATA, `snap-${station}-${today}-${m}.json`);
    if (fs.existsSync(lf)) return JSON.parse(fs.readFileSync(lf, 'utf8'));
    try { const LIB = '/workspace/ops-center-build/late-rts/pipeline/'; const lib = require(LIB + 'onroad-lib.js'), store = require(LIB + 'sheet-store.js');
      const rows = await lib.fetchTab(lib.SHEET_ID, 'Snapshots'); const i = store.findSnapIndex(rows, station, today, m);
      if (i > 0) { const sn = store.unpackSnapshot(rows[i]); if (sn && sn.status === 'ok' && (m !== 'pre' || (nowMs - sn.pulledAt) / 60000 <= 90)) return sn; } } catch (e) {}   // a sheet pre row is used only if read within the last 90 min (stand-ups change)
  }
  return null;
}
async function getSnap(mode) {
  const f = arg('snap');
  if (f) return JSON.parse(fs.readFileSync(f, 'utf8'));
  if (arg('fetch') && process.env.EFF_LOCAL_FIRST) { const lf = path.join(DATA, `snap-${station}-${today}-${mode}.json`); if (fs.existsSync(lf)) return JSON.parse(fs.readFileSync(lf, 'utf8')); }   // tests only
  if (arg('fetch')) {
    const LIB = '/workspace/ops-center-build/late-rts/pipeline/';
    const lib = require(LIB + 'onroad-lib.js'), store = require(LIB + 'sheet-store.js');
    const rows = await lib.fetchTab(lib.SHEET_ID, 'Snapshots');          // read-only gviz
    const i = store.findSnapIndex(rows, station, today, mode);
    if (i < 0) die('no ' + station + ' ' + mode + ' snapshot for ' + today + ' in Snapshots');
    return store.unpackSnapshot(rows[i]);
  }
  die('give --snap <file> or --fetch');
}
function checkLive(snap) {
  if (!snap || snap.station !== station) die('snapshot is for ' + (snap && snap.station) + ', not ' + station);
  if (snap.mode !== 'live') die('need the on-road (live) snapshot, got ' + snap.mode);
  if (snap.status !== 'ok') die('snapshot status ' + snap.status);
  if (snap.date !== today) die('snapshot date ' + snap.date + ' is not today (' + today + ')');
  const age = (nowMs - snap.pulledAt) / 60000;
  const maxAge = +arg('max-age-min', E.CFG.STALE_MIN);
  if (age > maxAge && !arg('allow-stale')) die('on-road data is ' + Math.round(age) + ' min old (limit ' + maxAge + '; pass --max-age-min N to accept older data, the post says when it was read)', 5);
  return age;
}

(async () => {
  if (cmd === 'routeplan') {
    const details = arg('details') ? JSON.parse(fs.readFileSync(arg('details'), 'utf8')) : null;
    let snap = null;
    // Dec 14 2026 (Clifford): the route plan must use CURRENT Cortex data pulled right before posting (routes get swapped in the morning), never the earlier pre-loadout snapshot.
    //   --fresh: ALWAYS exit 6 (NEED CAPTURE), ignoring any saved snapshot / Late RTS pre row, so the routine runs a new Cortex capture.
    //   Afterwards (routeplan --auto, and discord-tasks.js morning) only a snapshot captured within ROUTEPLAN_MAX_AGE_MIN (30) minutes is used; the Late RTS Snapshots sheet is never used.
    //   Older -> exit 6 with STALE DATA. --allow-stale overrides the age check (manual / tests only).
    if (arg('fresh')) { console.error('NEED CAPTURE: --fresh always asks for a new Cortex capture (the earlier pre-loadout snapshot is not used: routes get swapped in the morning). Run the capture steps (RUNBOOK 2.2: pre-prep -> Cortex capture -> pre-build), then node scripts/eff.js routeplan --station ' + station + ' --auto.'); process.exit(6); }
    if (!details && arg('auto')) {
      const lf = path.join(DATA, 'snap-' + station + '-' + today + '-pre.json');
      if (fs.existsSync(lf)) snap = JSON.parse(fs.readFileSync(lf, 'utf8'));
      if (!snap) { console.error('NEED CAPTURE: no ' + station + ' pre-loadout snapshot captured today for this tool. Run the Cortex capture first (RUNBOOK section 2).'); process.exit(6); }
    } else if (!details) snap = await getSnap('pre');
    if (!details && snap && snap.pulledAt && !arg('allow-stale')) {
      const ageMin = (nowMs - snap.pulledAt) / 60000, maxAge = +arg('max-age-min', ROUTEPLAN_MAX_AGE_MIN);
      if (ageMin > maxAge) { console.error('STALE DATA: the ' + station + ' snapshot was captured at ' + E.t(snap.pulledAt, tz) + ' ' + E.STATIONS[station].zoneWord + ', ' + Math.round(ageMin) + ' min ago (limit ' + maxAge + ' min). The route plan must use a Cortex capture made right before posting. NEED CAPTURE: run the capture steps (RUNBOOK 2.2), then build the route plan again.'); process.exit(6); }
      console.error('NOTE: Cortex data captured at ' + E.t(snap.pulledAt, tz) + ' (' + Math.round(ageMin) + ' min ago).');
    }
    if (snap && (snap.station !== station || snap.mode !== 'pre')) die('need the ' + station + ' pre-loadout snapshot');
    const ls = !details && snap ? loadLastStops(station, snap.date || today) : { map: {}, from: null };
    const r = E.routePlanPost({ station, dayMs: nowMs, details, snap, withScorecard: !!arg('scorecard'), lastStops: ls.map });
    if (!details && snap) console.error(ls.from ? 'NOTE: Last Stop times from ' + ls.from + ' (' + Object.keys(ls.map).length + ' routes).' : 'NOTE: no Cortex route-details capture for ' + station + ' ' + (snap.date || today) + ' found; the Last Stop column is left blank.');
    const f = outFile('routeplan-' + station + '.json', r);
    const s = loadState(station); const was = s.routePlan && s.routePlan.status; s.routePlan = Object.assign({ routes: r.routes, parts: r.messages.length, source: r.source }, (was === 'posted' || was === 'posting') ? { status: was } : { status: 'drafted' }); saveState(s);
    try { const sd = path.join(process.env.EFF_OUT_DIR || path.join(ROOT, 'out'), today, 'send'); fs.readdirSync(sd).filter(x => x.indexOf(station + '-routeplan-') === 0).forEach(x => fs.unlinkSync(path.join(sd, x))); } catch (e) {}
    r.messages.forEach((m, i) => sendFile(station + '-routeplan-' + (i + 1) + '.txt', m));
    r.messages.forEach((m, i) => console.log('===== message ' + (i + 1) + '/' + r.messages.length + ' (' + m.length + ' chars) =====\n' + m));
    console.log('\nsource: ' + r.source + (r.notes.length ? '\nnotes: ' + r.notes.join(' ') : '') + '\nsaved: ' + f);
  } else if (cmd === 'optin') {
    const m = E.optInPost(station);
    const s = loadState(station); if (!s.optIn) { s.optIn = { status: 'drafted' }; saveState(s); }
    sendFile(station + '-optin.txt', m);
    console.log(m + '\n\nchannel: ' + E.STATIONS[station].channel + '\n' + E.STATIONS[station].url);
  } else if (cmd === 'enroll') {
    const reactors = JSON.parse(fs.readFileSync(arg('reactors'), 'utf8'));
    const snap = arg('auto') ? await autoSnap(['pre', 'live']) : await getSnap(arg('mode') || 'pre');
    if (!snap) die('no snapshot to match reactors against (need today\'s pre or live snapshot)', 6);
    const aliases = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'aliases.json'), 'utf8'));
    let other = {}; try { other = JSON.parse(fs.readFileSync(path.join(ROOT, 'state', 'other-names.json'), 'utf8')); } catch (e) {}
    // Server nicknames (Dec 12 2026): fill each reactor's SERVER nickname from the BRDZ Robot member list (cached, read-only, matched by exact username).
    // The browser read often copies the global display name into the nickname column (Dec 12: luke03187 "Luke", server nickname "Luke Calnan").
    const sn = SN.fillServerNicks(reactors.filter(x => !x.late), station);
    if (sn.missing) console.error('NOTE: no Discord member list for ' + station + ' (/workspace/brdz-discord-bot/members-*.json); using the nicknames as captured.');
    else if (sn.filled.length) console.error('NOTE: server nickname filled from the member list for: ' + sn.filled.map(f => f.username + ' -> ' + f.nick).join(', '));
    const r = E.matchReactors(sn.reactors, snap.routes || [], aliases, other);
    const s = loadState(station); s.enrolled = r.enrolled; s.unmatched = dropOffRoute(station, sn.reactors, r.unmatched); s.lateOptIns = reactors.filter(x => x.late).map(x => x.display); s.enrolledAt = new Date(nowMs).toISOString(); saveState(s);
    const msg = [station + ' efficiency enrollment (' + today + '):', 'Enrolled (' + r.enrolled.length + '): ' + (r.enrolled.length ? r.enrolled.map(e => e.code + ' ' + E.shortName(e.driver) + ' [' + e.matchedBy + ']').join(', ') : 'nobody reacted')]
      .concat(s.unmatched.length ? ['Not matched: ' + s.unmatched.map(u => u.reactor + ' (' + u.reason + ')').join(', ')] : []).join('\n');
    console.log(msg); outFile('enroll-' + station + '.json', Object.assign({}, r, { unmatched: s.unmatched }));
    console.log('ONE-LINE: ' + station + ' sign-ups: ' + (r.enrolled.length ? r.enrolled.length + ' enrolled (' + r.enrolled.map(e => e.code + ' ' + E.shortName(e.driver)).join(', ') + ')' : 'nobody reacted with a red heart') + (s.unmatched.length ? '; not matched: ' + s.unmatched.map(u => u.reactor).join(', ') : '') + '.');
  } else if (cmd === 'textwave') {
    const snap = await getSnap('live'); const age = checkLive(snap);
    const s = loadState(station); const by = {}; snap.routes.forEach(o => { by[o.code] = o; });
    const mode = TX.mode({ practiceFlag: !!arg('practice') }), live = mode === 'live';     // practice unless switched (config/texting.json, EFF_TEXTING=live)
    const slot = arg('slot') === true ? null : (arg('slot') || null);
    if (live && !slot) die('live texting needs --slot <wave slot, e.g. 1:30p>: it is the dedupe key (date, station, slot, route)', 2);
    let rmOut = null;                                  // once per station per day, before the first wave (a catch-up runs before the next wave if it has not run yet)
    if (!arg('no-rematch')) { rmOut = doRematch(s, snap, { apply: true, slot }); if (rmOut.skipped) { rmOut = null; } else { s.rematch.firstWaveSlot = slot; console.log('REMATCH (once per day, before the first wave): ' + (rmOut.lines.length ? rmOut.lines.join('; ') : 'no changes') + '  [' + s.rematch.enrolledBefore + ' -> ' + s.rematch.enrolledAfter + ' enrolled]'); } }
    let phones = { map: {} };
    if (live) phones = TX.loadRoutePhones(station, today, nowMs, arg('phones') === true ? null : arg('phones'));   // transient capture of THIS run: route-assigned phones only
    const texts = [], toSend = [];
    (s.enrolled || []).forEach(e => {
      const o = by[e.code];
      if (e.rematchSkip) { texts.push({ code: e.code, driver: e.driver, skip: e.rematchSkip }); return; }
      if (!o) { texts.push({ code: e.code, driver: e.driver, skip: 'route not in the on-road data' }); return; }
      if ((o.transporterIds || []).indexOf(e.transporterId) < 0) { texts.push({ code: e.code, driver: e.driver, skip: 'driver no longer on this route (rescue/reassign?)' }); return; }
      if (live && TX.alreadyClaimed(s, slot, e.code)) { texts.push({ code: e.code, driver: e.driver, skip: 'already texted (or being sent) for the ' + slot + ' wave' }); return; }
      const r = E.progressText(o, station, snap.pulledAt, live ? TX.finalClaimed(s, e.code) : !!s.finalTexted[e.code]);
      if (r.skip) { texts.push({ code: e.code, driver: e.driver, skip: r.skip }); return; }
      const base = { code: e.code, driver: e.driver, body: r.body, final: !!r.final, from: 'Quo Operations +1 555-555-0100' };
      if (!live) { texts.push(Object.assign(base, { to: 'PRACTICE, not sent: would go to ' + E.shortName(e.driver) + "'s work phone" })); return; }
      const p = phones.problem ? { skip: phones.problem } : TX.phoneForDriver(e, o, phones);   // per driver: transporter id -> name -> route phone (multi-driver routes resolve each driver's own phone)
      if (p.skip) { texts.push({ code: e.code, driver: e.driver, skip: 'NO TEXT, ' + p.skip }); return; }
      toSend.push(Object.assign({}, base, { toFull: p.to }));
      texts.push(Object.assign({}, base, { to: 'route-assigned work phone ' + TX.mask(p.to), toLast4: TX.last4(p.to), phoneVia: p.via }));
    });
    if (live) {   // one phone must belong to one route: a shared number is ambiguous, so none of its routes is texted
      const byPhone = {}; toSend.forEach(x => { (byPhone[x.toFull] = byPhone[x.toFull] || []).push(x.code); });
      Object.keys(byPhone).filter(p => byPhone[p].length > 1).forEach(p => byPhone[p].forEach(code => {
        const i = toSend.findIndex(x => x.code === code); toSend.splice(i, 1);
        const t = texts.find(x => x.code === code); delete t.body; delete t.to; delete t.toLast4; t.skip = 'NO TEXT, the same route phone is on ' + byPhone[p].join(' and ') + ' (ambiguous)';
      }));
    }
    const wave = { slot, at: new Date(nowMs).toISOString(), dataAt: new Date(snap.pulledAt).toISOString(), dataAgeMin: Math.round(age), mode, texts };   // never holds a full phone number
    if (rmOut) wave.rematch = { lines: rmOut.lines, changed: rmOut.r.changed, enrolledBefore: s.rematch.enrolledBefore, enrolledAfter: s.rematch.enrolledAfter };
    const f = outFile('textwave-' + station + '-' + E.t(nowMs, tz).replace(':', '') + '.json', wave);
    s.waves.push({ slot, at: wave.at, drafted: texts.filter(x => x.body).length, skipped: texts.filter(x => x.skip).length, mode }); 
    if (live) toSend.forEach(x => s.texts.push({ code: x.code, slot, at: wave.at, status: 'sending', final: x.final }));   // claim BEFORE sending: a re-run can never text the same driver twice for this wave
    saveState(s);
    texts.forEach(x => console.log(x.body ? '[' + x.code + ' → ' + x.to + ']\n' + x.body : '[' + x.code + '] skipped: ' + x.skip));
    if (live) {
      const qf = TX.quoFile(station), calls = TX.buildQuoCalls(toSend.map(x => ({ code: x.code, to: x.toFull, body: x.body })));
      if (calls.length) { fs.mkdirSync(path.dirname(qf), { recursive: true }); fs.writeFileSync(qf, JSON.stringify({ station, date: today, slot, from: TX.QUO.from, inbox: TX.QUO.name, inboxId: TX.QUO.inboxId, waveFile: f, calls }, null, 1), { mode: 0o600 }); console.log('QUO FILE: ' + qf + '  (TRANSIENT, holds phone numbers; onroad-cleanup.sh deletes it)  calls: ' + calls.map(c => c.tool + '×' + c.codes.length).join(', ')); }
      else try { fs.unlinkSync(TX.quoFile(station)); } catch (e) {}
      const skipped = texts.filter(x => x.skip && /^NO TEXT/.test(x.skip));
      if (skipped.length) console.log('NO-TEXT: ' + skipped.map(x => x.code + ' ' + E.shortName(x.driver) + ' (' + x.skip.replace(/^NO TEXT, /, '') + ')').join('; '));
    }
    console.log('\nsaved: ' + f + '\n(' + (live ? 'LIVE: nothing is sent by eff.js; the routine sends the QUO FILE calls through user-Quo, then runs: eff.js record --what textsSent --status sent --wave <saved file> [--codes ...]' : 'drafted only; after a real send, run: eff.js record --what textsSent --status sent|practice') + ')');
  } else if (cmd === 'rematch') {
    // node scripts/eff.js rematch --station DII5 --fetch [--allow-stale]   dry run (prints who would be enrolled / switched; writes nothing)
    //                                                    --apply [--force]   also saves (still once per day unless --force; textwave does this itself before the first wave)
    const snap = await getSnap('live'); checkLive(snap);
    const s = loadState(station), apply = !!arg('apply');
    const o = doRematch(s, snap, { apply, force: !!arg('force') });
    if (o.skipped) { console.log('REMATCH skipped: ' + o.skipped); return; }
    console.log('REMATCH ' + (apply ? 'APPLIED' : 'DRY RUN (nothing saved)') + ' ' + station + ' ' + today + ' (on-road data read ' + E.t(snap.pulledAt, tz) + '): ' + s.enrolled.length + ' enrolled' + (apply ? '' : ' now; ' + o.r.enrolled.length + ' after'));
    o.r.events.forEach(e => console.log(' - ' + e.type.toUpperCase() + ': ' + (RM.describe([e], E.shortName)[0] || '') + (e.type === 'swap' || e.type === 'enrolled' || !e.why ? '' : '')));
    console.log('Enrolled after: ' + o.r.enrolled.map(e => e.code + ' ' + E.shortName(e.driver)).join(', '));
    if (apply) { saveState(s); console.log('state saved'); }
  } else if (cmd === 'texting') {
    const dir = process.env.EFF_CONFIG_DIR || path.join(ROOT, 'config'), cf = path.join(dir, 'texting.json');
    if (arg('set')) { if (['live', 'practice'].indexOf(arg('set')) < 0) die('--set live|practice', 2); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(cf, JSON.stringify({ mode: arg('set'), changedAt: new Date(nowMs).toISOString() }, null, 1)); }
    console.log('texting mode: ' + TX.mode({}) + (process.env.EFF_TEXTING ? ' (env EFF_TEXTING=' + process.env.EFF_TEXTING + ' overrides the file)' : '') + '; from ' + TX.QUO.name + ' ' + TX.QUO.from);
  } else if (cmd === 'leaderboard') {
    const snap = await getSnap('live'); checkLive(snap);
    const r = E.leaderboardPost(snap, station, snap.pulledAt, {});
    sendFile(station + '-leaderboard-' + String(arg('slot', 'adhoc')).replace(':', '') + '.txt', r.message);
    outFile('leaderboard-' + station + '-' + String(arg('slot', 'adhoc')).replace(':', '') + '.json', r);
    console.log(r.message + '\n\nranked ' + r.ranked + ' routes; skipped ' + JSON.stringify(r.skipped));
  } else if (cmd === 'guard') {
    const s = loadState(station), what = arg('what'), slot = arg('slot') || null, nowIso = new Date(nowMs).toISOString();
    let rec = what === 'leaderboard' ? s.leaderboards.find(x => x.slot === slot) : s[what];
    if (what === 'leaderboard' && !slot) die('--slot is required for leaderboard', 2);
    if (!['routePlan', 'optIn', 'leaderboard'].includes(what)) die('--what routePlan|optIn|leaderboard', 2);
    if (rec && rec.status === 'deleted') { console.log('DELETED: this ' + what + ' post was posted earlier today and later disappeared from the channel (see the FLAG). Do NOT repost it.'); process.exit(20); }
    if (rec && rec.status === 'posted') { console.log('ALREADY POSTED (' + what + (slot ? ' ' + slot : '') + (rec.messageId ? ', message ' + rec.messageId : '') + '). Do NOT post again.'); process.exit(20); }
    if (rec && rec.status === 'posting') { console.log('UNKNOWN: a post for ' + what + (slot ? ' ' + slot : '') + ' was started at ' + rec.at + ' and never confirmed. Read the channel: if the message is there run record --status posted, if it is NOT there run record --status failed, then guard again. Do NOT post until you know.'); process.exit(21); }
    if (what === 'leaderboard') { if (rec) { rec.status = 'posting'; rec.at = nowIso; } else s.leaderboards.push({ slot, status: 'posting', at: nowIso }); }
    else s[what] = Object.assign(s[what] || {}, { status: 'posting', at: nowIso });
    saveState(s); console.log('OK TO POST (marked posting). After posting and reading the channel back, run record --status posted.');
  } else if (cmd === 'status') {
    const s = loadState(station);
    console.log(JSON.stringify({ station, date: today, routePlan: s.routePlan || null, optIn: s.optIn || null, enrolled: s.enrolled.length, unmatched: s.unmatched.length, waves: s.waves.length, leaderboards: s.leaderboards, failures: s.failures }, null, 1));
  } else if (cmd === 'due') {
    // text waves (schedule.js WAVES): DII5 hh:30 ET 12:30p..9:30p; DII4 hh:30 CT 1:30p..9:30p (same instants, one combined Quo batch). "Due" = within 20 min after the slot, and not already drafted for that slot.
    const out = [];
    Object.keys(SCH.WAVES).map(st => [st, SCH.WAVES[st].mm, SCH.WAVES[st].h0, SCH.WAVES[st].h1]).forEach(([st, mm, h0, h1]) => {
      const z = E.STATIONS[st].tz, day = E.localDate(nowMs, z);
      for (let h = h0; h <= h1; h++) { const slot = E.wallMs(day, String(h).padStart(2, '0') + ':' + mm, z);
        if (nowMs >= slot && nowMs - slot <= 20 * 60000) { let s0; try { s0 = JSON.parse(fs.readFileSync(path.join(STATE, day + '-' + st + '.json'), 'utf8')); } catch (e) { s0 = { waves: [] }; }
          const have = (s0.waves || []).some(w => Math.abs(Date.parse(w.at) - slot) <= 20 * 60000); out.push({ station: st, slot: E.t(slot, z), alreadyDone: have }); } }
    });
    console.log(out.length ? out.map(o => 'WAVE DUE ' + o.station + ' ' + o.slot + (o.alreadyDone ? ' (already drafted, skip)' : '')).join('\n') : 'no text wave due');
    process.exit(out.some(o => !o.alreadyDone) ? 0 : 1);
  } else if (cmd === 'record') {
    const s = loadState(station), what = arg('what'); let status = arg('status'), exit = 0;
    // Dec 13 2026 (Clifford approved): 'posted' is only recorded after the bot API confirms the message is in the channel. Missing = 'missing' + a flag (never 'posted'); a failed check = posted but verified:false.
    let ver = null; const idArg = arg('message-id') && arg('message-id') !== true ? String(arg('message-id')) : null;
    if (['optIn', 'routePlan', 'leaderboard'].indexOf(what) >= 0 && status === 'posted' && !process.env.EFF_NO_VERIFY && !arg('no-verify')) {
      const rec0 = what === 'leaderboard' ? (s.leaderboards.find(x => x.slot === arg('slot')) || {}) : (s[what] || {});
      let first = ''; if (what === 'leaderboard') { try { first = DC.firstLine(fs.readFileSync(path.join(process.env.EFF_OUT_DIR || path.join(ROOT, 'out'), today, 'send', station + '-leaderboard-' + String(arg('slot')).replace(':', '') + '.txt'), 'utf8')); } catch (e) {} }
      ver = DC.verifyPost(station, what, { messageId: idArg || (what === 'optIn' ? rec0.messageId : null) || null }, { nowMs, first });
      if (ver.status === 'missing') {
        status = 'missing'; exit = 7;
        const ref = (idArg || rec0.messageId || arg('slot') || '').toString();
        addFlag(s, { kind: 'post-missing', what, ref, note: what + (what === 'leaderboard' ? ' ' + arg('slot') : '') + ' post was NOT recorded as posted: ' + ver.note + '. Check the channel and repost only if it is really gone.' });
        console.log('NOT RECORDED AS POSTED: ' + ver.note);
      } else if (ver.status === 'unknown') { s.failures.push(what + (what === 'leaderboard' ? ' ' + arg('slot') : '') + ' recorded posted but not verified (' + ver.note + ')'); console.log('NOTE: ' + ver.note + '; recorded as posted, unverified (the daily check will re-verify).'); }
    }
    const vf = ver ? { verified: ver.status === 'present', verifiedAt: new Date(nowMs).toISOString() } : {};
    if (what === 'optIn') s.optIn = Object.assign(s.optIn || {}, { status, messageId: idArg || (ver && ver.status === 'present' && ver.id) || (s.optIn || {}).messageId || null }, vf);
    else if (what === 'routePlan') s.routePlan = Object.assign(s.routePlan || {}, { status }, vf);
    else if (what === 'leaderboard') { const r = s.leaderboards.find(x => x.slot === arg('slot')); const extra = Object.assign({}, vf, idArg || (ver && ver.id) ? { messageId: idArg || ver.id } : {}, arg('by') && arg('by') !== true ? { by: String(arg('by')) } : {}); if (r) Object.assign(r, { status }, extra); else s.leaderboards.push(Object.assign({ slot: arg('slot'), status }, extra)); }
    else if (what === 'textsSent') {
      const w = JSON.parse(fs.readFileSync(arg('wave'), 'utf8')), only = arg('codes') && arg('codes') !== true ? String(arg('codes')).split(',').map(x => x.trim()) : null;
      w.texts.filter(x => x.body && (!only || only.indexOf(x.code) >= 0)).forEach(x => {
        const ex = s.texts.find(t => t.code === x.code && t.slot === (w.slot || null) && t.at === w.at);     // live: the 'sending' claim made when the wave was built
        if (ex) { ex.status = status; if (x.final) ex.final = true; } else s.texts.push({ code: x.code, slot: w.slot || null, at: w.at, status, final: !!x.final });
        if (x.final && status === 'sent') s.finalTexted[x.code] = true;
      });
    }
    else die('unknown --what', 2);
    if (arg('note')) s.failures.push(String(arg('note')));
    printNewFlags(s);
    saveState(s); console.log('recorded' + (status !== arg('status') ? ' as ' + status : ''));
    if (exit) process.exit(exit);
  } else if (cmd === 'verify') {
    // Daily check (Dec 13 2026): a recorded opt-in / route plan that is no longer in its channel (deleted) is set to 'deleted' and flagged ONCE, so the sign-up read stops being retried against a dead post.
    // Throttled per post to once per 50 min (rec.verifiedAt) unless --force. A failed Discord check changes nothing.
    const stations = station ? [station] : ['DII5', 'DII4'];
    stations.forEach(st => {
      let s; try { s = JSON.parse(fs.readFileSync(stateFile(st), 'utf8')); } catch (e) { return; }
      if (!s.flags) s.flags = [];
      let changed = false;
      ['optIn', 'routePlan'].forEach(what => {
        const rec = s[what]; if (!rec || rec.status !== 'posted') return;
        if (!arg('force') && rec.verifiedAt && nowMs - Date.parse(rec.verifiedAt) < 50 * 60000) return;
        const v = DC.verifyPost(st, what, rec, { nowMs });
        if (v.status === 'unknown') { console.log('VERIFY ' + st + ' ' + what + ': could not check (' + v.note + ')'); return; }
        rec.verifiedAt = new Date(nowMs).toISOString(); changed = true;
        if (v.status === 'present') { rec.verified = true; if (!rec.messageId && v.id && what === 'optIn') rec.messageId = v.id; console.log('VERIFY ' + st + ' ' + what + ': present'); return; }
        rec.status = 'deleted'; rec.verified = false; rec.deletedSeenAt = rec.verifiedAt; rec.wasMessageId = rec.messageId || null;
        s.failures = s.failures || []; s.failures.push(what + ' post is gone from the channel (' + v.note + ')');
        addFlag(s, { kind: 'post-deleted', what, ref: rec.messageId || '', note: (what === 'optIn' ? 'Opt-in' : 'Route plan') + ' post' + (rec.messageId ? ' ' + rec.messageId : '') + ' was posted but is no longer in the channel (deleted). ' + (what === 'optIn' ? 'Sign-up reactions can no longer be read; no more retries today.' : 'Not reposting.') });
        console.log('VERIFY ' + st + ' ' + what + ': MISSING -> status set to deleted');
      });
      const before = (s.flags || []).filter(x => !x.reported).length; printNewFlags(s);
      if (changed || before) saveState(s);
    });
  } else if (cmd === 'flags') {
    // list the attention flags of both stations; --ack marks the unreported ones as reported (what 'FLAG:' lines and the watchdog's OVERDUE 'TELL CLIFFORD' items do)
    ['DII5', 'DII4'].forEach(st => { let s; try { s = JSON.parse(fs.readFileSync(stateFile(st), 'utf8')); } catch (e) { return; } (s.flags || []).forEach(x => console.log((x.reported ? 'reported   ' : 'UNREPORTED ') + st + ' ' + x.note));
      if (arg('ack') && (s.flags || []).some(x => !x.reported)) { s.flags.forEach(x => { x.reported = true; }); saveState(s); console.log('acknowledged ' + st); } });
  } else if (cmd === 'eod') {
    const states = ['DII5', 'DII4'].map(st => { try { return JSON.parse(fs.readFileSync(stateFile(st), 'utf8')); } catch (e) { return null; } }).filter(Boolean);
    // off-route reactors (hearted but not working today) are not reported (Clifford, Dec 13 2026); also cleans up a state written before this rule
    states.forEach(s0 => { if (!(s0.unmatched || []).length) return; try {
      let rx = []; try { rx = JSON.parse(fs.readFileSync(path.join(STATE, 'reactors-' + s0.station + '-' + s0.date + '.json'), 'utf8')); } catch (e) {}
      rx = SN.fillServerNicks(rx.filter(x => !x.late), s0.station).reactors;
      let al = {}; try { al = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'aliases.json'), 'utf8')); } catch (e) {}
      const names = dayDriverNames(s0.station, []); if (!names.length) return;
      const byLabel = {}; rx.forEach(x => { byLabel[[x.serverNick, x.nickname, x.display, x.username].filter(Boolean).join(' / ')] = x; });
      s0.unmatched = s0.unmatched.filter(u => { const parts = String(u.reactor).split(' / '); return RM.resemblesAnyDriver(byLabel[u.reactor] || { display: parts[0], nickname: parts[1], username: parts[2] }, names, al); });
    } catch (e) {} });
    console.log(states.length ? E.eodSummary(states) : 'No efficiency activity recorded for ' + today + '.');
  } else die('unknown command ' + cmd);
})().catch(e => die(e.message, 1));
