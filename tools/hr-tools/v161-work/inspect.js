
const fs = require('fs');
const j = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const items = Array.isArray(j) ? j : (j.items || j.rows || []);
console.log(Object.keys(j), items.length, Object.keys(items[0] || {}).join('|'));
const c = {};
for (const r of items) { const k = r.Station + '|' + r.Status + '|' + (String(r['Issued in 9mo (date/time)'] || '').trim() ? 'issued' : ''); c[k] = (c[k] || 0) + 1; }
console.log(c);
const a = items.filter(r => r.Status === 'Approved' && !String(r['Issued in 9mo (date/time)'] || '').trim());
for (const r of a) console.log([r['Log ID'], r.Station, r.Driver, r['Incident Date'], r['9mo Violation'], r['9mo Level'], r['Final Violation'], r['Final Level'], r['Decided By'], r['Decided At'], JSON.stringify(r["Sam's Note"])].join(' | '));
