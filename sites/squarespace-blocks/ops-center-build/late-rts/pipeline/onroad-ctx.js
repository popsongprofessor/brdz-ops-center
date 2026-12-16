#!/usr/bin/env node
/* Driver context for a live build: node pipeline/onroad-ctx.js DII5|DII4   (prints the ctx file path)
   Order: runs/<date>/ctx-<ST>.json -> that morning's dryrun/<date>/ctx-<ST>.json -> build it now.
   Building: scorecard Drivers + Settings are read with gviz (read-only); the sign-out TODAY tab is NOT link-shared, so it must be
   read with the Google Sheets connector (read_range, sheet "TODAY") and saved as CSV at runs/<date>/raw/<ST>-signout-TODAY.csv.
   Exit 3 = that CSV is missing (the message says exactly what to read). */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./onroad-lib.js'), S = L.S;
const st = process.argv[2];
(async () => {
  if (!L.TZ[st]) { console.error('usage: onroad-ctx.js DII5|DII4'); process.exit(2); }
  const date = L.parts(L.nowMs(), L.TZ[st]).date, dir = L.runDir(date);
  const mine = path.join(dir, 'ctx-' + st + '.json'), morning = path.join(L.DRYRUN_DIR, date, 'ctx-' + st + '.json');
  if (fs.existsSync(mine)) { console.log(mine); return; }
  if (fs.existsSync(morning)) { console.log(morning); return; }
  const so = path.join(dir, 'raw', st + '-signout-TODAY.csv');
  if (!fs.existsSync(so)) {
    console.error(`NEED SIGN-OUT SHEET: no morning ctx for ${st} ${date}. With the Google Sheets connector (user-Google-sheets read_range, read-only) read spreadsheetId ${S.SIGNOUT[st]}, range "TODAY" (whole tab)\nand save the CSV text to ${so}  (mkdir -p its folder). Then run this again.`);
    process.exit(3);
  }
  const [drivers, settings] = await Promise.all([L.fetchTab(S.SCORECARD_ID, 'Drivers'), L.fetchTab(S.SCORECARD_ID, 'Settings')]);
  const ctx = S.contextFromSheets(st, { drivers, settings, standups: L.parseCsv(fs.readFileSync(so, 'utf8')) });
  fs.writeFileSync(mine, JSON.stringify(ctx));
  console.error(`built ctx for ${st}: standups ${ctx.standupsAvailable ? 'yes' : 'NO'}, history ids ${Object.keys((ctx.history || {}).byId || {}).length}`);
  console.log(mine);
})().catch(e => { console.error('ctx failed: ' + e.message); process.exit(1); });
