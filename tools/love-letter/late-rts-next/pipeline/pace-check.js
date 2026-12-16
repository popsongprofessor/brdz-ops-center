#!/usr/bin/env node
/* Dispatch "Pace check" builder (Dec 11 2026). Runs AFTER the on-road post (history file saved). Read-only everywhere:
     - reads the newest history/<ET date>/<ST>-<HHMM>.json.gz per station (written by onroad-post.js),
     - reads the stand-up list from runs/<date>/ctx-<ST>.json (or that morning's dryrun ctx) if there is one,
     - computes the pace check (pace-check-core.js),
     - writes runs/<date>/pace-check-<ST>.json (+ -values.json) and PRINTS the write_range call for the Sheets connector. It never writes a sheet itself,
       never opens Cortex, never sends anything (draft message texts are practice only: no Quo, no Discord).
   usage: node pipeline/pace-check.js [DII5|DII4|both] [--verify] [--history <file.json.gz>] [--ctx <ctx.json>]
   Output lines:  PACE-CHECK READY <ST> ...  / write_range ...   -> do the write, then run again with --verify
                  PACE-CHECK SKIP <ST>: reason  (nothing to write)      PACE-CHECK ERROR <ST>: reason (report one line; never blocks the run)
   Exit code is 0 unless the arguments are wrong (the .sh wrapper always exits 0). */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const L = require('./onroad-lib.js'), C = require('./pace-check-core.js');
const PACE_SHEET_ID = process.env.PACE_SHEET_ID || '1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo';   // "BRDZ Pace Check Data", tab PaceCheck (row 2 = DII5, row 3 = DII4)
const TAB = 'PaceCheck', ROW = { DII5: 2, DII4: 3 }, CHUNK = 45000, JSON_COLS = 8;
const HEAD = ['station', 'date', 'pulledAt', 'builtAt', 'status', 'parts', 'json1', 'json2', 'json3', 'json4', 'json5', 'json6', 'json7', 'json8'];
const argv = process.argv.slice(2), flag = n => { const i = argv.indexOf(n); return i < 0 ? null : (argv[i + 1] || ''); };
const verify = argv.includes('--verify'), skipVals = new Set(['--verify']);
const pos = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--history', '--ctx'].includes(argv[i - 1])));
const want = !pos[0] || pos[0] === 'both' ? L.ST_LIST : [pos[0]];
if (want.some(s => !L.TZ[s])) { console.error('usage: pace-check.js [DII5|DII4|both] [--verify]'); process.exit(2); }

function newestHistory(st, today) {   // newest history file for the station on its own date
  if (!fs.existsSync(L.HISTORY)) return null;
  const days = fs.readdirSync(L.HISTORY).filter(d => /^\d{4}-\d\d-\d\d$/.test(d)).sort().reverse();
  for (const d of days) {
    const fs_ = fs.readdirSync(path.join(L.HISTORY, d)).filter(f => f.startsWith(st + '-') && f.endsWith('.json.gz')).sort();
    for (let i = fs_.length - 1; i >= 0; i--) {
      const f = path.join(L.HISTORY, d, fs_[i]);
      try { const rec = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')); if (rec.meta && rec.meta.stationDate === today) return { file: f, rec }; } catch (e) { /* unreadable file: try the next older */ }
    }
    if (d < L.etDate(L.nowMs() - 86400000)) break;
  }
  return null;
}
function loadStandups(st, date, explicit) {
  const cands = explicit ? [explicit] : [path.join(L.RUNS, date, 'ctx-' + st + '.json'), path.join(L.DRYRUN_DIR, date, 'ctx-' + st + '.json')];
  for (const f of cands) if (fs.existsSync(f)) { try { const c = JSON.parse(fs.readFileSync(f, 'utf8')); if (c.standups && c.standups.length) return { list: c.standups.map(s => ({ name: s.name, standup: s.standup, wave: s.wave })), from: f }; } catch (e) { /* next */ } }
  return { list: [], from: null };
}
function pack(out) {   // fit the JSON into 8 cells of 45000 chars: shed the heaviest optional parts first
  let s = JSON.stringify(out); const tries = [
    o => { o.rows.forEach(r => { if (r.status === 'watch') { delete r.plan; delete r.act; } }); },
    o => { o.rows.forEach(r => { if (r.status === 'ok' || r.status === 'tooEarly' || r.status === 'notStarted') delete r.drivers; }); },
    o => { o.rows = o.rows.filter(r => r.status === 'flag' || r.status === 'watch'); o.notes.push('Routes that are fine were left out to fit the sheet.'); }];
  for (let i = 0; s.length > CHUNK * JSON_COLS && i < tries.length; i++) { tries[i](out); s = JSON.stringify(out); }
  if (s.length > CHUNK * JSON_COLS) throw new Error('output too large for the sheet (' + s.length + ' chars)');
  const parts = []; for (let i = 0; i < s.length; i += CHUNK) parts.push(s.slice(i, i + CHUNK));
  return parts;
}
async function build(st) {
  const now = L.nowMs(), tz = L.TZ[st], today = L.parts(now, tz).date;
  const h = flag('--history') ? { file: flag('--history'), rec: JSON.parse(zlib.gunzipSync(fs.readFileSync(flag('--history'))).toString('utf8')) } : newestHistory(st, today);
  if (!h) { console.log(`PACE-CHECK SKIP ${st}: no history file for ${today} yet (the on-road post writes one after a good capture)`); return; }
  const su = loadStandups(st, h.rec.meta.stationDate, flag('--ctx'));
  let out = C.compute({ station: st, rec: h.rec, standups: su.list, source: path.relative(L.ROOT, h.file) });
  // Pace Check v2 (Dec 11 2026, Clifford approved): add long gaps, needSph, reasonKeys, behind/near counts and v: 2 (pc-enrich.js). If the v2 module is missing or fails, the v1 output is written as before.
  try { out = require('../../pace-check/pipeline/pc-enrich.js').enrich(out, h.rec); } catch (e) { console.log('PACE-CHECK NOTE ' + st + ': v2 enrichment skipped (' + String(e.message).slice(0, 80) + '); writing v1 output'); }
  out.builtAt = new Date(now).toISOString(); out.standupsFrom = su.from ? path.basename(su.from) : null;
  const dir = L.runDir(h.rec.meta.stationDate), outFile = path.join(dir, 'pace-check-' + st + '.json'), valFile = path.join(dir, 'pace-check-' + st + '-values.json');
  const parts = pack(out); while (parts.length < JSON_COLS) parts.push('');
  fs.writeFileSync(outFile, JSON.stringify(out));
  // The Pace Check sender (pace-check/sender/send-check.js) reads pace-check/runs/<date>/pace-check-<ST>.json, so keep a copy of the v2 output there.
  // Skipped when a test redirected LRTS_RUNS unless PC_RUNS names the folder. Best effort: never changes the sheet output.
  try { const pcRuns = process.env.PC_RUNS || (process.env.LRTS_RUNS ? null : path.join(__dirname, '..', '..', 'pace-check', 'runs'));
    if (pcRuns && out.v === 2) { const d = path.join(pcRuns, h.rec.meta.stationDate); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, 'pace-check-' + st + '.json'), t = f + '.tmp' + process.pid; fs.writeFileSync(t, JSON.stringify(out)); fs.renameSync(t, f); }
  } catch (e) { console.log('PACE-CHECK NOTE ' + st + ': sender copy not written (' + String(e.message).slice(0, 60) + ')'); }
  const row = [st, out.date, out.pulledAt, out.builtAt, 'ok', String(parts.filter(Boolean).length)].concat(parts);
  fs.writeFileSync(valFile, JSON.stringify([row]));
  const c = out.count, f = out.rows.filter(r => r.status === 'flag');
  console.log(`PACE-CHECK READY ${st}: captured ${C.fmtMin((Date.parse(out.pulledAt) - LR_mid(out)) / 60000)} ${out.tz}, ${f.length} flagged (${out.rows.filter(r => r.status === 'flag' && r.lateStart).length} with a late start), ${c.watch || 0} watch, ${c.ok || 0} ok, ${(c.tooEarly || 0) + (c.notStarted || 0)} too early/not started; stand-ups ${su.list.length ? su.list.length + ' from ' + path.basename(su.from) : 'NONE (planned departure used)'}; source ${out.source}`);
  console.log(`write_range  : namespace user-Google-sheets, spreadsheetId ${PACE_SHEET_ID}, sheet "${TAB}", cells "A${ROW[st]}", values "$file:${valFile}", parseInput false`);
}
function LR_mid(out) { return require('./late-rts-core.js').wallToMs(out.date, '12:00 AM', out.tz); }
async function check(st) {   // read-only read-back through gviz (anyone-with-link Viewer is required)
  const rows = await L.fetchTab(PACE_SHEET_ID, TAB), r = rows.find(x => x[0] === st);
  if (!r) { console.log(`PACE-CHECK VERIFY ${st}: FAIL no ${st} row in ${TAB}`); return false; }
  const n = Number(r[5]), json = r.slice(6, 6 + n).join('');
  let o; try { o = JSON.parse(json); } catch (e) { console.log(`PACE-CHECK VERIFY ${st}: FAIL json does not parse (${e.message}); parts ${n}, length ${json.length}`); return false; }
  const f = o.rows.filter(x => x.status === 'flag').length;
  console.log(`PACE-CHECK VERIFY ${st}: OK date ${o.date}, pulledAt ${o.pulledAt}, ${o.rows.length} routes, ${f} flagged, ${n} part(s)`); return true;
}
(async () => {
  let bad = 0;
  for (const st of want) {
    try { if (verify) { if (!(await check(st))) bad++; } else await build(st); }
    catch (e) { bad++; console.log(`PACE-CHECK ERROR ${st}: ${e.message}`); try { L.log(L.parts(L.nowMs(), L.TZ[st]).date, { event: 'pace-check-error', station: st, reason: e.message }); } catch (_) {} }
  }
  process.exit(0);
})();
