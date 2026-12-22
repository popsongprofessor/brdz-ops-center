'use strict';
// Weekly Ops Manager report (Clifford, 2026-12-21): emailed to Clifford every Monday 6:00 AM ET, about the Sunday-Saturday week that just ended.
//   ops-report-pull  Mon 5:30 AM ET: reads everything, keeps it in DATA_DIR/ops-report/<week start>.json
//   ops-report       Mon 6:00 AM ET: check-offs + the saved pull -> one email (once per week; 6:20 and 7:00 only try again if it has not gone out). Pulls first if there is no saved pull.
// What it reads (all read only):
//   1. Ops Manager check-offs: the site's /api/checklist range read (header X-Report-Key = REPORT_KEY)
//   2. Cortex: the Performance, Capacity Planning and Fleet pages' own GETs. Amazon's weekly scorecard is not out on Monday, so the
//      week's numbers are added up from the daily ones. Checked against the published W49 + W50 at both stations (2026-12-21):
//      RTS DPMO matches exactly, delivery completion DPMO is within about 3%.
//   3. DVIC under 90 s: the collector's own 2:00 PM check captures (kept 14 days)
//   4. "BRDZ OPS WEEKLY LOVE LETTER" sheet: numbers the team types in (on-time departure, clocked hours, uniform ...), newest filled week
// A source that fails leaves its rows as "no data" with the reason; the email still goes out.
const fs = require('fs'), path = require('path');
const { COMPANY_ID, STATIONS, CORTEX, FLEET_URL, env } = require('../config');
const { parts, noRouteDay } = require('../time');
const { getJson } = require('../cortex');
const V = require('../ops-report-view');
const LOVE_LETTER = '1w0zDRmHViYpBHMB3U6HX2vtAraKU7WNx3fvyXmoT9DU';
const SITE = 'https://ops.bigreddelivery.com';
const TZ = 'America/New_York', ST = ['DII4', 'DII5'];

const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
// Amazon week of a Sunday: W1 is the week holding the year's first Thursday.
function amazonWeek(sunday) {
  const thu = addDays(sunday, 4), y = +thu.slice(0, 4), jan1 = `${y}-01-01`, firstThu = addDays(jan1, (4 - dow(jan1) + 7) % 7);
  return { year: y, week: Math.round((Date.parse(sunday) - Date.parse(addDays(firstThu, -4))) / (7 * 864e5)) + 1 };
}
const weekId = sunday => { const w = amazonWeek(sunday); return `${w.year}-W${String(w.week).padStart(2, '0')}`; };
// The last full Sunday-Saturday week before `now`, on the Eastern calendar.
function lastWeek(now) { const today = parts(now, TZ).date, start = addDays(today, -dow(today) - 7); return { start, end: addDays(start, 6), ...amazonWeek(start) }; }

const n = v => { const x = Number(v); return v === null || v === undefined || v === '' || !isFinite(x) ? 0 : x; };
const sum = (rows, k) => rows.reduce((a, r) => a + n(r[k]), 0);
const between = (rows, a, b) => (rows || []).filter(r => r.data_date >= a && r.data_date <= b);

// On-Road Safety Score = Amazon's five metric scores at their scorecard weights (reproduces W50 DII5's 92.11).
// Fantastic starts at 73 of 100, so the top quarter of Fantastic is 93.25 and up.
const SAFETY_WEIGHTS = { seatbelt: 0.245522, speeding: 0.245522, sign_signal: 0.245522, following_distance: 0.105374, distraction: 0.158061 };
const SAFETY_CUTOFF = { seatbelt: 4, speeding: 8, sign_signal: 8, following_distance: 3, distraction: 3 };   // Fantastic limit, events per 100 trips
const SAFETY_TOP = 93.25;
const dayScore = r => Object.keys(SAFETY_WEIGHTS).reduce((a, k) => a + SAFETY_WEIGHTS[k] * n(r[k + '_score']), 0);
function weekSafety(rows) {
  if (!rows.length) return null;
  let score = 0;
  for (const k of Object.keys(SAFETY_WEIGHTS)) {
    const trips = sum(rows, k + '_trips'), rate = trips ? 100 * sum(rows, k + '_events_weighted') / trips : 0;
    if (rate > SAFETY_CUTOFF[k]) return { days: rows.length, topDays: rows.filter(r => dayScore(r) >= SAFETY_TOP).length, over: k };   // below Fantastic: Amazon's lower bands are not rebuilt here
    score += SAFETY_WEIGHTS[k] * (100 - 30 * rate / SAFETY_CUTOFF[k]);
  }
  return { score, days: rows.length, topDays: rows.filter(r => dayScore(r) >= SAFETY_TOP).length };
}
// One station's week from the daily data sets. Only days that both package data sets have are counted.
function performance(d, a, b) {
  const rts = between(d.rts, a, b), have = new Set(rts.map(r => r.data_date)), q = between(d.quality, a, b).filter(r => have.has(r.data_date) && n(r.dispatched) > 0);
  const qd = new Set(q.map(r => r.data_date)), r = rts.filter(x => qd.has(x.data_date)), sent = sum(q, 'dispatched'), dsb = between(d.dsb, a, b).filter(x => x.dac_loss_count != null), posted = new Set(dsb.map(x => x.data_date));
  return { days: q.length, dispatched: sent, dcDpmo: sent ? 1e6 * sum(r, 'rts_all_controllable') / sent : null, rtsDpmo: sent ? 1e6 * sum(r, 'rts_all') / sent : null,
    // S-ND-NR = the Concessions page's "Scanned - Not Delivered - Not Returned" (dac_loss_count: dsb_count less the page's five other columns, exact on 28 station-days).
    // Amazon posts a day about two days later, so the last days can still be missing on Monday.
    sndnr: dsb.length ? sum(dsb, 'dac_loss_count') : null, sndnrMissing: [0, 1, 2, 3, 4, 5, 6].map(i => addDays(a, i)).filter(x => !posted.has(x) && !noRouteDay(x)), safety: weekSafety(between(d.safety, a, b)) };
}

async function dataSet(tab, ds, st, from, to, frame) {
  const j = await getJson(tab, `/performance/api/v1/getData?dataSetId=${ds}&dsp=BRDZ&station=${st}&from=${from}&to=${to}&timeFrame=${frame}`);
  const t = (j && j.tableData) || {}, d = t[ds] || {};
  return (d.rows || []).map(r => (typeof r === 'string' ? JSON.parse(r) : r));
}
const scorePage = (st, wk) => `${CORTEX}/performance?pageId=dsp_dashboard_overview&station=${st}&companyId=${COMPANY_ID}&tabId=overview-dsp-weekly-tab&timeFrame=Weekly&to=${wk}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// "Overall Standing | 86.6 | Fantastic" from the scorecard page's text; null while the week is not published.
function standing(text) {
  const m = String(text || '').replace(/\s*\n+\s*/g, '|').match(/Overall Standing\|\s*([\d.]+)\s*\|\s*(Fantastic Plus|Fantastic|Great|Fair|Poor)/);
  return m ? { score: +m[1], tier: m[2] } : null;
}

async function pullCortex(browser, week, { origin = CORTEX, settleMs = 20000 } = {}) {
  const out = {}, fails = [], prev = addDays(week.start, -7);
  const at = u => u.replace(CORTEX, origin);
  const attempt = async (what, fn) => { try { return await fn(); } catch (e) { if (e.message === 'SIGNIN') throw e; fails.push(`${what}: ${e.message}`.slice(0, 160)); return null; } };
  const tab = await browser.openTab();
  const go = async url => { await tab.goto(at(url)); if (tab.signInWall()) throw new Error('SIGNIN'); };
  try {
    for (const st of ST) {
      const o = out[st] = {}, wk = weekId(prev);
      await go(scorePage(st, wk));
      const d = {};
      for (const [k, ds] of [['rts', 'dsp_daily_rts'], ['quality', 'dsp_daily_supplemental_quality'], ['dsb', 'dsp_station_daily_dsb_dnr'], ['safety', 'dsp_station_daily_safety_oss_intraday']])
        d[k] = await attempt(`${st} ${ds}`, async () => [...await dataSet(tab, ds, st, prev, addDays(prev, 6), 'Daily'), ...await dataSet(tab, ds, st, week.start, week.end, 'Daily')]);   // Cortex refuses (400) daily ranges much over a week
      if (d.rts && d.quality) { o.now = performance(d, week.start, week.end); o.prev = performance(d, prev, addDays(prev, 6)); }
      const team = await attempt(`${st} fleet execution`, () => dataSet(tab, 'dsp_station_weekly_team', st, wk, wk, 'Weekly'));
      if (team && team[0]) o.fleetExec = { week: amazonWeek(prev).week, tier: team[0].fleet_exec_tier || '', value: n(team[0].fleet_exec_metric) };
      await attempt(`${st} scorecard`, async () => {   // the newest published scorecard: normally the week before the report week
        for (const t0 = Date.now(); Date.now() - t0 < settleMs; await sleep(500)) { const s = standing(await tab.evaluate('document.body ? document.body.innerText : ""')); if (s) { o.scorecard = { week: amazonWeek(prev).week, ...s }; return; } }
      });
    }
    await go(`${CORTEX}/scheduling/planning?serviceAreaId=${STATIONS[ST[0]].sa}`);
    for (const st of ST) await attempt(`${st} capacity reliability`, async () => {
      const d = (await getJson(tab, `/scheduling/home/api/v2/reliability-page-scores?serviceAreaId=${STATIONS[st].sa}`)).data || {}, w = amazonWeek(week.start), key = `${w.year}-${String(w.week).padStart(2, '0')}`;
      const own = (d.dspWeekLevelReliabilityMap || {})[key], all = (d.stationWeekLevelReliabilityMap || {})[key];
      if (own) out[st].reliability = { score: own.reliabilityScore, station: all ? all.reliabilityScore : null, published: !!own.published, through: (own.dayLevelObjectList || []).map(x => x.date).sort().pop() || '' };
    });
    for (const st of ST) await attempt(`${st} routes`, async () => {
      const days = ((await getJson(tab, `/scheduling/home/api/v2/weekly-summary?serviceAreaId=${STATIONS[st].sa}&date=${week.start}`)).data || {}).dailySummaries || {};
      out[st].routes = Object.values(days).reduce((a, l) => a + sum(l || [], 'completedRoutes'), 0);
    });
    await go(FLEET_URL);
    await attempt('vans in service', async () => {
      const j = await getJson(tab, '/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING'), list = (j && j.data && j.data.vehicles) || [];
      if (!list.length || (j.data && j.data.continuationKey)) throw new Error('van list not complete');
      for (const st of ST) { const mine = list.filter(v => (v.serviceStation || {}).stationCode === st && v.status === 'ACTIVE'), g = mine.filter(v => v.operationalStatus === 'GROUNDED').length; if (mine.length) out[st].vans = { active: mine.length, grounded: g }; }
    });
  } finally { await tab.close(); }
  return { stations: out, fails };
}

// Under-90-second DVICs: the last good check of each day, from the captures dvic.js keeps. Folder names are UTC days.
function dvicWeek(dataDir, week, check = (st, cap) => require('./dvic').check(st, cap, { now: Date.parse(cap.capturedAt) })) {
  const out = {};
  for (const st of ST) {
    const best = {};
    for (let i = 0; i < 8; i++) {
      const dir = path.join(dataDir, 'captures', addDays(week.start, i)); if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir).filter(x => x.endsWith(`-dvic-${st}-capture.json`)).sort()) {
        try { const cap = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (cap.date < week.start || cap.date > week.end) continue;
          const s = check(st, cap); if (s.status === 'ok') best[cap.date] = { pre: s.counts.preTrips, under: s.counts.under90 }; } catch (e) {}
      }
    }
    const d = Object.values(best); if (d.length) out[st] = { days: d.length, pre: sum(d, 'pre'), under: sum(d, 'under') };
  }
  return out;
}

// Newest filled week (at or before the report week) per row of the Love Letter tab. Row 1 = W51, W50 ... newest first.
const LL_ROWS = { otd: /^BRDZ On Time Departure/i, uniform: /^Uniform Adherence Rate/i, clocked: /^Clocked Hours/i, routes: /^Routes Run/i, sentiment: /^Driver Sentiment Positive/i, vsa: /^VSA Hits/i, fca: /^Rolling FCA/i, clean: /^Van Cleanliness Rate/i };
function loveLetter(values, week) {
  const head = (values[0] || []).map(c => +((String(c).match(/^W(\d+)$/) || [])[1] || 0)), out = {};
  let c0 = head.indexOf(week.week); if (c0 < 0) c0 = head.indexOf(amazonWeek(addDays(week.start, -7)).week);
  if (c0 < 0) return out;
  const val = (re, c) => { const row = values.find((r, i) => i && re.test(String(r[0] || '').trim())); const t = row ? String(row[c] == null ? '' : row[c]).replace(/[,%$]/g, '').trim() : ''; return t !== '' && isFinite(+t) ? +t : null; };
  const cols = [c0, c0 + 1, c0 + 2].filter(c => head[c]);   // at most two weeks back: older numbers say nothing about this week
  for (const k of ['otd', 'uniform', 'sentiment', 'vsa', 'fca', 'clean']) for (const c of cols) { const v = val(LL_ROWS[k], c); if (v !== null) { out[k] = { value: v, week: head[c] }; break; } }
  for (const c of cols) { const h = val(LL_ROWS.clocked, c), r = val(LL_ROWS.routes, c); if (h && r) { out.hours = { value: h / r, week: head[c] }; break; } }   // first "Clocked Hours" / "Routes Run" rows = the week's totals
  return out;
}

async function pull({ browser, sink, log = () => {}, dataDir, now = Date.now(), origin, cortexMs = 6 * 60000 }) {
  const week = lastWeek(now), notes = [];
  let cortex = { stations: {}, fails: [] };
  let timer; const slow = new Promise((_, no) => { timer = setTimeout(() => no(new Error('took too long to answer')), cortexMs); });   // a stuck page must not cost the email
  try { cortex = await Promise.race([pullCortex(browser, week, { origin }), slow]); notes.push(...cortex.fails); }
  catch (e) { notes.push(e.message === 'SIGNIN' ? 'Cortex was signed out, so its numbers are missing' : 'Cortex: ' + e.message); if (e.message === 'SIGNIN') cortex.signIn = true; }
  finally { clearTimeout(timer); }
  const sheet = {};
  for (const st of ST) { try { sheet[st] = loveLetter(await sink.read(LOVE_LETTER, `${st} WEEKLY`), week); } catch (e) { sheet[st] = {}; notes.push(`Love Letter sheet ${st}: ${e.message}`.slice(0, 160)); } }
  const data = { week, pulledAt: new Date(now).toISOString(), cortex: cortex.stations, dvic: dvicWeek(dataDir, week), sheet, notes };
  const dir = path.join(dataDir, 'ops-report'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, week.start + '.json'), JSON.stringify(data), { mode: 0o600 });
  log(`ops-report: pulled W${week.week} (${week.start})${notes.length ? '; ' + notes.join('; ') : ''}`);
  return { data, signIn: cortex.signIn };
}

async function checkoffs(week, { fetchImpl = globalThis.fetch, key = env('REPORT_KEY'), site = env('SITE_URL', SITE) } = {}) {
  if (!key) throw new Error('REPORT_KEY is not set');
  const from = `${week.start.slice(0, 4)}-${String(Math.floor((+week.start.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;   // the quarter the week started in, through the Sunday after the week (weekend catch-ups are filed there)
  const r = await fetchImpl(`${site}/api/checklist?station=ALL&list=ops-manager&from=${from}&to=${addDays(week.end, 1)}`, { headers: { 'X-Report-Key': key }, redirect: 'manual' });
  if (!r.ok) throw new Error('the site answered ' + r.status);
  const j = await r.json(); if (!Array.isArray(j.entries) || !Array.isArray(j.tasks)) throw new Error('unexpected reply from the site');
  return j;
}

async function run({ browser, sink, log = () => {}, dataDir, now = Date.now(), origin, fetchImpl, live = env('OPS_REPORT') === 'live', trigger = 'auto' }) {
  const week = lastWeek(now), dir = path.join(dataDir, 'ops-report'), sentFile = path.join(dir, 'sent.json');
  let sent = {}; try { sent = JSON.parse(fs.readFileSync(sentFile, 'utf8')); } catch (e) {}
  if (sent[week.start] && trigger === 'auto') { log('ops-report: already emailed for ' + week.start); return { skipped: true }; }
  let data; try { data = JSON.parse(fs.readFileSync(path.join(dir, week.start + '.json'), 'utf8')); } catch (e) { data = (await pull({ browser, sink, log, dataDir, now, origin })).data; }
  let checks = null; try { checks = await checkoffs(week, { fetchImpl }); } catch (e) { data.notes.push('Check-offs could not be read: ' + e.message); }
  const report = V.build(data, checks, { noRouteDay }), mail = V.render(report);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, week.start + '.html'), mail.html, { mode: 0o600 });
  if (!live) { log(`ops-report (practice, not emailed): ${mail.subject}`); return { dryRun: true, mail, report }; }
  await sink.email({ ...mail, id: trigger === 'auto' ? week.start : `${week.start}@${now}` });   // the web app sends one id only once, so the later tries are safe
  sent[week.start] = new Date(now).toISOString(); fs.writeFileSync(sentFile, JSON.stringify(sent), { mode: 0o600 });
  log('ops-report: emailed ' + mail.subject);
  return { mail, report };
}
module.exports = { run, pull, pullCortex, performance, weekSafety, loveLetter, dvicWeek, standing, lastWeek, amazonWeek, weekId, checkoffs, addDays, SAFETY_TOP, dataSet };
