#!/usr/bin/env node
/* Paste pipeline/lr-recs.js (between its LR-RECS:BEGIN / LR-RECS:END markers) into late-rts-codeblock.html between the same markers.
   node pipeline/sync-recs.js [--check]   --check exits 1 if the page copy differs (test/recs.test.js runs it). */
'use strict';
const fs = require('fs'), path = require('path');
const SRC = path.join(__dirname, 'lr-recs.js'), PAGE = path.join(__dirname, '..', 'late-rts-codeblock.html');
const B = '/* LR-RECS:BEGIN */', E = '/* LR-RECS:END */';
const cut = t => { const i = t.indexOf(B), j = t.indexOf(E); if (i < 0 || j < i) throw new Error('markers missing'); return [i, j + E.length]; };
const src = fs.readFileSync(SRC, 'utf8'), page = fs.readFileSync(PAGE, 'utf8');
const [a, b] = cut(src), block = src.slice(a, b), [c, d] = cut(page);
if (process.argv.includes('--check')) { const same = page.slice(c, d) === block; console.log(same ? 'IN SYNC' : 'OUT OF SYNC'); process.exit(same ? 0 : 1); }
fs.writeFileSync(PAGE, page.slice(0, c) + block + page.slice(d));
console.log('pasted ' + block.length + ' chars into ' + PAGE);
