#!/usr/bin/env node
/* node letterstats-row.js --station DII5 --date 2026-12-14 --metric netradyne_events --value 12 [--total N] [--note "..."] [--source name] [--as-of ISO] [--rows-file tab.json]
   Prints the exact Sheets write for one LetterStats row. Never writes anything itself. Exit 0 plan printed, 2 bad input, 3 tab missing (create it first), 1 read failed. */
'use strict';
const fs = require('fs'), S = require('./letterstats-lib.js');
const a = process.argv.slice(2), opt = k => { const i = a.indexOf('--' + k); return i < 0 ? '' : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : ''); };
(async () => {
  let row; try { row = S.makeRow({ station: opt('station'), date: opt('date'), metric: opt('metric'), value: opt('value'), total: opt('total'), note: opt('note'), source: opt('source') || 'manual', asOf: opt('as-of') || undefined }); }
  catch (e) { console.log('REFUSED: ' + e.message + '. Nothing written.'); process.exit(2); }
  let got; if (opt('rows-file')) got = { missing: false, rows: JSON.parse(fs.readFileSync(opt('rows-file'), 'utf8')) };
  else { try { got = await S.fetchRows(); } catch (e) { console.log('Could not read LetterStats: ' + e.message + '. Nothing written.'); process.exit(1); } }
  if (got.missing) { console.log('LetterStats tab not found. Create it (header ' + S.HEADER.join(' | ') + ') and run again. Nothing written.'); process.exit(3); }
  console.log(S.planText(S.planWrite(got.rows, row), row[0] + ' ' + row[1] + ' ' + row[2]));
})().catch(e => { console.error('letterstats-row failed: ' + e.message); process.exit(1); });
