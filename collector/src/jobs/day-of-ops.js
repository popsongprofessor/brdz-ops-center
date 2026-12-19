'use strict';
// Day-of-ops pads + waves for the Dispatch Board (Step 4). Clifford: the Slack day-of-ops sheet is always right for pads.
// Slack (read-only), the station's Amazon channel, today's xlsx files only:
//   DII5  "BRDZ_Sendout_YYYY-MM-DD.xlsx" (C1, ~8:45-9:15 AM ET) + "BRDZ_C0-Info_YYYY-MM-DD.xlsx" (C0, ~3 AM ET)
//   DII4  "BRDZ Wave Sheets MM-DD-YY.xlsx", posted twice under one name (C0 ~7:45 AM ET, C1 ~10:10 AM ET)
// Every file of the day is read (oldest first; the newest wins per route). Pad colors in these files are conditional
// formatting, so the pad is computed: DII4 from the staging letter, DII5 from the Queue Lane POD letter (A/B/C = X/Y/Z).
// Writes Late RTS Data tab DayOfOps (header row, then one row per station+date+route), only when something changed.
// Never reads the Assigned DA column; downloaded files are deleted right after reading.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { STATIONS, SHEETS, env } = require('../config');
const { parts } = require('../time');
const { Slack } = require('../slack');
const { CHANNEL, localMidnightMs } = require('./edv');

const TAB = 'DayOfOps', KEEP_DAYS = 14;
const HEAD = ['station', 'date', 'cycle', 'route', 'wave', 'dispatch', 'pad', 'staging', 'lane', 'file', 'postedAt', 'pulledAt'];
const NAME = { DII5: /^BRDZ[_ ](Sendout|C0[-_ ]?Info)[_ ]/i, DII4: /^BRDZ[_ ]Wave[_ ]Sheets/i };
const DII4_PAD = { H: 'GREEN', J: 'GREEN', K: 'GREEN', L: 'GREEN', M: 'GREEN', C: 'ORANGE', E: 'ORANGE', G: 'ORANGE', A: 'BLUE', B: 'BLUE', D: 'BLUE' };
const DII5_PAD = { X: 'X', Y: 'Y', Z: 'Z', A: 'X', B: 'Y', C: 'Z' };

function padFor(st, r) {
  if (st === 'DII4') { const m = /^(?:STG\.?)?([A-Z])/i.exec(String(r.staging || '').trim()); return m ? DII4_PAD[m[1].toUpperCase()] || '' : ''; }
  const m = /POD[-_ ]?([A-Z])/i.exec(String(r.lane || '')); return m ? DII5_PAD[m[1].toUpperCase()] || '' : '';
}
function cycleFor(r) {
  const m = /^\s*(C\d)\b/i.exec(String(r.lane || '')); if (m) return m[1].toUpperCase();
  return /^TX/i.test(r.route) ? 'C0' : 'C1';
}
// rows from all of today's files (oldest first) -> one row per route, newest file wins
function merge(st, date, parsed, pulledAt) {
  const by = new Map();
  parsed.slice().sort((a, b) => a.file.postedMs - b.file.postedMs).forEach(p => p.rows.forEach(r => {
    by.set(r.route, [st, date, cycleFor(r), r.route, r.wave || '', st === 'DII5' ? r.dispatch || '' : '', padFor(st, r), r.staging || '', st === 'DII5' ? r.lane || '' : '', p.file.name, p.file.postedAt, pulledAt]);
  }));
  return [...by.values()].sort((a, b) => a[2].localeCompare(b[2]) || a[4].localeCompare(b[4]) || a[3].localeCompare(b[3], 'en', { numeric: true }));
}
const sig = rows => JSON.stringify(rows.map(r => r.slice(0, 11)));

function readFile(st, file, { python = env('PYTHON', 'python3') } = {}) {
  try { return JSON.parse(cp.execFileSync(python, [path.join(__dirname, '..', 'py', 'read_dayofops.py'), st, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); }
  catch (e) { try { return JSON.parse(String(e.stdout || '')); } catch (x) { return { ok: false, reason: 'read_dayofops.py failed: ' + (String(e.stderr || e.message).trim().split('\n').pop() || '').slice(0, 160) }; } }
}

async function run({ sink, station: st, log = () => {}, dataDir = env('DATA_DIR', '/tmp'), slack, now = Date.now(), python, read = readFile }) {
  const tz = STATIONS[st].tz, date = parts(now, tz).date;
  slack = slack || new Slack({ token: env('SLACK_BOT_TOKEN') });
  let files;
  try { files = (await slack.filesSince(CHANNEL[st], localMidnightMs(now, tz))).filter(f => NAME[st].test(f.name) && (f.filetype === 'xlsx' || /\.xlsx$/i.test(f.name))); }
  catch (e) { log(`day-of-ops ${st}: Slack read failed: ${e.message}`); return { error: e.message }; }
  const dir = path.join(dataDir, 'day-of-ops'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const sf = path.join(dir, `state-${st}-${date}.json`);
  let state = {}; try { state = JSON.parse(fs.readFileSync(sf, 'utf8')); } catch (e) {}
  const ids = files.map(f => f.id).sort().join(',');
  if (!files.length) { log(`day-of-ops ${st}: no day-of-ops file in Slack yet`); return { waiting: true }; }
  if (ids === state.ids && state.written) return { unchanged: true };
  const tmp = fs.mkdtempSync(path.join(dir, 'dl-')), parsed = [];
  try {
    for (const f of files) {
      let p; try { p = await slack.download(f, tmp); } catch (e) { log(`day-of-ops ${st}: ${e.message}`); continue; }
      const res = read(st, p, { python });
      if (!res.ok) { log(`day-of-ops ${st}: ${f.name} refused: ${res.reason}`); continue; }
      parsed.push({ file: f, rows: res.rows });
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  if (!parsed.length) return { error: 'no readable day-of-ops file' };
  const rows = merge(st, date, parsed, new Date(now).toISOString());
  const s = sig(rows);
  if (s === state.sig && state.written) { state.ids = ids; fs.writeFileSync(sf, JSON.stringify(state), { mode: 0o600 }); return { unchanged: true }; }
  // keep other stations/dates (last 14 days), replace this station+date
  const cur = await sink.read(SHEETS.lateRts, TAB);
  if (!cur.length || String(cur[0][0]).trim().toLowerCase() !== 'station') throw new Error(`Late RTS Data tab ${TAB} missing or has no header row`);
  const cutoff = parts(now - KEEP_DAYS * 86400000, tz).date;
  const keep = cur.slice(1).filter(r => r[0] && r[1] >= cutoff && !(String(r[0]).toUpperCase() === st && r[1] === date));
  const values = keep.concat(rows);
  const w = await sink.write(SHEETS.lateRts, [{ op: 'replaceRows', tab: TAB, startRow: 2, width: HEAD.length, values }], `day-of-ops-${st}`);
  state = { ids, sig: s, written: !w.dryRun, at: new Date(now).toISOString(), count: rows.length };
  fs.writeFileSync(sf, JSON.stringify(state), { mode: 0o600 });
  const c = rows.reduce((o, r) => { o[r[2]] = (o[r[2]] || 0) + 1; return o; }, {});
  log(`day-of-ops ${st} ${date}: ${rows.length} routes (${Object.keys(c).map(k => k + ' ' + c[k]).join(', ')}) from ${parsed.length} file(s)${w.dryRun ? ' [dry run]' : ''}`);
  return { routes: rows.length, files: parsed.length };
}
module.exports = { run, merge, padFor, cycleFor, HEAD, TAB };
