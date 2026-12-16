# Late RTS on-the-road run: one unattended run (every 30 minutes, plus dispatch Refresh runs)

Everything for one run. Nothing here is tied to a date: the scripts work out today's date, the stations in their window, the URLs and the sheet rows.
Tested locally with mock captures: `test/onroad-mock/run-kit-test.sh` (35 checks; no Cortex, no sheet writes).

**Windows (station time, start to end inclusive):** DII5 12:15 PM to 10:30 PM ET. DII4 12:15 PM to 11:00 PM CT. Weekends included. No runs on Jul 4, Thanksgiving, Dec 25, Dec 26, Jan 1 (the prep script checks).
**Cadence (Dec 11 2026):** every 30 minutes, at :15 and :45 ET from 12:15 PM to 11:45 PM ET (routine `late-rts-on-the-road-update-every-15-min`, name kept). Both stations fit in one run (DII5 about 5.5 min, DII4 about 3 min of browser time). Dispatch can also press **Update** on the page (was Refresh): see "Manual Update run" and "Pre-loadout Update run" below.
**Never:** write Slack, post to Discord anything except what step 6b's hook says is due (only in the two #🕗-efficiency-aka-daily-progress channels), send texts, click Save/Assign/Unassign/Edit in Cortex, touch `pre` rows, edit the Requests sheet, print or edit KEY/SHARED_KEY, or open the live Squarespace page.

All paths below are relative to `/workspace/ops-center-build/late-rts`. Sheet: "BRDZ Late RTS Data" `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg` (Sheets connector `user-Google-sheets`, tool `write_range`, always `parseInput: false`, values passed as `"$file:<path>"`).

## Steps

### 1. Prep: `pipeline/onroad-prep.sh`
Prints each station's local time and whether it is in its window, takes the run lock, starts `python3 -m http.server --bind 127.0.0.1 <free port>` in `runs/serve/` (that folder holds only `lrts-onroad-capture.js`), deletes leftover `lrts-DII*-live*.json` from `/home/box/Downloads`, counts waiting Refresh requests, and writes the browser brief `runs/<date>/BROWSER-BRIEF-<hhmm>.md` (today's date and each station's URL filled in from `BROWSER-BRIEF.template.md`).
- Exit **2** = nothing to do (no station in window, or a no-route day). Stop. Do not start a browser. Run step 8 (cleanup) and end.
- Exit **10** = the lock (a previous run, or a Discord efficiency job) was still held after **waiting up to 10 minutes** (`LRTS_LOCK_WAIT_MIN`, default 10; prep polls every 10 s and prints "Waiting...", so give the command a timeout of at least 11 min; a lock older than 25 min is stale and is taken over). **Skip this run.** Do nothing else, and do not run cleanup (it belongs to the other run).
- Exit **0** = ready. It prints the stations (in this order), the server URL, the brief path and the files to expect.

### 2. Browser capture (one run of the browser subagent for all stations)
Start ONE computerUse subagent and give it the full text of the brief file from step 1 (read it with Read and pass it as the task). It captures each station in order, one browser capture per station per run, and the files land in `/home/box/Downloads` as `lrts-DII5-live.json`, then `lrts-DII4-live.json`.
- Only one computerUse can run at a time. If another routine holds the browser, do not wait: treat it as a failed capture (step 3 with `--fail`).
- Time limit for the whole run is 14 minutes (it is in the brief). With two stations each has a time box (DII5 8 min, DII4 5 min from its paste); at the time box the browser saves a partial file and moves on. If the page reloads mid-capture the browser re-pastes the script and it resumes from this run's saved progress. If a station has no file when the subagent ends, that station failed.

**Slow Cortex (Dec 14 2026, see SLOW-CORTEX.md):** onroad-capture.sh waits at most 11.5 min. Exit **6** = PENDING (not a failure): run pipeline/onroad-capture.sh --wait (13-min Shell timeout) until it exits with something other than 6, and handle that output like a normal capture. Exit 7 = DISCARDED, 8 = HANDED OFF (the watcher posts it): nothing to post or --fail. A `SKIPPED <ST>` line = the next run captures it; do nothing for that station.

### 3. Build, per station that has a file (DII5 first): `pipeline/onroad-post.sh DII5` (then DII4)
It reads the current Snapshots tab with gviz, checks the capture, gets the driver context, builds the live snapshot and prints the exact write. It writes nothing to any sheet.
- **Capture checks:** right station, today's station-local date, newer than 25 min, stop details for at least 90% of CX routes, live stop progress on at least 90% of routes, build says mode `live`, status `ok`, date today, and `paceRoutes` above 0 (before 3:00 PM local, the pace switch, a run with no pace yet is allowed).
- **History (Dec 11 2026):** every snapshot that passes the checks is also saved to `history/<ET date>/<ST>-<HHMM>.json.gz`: per-route numbers WITH driver names plus the capture's per-stop seq/drop/status/pe/ae (`pipeline/onroad-history.js`; ~120 KB per station per run). Folders older than 30 days are deleted by each post run. Cleanup never touches `history/`. `node pipeline/onroad-history.js list` / `extract <file> <out.json>` (capture-shaped JSON for `/workspace/pace-check-design/pace.py`).
- **Capture time:** `pulledAt` is the capture time (the newest route-details capture in the file), and each route's stalled/idle math uses the moment its own details were read. It is not the build time.
- **Driver context:** it uses `runs/<date>/ctx-<ST>.json`, then the morning file `/workspace/ops-center-build/dryrun/<date>/ctx-<ST>.json`. If neither exists it builds one: scorecard Drivers + Settings are read by gviz (read-only), but the sign-out TODAY tab is not link-shared. Exit **3** means: with the Sheets connector `read_range` (read-only) read the sign-out sheet's `TODAY` tab (ids are printed in the message), save the CSV text to the path it prints (`runs/<date>/raw/<ST>-signout-TODAY.csv`), and run step 3 again.
- **Target row:** it finds the row for station + today's station-local date + mode `live` and overwrites it; otherwise it appends after the last row. It checks that the row is not a `pre` row. It also lists Snapshots rows older than 2 days (housekeeping; deleting them is optional but keeps the page fast).
- Exit **0** = ready to write (prints `target row`, `values file`, and the full `write_range` call). Exit **4** = REFUSED: **do not write that station**, note the reason for the report. Exit **5** (only with `--fail`) = nothing to write.
- If the browser capture failed for a station: `pipeline/onroad-post.sh DII5 --fail "capture did not download"`. That annotates the existing good live row with `lastFailure` (the page shows "latest pull at ... failed, showing the ... data") and keeps the good data. If no good live row exists yet it writes nothing.

### 4. Write (Sheets connector), per station
Call `user-Google-sheets` `write_range` exactly as printed:
`{"spreadsheetId":"1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg","sheet":"Snapshots","cells":"A<target>","values":"$file:<values file>","parseInput":false}`
One row, 14 cells. Write DII5 and DII4 as separate calls.

### 5. Verify, per station: `pipeline/onroad-verify.sh DII5`
Reads Snapshots back with gviz, runs the page's own selection code (taken from `late-rts-codeblock.html`) and checks: live row found, status ok, mode/date right, pre rows unchanged, `pulledAt` equals the capture time, page auto-selects "live". Exit 4 = problem: report it; if it is a bad row, rewrite once, then stop.

### 6. Refresh requests, per verified station: `pipeline/onroad-requests.sh DII5`
Reads the Requests sheet (never writes to it) and RequestStatus. A live Refresh request made at or before the capture ended is **satisfied by this run** and gets an appended RequestStatus row `done`; a live request older than 45 min nobody answered gets `expired`; a request that arrived after the capture ended is left for the manual Refresh watcher or the next run (at most 30 min away). Pre-loadout requests are ignored. If it prints a `write_range` call, run it (append only, `parseInput` false). Do not edit existing RequestStatus rows.

### 6a. Pace check (Dec 11 2026; after step 6, before 6b): `pipeline/pace-check.sh`
Dispatch's "Pace check" tool (Operations Center, Dispatch). Run it once after steps 3-6 for ALL stations, using the history file step 3 just saved. It reads only `history/` and the day's stand-up list (`runs/<date>/ctx-<ST>.json`), never opens Cortex, sends nothing (draft texts are practice only: no Quo, no Discord) and writes no sheet itself. It always exits 0 (60 s limit), so a problem here never changes, delays or breaks the Late RTS capture, post, verify or requests steps. It prints, per station:
- `PACE-CHECK READY <ST>: ...` plus a `write_range` line: call it exactly as printed (Google Sheets connector, `parseInput` false, values via `$file:`). That fills the "BRDZ Pace Check Data" sheet, tab `PaceCheck` (row 2 = DII5, row 3 = DII4), which the Dispatch "Pace check" page reads. Then run `pipeline/pace-check.sh --verify` (read-only read-back).
- `PACE-CHECK SKIP <ST>: ...` (no history file yet today; nothing to do) or `PACE-CHECK ERROR ...` / `VERIFY ... FAIL`: do not retry more than once, do not stop the run, mention it in one line only if it repeats. Carry on with 6b / 7 / 8.
Also run it in a manual Refresh run (after step 6, for the stations that were refreshed).

### 6b. Discord efficiency extras (after ALL stations are written and verified): `pipeline/onroad-extras.sh`
Only when prep exited 0. The capture and sheet writes are already done, so nothing here can affect them; the hook always exits 0 (90 s limit) and a failure is just a note. It calls `/workspace/brdz-discord-efficiency/scripts/discord-tasks.js extras`, which works out what is due for THIS run from the run lock's start time and the efficiency state, and prints:
- `PRACTICE BLOCK: <file>`: a practice text wave was drafted (no browser, nothing sent; DII5 :45 ET waves from 12:45 PM land in the :45 run, DII4 :30 CT waves from 1:30 PM CT in the :15 ET run, or the :45 run if that was skipped; once per wave). Send the file's text to Clifford in the Grok Bot chat, one message per block.
- `LIVE QUO WAVE: <file>` (only when texting is switched live, Dec 11 2026; see /workspace/brdz-discord-efficiency/RUNBOOK.md 3.5): a REAL pace-text wave. Since Dec 12 2026 DII5 and DII4 are ONE combined batch on the :30 (`Downloads/lrts-quo-wave-ALL.json`, one `LIVE SUMMARY`, `AFTER:` lines that record each station's own texts). The file is transient and holds driver phone numbers (the ROUTE-ASSIGNED phone from the capture, never a personal number): never print or copy it. Send each entry of its `calls` through user-Quo (send-message / send-bulk-messages) with exactly its `args` (from = Operations +16163334085), then run the printed `AFTER:` record command. `LIVE SUMMARY: <file>` (names, texts, last 4 digits only) goes to Clifford in chat; `NOTE:` lines name drivers who got no text (no usable route phone). The capture step (onroad-capture.js) writes the phones to `Downloads/lrts-phones-<ST>.json` and prints `PHONES <ST> n/m`; prep and cleanup delete it and every `lrts-quo-wave-*.json` Quo file.
- `DISCORD BRIEF: <file>`: browser work is due: the leaderboards (the run starting within 30 min after 3:15, 6:15, 9:15, 10:30 PM ET, i.e. the :15 runs and the 10:45 PM run; both stations, top 5 + best pace, built from the Snapshots row this run just wrote; a slot is never posted late or twice; stale data = "missed", not posted) and/or a sign-up read (❤️ reactors on the opt-in; DII4 after 12:00 PM CT = first run from 1:15 PM ET; DII5 only if the DII4 morning run did not read it). Hand the file's full text to ONE computerUse subagent now (the run lock is still held, and the hook resets its clock so the next run's prep cannot take over mid-post).
- `AFTER: ...`: the exact commands to run for each result the subagent reports (record posted / missed, reactors + enroll). Enroll prints a `ONE-LINE:` to send Clifford. Then always `discord-tasks.js finish` (stops the 127.0.0.1 message server).
- `EXTRAS: nothing due` (most runs), `NOTE: ...` (information only), `EXTRAS ERROR` / `EXTRAS: not installed` (ignore; mention once if it repeats).
Run step 8 (cleanup) afterwards as always.

### 7. Report (short, to Clifford's thread only if something needs him)
Per station: written row, captured time (station time), High / Watch / On track / Done, any "stop details missing" codes, anything refused or failed. Nothing is posted to Slack. Silent on success, except a practice-text block or LIVE SUMMARY (step 6b), notes about drivers not texted, and a one-line sign-up result.

### 8. Cleanup, always (also after failures): `pipeline/onroad-cleanup.sh`
Deletes the captures from Downloads and the copies, the build outputs with driver names (`runs/*/work`), stops the 127.0.0.1 server and releases the run lock. Today's driver context stays for the next run; it is deleted the next morning by prep. `--all` also deletes today's context (use it for the day's last run).
Only skip cleanup when step 1 exited 10 (another run owns the lock).

## Manual Update run (dispatch pressed Update in the on-road view; was "Refresh", Dec 11 2026; renamed Dec 13 2026)
The page's Update button writes one Form row (`type refresh`, `mode live` in the on-road view, `mode pre` in the pre-loadout view) to the Requests sheet. The **manual refresh watcher** routine (`late-rts-manual-refresh-watcher`) runs every 5 minutes from 8:00 AM to 11:55 PM ET:
1. `pipeline/onroad-request-check.sh` (gviz reads only). If it prints a `write_range` for RequestStatus, run it exactly as printed (append only, `parseInput` false). It marks `expired` / `done` / `failed` / `rejected` and `running` for the stations it will run.
   - Exit **2** = nothing to run. Stop. Silent.
   - Exit **0** = one or both of:
     - `RESULT: RUN-PRE  LRTS_ONLY=<stations> LRTS_MODE=pre LRTS_MANUAL=1` -> do "Pre-loadout Update run" below first.
     - `RESULT: RUN  LRTS_ONLY=<stations> LRTS_MANUAL=1 LRTS_MODE=live` -> do steps 2-4 here.
2. Run steps 1 to 6 above (then step 6a, the pace check) with `LRTS_ONLY` and `LRTS_MANUAL=1` set on every pipeline command, e.g. `LRTS_ONLY=DII5 LRTS_MANUAL=1 pipeline/onroad-prep.sh`. Prep waits up to 10 minutes for the shared browser lock and captures only the listed stations. Step 6 marks the request `done`.
3. **Skip step 6b** (Discord extras are only for the scheduled runs). Always run step 8 (cleanup), except when prep exited 10.
4. Silent unless something failed.

## Pre-loadout Update run (dispatch pressed Update in the pre-loadout view; Dec 13 2026)
Accepted 7:30 AM to 2:00 PM station time, only once today's first pre-loadout map exists, and not within 10 minutes of the last pre capture. Per station in `LRTS_ONLY` (DII5 first). Uses the same scripts as the morning build (`/workspace/brdz-discord-efficiency/RUNBOOK.md` 2.2) and `pipeline/pre-post.js`:
1. Sign-out stand-ups: Sheets connector `read_range` (read-only) of the station's sign-out sheet tab `TODAY` (DII5 `1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0`, DII4 `1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk`), save as `/workspace/brdz-discord-efficiency/data/raw/<ST>-signout-TODAY.csv`, then `node /workspace/brdz-discord-efficiency/scripts/make-ctx.js <ST>`.
2. `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job lrts-update-pre-<ST> --wait-min 10` (in the background; wait for LOCK ACQUIRED; LOCK TIMEOUT = stop, the next watcher check retries).
3. `node /workspace/brdz-discord-efficiency/scripts/pre-prep.js <ST>`, hand the full PRE-BRIEF file it writes to ONE computerUse subagent (Cortex route list only, read-only), then `node /workspace/brdz-discord-efficiency/scripts/pre-build.js <ST>` (exit 4 = retry 3 once).
4. `node pipeline/pre-post.js <ST>` -> run the printed `write_range` exactly (overwrites today's `pre` row only), then `node pipeline/pre-post.js <ST> --verify`.
5. `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js release --job lrts-update-pre-<ST>` (always, also after failures).
6. `pipeline/onroad-request-check.sh` again: it marks the request `done` (the new pre row is newer than the request) and prints the RequestStatus `write_range`; run it. A failed run is marked `failed` automatically after 30 min.
Never post to Discord or Slack in this run; silent unless something failed.

## Files
| File | What |
| --- | --- |
| `pipeline/onroad-prep.sh` / `.js` | step 1 |
| `pipeline/capture-onroad.js` | the Console script the browser pastes (served as `lrts-onroad-capture.js`) |
| `BROWSER-BRIEF.template.md`, `BROWSER-BRIEF.station-block.template.md` | brief templates (filled by prep; no hard-coded dates) |
| `pipeline/onroad-post.sh` / `.js`, `onroad-ctx.js` | step 3 |
| `pipeline/onroad-verify.sh`, `onroad-requests.sh`, `onroad-cleanup.sh` | steps 5, 6, 8 |
| `pipeline/pace-check.sh` / `.js`, `pace-check-core.js` | step 6a (Dispatch Pace check; read-only; always exits 0) |
| `pipeline/onroad-capture.js` + `capture-onroad.js` | step 2 (also captures route-assigned phones into the transient `lrts-phones-<ST>.json`; never in the capture JSON) |
| `pipeline/onroad-extras.sh` | step 6b (Discord efficiency hook; calls `/workspace/brdz-discord-efficiency/scripts/discord-tasks.js extras`) |
| `pipeline/onroad-lib.js` | windows, no-route days, gviz reads, lock, history folder + 30-day prune |
| `pipeline/onroad-history.js` | durable per-run history (names + per-stop times), list / extract / prune |
| `pipeline/onroad-request-check.sh` / `.js` | manual Refresh watcher (marks requests, prints which stations to run) |
| `history/<date>/` | per-run history, kept 30 days (not deleted by cleanup) |
| `runs/<date>/run-log.jsonl` | counts only, no names: one line per prep / build / verify / skip / refusal |

## Routine prompt
The current saved prompt (with the step 6b extras) is in `/workspace/brdz-discord-efficiency/RUNBOOK.md`, section "Late RTS routine prompt". Schedule (Dec 11 2026): every 30 minutes at :15 and :45 from 12:15 PM ET to 11:45 PM ET (was every 15 min at :01/:16/:31/:46); the prep script decides the stations and cutoffs (DII5's last run starts by 10:30 PM ET, DII4's by 11:00 PM CT = midnight ET).
Previous prompt text: `late-rts-backups/2026-12-08-pre-extras/ONROAD-RUN.md`.

## What the page says (Dec 11 2026 block, installed by Puddleglum)
`/workspace/lrts-audit/site/late-rts-codeblock.2026-12-11.html`: "Updates every 30 minutes · last updated 7:43 PM ET" plus an on-road **Refresh** button. See `/workspace/lrts-audit/site/HANDOFF.md`. After it is live, copy it over `late-rts-codeblock.html` so `onroad-verify.js` checks the live page's own selection code.

## Why Refresh looked dead (found earlier)
Nothing answered Refresh requests: RequestStatus has only its header. With this kit each run marks satisfied live requests `done`, so the page's "Refresh requested ... pulling Cortex now" note clears.

## Known limits
- The in-app navigation that opens each route's detail has now worked on real Cortex for both stations (tonight's runs), but a Cortex change could break it; the brief says to stop and report if details stay at 0.
- Map dots are at the route center: no stop coordinates or GPS come through Cortex (see the legend fix in the draft).
- The Snapshots tab grows about 190 KB per day. `onroad-post.sh` lists rows older than 2 days; delete them occasionally.
