# BRDZ Ops Center: daily routine specs (v2, Dec 8 2026 ~11:25 AM ET)

Clifford (t110u, Dec 8 10:38 AM ET): "All of these tools should be ones that continue on every day … ongoing projects."
All crons are 5-field, America/Detroit (ET), no end date. Every routine ends quietly on no-route days (Jul 4, Thanksgiving, Dec 25, Dec 26, Jan 1).
Each "Saved prompt" block below is the exact text to paste. Previous draft: `SPECS.v1-1050.md`.

## Routine list
| # | Name | Cron (America/Detroit) | Saved prompt | Ready? |
|---|---|---|---|---|
| 1 | Morning Count + Late RTS pre-loadout DII5 (daily) | `20 8 * * *` | §1 | Yes. Watch the first runs (no scripted count pipeline) |
| 2 | Morning Count + Late RTS pre-loadout DII4 (daily) | `20 9 * * *` | §2 | Yes, same caveat |
| 3 | EDV morning map DII5 (daily) | `40 8 * * *` | §3 | Yes (edv-prep/post tested, 21/21) |
| 4 | EDV morning map DII4 (daily) | `40 9 * * *` | §4 | Yes |
| 5 | EDV revision watch (daily) | `0,15,30,45 9-11 * * *` | §5 | Yes |
| 6 | DVIC 90-second check (daily) | `0,30 10-14 * * *` | §6 | Yes, but the first live capture is unproven for DII4 (see notes) |
| 7 | (existing) Discord DII4 morning, 11:44 ET | unchanged `44 11 * * *` | §7, replacement prompt | Yes (pre-post.js tested, 12/12) |

## Shared browser timeline (ET)
| Time ET | Job | Lock job name |
|---|---|---|
| 8:20 to about 8:50 | Morning Count + pre-loadout DII5 | `morning-count-DII5` (renew once around 8:40) |
| 8:40 to 9:15 + wait | EDV DII5 (Slack check needs no lock; the browser trip takes about 12 min) | `edv-DII5` |
| 9:20 to about 9:50 | Morning Count + pre-loadout DII4 | `morning-count-DII4` |
| 9:44 to about 9:56 | Discord DII5 morning (existing; reuses the 8:50 pre row, no capture) | `morning-DII5` |
| 9:40 to 10:15 + wait | EDV DII4 | `edv-DII4` |
| 9:00 to 11:45, every 15 min | EDV revision watch (browser only when a newer file exists) | `edv-rev-<ST>` |
| 10:30 to 14:30, every 30 min | DVIC check (5 min per station) | `dvic-check` |
| 11:44 to about 11:58 | Discord DII4 morning (existing) | `morning-DII4` |
| 12:01 to 23:46, every 15 min | Late RTS on-road (existing; waits up to 10 min) | its own |
Lock commands (every browser routine): `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job <job> --wait-min 30` in the background (Shell block_until_ms 0), then AwaitShell pattern `LOCK (ACQUIRED|TIMEOUT)` (repeat up to 3 times); `... renew --job <job>` if you hold it past 20 min; ALWAYS `... release --job <job>`. Clifford would rather run late than skip.

## Shared hard rules (already pasted into every prompt below)
Cortex read-only; the Amazon channels are read-only; no posts in Slack, Discord or texts; no Squarespace; no secrets or KEY/SHARED_KEY; never invent numbers; stop at a sign-in wall; silent on success.

---
## §1 Morning Count + Late RTS pre-loadout DII5
Name `Morning Count + Late RTS pre-loadout DII5 (daily)`. Cron `20 8 * * *`, timing exact.
Decision: the pre-loadout is folded in (the practice run's step 3b), using the capture that worked live on Dec 8 (`pre-prep.js`/`pre-build.js`) plus `pre-post.js` for the sheet row. Why: it is one browser trip while Cortex is open and routes have just stabilized; the row lands about 8:50, before loadout; and the 9:44 Discord DII5 run reuses it (it accepts a pre row under 90 min old) instead of capturing a second time. Backup writer: the Discord morning runs (§7).
Saved prompt:
```
BRDZ Morning Route & Shift Count for station DII5, plus today's Late RTS pre-loadout row. Clifford Stumme asked for this to run every day with no end date. The Morning Count report is an on-demand page Dispatch opens in the password-protected Big Red Operations Center (#/dispatch/morning-count). It reads Google Sheet "BRDZ Morning Count Data" (1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs, tab DII5), so appending rows to that tab is how the report gets filled.

Today = the current date in America/New_York as YYYY-MM-DD, computed in a script at run time. If today is Jul 4, Thanksgiving, Dec 25, Dec 26 or Jan 1, end quietly.
Station facts: serviceAreaId ee398185-5f7b-4242-b63b-7defc3651b01; time zone America/New_York (ET); BRDZ companyId 46b0bb24-be3c-42d9-8fac-125a799bfdd8; Amazon channel #dii5-brdz (C0AF27EULAY), READ ONLY. The box Chrome is already signed in to logistics.amazon.com.
Privacy: only COUNTS go to the Morning Count sheet. Never return, write or report driver names or IDs; delete page variables that held roster data.

A. No browser first. With the BRDZ Robot Slack connector (read only) read #dii5-brdz from local midnight. A reductions notice is a message from Amazon staff (not BRDZ Dispatch U0AFY7YF0N6, BRDZ Dii4 Dispatch U0BTS74AJQM or BRDZ Robot U0CA03CK0J2) saying whether reductions will or will NOT be used as flex routes, added to the adhoc/crash, or recycled. Keep each notice's time (ET) and a paraphrase under 15 words with no names. Ignore BRDZ questions, bot posts and file posts.
B. Take the shared browser lock: node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job morning-count-DII5 --wait-min 30 (in the background, then AwaitShell for LOCK ACQUIRED or LOCK TIMEOUT). On LOCK TIMEOUT write a routes row whose notes say "Needs attention: browser busy, no reading" and continue with the reductions checks only.
C. Roster, before 8:30 (ONE computerUse subagent, read-only): open https://logistics.amazon.com/scheduling/calendar-view/week?date=<today>&serviceAreaId=ee398185-5f7b-4242-b63b-7defc3651b01 , close any popup, and in the Console fetch /schedulingV2/home/api/v4/rosters?fromDate=<today>&serviceAreaId=ee398185-5f7b-4242-b63b-7defc3651b01&toDate=<today> (credentials include). For each person: work blocks = reservationsMap[today], shifts = shiftAssignmentsMap[today]. drivers = distinct people with a work block and/or a shift with shiftPosition DRIVER; bud = trimmed shiftName "BUD" (any case); lead_da = "Lead DA"; training = "Training"; van_maintenance = shiftName starting with "Van Maintenance". Return only the numbers and a tally of shift names. If the fetch fails, count today's column on the page (counts only). If shift names no longer map, leave those cells blank and note it. A shift type nobody has = 0.
D. Routes at 8:30, 8:35, 8:40 and 8:45 ET: open https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=<today>&serviceAreaId=ee398185-5f7b-4242-b63b-7defc3651b01 , confirm the header says DII5, and IMMEDIATELY after navigating install a hook on window.fetch and XMLHttpRequest.prototype.open that keeps the JSON of any 'route-summaries' response. From rmsRouteSummaries keep BRDZ's companyId and count TOTAL, CX and AmFlex add-ons (AX/AV codes). Never call the signed route API yourself. If the hook gets nothing, use the page header count and note "header count only". Also re-read the roster at 8:45 (did it change?).
E. Late RTS pre-loadout, right after the 8:45 reading and still holding the lock. Work in /workspace/brdz-discord-efficiency:
   1. Read the DII5 sign-out sheet TODAY tab with the Sheets connector read_range (read only): spreadsheetId 1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0, ranges [{"sheet":"TODAY"}], maxChars 250000, write_to_file true. Check "truncated": false and save it as data/raw/DII5-signout-TODAY.csv. Run node scripts/make-ctx.js DII5.
   2. node scripts/pre-prep.js DII5, then give the full text of the PRE-BRIEF file it writes to ONE computerUse subagent, then node scripts/pre-build.js DII5 (exit 4 REFUSED: retry pre-prep + subagent + pre-build once).
   3. node /workspace/ops-center-build/late-rts/pipeline/pre-post.js DII5. Exit 0: make the write_range call it prints (spreadsheet 1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg, sheet Snapshots, parseInput false, values "$file:<values file>") exactly once, then run pre-post.js DII5 --verify. Exit 6 = already written, fine. Exit 4 = refused: write nothing and note why.
   If the capture fails twice, skip step 3 and note it. Never write a guessed row.
F. Release the lock: node /workspace/brdz-discord-efficiency/scripts/browser-lock.js release --job morning-count-DII5. Always, even after a failure. If you still hold it at 8:40, run browser-lock.js renew --job morning-count-DII5 once.
G. Reductions checks at 8:40, 8:50 and 9:00 ET: repeat step A (Slack connector, no browser).
H. Sheet rows. Before each append, read tab DII5 and skip a row whose date + update_time_local + update_type already exists. Append one row per update with the Sheets connector (parseInput false), columns in this order:
   date (text "<today>"), update_time_local ("8:30"), update_type ("routes" for the 8:30/8:35/8:40/8:45 route + roster updates; "reductions" for the 8:40/8:50/9:00 checks), routes, drivers, bud, lead_da, training, van_maintenance, reductions (only on reductions rows: each notice as "<h:mm> ET – <paraphrase>" joined with "; ", or "No reduction notices yet"), notes (short, no names, e.g. "Needs attention: header count only, CX/AmFlex split not readable", "No new notices since 8:40").
   Leave any unknown number blank. Never write any other tab or sheet. If a write fails, note it and continue.
Close the Cortex tabs you opened.

HARD RULES: Cortex is read-only (never click Save, Submit, Assign, Unassign, Edit, Delete or Ground). #dii5-brdz (C0AF27EULAY) and #ext-dii4-brdz (C0BHHGLTVSA) are READ-ONLY: never post, reply, react or draft there. Never post in Slack or Discord and never send texts. Never open or edit the live Squarespace site. Never print, copy or edit secrets, KEY/SHARED_KEY, API keys, tokens or passwords; never type a password. Never invent numbers. No driver names in the Morning Count. If a login page, account picker or captcha appears, stop that step, release the lock, write nothing guessed and tell Clifford here right away.

Reporting: stay silent when every update was written and nothing needs attention. Otherwise send Clifford ONE short message here (counts only): any row marked "Needs attention", any failed or missed step (lock timeout, sign-in wall, write error, pre-loadout not written), and, if Amazon posted a reductions notice, one line with its time and paraphrase so Dispatch can act on it.
```

## §2 Morning Count + Late RTS pre-loadout DII4
Name `Morning Count + Late RTS pre-loadout DII4 (daily)`. Cron `20 9 * * *` (8:20 CT), timing exact.
Saved prompt = §1 with these exact substitutions (make them before pasting):
- "station DII5" → "station DII4"; tab `DII5` → `DII4`; America/New_York (ET) → America/Chicago (CT); every "ET" time label → "CT".
- serviceAreaId `ee398185-5f7b-4242-b63b-7defc3651b01` → `010acaed-66b1-44e8-983f-2165ee4604e3`; "header says DII5" → "header says DII4 - Crown Point".
- Amazon channel "#dii5-brdz (C0AF27EULAY)" in A → "#ext-dii4-brdz (C0BHHGLTVSA)".
- Lock job `morning-count-DII5` → `morning-count-DII4`; "renew … at 8:40" → "at 8:40 CT".
- Sign-out sheet `1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0` → `1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk`; `DII5-signout-TODAY.csv` / `make-ctx.js DII5` / `pre-prep.js DII5` / `pre-build.js DII5` / `pre-post.js DII5` → DII4.
- Reductions checks "8:40, 8:50 and 9:00 ET" → "8:40, 8:50 and 9:05 CT" (step G and the update_type list in H).
- Add after F: "Release the lock right after step E: the Discord DII5 morning job is waiting for the browser at 9:44 ET."
Note: the DII4 pre row (about 9:50 ET) is more than 90 min old at the 11:44 ET Discord DII4 run, so that run recaptures and, with §7, overwrites the row with fresher stand-up matches.

## §3 EDV morning map DII5
Name `EDV morning map DII5 (daily)`. Cron `40 8 * * *`, timing exact.
Saved prompt:
```
BRDZ EDV Mileage Map + charge check for DII5. Clifford Stumme asked for this to run every day with no end date. It fills the Operations Center EDV map (Google Sheet "BRDZ EDV Data" 1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw, tab DII5). Rules: /workspace/ops-center-build/edv-map/ROUTINE.md. Work in /workspace/ops-center-build/edv-map/pipeline.

Today = current date in America/New_York. No-route day (Jul 4, Thanksgiving, Dec 25, Dec 26, Jan 1): end quietly.
1. No browser. With the BRDZ Robot Slack connector slack_read_channel (read only, detailed format) read #dii5-brdz (C0AF27EULAY) since local midnight and find the file BRDZ_Sendout_<today>.xlsx (it usually arrives about 8:55 ET). Note its file id and posted time (ISO with offset). Not there: re-check every 3 minutes until 9:15 ET. Still not there at 9:15: stop, take nothing, tell Clifford in one line.
2. Take the browser lock: node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job edv-DII5 --wait-min 30 (in the background, then AwaitShell for LOCK ACQUIRED / LOCK TIMEOUT). On LOCK TIMEOUT tell Clifford the EDV map was missed and end.
3. node edv-prep.js --file "DII5=<fileId>|<file name>|<postedAt ISO>". Give the full text of the EDV-BRIEF.md it prints to ONE computerUse subagent (Slack download, Cortex routes if needed, Cortex Fleet, FleetOS; limit 25 minutes; FleetOS sign-in only via vault login 8168076 and the sign-in skill).
4. Release the lock: node /workspace/brdz-discord-efficiency/scripts/browser-lock.js release --job edv-DII5 (always, even after a failure).
5. node edv-post.js DII5.
   - Exit 3: read the sign-out TODAY tab exactly as it prints (Sheets connector read_range, read only, write_to_file true), copy the result file to the path it prints, and run edv-post.js DII5 again.
   - Exit 0: make the write_range call it prints exactly once (parseInput false, values "$file:…"), then node edv-post.js DII5 --verify.
   - Exit 6 (already published), exit 7 (not yet: no EDV miles in the file) or exit 4 (refused): write nothing. For exit 7, keep checking Slack for a newer file until 9:15 ET and repeat steps 2–5 with it.
6. Always finish with node edv-post.js --cleanup (deletes the xlsx that holds driver names, the edv-*.json downloads and the work files, and stops the server).

HARD RULES: Cortex is read-only (never click Save, Submit, Assign, Unassign, Edit, Delete or Ground). #dii5-brdz (C0AF27EULAY) and #ext-dii4-brdz (C0BHHGLTVSA) are READ-ONLY: never post, reply, react or draft there. Never post in Slack or Discord and never send texts. Never open or edit the live Squarespace site. Never print, copy or edit secrets, KEY/SHARED_KEY, API keys, tokens or passwords; never type a password. Never invent numbers. FleetOS: never start or stop charging. On a Slack or Cortex sign-in page, stop, release the lock, write nothing and tell Clifford here.

Reporting: silent on success. One short message here only for a failure, give-up, sign-in wall, or a SUMMARY line showing fileOnly/cortexOnly mismatches or charge unavailable (route codes and counts only).
```

## §4 EDV morning map DII4
Name `EDV morning map DII4 (daily)`. Cron `40 9 * * *` (8:40 CT), timing exact.
Saved prompt = §3 with these exact substitutions:
- tab DII5 → DII4; "America/New_York" → "America/Chicago"; lock job `edv-DII5` → `edv-DII4`; `edv-post.js DII5` → `edv-post.js DII4`.
- Step 1 becomes: "…read #ext-dii4-brdz (C0BHHGLTVSA) since local midnight and collect EVERY file named BRDZ Wave Sheets <MM-DD-YY>.xlsx posted today (DII4 often posts a Cycle 0 TX sheet first, then a Cycle 1 CX sheet with the same name). Tell them apart by file id and posted time. Re-check every 3 minutes until 9:15 AM CT (10:15 ET)."
- Step 3 becomes: "node edv-prep.js with one --file "DII4=<fileId>|<file name>|<postedAt ISO>" per same-named wave sheet posted today" (edv-post uses the newest one that has EDV rows with Planned Miles).
- Exit 7 = only a TX/no-miles sheet so far: "keep checking until 9:15 AM CT for the CX sheet".

## §5 EDV revision watch
Name `EDV revision watch (daily)`. Cron `0,15,30,45 9-11 * * *`, timing exact.
Saved prompt:
```
BRDZ EDV map revision watch (Clifford asked for the EDV maps to run daily). Work in /workspace/ops-center-build/edv-map/pipeline. For each station still inside its revision window (DII5 until 10:30 AM ET, DII4 until 10:30 AM CT) that already has today's row in "BRDZ EDV Data" (1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw, tab DII5 / DII4; read it with the Sheets connector read_range, read only):
1. Read the row's json miles.fileId and miles.postedAt. With the BRDZ Robot Slack connector (read only) look for a miles file in that station's Amazon channel (DII5: BRDZ_Sendout_<today>.xlsx in #dii5-brdz C0AF27EULAY; DII4: BRDZ Wave Sheets <MM-DD-YY>.xlsx in #ext-dii4-brdz C0BHHGLTVSA) posted LATER than postedAt with a different file id. None: end quietly (no browser).
2. If one exists: take the lock (job edv-rev-<ST>), node edv-prep.js --file "<ST>=<new fileId>|<name>|<postedAt ISO>", ONE computerUse subagent with the brief, release the lock, node edv-post.js <ST> (it builds revision+1 and overwrites today's row), make the printed write_range call once, node edv-post.js <ST> --verify, node edv-post.js --cleanup. Exit 7 (TX-only or no miles) or 6: write nothing; a TX-only file never replaces a published CX map.
Same HARD RULES as the EDV morning routine: Cortex read-only; the Amazon channels are read-only; never post in Slack or Discord or send texts; never touch Squarespace; never print secrets or type a password; never invent numbers; on a sign-in page, stop, release the lock and tell Clifford.
Reporting: silent unless a revision was published (one line: station, Update N, file time) or a revision run failed (the earlier map stays).
```

## §6 DVIC 90-second check
Name `DVIC 90-second check (daily)`. Cron `0,30 10-14 * * *`, timing exact. Windows from dvic/SENDER-ROUTINE.md: DII5 10:30, 11:00, 11:30, 12:00, 12:30 ET; DII4 11:30 AM to 1:30 PM CT (12:30 to 2:30 PM ET). Out-of-window fires (10:00, after 2:30) end at prep exit 2 with no browser.
Saved prompt:
```
BRDZ DVIC 90-second automatic check. Clifford Stumme asked for this to run every day with no end date. It fills the Operations Center DVIC card from Google Sheet "BRDZ DVIC Data" (1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M, tabs Status, Rows_DII5, Rows_DII4). Rules: /workspace/ops-center-build/dvic/SENDER-ROUTINE.md section B. Work in /workspace/ops-center-build/dvic/pipeline.
1. Take the browser lock: node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job dvic-check --wait-min 30 (in the background, then AwaitShell for LOCK ACQUIRED / LOCK TIMEOUT). On LOCK TIMEOUT, for each station that was due run node dvic-post.js <ST> --fail "browser busy, check skipped", make its Status write, and end.
2. node dvic-prep.js --auto. Exit 2 (nothing due or a no-route day): release the lock and end quietly. Exit 0: it prints STATIONS and a brief; give the full text of DVIC-BRIEF.md to ONE computerUse subagent (read-only Cortex, about 5 minutes per station).
3. Release the lock: node /workspace/brdz-discord-efficiency/scripts/browser-lock.js release --job dvic-check (always, even after a failure; the Late RTS run at :01/:31 is waiting).
4. For each station in STATIONS (DII5 first): node dvic-post.js <ST>. Exit 0: make the write_range calls it prints IN ORDER, each exactly once (Rows_<ST> first, then Status; parseInput false, values "$file:…"), then node dvic-post.js <ST> --verify. Exit 4 (refused): run node dvic-post.js <ST> --fail "<the reason it printed>" and make its one Status write.
5. Always finish with node dvic-post.js --cleanup (captures hold driver names).
Never read or write the "BRDZ DVIC Requests" sheet or RequestStatus in this routine, and never send texts: texting is a separate, unapproved routine.

HARD RULES: Cortex is read-only (never click Save, Submit, Assign, Unassign, Edit, Delete or Ground). #dii5-brdz (C0AF27EULAY) and #ext-dii4-brdz (C0BHHGLTVSA) are READ-ONLY. Never post in Slack or Discord and never send texts. Never open or edit the live Squarespace site. Never print, copy or edit secrets, KEY/SHARED_KEY, API keys, tokens or passwords; never type a password. Never invent numbers. On a Cortex sign-in page, stop, release the lock, write a --fail Status row ("Cortex sign-in needed") and tell Clifford here.

Reporting: silent on success. One short line here for a failed check (station + reason); don't repeat the same failure from the previous run today.
```

## §7 Replacement prompt for the existing Discord DII4 morning routine (11:44 ET), with the backup pre-loadout write
Change: new step 6 (no browser, after the lock is released). It writes the DII4 Late RTS pre row from the snapshot this run used, overwriting the 9:50 Morning Count row with fresher stand-up matches, or filling it if the morning run failed. Everything else is unchanged from `prompts/b-dii4-morning.txt`. (The same step 6 with DII5 can be added to the DII5 9:44 prompt; there pre-post.js usually prints exit 6, already written.)
Saved prompt:
```
BRDZ Discord efficiency: DII4 morning post (route plan + red-heart opt-in), plus reading the DII5 sign-ups, plus the backup Late RTS pre-loadout write. Clifford Stumme asked for this to run every day. The target post time is 10:51 AM CT (11:51 AM ET), and this routine fires at 11:44 AM ET. The DII5 opt-in deadline (11:15 AM ET) has passed by then, so this same browser trip also reads the DII5 red-heart reactions.

Work in /workspace/brdz-discord-efficiency and follow RUNBOOK.md section 2 exactly (station DII4).
1. No-browser prep: run node scripts/other-names.js --fetch, then node scripts/eff.js routeplan --station DII4 --auto. If it exits 6 (NEED CAPTURE), read the DII4 sign-out sheet's TODAY tab with the Google Sheets connector read_range (read-only, RUNBOOK 2.2 step 1), save it as data/raw/DII4-signout-TODAY.csv, and run node scripts/make-ctx.js DII4.
2. Take the shared browser lock: run node scripts/browser-lock.js acquire --job morning-DII4 --wait-min 30 in the background, then AwaitShell for "LOCK ACQUIRED" or "LOCK TIMEOUT". If the Late RTS run or another job holds the browser, wait for it; Clifford would rather this run late than skip. On LOCK TIMEOUT, don't use the browser: tell Clifford in one line that the DII4 morning post was missed, and end. The DII5 sign-up read will then happen in the next Late RTS run.
3. Only if step 1 said NEED CAPTURE: run node scripts/pre-prep.js DII4, hand the full text of the PRE-BRIEF file it writes to ONE computerUse subagent (Cortex route list only, read-only), then run node scripts/pre-build.js DII4. If it is REFUSED, retry once. If it fails again, don't post the route plan: run node scripts/eff.js record --station DII4 --what routePlan --status failed --note "capture failed", tell Clifford in one line, and still continue with step 4, which then posts only the opt-in (and the DII5 read).
4. Run node scripts/discord-tasks.js morning DII4. It prints DISCORD BRIEF: <file> and AFTER: lines. (NOTHING TO POST means it's already done: release the lock and go to step 6.) The brief has T1 (route plan), T2 (the opt-in as its own final message, right under the table) and T3 (read the ❤️ reactors on today's DII5 opt-in) when each is due. If it is still before 11:51 AM ET, wait until 11:51. Then hand the brief's full text to ONE computerUse subagent.
5. Run the AFTER: commands that match what the subagent reported: record the posts and the DII4 opt-in message id, and for T3 run reactors.js plus eff.js enroll for DII5. Then always run node scripts/discord-tasks.js finish and node scripts/browser-lock.js release --job morning-DII4, even after a failure.
6. Backup Late RTS pre-loadout write (no browser; do it after the lock is released, and only if data/snap-DII4-<today>-pre.json exists, with today in America/Chicago): run node /workspace/ops-center-build/late-rts/pipeline/pre-post.js DII4.
   - Exit 0: make the write_range call it prints exactly once (Google Sheets connector, spreadsheet 1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg, sheet Snapshots, the cells it prints, values "$file:<values file>", parseInput false), then run pre-post.js DII4 --verify.
   - Exit 6 (already written) or exit 4 (refused: stale, wrong date, or the sheet already has a newer row): write nothing; that's fine.
   This step never touches live rows and must never delay or change the Discord posts.

Hard rules:
- Post only the files named in the brief, only in BIG RED DII4 > #🕗-efficiency-aka-daily-progress, as BRDZ Robot. In the DII5 channel only read reactions (View Reactions, red heart tab); never post, react or click reaction pills there. Never post anywhere else: no Slack, no other channel, no DMs, and never send texts.
- Cortex is read-only: never click Save, Assign, Unassign or Edit.
- If Discord or Cortex shows a sign-in page, stop, release the lock, and report through WakeParent. Never type, read or print a password; sign-in goes through the vault and the sign-in skill only.
- Never print, copy or edit KEY/SHARED_KEY, any API key, token or password. Don't open or edit the live Squarespace page.
- Never invent numbers, and never post a guessed or partial table as if it were complete.
- Never post anything twice. If the brief or a guard says it's already there, don't repost. If the read-back shows a duplicate, don't delete anything; tell Clifford the message ids.
- Write only the one Snapshots row that pre-post.js prints in step 6; never touch the live rows or any other sheet.

Reporting: send Clifford, here in this Grok Bot chat, the ONE-LINE that eff.js enroll prints for DII5 (who signed up and anyone who couldn't be matched). Otherwise stay silent when everything worked. Only when something fails (missed post, capture refused twice, partial post, duplicate, failed reaction read, or a step 6 write or verify error) add one short line saying what and why.
```

---
## Tools these prompts use (built and tested Dec 8, on the box only)
| Tool | Tests |
|---|---|
| `late-rts/pipeline/pre-post.js` (pack + target row + `--verify`; refuses stale/wrong/live/older; exit 6 if identical) | `late-rts/test/pre-post/pre-post.test.sh`: 12/12. Live dry run on the real sheet: DII5 exit 6 (row 6 already identical), `--verify` OK |
| `edv-map/pipeline/edv-prep.js`, `edv-post.js`, `edv-lib.js` | `edv-map/test/edv-pipeline.test.sh`: 21/21 (Dec 7 data reproduces the dry-run snapshots) |
| `dvic/pipeline/dvic-prep.js`, `dvic-post.js`, `dvic-lib.js`, `capture-dvic.template.js` | `dvic/test/dvic-pipeline.test.sh`: 19/19 (Dec 7 capture → 15 pre-trips / 74 not inspected / 88 routes, same as the dry run). Live header check against the real DVIC sheet passes (read only) |
DVIC sheet format: unchanged. dvic-post writes exactly the `STATUS_HEAD`/`ROWS_HEAD` layout the live DVIC card reads (one Status row per station, replaced; the card uses the last Status row for the station and the Rows with its check_id). **No Puddleglum change needed.**

## Not ready / watch
- DVIC: the capture script was proven live only for DII5 (Dec 7). The DII4 version is the same script with DII4's service area and CT filled in; its first live run is unproven. If DII4 shows 0 pre-trips, dvic-post refuses and writes a failed Status row (safe).
- Morning Count: the count steps are still in-prompt (no script), and they failed partly on Dec 7 (roster fetch, route hook). Watch the first two days.
- The full verbatim Dec 7 practice prompt was not available (README-for-drafter.md holds only the summary). §1 is self-contained and keeps every fact from that summary, the readable parts of the practice prompt and Claude's Task 1. Paste the verbatim prompt if you want a line-by-line diff.
- EDV collects FleetOS separately in each station run (about 5 min each). It could be shared later.

## Removed from the Dec 7 practice prompt
The hard-coded "Monday Dec 7, 2026" / "2026-12-07"; the "PRACTICE RUN / SUPERVISED DRY RUN" labels; the full report to chat after 9:00 (code blocks + portal link); the comparison with Claude's #dispatch-support post; the "step 3b files saved" log item (step E now writes the real row); the bounded one-day lifetime.

## Daily summary
Not recommended: the page is the summary. Kept: a one-line reductions notice, because nobody posts it to #dispatch-support any more.

## Claude's original spec still not covered
Task 1 Slack posts (morning count, route-count update, reductions update) are intentionally dropped. Task 2/3 Slack map images are replaced by the portal. Task 4 #dvic-updates report is replaced by the portal; the DVIC request/text routine is not specced (texts not approved). Tasks 5 (Mentor), 6 (DII4 on-road replies), 9 (shift swaps), 10 (writeups), 11 (DII4 VSA check), 12 (driver tracker) and 13 (on-request pulls) are not covered. Late RTS pre-mode Refresh requests are still ignored.
