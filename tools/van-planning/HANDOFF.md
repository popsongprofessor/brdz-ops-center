# HANDOFF for Puddleglum: Van Planning, current state (updated 12/14/2026, after round 5: "Last 2 weeks" look-back; rounds 3 and 4 are already live)

**Nothing here is live.** Nothing was saved to Squarespace, no Apps Script was redeployed, no routine was edited. Everything is staged in
`/workspace/brdz-robot-script/` (block, `VanTool.NEXT.gs`) and `/workspace/brdz-offer-cortex/next/` (pull scripts, `CortexPull.NEXT.gs.txt`).
The block files contain the real web-app URL and key (same as the live block): do not paste their contents into chat.
This file is identical in `/workspace/brdz-van-tool/HANDOFF.md` and `/workspace/brdz-robot-script/blocks/vans-block.NEXT.HANDOFF.md`.

**Where it lives now (12/14):** the Ops Center is live only at ops.bigreddelivery.com. Van Planning is `/planning/vans`, an iframe of `/tools/vans` (the page file, wrapper + block in one file). **Publish the page as `/workspace/brdz-robot-script/blocks/tools-vans.NEXT.html`** (live wrapper kept byte for byte, plus Puddleglum's two edits re-applied: the `data-scope` view start and the trailing scope script). Squarespace is a disabled backup, so `vans-block.NEXT.html` is only the block-only copy. Round 3 and 4 (peak days, Route Commitments, Fleet dashboard, Van List, Fleet Counts, Van History) are **already live** (checked 12/14: Fleet Counts W50 rows and a 159-row Van List are in the sheet); this round adds the look-back on top.

## 1. What feeds what (after this update)

| Page part | Source | How it gets there |
|---|---|---|
| Routes per week (peak day) | Route Commitments tab, "Routes" | The Cortex pull (same run as the Offer Forecast) writes it. Rolling: past weeks drop off, newly published weeks appear. |
| Authorized, allowance, supplemental | Route Commitments tab if filled, otherwise the 12/7 snapshot | **Not read by the pull yet** (Cortex's Route Commitments page needs a probe). Anything typed in those columns for a station + week is kept on every pull. Editable on the page. |
| Fleet "now" (van counts, rentals, end dates, grounded) | "Van List" tab (one row per van), otherwise the 12/7 snapshot | **The same pull reads Amazon's Fleet dashboard** and rewrites the Van List tab (section 3). A pasted export still works if the dashboard read is off. |
| Forecast table, P&L forecast, return schedule | The page's engine from the three rows above + saved plan | Live in the browser. |
| Fleet counts by week | "Fleet Counts" tab (one row per station + week, the last dashboard capture of that week) | `vtFleetCapture_()` in VanTool.gs, called by the pull. |
| Fleet history (finished weeks, made/lost) | "Van History" tab | `vtHistoryCapture_()` in VanTool.gs, called right after the fleet capture in the same pull. |

Removed on 12/10 at Clifford's request: the past DII5 P&L numbers (the "actual" rows from the Fleet P&L sheet, the snapshot `pastPL`, the `DII5 P&L` read, their notes and tests). The Fleet P&L sheet is no longer read at all.

### The Cortex pull now also writes (box -> `CortexPull.gs` -> Ops Center Data)
- `pull-cdp.NEXT.js` additionally returns, per week, the **busiest day** of each of the three rows: `peakTarget`, `peakScheduled`, `peakFlexUp`.
- `push-routes.NEXT.js` computes `peak` = highest of the three peaks (same highest-of-three rule as the Offer Forecast, applied per day). Sanity guards drop a peak that is above the weekly total or whose 7x is more than 2% below it (flagged, never written). The Offer Forecast write (`{type:'routes'}`) is unchanged: weekly totals, same numbers as before.
- `CortexPull.NEXT.gs.txt`: `cpWriteCommitments_` rewrites the **Route Commitments** tab (headers `Station, Week, Week of, Routes, Authorized, Allowance, Supplemental, Source, As of`) with exactly the weeks the pull returned, both stations, keeping any typed Authorized/Allowance/Supplemental. Then it calls `vtHistoryCapture_()` (VanTool.gs).
- `pull-cdp.NEXT.js` then also opens the **Fleet dashboard** in the same Chrome (read-only), see section 3. `push-routes.NEXT.js` sends the vans in the same `cortexPullReport`; `CortexPull.gs` hands them to `VanTool.gs`. **If the dashboard read fails the route pull still succeeds** and the page shows a note ("Fleet dashboard read failed: ... (van counts not updated)"); the old Van List and Fleet Counts stay.
- The page's **Refresh from Cortex** button uses the same mechanism as the Offer Forecast Refresh button: POST `{type:'cortexPullRequest'}` to the robot web app, then poll `?action=cortexPull`. It does not need a new hook in `Code.gs`.

## 2. Files and what each replaces

| File | Goes to | Replaces |
|---|---|---|
| `/workspace/brdz-robot-script/blocks/tools-vans.NEXT.html` | **`/tools/vans` on ops.bigreddelivery.com (Puddleglum)** | the live `/tools/vans` page (downloaded 12/14: `/workspace/van-lookback-1214/live/tools-vans.live.html`). Diff (key redacted): `blocks/tools-vans.NEXT.diff` |
| `/workspace/brdz-robot-script/blocks/vans-block.NEXT.html` | block-only copy (Squarespace backup, not needed for the Ops Center) | `blocks/vans-block.html`. Diff: `vans-block.NEXT.diff` |
| `/workspace/brdz-robot-script/VanTool.NEXT.gs` (+ `paste/VanTool.NEXT.gs.txt`, same bytes) | BRDZ Robot Tools Apps Script, file `VanTool.gs` | `VanTool.gs`. Diff vs the original base: `VanTool.NEXT.diff`; **vs what is live now (round 4): `VanTool.NEXT.vs-round4.diff`** (88 lines) |
| `/workspace/brdz-offer-cortex/next/apps-script/CortexPull.NEXT.gs.txt` | same project, file `CortexPull.gs` | `CortexPull.gs` (diff: `CortexPull.NEXT.diff`) |
| `/workspace/brdz-offer-cortex/next/box/pull-cdp.NEXT.js`, `push-routes.NEXT.js` | the box, as `pull-cdp.js` / `push-routes.js` (Aravis) | the live ones (diffs next to them) |
| `/workspace/brdz-offer-cortex/next/routines/*.NEXT.txt` | routines | **no change needed in this round**: both prompts only run `run-pull.sh`, which runs the two scripts above |

`VanTool.gs` and `CortexPull.gs` must go in together: the pull calls `vtFleetCapture_()` and `vtHistoryCapture_()` if they exist (it never breaks the pull if they are missing), and the Fleet Counts / Van History features need both.
`VanTool.NEXT.gs` carries a generated 12/7 fleet snapshot (`VT_SNAPSHOT`, rebuilt by `node /workspace/brdz-van-tool/test/build-gs.js --stage`).

## 3. Fleet dashboard feed (round 4)
- **Page:** `https://logistics.amazon.com/fleet-management/?station=DII5#dashboard` (and `DII4`), signed in on the box Chrome, no 2FA. It shows Registered Vehicles (total, Amazon branded, rentals, Amazon Branded Last Mile Rental), Operational / Grounded, and the week's EFR (base, allowance, supplemental).
- **What the pull reads (all GET, nothing clicked):** the four tiles per station from the page text, and the list the dashboard itself requests, `/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING`: every van of both stations with ownership type, vendor, service type, grounded or operational, activation and end dates. **VIN, plate and ids are dropped on the box.** If the list ever has a second page the read is rejected rather than short.
- **Checks before anything is written:** per station the list must have the same total as the "Registered Vehicles" tile (grounded and branded too). A station that disagrees is not used and the **Van List tab is left alone**; the note says why.
- **Van List tab:** rewritten with one row per van (`stationCode, ownershipType, vehicleProvider, ownershipStartDate, ownershipEndDate, serviceType, operationalStatus, status, asOf`); the page reads it exactly like the old pasted export. **Fleet Counts tab:** `Station, Week, Week of, As of, Total, Operational, Grounded, Rivian, Standard, CDV, LMR, DSP owned, Budget, Merchants, Other rentals, Leased Budget, Leased Merchants, Dashboard total, Check, Source`, keyed station + week, the last capture of the week wins.
- **Seen live 12/10 (read-only run of the staged pull):** DII5 108 vans (98 operational, 10 grounded; 35 Rivian, 7 Standard, 2 CDV, 2 LMR, 1 DSP owned, 2 Budget, 56 Merchants, 3 vendor-leased), DII4 47 (44 / 3; 16 Rivian, 3 LMR, 12 Budget, 13 Merchants, 3 leased Budget). The 12/7 snapshot had DII5 107 and DII4 48 (one more Merchants rental at DII5, one fewer at DII4). Field notes: `/workspace/brdz-planning-notes/cortex/fleet-dashboard-probe.md`.
- **Still manual / next probe:** authorized, allowance and supplemental. The dashboard has them (`/fleet-management/api/v2/capacity` and the AFS summary: planned, allowance, supplemental, eligible/under review/rejected), but they are not read yet because the weekly shapes were not mapped.

## 4. Fleet history (new, separate from the forecast)
- A table "Fleet history" under the forecast P&L, following the station selector (DII5, DII4, Both stations). Empty message: **Tracking starts week of 12/13**.
- Tab **Van History** in Ops Center Data, one row per station + Sunday week. Columns: `Station, Week, Week of, Routes, Authorized, Allowance, Supplemental, EFR, Rivian, Standard, CDV, LMR, DSP owned, Budget, Merchants, Other rentals, Leased Budget, Leased Merchants, Fleet total, Fleet source, Recorded, Locked`.
- A week is recorded only after it has ended (Saturday past, Detroit date). The first one is W51 (12/13 to 12/19), recorded by the first pull on or after Sunday 12/20. **A recorded row is locked: a rerun adds missing weeks only and never changes or duplicates a row.** A missed week is filled later with the same rules.
- What a row holds: **the counts from the dashboard capture made during that week** (Fleet Counts tab; label "Fleet dashboard capture <date>"). If nothing was captured that week (box off, dashboard read failed, a station did not check out) it falls back to the fleet the tool holds (Van List tab, else the 12/7 snapshot, plus fleet edits saved on the page, keeping vans activated by that week's Saturday and not past their end date before its Sunday) and is labelled "tool fleet, no dashboard capture that week (...)"; routes (peak day) and EFR for the week from saved week overrides, then Route Commitments, then the snapshot. EFR = max(authorized, branded vans) + allowance + supplemental, as in the forecast.
- Money is **not stored**. The page prices the counts with the same rate card as the forecast (branded rates; Amazon pays branded, LMR, DSP owned, rentals, filled up to EFR; minus vendor rent; minus insurance at the flat per-van-per-day rate). Each week shows made money / lost money, plus a running total and a total row. If someone later changes a rate in Assumptions, history re-prices with it.
- The last scheduled pull of a week (Thursday or Friday morning) is the capture that counts; a Refresh later in the same week replaces it, a pull on Sunday belongs to the new week.

## 5. Rolling weeks, saved edits
- The table runs from this week's Sunday (Detroit date) through the last week Route Commitments has. Past weeks drop off every Sunday; new weeks appear when the pull writes them. A gap between known weeks carries the last route number forward and says so.
- Saved per-week edits are keyed by week code (W51, W52 ...) and keep working while the week is in the window; edits for a week that rolled off stay in the saved data but are not shown.
- Buttons: **Reload** ("re-reads saved data only") and **Refresh from Cortex** (runs the same pull as the Offer Forecast Refresh, a few minutes, then reloads; helper text beside it). A line under the page title says where routes and fleet came from and when.

## 5b. Last 2 weeks (round 5, 12/14, Clifford): read-only look-back
A new table **"Last 2 weeks"** sits under the weekly plan for DII5, DII4 and Both (the weeks that ended before today's week; it rolls every Sunday). No add or return controls.
- **Peak day** = the highest single day across Route Target (Okami), Flex-up Route Target and routes actually completed (sweepers are not in "completed"); the cell names the source(s) and day(s). Scheduled routes' busiest day is shown as an **information-only** column and is not part of the peak.
- **Van need** = peak + sweepers (ceil of the station's sweeper %) + spares + shop, with today's boxes (same formula as the plan). **EFR** = Amazon's own number for that week (base + allowance + supplemental). **Paid vans = max(EFR, most routes actually completed on any one day)**; a yellow "routes > EFR" tag shows when the actuals overrode EFR.
- **Money** = the Fleet history pricing (current PCS card per station, branded, EFR slots filled branded > LMR > DSP owned > rentals, vendor rent, insurance $12.38/van/day flat, no free days) with **paid vans in place of EFR**. Both = sums of the two stations.
- **Inputs are real reads only.** Embedded in the page (`defaults.json` `pastWeeks`): the 12/14 read of W49 and W50 (Cortex weekly-summary per day + Fleet dashboard `afs-summary`). From now on the weekly pull writes the **Week Actuals** tab (below) and the page prefers it (newest `As of` wins). Fleet on hand = a Fleet Counts capture made during that week, else the Van History row, else the Cortex Vehicles export only if it was taken within a week after that week ended; otherwise the cell says n/a and the notes under the table say what is missing. Nothing is estimated.
- **Not captured:** Flex-up Route Target. Cortex does not show it for a week that has ended and no earlier pull kept the per-day numbers, so the column says "not captured" (the peak therefore uses Okami and actual only). Keeping the per-day Flex-up of the current week each pull is the follow-up if Clifford wants it in future look-backs.
- **Weekly roll:** `pull-cdp.NEXT.js` (after the routes and the fleet read, never changing the exit code, `--no-past` skips it) reads the two finished weeks for both stations with plain GETs and writes `out/past-weeks.json` or `out/past-error.json`; `push-routes.NEXT.js` validates it (7 clean days, fresh read) and sends it as `past`; `CortexPull.gs` calls `vtPastCapture_()` in `VanTool.gs`, which writes the **"Week Actuals"** tab of Ops Center Data (one row per station + week; the same station + week is replaced on a rerun, other weeks are kept; columns: Station, Week, Week of, As of, Okami / Flex-up / Scheduled / Completed (Sun..Sat, comma separated), EFR, EFR base, Allowance, Supplemental, EFR type, Max executed, Source). The pull's finished message adds `pastNote`. A failed read leaves a note and the page keeps using the last saved row or the embedded read.
- The W50 EFR was still PLANNED on 12/14 (W49 ADJUSTED = final). The next pull replaces it with the ADJUSTED number.
- **12/14 numbers (hand-checked and tested):** DII5 W49 +$3,114, W50 +$2,775; DII4 W49 +$1,246, W50 -$740; both stations +$4,360 and +$2,035 (two weeks +$6,395). Actual routes never beat EFR in these four station-weeks.

## 6. Deploy order (Puddleglum, with Aravis for the box)
1. **Apps Script** (BRDZ Robot Tools project, brdzstummec@gmail.com): paste `VanTool.gs` and `CortexPull.gs`, then a **new version on the same deployment** (the `/exec` URL must not change). Check Project Settings → Script properties has `CORTEX_WEBHOOK_URL`, `CORTEX_WEBHOOK_SECRET`, `CORTEX_WEBHOOK_HEADER`, `CORTEX_WEBHOOK_SCHEME` (the Offer Forecast Refresh button needs them already). Run `vanToolSelfTest` once in the editor to grant access (read-only; it logs the row counts).
2. **Box (Aravis):** install `pull-cdp.NEXT.js` and `push-routes.NEXT.js` as the live names (keep the old ones as backups). The live box scripts are the round-4 ones; the round-5 changes alone are in `*.NEXT.vs-round4.diff`.
3. **Page (Puddleglum):** replace `/tools/vans` on ops.bigreddelivery.com with `tools-vans.NEXT.html` (same wrapper as the live file; keep the key line). Hard refresh. Squarespace is not used.
4. Rollback: old block, old `VanTool.gs`/`CortexPull.gs` (new version), old box scripts. The Route Commitments and Van History tabs can stay: the old code ignores extra columns.

## 7. How to test after publish
1. Open Van Planning. The header line says routes and fleet come from the 12/7 snapshot (until the first pull; it says the dashboard has not been read yet). Fleet history says "Tracking starts week of 12/13". The forecast heading reads "Forecast P&L by week" with no "actual" rows.
2. Click **Refresh from Cortex** (also Refresh on the Offer Forecast shows the same status). It shows requested/running, then "Cortex pull finished ... Page reloaded". Reload alone must not start a pull.
3. Open the Route Commitments tab: both stations, rolling weeks, week codes and "Week of" dates. Open Van List (155 rows today) and Fleet Counts (DII5 108 and DII4 47 for this week, check = ok). The page's header line now says "Fleet: Amazon Fleet dashboard, ... as of ...", and the fleet card reads 108 for DII5 / 47 for DII4 (unless someone edited the fleet on the page).
4. **Peak-day basis:** read live 12/10 (read-only run of the staged pull): DII5 W50 = 97 (matches what the tool had), W51 = 103 (Flex-up Route Target's busiest day; the tool had 100), W52 = 94 (had 91); DII4 W50 = 43, W51 = 40, W52 = 33. After publish, the Route Commitments tab should show numbers in this range. If they look like weekly totals (about 650+), stop and tell Clifford.
5. Type a number in a week's Routes box, wait for "Saved", run Refresh again: the typed value stays marked as edited; weeks you did not touch update.
6. From Sunday 12/20: after the next pull the Van History tab appears with W51 for DII5 and DII4; the page's Fleet history shows the week, made/lost, running total. Run another pull: no new rows and no changed rows.

7. **Look-back (round 5):** the page shows "Last 2 weeks" with W49 and W50 (until Sunday 12/20, then W50 and W51). Without any pull it already shows the embedded 12/14 read: DII5 W50 peak 97 (Okami Mon 12/7 and Fri 12/11), need 110, EFR 102, paid 102, fleet 109, net $2,775. After the first pull the **Week Actuals** tab exists with 4 rows (DII5 and DII4, W49 and W50), the finished message includes "Week Actuals: ...", and the table numbers do not change unless Cortex or Amazon changed them (W50's EFR may move from PLANNED to ADJUSTED). Run the pull twice: still 4 rows.

## 8. Not verified / still manual
- **Round 5:** the weekly-summary and afs-summary reads were run live on the box 12/14 (read-only) and match the table numbers; the Apps Script write of the Week Actuals tab is tested only with Node (pure row builder, wiring) and has not run against the real sheet. Flex-up for past weeks is not captured (see 5b).
- Authorized, allowance, supplemental are not pulled (typed values are kept); section 3 names the dashboard calls that carry them.
- A Fleet Counts row exists only for weeks when a pull ran; a missed week falls back to the tool's fleet and says so.
- The by-hand fallback script `box/cortex-console-fallback.NEXT.js` has no peak-day fields and no fleet read: a pull made with it leaves Route Commitments and the fleet tabs unchanged and says so.
- **Routine text: no change.** Both prompts only run `run-pull.sh`, which runs the two box scripts. The box Chrome must be signed in to Amazon Logistics (Fleet lives on the same login as Cortex); if it is signed out the route pull fails exactly as before and the fleet read adds nothing.

## 9. Tests (all local, nothing touches Google, Cortex or Squarespace)
- `cd /workspace/brdz-van-tool && bash test/run-all.sh`: engine and server checks (`test/engine.test.js`), headless-Chrome UI checks (`test/ui-test.js`, three pages: main flow, refresh/rolling/history, failed pull).
- `node /workspace/brdz-offer-cortex/next/test/run-tests.NEXT.js`: Offer Forecast and pull/push checks, including the peak-day rule.
- Results at the time of writing: 79 engine/server checks, 108 UI checks, 56 Offer Forecast/pull checks, all passing.

## 10. sha256 (size in bytes)
| File | bytes | sha256 |
|---|---|---|
| blocks/tools-vans.NEXT.html | 130415 | 0436d982bee31a4c32578df8fd4b6b56e685bd8df1bf21b11e16ae79e66e1260 |
| blocks/tools-vans.NEXT.diff | 33819 | ddd144f729cfc238522ad0a85510c67f16739fca8df22624e238aa41be5f657a |
| VanTool.NEXT.vs-round4.diff | 9390 | e93f0af9678b16a47101ade1c02e4425f8c223d30bdb3e2fdaea94811d197622 |
| offer-cortex/next/box/pull-cdp.NEXT.vs-round4.diff | 9287 | 8ebba0091d6c16da0fd40adc241ef11a160a46ec2d89d6130026894969ddaee9 |
| offer-cortex/next/box/push-routes.NEXT.vs-round4.diff | 5416 | a6ef5ae2c1331c199fe75ff46e156fd23f1fae5e3acf88b6ccc0f37512582b4c |
| offer-cortex/next/apps-script/CortexPull.NEXT.vs-round4.diff | 3924 | eccc4bcf0ca6daacd47aefd65fda6344bdd25983b77168ee67a9837faa677dc8 |
| offer-cortex/next/test/fixture-past-weeks-2026-12-14.json | 1045 | 3fa03382b0ae9bc6e769ebd1243dc52680f110379dc75a78ac324b8b9ebca69e |
| brdz-van-tool/test/engine.test.js | 59085 | fbe546844a6e7e8ec6833fc1bfc5975e1086c235b362d1bdebb58dc2d0ee6328 |
| brdz-van-tool/test/ui-test.js | 28702 | a4dad1ad18a87c854e3c2396d7ddb8db89c3e5b2ab10d939b2f0c4f7057e6cf3 |
| blocks/vans-block.NEXT.html | 124421 | 4d276479d1beec557eac9fc8b731fbd218a885e05c26aed48f451b2c7debe9e8 |
| blocks/vans-block.NEXT.diff | 127984 | 94540796072d562f801caeccf90c78f67f925f85340a6ecac7b677f098388a10 |
| VanTool.NEXT.gs | 40713 | a3a7d877fb39d17254cee3289e60cced99b1a99529525a08a2b230c4ad2c2c13 |
| paste/VanTool.NEXT.gs.txt | 40713 | a3a7d877fb39d17254cee3289e60cced99b1a99529525a08a2b230c4ad2c2c13 |
| VanTool.NEXT.diff | 41094 | 1d5db1f2fcf41f7d2694a74d86de733b77e2b9b5dfdc7b75082f7c6bee4a4dc9 |
| offer-cortex/next/apps-script/CortexPull.NEXT.gs.txt | 16226 | 705e864862784a0696855b6d4a74bfe6be361a84da494b52f5cf718bc7d91d0e |
| offer-cortex/next/apps-script/CortexPull.NEXT.diff | 11473 | 10ff9276a5d6e7676e3993bf89e62b91fb50cd19411aee1ef22715ef1e942063 |
| offer-cortex/next/box/pull-cdp.NEXT.js | 30138 | ea4f7b0dc2632149a7998bb283aeea73ab4fe7bb9c72374abdd852e71eb15dfb |
| offer-cortex/next/box/pull-cdp.NEXT.diff | 9186 | 4db29c9ff60e6d29e4f95673a2883892935480dc3d0d8782d3790123d8c3f7b0 |
| offer-cortex/next/box/push-routes.NEXT.js | 16447 | 4f11b6f493ccb6ae85f3e6ff62eb297bffb2e6a60fa2475bd32fe843ad66f254 |
| offer-cortex/next/box/push-routes.NEXT.diff | 5315 | 56ad4bd34f601f3f9d7690b3d83253b83cbcb8bb1af5c3e5cf849c6327003544 |
| offer-cortex/next/test/run-tests.NEXT.js | 32378 | 9725d3fb6e609a0973158386a05ca2b83066d121dc85320ab2ad12f1d9ba0d53 |
| offer-cortex/next/test/fixture-fleet-2026-12-10.json | 40838 | 13fdec250a24c94d9664a1ae8ea4d10111713d120383b3fd4a8913710a6b23dc |
| offer-cortex/next/probe/fleet-probe.js | 3409 | 36f0b2e17a0b009da6d6f262896ace0b9cbfa61af4f198b13abdce76a0ac0b67 |

## 11. Hang fix (12/15/2026, 12:25 AM ET)
The first refresh pull after the round-5 install (00:11) wrote DII5 at 00:12 and then sat for more than 10 minutes with no DII4 file and no tab of its own left in Chrome. Cause: the CDP client (`box/cdp-lite.js`) never timed out a command and ignored a closed socket, so one unanswered `Runtime.evaluate` (the DII4 read, or closing its tab) waited forever. The new past-weeks read had not started yet (it runs after both stations and the fleet read).
Fix (box only, no Apps Script or page change):
- `box/cdp-lite.js`: every CDP command has a time limit (150 s default, `CORTEX_CDP_TIMEOUT_MS`), the socket open 15 s, `/json/list` 10 s; a closed or failed socket rejects pending calls.
- `box/pull-cdp.js`: each station read is limited to 360 s, the fleet read and the past-weeks read to 240 s each; a station that fails or times out is logged, counted as bad and skipped, and the other station still runs. Tabs left open by a timed-out step are closed. An overall watchdog stops the pull after 900 s (exit 5). Tab closes wait at most 10 s. Limits can be changed with `--station-limit`, `--fleet-limit`, `--past-limit`, `--total-limit` (seconds).
- Checked: a dry run into a temp folder finished in about 100 s (both stations, fleet, past weeks W49/W50, EFR 101/102 and 40/40). With every CDP answer forced to time out (`CORTEX_CDP_TIMEOUT_MS=1500`) the pull ended by itself in 17 s and left no tabs.
- Backups: `box/pre-hangfix-2026-12-15/`, `next/pre-hangfix-2026-12-15/`. Diffs: `next/box/pull-cdp.hangfix.diff`, `next/box/cdp-lite.hangfix.diff`.
