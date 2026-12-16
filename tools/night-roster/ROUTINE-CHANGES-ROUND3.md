# Round 3 routine changes for Lucy (Rostering page-triggered compile + 5 PM compile) — Dec 15 2026

Executors cannot change routines. Lucy applies these with CreateRoutine / UpdateRoutine. Working folder: /workspace/night-roster (scripts in pipeline/). Spec: /workspace/roster-merge/LUCY-HANDOFF-round3.md.
Sheets: BRDZ Late RTS Data 1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg (RosterInputs row + RequestStatus appends); Late RTS Requests 1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk (READ ONLY, only the script reads it).

## Box side (done)
- pipeline/compile.js + src/engine.js: Puddleglum's round-3 versions installed (old ones in backups-dec15/compile.js.old and engine.js.old). Adds counts.nurseryEdv and countsByType {EDV,XL,L,CDV,other}. The RosterInputs row layout (station,date,tomorrowDate,compiledAt,status,parts,json1..json4) is unchanged.
- pipeline/capture-roster.js and compile.js already take --day <roster day>. Default (no flag) is unchanged: tomorrow in station time. tomorrowDate in the row = the roster day.
- NEW pipeline/roster-requests.js (check | done | fail), test/requests.test.js (37 tests, mock data only).
- capture-roster.js takes and releases the browser lock ITSELF (job night-roster-<ST>, waits up to 12 min, exit 4 on timeout). The lock file is not re-entrant, so the routine must NOT acquire it around capture-roster (it would deadlock for 12 minutes).

## Change A (NEW routine): "Rostering compile request watcher"
Schedule: every 5 minutes from 5:00 PM ET through 6:00 AM ET.
  CRON_TZ=America/New_York */5 17-23,0-5 * * *      (17:00-23:55 and 00:00-05:55 ET)
  plus a second schedule, if the routine supports two:  CRON_TZ=America/New_York 0 6 * * *
(DII5 opens 5:00 PM ET and closes 5:00 AM ET; DII4 opens 6:00 PM ET and closes 5:00 AM CT = 6:00 AM ET. A tick outside a station's window just finds nothing or rejects a stale day.)

Prompt (exact text):

~~~
Rostering compile request watcher. Clifford Stumme's Rostering page (ops.bigreddelivery.com/dispatch/night-roster) files a "roster-compile" request on the BRDZ Late RTS Requests Form when the RosterInputs row for a roster day is missing. This routine answers those requests: read-only Cortex capture, compile, write the RosterInputs row, then mark the request done in RequestStatus. Every 5 minutes from 5:00 PM ET to about 6:00 AM ET. Work in /workspace/night-roster. Sheets use the user-Google-sheets connector, always parseInput false, values passed as "$file:<path>".

0. Tool check. You need Shell and the user-Google-sheets tools read_range and write_range. If any is missing or errors out before you start, call WakeParent once with one plain line ("Rostering compile watcher: <tool> is not available") and stop.
1. Run: node pipeline/roster-requests.js check
   - Exit 1 = a sheet could not be read. Do nothing; the next run retries. Stay silent.
   - Whatever it prints for "write_range" (RequestStatus, append only), make that call exactly as printed BEFORE anything else (this shows the page "running" or the rejection). If the write fails, retry once; if it still fails, do NOT start any compile (nothing is marked running, so the next run retries) and stop.
   - Exit 2 = no compile to run: stop (stay silent). Exit 0 prints one line per compile: RESULT: ROSTER-RUN {"station":"DII5","day":"2026-12-15","reqs":["C1","C2"]}. Handle each line in the order printed (steps 2-6). ST = station, D = day, REQS = the reqs joined by commas. D is the roster day (it can be TODAY after midnight): always pass it as --day, never let a script default it.
2. Capture (Cortex read-only): node pipeline/capture-roster.js ST --day D
   Run it in the background and wait for it to finish; it can take up to about 18 minutes because it waits up to 12 minutes for the shared browser lock. It takes and releases the browser lock itself: do NOT run browser-lock.js around it. Never click, save, assign or publish anything in Cortex.
   - Exit 0 = continue. Exit 3 = retry once, then fail (reason "Cortex capture failed"). Exit 4 = the browser stayed busy 12 minutes: fail (reason "browser busy, try again in a few minutes"). Exit 5 = Cortex is signed out: do NOT sign in or type anything; fail (reason "Cortex needs a sign-in") and call WakeParent once: "Cortex needs a sign-in on the box browser; a Rostering page compile for ST D failed."
3. Compile: node pipeline/compile.js ST --day D
   Exit 0 prints a "COMPILED ..." line and a write_range for the RosterInputs tab (one row, cells A<n>). Make that call exactly as printed. Exit 3 (no capture) or 4 (RosterInputs tab missing) or any other: fail (reason = the printed reason in plain words).
4. Verify: read_range RosterInputs A<n>:F<n> (the same n). Expect column A = ST, column C (tomorrowDate) = D, column E = ok, column F (parts) a number of 1 or more, column D (compiledAt) a recent timestamp (within the last 30 minutes). If it is not, write the row once more and re-read; if still wrong, fail (reason "RosterInputs row did not verify").
5. Done: node pipeline/roster-requests.js done --station ST --day D --reqs REQS
   Make the RequestStatus write_range exactly as printed.
6. On ANY failure in steps 2-4: node pipeline/roster-requests.js fail --station ST --day D --reqs REQS --reason "<short plain reason, no names>" and make its write_range exactly as printed. Then run node /workspace/brdz-discord-efficiency/scripts/browser-lock.js release --job night-roster-ST (a harmless no-op if nothing is held). The page waits 20 minutes, so do not spend more than one retry.
7. After the last ROSTER-RUN, run node pipeline/roster-requests.js check once more and make the write_range it prints (it marks requests that arrived while the compile ran as done). If that check prints a new ROSTER-RUN, handle it once (steps 2-6); no more than 2 rounds per run.

Hard rules: Cortex is strictly read-only. The Requests sheet is read-only (only the script reads it); never write it. Only these writes are allowed: the one RosterInputs row for ST + D (as compile.js prints it) and appended RequestStatus rows (as the script prints). Never touch the sign-out sheets or the PaceHistory tab. Never post to Slack, Discord or texts. Never print or write keys or tokens. Stay completely silent unless something failed: on a failure the one WakeParent message is the only message, short and plain, no driver names, at most once per hour for the same problem.
~~~

## Change B: the two scheduled Nighttime Rostering routines (5:00 PM station time)
- night-roster-dii5: schedule  CRON_TZ=America/New_York 0 17 * * *   (was 0 19 * * *, 7:00 PM ET). Station DII5.
- night-roster-dii4: schedule  CRON_TZ=America/Chicago 0 17 * * *    (5:00 PM CT = 6:00 PM ET; was 0 20 * * * ET = 7:00 PM CT).
- Prompt edits: wherever the prompt says the inputs are "ready by 7 PM" / "7:00 PM", change it to "ready by about 5:15 PM station time (DII5 5:00 PM ET, DII4 5:00 PM CT)". The compile still takes tomorrow's date by default (right at 5:00 PM), so the commands in steps 2 and 3 do not change. Do NOT start them before 5:00 PM (the page warns on inputs compiled before 5:00 PM), and drop any "flexible up to 5 minutes early" wording.
- Nothing else changes (backfill-pace first, retry rules, exit code 5, silent on success).
- It does not matter if a page request for the same station and day arrives while the 5 PM run is working: capture-roster.js serializes on the browser lock and both write the same RosterInputs row key (station + day).
- The scheduled run still takes the lock itself, exactly as before.
