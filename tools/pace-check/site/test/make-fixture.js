/* Builds a history-shaped record (what history/<ET date>/DII5-HHMM.json.gz holds) from the REAL Dec 8 DII5 Late RTS capture, plus the sign-out
   stand-up list recovered from the Dec 8 snapshots (clockIn where clockInSrc = "standup"). Nothing invented. */
'use strict';
const fs = require('fs'), path = require('path');
const LR = require('/workspace/ops-center-build/late-rts/pipeline/late-rts-core.js');
const cap = JSON.parse(fs.readFileSync('/workspace/stale-1081-lrts-DII5-live.json', 'utf8'));
const clock = ms => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
const byName = {};
['pre', 'live'].forEach(m => JSON.parse(fs.readFileSync('/workspace/lrts-audit/snap-DII5-2026-12-08-' + m + '.json', 'utf8')).routes.forEach(r => {
  if (r.clockInSrc !== 'standup' || !r.clockIn || (r.transporterIds || []).length !== 1) return;
  const t = clock(r.clockIn); if (byName[r.driver] && byName[r.driver] !== t) byName[r.driver] = null; else if (!(r.driver in byName)) byName[r.driver] = t;
}));
const standups = Object.keys(byName).filter(n => byName[n]).map(n => ({ name: n, standup: byName[n], wave: null }));
const rec = { v: 1, meta: { station: 'DII5', etDate: '2026-12-08', stationDate: '2026-12-08', capturedAt: cap.captureMeta.downloadedAt, builtAt: cap.captureMeta.downloadedAt, runId: 'dec8-replay', manual: false },
  summary: null, routes: [], capture: { routes: cap.routes, drivers: cap.drivers, details: cap.details, positions: cap.positions || {}, captureMeta: cap.captureMeta } };
fs.writeFileSync(path.join(__dirname, 'fixtures/DII5-dec8-history.json'), JSON.stringify(rec));
fs.writeFileSync(path.join(__dirname, 'fixtures/DII5-dec8-standups.json'), JSON.stringify(standups));
console.log('standups', standups.length, 'routes', cap.routes.length, 'details', Object.keys(cap.details).length);
