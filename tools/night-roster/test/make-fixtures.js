/* UI fixtures: the REAL Dec 12 roster inputs compiled from Cortex (counts, blocks, call-outs, pace, affinity) with FAKE driver names. */
'use strict';
const fs = require('fs'), path = require('path');
const F = ['Avery', 'Blake', 'Casey', 'Devon', 'Emery', 'Finley', 'Gray', 'Harper', 'Indy', 'Jules', 'Kendall', 'Logan', 'Morgan', 'Noel', 'Oakley', 'Parker', 'Quinn', 'Reese', 'Sage', 'Tatum', 'Umi', 'Vale', 'Wren', 'Xan', 'Yael', 'Zion'];
const L = ['Adams', 'Brooks', 'Carter', 'Diaz', 'Ellis', 'Foster', 'Garcia', 'Hayes', 'Irwin', 'James', 'Keller', 'Lopez', 'Mason', 'Nolan', 'Ortiz', 'Price', 'Reed', 'Stone', 'Turner', 'Vance', 'Walsh', 'Young'];
['DII5', 'DII4'].forEach((st, si) => {
  const inp = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'runs', '2026-12-12', 'roster-' + st + '.json'), 'utf8'));
  const map = {};
  inp.drivers.forEach((d, i) => { const k = i + si * 7; map[d.name] = F[k % F.length] + ' ' + L[Math.floor(k / F.length + k) % L.length] + (k >= F.length * 2 ? ' ' + String.fromCharCode(65 + (k % 26)) + '.' : ''); });
  const seen = {}; Object.keys(map).forEach(n => { let v = map[n]; while (seen[v]) v += '+'; seen[v] = 1; map[n] = v; });
  inp.drivers.forEach(d => { d.name = map[d.name]; });
  inp.drivers.sort((a, b) => a.name.localeCompare(b.name));
  inp.notScheduled.callOut = inp.notScheduled.callOut.map((n, i) => 'Called Out ' + (i + 1));
  fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'fixtures', 'inputs-' + st + '.json'), JSON.stringify(inp));
  console.log(st, inp.drivers.length, 'drivers (fake names)');
});
