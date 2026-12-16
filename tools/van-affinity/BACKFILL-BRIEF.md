# One-time 30-day Van Affinity backfill: brief for the browser agent + load commands

Approved by Clifford on Dec 11 2026 (t138u). Run once. After this, the daily 3 PM job only appends the newest day.

## Part 1: browser agent (computerUse), Cortex Fleet read-only

You are capturing each van's pre-trip inspection history for the last 30 days from Cortex Fleet. READ-ONLY.

Rules:
- Cortex is read-only. Never click Save, Assign, Unassign, Edit, Delete, Ground or any button that changes data. The capture script only makes same-origin GET requests.
- Never type, read, print or copy a password, API key, token or cookie. If a sign-in page, account picker or captcha appears, stop and report "Cortex sign-in needed".
- Do not open Squarespace, Slack or Discord. Do not send anything.
- Use the shared browser lock as described below. Do not use the browser without holding it.

Lock (done by the agent that launches you, or by you if you have a shell):
- Before opening Cortex: `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job van-affinity-backfill --wait-min 30` (run in the background and wait for `LOCK ACQUIRED` or `LOCK TIMEOUT`). On `LOCK TIMEOUT` do not use the browser; report that the slot was missed.
- The capture takes about 5 minutes; if you still hold the lock after 20 minutes, `... renew --job van-affinity-backfill`.
- After the file is saved, always: `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js release --job van-affinity-backfill`.
- Good time: outside 8:20–10:15 AM ET and away from DVIC (:00/:30, 10 AM–2:30 PM) and Late RTS (:15/:45, 12–11 PM) slots. For example early morning before 7:30 AM ET or late evening.

Steps:
1. Let D = today's date in America/New_York. Make sure `/workspace/van-affinity-design/site/runs/D/` exists.
2. Open `https://logistics.amazon.com/fleet-management?navMenuVariant=external` in the signed-in browser. Wait until the Fleet page has loaded.
3. Open DevTools → Console (F12 or Ctrl+Shift+J). If Chrome asks you to type "allow pasting", do that.
4. Paste the whole contents of `/workspace/van-affinity-design/site/pipeline/capture-fleet-backfill.console.js` into the Console and press Enter.
5. Wait. The console prints `VA fleet: inspections n/N ...`, one van about every 1.5 s, about 4–5 minutes for ~155 vans. Do not navigate away or close the tab.
6. If it prints `STOPPED: Cortex sign-in needed`, stop and report that. After sign-in, reopening the URL and pasting again resumes; finished vans are not fetched twice.
7. If it prints `unexpected vehicles payload`, report the printed keys and stop.
8. Success: the browser downloads `va-fleet-backfill.json` and the console's last line is `clean`. Move/copy the downloaded file (usually `/home/box/Downloads/va-fleet-backfill.json`, or with a suffix like ` (1)`; take the newest) to:
   `/workspace/van-affinity-design/site/runs/<D>/va-fleet-backfill.json`
9. Success check on the box:
   ```
   cd /workspace/van-affinity-design/site
   node -e "const c=require('./runs/'+process.argv[1]+'/va-fleet-backfill.json');const v=c.vehicles;const pm=v.filter(x=>x.pageMeta);console.log('mode',c.mode,'vans',v.length,'pretrips',v.reduce((s,x)=>s+(x.inspections||[]).length,0),'errors',JSON.stringify(c.meta.errors));console.log('fields',JSON.stringify(c.meta.vehicleFieldsSeen));console.log('vans with pageMeta',pm.length);console.log('pageMeta examples',JSON.stringify(pm.slice(0,3).map(x=>x.pageMeta)));const pager=pm.filter(x=>{const m=x.pageMeta||{};return m.nextPageToken||m.nextToken||m.next||(m.totalCount&&+m.totalCount>+x.inspectionRows)||(m.total&&+m.total>+x.inspectionRows)});console.log('possibly paged',pager.length);const old=v.filter(x=>(x.inspections||[]).length).map(x=>Math.min(...x.inspections.map(i=>+i.startDate)));console.log('oldest pretrip',old.length?new Date(Math.min(...old)).toISOString():'none')" D
   ```
   Pass if: mode is `backfill`, vans > 0, `vehicleFieldsSeen` includes `serviceType` and `operationalStatus`, errors is empty or only names a few vans, and `possibly paged` is 0.
   If `pageMeta` shows more rows or a next-page token than were returned, the 30-day window is paged: STOP and report it. Do not loop through pages.
   Also report if the oldest pre-trip is much newer than 30 days ago.
10. Stopping point: once the file is saved and checked, stop. Do not load the sheet. Release the lock. Report the saved path, the console's last line, and the check output (counts only, no driver names).

## Part 2: load the captured file into the sheet (no browser; connector writes)

Sheet **BRDZ Van Affinity Data** `1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0`. It must be link-shared Viewer before the page can read it (not done yet).
Run from `/workspace/van-affinity-design/site`, D = capture date.

1. Connector reads (user-Google-sheets read_range), saved to `runs/D/`:
   - DII5 sign-out `TODAY` (spreadsheet 1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0) → `so-DII5.read.json`
   - DII4 sign-out `TODAY` (spreadsheet 1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk) → `so-DII4.read.json`
   - Scorecard `Drivers` (spreadsheet 1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc) → `drivers.read.json`
   - VanHistory tab → `vanhistory.read.json` (header only if the backfill has not run)
2. Fleet rows, using the capture's vehicle list for Cortex status and type:
   ```
   node pipeline/build-fleet.js --station DII5 --signout runs/D/so-DII5.read.json --cortex runs/D/va-fleet-backfill.json --out runs/D/fleet-DII5.csv
   node pipeline/build-fleet.js --station DII4 --signout runs/D/so-DII4.read.json --cortex runs/D/va-fleet-backfill.json --out runs/D/fleet-DII4.csv
   ```
   (If the morning Fleet already exists and is newer, skip rewriting Fleet.)
3. Backfill rows (Late RTS snapshots in /workspace/lrts-audit help match names to transporter IDs, if that folder exists):
   ```
   node pipeline/build-backfill.js --capture runs/D/va-fleet-backfill.json --fleet runs/D/fleet-DII5.csv,runs/D/fleet-DII4.csv --drivers runs/D/drivers.read.json --snaps /workspace/lrts-audit --today D --out runs/D/backfill.csv
   ```
   Note the stderr line: rows, days, % with transporter ID, unmatched names.
4. Merge (dedupes; drops rows older than 35 days):
   ```
   node pipeline/merge-history.js --existing runs/D/vanhistory.read.json --add runs/D/backfill.csv --today D --out runs/D/VanHistory.csv
   ```
5. Write with the Sheets connector, parseInput false (RAW):
   - Fleet: clear_range sheet `Fleet` A2:N, write_range `Fleet` A1 = header + both stations' rows.
   - VanHistory: clear_range sheet `VanHistory` A2:K, write_range `VanHistory` A1 = full `VanHistory.csv` as an array of arrays.
   - Status: one row per station with backfill_done TRUE, history_from/history_to/history_rows/history_days filled from the written rows.
6. Verify by reading the tabs back. Then delete the local files holding driver names (`backfill.csv`, `drivers.read.json`, the capture) within 2 days, as the efficiency pipeline does.
