/* Builds anonymized UI fixtures from the real Dec 11 2026 DII5 compile (routes, stops, TBAs are real; driver names and phone last-4 are FAKE).
   Simulates the 11:00 AM state: stops are marked not done, except CX398 (hub stops already done) so the "Already done in Cortex" tag shows.
   node test/make-fixtures.js  (needs runs/2026-12-11/reminders-DII5.json; the fixtures are committed so the UI test does not) */
'use strict';
const fs = require('fs'), path = require('path');
const src = JSON.parse(fs.readFileSync(path.join(__dirname, '../runs/2026-12-11/reminders-DII5.json'), 'utf8'));
const s = JSON.parse(JSON.stringify(src));
s.entries.forEach((e, i) => {
  delete e.tid; e.driver = 'Example Driver ' + String.fromCharCode(65 + i); e.last4 = String(1000 + i * 37).slice(-4);
  e.reasons.forEach(r => { r.done = e.route === 'CX398'; });
  e.open = e.reasons.filter(r => !r.done).length;
});
s.entries.find(e => e.route === 'CX304').last4 = '';           // a driver with no personal phone on file
s.notes = [];
fs.writeFileSync(path.join(__dirname, 'fixtures/snap-DII5.json'), JSON.stringify(s));
const d4 = { v: 1, station: 'DII4', date: '2026-12-11', compiledAt: 0, status: 'ok', mode: 'practice',
  sources: { cortex: { routes: 25 }, cdf: { source: 'TEST ONLY', status: 'ok', posts: 1, latestPostAt: 0, checkedAt: 0 }, phones: { onFile: 2, needed: 2 } },
  entries: [
    { route: 'CX170', driver: 'Example Driver F', last4: '0161', reasons: [{ kind: 'hub', stop: 3, pkgs: 11, pe: null, done: false }, { kind: 'pickup', stop: 96, count: 1, sub: 'counter', pe: null, done: false }], open: 2 },
    { route: 'CX180', driver: 'Example Driver G', last4: '0134', reasons: [{ kind: 'cdf', stop: 41, tbas: ['TBA337447147012'], more: 0, pe: null, done: false }], open: 1 }],
  unmatchedCdf: [], notes: [] };
fs.writeFileSync(path.join(__dirname, 'fixtures/snap-DII4.json'), JSON.stringify(d4));
console.log('fixtures: DII5 ' + s.entries.length + ' drivers, DII4 ' + d4.entries.length);
