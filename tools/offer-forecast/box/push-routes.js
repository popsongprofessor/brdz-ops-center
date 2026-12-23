#!/usr/bin/env node
/* Validate the Cortex route files from pull-cdp.js and write them to the Offer Forecast's Routes column.
 *   node box/push-routes.js [--dir out] [--request-id ID] [--trigger scheduled|refresh] [--dry-run]
 *   node box/push-routes.js --running [--request-id ID] [--trigger T]     tell the tool a pull has started
 *   node box/push-routes.js --fail "reason" [--request-id ID] [--trigger T]   tell the tool the pull failed (nothing written)
 * Rule per week (Clifford, 12/10, replaces the 12/7 "target + flex-up" rule):
 *   routes = the HIGHEST of  Flex-up Route Target,  Route Target (Okami),  Scheduled routes.   0, blank or "-" = absent.
 *   All three absent -> week skipped. A week where Flex-up Route Target is the highest is flagged.
 * Safeguards: a week over 3000, or more than 2x up or down versus the value currently stored (when that is over 50), is SKIPPED and flagged.
 * Writing: POST {type:'routes'} to the EXISTING Offer Forecast web app (the existing Offer Forecast write call), then reads the blob back
 *          and checks every written week. Status/as-of/snapshot go to the BRDZ Robot web app (CortexPull.gs).
 * Secrets: /workspace/brdz-offer-cortex/.env (OPS_URL OPS_KEY ROBOT_URL ROBOT_KEY), made by make-env.sh. Never printed.
 */
'use strict';
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const DRY = !!opt('dry-run'), RID = opt('request-id', '') === true ? '' : opt('request-id', ''), TRIGGER = opt('trigger', RID ? 'refresh' : 'scheduled');
const DIR = opt('dir', path.join(__dirname, '..', 'out'));
const STATIONS = ['DII4', 'DII5'], MAX_ROUTES = 3000, JUMP = 2, MAX_AHEAD_DAYS = 31 * 7;   // rolling window: up to ~30 weeks ahead

function env() { const f = path.join(__dirname, '..', '.env'), o = {}; if (fs.existsSync(f)) fs.readFileSync(f, 'utf8').split('\n').forEach((l) => { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m) o[m[1]] = m[2].trim(); }); ['OPS_URL', 'OPS_KEY', 'ROBOT_URL', 'ROBOT_KEY'].forEach((k) => { if (process.env['OFFER_' + k]) o[k] = process.env['OFFER_' + k]; }); return o; }   // collector: OFFER_* from its own environment
const E = env();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* Apps Script answers errors (quota, timeout, a throw inside doGet/doPost, a bad /exec URL, a sign-in wall) with an HTML page and
 * status 200, not JSON. Read the body as text, parse it ourselves, retry, and say plainly what came back. Never logs the URL or key. */
async function getJson(url, init, label, tries) {
  let last = '';
  for (let a = 0; a < (tries || 3); a++) {
    try {
      const r = await fetch(url, Object.assign({ redirect: 'follow' }, init || {}));
      const tx = await r.text();
      try { return JSON.parse(tx); } catch (e) {
        const title = (tx.match(/<title>([^<]{0,80})/i) || [])[1] || tx.replace(/\s+/g, ' ').slice(0, 60);
        last = `${label}: got ${r.status} ${(r.headers.get('content-type') || '').split(';')[0]} instead of JSON ("${title.trim()}")`;
      }
    } catch (e) { last = `${label}: ${e.message}`; }
    if (a < (tries || 3) - 1) await sleep(2000 * (a + 1));
  }
  throw new Error(last);
}
async function post(url, body) {
  const j = await getJson(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }, 'POST ' + (body.type || ''), body.type === 'routes' ? 1 : 3);
  if (!j.ok) throw new Error(j.error || 'request failed'); return j;
}
async function storedWeeks() {      // current Routes numbers per station/week from the shared blob (read only)
  const j = await getJson(E.OPS_URL + '?key=' + encodeURIComponent(E.OPS_KEY) + '&t=' + Date.now(), null, 'read shared copy', 3);
  if (!j.ok) throw new Error('could not read the shared copy (' + (j.error || 'no ok') + ')');
  const of = (j.data && j.data.offerForecast) || {}, out = {};
  STATIONS.forEach((s) => { out[s] = {}; const w = (of[s] && of[s].weeks) || {}; Object.keys(w).forEach((k) => { out[s][k] = w[k].routes; }); });
  return out;
}
const report = (state, extra) => DRY ? console.log('[dry-run] status ->', state, JSON.stringify(extra || {}).slice(0, 600))
  : post(E.ROBOT_URL, Object.assign({ key: E.ROBOT_KEY, type: 'cortexPullReport', requestId: RID, trigger: TRIGGER, state }, extra || {}));

/* Pure. Turns one station file into entries to write + notes. Exported for tests. */
function build(file, prev, now) {
  const skipped = [], flags = [], entries = [];
  now = now || new Date();
  if (!file || !Array.isArray(file.weeks) || !file.weeks.length) return { entries, skipped: ['no weeks in file'], flags };
  file.weeks.forEach((w) => {
    const ok = (x) => x == null || (typeof x === 'number' && Number.isFinite(x));
    if (w.error) { skipped.push(`${w.date}: read failed (${w.error})`); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(w.date) || new Date(w.date + 'T12:00:00').getDay() !== 0) { skipped.push(`${w.date}: not a Sunday date`); return; }
    const d = new Date(w.date + 'T12:00:00');
    if (d < new Date(now.getTime() - 7 * 864e5) || d > new Date(now.getTime() + MAX_AHEAD_DAYS * 864e5)) { skipped.push(`${w.date}: outside the planning window`); return; }
    if (!ok(w.target) || !ok(w.scheduled) || !ok(w.flexUp)) { skipped.push(`${w.date}: not a number`); return; }
    const pos = (x) => (x == null || !(x > 0) ? null : x);                     // 0, blank or "-" = absent
    const t = pos(w.target), s = pos(w.scheduled), f = pos(w.flexUp);
    if (t == null && s == null && f == null) { skipped.push(`${w.date}: no Route Target, Flex-up Route Target or Scheduled routes`); return; }
    const routes = Math.max(t || 0, f || 0, s || 0);
    // Who won (ties go to Route Target, then Scheduled) — only a STRICT flex-up win is flagged.
    const from = (t != null && t === routes) ? 'Route Target' : (s != null && s === routes) ? 'Scheduled' : 'Flex-up Route Target';
    const flexWins = from === 'Flex-up Route Target';
    if (routes > MAX_ROUTES) { skipped.push(`${w.date}: ${routes} is over ${MAX_ROUTES}`); return; }
    const was = prev && prev[w.date];
    if (was && was > 50 && (routes > was * JUMP || routes < was / JUMP)) { skipped.push(`${w.date}: ${routes} vs ${was} stored (more than ${JUMP}x change)`); return; }
    if (flexWins) flags.push(`${w.date}: Flex-up Route Target ${f} is the highest (Route Target ${t == null ? '-' : t}, Scheduled ${s == null ? '-' : s})`);
    if (w.domCheck === false) flags.push(`${w.date}: page table and API disagreed (used API)`);
    // ROUND 3: peak-day routes for Van Planning = the SAME rule (highest of Flex-up Route Target, Route Target, Scheduled) applied to each row's busiest day.
    let peak = null;
    const pT = pos(w.peakTarget), pS = pos(w.peakScheduled), pF = pos(w.peakFlexUp);
    if (pT != null || pS != null || pF != null) {
      peak = Math.max(pT || 0, pF || 0, pS || 0);
      if (peak > routes) { flags.push(`${w.date}: peak-day ${peak} is above the weekly total ${routes}, peak not used`); peak = null; }
      else if (peak * 7 < routes * 0.98) { flags.push(`${w.date}: peak-day ${peak} x 7 is below the weekly total ${routes}, peak not used`); peak = null; }
    }
    entries.push({ date: w.date, routes, target: t, scheduled: s, flexUp: f, from, flagged: flexWins, peak });
  });
  return { entries, skipped, flags };
}
/* ROUND 4 (12/10): the Fleet dashboard read. Pure, exported. Takes the parsed out/fleet-vehicles.json (or null) and returns {fleet, notes}:
 * fleet = null when it must not be sent (missing, stale, a station without vans, or fewer vans than a sane fleet), otherwise {capturedAt, source, dash, rows}. Never throws. */
function buildFleet(file, now) {
  const notes = []; now = now || new Date();
  if (!file || !Array.isArray(file.rows)) return { fleet: null, notes: ['Fleet dashboard: no read this run'] };
  const age = (now.getTime() - new Date(file.capturedAt).getTime()) / 60000;
  if (!(age > -2 && age < 45)) return { fleet: null, notes: ['Fleet dashboard: the saved read is ' + Math.round(age) + ' min old, not used'] };
  const rows = file.rows.filter((r) => r && typeof r.stationCode === 'string');
  const by = {}; STATIONS.forEach((st) => { by[st] = rows.filter((r) => r.stationCode === st).length; });
  const missing = STATIONS.filter((st) => by[st] < 5);
  if (missing.length) return { fleet: null, notes: ['Fleet dashboard: fewer than 5 vans for ' + missing.join(', ') + ' (' + STATIONS.map((st) => st + ' ' + by[st]).join(', ') + '), not used'] };
  if (rows.length > 600) return { fleet: null, notes: ['Fleet dashboard: ' + rows.length + ' rows is more than expected, not used'] };
  (file.notes || []).forEach((n) => notes.push('Fleet dashboard: ' + n));
  return { fleet: { capturedAt: file.capturedAt, source: file.source || 'Fleet dashboard', dash: file.dash || {}, rows: rows.filter((r) => STATIONS.indexOf(r.stationCode) >= 0) }, notes };
}
/* ROUND 5 (12/14): the two finished weeks for Van Planning's "Last 2 weeks". Pure, exported. Takes the parsed out/past-weeks.json (or null); returns {past, notes}.
 * past = [{station, weekOf, okami[7], flexUp[], scheduled[7], completed[7], efr, efrBase, allowance, supplemental, efrType, maxExecuted}] or null. Never throws. */
function buildPast(file, now) {
  const notes = []; now = now || new Date();
  if (!file || !Array.isArray(file.weeks)) return { past: null, notes: ['Past weeks: no read this run'] };
  const age = (now.getTime() - new Date(file.capturedAt).getTime()) / 60000;
  if (!(age > -2 && age < 45)) return { past: null, notes: ['Past weeks: the saved read is ' + Math.round(age) + ' min old, not used'] };
  const num7 = (a) => Array.isArray(a) && a.length === 7 && a.every((x) => typeof x === 'number' && x >= 0 && x < 2000);
  const past = [];
  file.weeks.forEach((w) => {
    if (!w || STATIONS.indexOf(w.station) < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(w.weekOf))) return;
    if (!num7(w.okami) || !num7(w.completed) || !num7(w.scheduled)) { notes.push('Past weeks: ' + w.station + ' ' + w.weekOf + ' has no clean 7-day read, not used'); return; }
    if (w.efr != null && !(w.efr >= 0 && w.efr < 2000)) { notes.push('Past weeks: ' + w.station + ' ' + w.weekOf + ' EFR ' + w.efr + ' looks wrong, EFR left blank'); w = Object.assign({}, w, { efr: null }); }
    past.push({ station: w.station, weekOf: w.weekOf, okami: w.okami, flexUp: Array.isArray(w.flexUp) ? w.flexUp : [], scheduled: w.scheduled, completed: w.completed, efr: w.efr == null ? null : w.efr, efrBase: w.efrBase == null ? null : w.efrBase, allowance: w.allowance == null ? null : w.allowance, supplemental: w.supplemental == null ? null : w.supplemental, efrType: String(w.efrType || '').slice(0, 12), maxExecuted: w.maxExecuted == null ? null : w.maxExecuted });
  });
  (file.notes || []).forEach((n) => notes.push('Past weeks: ' + n));
  return { past: past.length ? past : null, notes: past.length ? notes : notes.concat(['Past weeks: nothing usable']) };
}
module.exports = { build, buildFleet, buildPast };

async function main() {
  if (opt('fail')) { await report('failed', { error: String(opt('fail')) }); console.log('reported failure'); return; }
  if (opt('running')) { await report('running'); console.log('reported running'); return; }
  let prev = null, prevErr = '';
  if (!DRY || E.OPS_URL) { try { prev = await storedWeeks(); } catch (e) { prevErr = e.message; console.error('note: could not read stored weeks, the 2x check is off:', e.message); } }
  const notes = [], written = {}, snapshot = [], fileNotes = [];
  if (prevErr) notes.push('2x safety check skipped (' + prevErr.slice(0, 120) + ')');   // shown under Refresh, not only in the routine log
  for (const st of STATIONS) {
    const f = path.join(DIR, `cortex-routes-${st}.json`);
    if (!fs.existsSync(f)) { notes.push(`${st}: no file`); continue; }
    const file = JSON.parse(fs.readFileSync(f, 'utf8'));
    const ageMin = (Date.now() - new Date(file.capturedAt).getTime()) / 60000;
    if (file.station !== st || !(ageMin > -2 && ageMin < 45)) { notes.push(`${st}: file is for ${file.station} / ${Math.round(ageMin)} min old, not used`); continue; }
    const r = build(file, prev && prev[st]);
    r.skipped.forEach((x) => notes.push(`${st} SKIPPED ${x}`)); r.flags.forEach((x) => notes.push(`${st} FLAG ${x}`)); (file.notes || []).forEach((x) => fileNotes.push(`${st} ${x}`));
    if (r.entries.length < 3) { notes.push(`${st}: only ${r.entries.length} usable weeks, nothing written`); continue; }
    written[st] = r.entries;
    r.entries.forEach((e) => snapshot.push({ station: st, week: e.date, target: e.target, scheduled: e.scheduled, flexUp: e.flexUp, routes: e.routes, peak: e.peak == null ? null : e.peak, flag: e.flagged ? 'flex-up highest' : '' }));
  }
  // ROUND 4: fleet dashboard counts. A failed or missing fleet read only adds a note; the route pull is unaffected.
  let fleet = null;
  try {
    const ffile = path.join(DIR, 'fleet-vehicles.json'), efile = path.join(DIR, 'fleet-error.json');
    if (fs.existsSync(ffile)) { const b = buildFleet(JSON.parse(fs.readFileSync(ffile, 'utf8'))); fleet = b.fleet; b.notes.forEach((x) => notes.push(x)); }
    else if (fs.existsSync(efile)) { const e = JSON.parse(fs.readFileSync(efile, 'utf8')); notes.push('Fleet dashboard read failed: ' + String(e.error || 'unknown').slice(0, 160) + ' (van counts not updated)'); }
    else notes.push('Fleet dashboard: no read this run (van counts not updated)');
  } catch (e) { notes.push('Fleet dashboard read could not be used: ' + String(e.message || e).slice(0, 120)); }
  // ROUND 5: the two finished weeks (Last 2 weeks table). A missing or failed read only adds a note.
  let past = null;
  try {
    const pfile = path.join(DIR, 'past-weeks.json'), pefile = path.join(DIR, 'past-error.json');
    if (fs.existsSync(pfile)) { const b = buildPast(JSON.parse(fs.readFileSync(pfile, 'utf8'))); past = b.past; b.notes.forEach((x) => notes.push(x)); }
    else if (fs.existsSync(pefile)) { const e = JSON.parse(fs.readFileSync(pefile, 'utf8')); notes.push('Past weeks read failed: ' + String(e.error || 'unknown').slice(0, 160) + ' (Last 2 weeks not updated)'); }
    else notes.push('Past weeks: no read this run (Last 2 weeks not updated)');
  } catch (e) { notes.push('Past weeks read could not be used: ' + String(e.message || e).slice(0, 120)); }
  const sts = Object.keys(written);
  if (!sts.length) { await report('failed', { error: (notes.concat(fileNotes).join('; ') || 'no data').slice(0, 400) }); console.error('nothing written:', notes); process.exit(1); }
  for (const st of sts) {
    const payload = { station: st, entries: written[st].map((e) => ({ date: e.date, routes: e.routes })), capturedAt: new Date().toISOString(), from: 'https://logistics.amazon.com/scheduling/planning' };
    if (DRY) console.log('[dry-run] POST routes', st, JSON.stringify(payload.entries.map((e) => e.date.slice(5) + '=' + e.routes).join(' '))); else await post(E.OPS_URL, Object.assign({ key: E.OPS_KEY, type: 'routes', by: 'BRDZ Cortex Pull (' + TRIGGER + ')' }, payload));
  }
  if (!DRY) {   // read back and check
    try {
      const back = await storedWeeks();
      sts.forEach((st) => written[st].forEach((e) => { if (back[st][e.date] !== e.routes) notes.push(`${st} CHECK ${e.date}: wrote ${e.routes} but the shared copy shows ${back[st][e.date]}`); }));
    } catch (e) { notes.push('read-back check not done: ' + e.message); }
  }
  const bad = notes.some((n) => / CHECK |not done/.test(n));   // fleet notes never make the pull partial
  const lastWk = (st) => written[st][written[st].length - 1].date;
  const summary = sts.map((st) => `${st} ${written[st].length} weeks to ${lastWk(st).slice(5).replace('-', '/')}`).join(', ') + (notes.length ? ` · ${notes.length} note${notes.length > 1 ? 's' : ''}` : '');
  // lastWeek per station lets the page show exactly the weeks Cortex has published (rolling window).
  const lastWeek = {}; sts.forEach((st) => { lastWeek[st] = lastWk(st); });
  await report(sts.length === STATIONS.length && !bad ? 'done' : 'partial', { asOf: new Date().toISOString(), summary, lastWeek, problems: notes.concat(fileNotes).slice(0, 12), weeks: snapshot, fleet, past });
  console.log('done:', summary); notes.concat(fileNotes).forEach((n) => console.log('  ' + n));
}
if (require.main === module) main().catch(async (e) => { console.error('push failed:', e.message); try { await report('failed', { error: e.message }); } catch (x) {} process.exit(1); });
