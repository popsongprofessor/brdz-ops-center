#!/usr/bin/env node
/* After a refresh run: append the final RefreshStatus rows for a station's RUNNING requests (never writes a sheet itself).
   node edv-refresh-mark.js DII5|DII4 done [--detail "text"]
   node edv-refresh-mark.js DII5|DII4 failed --detail "FleetOS sign-in needs Clifford"
   Marks every request whose last RefreshStatus row is "running" for that station and day. Prints the write_range call (append only).
   Use "done" only after edv-charge-post.js --verify / edv-post.js --verify passed; use "failed" with a short plain reason
   (no secrets, counts and codes only) otherwise: the page shows the reason and offers Refresh map (only if the scheduled pull failed). Exit 0 either way. */
'use strict';
const fs = require('fs'), path = require('path');
const R = require('./edv-refresh-lib.js'), E = R.E, L = R.L;
const a = process.argv.slice(2), st = a[0], status = a[1];
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
(async () => {
  if (!/^DII[45]$/.test(st || '') || ['done', 'failed'].indexOf(status) < 0) { console.error('usage: edv-refresh-mark.js DII5|DII4 done|failed [--detail text]'); process.exit(2); }
  const now = L.nowMs(), date = E.stDate(st, now), iso = new Date(now).toISOString();
  const stat = await L.fetchTab(E.SHEET_ID, R.STATUS_TAB);
  if (!stat.length || stat[0][0] !== 'request_id') { console.log('Could not read the RefreshStatus header; not marking anything.'); process.exit(1); }
  const run = R.runningFor(stat, st, date);
  if (!run.length) { console.log('no running EDV refresh requests for ' + st + ' to mark.'); return; }
  const detail = String(opt('detail', status === 'done' ? 'updated ' + L.clockTxt(now, L.TZ[st]) : 'the refresh did not finish')).replace(/\s+/g, ' ').slice(0, 200);
  const out = run.map(s => [s.request_id, st, s.date, s.mode, status, iso, detail]);
  const work = path.join(E.runDir(E.etDate(now)), 'work'); fs.mkdirSync(work, { recursive: true });
  const vals = path.join(work, st + '-refreshstatus-values.json'); fs.writeFileSync(vals, JSON.stringify(out));
  console.log('MARK ' + out.length + ' request(s) for ' + st + ': ' + out.map(o => o[0] + '=' + o[4]).join(', '));
  console.log('write_range  : namespace user-Google-sheets, spreadsheetId ' + E.SHEET_ID + ', sheet "' + R.STATUS_TAB + '", cells "A' + (stat.length + 1) + '", values "$file:' + vals + '", parseInput false');
  console.log('(append only: never edit existing RefreshStatus rows)');
})().catch(e => { console.error('edv-refresh-mark failed: ' + e.message); process.exit(1); });
