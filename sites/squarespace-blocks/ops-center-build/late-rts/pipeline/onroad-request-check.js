#!/usr/bin/env node
/* Manual Refresh watcher (Dec 11 2026). Run by the "Late RTS manual refresh watcher" routine every 5 minutes. No browser, no Cortex.
   node pipeline/onroad-request-check.js
   Reads (gviz, read-only) the Requests sheet (Form responses from the page's Refresh button), RequestStatus and Snapshots.
   For each station's live Refresh requests that are still open (today, not done/failed/expired/merged/rejected):
     - older than REFRESH_EXPIRE_MIN (45) and never answered                      -> "expired"
     - the published live snapshot was captured at/after the request             -> "done"     (already answered)
     - status "running" for more than 20 min with no newer capture                -> "failed"   (the manual run did not finish)
     - station outside its on-road window (or a no-route day)                    -> "rejected"
     - a capture finished less than 10 min (L.MANUAL_MIN_GAP_MIN) before the request -> "rejected" ("updated N min before the request")
     - an on-road run holds the lock (it answers the request in its step 6)      -> left as is
     - the next scheduled run (:15 / :45 ET) starts within 5 min                 -> left as is (that run answers it)
     - otherwise                                                                  -> "running" and the station is printed to RUN
   Prints a write_range for the RequestStatus rows to append (append only), then one of:
     RESULT: RUN  LRTS_ONLY=DII5[,DII4] LRTS_MANUAL=1 LRTS_MODE=live    exit 0 -> run the on-road steps for those stations (ONROAD-RUN.md "Manual Update run")
     RESULT: RUN-PRE  LRTS_ONLY=DII5[,DII4] LRTS_MODE=pre LRTS_MANUAL=1 exit 0 -> run the PRE-LOADOUT rebuild for those stations (ONROAD-RUN.md "Pre-loadout Update run")
     (both lines can print in one check: do the RUN-PRE stations first, then the RUN stations)
     RESULT: NOTHING TO RUN (...)                         exit 2
   Pre-loadout Update requests (Dec 13 2026, mode=pre, from the page's Update button in the pre-loadout view):
     - older than 45 min and never answered -> "expired"; the published pre snapshot was captured at/after the request -> "done"
     - "running" for more than 30 min with no newer pre capture -> "failed"
     - outside 7:30 AM to 2:00 PM station time (L.PRE_WINDOW) or a no-route day -> "rejected"; no pre row today yet -> "rejected" (first map is built from 8:35)
     - the pre row was captured less than 10 min before the request -> "rejected"
     - the shared browser lock (runs/LOCK.json) is held by anyone -> left as is (the next check, 5 min later, tries again)
     - otherwise -> "running" and the station is printed in RUN-PRE
   Env for tests: LRTS_FAKE_NOW, LRTS_TEST_DIR, LRTS_RUNS (same as the rest of the kit). */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./onroad-lib.js'), S = L.S;
const RUNNING_FAIL_MIN = 20, PRE_RUNNING_FAIL_MIN = 30, SCHEDULE_MM = [15, 45], SCHEDULE_ET = [12 * 60 + 15, 23 * 60 + 45], DEFER_TO_SCHEDULED_MIN = 5;
(async () => {
  const now = L.nowMs(), iso = new Date(now).toISOString();
  const [req, stat, snap] = await Promise.all([L.fetchTab(L.REQ_SHEET_ID, 'Requests'), L.fetchTab(L.SHEET_ID, 'RequestStatus'), L.fetchTab(L.SHEET_ID, 'Snapshots')]);
  if (!stat.length || stat[0][0] !== 'request_id') { console.log('Could not read RequestStatus header; not doing anything.'); process.exit(1); }
  if (!snap.length || snap[0][0] !== 'station') { console.log('Could not read Snapshots header; not doing anything.'); process.exit(1); }
  const lastStat = {}; S.objects(stat).forEach(r => { if (r.request_id) lastStat[r.request_id] = r; });
  const lock = L.readLock(), lockOnroad = lock && L.lockFresh(lock, now) && lock.kind !== 'discord';
  const etMin = L.parts(now, 'America/New_York').min;
  const nextSched = SCHEDULE_MM.map(m => { let t = Math.floor(etMin / 60) * 60 + m; if (t < etMin) t += 60; return t; }).sort((a, b) => a - b)[0];
  const schedSoon = nextSched >= SCHEDULE_ET[0] && nextSched <= SCHEDULE_ET[1] && nextSched - etMin <= DEFER_TO_SCHEDULED_MIN;
  const hm = t => (Math.floor(t / 60) % 12 || 12) + ':' + String(t % 60).padStart(2, '0') + (t >= 720 ? ' PM' : ' AM');
  const out = [], run = [], runPre = [], lines = [];
  L.ST_LIST.forEach(st => {
    const tz = L.TZ[st], today = L.parts(now, tz).date, w = L.windowStatus(st, now);
    // ---- pre-loadout Update requests (Dec 13 2026) ----
    const openPre = L.preRequests(req, stat, st, now).filter(q => q.date === today);
    if (openPre.length) {
      const pw = L.preWindowStatus(st, now), preRow = snap.slice(1).filter(r => r[0] === st && r[1] === today && r[2] === 'pre').pop();
      const pPulled = preRow ? Date.parse(String(preRow[3] || '')) : NaN, lockAny = lock && L.lockFresh(lock, now);
      const markP = (q, status, detail) => out.push([q.id, 'refresh', st, q.date, status, iso, detail]);
      const preIds = [];
      openPre.forEach(q => {
        const cur = lastStat[q.id] && String(lastStat[q.id].status), curAt = lastStat[q.id] ? Date.parse(lastStat[q.id].status_at_iso) : NaN;
        if (q.expired) return markP(q, 'expired', 'not answered within ' + L.REFRESH_EXPIRE_MIN + ' min');
        if (isFinite(pPulled) && pPulled >= q.ms) return markP(q, 'done', 'answered by the pre-loadout update captured ' + L.clockTxt(pPulled, tz));
        if (cur === 'running') {
          if (isFinite(curAt) && now - curAt > PRE_RUNNING_FAIL_MIN * 60000) return markP(q, 'failed', 'the pre-loadout Update started ' + L.clockTxt(curAt, tz) + ' did not publish a new snapshot');
          lines.push(st + ': pre ' + q.id + ' is already running; leaving it'); return;
        }
        if (!pw.inWindow) return markP(q, 'rejected', pw.noRoute ? 'no-route day (' + pw.noRoute + ')' : 'outside pre-loadout Update hours (' + pw.windowTxt + ')');
        if (!preRow) return markP(q, 'rejected', 'no pre-loadout map yet today (it is built from 8:35 AM)');
        if (isFinite(pPulled) && q.ms - pPulled < L.MANUAL_MIN_GAP_MIN * 60000) return markP(q, 'rejected', 'updated ' + Math.max(0, Math.round((q.ms - pPulled) / 60000)) + ' min before the request (capture ' + L.clockTxt(pPulled, tz) + '); Update is allowed from ' + L.clockTxt(pPulled + L.MANUAL_MIN_GAP_MIN * 60000, tz));
        if (lockAny) { lines.push(st + ': pre ' + q.id + ' waits for the browser lock (' + lock.runId + (lock.job ? ', ' + lock.job : '') + ')'); return; }
        preIds.push(q.id);
      });
      if (preIds.length) { runPre.push(st); preIds.forEach(id => out.push([id, 'refresh', st, today, 'running', iso, 'pre-loadout Update: pulling Cortex now'])); }
    }
    const open = L.liveRequests(req, stat, st, now).filter(q => q.date === today);
    if (!open.length) return;
    const liveRow = snap.slice(1).filter(r => r[0] === st && r[1] === today && r[2] === 'live').pop();
    const pulled = liveRow ? Date.parse(String(liveRow[3] || '')) : NaN;
    const mark = (q, status, detail) => out.push([q.id, 'refresh', st, q.date, status, iso, detail]);
    const runIds = [];
    open.forEach(q => {
      const cur = lastStat[q.id] && String(lastStat[q.id].status), curAt = lastStat[q.id] ? Date.parse(lastStat[q.id].status_at_iso) : NaN;
      if (q.expired) return mark(q, 'expired', 'not answered within ' + L.REFRESH_EXPIRE_MIN + ' min');
      if (isFinite(pulled) && pulled >= q.ms) return mark(q, 'done', 'answered by the update captured ' + L.clockTxt(pulled, tz));
      if (cur === 'running') {
        if (isFinite(curAt) && now - curAt > RUNNING_FAIL_MIN * 60000) return mark(q, 'failed', 'the manual Refresh started ' + L.clockTxt(curAt, tz) + ' did not publish a new snapshot');
        lines.push(`${st}: ${q.id} is already running (started ${isFinite(curAt) ? L.clockTxt(curAt, tz) : '?'}); leaving it`); return;
      }
      if (!w.inWindow) return mark(q, 'rejected', w.noRoute ? 'no-route day (' + w.noRoute + ')' : 'outside on-road hours (' + w.windowTxt + ')');
      if (isFinite(pulled) && q.ms - pulled < L.MANUAL_MIN_GAP_MIN * 60000) {
        const mins = Math.max(0, Math.round((q.ms - pulled) / 60000));
        return mark(q, 'rejected', 'updated ' + mins + ' min before the request (capture ' + L.clockTxt(pulled, tz) + '); Refresh is allowed from ' + L.clockTxt(pulled + L.MANUAL_MIN_GAP_MIN * 60000, tz));
      }
      if (lockOnroad) { lines.push(`${st}: ${q.id} left for the on-road run in progress (${lock.runId}${lock.manual ? ', manual' : ''})`); return; }
      if (schedSoon) { lines.push(`${st}: ${q.id} left for the scheduled run at ${hm(nextSched)} ET`); return; }
      runIds.push(q.id);
    });
    if (runIds.length) { run.push(st); runIds.forEach(id => out.push([id, 'refresh', st, today, 'running', iso, 'manual Refresh: pulling Cortex now'])); }
  });
  lines.forEach(l => console.log(l));
  if (out.length) {
    const work = path.join(L.runDir(L.etDate(now)), 'work'); fs.mkdirSync(work, { recursive: true });
    const vals = path.join(work, 'request-check-values.json'); fs.writeFileSync(vals, JSON.stringify(out));
    console.log(`MARK ${out.length} request(s): ${out.map(o => o[2] + ' ' + o[0] + '=' + o[4]).join(', ')}`);
    console.log(`write_range  : namespace user-Google-sheets, spreadsheetId ${L.SHEET_ID}, sheet "RequestStatus", cells "A${stat.length + 1}", values "$file:${vals}", parseInput false`);
    console.log('(append only: never edit existing RequestStatus rows)');
  }
  L.log(L.etDate(now), { event: 'request-check', marked: out.length, run, runPre });
  // Dec 14 2026 (slow Cortex): a scheduled run's capture that finished in the background after the run stopped waiting
  let late = null; try { late = require('./onroad-late.js').check(now); } catch (e) { console.log('late check failed: ' + e.message); }
  if (runPre.length) console.log(`RESULT: RUN-PRE  LRTS_ONLY=${runPre.join(',')} LRTS_MODE=pre LRTS_MANUAL=1`);
  if (run.length) { console.log(`RESULT: RUN  LRTS_ONLY=${run.join(',')} LRTS_MANUAL=1 LRTS_MODE=live`); }
  if (run.length || runPre.length || late) process.exit(0);
  console.log('RESULT: NOTHING TO RUN' + (lines.length ? ' (see above)' : out.length ? ' (only status rows to write)' : ' (no open Update requests)')); process.exit(2);
})().catch(e => { console.error('request-check failed: ' + e.message); process.exit(1); });
