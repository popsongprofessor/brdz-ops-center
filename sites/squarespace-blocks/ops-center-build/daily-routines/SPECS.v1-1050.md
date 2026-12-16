# BRDZ Ops Center — daily routine specs (draft by Lucy executor, Dec 8 2026, 10:50 AM ET)

Clifford (Dec 8, 10:38 AM ET): "All of these tools should be ones that continue on every day … ongoing projects."
All crons are 5-field, America/Detroit (ET). No end date. Every routine skips no-route days (Jul 4, Thanksgiving, Dec 25, Dec 26, Jan 1).

## Shared browser schedule (ET) — who holds runs/LOCK.json when
| Time ET | Job | Browser |
|---|---|---|
| 8:20–~8:50 | Morning Count + pre-loadout DII5 | own lock `morning-count-DII5` (renew once ~8:40) |
| 8:40–9:15 (+ lock wait) | EDV DII5 | lock only for download + Fleet + FleetOS (~8–10 min), normally after 8:50 |
| 9:20–~9:50 | Morning Count + pre-loadout DII4 | own lock `morning-count-DII4` |
| 9:44–~9:56 | Discord DII5 morning (existing) | waits for the lock; pre row from 8:50 is <90 min old → no capture needed |
| 9:40–10:15 (+ lock wait) | EDV DII4 | lock after Discord DII5 frees it |
| 9:00–11:45 every 15 | EDV revision watch | browser only if a newer miles file exists |
| 10:30–14:30 every 30 | DVIC auto check | ≤6 min per run |
| 11:44–~11:58 | Discord DII4 morning (existing) | |
| 12:01→23:46 every 15 | Late RTS on-road (existing) | waits ≤10 min for the lock |
Every browser routine: `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job <job> --wait-min 30` (Shell block_until_ms 0, then AwaitShell pattern `LOCK (ACQUIRED|TIMEOUT)`), `renew` if holding >20 min, and ALWAYS `release --job <job>`. Do all no-browser work before taking the lock. Clifford prefers late over skipped: on LOCK TIMEOUT tell him which step was missed.

## Hard rules (paste into every prompt — already included below as HARD RULES)
HARD RULES: Cortex is read-only (never click Save, Submit, Assign, Unassign, Edit, Delete, Ground). #dii5-brdz (C0AF27EULAY) and #ext-dii4-brdz (C0BHHGLTVSA) are READ-ONLY: never post, reply, react or draft there. Never post in Slack, Discord, or send texts (no Quo, no Google Messages). Never open or edit the live Squarespace site. Never print, copy or edit secrets, KEY/SHARED_KEY, API keys, tokens or passwords; never type a password. Never invent numbers: unknown = blank + a note. If any site shows a sign-in page, account picker or captcha: stop that step, release the lock, write nothing guessed, and tell Clifford in this chat. Silent on success unless the spec says otherwise. Times are station-local (DII5 ET, DII4 CT).

---
## 1. Morning Count + Late RTS pre-loadout — DII5
- Name: `Morning Count + Late RTS pre-loadout DII5 (daily)` · Cron `20 8 * * *` · timing exact.
- Decision: the Late RTS pre-loadout is FOLDED IN (the practice "step 3b"), but using the capture that worked live on Dec 8 (`brdz-discord-efficiency/scripts/pre-prep.js` + `pre-build.js`), not the hand capture that failed on Dec 7. Why: one browser trip while Cortex is already open and routes are stable (8:45); the pre row lands ~8:50 so dispatch sees it before loadout; the 9:44 Discord DII5 run then reuses it (`eff.js routeplan --auto` accepts a Late RTS pre row <90 min old) instead of a second capture. Fallback: if this step fails, the Discord morning run still captures (see §7 add-on, which also writes the row).
- Saved prompt:
```
BRDZ Morning Route & Shift Count for station DII5, every day. Clifford Stumme asked for this to run daily with no end date. It fills the Operations Center "Morning Route & Shift Count" report, which reads Google Sheet "BRDZ Morning Count Data" (1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs, tab DII5); then it writes today's Late RTS pre-loadout row.

Today = the current date in America/New_York (YYYY-MM-DD), computed at run time in a script. If today is Jul 4, Thanksgiving, Dec 25, Dec 26 or Jan 1, end quietly.
Station facts: serviceAreaId ee398185-5f7b-4242-b63b-7defc3651b01; BRDZ companyId 46b0bb24-be3c-42d9-8fac-125a799bfdd8; time zone ET; Amazon channel #dii5-brdz C0AF27EULAY (read only). Box Chrome is signed in to logistics.amazon.com.

Privacy: only COUNTS go to the sheet. Never write driver names or IDs; delete page variables holding roster data.

A. No-browser first: read #dii5-brdz from local midnight with the BRDZ Robot Slack connector (read only) for a reductions announcement from Amazon staff (not BRDZ accounts U0AFY7YF0N6, U0BTS74AJQM, U0CA03CK0J2) about whether reductions will/won't be used as flex, added to adhoc, or recycled. Keep each notice's time (ET) and a paraphrase under 15 words, no names.
B. Take the browser lock (job morning-count-DII5, wait up to 30 min) per /workspace/brdz-discord-efficiency/RUNBOOK.md 1.1.
C. Roster (by 8:30): one computerUse subagent opens https://logistics.amazon.com/scheduling/calendar-view/week?date=<today>&serviceAreaId=<SA> and runs in the Console a same-origin fetch of /schedulingV2/home/api/v4/rosters?fromDate=<today>&serviceAreaId=<SA>&toDate=<today>. Count: drivers = distinct people with a work block (reservationsMap[today]) and/or a shift with shiftPosition DRIVER; bud = shiftName "BUD"; lead_da = "Lead DA"; training = "Training"; van_maintenance = shiftName starts "Van Maintenance". Return numbers + the shift-name tally only. If the fetch fails, read today's column on the page (counts only); if shift names don't map, leave those cells blank and note it.
D. Routes at 8:30, 8:35, 8:40, 8:45 ET: open https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=<today>&serviceAreaId=<SA>, confirm the header says DII5, install a hook on fetch/XMLHttpRequest for 'route-summaries' IMMEDIATELY after navigating, keep routes with BRDZ's companyId, count TOTAL (CX + AmFlex AX/AV). If the capture fails, use the page header count and note "header count only". Never call the signed route API yourself.
E. Late RTS pre-loadout (right after the 8:45 reading, same lock): in /workspace/brdz-discord-efficiency run: read the DII5 sign-out TODAY tab (Sheets connector read_range, spreadsheet 1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0, sheet TODAY, maxChars 250000, check truncated false) → save as data/raw/DII5-signout-TODAY.csv → node scripts/make-ctx.js DII5 → node scripts/pre-prep.js DII5 → give out/<today>/PRE-BRIEF-DII5.md to ONE computerUse subagent → node scripts/pre-build.js DII5 (exit 4 = retry once). Then node /workspace/ops-center-build/late-rts/pipeline/pre-post.js DII5 (prints the write_range call; see §8) → write it to "BRDZ Late RTS Data" Snapshots with write_range parseInput false → node /workspace/ops-center-build/late-rts/pipeline/pre-post.js DII5 --verify. If the capture fails twice, skip E and note it; never write a guessed row.
F. Release the lock (browser-lock.js release --job morning-count-DII5) — always, even after a failure. Renew once at ~8:40 if still holding.
G. Reductions checks at 8:40, 8:50, 9:00 ET (Slack connector, no browser): append a reductions row each time.
H. Sheet rows: append one row per update to tab DII5 with the Sheets connector (append_rows / write_range, parseInput false): date (text YYYY-MM-DD), update_time_local ("8:30"), update_type ("routes" at 8:30/8:35/8:40/8:45; "reductions" at 8:40/8:50/9:00), routes, drivers, bud, lead_da, training, van_maintenance, reductions (only on reductions rows: paraphrases joined "; " with time, or "No reduction notices yet"), notes (short, no names; start with "Needs attention: <why>" when a number is missing or header-only). Blank for unknowns. Never write any other tab or sheet. Before appending, read the tab and don't duplicate a row for the same date+time+type.

HARD RULES: Cortex is read-only (never click Save, Submit, Assign, Unassign, Edit, Delete, Ground). #dii5-brdz (C0AF27EULAY) and #ext-dii4-brdz (C0BHHGLTVSA) are READ-ONLY. Never post in Slack, Discord, or send texts. Never open or edit the live Squarespace site. Never print, copy or edit secrets, KEY/SHARED_KEY, API keys, tokens or passwords; never type a password. Never invent numbers. No driver names in Morning Count. If a sign-in page appears: stop, release the lock, write nothing guessed, tell Clifford here.

Reporting: silent when every update wrote and nothing needs attention. Message Clifford here (one short message, counts only) when: any row has "Needs attention", a step failed or was missed (lock timeout, sign-in wall, write error, pre-loadout not written), or Amazon posted a reductions notice (one line: time + paraphrase, so dispatch can act).
```

## 2. Morning Count + Late RTS pre-loadout — DII4
- Name `Morning Count + Late RTS pre-loadout DII4 (daily)` · Cron `20 9 * * *` (= 8:20 CT) · exact.
- Prompt: identical to §1 with these substitutions: station DII4; time zone America/Chicago (CT); serviceAreaId 010acaed-66b1-44e8-983f-2165ee4604e3; header "DII4 - Crown Point"; Amazon channel #ext-dii4-brdz C0BHHGLTVSA; tab DII4; lock job morning-count-DII4; sign-out sheet 1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk; reductions checks at 8:40, 8:50, 9:05 CT; release the lock right after the 8:45 CT reading + pre-loadout (the Discord DII5 job waits for it at 9:44 ET). Note: the DII4 pre row (~9:50 ET) is >90 min old at the 11:44 ET Discord DII4 run, so that run will recapture (fine).

## 3. EDV map — DII5
- Name `EDV morning map DII5 (daily)` · Cron `40 8 * * *` · exact.
```
BRDZ EDV Mileage Map + charge check for DII5, every day (Clifford asked for it daily). Follow /workspace/ops-center-build/edv-map/ROUTINE.md. Today = current date in America/New_York. No-route day → end quietly.
1. No browser: with the BRDZ Robot Slack connector (read only) look in #dii5-brdz (C0AF27EULAY) since local midnight for BRDZ_Sendout_<today>.xlsx (it arrives ~8:55 ET). Re-check every 3 min until 9:15 ET; if none, stop and tell Clifford in one line.
2. Take the browser lock (job edv-DII5, wait up to 30 min). ONE computerUse subagent: download that exact file id from Slack web to /home/box/Downloads; open Cortex Fleet and run edv-map/pipeline/collect-cortex-vehicles.js; open the Cortex routes page for today and run collect-cortex-routes.js immediately after navigating (or skip if a today pre-loadout snapshot with route lat/lng exists — then use its routes); last, Rivian FleetOS Vehicle Tracker (100 rows/page) → collect-fleetos.js. FleetOS sign-in only via the vault login 8168076 and the sign-in skill; if that fails use charge unavailable. Release the lock.
3. Copy the xlsx to a temp folder → python3 edv-map/pipeline/read_miles.py DII5 <file> <today>. notYet → re-check until 9:15; exit 2 → stop and notify.
4. Build with edv-map/pipeline/edv-snapshot.js build() (revision 1; see dryrun/2026-12-07/edv/build-and-write.js for the call shape, with today's date) and write one row (date, builtAt, revision, json) to "BRDZ EDV Data" 1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw tab DII5 (overwrite today's row or append; parseInput false). Read it back. Delete the temp folder and the downloaded files.
HARD RULES: (same block as §1). Reporting: silent on success; one short message on failure, give-up, or fileOnly/cortexOnly mismatches (codes and counts only).
```

## 4. EDV map — DII4
- Name `EDV morning map DII4 (daily)` · Cron `40 9 * * *` (8:40 CT) · exact. Same as §3 with: #ext-dii4-brdz C0BHHGLTVSA; file = every `BRDZ Wave Sheets <MM-DD-YY>.xlsx` posted today (tell them apart by file id + posted time; pass all to read_miles.py, which uses the newest one with EDV rows + Planned Miles; TX-only/no miles = notYet); give up 9:15 CT (10:15 ET); tab DII4; lock job edv-DII4.

## 5. EDV revision watch (both stations)
- Name `EDV revision watch (daily)` · Cron `0,15,30,45 9-11 * * *` · exact.
```
For each station still inside its revision window (DII5 until 10:30 AM ET, DII4 until 10:30 AM CT) that already has today's row in BRDZ EDV Data: read that row's json miles.fileId/postedAt; look (Slack connector, read only) for a newer miles file in the station's Amazon channel. If none: end quietly. If one: do §3/§4 steps 2–4 with revision+1. A TX-only/no-miles file is notYet and never replaces a CX map. A failed revision leaves the earlier map; tell Clifford one line. Same HARD RULES.
```

## 6. DVIC automatic check (both stations)
- Name `DVIC 90-second check (daily)` · Cron `0,30 10-14 * * *` · exact. Windows from dvic/SENDER-ROUTINE.md: DII5 10:30, 11:00, 11:30, 12:00, 12:30 ET; DII4 11:30 CT–1:30 CT (= 12:30–2:30 PM ET). Out-of-window runs (10:00, 13:00+ for DII5 etc.) end quietly. At 12:30 ET both stations run, DII5 first.
- **BLOCKER:** the live pipeline does not exist yet. Only `dryrun/2026-12-07/dvic/capture-dvic-DII5.js` (hard-coded DII5 + 2026-12-07) and `run-dryrun.js` (local only) exist. Needed before this routine can be created: (a) a station/date capture template (`dvic/pipeline/capture-dvic.js`, substitute STATION/SA/TZ/FILENAME/STORE/selectedDay), served on 127.0.0.1 like the Late RTS kit; (b) `dvic-post.js ST [--fail reason]` → computeSnapshot(trigger auto) → values for Rows_<ST> (clear tail rows) then the station's Status row, printed as write_range calls; (c) cleanup deleting captures (they hold names). Prompt once built:
```
DVIC automatic check (Clifford asked for it daily). Follow /workspace/ops-center-build/dvic/SENDER-ROUTINE.md section B. Decide in-window stations from the current time. For each: take the browser lock (job dvic-<ST>, wait ≤30 min); ONE computerUse subagent loads the station's Cortex routes page and pastes the capture script (≤6 min browser time); release the lock; run dvic-post.js ST; write Rows_<ST> FIRST then Status to "BRDZ DVIC Data" 1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M (parseInput false); read back. Failed capture → dvic-post.js ST --fail "<reason>" and write the failed Status row. Never read or write the Requests sheet in this routine; never send texts. HARD RULES as §1. Reporting: silent on success; one line on failure (don't repeat the same failure on consecutive runs).
```

## 7. Add-on to the existing Discord morning prompts (optional, recommended)
After `pre-build.js` succeeds, if "BRDZ Late RTS Data" Snapshots has no `<ST>, <today>, pre` row, run `late-rts/pipeline/pre-post.js <ST>`, write it, verify. Backup writer if §1/§2 step E failed.

## 8. Helper still to add: `late-rts/pipeline/pre-post.js`
Not yet a file. What it must do (I did exactly this by hand for today's catch-up): read Snapshots via `onroad-lib.fetchTab`, load `brdz-discord-efficiency/data/snap-<ST>-<today>-pre.json` (refuse unless status ok, mode pre, date today, pulledAt <90 min), `sheet-store.writeSnapshot(rows, snap)` → target row = existing `<ST>,<today>,pre` row or the next row; never a `live` row; write values file; `--verify` re-reads via gviz and checks the unpacked JSON equals the file.

## Removed from the Dec 7 practice prompt
Hard-coded "Monday Dec 7, 2026" and "2026-12-07"; "PRACTICE RUN / SUPERVISED DRY RUN" labels; the full report to chat after 9:00 (report as code blocks + portal link); the comparison with Claude's #dispatch-support post; the "were step 3b files saved" log item (step 3b now writes the real pre row). One-off "bounded" lifetime → no end date.

## Daily summary?
Not recommended. The page is the summary; a daily chat message would be noise. Exception kept: a one-line reductions notice, because Claude's original job posted it to #dispatch-support and we no longer post to Slack.

## Claude's original spec still not covered by the daily versions
- Task 1 Slack posts to #dispatch-support (morning count, route-count update, reductions update) — intentionally dropped (no Slack posting).
- Task 2/3 Slack map images — replaced by the portal pages.
- Task 4 Slack DVIC report to #dvic-updates — replaced by the portal; DVIC request routine (Refresh + dispatcher-triggered texts) not specced: texts are not approved.
- Tasks 5 (Mentor), 6 (DII4 on-road replies), 9 (shift swaps), 10 (writeups), 11 (DII4 VSA check), 12 (driver tracker), 13 (on-request pulls) — none.
- Late RTS pre-loadout "Refresh requests" (pre mode) — still ignored by the on-road kit.
- Morning Count has no scripted pipeline (all in-prompt); the Dec 7 practice failed on roster API and the route hook — first daily runs need watching.
