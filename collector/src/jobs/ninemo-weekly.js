'use strict';
// 9mo weekly pull (replaces Grok/Aravis "9mo weekly pull": Tue 9 PM, Wed 8 AM / 12 PM / 1:30 PM / 6 PM ET). Read only on 9mo.
// Source: the 9mo scorecard API through the collector's signed-in 9mo tab (src/hr/ninemo.js), one call per station:
//   GET /scorecard/drivers/overview?year&week&stationCode   (0 rows = week not published yet)
//   GET /scorecard/drivers/scorecard/enable-send?...        (waitingMetrics not empty = 9mo still filling the week)
// Writes (Driver Ranking Scorecard, mapping checked against W49/W50 on 2026-12-19, 228/228 + 207/207 rows):
//   "9mo"        whole tab replaced: Driver ID | Name in 9mo | 9mo Ranking | 9mo Score | Pulled On
//                Ranking/Score = sixWeek.overallTier tier/metric ("-" / -1 = blank). "Normal 1/2" is computed on Drivers, not here.
//   "9mo Detail" new week only, appended (never replaces past weeks; key Driver ID + Week Start):
//                FICO (0 = blank) | Seatbelt | Speeding | Distraction | Following Distance | Signs/Signals (stop sign x2 + red light) |
//                Safety Def | CDF Def (cdnf) | DSB Def | DC Def (dcr) | PSB Def (psb, missing = 0). Drivers on both stations: summed.
// Writes only with NINEMO_PULL=live (else DATA_DIR/dry-run like every sink write when the sink is in dry run).
const { env } = require('../config');
const { NineMo } = require('../hr/ninemo');
const SCORECARD = '1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc';
const STATIONS = ['DII5', 'DII4'];
const HEAD9 = ['Driver ID', 'Name in 9mo', '9mo Ranking', '9mo Score', 'Pulled On'];
const HEADD = ['Driver ID', 'Week Start', 'FICO', 'Seatbelt', 'Speeding', 'Distraction', 'Following Distance', 'Signs/Signals', 'Safety Def', 'CDF Def', 'DSB Def', 'DC Def', 'PSB Def'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const num = v => { const n = v && typeof v === 'object' ? v.metric : v; return typeof n === 'number' && isFinite(n) ? n : 0; };
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const dayMs = s => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z');
// "2026-12-06" (Sun) -> "W50 (Dec 6–12)" style label for Pulled On
function weekLabel(week, start) {
  const a = new Date(dayMs(start)), b = new Date(dayMs(start) + 6 * 864e5);
  return `W${week} (${MON[a.getUTCMonth()]} ${a.getUTCDate()}–${a.getUTCMonth() === b.getUTCMonth() ? '' : MON[b.getUTCMonth()] + ' '}${b.getUTCDate()})`;
}
// Next week to pull, from the "9mo" tab's Pulled On ("W50 (...)") and the latest Week Start in "9mo Detail".
function nextWeek(nineRows, detailRows) {
  const w = Math.max(0, ...nineRows.slice(1).map(r => +((String(r[4] || '').match(/^W(\d+)/) || [])[1] || 0)));
  const starts = detailRows.slice(1).map(r => dayMs(r[1])).filter(isFinite);
  const last = starts.length ? Math.max(...starts) : null;
  if (!w || last == null) return null;
  const start = last + 7 * 864e5, end = start + 6 * 864e5;
  const year = new Date(end).getUTCFullYear();
  return w >= 52 && year > new Date(last).getUTCFullYear() ? { year, week: 1, start: iso(start), alt: { year: year - 1, week: w + 1 } } : { year, week: w + 1, start: iso(start) };
}

// The week already in the tabs (for the Thursday re-read).
function lastWeek(nineRows, detailRows) {
  const nx = nextWeek(nineRows, detailRows); if (!nx) return null;
  const w = Math.max(0, ...nineRows.slice(1).map(r => +((String(r[4] || '').match(/^W(\d+)/) || [])[1] || 0)));
  const start = iso(dayMs(nx.start) - 7 * 864e5);
  return { year: new Date(dayMs(start) + 6 * 864e5).getUTCFullYear(), week: w, start };
}
// rows: [{station, row}] from both stations -> { nine: [...], detail: [...], skipped }
function build(rowsByStation, people, { week, start }) {
  const by = {};
  let noId = 0;
  for (const { station, row } of rowsByStation) {
    const p = people[(row.people && row.people.id) || row.peopleId] || {}, tid = p.transporterId;
    if (!tid) { noId++; continue; }
    (by[tid] = by[tid] || []).push({ station, row, name: (row.people && row.people.name) || row.peopleName || p.name || '' });
  }
  const nine = [], detail = [];
  Object.keys(by).sort().forEach(tid => {
    const list = by[tid];
    const rated = list.find(x => { const t = x.row.sixWeek && x.row.sixWeek.overallTier; return t && t.tier && t.tier !== '-' && num(t) >= 0; });
    const t = rated && rated.row.sixWeek.overallTier;
    nine.push([tid, (rated || list[0]).name, t ? t.tier : '', t ? num(t) : '', weekLabel(week, start)]);
    const sum = f => list.reduce((n, x) => n + f(x.row), 0);
    const S = r => r.safety || {}, Q = r => r.quality || {};
    const fico = list.map(x => num(S(x.row).fico || (x.row.overview || {}).fico)).filter(v => v > 0);
    detail.push([tid, start, fico.length ? Math.round(fico.reduce((a, b) => a + b, 0) / fico.length) : '',
      sum(r => num(S(r).seatBelt)), sum(r => num(S(r).speeding)), sum(r => num(S(r).distraction)), sum(r => num(S(r).followingDistance)),
      sum(r => num(S(r).stopSignNoStop) + num(S(r).stopSignRollingStop) + num(S(r).redLight)),
      sum(r => num(S(r).defects)), sum(r => num((Q(r).cdnf || {}).defects)), sum(r => num((Q(r).dsb || {}).defects)),
      sum(r => num((Q(r).dcr || {}).defects)), sum(r => num((Q(r).psb || {}).defects))]);
  });
  return { nine, detail, noId, multi: Object.values(by).filter(l => l.length > 1).length };
}

async function run({ browser, sink, log = () => {}, now = Date.now(), nm, dataDir = '.', live = env('NINEMO_PULL') === 'live', force = false, refresh = false }) {
  const [nineRows, detailRows] = await Promise.all([sink.read(SCORECARD, '9mo'), sink.read(SCORECARD, '9mo Detail')]);
  if (String((nineRows[0] || [])[0]).trim() !== 'Driver ID' || String((detailRows[0] || [])[1]).trim() !== 'Week Start') throw new Error('9mo / 9mo Detail headers not as expected');
  let target = refresh ? lastWeek(nineRows, detailRows) : nextWeek(nineRows, detailRows);
  if (!target) throw new Error('could not work out the ' + (refresh ? 'latest' : 'next') + ' week from the 9mo tabs');
  if (!refresh && dayMs(target.start) + 7 * 864e5 > now) { log(`9mo weekly: W${target.week} (from ${target.start}) has not ended yet`); return { notYet: true }; }
  const n = nm || await NineMo.open(browser);
  try {
    const q = (t, st) => `year=${t.year}&week=${t.week}&stationCode=${st}`;
    const pull = async t => { const out = []; for (const st of STATIONS) { const d = await n.req('GET', '/scorecard/drivers/overview?' + q(t, st)); (Array.isArray(d) ? d : (d && d.rows) || []).forEach(row => out.push({ station: st, row })); } return out; };
    let rows = await pull(target);
    if (!rows.length && target.alt) { const t2 = Object.assign({}, target.alt, { start: target.start }); const r2 = await pull(t2); if (r2.length > rows.length) { target = t2; rows = r2; } }
    const missing = STATIONS.filter(st => !rows.some(x => x.station === st));
    if (missing.length) { log(`9mo weekly: W${target.week} ${target.year} not published yet for ${missing.join(', ')}`); return { notPublished: true, week: target.week, missing }; }
    const ranges = [...new Set(rows.map(x => x.row.dateRange && String(x.row.dateRange.start).slice(0, 10)).filter(Boolean))];
    if (ranges.length && !ranges.includes(target.start)) throw new Error(`9mo W${target.week} starts ${ranges.join('/')}, expected ${target.start}`);
    const waiting = [];
    // ready when each station's waitingMetrics is empty or its checkBackAt has passed (9mo leaves the list set after it fills; W50)
    for (const st of STATIONS) { try { const e = await n.req('GET', '/scorecard/drivers/scorecard/enable-send?' + q(target, st)); const back = e && Date.parse(e.checkBackAt || '');
      if (e && (e.waitingMetrics || []).length && !(isFinite(back) && back <= now)) waiting.push(st + ': ' + e.waitingMetrics.join(', ')); } catch (e) {} }
    const et = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(now)), part = k => (et.find(x => x.type === k) || {}).value;
    const finalTry = part('weekday') === 'Wed' && +part('hour') >= 18;   // last scheduled try of the week: write even if 9mo still lists waiting metrics
    if (waiting.length && !finalTry && !force && !refresh) { log(`9mo weekly: W${target.week} published but 9mo is still waiting on ${waiting.join('; ')}; trying again later`); return { waiting }; }
    const b = build(rows, await n.people(), target);
    const have = new Set(detailRows.slice(1).map(r => r[0] + '|' + String(r[1]).slice(0, 10)));
    let newDetail = b.detail.filter(r => !have.has(r[0] + '|' + r[1])), opsD;
    const ops9 = [{ op: 'replaceRows', tab: '9mo', startRow: 2, width: HEAD9.length, values: b.nine }];
    if (refresh) {   // re-read of the latest week: update its rows in place (block at the end of the tab), add new ones, never delete
      const first = detailRows.findIndex((r, i) => i > 0 && String(r[1]).slice(0, 10) === target.start);
      if (first < 0 || detailRows.slice(first).some(r => String(r[1]).slice(0, 10) !== target.start)) { log(`9mo weekly refresh: W${target.week} rows are not one block at the end of 9mo Detail; not refreshed`); return { skipped: true }; }
      const fresh = {}; b.detail.forEach(r => { fresh[r[0]] = r; });
      const block = detailRows.slice(first).map(r => fresh[r[0]] || r.map(v => v === '' || isNaN(+v) ? v : +v));
      const changed = detailRows.slice(first).filter(r => fresh[r[0]] && fresh[r[0]].slice(2).join('|') !== r.slice(2).join('|')).length;
      newDetail = b.detail.filter(r => !have.has(r[0] + '|' + r[1]));
      opsD = [{ op: 'replaceRows', tab: '9mo Detail', startRow: first + 1, width: HEADD.length, values: block.concat(newDetail) }];
      b.refreshNote = `${changed} detail rows changed`;
    } else opsD = newDetail.length ? [{ op: 'appendRows', tab: '9mo Detail', values: newDetail }] : [];
    const label = `${refresh ? 'refresh ' : ''}W${target.week}: ${b.refreshNote ? b.refreshNote + ', ' : ''}${b.nine.length} drivers (${b.nine.filter(r => r[2]).length} rated), ${newDetail.length} new detail rows, ${b.multi} on both stations, ${b.noId} without a transporter id${waiting.length ? ', still waiting on ' + waiting.join('; ') : ''}`;
    if (!live) { const fs = require('fs'), path = require('path'), d = path.join(dataDir, 'ninemo-dry-run'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); const f = path.join(d, `W${target.week}-${Date.now()}.json`); fs.writeFileSync(f, JSON.stringify({ ops9, opsD }), { mode: 0o600 }); log(`9mo weekly (dry run, kept in ${f}): ${label}`); return { dryRun: true, file: f, nine: b.nine.length, detail: newDetail.length }; }
    await sink.write(SCORECARD, opsD.concat(ops9), '9mo-weekly');   // detail first: the next run keys off the newest Week Start
    log(`9mo weekly: wrote ${label}`);
    return { week: target.week, nine: b.nine.length, detail: newDetail.length };
  } finally { if (!nm) await n.close(); }
}
module.exports = { run, build, nextWeek, lastWeek, weekLabel, SCORECARD, HEAD9, HEADD };
