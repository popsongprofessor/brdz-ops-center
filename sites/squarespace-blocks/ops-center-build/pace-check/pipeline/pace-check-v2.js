#!/usr/bin/env node
/* Pace Check v2 builder: replaces step 6a (late-rts/pipeline/pace-check.sh) of the Late RTS on-road run. Same inputs (newest history file +
   stand-ups) plus the v2 fields (gaps, needSph, 60-min cutoff). It never opens Cortex, never sends anything and never writes a sheet itself:
   it writes pace-check/runs/<date>/pace-check-<ST>.json (+ -values.json; the Pace Check sender validates requests against this file) and PRINTS
   the write_range call (Google Sheets connector, parseInput false) that the routine makes, exactly like v1.
   usage: node pipeline/pace-check-v2.js [DII5|DII4|both] [--history <file.json.gz|.json>] [--ctx <ctx.json>] [--at "3:00 PM"]   */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const LRTS = path.join(__dirname, '..', '..', 'late-rts');
const L = require(path.join(LRTS, 'pipeline', 'onroad-lib.js')), C = require(path.join(LRTS, 'pipeline', 'pace-check-core.js')), LR = require(path.join(LRTS, 'pipeline', 'late-rts-core.js'));
const E = require('./pc-enrich.js');
const PACE_SHEET_ID = process.env.PACE_SHEET_ID || '1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo', TAB = 'PaceCheck', ROW = { DII5: 2, DII4: 3 }, CHUNK = 45000, JSON_COLS = 8;
const OUT_ROOT = process.env.PC_RUNS || path.join(__dirname, '..', 'runs');
const argv = process.argv.slice(2), flag = n => { const i = argv.indexOf(n); return i < 0 ? null : (argv[i + 1] || ''); };
const pos = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--history', '--ctx', '--at'].includes(argv[i - 1])));
const want = !pos[0] || pos[0] === 'both' ? ['DII5', 'DII4'] : [pos[0]];
if (want.some(s => !L.TZ[s])) { console.error('usage: pace-check-v2.js [DII5|DII4|both]'); process.exit(2); }
const readRec = f => JSON.parse((f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(f)) : fs.readFileSync(f)).toString('utf8'));

function newestHistory(st) {
  if (!fs.existsSync(L.HISTORY)) return null;
  const days = fs.readdirSync(L.HISTORY).filter(d => /^\d{4}-\d\d-\d\d$/.test(d)).sort().reverse();
  for (const d of days.slice(0, 2)) {
    const files = fs.readdirSync(path.join(L.HISTORY, d)).filter(f => f.startsWith(st + '-') && f.endsWith('.json.gz')).sort().reverse();
    for (const f of files) { try { return { file: path.join(L.HISTORY, d, f), rec: readRec(path.join(L.HISTORY, d, f)) }; } catch (e) { /* next */ } }
  }
  return null;
}
function standups(st, date, explicit) {
  const c = explicit ? [explicit] : [path.join(L.RUNS, date, 'ctx-' + st + '.json'), path.join(L.DRYRUN_DIR, date, 'ctx-' + st + '.json')];
  for (const f of c) if (fs.existsSync(f)) { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (Array.isArray(j)) return { list: j, from: f }; if (j.standups && j.standups.length) return { list: j.standups.map(s => ({ name: s.name, standup: s.standup, wave: s.wave })), from: f }; } catch (e) { /* next */ } }
  return { list: [], from: null };
}
function pack(o) {
  let s = JSON.stringify(o);
  const shed = [x => x.rows.forEach(r => { if (r.status !== 'flag') { delete r.plan; delete r.act; } }), x => { x.rows = x.rows.filter(r => r.status === 'flag' || r.status === 'watch'); x.notes.push('Routes that are fine were left out to fit the sheet.'); }];
  for (let i = 0; s.length > CHUNK * JSON_COLS && i < shed.length; i++) { shed[i](o); s = JSON.stringify(o); }
  if (s.length > CHUNK * JSON_COLS) throw new Error('output too large (' + s.length + ')');
  const p = []; for (let i = 0; i < s.length; i += CHUNK) p.push(s.slice(i, i + CHUNK)); return p;
}
function build(st) {
  const h = flag('--history') ? { file: flag('--history'), rec: readRec(flag('--history')) } : newestHistory(st);
  if (!h) { console.log('PACE-CHECK-V2 SKIP ' + st + ': no history file'); return null; }
  const date = h.rec.meta.stationDate, su = standups(st, date, flag('--ctx'));
  const T = flag('--at') ? LR.wallToMs(date, flag('--at'), L.TZ[st]) : undefined;
  const v1 = C.compute({ station: st, rec: h.rec, standups: su.list, T, source: path.relative(path.join(LRTS), h.file) });
  const out = E.enrich(v1, h.rec);
  out.builtAt = new Date().toISOString(); out.standupsFrom = su.from ? path.basename(su.from) : null;
  const dir = path.join(OUT_ROOT, date); fs.mkdirSync(dir, { recursive: true });
  const parts = pack(out); while (parts.length < JSON_COLS) parts.push('');
  const row = [st, out.date, out.pulledAt, out.builtAt, 'ok', String(parts.filter(Boolean).length)].concat(parts);
  fs.writeFileSync(path.join(dir, 'pace-check-' + st + '.json'), JSON.stringify(out));
  fs.writeFileSync(path.join(dir, 'pace-check-' + st + '-values.json'), JSON.stringify([row]));
  console.log('PACE-CHECK-V2 READY ' + st + ': as of ' + out.asOfTxt + ' ' + out.tz + ', ' + out.count.behind + ' behind > 60 min, ' + out.count.near + ' within 0-60 min past 10 h, ' + out.rows.length + ' routes');
  console.log('write_range  : namespace user-Google-sheets, spreadsheetId ' + PACE_SHEET_ID + ', sheet "' + TAB + '", cells "A' + ROW[st] + '", values "$file:' + path.join(dir, 'pace-check-' + st + '-values.json') + '", parseInput false');
  return out;
}
want.forEach(st => { try { build(st); } catch (e) { console.log('PACE-CHECK-V2 ERROR ' + st + ': ' + e.message); } });
