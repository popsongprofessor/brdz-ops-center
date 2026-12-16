// Regression: Dec 8 2026 FleetOS capture came back with shifted fields (VIN in "dte", charging status in "soc",
// Distance to Empty in "charging", GPS in "lastContact", pinned DTE+SoC digits in "name"). fix-fleetos-rows.js must re-map it.
'use strict';
const F = require('../pipeline/fix-fleetos-rows.js');
const today = require('./fixtures/fleetos-shifted-2026-12-08.json');
const d7 = require('/workspace/ops-center-build/dryrun/2026-12-07/fleetos-corrected.json');
let pass = 0, fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); c ? pass++ : fail++; };
const fx = F.fix(today);
ok('all 53 rows kept', fx.rows.length === 53);
ok('53 distinct van ids (was 27 before the fix)', new Set(fx.rows.map(r => r.vin6)).size === 53);
ok('shifted rows detected: 53', fx.meta.shiftedRowsFixed === 53);
const d7ids = new Set(d7.rows.map(r => r.vin6));
ok('every van id equals a Dec 7 FleetOS id', fx.rows.every(r => d7ids.has(r.vin6)));
ok('dte is "<n> mi" on every row', fx.rows.every(r => /^\d+ mi$/.test(r.dte)));
ok('charging status moved to charging', fx.rows.every(r => /charging|ready|error/i.test(r.charging)));
ok('no GPS left in lastContact; lastContact = capture readAt', fx.rows.every(r => r.lastContact === today.readAt));
const r1 = fx.rows[1]; ok('pinned 155100 + 155 mi -> SoC 100%', r1.soc === '100%' && r1.dte === '155 mi');
ok('SoC unreadable for 17 rows -> blank (not guessed)', fx.rows.filter(r => r.soc === '').length === 17);
const x = F.fix(d7); ok('Dec 7 known shape unchanged', JSON.stringify(x.rows) === JSON.stringify(d7.rows) && x.meta.shiftedRowsFixed === 0);
const raw = F.fix(require('/workspace/ops-center-build/dryrun/2026-12-07/fleetos.json')); ok('Dec 7 raw two-pane file still pairs to 53', raw.rows.length === 53 && raw.meta.shiftedRowsFixed === 0);
console.log(`RESULT: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
