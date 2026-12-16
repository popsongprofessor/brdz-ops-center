#!/usr/bin/env node
/* Late results of the on-road capture (Dec 14 2026, slow Cortex). No Cortex, no sheet writes.
   When the routine stopped waiting before its background capture finished, the capture's finisher stages the result in
   runs/<ET date>/bg/<runId>.late.json and releases the run lock. The manual-refresh watcher (onroad-request-check.js) then prints
   "RESULT: LATE-POST ..." with the exact steps. Rules: post only if the capture finished before the next scheduled run (:15/:45 ET)
   and no newer run has started since; otherwise discard (captures deleted, nothing written).
     node pipeline/onroad-late.js check          print the steps for a due late result (marks it 'posting'); exit 0 = steps printed, 2 = nothing
     node pipeline/onroad-late.js done <runId>   after the steps: mark it posted and delete its capture files
     node pipeline/onroad-late.js status         list today's late results */
'use strict';
const L = require('./onroad-lib.js'), SL = require('./onroad-slow.js');
function check(now, print) {
  now = now || L.nowMs(); print = print || console.log;
  const due = [];
  SL.lateRecords(now).sort((a, b) => a.finishedAt - b.finishedAt).forEach(rec => {
    const st = SL.lateStatus(rec, now);
    if (st === 'done' || st === 'wait') return;
    if (st.indexOf('discard:') === 0) {
      SL.setLate(rec, { status: 'discarded', why: st.slice(8), discardedAt: now }); SL.deleteCaptures(rec.stations.map(s => s.station));
      L.log(L.etDate(now), { event: 'late-discarded', runId: rec.runId, why: st.slice(8) }); print('LATE ' + rec.runId + ' discarded: ' + st.slice(8)); return;
    }
    due.push(rec);
  });
  // only the newest due result is worth posting; older ones are superseded by it
  const rec = due.pop();
  due.forEach(r => { SL.setLate(r, { status: 'discarded', why: 'superseded by ' + (rec && rec.runId), discardedAt: now }); });
  if (!rec) return null;
  SL.setLate(rec, { status: 'posting', postingAt: now });
  const ok = rec.stations.filter(s => s.result === 'captured' || s.result === 'partial'), bad = rec.stations.filter(s => s.result === 'failed');   // 'skipped' = left to the next run
  print('LATE RESULT ' + rec.runId + ': the scheduled run stopped waiting, then its background Cortex capture finished at ' + L.clockTxt(rec.finishedAt, 'America/New_York') + ' ET (before the next scheduled run at ' + L.clockTxt(rec.deadline, 'America/New_York') + ' ET). Post it now, in this order (same steps as the on-road routine, ONROAD-RUN.md steps 3-6a):');
  let n = 1;
  ok.forEach(s => { print('  ' + (n++) + '. ' + s.station + ': LRTS_LATE=' + rec.runId + ' pipeline/onroad-post.sh ' + s.station + '  -> run its write_range exactly (Snapshots); if REFUSED, run pipeline/onroad-post.sh ' + s.station + ' --fail "late capture refused" and write that instead. Then pipeline/onroad-verify.sh ' + s.station + ' and pipeline/onroad-requests.sh ' + s.station + ' (write any RequestStatus rows it prints).'); });
  bad.forEach(s => { print('  ' + (n++) + '. ' + s.station + ': pipeline/onroad-post.sh ' + s.station + ' --fail "' + String(s.reason || 'capture failed').replace(/"/g, '') + ' (background capture)"  -> run its write_range if it prints one.'); });
  if (ok.length) print('  ' + (n++) + '. pipeline/pace-check.sh  -> run its write_range lines, then pipeline/pace-check.sh --verify');
  print('  ' + (n++) + '. node pipeline/onroad-late.js done ' + rec.runId + '   (always, also after a refusal). No browser, no cleanup, no Discord in this step.');
  print('RESULT: LATE-POST  LRTS_ONLY=' + rec.stations.map(s => s.station).join(',') + ' LRTS_LATE=' + rec.runId);
  L.log(L.etDate(now), { event: 'late-post', runId: rec.runId, stations: rec.stations.map(s => s.station + ':' + s.result) });
  return rec;
}
module.exports = { check };
if (require.main === module) {
  const [cmd, a] = process.argv.slice(2), now = L.nowMs();
  if (cmd === 'check') process.exit(check(now) ? 0 : 2);
  else if (cmd === 'done' && a) {
    const rec = SL.lateRecords(now).find(r => r.runId === a); if (!rec) { console.log('no late result ' + a); process.exit(0); }
    SL.setLate(rec, { status: 'posted', postedAt: now }); const n = SL.deleteCaptures(rec.stations.map(s => s.station));
    L.log(L.etDate(now), { event: 'late-done', runId: a }); console.log('late result ' + a + ' done; deleted ' + n + ' capture file(s)');
  } else if (cmd === 'status') { SL.lateRecords(now).forEach(r => console.log(r.runId + ' ' + r.status + ' finished ' + new Date(r.finishedAt).toISOString() + ' ' + r.stations.map(s => s.station + ':' + s.result).join(',') + (r.why ? ' (' + r.why + ')' : ''))); }
  else { console.error('usage: onroad-late.js check | done <runId> | status'); process.exit(2); }
}
