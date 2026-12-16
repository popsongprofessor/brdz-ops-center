// Builds state/other-names.json from the scorecard Drivers tab ("Other Names (for matching)"), read-only.
// Input: a rows JSON (array of arrays) such as dryrun/<date>/raw/scorecard-Drivers.rows.json, or --fetch (gviz, read-only).
const fs = require('fs'), path = require('path');
(async () => {
  let rows;
  if (process.argv[2] === '--fetch') { const lib = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js'); rows = await lib.fetchTab('1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc', 'Drivers'); }
  else rows = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const h = rows[0], iN = h.indexOf('Driver'), iO = h.indexOf('Other Names (for matching)'), iL = h.indexOf('Legal Name (Associates)');
  const out = {};
  rows.slice(1).forEach(r => { const alts = [r[iL]].concat(String(r[iO] || '').split(/[,;\/]/)).map(x => (x || '').trim()).filter(x => x && x !== r[iN]); if (alts.length) out[r[iN]] = alts; });
  fs.mkdirSync(path.join(__dirname, '..', 'state'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'state', 'other-names.json'), JSON.stringify(out, null, 1));
  console.log(Object.keys(out).length + ' drivers with other names');
})();
