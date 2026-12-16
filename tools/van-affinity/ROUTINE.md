# Van Affinity: box pipeline

Updated Dec 11 2026 after Clifford approved the sheet, the two routines and the one-time backfill (t138u), and set the rule that
driver↔route assignments come from Cortex, never the sign-out sheet (t139u).
Full routine prompts: `ROUTINE-PROMPTS.md`. One-time backfill brief: `BACKFILL-BRIEF.md`.

All scripts are in `pipeline/`. They read local files and print CSV; the routine writes those rows with the Google Sheets
connector (`write_range`, `parseInput` false = RAW). None of them writes to Sheets, Cortex or anything else.
`[BROWSER]` marks the only steps that need Lucy's signed-in browser (computerUse). Everything else is connector reads + node.

## Sheet
**BRDZ Van Affinity Data**: id `1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0`, owner clifford.stumme@gmail.com
https://docs.google.com/spreadsheets/d/1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0/edit
Tabs `Fleet`, `VanHistory`, `Status`, headers written per DATA-FORMAT.md. **Not link-shared yet**: the Drive connector does not offer
anyone-with-the-link sharing, and an anonymous gviz read returns 401. Someone has to set Share → Anyone with the link → Viewer by hand
before the page can read it. The code block is built with this id (`VA_SHEET_ID=... node build.js`; `test/run-all.sh` now restores it at the end).

## Driver ↔ route source (Clifford t139u)
- Today's routes and drivers on the page come from **BRDZ Late RTS Data → Snapshots**, which the Late RTS routine builds from the Cortex
  Routes page. The route `driver` / `transporterIds` are Cortex's.
- The sign-out sheet supplies only vans: name, VIN last 4, size, OPERATIONAL STATUS (Down, Last Resort, on loan). Its `DA NAME` column is
  no longer read at all (`pipeline/lib.js signoutVans`), and `Fleet` has no driver column.
- History driver names: backfill uses the Cortex Fleet inspection `reporterName`; the daily append uses the DVIC rows (Cortex DVIC checks).
  Transporter IDs are matched by name against the scorecard and the Cortex route drivers in Late RTS snapshots.

## 0. Setup: done except link sharing
1. Sheet created with the three tabs and headers (Dec 11 2026).
2. Link-share Viewer: still to do by hand (see above).
3. Code block built with the id. Hand to Puddleglum only after link sharing is on; Puddleglum pastes it.

## 1. One-time 30-day backfill (approved)
See `BACKFILL-BRIEF.md`. Summary:
1. `[BROWSER]` Cortex Fleet page, paste `pipeline/capture-fleet-backfill.console.js` → `va-fleet-backfill.json` (~5 min). Check
   `meta.vehicleFieldsSeen` and each `vehicles[].pageMeta`; if the 30-day window is paged, stop and report.
2. Connector reads: sign-out `TODAY` tabs, scorecard `Drivers`.
3. `build-fleet.js` per station (with `--cortex va-fleet-backfill.json`), `build-backfill.js`, `merge-history.js`, write `Fleet`, `VanHistory`, `Status`.

## 2. Daily morning: Fleet rebuild + grounded/status capture, ready by 9:15 AM ET (Clifford t138u)
The grounded/status check is **not** part of the 10:00 DVIC run. It is folded into this morning routine.
Recommended start **7:45 AM ET** (browser normally free; the 8:20 Morning Count and 8:40 EDV jobs come later). Expected 6–10 min.
1. Sign-out read + Cortex status capture, build Fleet for both stations, write `Fleet` and a `Status` row per station.
2. Because sign-out statuses (Last Resort, Down) can change during the morning, the same routine does a second, connector-only
   Fleet rebuild at about **9:05 AM ET** with `--prev` (keeps the morning's Cortex status). No browser, no DVIC change.
Console script: `pipeline/capture-fleet-status.console.js`. Details in `ROUTINE-PROMPTS.md` (a).

## 3. Daily ~3:00 PM ET: append the newest day to VanHistory
No browser. Reads the DVIC sheet (`Rows_DII5`, `Rows_DII4`), the day's newest Late RTS snapshots, `Fleet`, `VanHistory`, scorecard.
`build-history-dvic.js` → keep only each station's today → `merge-history.js` (dedupes on date+station+van+driver; a `dvic` row
replaces a `backfill` row for the same key; drops rows older than 35 days) → rewrite `VanHistory`, update `Status`.
After the backfill it never re-pulls 30 days and never runs the backfill capture. Details in `ROUTINE-PROMPTS.md` (b).
