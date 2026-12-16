# Late RTS Risk: box routines (not created — Clifford did not approve these tonight)

Times are station-local. Weekends included, except no-route days: Jul 4, Thanksgiving, Christmas, Dec 26, New Year's Day.

## Pre-loadout (morning)
- DII5: start looking at 8:35 AM ET, aim to post by 8:45, retry until 9:15 (same window as the current Slack map).
- DII4: the same clock in CT.
- Steps:
  1. In Lucy's signed-in Cortex tab, open the station's Routes page (`pipeline/capture-cortex.js` `ROUTES_URL`), run HOOK immediately, poll READ until the route count is stable (routes arrive gradually from about 8:35).
  2. Read the scorecard Drivers + Settings tabs with the Google Sheets connector (read-only). Parse with `sheet-store.contextFromSheets`. **Dec 13 2026: the sign-out sheet is no longer needed for the map.** Clock-in = Cortex planned departure minus 40 min (25 load-out + 15 stand-up/prep) and the 10-hour limit = clock-in + 600 min, for every route, from the Cortex capture alone. (pace-check and Moonwood's efficiency tools read the sheet themselves; if the routine still passes the TODAY tab to `contextFromSheets`, it is ignored by `late-rts-core.js`.) `routedMin` is Cortex's route length truncated to whole minutes (521.85 -> 521), like Cortex's route page.
  3. `./build-pre.sh <ST> <capture.json>` (or `node pipeline/build-snapshot.js --station <ST> --mode pre --capture cap.json --context ctx.json --out snap.json --sheet-row row.json`)
  4. Write the packed row to **BRDZ Late RTS Data** `Snapshots`, replacing the existing row for that station+date+mode if there is one. A failed pull uses `--fail "reason"` so a good snapshot is kept and only `lastFailure` is added.
  5. Delete the capture file (it holds driver names).

## On the road
**Superseded by `ONROAD-RUN.md` (the run kit) and its scripts `pipeline/onroad-*.sh`. Windows: DII5 12:15 PM to 10:30 PM ET, DII4 12:15 PM to 11:00 PM CT, every 15 minutes.** The older notes below are kept for reference.
- Every 15 minutes from about 12:15 PM to 9:30 PM station time (first departure + 60 min, until routes are done).
- Same as pre-loadout, plus: open each route's detail view so HOOK captures route-details and (if found) live positions. `--mode live`.

## Refresh requests
- During the windows above, every 5 minutes (same cadence as the DVIC request routine):
  1. **Read** `Requests` from **BRDZ Late RTS Requests** (`REQ_SHEET_ID` in `sheet-store.js`). Never write to that sheet.
  2. Read `RequestStatus` from **BRDZ Late RTS Data**.
  3. `sheet-store.nextRefresh` — expire rows older than 20 minutes, skip ones already running/done, merge duplicates within 5 minutes.
  4. Append `RequestStatus` `running` on the **data** sheet, do the Cortex pull + snapshot write for that station and mode, then append `done` or `failed` on the data sheet.
- The portal's Refresh button only queues a Form row on the Requests sheet; it is not instant.

## Dec 13 2026 rebuild: routine changes NOT made (need Clifford's OK / the parent)
- Clifford (t250u): keep the early pre-loadout build AND add a **10:30 AM station-time pre-loadout refresh** (DII5 10:30 ET, DII4 10:30 CT). Not created.
- The run kit's `onroad-lib` EARLY_NO_PACE_UNTIL is still 15*60 (3 PM); the core switches to view 4 at 2:00 PM on its own (CFG.PACE_SWITCH_LOCAL_MIN). Review whether that gate should move to 2 PM.
- The capture scripts now keep the per-stop driver (`stop.tid`), needed for rescues and wrong-route swaps.

## Sweeper areas and swaps (Dec 13 2026)
`pipeline/lr-recs.js` (pasted into the page between LR-RECS markers with `node pipeline/sync-recs.js`): sweeper hotspots = 2+ routes close together above 88% of target (planned time) or 95% (driver pace / on the road), weighted by distance from the station and by short routes nearby; single long routes are listed separately. Swaps = any CX route with any CX route, any wave (nursery / On-Road Experience / 2-driver / AmFlex stay put). The page recomputes both for whatever is on screen (pace on/off, swaps overlay). Dispatch decides how many sweepers to send.
