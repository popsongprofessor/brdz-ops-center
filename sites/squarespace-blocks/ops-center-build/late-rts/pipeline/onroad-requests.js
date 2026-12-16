#!/usr/bin/env node
/* After the live row is VERIFIED: work out the RequestStatus rows to append on the data sheet (never touches the Requests sheet).
   node pipeline/onroad-requests.js DII5|DII4
   - a live Refresh request made at or before the capture ended is satisfied by this run -> status "done"
   - an unexpired request made after the capture ended is left for the next run (it is not marked)
   - a live request older than L.REFRESH_EXPIRE_MIN (45 min since Dec 11 2026; was 20) that nobody answered -> "expired"
   Prints the write_range call (next free RequestStatus row + values file), or "no requests to mark". Exit 0 either way. */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./onroad-lib.js'), S = L.S;
const st = process.argv[2];
(async () => {
  if (!L.TZ[st]) { console.error('usage: onroad-requests.js DII5|DII4'); process.exit(2); }
  const now = L.nowMs(), tz = L.TZ[st], today = L.parts(now, tz).date, work = path.join(L.runDir(today), 'work'); fs.mkdirSync(work, { recursive: true });
  const capFile = path.join(work, st + '-capture-time.txt'); if (!fs.existsSync(capFile)) { console.log('no capture time recorded for ' + st + ' (post step not run); nothing to mark.'); return; }
  const capEnd = +fs.readFileSync(capFile, 'utf8');
  const [req, stat] = await Promise.all([L.fetchTab(L.REQ_SHEET_ID, 'Requests'), L.fetchTab(L.SHEET_ID, 'RequestStatus')]);
  if (!stat.length || stat[0][0] !== 'request_id') { console.log('Could not read RequestStatus header; not marking anything.'); process.exit(1); }
  const iso = new Date(now).toISOString(), out = [], left = [];
  L.liveRequests(req, stat, st, now).forEach(q => {
    if (q.expired) out.push([q.id, 'refresh', st, q.date, 'expired', iso, 'not answered within ' + L.REFRESH_EXPIRE_MIN + ' min']);
    else if (q.ms <= capEnd) out.push([q.id, 'refresh', st, q.date, 'done', iso, 'satisfied by the ' + (process.env.LRTS_MANUAL === '1' ? 'manual Refresh' : 'scheduled on-road update') + ' captured ' + L.clockTxt(capEnd, tz)]);
    else left.push(q.id);
  });
  if (left.length) console.log(`${left.length} request(s) arrived after this capture; left for the next run: ${left.join(', ')}`);
  if (!out.length) { console.log('no requests to mark for ' + st + '.'); return; }
  const rowNo = stat.length + 1, vals = path.join(work, st + '-requeststatus-values.json'); fs.writeFileSync(vals, JSON.stringify(out));
  console.log(`MARK ${out.length} request(s) for ${st}: ${out.map(o => o[0] + '=' + o[4]).join(', ')}`);
  console.log(`write_range  : namespace user-Google-sheets, spreadsheetId ${L.SHEET_ID}, sheet "RequestStatus", cells "A${rowNo}", values "$file:${vals}", parseInput false`);
  console.log('(append only: never edit existing RequestStatus rows; the page uses the last row per request_id)');
  L.log(today, { event: 'requests', station: st, marked: out.length });
})().catch(e => { console.error('requests failed: ' + e.message); process.exit(1); });
