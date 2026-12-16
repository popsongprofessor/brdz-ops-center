#!/usr/bin/env node
/* Reminder compile, step 3: merge the Cortex capture + today's CDF rows + phone last-4 into the published list.
     node pipeline/compile.js DII5|DII4 [--day YYYY-MM-DD]
   Reads runs/<date>/capture-<ST>.json, runs/<date>/cdf-<ST>.json, and the private phones file (only last 4 digits leave it).
   Writes runs/<date>/reminders-<ST>.json (local, keeps transporter ids for the sender) and runs/<date>/reminders-<ST>-row.json
   (the packed Reminders row, WITHOUT transporter ids or phones). Then prints the one write_range to make. */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js'), C = L.C;
const a = process.argv.slice(2), st = a[0];
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
if (!C.STATIONS[st]) { console.error('usage: compile.js DII5|DII4'); process.exit(2); }
(async () => {
  const S = L.settings(), day = opt('day', L.today(st)), dir = L.runDir(day);
  const capture = L.readJson(path.join(dir, 'capture-' + st + '.json'), null);
  if (!capture) { console.error('NO CAPTURE for ' + st + ' ' + day + ': run pipeline/capture-reminders.js ' + st + ' first'); process.exit(3); }
  const cdf = L.readJson(path.join(dir, 'cdf-' + st + '.json'), null);
  const phFile = path.join(L.PRIVATE, 'phones-' + st + '-' + day + '.json'), phOk = fs.existsSync(phFile), ph = L.readJson(phFile, { byTid: {} });
  const last4 = {}; Object.keys(ph.byTid || {}).forEach(t => last4[t] = C.last4(ph.byTid[t]));
  const snap = C.compile({ station: st, date: day, now: Date.now(), capture, cdf: cdf || { rows: [], posts: 0 }, cdfSource: cdf && cdf.source, cdfCheckedAt: cdf && cdf.checkedAt, phones: last4,
    settings: { mode: S.mode, includeStore: S.includeStore, wording: S.wording } });
  if (capture.missing && capture.missing.length) snap.notes.unshift('Cortex details missing for ' + capture.missing.length + ' route(s): ' + capture.missing.join(', ') + '.');
  if (!phOk && snap.entries.length) snap.notes.unshift('Personal phones were not read from Cortex Associates; nobody can be texted until the next compile.');
  fs.writeFileSync(path.join(dir, 'reminders-' + st + '.json'), JSON.stringify(snap));
  const pub = JSON.parse(JSON.stringify(snap)); pub.entries.forEach(e => { delete e.tid; });
  const row = L.packRow(pub), rowFile = path.join(dir, 'reminders-' + st + '-row.json'); fs.writeFileSync(rowFile, JSON.stringify([row]));
  let rows = null; try { rows = await L.fetchTab(S.dataSheetId, 'Reminders'); } catch (e) { console.error('could not read the Reminders tab: ' + e.message); }
  if (!rows || !rows.length || rows[0][0] !== 'station') { console.log('REMINDERS TAB MISSING: create tab "Reminders" in ' + S.dataSheetId + ' with header ' + L.REM_HEAD.join(',') + ' then run compile again.'); process.exit(4); }
  let at = rows.findIndex((r, i) => i > 0 && r[0] === st && r[1] === day); at = at > 0 ? at + 1 : rows.length + 1;
  const kinds = k => snap.entries.reduce((n, e) => n + e.reasons.filter(r => r.kind === k).length, 0);
  console.log('COMPILED ' + st + ' ' + day + ': ' + snap.entries.length + ' driver(s) to remind (' + kinds('pickup') + ' pickups, ' + kinds('hub') + ' first-leg/hub, ' + kinds('cdf') + ' high-risk CDF), personal phone on file for ' + snap.sources.phones.onFile + '; CDF: ' + snap.sources.cdf.status + (snap.unmatchedCdf.length ? '; unmatched CDF: ' + snap.unmatchedCdf.map(u => u.route).join(',') : '') + '; texting mode ' + snap.mode);
  console.log('write_range  : namespace user-Google-sheets, spreadsheetId ' + S.dataSheetId + ', sheet "Reminders", cells "A' + at + '", values "$file:' + rowFile + '", parseInput false   (one row; overwrites today\'s ' + st + ' row if it exists)');
  L.log(day, { event: 'compile', station: st, entries: snap.entries.length, row: at });
})().catch(e => { console.error('compile failed: ' + e.message); process.exit(1); });
