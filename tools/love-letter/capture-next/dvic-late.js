#!/usr/bin/env node
/* Late POST DVIC % for the Last Love Letter (staged Dec 14 2026).
   node dvic-late.js DII5|DII4 --capture <dvic-<ST>-capture.json> [--now ISO] [--rows-file tab.json] [--max-age-min 30]
   Uses the SAME van-mode check as the noon DVIC run (ops-center-build/dvic/checker/dvic-check.js computeSnapshot mode 'van'), on a capture
   taken in the evening (about 10 PM station time). Read-only: never writes run files, never deletes captures, never touches the DVIC sheet.
   post_trip_pct = vans with a POST_TRIP DVIC after their last pre-trip / (open vans + closed vans); not-operational (grounded) vans are left out.
   Prints the LetterStats write (metric post_trip_pct, value = %, total = vans counted, note "N of M vans").
   Exit 0 plan printed, 2 usage, 4 refused (do NOT write), 3 LetterStats tab missing, 1 error. */
'use strict';
const fs = require('fs'), path = require('path');
const S = require('./letterstats-lib.js');
const CHECKER = process.env.DVIC_CHECKER || '/workspace/ops-center-build/dvic/checker/dvic-check.js';
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
function stDate(st, ms) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ[st], year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
function vehicleCount(v) { return Array.isArray(v) ? v.length : (v && v.data && Array.isArray(v.data.vehicles) ? v.data.vehicles.length : 0); }
/* Pure: capture + now -> { ok, row?, reason?, counts? } */
function computeLate(st, cap, nowMs, opts) {
  opts = opts || {};
  const C = opts.checker || require(CHECKER);
  if (!TZ[st]) return { ok: false, reason: 'station must be DII4 or DII5' };
  if (!cap || cap.station !== st) return { ok: false, reason: 'capture is for ' + (cap && cap.station) + ', not ' + st };
  if (cap.serviceAreaId && cap.serviceAreaId !== SA[st]) return { ok: false, reason: 'capture service area is not ' + st + "'s" };
  const capMs = Date.parse(cap.capturedAt), age = (nowMs - capMs) / 60000, maxAge = +(opts.maxAgeMin || 30);
  if (!isFinite(capMs)) return { ok: false, reason: 'capture has no capturedAt time' };
  if (age > maxAge) return { ok: false, reason: 'capture is ' + Math.round(age) + ' min old (limit ' + maxAge + ')' };
  if (age < -2) return { ok: false, reason: 'capture time is in the future' };
  const day = stDate(st, capMs);
  if (cap.date && cap.date !== day) return { ok: false, reason: 'capture date ' + cap.date + ' is not the station day ' + day };
  if (!vehicleCount(cap.vehicles)) return { ok: false, reason: 'capture has no Fleet vehicle list (van mode needs it)' };
  if (!cap.inspectionStats) return { ok: false, reason: 'capture has no inspection-stats' };
  const snap = C.computeSnapshot({ mode: 'van', station: st, now: capMs, trigger: 'manual', vehicles: cap.vehicles, drivers: cap.drivers || {}, inspectionStats: cap.inspectionStats, inspectionsByVin: cap.inspectionsByVin || {}, routes: cap.routes || [] });
  if (!snap || snap.status !== 'ok' || !snap.counts) return { ok: false, reason: 'DVIC check did not return ok (' + (snap && snap.status) + ')' };
  const open = +snap.counts.preTrips || 0, closed = +snap.counts.closedVans || 0, notOp = +snap.counts.notOperationalVans || 0, total = open + closed;
  if (!total) return { ok: false, reason: '0 vans with a DVIR today (capture likely incomplete)' };
  let pct = Math.round(closed * 100 / total); if (pct === 100 && closed < total) pct = 99; if (pct === 0 && closed > 0) pct = 1;
  const note = closed + ' of ' + total + ' vans' + (notOp ? '; ' + notOp + ' not operational left out' : '');
  const row = S.makeRow({ station: st, date: day, metric: 'post_trip_pct', value: String(pct), total: String(total), asOf: new Date(capMs).toISOString(), source: 'dvic-late', note });
  return { ok: true, row, counts: { open, closed, notOp, total, pct } };
}
module.exports = { computeLate, stDate };
if (require.main === module) {
  const a = process.argv.slice(2), st = a.find(x => /^DII[45]$/.test(x)), opt = k => { const i = a.indexOf('--' + k); return i < 0 ? '' : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : ''); };
  (async () => {
    if (!st || !opt('capture')) { console.error('usage: dvic-late.js DII5|DII4 --capture file [--now ISO] [--rows-file tab.json]'); process.exit(2); }
    let cap; try { cap = JSON.parse(fs.readFileSync(opt('capture'), 'utf8')); } catch (e) { console.log('REFUSED: capture file is missing or not JSON. Do NOT write.'); process.exit(4); }
    const now = opt('now') ? Date.parse(opt('now')) : Date.now();
    const r = computeLate(st, cap, now, { maxAgeMin: opt('max-age-min') || 30 });
    if (!r.ok) { console.log('REFUSED: ' + r.reason + '. Do NOT write a LetterStats row for ' + st + '. (No sheet was changed.)'); process.exit(4); }
    console.log('POSTDVIC ' + st + ' ' + r.row[1] + ': ' + r.counts.pct + '% (' + r.counts.closed + ' of ' + r.counts.total + ' vans closed' + (r.counts.notOp ? ', ' + r.counts.notOp + ' not operational left out' : '') + ')');
    let got; if (opt('rows-file')) got = { missing: false, rows: JSON.parse(fs.readFileSync(opt('rows-file'), 'utf8')) }; else got = await S.fetchRows();
    if (got.missing) { console.log('LetterStats tab not found. Create it first (see LUCY-HANDOFF.md). Nothing written.'); process.exit(3); }
    console.log(S.planText(S.planWrite(got.rows, r.row), st + ' post_trip_pct'));
  })().catch(e => { console.error('dvic-late failed: ' + e.message); process.exit(1); });
}
