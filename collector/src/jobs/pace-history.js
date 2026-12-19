'use strict';
// PaceHistory refresh (no browser). Grok's tools/night-roster/pipeline/backfill-pace.js, fed from sink reads instead of gviz:
// Late RTS "Snapshots" (end-of-day minutes ahead/behind plan per route) + the current "PaceHistory" tab -> one row per
// station + date + route with one driver whose route finished (behind_min > 0 = behind plan), grouped EDV / Gas, 60 days kept.
// Runs nightly before the roster pull; rewrites the PaceHistory tab in BRDZ Late RTS Data.
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const { SHEETS, VAN_AFFINITY, env } = require('../config');
const SCRIPT = path.join(VAN_AFFINITY, '..', 'night-roster', 'pipeline', 'backfill-pace.js');
const csv = rows => rows.map(r => r.map(v => { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\n') + '\n';

async function run({ sink, log = () => {}, dataDir = env('DATA_DIR', '/tmp') }) {
  const snaps = await sink.read(SHEETS.lateRts, 'Snapshots');
  let old = []; try { old = await sink.read(SHEETS.lateRts, 'PaceHistory'); } catch (e) { log('pace-history: PaceHistory not read (' + e.message + '), starting fresh'); }
  fs.mkdirSync(path.join(dataDir, 'pace'), { recursive: true, mode: 0o700 });
  const tmp = fs.mkdtempSync(path.join(dataDir, 'pace', 'run-'));
  try {
    const sF = path.join(tmp, 'snap.csv'), pF = path.join(tmp, 'pace.csv');
    fs.writeFileSync(sF, csv(snaps), { mode: 0o600 });
    if (old.length) fs.writeFileSync(pF, csv(old), { mode: 0o600 });
    const envs = Object.assign({}, process.env, { NR_SNAP_CSV: sF, NR_STATE_DIR: path.join(tmp, 'state'), NR_PACE_OUT: tmp });
    if (old.length) envs.NR_PACE_CSV = pF; else envs.NR_PACE_CSV = path.join(tmp, 'missing.csv');   // missing file = "tab not read" (no gviz fallback)
    const out = cp.execFileSync(process.execPath, [SCRIPT], { env: envs, encoding: 'utf8' });
    const values = JSON.parse(fs.readFileSync(path.join(tmp, 'PaceHistory-values.json'), 'utf8'));
    const line = (out.match(/PACE HISTORY: .*/) || [''])[0];
    await sink.write(SHEETS.lateRts, [{ op: 'replaceRows', tab: 'PaceHistory', startRow: 1, width: values[0].length, values }], 'pace-history');
    log('pace-history: ' + (line || values.length - 1 + ' rows'));
    return { rows: values.length - 1 };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
module.exports = { run, csv };
