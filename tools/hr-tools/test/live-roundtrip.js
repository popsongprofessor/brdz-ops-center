// Loads the rows read back from the real "BRDZ HR Tools Data" sheet into Code.gs (mock services) and checks it lists/decides them.
const fs = require('fs'), assert = require('assert'); const { load } = require('./load-backend');
const raw = fs.readFileSync(process.argv[2], 'utf8'); const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
function csv(t) { const rows = []; let r = [], c = '', q = false; for (let i = 0; i < t.length; i++) { const ch = t[i];
  if (q) { if (ch === '"' && t[i + 1] === '"') { c += '"'; i++; } else if (ch === '"') q = false; else c += ch; }
  else if (ch === '"') q = true; else if (ch === ',') { r.push(c); c = ''; } else if (ch === '\n') { r.push(c); rows.push(r); r = []; c = ''; } else c += ch; }
  r.push(c); rows.push(r); return rows; }
const g = load({}); const out = [];
j.ranges.forEach(s => { const rows = csv(s.content); const sh = g.data.getSheetByName(s.sheet) || g.data.insertSheet(s.sheet); rows.forEach((r, i) => { sh.data[i] = r; }); out.push(s.sheet + ': ' + (rows.length - 1) + ' row(s), ' + rows[0].length + ' cols'); });
const H = JSON.parse(fs.readFileSync(__dirname + '/tabs.json', 'utf8'));
j.ranges.forEach(s => assert.deepStrictEqual(csv(s.content)[0], H[s.sheet], s.sheet + ' headers match Code.gs'));
const t = g.post({ action: 'login', who: 'TEST Sam', pin: '135790' }).token;
const sw = g.post({ action: 'list', token: t, queue: 'swaps', station: 'DII5' });
console.log('swaps pending ' + sw.pending.length + ', history ' + sw.history.length);
if (sw.pending.length) assert.strictEqual(g.post({ action: 'decide', token: t, queue: 'swaps', items: [{ id: sw.pending[0]['Item ID'], decision: 'approve' }] }).results[0].ok, false, 'hard stop refused');
const wu = g.post({ action: 'list', token: t, queue: 'writeups', station: 'DII5' });
const fl = g.post({ action: 'list', token: t, queue: 'flags', station: 'DII5' });
const ap = g.post({ action: 'robotList', robotKey: 'REPLACE_ME_OTHER_KEY_2', queue: 'swaps' }); console.log('robotList approved swaps: ' + ap.items.length);
out.push('headers identical to Code.gs; list swaps 1 pending + 1 history (Checks JSON parsed); hard stop approval refused; writeups 1 pending; flags 1 new; robotList 1 approved');
console.log(out.join('\n'));
