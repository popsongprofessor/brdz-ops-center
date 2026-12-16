/* Builds the Late RTS GUI-fallback browser brief (BROWSER-BRIEF.template.md + station blocks). Shared by onroad-prep.js (full brief) and
   onroad-capture.js (brief for only the stations the scripted capture could not do). Dec 11 2026: limits raised (run 14 -> 20 min, DII5 8 -> 11, DII4 5 -> 7). */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./onroad-lib.js');
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
const MIN = { DII5: 7, DII4: 4 };
const BUDGET = { DII5: 11, DII4: 7 };   // hard cap in browser minutes per station when two stations share one run (20 min total)
const SOLO_BUDGET = 16;                  // one station alone may use most of the run
const RUN_LIMIT_MIN = 20;
function buildBrief({ act, runId, port, now }) {
  const blockT = fs.readFileSync(path.join(L.ROOT, 'BROWSER-BRIEF.station-block.template.md'), 'utf8');
  const blocks = act.map(w => blockT.replace(/{{ST}}/g, w.station).replace('{{LOCAL}}', w.local).replace('{{STATION_DATE}}', w.date)
    .replace('{{URL}}', `https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${w.date}&serviceAreaId=${SA[w.station]}`)
    .replace(/{{PORT}}/g, String(port)).replace('{{MINUTES}}', String(MIN[w.station])).replace(/{{BUDGET}}/g, String(act.length === 1 ? SOLO_BUDGET : BUDGET[w.station]))).join('\n');
  return fs.readFileSync(path.join(L.ROOT, 'BROWSER-BRIEF.template.md'), 'utf8')
    .replace('{{RUN_ID}}', runId).replace('{{DATE_LABEL}}', new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', dateStyle: 'full' }).format(new Date(now)))
    .replace('{{STATIONS}}', act.map(w => w.station).join(' then ')).replace(/{{RUN_LIMIT}}/g, String(RUN_LIMIT_MIN))
    .replace(/{{TOTAL_RULE}}/g, act.length === 1 ? 'Only one station this run, so it can use most of the ' + RUN_LIMIT_MIN + ' minutes.' : 'Time-box each station: ' + act.map(w => w.station + ' ' + BUDGET[w.station] + ' min').join(', ') + ' (counted from the moment you paste its script). When a station reaches its time box and is not DONE, run `__lrLiveDownload()` once to save what it has (a partial file is fine, missing routes use the pre-loadout projection), then go on to the next station right away. A slow first station must never take the second station\'s time.').replace(/{{PORT}}/g, String(port))
    .replace('{{FILES}}', act.map(w => `lrts-${w.station}-live.json`).join(', ')).replace('{{STATION_BLOCKS}}', blocks);
}
module.exports = { buildBrief, SA, MIN, BUDGET, RUN_LIMIT_MIN };
