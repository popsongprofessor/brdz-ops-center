#!/usr/bin/env node
/* Turns the browser agent's reactor list (stdin or --file; one reactor per line: "display name | server nickname | username", the last two optional,
   "-" for empty) into state/reactors-<ST>-<date>.json for `eff.js enroll`. Lines starting with "LATE" are reactions seen after the cutoff.
     node scripts/reactors.js DII5 --file list.txt            or   printf '...' | node scripts/reactors.js DII5 */
'use strict';
const fs = require('fs'), path = require('path');
const st = process.argv[2], i = process.argv.indexOf('--file');
if (!/^DII[45]$/.test(st || '')) { console.error('usage: reactors.js DII5|DII4 [--file list.txt]'); process.exit(2); }
const text = i > 0 ? fs.readFileSync(process.argv[i + 1], 'utf8') : fs.readFileSync(0, 'utf8');
const date = new Intl.DateTimeFormat('en-CA', { timeZone: st === 'DII4' ? 'America/Chicago' : 'America/New_York' }).format(new Date());
const out = [];
text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^(#|none|nobody)/i.test(l)).forEach(l => {
  let late = false; if (/^LATE\b[:\s]*/i.test(l)) { late = true; l = l.replace(/^LATE\b[:\s]*/i, ''); }
  const [d, n, u] = l.split('|').map(x => x.trim()).map(x => (x === '-' ? '' : x));
  if (d && !/^brdz\s*robot$/i.test(d) && !/^brdzrobot$/i.test(u || '')) out.push(Object.assign({ display: d }, n ? { nickname: n } : {}, u ? { username: u } : {}, late ? { late: true } : {}));
});
const f = path.join(__dirname, '..', 'state', `reactors-${st}-${date}.json`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(out, null, 1));
console.log(`${out.length} reactor(s) saved to ${f} (BRDZ Robot itself is ignored)`);
