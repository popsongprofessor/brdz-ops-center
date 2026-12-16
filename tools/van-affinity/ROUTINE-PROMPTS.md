# Van Affinity routine prompts (NOT created yet; drafts for Lucy to create once link sharing is done)

Sheet: **BRDZ Van Affinity Data** `1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0` (Fleet, VanHistory, Status).
Working folder: `/workspace/van-affinity-design/site` (scripts in `pipeline/`). Run files go in `runs/<YYYY-MM-DD>/`.

## Recommended schedules
| Routine | Cron (America/Detroit) | Why |
| --- | --- | --- |
| (a) Van Affinity morning Fleet + status | `45 7 * * *` (7:45 AM ET) | Browser is normally free before the 8:20 Morning Count, 8:40 EDV map and 9:20 DII4 Morning Count. Expected 6–10 min, so Fleet is written by about 8:00. The run ends there (no waiting for a second pass; Dec 13 2026). If the 7:45 browser slot is lost, the run retries the capture when the lock frees, and gives up at 9:10. Fresher data later in the morning comes from the Refresh button / scheduled Refresh requests. |
| (b) Van Affinity daily history append | `5 15 * * *` (3:05 PM ET) | After the last DVIC check of the day (DVIC runs at :00/:30 from 10 AM to 2:30 PM ET). No browser. Expected 2–4 min. |

Browser routines already on the shared lock: Morning Count + pre-loadout 8:20 (DII5) and 9:20 (DII4), EDV maps 8:40 (DII5) and 9:40 (DII4),
efficiency posts 9:44 and 11:44, DVIC at :00/:30 10–14, Late RTS on-road at :15/:45 12–23.
All browser work takes the shared lock: `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js`.

---

## (a) Morning: rebuild Fleet + grounded/status capture, ready by about 8:00 AM ET (Refresh requests keep it current after that)

Saved prompt:

```
Van Affinity morning Fleet rebuild (both stations). Goal: the Fleet tab of "BRDZ Van Affinity Data" is rebuilt with today's van list and today's Cortex grounded status, finished by about 8:00 AM ET, because dispatch decides vans around 9:00 AM (the page's Refresh button and the scheduled Refresh requests keep it current after that). This replaces any grounded check in the 10:00 DVIC run; do not change the DVIC routine.

Work in /workspace/van-affinity-design/site. Let D = today's date in America/New_York (YYYY-MM-DD). mkdir -p runs/$D.
Sheet ids: Van Affinity Data 1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0 (tabs Fleet, VanHistory, Status). Sign-out sheets, TODAY tab: DII5 1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0, DII4 1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk.

HARD RULES: Cortex is read-only (never click Save, Submit, Assign, Unassign, Edit, Delete or Ground). Never print, copy or edit secrets, API keys, tokens or passwords; never type a password. Never open or edit the live Squarespace site. Never post or send anything in Slack, Discord or texts. Never invent numbers. Driver-to-route assignments come from Cortex, never the sign-out sheet: the sign-out sheet is used here only for vans (name, VIN last 4, size, OPERATIONAL STATUS such as Down / Last Resort / on loan). If a Cortex sign-in page, account picker or captcha appears, stop the browser step, release the lock, and report it.

1. No-route day check: if today is Jul 4, Thanksgiving, Christmas, Dec 26 or New Year's Day, end quietly.

2. Read the current Fleet tab (connector user-Google-sheets read_range, spreadsheetId 1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0, sheet "Fleet") and save the result as runs/$D/fleet-prev.read.json.

3. Browser step: Cortex Fleet grounded/status capture (computerUse).
   a. Take the shared browser lock: run `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job van-affinity-morning --wait-min 30` in the background (Shell block_until_ms 0), then wait for "LOCK ACQUIRED" or "LOCK TIMEOUT". On LOCK TIMEOUT do not use the browser; go to step 5 with no Cortex capture.
   b. Give ONE computerUse subagent this task: "Read-only. In the signed-in browser open https://logistics.amazon.com/fleet-management?navMenuVariant=external and wait for the page to load. Open DevTools Console, paste the full contents of /workspace/van-affinity-design/site/pipeline/capture-fleet-status.console.js and press Enter. It makes one GET and takes a few seconds. Success = the browser downloads va-fleet-status.json and the console's last line is 'clean'. Save/copy the downloaded file to /workspace/van-affinity-design/site/runs/<D>/va-fleet-status.json (if the name has a suffix like ' (1)', use the newest one). Do not click anything on the Cortex page. If a sign-in page appears, stop and report 'Cortex sign-in needed'. If the console says 'unexpected vehicles payload', report the printed keys. Report the final console line and the saved path." Replace <D> with the date.
   c. Release the lock: `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js release --job van-affinity-morning`. Always, even after a failure.
   d. Check the file: `node -e "const c=require('./runs/'+process.argv[1]+'/va-fleet-status.json');console.log(c.mode, c.vehicles.length, JSON.stringify(c.meta.errors), (c.meta.vehicleFieldsSeen||[]).includes('operationalStatus'))" $D`. It must say mode status, a van count above 0, and true. If the file is missing or bad, treat it as no Cortex capture.

4. Sign-out reads (connector, read-only): read_range each sign-out sheet, sheet "TODAY", whole tab; save as runs/$D/so-DII5.read.json and runs/$D/so-DII4.read.json.

5. Build Fleet for both stations:
   With a good capture:
     node pipeline/build-fleet.js --station DII5 --signout runs/$D/so-DII5.read.json --cortex runs/$D/va-fleet-status.json --out runs/$D/fleet-DII5.csv
     node pipeline/build-fleet.js --station DII4 --signout runs/$D/so-DII4.read.json --cortex runs/$D/va-fleet-status.json --out runs/$D/fleet-DII4.csv
   Without a capture (lock timeout, sign-in, bad file): use `--prev runs/$D/fleet-prev.read.json` instead of `--cortex ...`, and note "no Cortex Fleet read this morning". If fleet-prev is empty (header only), leave out both.
   Join: header line of fleet-DII5.csv plus the data rows of both files -> runs/$D/Fleet.csv. Convert to a JSON array of arrays (all strings).

6. Write Fleet: clear_range sheet "Fleet" cells A2:O (keep the header), then write_range sheet "Fleet" cells A1 with the header + rows, parseInput false.

7. Status: read_range sheet "Status". For each station keep one row for (station, D) with built_at_iso = now (ISO), fleet_updated_at = now, cortex_read_at = the capture's readAt (or the kept cortex_read_at from --prev), notes = "morning Fleet rebuild" (+ "no Cortex Fleet read this morning" if so). Keep the other columns as they were. Columns: station,date,built_at_iso,history_from,history_to,history_rows,history_days,backfill_done,fleet_updated_at,cortex_read_at,notes. Write the Status rows back, parseInput false.

8. (Removed Dec 13 2026) There is no second pass. Later changes come from the Van Affinity page's Refresh button and the scheduled Refresh requests (see ROUTINE-CHANGES-REFRESH.md); the Late RTS manual Update watcher rebuilds Fleet for them with `pipeline/va-requests.js` and `pipeline/fleet-refresh.js`.

9. Verify: read_range Fleet; row count equals the CSV row count; cortex_read_at is from today when a capture succeeded.

10. Cleanup: delete runs/$D/va-fleet-status.json is NOT needed (no driver names in the status capture). Delete nothing else.

Report: stay quiet if Fleet was written with today's Cortex status by about 8:00 AM ET. Otherwise one line: what failed (lock timeout, Cortex sign-in needed, write error, finished late, after 9:00 AM ET) and whether Fleet was written from the sign-out sheet only.
```

---

## (b) About 3 PM: append the newest day to VanHistory

Saved prompt:

```
Van Affinity daily history append. Adds only today's driver-van pairs (from the DVIC checks) to the VanHistory tab of "BRDZ Van Affinity Data". After the one-time 30-day backfill this job never re-pulls 30 days and never runs the backfill capture. No browser is needed.

Work in /workspace/van-affinity-design/site. Let D5 = today's date in America/New_York and D4 = today's date in America/Chicago (YYYY-MM-DD). mkdir -p runs/$D5.
Sheets: Van Affinity Data 1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0 (Fleet, VanHistory, Status). DVIC data 1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M (Rows_DII5, Rows_DII4). Late RTS Data 1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg (Snapshots). Scorecard 1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc (Drivers).

HARD RULES: read-only everywhere except the VanHistory and Status tabs of the Van Affinity sheet. Never print, copy or edit secrets, API keys or tokens. Never open or edit the live Squarespace site. Never post or send anything. Never invent numbers. Driver names come from the DVIC rows (Cortex DVIC checks) and Cortex route drivers in the Late RTS snapshots, never from the sign-out sheet.

1. Connector reads (user-Google-sheets read_range, save each result as a file in runs/$D5/):
   - DVIC Rows_DII5 -> dvic-DII5.read.json; Rows_DII4 -> dvic-DII4.read.json
   - Late RTS Snapshots (maxChars 250000; if truncated, continue with nextCells) -> snapshots.read.json
   - Van Affinity Fleet -> fleet.read.json; VanHistory -> vanhistory.read.json; Status -> status.read.json
   - Scorecard Drivers -> drivers.read.json
2. If the Status tab shows backfill_done is not TRUE for both stations, still append today, and add "backfill not done" to notes.
3. Unpack today's newest ok snapshots:
   node pipeline/unpack-snapshots.js --read runs/$D5/snapshots.read.json --out-dir runs/$D5 --date DII5=$D5 --date DII4=$D4
   Exit 3 means a station has no ok snapshot today: continue without that station's snapshot (transporter IDs then come from the scorecard only) and note it.
4. Build today's rows:
   node pipeline/build-history-dvic.js --drivers runs/$D5/drivers.read.json --dvic runs/$D5/dvic-DII5.read.json,runs/$D5/dvic-DII4.read.json --snaps runs/$D5/snap-DII5.json,runs/$D5/snap-DII4.json --fleet runs/$D5/fleet.read.json --out runs/$D5/dvic-all.csv
   (leave out a snap file that step 3 did not write).
5. Newest day only: from dvic-all.csv keep rows whose date equals D5 for station DII5 and D4 for station DII4; drop any other date (for example if the DVIC tab still holds yesterday's check). Save as runs/$D5/dvic-today.csv. If a station has no rows for its today, note it and do not copy older rows.
6. Merge and dedupe:
   node pipeline/merge-history.js --existing runs/$D5/vanhistory.read.json --add runs/$D5/dvic-today.csv --today $D5 --out runs/$D5/VanHistory.csv
   The merge key is date + station + vin4 + (transporter_id or normalized name); a dvic row replaces a backfill row for the same key; rows older than 35 days are dropped.
7. Write: clear_range sheet "VanHistory" cells A2:K, then write_range sheet "VanHistory" cells A1 with the full VanHistory.csv as a JSON array of arrays, parseInput false.
8. Status: for each station update the row for (station, its today): history_from / history_to = min / max date in VanHistory for that station, history_rows = its row count, history_days = distinct dates, notes = "history appended <rows added>" plus any note from steps 2, 3 or 5. parseInput false.
9. Verify: read_range VanHistory; row count matches the CSV; no duplicate keys.
10. Cleanup: delete runs/$D5/dvic-*.csv, snap-*.json, drivers.read.json and the .read.json files that hold driver names, and any run folder older than 2 days.

Report: stay quiet on success. Otherwise one line naming the failed step.
```
