# Routine prompt changes for the Van Affinity Refresh button (Dec 13 2026, Clifford pt228u)

Executors cannot change routines. Lucy applies these with UpdateRoutine / CreateRoutine. Nothing else about the routines changes.
Working folder for everything below: `/workspace/van-affinity-design/site` (scripts in `pipeline/`). Sheets: Van Affinity Data `1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0` (Fleet, VanHistory, Status), Late RTS Requests `1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk` (read only), Late RTS Data `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg` (RequestStatus is appended to).

## How a Refresh press works (so the prompts make sense)
The page's Refresh button files TWO rows on the Late RTS Requests Form (the same Form the Late RTS Update button uses):
1. **Drivers**: `type=refresh`, `mode=pre` (before 12:15 PM station time; `live` from 12:15 PM), `requested_by=van-affinity:<V id>`. The existing **Late RTS manual Update watcher** already handles this with NO change (Cortex pull through the shared browser lock, 10-minute minimum gap, pre window 7:30 AM to 2:00 PM station time). The page skips this row itself when the newest pull is under 10 minutes old or outside those hours.
2. **Vans**: `type=va_fleet`, `request_id=V...`. Nothing handled this before. New step 0 below (in the same watcher routine) rebuilds the Fleet tab from the sign-out sheets with connectors only (no browser, no lock, about 1 minute) and marks the request done in RequestStatus. Late RTS code ignores any request type except refresh and status, so it never touches these rows.
The page polls RequestStatus and Van Affinity Status every 15 s and reloads the list when both parts are done (or rejected / failed / timed out after 30 min).

## Change 1 (REQUIRED): "Late RTS manual Update watcher" (routine name in ONROAD-RUN.md: `late-rts-manual-refresh-watcher`, every 5 minutes)
**It must run at least from 8:00 AM ET to 11:55 PM ET** (ONROAD-RUN.md already says 8:00 AM to 11:55 PM; the older RUNBOOK 6c-2 text says 12:15 PM, which would miss every morning Refresh. Check the saved schedule).
Insert this as a NEW first step, before the existing "1. Run pipeline/onroad-request-check.sh ..." step, and change the existing "Exit 2 means nothing to run: end quietly" so it only ends the run after step 0 has also had nothing to do. Do not renumber anything else:

```
0. Van Affinity Refresh requests (do this FIRST: connector only, no browser, no lock, about a minute). Work in /workspace/van-affinity-design/site. Clifford asked for a Refresh button on the Van Affinity page; the page files a request of type va_fleet next to the normal Late RTS Update request.
   a. Run: node pipeline/va-requests.js check
      If it prints a write_range for RequestStatus, call it exactly as printed (user-Google-sheets, append only, parseInput false, values via $file:). Exit 2 = nothing waiting: skip to step 1. Exit 1 = a sheet read failed: skip to step 1 (the next 5-minute run retries).
   b. Exit 0 prints "RESULT: FLEET-RUN STATIONS=<DII5 and/or DII4>". Let D = today's date in America/New_York (YYYY-MM-DD); mkdir -p runs/$D. With user-Google-sheets read_range (read-only) save:
      - the Fleet tab of Van Affinity Data 1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0 as runs/$D/fleet-now.read.json
      - the Status tab of the same sheet as runs/$D/status.read.json
      - for each station in STATIONS, the whole TODAY tab of its sign-out sheet (DII5 1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0, DII4 1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk) as runs/$D/so-<ST>.read.json
   c. Run: node pipeline/fleet-refresh.js --d $D --stations <STATIONS as printed, comma separated>
      Exit 0 prints three connector calls. Do them in that order, exactly as printed (user-Google-sheets, spreadsheetId 1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0, parseInput false, values via $file:): write_range Fleet A1, write_range Status A1, then the clear_range line only if it prints one.
      Exit 3 (a station lost more than half its vans) or exit 1 (unreadable sign-out sheet): write NOTHING, and tell Clifford one short line in this chat naming the station and the message it printed. The requests stay "running" and the next check marks them failed after 15 minutes.
   d. Run node pipeline/va-requests.js check again and call its write_range if it prints one (it marks the request done once the Status tab shows the new fleet_updated_at).
   e. Read-only everywhere except: Fleet and Status tabs of Van Affinity Data, and appending RequestStatus rows on Late RTS Data. Never touch the sign-out sheets, Cortex, the Requests sheet, Slack, Discord or texts. No driver names or phone numbers are involved in this step.
   Then continue with step 1 (the normal Late RTS check). End the run quietly only when BOTH step 0 and step 1 had nothing to run.
```

Add one line to that routine's Reporting section: "Step 0 is silent when it worked. If it failed, one short line to Clifford (once per hour for the same problem)."

## Change 2: the scheduled requests (the routine that already files them, or a new one)
Clifford's times (pt228u): DII5 at 9:00, 9:30 and 10:00 AM ET; DII4 at 9:00, 9:30, 10:00 and 10:30 AM CT. If the routine you already made files them some other way, make sure each firing files **both** rows in the shape above (the script below does exactly that). Use two routines because the stations are in different time zones:
- **Van Affinity scheduled Refresh DII5**: timezone America/New_York, cron `0,30 9 * * *` and `0 10 * * *` (two schedules, or one routine per time).
- **Van Affinity scheduled Refresh DII4**: timezone America/Chicago, cron `0,30 9,10 * * *`.
Saved prompt for the DII5 one (the DII4 one is the same with DII4):

```
Van Affinity scheduled Refresh for DII5. Clifford Stumme wants fresh drivers and van status in the Van Affinity tool at 9:00, 9:30 and 10:00 AM ET. This only files the same two Refresh requests the page's Refresh button files; the Late RTS manual Update watcher (every 5 minutes) does the Cortex pull and the Fleet rebuild. No browser, no connectors needed.
Run: cd /workspace/van-affinity-design/site && node pipeline/va-requests.js file --station DII5
It posts one va_fleet row and one refresh row (pre before 12:15 PM, live after) to the Late RTS Requests Form and checks they show up on the Requests sheet. Exit 0 and "FILED ..." = done: end quietly. "no-route day" = done, quiet. Exit 1 ("NOT CONFIRMED" or an error) = wait 2 minutes and run it ONCE more; if it fails again, tell Clifford one short line in this chat.
Hard rules: do nothing else. Never post to Slack, Discord or texts. Never open Cortex or the Squarespace site. Never print or edit keys or tokens.
```

## Change 3 (cleanup, already decided): the old second pass and the interim light refresh
- Morning Fleet routine `van-affinity-morning-van-list-ready-by-9-15`: step 8 ("Second pass at about 9:05 AM ET ...") must be gone, and "finished by 9:15" becomes "finished by about 8:00 AM ET". ROUTINE-PROMPTS.md in the repo is already edited to match; copy step list from it.
- If the interim connector-only "Van Affinity sign-out refresh" routine (9:05, 9:35, 10:05, 10:35, 11:05, 11:35 AM ET, plus its Late RTS Update triggers) is running, **pause or delete it**: the Refresh requests above replace it, and two things rebuilding Fleet at once is wasted work (harmless, same data).

## Timing you should expect
Press (or schedule firing) -> next 5-minute watcher tick (0 to 5 min) -> Fleet rebuilt about 1 minute later; the Cortex pull then takes about 3 to 5 minutes more (browser lock permitting). So usually 3 to 8 minutes, up to about 10 if the browser lock is busy. If a pre pull ran under 10 minutes before the press, the Late RTS watcher rejects the drivers row ("updated N min before the request") and the page shows drivers as already fresh. DII4 caveat: the morning pre pull is at 9:51 ET (8:51 CT) so a 9:00 CT press lands inside that 10-minute gap: drivers stay as of 8:51 AM CT, vans refresh.
