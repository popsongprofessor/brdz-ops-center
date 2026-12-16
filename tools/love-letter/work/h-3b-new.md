## 3b. Fleet dashboard POST DVIC (mapped by Lucy, Dec 14 11:30 PM): routine text

Source: the Fleet dashboard card "Today's completed DVIC & VSA" is computed in the browser from `GET /fleet-management/api/inspection-stats?startTimestamp=<midnight ET>` plus `GET /fleet-management/api/vehicles` (home station = `serviceStation.stationCode`). The card counts distinct (reporter + service area) pre-trip / post-trip pairs per van, summed. `capture-next/fleet-capture.js` applies that formula and prints the LetterStats rows (metric `fleet_post_trip`, value = post-trip count, total = pre-trip count). It never writes.
Dec 14 about 11:30 PM ET: DII5 93 of 99, DII4 39 of 42 (fixture test reproduces these exactly).

**When:** each station, about 10:30 PM station-local (DII5 10:30 PM ET; DII4 10:30 PM CT = 11:30 PM ET), plus a catch-up at about 1:00 AM station-local (DII5 1:00 AM ET; DII4 1:00 AM CT = 2:00 AM ET). Both catch-ups are after midnight ET. The API has no end time, and whether asking for the previous day's midnight after midnight ET returns only that day was NOT tested. On the first nights, compare the catch-up figures with the 10:30 PM figures. If the catch-up shows a smaller or reset figure, skip the catch-up write and keep the 10:30 PM row.

> 1. Take the browser lock (job `fleet-<ST>`). Cortex must already be signed in.
> 2. Run `node /workspace/love-letter-design/capture-next/fleet-capture.js <ST>` (no `--date`: it picks the station ops date, and before 3:00 AM local that is the previous day, so the 1 AM catch-up lands on the right day). It opens its own tab, makes the two GETs, clicks nothing, and closes the tab.
>    - `NO BROWSER LOCK HELD` (exit 4): take the lock and run again.
>    - `SIGN-IN NEEDED` (exit 4): write nothing and note it.
>    - `REFUSED` (exit 4): write nothing and note the reason. Exit 3: the LetterStats tab is missing.
>    - Exit 0: it prints `FLEETDASH <date> ...` with the All / DII5 / DII4 pre and post counts, then `LETTERSTATS CREATE|UPDATE|APPEND (<ST> <date> fleet_post_trip)` and the exact Sheets connector write_range (spreadsheet, range, valueInputOption RAW, values). Check that the FLEETDASH line looks sane (post is not more than pre, and the station counts add up to All), then make exactly that one write.
> 3. Release the browser lock.
> Offline check of a saved file: `node .../fleet-capture.js <ST> --json <saved file> --date <ops date> --rows-file <LetterStats rows.json>`.

startTimestamp is midnight EASTERN of the ops date for both stations, because that is what the dashboard itself sends and the response covers the whole DSP. Central midnight for DII4 would be a different window from the dashboard card.

The computed-from-DVIRs run (step 3, `dvic-late.js`) stays only as a labelled fallback for when no fleet_post_trip row exists.

