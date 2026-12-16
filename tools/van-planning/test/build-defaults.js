// Re-derives the embedded fleet snapshot in src/defaults.json from the Cortex van list using the engine itself.
// Usage: node test/build-defaults.js [/path/to/van-list.csv]
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..');
const csvPath = process.argv[2] || '/workspace/brdz-planning-notes/cortex/van-list.csv';
const VP = new Function(fs.readFileSync(path.join(dir, 'src/engine.js'), 'utf8') + '; return VP;')();
function parseCSV(t) { const rows = []; let r = [], f = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i];
  if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
  else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; } else if (c === '\n') { r.push(f); rows.push(r); r = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || r.length) { r.push(f); rows.push(r); } const h = rows.shift(); return rows.filter(x => x.length > 1).map(x => Object.fromEntries(h.map((k, i) => [k, x[i]]))); }
const rows = parseCSV(fs.readFileSync(csvPath, 'utf8'));
const D = JSON.parse(fs.readFileSync(path.join(dir, 'src/defaults.json'), 'utf8'));
for (const st of ['DII5', 'DII4']) { const f = VP.fleetFromRows(rows, st); Object.assign(D.stations[st], { branded: f.branded, owned: f.owned, grounded: f.grounded, total: f.total, cohorts: f.cohorts }); }
fs.writeFileSync(path.join(dir, 'src/defaults.json'), JSON.stringify(D, null, 1));
console.log('defaults.json fleet refreshed from', csvPath, rows.length, 'vans');
