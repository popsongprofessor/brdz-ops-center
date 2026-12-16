// Runs the real Apps Script logic (../apps-script.gs) against an anonymized snapshot of the scorecard.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script.gs'), 'utf8');
const m = { exports: {} }; new Function('module', src)(m);
const snap = JSON.parse(fs.readFileSync(path.join(__dirname, 'scorecard-snapshot.json'), 'utf8'));
const fix = rows => rows && rows.map(r => r.map(v => v && v.__date ? new Date(v.__date + 'T00:00:00') : (v === null ? '' : v)));
// "9mo Detail" tab readback (weeks 43-48, 1,143 rows). Week Start is a Sheets serial number (days since 1899-12-30).
function parseCsv(t) { const out = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); out.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || row.length) { row.push(f); out.push(row); } return out; }
const nineDetail = parseCsv(fs.readFileSync('/workspace/9mo-detail-build/sheet-9mo-detail-readback.csv', 'utf8')).filter(r => r.length > 1)
  .map((r, i) => i === 0 ? r : r.map((v, j) => j === 1 && /^\d+$/.test(v) ? new Date(Date.UTC(1899, 11, 30) + Number(v) * 864e5 + 12 * 36e5) : v));
const res = m.exports.dtCompute({ drivers: fix(snap.Drivers), routeDays: fix(snap['Route Days']), settings: fix(snap.Settings), nineDetail: nineDetail }, { now: new Date() });
const A = res.actions;
console.log('Window', res.window, 'drivers', res.drivers.length);
for (const st of Object.keys(res.counts).sort()) console.log(st.padEnd(5), A.map(a => a + ' ' + res.counts[st][a]).join(' | '));
const tot = {}; res.drivers.forEach(d => d.suggested.forEach(t => tot[t] = (tot[t] || 0) + 1));
console.log('Total (a driver can count in several)', A.map(a => a + ' ' + (tot[a] || 0)).join(' | '));
console.log('Pace tiers', JSON.stringify(res.drivers.reduce((o, d) => (o[d.paceTier] = (o[d.paceTier] || 0) + 1, o), {})));
console.log('\nExample summary (anonymized):\n' + res.drivers[0].summary);

// v3: multi-action counts, unique listed, roster, data-anomaly guard, 9mo sentences
console.log('\n--- v3 high-urgency list ---');
const listed = {}, notes = {};
res.drivers.forEach(d => { if (d.suggested.length) listed[d.station] = (listed[d.station] || 0) + 1; if ((d.notes.length || d.flags.some(f => /Held at Coach/.test(f))) && d.suggested.length) notes[d.station] = (notes[d.station] || 0) + 1; });
console.log('Unique drivers on list', JSON.stringify(listed), 'of', JSON.stringify(res.drivers.reduce((o, d) => (o[d.station] = (o[d.station] || 0) + 1, o), {})));
console.log('Excluded (not Active in Associates, but In Rankings):', JSON.stringify(res.excludedNotOnRoster));
console.log('Listed with low-route note:', JSON.stringify(notes));
console.log('TR with <3 route days or none in last 2 wk (must be 0):', res.drivers.filter(d => d.suggested.includes('Termination Review') && (d.routeDays < 3 || d.recentDays === 0)).length);
const p120 = res.drivers.filter(d => d.pace > 120);
console.log('6-wk pace > +120:', p120.length, '| in TR:', p120.filter(d => d.suggested.includes('Termination Review')).length, '| held by low-route guard:', p120.filter(d => !d.suggested.includes('Termination Review')).length);
console.log('9mo detail loaded:', res.nineDetailLoaded, 'rows:', nineDetail.length - 1);
const sent = res.drivers.filter(d => d.nineDriver);
console.log('Drivers with a safety/quality sentence:', sent.length, JSON.stringify(sent.reduce((o, d) => (o[d.nineDriver.split(':')[0]] = (o[d.nineDriver.split(':')[0]] || 0) + 1, o), {})));
sent.forEach(d => console.log('  ', d.station, '9mo', d.nineRating, '| listed:', d.suggested.join(' + ') || 'OK', '|', d.nineDriver));
fs.writeFileSync(path.join(__dirname, 'result-counts.json'), JSON.stringify({ window: res.window, counts: res.counts, listed: listed, total: tot }, null, 2));
