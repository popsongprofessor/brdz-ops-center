#!/usr/bin/env node
/* After write_range: read Snapshots back (gviz, read-only), check the live row, and run the page's own selection code on it.
   node pipeline/onroad-verify.js DII5|DII4   Exit 0 = verified, 4 = problem. */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./onroad-lib.js'), S = L.S;
const st = process.argv[2];
(async () => {
  if (!L.TZ[st]) { console.error('usage: onroad-verify.js DII5|DII4'); process.exit(2); }
  const now = L.nowMs(), tz = L.TZ[st], today = L.parts(now, tz).date, work = path.join(L.runDir(today), 'work');
  const [snap, req, stat] = await Promise.all([L.fetchTab(L.SHEET_ID, 'Snapshots'), L.fetchTab(L.REQ_SHEET_ID, 'Requests').catch(() => []), L.fetchTab(L.SHEET_ID, 'RequestStatus').catch(() => [])]);
  const bad = m => { console.log('VERIFY FAILED: ' + m); L.log(today, { event: 'verify-failed', station: st, reason: m }); process.exit(4); };
  // the page's own selection code, taken from the live-block file so the check cannot drift from the page
  const src = fs.readFileSync(path.join(L.ROOT, process.env.LRTS_PAGE || 'late-rts-codeblock.html'), 'utf8');
  const a = src.indexOf('    function dayIn('), b = src.indexOf('    function newId(');
  if (a < 0 || b < 0) bad('could not find the page selection code');
  const STATIONS = { DII5: { tz: L.TZ.DII5, zone: 'ET' }, DII4: { tz: L.TZ.DII4, zone: 'CT' } }, REFRESH_EXPIRE_MIN = L.REFRESH_EXPIRE_MIN;
  const realNow = Date.now; if (process.env.LRTS_FAKE_NOW) Date.now = () => now;      // the page code reads Date.now()
  let r; try { const pageFns = new Function('STATIONS', 'REFRESH_EXPIRE_MIN', src.slice(a, b).replace(/^\s*(var|let) /gm, 'var ') + '\nreturn latestFromTabs;')(STATIONS, REFRESH_EXPIRE_MIN); r = pageFns(snap, req, stat, st); } finally { Date.now = realNow; }
  if (!r.live) bad('the page finds no live snapshot for ' + st + ' ' + r.date);
  if (r.live.status !== 'ok') bad('live snapshot status is ' + r.live.status);
  if (r.live.mode !== 'live' || r.live.date !== today) bad('live snapshot mode/date wrong: ' + r.live.mode + ' ' + r.live.date);
  const auto = (r.live && r.live.status === 'ok') ? 'live' : 'pre';
  const before = fs.existsSync(path.join(work, st + '-snapshots-before.json')) ? JSON.parse(fs.readFileSync(path.join(work, st + '-snapshots-before.json'), 'utf8')) : null;
  let preOk = 'not compared (no before file)';
  if (before) {
    const changed = []; snap.forEach((row, i) => { if (i > 0 && row[2] === 'pre') { const o = before[i]; if (!o || JSON.stringify(o) !== JSON.stringify(row)) changed.push(i + 1); } });
    if (changed.length) bad('pre row(s) changed: ' + changed.join(', ')); preOk = 'pre rows unchanged';
  }
  const capFile = path.join(work, st + '-capture-time.txt');
  if (fs.existsSync(capFile) && Math.abs(+fs.readFileSync(capFile, 'utf8') - r.live.pulledAt) > 1000) bad('pulledAt does not match the capture time');
  console.log(`VERIFIED ${st}: live row ok, ${r.live.routes.length} routes, High ${r.live.routes.filter(x => x.risk === 'high').length} / Watch ${r.live.routes.filter(x => x.risk === 'watch').length}, captured ${L.clockTxt(r.live.pulledAt, tz)} ${STATIONS[st].zone}, page auto-selects "${auto}", ${preOk}. Verified at ${L.clockTxt(now, 'America/New_York')} ET.`);
  L.log(today, { event: 'verified', station: st, pulledAt: new Date(r.live.pulledAt).toISOString() });
})().catch(e => { console.error('verify failed: ' + e.message); process.exit(1); });
