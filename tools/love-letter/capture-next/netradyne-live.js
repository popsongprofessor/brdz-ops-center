#!/usr/bin/env node
/* Netradyne events for the Last Love Letter (Lucy, Dec 14 2026). READ-ONLY: loads the Cortex Safety Dashboard (Performance > Safety Dashboard, Day view) in its own tab and
   reads the page's own getData responses (never calls an API itself, never clicks). Prints counts only (no names, ids, VINs, video links).
     node netradyne-live.js DII5|DII4 [--date YYYY-MM-DD] [--basis realtime|scorecard] [--rows-file tab.json]      run while the browser lock is held
   Three numbers exist on that page for the day (all printed, none guessed):
     realtime   = rows of dataset da_dsp_station_daily_safety_oss_events_real_time for the day (every Netradyne alert shown to the DSP: speeding, following distance, ...). DEFAULT.
     scorecard  = sum of the 5 "Metrics summary" event counts (dataset dsp_station_daily_safety_oss_intraday: seatbelt + speeding + distraction + following distance + sign/signal)
     deviceDefects = Working Device metric "total defects" (trips_with_defects_not_exempted), a camera/device problem count, NOT a driving event.
   Writes nothing: prints the LetterStats write (metric netradyne_events, value = chosen basis, total blank, note = breakdown by type).
   Exit 0 plan printed | 2 usage | 3 tab missing or load failed | 4 refused / no lock | 5 sign-in needed | 1 error. */
'use strict';
const fs = require('fs'), S = require('./letterstats-lib.js'), LL = require('./ll-live-lib.js');
const DS = { rt: 'da_dsp_station_daily_safety_oss_events_real_time', oss: 'dsp_station_daily_safety_oss_intraday', wd: 'dsp_station_daily_working_device' };
const rowsOf = t => (t && t.rows ? t.rows : []).map(x => { try { return typeof x === 'string' ? JSON.parse(x) : x; } catch (e) { return null; } }).filter(r => r && typeof r === 'object');
/* Pure: seen = [{u, j}] of getData responses, text = page text. Returns { ok, counts, note } or { ok:false, reason }. */
function compute(st, date, seen, text) {
  const by = {}; (seen || []).forEach(s => { const m = /dataSetId=([a-z_]+)/.exec(s.u || ''); if (!m) return; const q = new URL(s.u, 'https://logistics.amazon.com').searchParams;
    if (q.get('station') !== st) return; if (q.get('to') !== date && q.get('from') !== date) return; const t = s.j && s.j.tableData && s.j.tableData[m[1]]; if (t) by[m[1]] = rowsOf(t); });
  if (!by[DS.rt]) return { ok: false, reason: 'real-time events response for ' + st + ' ' + date + ' not seen' };
  const mine = r => r.data_date === date && (!r.station_code || r.station_code === st);
  const rt = by[DS.rt].filter(mine), ids = new Set(rt.map(r => r.event_id || Math.random())), kinds = {};
  rt.forEach(r => { const k = r.dashboard_metric_type || r.type || 'Other'; kinds[k] = (kinds[k] || 0) + 1; });
  const oss = (by[DS.oss] || []).find(mine); let scorecard = null;
  if (oss) scorecard = ['seatbelt', 'speeding', 'distraction', 'following_distance', 'sign_signal'].reduce((s, k) => s + (+oss[k + '_events'] || 0), 0);
  const wd = (by[DS.wd] || []).find(mine), deviceDefects = wd ? (+wd.trips_with_defects_not_exempted || 0) : null;
  let warn = ''; const m = text && Array.from(String(text).matchAll(/Based on\s+(\d+)\s+total events/g)).map(x => +x[1]);
  if (m && m.length && scorecard !== null && m.reduce((a, b) => a + b, 0) !== scorecard) warn = 'page card events ' + m.reduce((a, b) => a + b, 0) + ' differ from data ' + scorecard;
  const order = Object.keys(kinds).sort((a, b) => kinds[b] - kinds[a]);
  return { ok: true, counts: { realtime: ids.size === rt.length ? rt.length : ids.size, scorecard, deviceDefects }, kinds, note: 'real-time types: ' + (order.map(k => k + ' ' + kinds[k]).join(', ') || 'none') + (scorecard !== null ? '; scorecard events ' + scorecard : ''), warn };
}
module.exports = { compute };
if (require.main === module) {
  const a = process.argv.slice(2), st = a.find(x => /^DII[45]$/.test(x)), opt = k => { const i = a.indexOf('--' + k); return i < 0 ? '' : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : ''); };
  (async () => {
    if (!st) { console.error('usage: netradyne-live.js DII5|DII4 [--date D] [--basis realtime|scorecard]'); process.exit(2); }
    const basis = opt('basis') || 'realtime'; if (basis !== 'realtime' && basis !== 'scorecard') { console.error('basis must be realtime or scorecard'); process.exit(2); }
    const date = opt('date') || LL.opsDate(st, Date.now());
    const url = 'https://logistics.amazon.com/performance?pageId=dsp_safety&navMenuVariant=external&station=' + st + '&companyId=' + LL.CO + '&tabId=safety-dsp-daily-tab&timeFrame=Daily&to=' + date;
    const got = await LL.load(url, [new RegExp(DS.rt), new RegExp(DS.oss), new RegExp(DS.wd)], { budgetMs: 90000 });
    if (!got.ok) { console.log((got.code === 5 ? 'SIGN-IN NEEDED' : got.code === 4 ? got.reason : 'FAILED ' + got.reason) + '. Nothing written.'); process.exit(got.code); }
    const r = compute(st, date, got.seen, got.text);
    if (!r.ok) { console.log('REFUSED: ' + r.reason + '. Nothing written.'); process.exit(4); }
    const v = r.counts[basis]; if (v === null || v === undefined) { console.log('REFUSED: the ' + basis + ' count is not in the response. Nothing written.'); process.exit(4); }
    console.log('NETRADYNE ' + st + ' ' + date + ' realtime=' + r.counts.realtime + ' scorecard=' + r.counts.scorecard + ' deviceDefects=' + r.counts.deviceDefects + ' basis=' + basis + (r.warn ? ' WARN ' + r.warn : ''));
    const row = S.makeRow({ station: st, date, metric: 'netradyne_events', value: String(v), asOf: new Date().toISOString(), source: 'netradyne-live', note: (basis + ': ' + r.note).slice(0, 200) });
    let rows; if (opt('rows-file')) rows = { missing: false, rows: JSON.parse(fs.readFileSync(opt('rows-file'), 'utf8')) }; else rows = await S.fetchRows();
    if (rows.missing) { console.log('LetterStats tab not found. Nothing written.'); process.exit(3); }
    console.log(S.planText(S.planWrite(rows.rows, row), st + ' netradyne_events'));
  })().catch(e => { console.error('netradyne-live failed: ' + e.message); process.exit(1); });
}
