// Used by dvic-pipeline.test.sh: the private names -> transporter ids file written by dvic-post.js (fake names/ids only). Prints booleans, never file contents.
const fs = require('fs'), f = process.argv[2];
let j = null; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
const checks = { exists: !!j, mode600: !!j && (fs.statSync(f).mode & 0o777) === 0o600,
  bravo: !!j && (j.byName['fake middle bravo'] || [])[0] === 'TID-FAKE-1', echo: !!j && (j.byName['echo delta'] || [])[0] === 'TID-FAKE-2',
  noPhone: !!j && !/\+?\d{10}/.test(JSON.stringify(j.byName)) };
console.log(JSON.stringify(checks)); process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
