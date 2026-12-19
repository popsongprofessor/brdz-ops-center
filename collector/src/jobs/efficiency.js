'use strict';
// Efficiency Discord posts (Grok/Moonwood "BRDZ Efficiency" routines), with Grok's own text rules (tools/efficiency/src/efficiency.js):
//   eff-morning <ST>  (DII5 10:30 AM ET, DII4 11:00 AM CT): fresh Cortex pre-loadout capture with route details (same capture as the
//                     Late RTS pre-loadout map), route plan table (Route | Driver | Departs | Last Stop | Clock Out), then the ❤️ opt-in post.
//   eff-signups <ST>  (after the opt-in cutoff: DII5 12:00 PM ET, DII4 12:15 PM CT): reads the ❤️ reactions and matches them to today's drivers.
//   leaderboards      after each Late RTS on-road update that lands near a slot (DII5 3:15/6:15/9:15/10:30 PM ET, DII4 2:15/5:15/8:15/9:30 PM CT).
//   eff-eod           (11:20 PM ET): the day's summary, kept in DATA_DIR/efficiency and logged.
// Posts go to each station's #efficiency-aka-daily-progress through the BRDZ Robot bot, mentions off, and only with EFF_POSTS=live
// (until then each post is kept in DATA_DIR/eff-dry-run). A post is recorded before the next one, and nothing is ever posted twice.
// Progress texts to opted-in drivers are NOT ported (Grok sent them to route-assigned phones, which the collector does not read).
const fs = require('fs'), path = require('path');
const { env } = require('../config');
const { Discord } = require('../discord');
const LR = require('./late-rts');
const E = require(path.join(__dirname, '..', '..', '..', 'tools', 'efficiency', 'src', 'efficiency.js'));
const S = require(path.join(require('../config').LEGACY, 'late-rts', 'pipeline', 'sheet-store.js'));
const CH = { DII5: { guild: '1338554115969781834', channel: '1338554116175167592' }, DII4: { guild: '1532467808103829696', channel: '1532467811341828309' } };
const ALIASES = { 'k1ng skitzo': 'Jaime Cerda' };                    // Grok config/aliases.json
const HEART = encodeURIComponent('❤️');
const LB_EARLY_MIN = 10, LB_LATE_MIN = 40;                           // a leaderboard uses an update that finished 10 min before to 40 min after its slot

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const today = (st, ms) => E.localDate(ms, E.STATIONS[st].tz);
function dir(dataDir) { const d = path.join(dataDir, 'efficiency'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; }
const stateFile = (dataDir, st, day) => path.join(dir(dataDir), `state-${st}-${day}.json`);
function loadState(dataDir, st, day) { return readJson(stateFile(dataDir, st, day), { station: st, date: day, leaderboards: [], failures: [], enrolled: [], unmatched: [], texts: [], waves: [] }); }
function saveState(dataDir, s) { fs.writeFileSync(stateFile(dataDir, s.station, s.date), JSON.stringify(s), { mode: 0o600 }); }
const live = () => env('EFF_POSTS') === 'live';
let dryN = 0;

function client({ discord, dataDir, log }) { return discord || new Discord({ token: env('DISCORD_BOT_TOKEN'), dryRun: false, dataDir, log }); }
// one message in the station's efficiency channel -> message id ('dry-run' when not live)
async function post(d, st, content, { dataDir, log, isLive = live() }) {
  if (!isLive) {
    const dd = path.join(dataDir, 'eff-dry-run'); fs.mkdirSync(dd, { recursive: true, mode: 0o700 });
    const f = path.join(dd, `${new Date().toISOString().replace(/[:.]/g, '-')}-${st}-${++dryN}.txt`); fs.writeFileSync(f, content, { mode: 0o600 });
    log(`efficiency ${st}: DRY RUN post kept in ${f}`); return 'dry-run';
  }
  const m = await d._req('POST', `/channels/${CH[st].channel}/messages`, { content, allowed_mentions: { parse: [] } });
  return m && m.id;
}

// Guard while Grok may still post: a matching post already in the channel today (any author) means we skip ours.
async function alreadyInChannel(d, st, re, sinceMs) {
  try {
    const ms = await d._req('GET', `/channels/${CH[st].channel}/messages?limit=50`) || [];
    return ms.some(m => Date.parse(m.timestamp) >= sinceMs && re.test(String(m.content || '')));
  } catch (e) { return false; }
}
const dayStart = (st, ms) => E.wallMs(today(st, ms), '00:00', E.STATIONS[st].tz);
async function morning({ browser, sink, station: st, log = () => {}, dataDir, origin, now = Date.now(), discord, isLive = live(), capture = LR.capture }) {
  const day = today(st, now), s = loadState(dataDir, st, day);
  const done = x => x && ['posted', 'dry-run', 'failed', 'skipped'].includes(x.status);
  if (done(s.routePlan) && done(s.optIn)) { log(`efficiency ${st}: morning posts already done today`); return { already: true }; }
  let rp = null;
  if (!done(s.routePlan)) {
    const r = await capture(browser, st, { mode: 'pre', budgetMs: 9 * 60000, log, origin });
    const b = r.ok ? LR.buildPre(st, r.capture, await LR.context(sink, st), { now: Date.now() }) : { refuse: LR.REASONS[r.reason] || r.reason };
    if (!b.snap) { log(`efficiency ${st}: no route plan: ${b.refuse}`); s.failures.push('route plan: ' + b.refuse); saveState(dataDir, s); return { error: b.refuse, signIn: r.reason === 'SIGNIN' }; }
    fs.writeFileSync(path.join(dir(dataDir), `routes-${st}-${day}.json`), JSON.stringify((b.snap.routes || []).map(o => ({ code: o.code, driver: o.driver, transporterIds: o.transporterIds || [], addon: !!o.addon }))), { mode: 0o600 });
    rp = E.routePlanPost({ station: st, dayMs: now, snap: b.snap, lastStops: E.lastStopsFromDetails(r.capture.details || {}) });
    if (rp.notes.length) log(`efficiency ${st}: ${rp.notes.join(' ')}`);
  }
  const d = client({ discord, dataDir, log });
  if (rp && isLive && await alreadyInChannel(d, st, /Route Plan –/, dayStart(st, now))) { s.routePlan = { status: 'posted', by: 'other', routes: rp.routes, parts: rp.messages.length }; saveState(dataDir, s); rp = null; log(`efficiency ${st}: a route plan is already in the channel today; not posting ours`); }
  if (rp) {
    s.routePlan = { status: 'posting', routes: rp.routes, parts: rp.messages.length, ids: [], at: new Date().toISOString() }; saveState(dataDir, s);
    try { for (const m of rp.messages) { s.routePlan.ids.push(await post(d, st, m, { dataDir, log, isLive })); saveState(dataDir, s); } s.routePlan.status = isLive ? 'posted' : 'dry-run'; }
    catch (e) { s.routePlan.status = 'failed'; s.failures.push('route plan: ' + e.message.slice(0, 120)); }
    saveState(dataDir, s);
  }
  if (!done(s.optIn) && isLive && await alreadyInChannel(d, st, /red heart emoji/, dayStart(st, now))) { s.optIn = { status: 'skipped', by: 'other' }; saveState(dataDir, s); log(`efficiency ${st}: an opt-in post is already in the channel today; not posting ours`); }
  if (!done(s.optIn) && s.optIn?.status !== 'skipped') {
    s.optIn = { status: 'posting', at: new Date().toISOString() }; saveState(dataDir, s);
    try { s.optIn.id = await post(d, st, E.optInPost(st), { dataDir, log, isLive }); s.optIn.status = isLive ? 'posted' : 'dry-run'; }
    catch (e) { s.optIn.status = 'failed'; s.failures.push('opt-in: ' + e.message.slice(0, 120)); }
    saveState(dataDir, s);
  }
  log(`efficiency ${st}: route plan ${s.routePlan.status} (${s.routePlan.routes} routes, ${s.routePlan.parts} messages), opt-in ${s.optIn.status}`);
  return { routePlan: s.routePlan.status, optIn: s.optIn.status };
}

async function otherNames(sink) {
  try {
    const rows = await sink.read(S.SCORECARD_ID, 'Drivers'), h = rows[0] || [], iN = h.indexOf('Driver'), iO = h.indexOf('Other Names (for matching)'), iL = h.indexOf('Legal Name (Associates)'), out = {};
    rows.slice(1).forEach(r => { const alts = [r[iL]].concat(String(r[iO] || '').split(/[,;/]/)).map(x => (x || '').trim()).filter(x => x && x !== r[iN]); if (alts.length) out[r[iN]] = alts; });
    return out;
  } catch (e) { return {}; }
}
async function signups({ sink, station: st, log = () => {}, dataDir, now = Date.now(), discord }) {
  const day = today(st, now), s = loadState(dataDir, st, day);
  if (s.enrolledAt) return { already: true };
  if (!s.optIn || s.optIn.status !== 'posted' || !s.optIn.id) { log(`efficiency ${st}: sign-ups not read: no opt-in post today (${s.optIn ? s.optIn.status : 'not run'})`); return { skipped: true }; }
  const d = client({ discord, dataDir, log }), users = [];
  let after = '';
  for (let i = 0; i < 10; i++) {
    const b = await d._req('GET', `/channels/${CH[st].channel}/messages/${s.optIn.id}/reactions/${HEART}?limit=100${after ? '&after=' + after : ''}`);
    if (!b || !b.length) break; users.push(...b.filter(u => !u.bot)); if (b.length < 100) break; after = b[b.length - 1].id;
  }
  const reactors = [];
  for (const u of users) { const nick = await d.nick(CH[st].guild, u.id, ''); reactors.push({ display: u.global_name || u.username, nickname: nick || '', username: u.username }); }
  const routes = readJson(path.join(dir(dataDir), `routes-${st}-${day}.json`), []);
  const r = E.matchReactors(reactors, routes, ALIASES, await otherNames(sink));
  const names = routes.map(o => o.driver).filter(Boolean), RM = require(path.join(__dirname, '..', '..', '..', 'tools', 'efficiency', 'src', 'rematch.js'));
  s.enrolled = r.enrolled; s.enrolledAt = new Date(now).toISOString();
  s.unmatched = (r.unmatched || []).filter(u => { const p = String(u.reactor).split(' / '); return RM.resemblesAnyDriver({ display: p[0], nickname: p[1], username: p[2] }, names, ALIASES); });
  saveState(dataDir, s);
  log(`efficiency ${st}: sign-ups: ${reactors.length} reacted, ${r.enrolled.length} enrolled${s.unmatched.length ? ', ' + s.unmatched.length + ' not matched' : ''}`);
  return { reacted: reactors.length, enrolled: r.enrolled.length };
}

// After a good Late RTS on-road update: post the leaderboard for a slot this update belongs to (once per slot, never late).
async function afterLiveUpdate({ station: st, snap, capEnd, dataDir, log = () => {}, discord, isLive = live() }) {
  if (!dataDir || !snap) return null;
  const tz = E.STATIONS[st].tz, day = today(st, capEnd), s = loadState(dataDir, st, day);
  const slot = (E.CFG.LEADER_SLOTS[st] || []).find(x => {
    const m = x.match(/^(\d{1,2}):(\d{2})([ap])$/); const at = E.wallMs(day, String(+m[1] % 12 + (m[3] === 'p' ? 12 : 0)).padStart(2, '0') + ':' + m[2], tz);
    return capEnd >= at - LB_EARLY_MIN * 60000 && capEnd <= at + LB_LATE_MIN * 60000;
  });
  if (!slot || s.leaderboards.some(x => x.slot === slot)) return null;
  const lb = E.leaderboardPost(snap, st, capEnd);
  if (!lb.ranked) { s.leaderboards.push({ slot, status: 'missed', note: 'no ranked routes' }); saveState(dataDir, s); return { slot, missed: true }; }
  if (isLive && await alreadyInChannel(client({ discord, dataDir, log }), st, /fastest vs\. Amazon's plan/, capEnd - (LB_EARLY_MIN + LB_LATE_MIN) * 60000)) { s.leaderboards.push({ slot, status: 'posted', by: 'other' }); saveState(dataDir, s); log(`efficiency ${st}: ${slot} leaderboard already in the channel; not posting ours`); return { slot, status: 'other' }; }
  const rec = { slot, status: 'posting', at: new Date().toISOString() }; s.leaderboards.push(rec); saveState(dataDir, s);
  try { rec.id = await post(client({ discord, dataDir, log }), st, lb.message, { dataDir, log, isLive }); rec.status = isLive ? 'posted' : 'dry-run'; }
  catch (e) { rec.status = 'failed'; s.failures.push('leaderboard ' + slot + ': ' + e.message.slice(0, 120)); }
  saveState(dataDir, s);
  log(`efficiency ${st}: ${slot} leaderboard ${rec.status} (${lb.ranked} ranked)`);
  return { slot, status: rec.status };
}

async function eod({ station, log = () => {}, dataDir, now = Date.now() }) {
  const states = ['DII5', 'DII4'].map(st => readJson(stateFile(dataDir, st, today(st, now)), null)).filter(Boolean)
    .map(s => Object.assign({}, s, { leaderboards: s.leaderboards.map(x => x.status === 'dry-run' ? Object.assign({}, x, { status: 'posted' }) : x) }));
  const text = states.length ? E.eodSummary(states) : 'No efficiency activity recorded today.';
  fs.writeFileSync(path.join(dir(dataDir), `eod-${today('DII5', now)}.txt`), text, { mode: 0o600 });
  log('efficiency end-of-day:\n' + text.split('\n').filter(l => !/^- (Enrolled|Reactors not matched|Re-match)/.test(l)).join('\n'));
  return { states: states.length };
}
module.exports = { morning, signups, afterLiveUpdate, eod, run: morning, CH };
