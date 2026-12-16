#!/usr/bin/env node
/* EDV on-demand refresh watcher (run by the "EDV manual refresh watcher" routine). No browser, no Slack, no Cortex, no FleetOS: gviz reads only.
   node edv-charge-request-check.js
   Reads  Requests (BRDZ Late RTS Requests; the page's Form rows with type "edv-refresh"), RefreshStatus + DII5 + DII4 (BRDZ EDV Data).
   Per station it decides, for the open requests (see edv-refresh-lib.js plan()):
     done      the sheet already holds newer data than the request (FleetOS charge read / map built after the click)
     expired   unanswered for 30 min (charge) / 45 min (full), or from an earlier day
     failed    "running" for 25 min (charge) / 50 min (full) with no new data
     rejected  no-route day; charge asked but there is no map row today (use Full) or no charge data to refresh (use Full);
               FleetOS charge read < 5 min before the click; map built < 10 min before a Full click
     merged    a charge request when a Full request is also open for the same station (full supersedes charge)
     running   the station will be refreshed now; mode = full if any full request is open, else charge (clicks are de-duplicated)
     (left queued when another refresh for that station is already running)
   Prints the RefreshStatus rows to append (append only), then:
     RESULT: RUN  CHARGE=DII5  FULL=DII4         exit 0   (a station is in exactly one list)
     RESULT: NOTHING TO DO (...)                  exit 2
   Env for tests: LRTS_FAKE_NOW, LRTS_TEST_DIR (reads <dir>/<Tab>.csv), EDV_RUNS. */
'use strict';
const fs = require('fs'), path = require('path');
const R = require('./edv-refresh-lib.js'), E = R.E, L = R.L;
(async () => {
  const now = L.nowMs(), date = E.etDate(now);
  const [req, stat, d5, d4] = await Promise.all([L.fetchTab(E.REQ_SHEET_ID, 'Requests'), L.fetchTab(E.SHEET_ID, R.STATUS_TAB), L.fetchTab(E.SHEET_ID, 'DII5'), L.fetchTab(E.SHEET_ID, 'DII4')]);
  if (!stat.length || stat[0][0] !== 'request_id') { console.log('Could not read the RefreshStatus header on BRDZ EDV Data; not doing anything.'); process.exit(1); }
  if (!req.length || String(req[0][1]).trim() !== 'request_id') { console.log('Could not read the Requests tab header; not doing anything.'); process.exit(1); }
  const p = R.plan({ req, stat, tabs: { DII5: d5, DII4: d4 }, now });
  p.lines.forEach(l => console.log(l));
  if (p.marks.length) {
    const work = path.join(E.runDir(date), 'work'), vals = path.join(work, 'refresh-check-values.json'); fs.mkdirSync(work, { recursive: true }); fs.writeFileSync(vals, JSON.stringify(p.marks));
    console.log('MARK ' + p.marks.length + ' request(s): ' + p.marks.map(m => m[1] + ' ' + m[3] + ' ' + m[0] + '=' + m[4]).join(', '));
    console.log('write_range  : namespace user-Google-sheets, spreadsheetId ' + E.SHEET_ID + ', sheet "' + R.STATUS_TAB + '", cells "A' + (stat.length + 1) + '", values "$file:' + vals + '", parseInput false');
    console.log('(append only: never edit existing RefreshStatus rows; the page uses the last row per request_id)');
  }
  const ch = Object.keys(p.run).filter(s => p.run[s] === 'charge'), fu = Object.keys(p.run).filter(s => p.run[s] === 'full');
  if (ch.length || fu.length) {
    console.log('RESULT: RUN  CHARGE=' + (ch.join(',') || '-') + '  FULL=' + (fu.join(',') || '-'));
    if (ch.length) console.log('  charge-only: node ' + path.join(__dirname, 'edv-charge-prep.js') + ' ' + ch.join(' ') + '   (FleetOS only, then edv-charge-post.js <ST>)');
    if (fu.length) console.log('  full       : the complete morning pipeline for ' + fu.join(', ') + ' (edv-prep.js ... then edv-post.js <ST> --force), see EDV-REFRESH-RUN.md');
    process.exit(0);
  }
  console.log('RESULT: NOTHING TO DO' + (p.lines.length ? ' (see above)' : p.marks.length ? ' (only status rows to write)' : ' (no open EDV refresh requests)')); process.exit(2);
})().catch(e => { console.error('edv-charge-request-check failed: ' + e.message); process.exit(1); });
