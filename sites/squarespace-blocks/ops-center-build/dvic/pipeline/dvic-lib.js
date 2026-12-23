'use strict';
const fs = require('fs'), path = require('path');
const L = require(path.join(__dirname, '..', '..', 'late-rts', 'pipeline', 'onroad-lib.js'));
const C = require(path.join(__dirname, '..', 'checker', 'dvic-check.js'));   // relative, so a copy of this folder (tests, deploy) uses its own checker
const ROOT = path.resolve(__dirname, '..');
const RUNS = process.env.DVIC_RUNS ? path.resolve(process.env.DVIC_RUNS) : path.join(ROOT, 'runs');
const DOWNLOADS = process.env.DVIC_DOWNLOADS || L.DOWNLOADS;
const DATA_ID = '1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M';
const ST = { DII5: { sa: 'ee398185-5f7b-4242-b63b-7defc3651b01', tz: 'America/New_York', zone: 'ET', header: 'DII5' },
             DII4: { sa: '010acaed-66b1-44e8-983f-2165ee4604e3', tz: 'America/Chicago', zone: 'CT', header: 'DII4 - Crown Point' } };
// automatic check windows, station-local minutes (SENDER-ROUTINE.md B): DII5 10:30-12:30 ET, DII4 11:30-1:30 CT
const WIN = { DII5: [10 * 60 + 30, 12 * 60 + 30], DII4: [11 * 60 + 30, 13 * 60 + 30] };
const SLACK_MIN = 10;   // a cron fire up to 10 min late still counts as that slot
function stDate(st, ms) { return L.parts(ms, ST[st].tz).date; }
function inWindow(st, ms) { const p = L.parts(ms, ST[st].tz), m = p.min !== undefined ? p.min : (+p.hour * 60 + +p.minute); return m >= WIN[st][0] - 2 && m <= WIN[st][1] + SLACK_MIN; }
function runDir(date) { const d = path.join(RUNS, date); fs.mkdirSync(path.join(d, 'work'), { recursive: true }); return d; }
function captures(st, since) {
  if (!fs.existsSync(DOWNLOADS)) return [];
  const re = new RegExp('^dvic-' + st + '-capture( \\(\\d+\\))?\\.json$');
  return fs.readdirSync(DOWNLOADS).filter(f => re.test(f)).map(f => ({ f: path.join(DOWNLOADS, f), t: fs.statSync(path.join(DOWNLOADS, f)).mtimeMs })).filter(x => x.t >= (since || 0)).sort((a, b) => b.t - a.t);
}
module.exports = { L, C, ROOT, RUNS, DOWNLOADS, DATA_ID, ST, WIN, stDate, inWindow, runDir, captures };
