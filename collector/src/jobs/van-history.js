'use strict';
// Van Affinity daily history append (Grok: 3:05 PM ET, ROUTINE.md §3). No browser: reads today's DVIC rows, the day's newest
// Late RTS snapshot per station, Fleet, the scorecard Drivers, and VanHistory; Grok's build-history-dvic.js + merge-history.js
// (dedupe on date+station+van+driver, 35 days kept) -> rewrite VanHistory, update the Status rows' history fields.
const path = require('path');
const { STATIONS, SHEETS, VAN_AFFINITY, LEGACY } = require('../config');
const { parts } = require('../time');
const L = require(path.join(VAN_AFFINITY, 'pipeline', 'lib.js'));
const { build } = require(path.join(VAN_AFFINITY, 'pipeline', 'build-history-dvic.js'));
const { merge } = require(path.join(VAN_AFFINITY, 'pipeline', 'merge-history.js'));
const S = require(path.join(LEGACY, 'late-rts', 'pipeline', 'sheet-store.js'));
const KEEP_DAYS = 35;

// newest ok snapshot for station+date: live if there is one, else pre
function daySnap(snapRows, st, date) {
  let best = null;
  L.objects(snapRows).forEach(r => {
    if (String(r.station).toUpperCase() !== st || r.date !== date || String(r.status).toLowerCase() !== 'ok') return;
    const n = +r.parts || 1, ch = []; for (let i = 1; i <= n; i++) ch.push(r['json' + i] || '');
    let s; try { s = JSON.parse(ch.join('')); } catch (e) { return; }
    if (!s.routes || !s.routes.length) return;
    if (!best || (r.mode === 'live' && best.mode !== 'live')) best = { mode: r.mode, snap: s };
  });
  return best && best.snap;
}

async function run({ sink, log = () => {}, now = Date.now() }) {
  const [snapRows, fleetRows, histRows, statusRows] = await Promise.all([sink.read(SHEETS.lateRts, 'Snapshots'), sink.read(SHEETS.vanAffinity, 'Fleet'), sink.read(SHEETS.vanAffinity, 'VanHistory'), sink.read(SHEETS.vanAffinity, 'Status')]);
  let drivers = []; try { drivers = L.objects(await sink.read(S.SCORECARD_ID, 'Drivers')); } catch (e) { log('van-history: scorecard not read (' + e.message + ')'); }
  if (!histRows.length || histRows[0][0] !== 'date') return { error: 'VanHistory header not readable' };
  const adds = [], notes = [];
  for (const st of ['DII5', 'DII4']) {
    const date = parts(now, STATIONS[st].tz).date;
    const dv = L.objects(await sink.read(SHEETS.dvic, 'Rows_' + st)).filter(d => d.date === date && String(d.station || st).toUpperCase() === st).map(d => Object.assign({ station: st }, d));
    const snap = daySnap(snapRows, st, date);
    const r = build(dv, snap ? [snap] : [], L.objects(fleetRows), drivers);
    adds.push(...r.rows); notes.push(`${st} ${date}: ${dv.length} DVIC rows -> ${r.rows.length} driver-van rows ${JSON.stringify(r.miss)}${snap ? '' : ' (no Late RTS snapshot)'}`);
  }
  const today = parts(now, 'America/New_York').date, existing = L.objects(histRows);
  const rows = merge(existing, adds, today, KEEP_DAYS);
  if (rows.length < existing.filter(r => r.date >= L.E.addDays(today, -KEEP_DAYS)).length * 0.8) return { error: `refused: history would shrink from ${existing.length} to ${rows.length} rows` };
  const values = [L.HISTORY_HEADER].concat(rows.map(r => L.HISTORY_HEADER.map(h => r[h] == null ? '' : String(r[h]))));
  const ops = [{ op: 'replaceRows', tab: 'VanHistory', startRow: 1, values, width: L.HISTORY_HEADER.length }];
  // Status: refresh history_* fields on each station's row, keep the rest
  if (statusRows.length && statusRows[0][0] === 'station') {
    const H = statusRows[0], col = k => H.indexOf(k);
    for (const st of ['DII5', 'DII4']) {
      const mine = rows.filter(r => r.station === st), days = [...new Set(mine.map(r => r.date))].sort();
      const cur = statusRows.find((r, i) => i > 0 && r[0] === st); if (!cur) continue;
      const row = H.map((h, i) => cur[i] == null ? '' : String(cur[i]));
      if (col('history_from') >= 0) row[col('history_from')] = days[0] || '';
      if (col('history_to') >= 0) row[col('history_to')] = days[days.length - 1] || '';
      if (col('history_rows') >= 0) row[col('history_rows')] = String(mine.length);
      if (col('history_days') >= 0) row[col('history_days')] = String(days.length);
      ops.push({ op: 'upsertRow', tab: 'Status', keyCol: 0, key: st, row });
    }
  }
  await sink.write(SHEETS.vanAffinity, ops, 'van-history');
  log(`van-history: ${existing.length} existing + ${adds.length} new -> ${rows.length} rows. ${notes.join('; ')}`);
  return { rows: rows.length, added: adds.length };
}
module.exports = { run, daySnap };
