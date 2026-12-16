// Simulates two Active ranked drivers leaving (Amazon Status → "Not in Associates") and checks they're excluded.
const fs = require('fs'); const G = require('../apps-script.gs');
const snap = JSON.parse(fs.readFileSync(__dirname + '/scorecard-snapshot.json', 'utf8'));
const conv = v => (v && typeof v === 'object' && v.__date) ? new Date(v.__date + 'T12:00:00') : v;
const tab = n => (snap[n] || []).map(r => r.map(conv));
const base = G.dtCompute({ drivers: tab('Drivers'), routeDays: tab('Route Days'), settings: tab('Settings') }, {});
const listed = base.drivers.filter(d => d.suggested.length).slice(0, 2).map(d => d.driverId);
const D = tab('Drivers'); const h = {}; D[0].forEach((k, i) => h[k] = i);
D.forEach(r => { if (listed.includes(r[0])) r[h['Amazon Status']] = 'Not in Associates'; });
const res = G.dtCompute({ drivers: D, routeDays: tab('Route Days'), settings: tab('Settings') }, {});
const still = res.drivers.filter(d => listed.includes(d.driverId)).length;
console.log((still === 0 ? 'PASS' : 'FAIL') + ' drivers switched to "Not in Associates" are excluded (still present: ' + still + '); excluded:', JSON.stringify(res.excludedNotOnRoster));
const D2 = tab('Drivers'); D2[0][h["Amazon Status"]] = "X";
let err = ''; try { G.dtCompute({ drivers: D2, routeDays: tab('Route Days'), settings: tab('Settings') }, {}); } catch (e) { err = e.message; }
console.log((err ? 'PASS' : 'FAIL') + ' missing Amazon Status column fails loudly: ' + err);
