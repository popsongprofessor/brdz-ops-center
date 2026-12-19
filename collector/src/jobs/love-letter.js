'use strict';
// Love Letter late stats (Grok/Lucy "Love Letter late stats" 10:30 PM local and "catch-up" 1:00 AM local; LUCY-ROUTINE-CHANGES.md 4a/4b).
// READ-ONLY Cortex reads, counts only, into the LetterStats tab of BRDZ Late RTS Data (one row per station + ops date + metric):
//   post_trip_pct   (LATE run only) the evening DVIC van check (same capture + dvic-check as the noon run) via Grok's dvic-late.js
//   fleet_post_trip Fleet dashboard post-trip vs pre-trip DVIC counts (inspection-stats since midnight ET + vehicle list); the catch-up
//                   never lowers the evening figure
//   rts_packages    packages returned to station, summed from the routes page's own route-summaries (checked against the page card)
//   netradyne_events real-time Netradyne events for the day from the Safety Dashboard's own getData responses
// Ops date: station-local date, except before 3:00 AM local = the previous day (Grok's rule).
const path = require('path');
const { STATIONS, SHEETS, FLEET_URL, LEGACY, CORTEX } = require('../config');
const X = require('../cortex');
const DV = require('./dvic');
const LL = path.join(__dirname, '..', '..', '..', 'tools', 'love-letter', 'capture-next');
const SN = require(path.join(LL, 'discover-sniffer.js'));
const FC = require(path.join(LL, 'fleet-capture.js'));
const RTS = require(path.join(LL, 'rts-live.js'));
const NET = require(path.join(LL, 'netradyne-live.js'));
const LATE = require(path.join(LL, 'dvic-late.js'));
const LS = require(path.join(LL, 'letterstats-lib.js'));
const CHECKER = require(path.join(LEGACY, 'dvic', 'checker', 'dvic-check.js'));
const CO = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Load a page with the observe-only hook and wait until every wanted response was seen. -> { ok, seen, text } | { ok:false, reason }
async function loadSeen(browser, url, wanted, { budgetMs = 90000, settleMs = 3000, origin } = {}) {
  if (origin) url = url.replace(CORTEX, origin);
  const tab = await browser.openTab({ initScript: SN.HOOK }), t0 = Date.now();
  try {
    await tab.goto(url);
    const test = `(() => { const u = (window.__dsSeen || []).map(x => x.u); return ${JSON.stringify(wanted.map(w => w.source))}.every(s => u.some(x => new RegExp(s).test(x))); })()`;
    for (;;) {
      await sleep(1500);
      if (tab.signInWall()) return { ok: false, reason: 'SIGNIN' };
      if (await tab.evaluate(test).catch(() => false)) break;
      if (Date.now() - t0 > budgetMs) return { ok: false, reason: 'expected responses not seen in ' + Math.round(budgetMs / 1000) + ' s' };
    }
    await sleep(settleMs);
    const seen = JSON.parse(await tab.evaluate(`JSON.stringify((window.__dsSeen || []).filter(x => ${JSON.stringify(wanted.map(w => w.source))}.some(s => new RegExp(s).test(x.u))))`));
    const text = await tab.evaluate('document.body ? document.body.innerText.slice(0, 12000) : ""');
    return { ok: true, seen, text };
  } finally { await tab.close(); }
}

const upsert = row => ({ op: 'upsertRow', tab: LS.TAB, keyCols: [0, 1, 2], keys: [row[0], row[1], row[2]], row });

async function run({ browser, sink, station: st, log = () => {}, now = Date.now(), origin, archive, budgetMs = 90000 }) {
  const date = FC.opsDate(st, now), catchUp = date !== new Intl.DateTimeFormat('en-CA', { timeZone: STATIONS[st].tz }).format(new Date(now));
  const ops = [], notes = [];
  let existing = []; try { existing = await sink.read(SHEETS.lateRts, LS.TAB); } catch (e) { return { error: 'LetterStats tab not readable: ' + e.message }; }
  const step = async (name, fn) => { try { const r = await fn(); if (r && r.row) { ops.push(upsert(r.row)); notes.push(`${name} ${r.txt}`); } else notes.push(`${name} skipped: ${r && r.reason}`); if (r && r.signIn) throw new Error('SIGNIN'); }
    catch (e) { if (e.message === 'SIGNIN') throw e; notes.push(`${name} failed: ${e.message}`); } };
  try {
    // 1. post_trip_pct (evening only: the capture is stamped with its calendar day)
    if (!catchUp) await step('post-trip %', async () => {
      const c = await DV.capture(browser, st, { now, log, origin });
      if (!c.ok) return { reason: DV.REASONS[c.reason] || c.reason, signIn: c.reason === 'SIGNIN' };
      const r = LATE.computeLate(st, c.capture, Date.now(), { checker: CHECKER, maxAgeMin: 30 });
      return r.ok ? { row: r.row, txt: `${r.counts.pct}% (${r.counts.closed} of ${r.counts.total} vans)` } : { reason: r.reason };
    });
    // 2. fleet_post_trip
    await step('fleet post-trip', async () => {
      const tab = await browser.openTab();
      try {
        await tab.goto(origin ? FLEET_URL.replace(CORTEX, origin) : FLEET_URL);
        if (tab.signInWall()) return { reason: 'sign-in', signIn: true };
        const inspectionStats = await X.getJson(tab, '/fleet-management/api/inspection-stats?startTimestamp=' + FC.startTimestampFor(date));
        const vehicles = await X.getJson(tab, '/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING');
        const r = FC.stationRow(st, FC.dashboardCounts({ inspectionStats, vehicles }), date, Date.now());
        if (!r.ok) return { reason: r.reason };
        const prev = existing.find(x => x[0] === st && x[1] === date && x[2] === 'fleet_post_trip');
        if (catchUp && prev && (+r.row[3] < +prev[3] || +r.row[4] < +prev[4])) return { reason: `catch-up ${r.row[3]}/${r.row[4]} is lower than the evening ${prev[3]}/${prev[4]}: kept the evening row` };
        return { row: r.row, txt: `${r.counts.post} of ${r.counts.pre} pre-trip` };
      } catch (e) { if (e.message === 'SIGNIN') return { reason: 'sign-in', signIn: true }; throw e; } finally { await tab.close(); }
    });
    // 3. rts_packages
    await step('RTS packages', async () => {
      const got = await loadSeen(browser, `${CORTEX}/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${date}&serviceAreaId=${STATIONS[st].sa}`, [/route-summaries/], { settleMs: 6000, origin, budgetMs });
      if (!got.ok) return { reason: got.reason, signIn: got.reason === 'SIGNIN' };
      const r = RTS.compute(st, date, got.seen, got.text);
      if (!r.ok) return { reason: r.reason };
      const row = LS.makeRow({ station: st, date, metric: 'rts_packages', value: String(r.sum.RETURNED), asOf: new Date().toISOString(), source: 'rts-live',
        note: ('returned; returned ' + r.sum.RETURNED + ', undeliverable ' + r.sum.UNDELIVERABLE + ', remaining ' + r.sum.REMAINING + ' on ' + r.routes + ' routes').slice(0, 200) });
      return { row, txt: `${r.sum.RETURNED} returned (${r.sum.REMAINING} remaining)` };
    });
    // 4. netradyne_events
    await step('Netradyne', async () => {
      const url = `${CORTEX}/performance?pageId=dsp_safety&navMenuVariant=external&station=${st}&companyId=${CO}&tabId=safety-dsp-daily-tab&timeFrame=Daily&to=${date}`;
      const got = await loadSeen(browser, url, [/da_dsp_station_daily_safety_oss_events_real_time/, /dsp_station_daily_safety_oss_intraday/, /dsp_station_daily_working_device/], { origin, budgetMs });
      if (!got.ok) return { reason: got.reason, signIn: got.reason === 'SIGNIN' };
      const r = NET.compute(st, date, got.seen, got.text);
      if (!r.ok) return { reason: r.reason };
      // Same basis as Grok's live runs (--basis scorecard): the 5 scorecard event counts, not every real-time alert.
      if (r.counts.scorecard === null || r.counts.scorecard === undefined) return { reason: 'scorecard event count not in the response' };
      const row = LS.makeRow({ station: st, date, metric: 'netradyne_events', value: String(r.counts.scorecard), asOf: new Date().toISOString(), source: 'netradyne-live', note: ('scorecard: ' + r.note).slice(0, 200) });
      return { row, txt: `${r.counts.scorecard} scorecard events (${r.counts.realtime} real-time)${r.warn ? ' (' + r.warn + ')' : ''}` };
    });
  } catch (e) { if (e.message === 'SIGNIN') { log(`love-letter ${st}: Cortex sign-in needed`); return { signIn: true }; } throw e; }
  if (ops.length) await sink.write(SHEETS.lateRts, ops, `love-letter-${st}`);
  log(`love-letter ${st} ${date} (${catchUp ? 'catch-up' : 'late'}): ${notes.join('; ')}`);
  return { rows: ops.length };
}
module.exports = { run, loadSeen };
