'use strict';
// Offer Forecast / Van Planning Cortex route pull (Grok's Aravis "Cortex route pull": Wed 9 PM, Thu + Fri 7 AM ET, and the Refresh button).
// Same reads as Grok's tools/offer-forecast/box/pull-cdp.js, in the collector's own Chrome instead of a DevTools port:
//   1. Capacity Planning page per station: the page's own weekly-summary API (up to 20 weeks) + the read-only week-arrow walk (flex-up row)
//   2. Fleet dashboard: tiles + the vehicle list (no VIN, plate or id kept)
//   3. Past 2 weeks: weekly-summary + afs-summary (EFR) for Van Planning's "Last 2 weeks"
// Then Grok's push-routes.js (unchanged rules and safeguards) writes the Routes column through the Offer Forecast web app and reports
// status to the BRDZ Robot web app. Needs OFFER_OPS_KEY and OFFER_ROBOT_KEY in .env (URLs default below). READ-ONLY in Cortex: only the
// ">" week arrow is clicked.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { CORTEX, env } = require('../config');
const BOX = path.join(__dirname, '..', '..', '..', 'tools', 'offer-forecast', 'box');
const P = require(path.join(BOX, 'pull-cdp.js'));
const OPS_URL = 'https://script.google.com/macros/s/AKfycbwhiI5eiWZX-s4OK5Z-eCfRWrw5UmgEoWnWgomTFCNug-XkLQ0A_AlMBiLGwa98ts2B/exec';
const ROBOT_URL = 'https://script.google.com/macros/s/AKfycbwvtykONXQb6rhHOQiEoTokniKDVl1o2RYVh_r53eMC-XjnaORtNp9NlieV-CGF1j9G/exec';
const STATIONS = ['DII5', 'DII4'], WEEKS = 20;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const signedOut = href => { try { const u = new URL(href); return u.host !== 'logistics.amazon.com' || /signin|\/ap\/|login/i.test(u.pathname); } catch (e) { return false; } };

function keys() {
  const o = { OFFER_OPS_URL: env('OFFER_OPS_URL', OPS_URL), OFFER_ROBOT_URL: env('OFFER_ROBOT_URL', ROBOT_URL), OFFER_OPS_KEY: env('OFFER_OPS_KEY'), OFFER_ROBOT_KEY: env('OFFER_ROBOT_KEY') };
  return { ok: !!(o.OFFER_OPS_KEY && o.OFFER_ROBOT_KEY), env: o };
}

// Open a page in its own tab, wait for it to settle on the expected path. -> { tab } | { signIn: true }
async function open(browser, url, re, origin, waitMs = 0) {
  const tab = await browser.openTab();
  await tab.goto(origin ? url.replace(CORTEX, origin) : url);
  for (let k = 0; k < 40; k++) { const u = tab.url(); if (signedOut(u)) { await tab.close(); return { signIn: true }; } if (re.test(u)) break; await sleep(300); }
  if (waitMs) await sleep(waitMs);
  return { tab };
}

async function readStation(browser, st, firstSunday, origin) {
  const o = await open(browser, `${CORTEX}/scheduling/planning?serviceAreaId=${P.IDS[st]}`, /\/scheduling\/planning/, origin);
  if (o.signIn) return { signIn: true };
  try {
    const api = await o.tab.evaluate(`(${P.PAGE_FN})(${JSON.stringify(P.IDS[st])}, ${JSON.stringify(firstSunday)}, ${WEEKS})`);
    if (api.signedOut) return { signIn: true };
    let dom = null, domErr = null; const n = P.publishedCount(api.weeks);
    if (n) { try { dom = await o.tab.evaluate(`(${P.DOM_FN})(${n})`); } catch (e) { domErr = String(e.message || e).slice(0, 200); } }
    return { api: api.weeks, dom, domErr };
  } finally { await o.tab.close(); }
}

// Same file shape as pull-cdp.js main() writes.
function stationFile(st, res) {
  const keep = P.publishedCount(res.api), m = P.merge((res.api || []).slice(0, keep), res.dom);
  if (keep && keep === WEEKS) m.notes.push(`Cortex has data through the last week scanned (${WEEKS}); raise --weeks to look further`);
  if (res.domErr) m.notes.push('page-table check not done: ' + res.domErr);
  else if (!res.dom || res.dom.length < keep || res.dom.some(x => x.error)) m.notes.push('page-table (flex-up) check covered only ' + ((res.dom || []).filter(x => x.labels).length) + ' of ' + keep + ' weeks');
  return { file: { station: st, serviceAreaId: P.IDS[st], capturedAt: new Date().toISOString(), source: 'weekly-summary API + page table check', weeksScanned: WEEKS, weeksPublished: keep, weeks: m.weeks, notes: m.notes }, keep, bad: !keep || m.weeks.some(w => w.error) };
}

async function readFleet(browser, origin) {
  const res = { capturedAt: new Date().toISOString(), source: 'Fleet dashboard (logistics.amazon.com/fleet-management)', dash: {}, rows: [], notes: [] };
  let first = true;
  for (const st of STATIONS) {
    const o = await open(browser, `${CORTEX}/fleet-management/?station=${st}#dashboard`, /\/fleet-management/, origin);
    if (o.signIn) return { signIn: true };
    try {
      const v = await o.tab.evaluate(`(${P.FLEET_FN})(${first})`);
      res.dash[st] = P.parseDashText(v.text);
      if (first) {
        if (v.status !== 200 || !v.vehicles) throw new Error('the vehicle list request returned ' + v.status);
        if (v.continuationKey) throw new Error('the vehicle list has a second page (not read), so the counts would be short');
        res.rows = P.fleetRows(v.vehicles); first = false;
      }
    } finally { await o.tab.close(); }
  }
  STATIONS.forEach(st => P.fleetChecks(st, res.rows, res.dash[st]).forEach(n => res.notes.push(n)));
  return res;
}

async function readPast(browser, origin, now) {
  const res = { capturedAt: new Date().toISOString(), weeks: [], notes: [] }, sun = P.pastSundays(new Date(now), 2), cortex = {};
  for (const st of STATIONS) {
    const o = await open(browser, `${CORTEX}/scheduling/planning?serviceAreaId=${P.IDS[st]}`, /\/scheduling\/planning/, origin, 4000);
    if (o.signIn) return { signIn: true };
    try { const r = await o.tab.evaluate(`(${P.PAST_FN})(${JSON.stringify(P.IDS[st])}, ${JSON.stringify(sun.map(x => x.date))})`); if (r.signedOut) return { signIn: true }; cortex[st] = r.weeks; }
    finally { await o.tab.close(); }
  }
  const o = await open(browser, `${CORTEX}/fleet-management/?station=${STATIONS[0]}#dashboard`, /\/fleet-management/, origin, 8000);
  if (o.signIn) return { signIn: true };
  try {
    const items = []; STATIONS.forEach(st => sun.forEach(w => items.push({ key: st + '|' + w.date, sa: P.IDS[st], year: w.year, weekNo: w.weekNo })));
    const r = await o.tab.evaluate(`(${P.AFS_FN})(${JSON.stringify(items)})`);
    if (r.signedOut) return { signIn: true };
    const efr = {}; r.rows.forEach(x => { efr[x.key] = x; });
    const n = x => (x == null ? null : x);
    STATIONS.forEach(st => sun.forEach(w => {
      const c = (cortex[st] || []).find(x => x.date === w.date) || {}, e = efr[st + '|' + w.date] || {};
      if (c.error || !c.okami) { res.notes.push(`${st} ${w.date}: Cortex weekly summary not read` + (c.error ? ` (${c.error})` : '')); return; }
      if (e.error || e.efr == null) res.notes.push(`${st} ${w.date}: EFR not read` + (e.error ? ` (${e.error})` : ''));
      res.weeks.push({ station: st, weekOf: w.date, okami: c.okami, flexUp: [], scheduled: c.scheduled, completed: c.completed, efr: n(e.efr), efrBase: n(e.efrBase), allowance: n(e.allowance), supplemental: n(e.supplemental), efrType: e.efrType || null, maxExecuted: n(e.maxExecuted) });
    }));
  } finally { await o.tab.close(); }
  return res;
}

// push-routes.js as a child process (its own rules, read-back check and status report). Prints no keys.
function push(args, k, dryRun) {
  const r = cp.spawnSync(process.execPath, [path.join(BOX, 'push-routes.js')].concat(args, dryRun ? ['--dry-run'] : []), { cwd: BOX, encoding: 'utf8', timeout: 180000, env: Object.assign({}, process.env, k.env) });
  return { code: r.status, out: ((r.stdout || '') + (r.stderr || '')).trim().split('\n').slice(-12).join(' | ').slice(0, 900) };
}

async function run({ browser, log = () => {}, dataDir, trigger = 'auto', requestId = '', origin, now = Date.now(), dryRun = env('DRY_RUN', '1') !== '0' }) {
  const k = keys();
  if (!k.ok) { log('offer-routes: OFFER_OPS_KEY / OFFER_ROBOT_KEY not in .env, route pull skipped'); return { error: 'keys missing' }; }
  const common = (requestId ? ['--request-id', requestId] : []).concat(['--trigger', trigger === 'button' ? 'refresh' : 'scheduled']);
  const out = path.join(dataDir, 'offer-routes'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  if (!dryRun) push(['--running'].concat(common), k, false);
  const fail = why => { if (!dryRun) push(['--fail', why].concat(common), k, false); log(`offer-routes: FAILED ${why}`); };
  const first = P.firstSundayIso(); let bad = 0; const lines = [];
  for (const st of STATIONS) {
    let res; try { res = await readStation(browser, st, first, origin); } catch (e) { lines.push(`${st} read failed: ${String(e.message).slice(0, 120)}`); bad++; continue; }
    if (res.signIn) { fail('Cortex is signed out and needs a sign-in'); return { signIn: true }; }
    const f = stationFile(st, res); if (f.bad) bad++;
    fs.writeFileSync(path.join(out, `cortex-routes-${st}.json`), JSON.stringify(f.file));
    lines.push(`${st} ${f.keep} weeks`);
  }
  if (bad === STATIONS.length) { fail('Cortex could not be read'); return { error: lines.join('; ') }; }
  try { const fl = await readFleet(browser, origin);
    if (fl.signIn) fs.writeFileSync(path.join(out, 'fleet-error.json'), JSON.stringify({ capturedAt: new Date().toISOString(), error: 'the Fleet dashboard asked for a sign-in' }));
    else { fs.writeFileSync(path.join(out, 'fleet-vehicles.json'), JSON.stringify(fl)); lines.push('fleet ' + STATIONS.map(st => st + ' ' + fl.rows.filter(r => r.stationCode === st).length).join('/') + ' vans'); }
  } catch (e) { fs.writeFileSync(path.join(out, 'fleet-error.json'), JSON.stringify({ capturedAt: new Date().toISOString(), error: String(e.message).slice(0, 200) })); lines.push('fleet failed'); }
  try { const pa = await readPast(browser, origin, now);
    if (pa.signIn) fs.writeFileSync(path.join(out, 'past-error.json'), JSON.stringify({ capturedAt: new Date().toISOString(), error: 'asked for a sign-in' }));
    else { fs.writeFileSync(path.join(out, 'past-weeks.json'), JSON.stringify(pa)); lines.push(`past ${pa.weeks.length} station-weeks`); }
  } catch (e) { fs.writeFileSync(path.join(out, 'past-error.json'), JSON.stringify({ capturedAt: new Date().toISOString(), error: String(e.message).slice(0, 200) })); lines.push('past weeks failed'); }
  const p = push(['--dir', out].concat(common), k, dryRun);
  log(`offer-routes (${trigger}${dryRun ? ', dry run' : ''}): read ${lines.join(', ')}; push exit ${p.code}: ${p.out}`);
  return p.code === 0 ? { rows: 1 } : { error: 'push exit ' + p.code };
}

// Refresh button: the BRDZ Robot web app marks the pull 'requested' (CORTEX_WEBHOOK_URL = poll). We look once a minute.
async function pollRequest({ fetchImpl = fetch } = {}) {
  const k = keys(); if (!k.ok) return null;
  const r = await fetchImpl(k.env.OFFER_ROBOT_URL + '?action=cortexPull&key=' + encodeURIComponent(k.env.OFFER_ROBOT_KEY) + '&t=' + Date.now(), { redirect: 'follow' });
  const j = JSON.parse(await r.text());
  return j && j.ok && j.state === 'requested' && /^[0-9a-f]{1,16}$/.test(j.requestId || '') ? j.requestId : null;
}

module.exports = { run, pollRequest, stationFile, keys };
