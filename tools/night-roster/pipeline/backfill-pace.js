#!/usr/bin/env node
/* Night Roster step 2: keep the PaceHistory tab (in "BRDZ Late RTS Data") up to date. Safe to run every night; the first run is the backfill.
     node pipeline/backfill-pace.js [--keep-days 60]
   Reads (gviz, read-only): Late RTS "Snapshots" (every station/date "live" row = end-of-day minutes ahead/behind plan per route)
   and the current "PaceHistory" tab (so rows survive even if old Snapshots rows are removed).
   One row per station + date + route with ONE driver whose route finished: behind_min > 0 = behind plan, < 0 = ahead.
   Writes state/pace-history.json (box) and runs/pace/PaceHistory-values.json, then prints the one write_range to make (and a clear if the tab shrank). */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js'), E = require('../src/engine.js');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
const KEEP = +opt('keep-days', 60);
const HEAD = ['date', 'station', 'transporter_id', 'driver_name', 'route_code', 'service_type', 'vehicle_group', 'behind_min', 'source', 'updated_at'];
(async () => {
  const snapRows = process.env.NR_SNAP_CSV ? L.parseCsv(fs.readFileSync(process.env.NR_SNAP_CSV, 'utf8')) : await L.fetchTab(L.LRTS_SHEET_ID, 'Snapshots', 'station');
  let old = [], tabExists = true;
  try { old = process.env.NR_PACE_CSV ? L.parseCsv(fs.readFileSync(process.env.NR_PACE_CSV, 'utf8')) : await L.fetchTab(L.LRTS_SHEET_ID, 'PaceHistory', 'behind_min'); } catch (e) { tabExists = false; old = []; }
  const byKey = {}, key = r => r[1] + '|' + r[0] + '|' + r[4];
  old.slice(1).forEach(r => { if (r.length >= 8 && /^\d{4}-\d{2}-\d{2}$/.test(r[0])) byKey[key(r)] = r.slice(0, HEAD.length); });
  const nowIso = new Date().toISOString(); let fromSnap = 0, days = new Set();
  snapRows.slice(1).forEach(row => {
    if (row[2] !== 'live' || row[4] !== 'ok') return;
    let s; try { s = JSON.parse(row.slice(6, 6 + (+row[5] || 1)).join('')); } catch (e) { return; }
    const st = s.station || row[0], date = s.stationDate || String(row[1]);
    (s.routes || []).forEach(r => {
      const lv = r.live || {}; const tids = r.transporterIds || [];
      if (tids.length !== 1 || !lv.finished || typeof lv.behindMin !== 'number') return;
      const g = E.svcGroup(r.svc); if (g === 'Other' || g === 'C0') return;
      const v = [date, st, tids[0], String(r.driver || '').replace(/\s+/g, ' ').trim(), r.code, r.svc || '', g, String(lv.behindMin), 'late-rts', nowIso];
      byKey[key(v)] = v; fromSnap++; days.add(st + ' ' + date);
    });
  });
  const cutoff = E.addDays(E.dayIn(Date.now(), 'America/Detroit'), -KEEP);
  const rows = Object.values(byKey).filter(r => r[0] >= cutoff).sort((x, y) => x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]) || x[4].localeCompare(y[4]));
  const STATE = process.env.NR_STATE_DIR || path.join(L.ROOT, 'state');
  L.writeJson(path.join(STATE, 'pace-history.json'), { builtAt: Date.now(), head: HEAD, rows });
  const dir = process.env.NR_PACE_OUT || path.join(L.ROOT, 'runs', 'pace'); fs.mkdirSync(dir, { recursive: true });
  const vf = path.join(dir, 'PaceHistory-values.json'); fs.writeFileSync(vf, JSON.stringify([HEAD].concat(rows)));
  const span = rows.length ? rows[0][0] + ' to ' + rows[rows.length - 1][0] : 'none';
  console.log('PACE HISTORY: ' + rows.length + ' rows (' + span + '); ' + fromSnap + ' from ' + days.size + ' Late RTS station-days; ' + (old.length ? old.length - 1 : 0) + ' rows were on the tab');
  if (!tabExists) console.log('PACEHISTORY TAB MISSING: create tab "PaceHistory" in ' + L.LRTS_SHEET_ID + ' first (add_sheet_tab), then make the write below.');
  console.log('write_range  : spreadsheetId ' + L.LRTS_SHEET_ID + ', sheet "PaceHistory", cells "A1", values "$file:' + vf + '", parseInput false');
  if (old.length > rows.length + 1) console.log('clear        : spreadsheetId ' + L.LRTS_SHEET_ID + ', range "PaceHistory!A' + (rows.length + 2) + ':J' + old.length + '" (old rows past the end)');
})().catch(e => { console.error('pace sync failed: ' + e.message); process.exit(1); });
