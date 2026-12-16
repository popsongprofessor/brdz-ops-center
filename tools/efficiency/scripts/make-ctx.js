#!/usr/bin/env node
/* Builds the driver context (scorecard history + sign-out stand-ups) for a pre-loadout snapshot. Writes data/ctx-<ST>.json. Read-only.
   Input: data/raw/<ST>-signout-TODAY.csv  = the CSV text from the Sheets connector read_range of the station's sign-out sheet, tab TODAY
          (DII5 1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0, DII4 1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk).
   Scorecard Drivers + Settings are read with the link-shared gviz URL (no connector needed).
   Exit 3 = the CSV is missing; the sheet is not link-shared. Exit 0 = ctx written (prints counts only). */
'use strict';
const fs = require('fs'), path = require('path');
const LIB = '/workspace/ops-center-build/late-rts/pipeline/';
const L = require(LIB + 'onroad-lib.js'), S = L.S;
const st = process.argv[2];
(async () => {
  if (!L.TZ[st]) { console.error('usage: make-ctx.js DII5|DII4'); process.exit(2); }
  const root = path.join(__dirname, '..'), DATA = process.env.EFF_DATA_DIR || path.join(root, 'data'), csv = path.join(DATA, 'raw', st + '-signout-TODAY.csv');
  // Dec 14 2026 (Clifford): the route plan has no stand-up column, so the sign-out sheet is optional. Without it the context is built from the scorecard alone (stand-ups not available).
  const noCsv = !fs.existsSync(csv);
  if (false) { console.error(`NEED SIGN-OUT SHEET: with the Sheets connector (user-Google-sheets read_range, read-only) read spreadsheetId ${S.SIGNOUT[st]}, ranges [{"sheet":"TODAY"}], and save the CSV text to ${csv}. Then run this again.`); process.exit(3); }
  let text = noCsv ? '' : fs.readFileSync(csv, 'utf8');
  if (/^\s*[\[{]/.test(text)) {     // the raw connector result (JSON) was saved as is: pull out the CSV text of the tab
    const found = []; (function walk(o) { if (typeof o === 'string') { if (/\n/.test(o) && /DA NAME/i.test(o)) found.push(o); } else if (o && typeof o === 'object') Object.values(o).forEach(walk); })(JSON.parse(text));
    if (!found.length) { console.error('the saved file is JSON but has no tab text containing "DA NAME" (wrong tab, or the read was cut off: check "truncated")'); process.exit(3); }
    text = found.sort((a, b) => b.length - a.length)[0]; if (/"truncated":\s*true/.test(fs.readFileSync(csv, 'utf8'))) console.error('WARNING: the connector says the read was truncated; re-read with a larger maxChars');
  }
  const [drivers, settings] = await Promise.all([L.fetchTab(S.SCORECARD_ID, 'Drivers'), L.fetchTab(S.SCORECARD_ID, 'Settings')]);
  const ctx = S.contextFromSheets(st, { drivers, settings, standups: noCsv ? [] : L.parseCsv(text) });
  fs.writeFileSync(path.join(DATA, 'ctx-' + st + '.json'), JSON.stringify(ctx));
  if (noCsv) console.log('ctx ' + st + ': no sign-out sheet saved (not needed since Dec 14 2026: the route plan has no stand-up column)');
  console.log(`ctx ${st}: stand-up rows ${(ctx.standups || []).length}, stand-ups ${ctx.standupsAvailable ? 'available' : 'NOT available'}, scorecard drivers ${Object.keys((ctx.history || {}).byId || {}).length}`);
})().catch(e => { console.error('make-ctx failed: ' + e.message); process.exit(1); });
