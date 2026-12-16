# Love Letter automation: handoff for Lucy (staged Dec 14 2026, round 2 at 11:20 PM)

Nothing below is live yet. Every change was made in staged copies with tests. Nothing has been deployed, run against live Cortex, or written to any sheet.
Rules for every step: Cortex stays read-only (never click Save, Submit, Assign or Edit). No phones, transporter IDs, names or secrets go on any sheet. Write only the exact ranges the scripts print. Leave Slack, Quo and the DVIC texting routines alone.

Staged code:
- Capture scripts: /workspace/love-letter-design/capture-next/ (tests: `node test/capture.test.js`)
- Late RTS pipeline: /workspace/love-letter-design/late-rts-next/ (tests: `bash test/run-all.sh`)
- Love Letter page: /workspace/love-letter-design/site/ (review page already staged in the inbox as love-letter-next.html)

Backups taken before any change: /workspace/love-letter-design/site-backup-pre-automation-dec14/ and /workspace/love-letter-design/backups-pre-automation-dec14/ (Late RTS pipeline, tests, mc-routes.js).

---


## ROUND 2 (Clifford, Dec 14 11:19 PM): what changed

1. **Rescue threshold = PACKAGES.** A rescue = a driver who has their own route and pulled MORE THAN 2 PACKAGES from someone else's route. Sweepers are unchanged (no own route, pulled from others). Pickups still count stops.
   - Package counts come from Cortex route-details: each stop has a `tasks[]` list, and **one DROP_OFF task = one package** (every task carries its own dimensions, weight and container id). `capture-onroad.js` now saves `pkgs` per stop (number of DROP_OFF tasks; null when the stop lists no tasks), and `late-rts-core.js` adds `pkgs` and `pkgsDone` to each `rescue.byDetail` entry (null when any of that rescuer's stops has no package count).
   - **Not yet verified against live Cortex** (no live capture was allowed). After the first live run, spot-check one route where a rescue happened: byDetail pkgs should equal the packages Cortex shows for those stops. If Cortex lists packages differently (for example one task for a multi-package stop), tell Puddleglum; it is a one-line change in capture-onroad.js.
   - Until the updated Late RTS pipeline runs live (section 6a), the page says "counted by stops; package counts unavailable" and the Pending note shows it.
2. **POST DVIC = Fleet dashboard post-trip figure against the pre-trip DVIC count.** The letter prints `41/44 POST DVIC completed (93%)`. New LetterStats metric `fleet_post_trip`: value = Fleet dashboard post-trip count, total = pre-trip DVIC count. Mapped by Lucy on Dec 14 at 11:30 PM; the capture is built (section 3b). The computed-from-DVIRs figure (section 3, metric `post_trip_pct`) stays only as a labelled FALLBACK: the page shows it as "FALLBACK computed from DVIRs" and warns when it is used.
3. The page has an on-page **Pending** note (Last letter) listing what is still waiting: Fleet dashboard post-trip, Netradyne, Packages RTS, rescue package counts / the Late RTS pipeline update. It disappears item by item as data arrives.

Test counts at this point: site engine 165, UI 50, capture scripts 40, Late RTS staged suite 460 (all pass).

---

## 1. One-time sheet setup (Clifford or Lucy, by hand)

**1a. LetterStats tab** in the Late RTS Data sheet (1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg), which stays link-shared as Viewer:
- Add a tab named exactly `LetterStats`.
- Row 1, A1:H1, exactly: `station | date | metric | value | total | asOf_iso | source | note`
- Metrics in use: fleet_post_trip, `netradyne_events`, `rts_packages`, `post_trip_pct`. There is one row per station + date + metric. The scripts update an existing row or append a new one.
- Until this tab exists, the page shows "LetterStats: tab not available yet (no data yet)" and leaves those fields for dispatch to fill in.

**1b. Morning Count sheet** (1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs), tabs DII5 and DII4: add two header cells after `notes`: L1 = `tx` and M1 = `ore`. Don't move any existing column.

## 2. Morning Count routine: TX and ORE counts (change to step D/H)

Replace the route-count script and add the two columns to the row the routine already writes. Exact text to put in the routine:

> Route counts: run `node /workspace/love-letter-design/capture-next/mc-routes-next.js <ST>` (same lock, same flags and same exit codes as mc-routes.js) instead of mc-routes.js. The ROUTECOUNT line now also has `"ore":N`.
> Step H, when you write the Morning Count row for a `routes` update: also write column L (`tx`) = ROUTECOUNT `tx` and column M (`ore`) = ROUTECOUNT `ore`, in the same write_range call (RAW). If the GUI fallback ran (header count only), leave L and M blank. Never guess them.

ORE rule: a BRDZ route whose service type matches "On-Road Experience" (with or without the hyphen) and is not a "Rider" route. In the Love Letter, C0 = tx and first day training = ore.

## 3. New routine: late POST DVIC % computed from DVIRs (FALLBACK only; about 10 PM station time, each station)

Schedule: DII5 at 10:00 PM ET, DII4 at 10:00 PM CT (11:00 PM ET).

> 1. Take the browser lock (job `dvic-late-<ST>`). Run the existing DVIC capture for <ST> exactly as the noon DVIC run does (same capture step, read-only, never click Save, Submit, Assign or Edit), so a fresh `dvic-<ST>-capture.json` downloads. **Don't run dvic-post.js, and don't send any texts.** Release the lock.
>    Note: dvic-prep.js writes run files under dvic/runs/<ET date>/ and deletes old captures from Downloads. If you use it for the evening capture, run it only after that day's noon DVIC run has finished.
> 2. Run `node /workspace/love-letter-design/capture-next/dvic-late.js <ST> --capture <that capture file>`.
>    - `REFUSED` (exit 4): write nothing and note the reason.
>    - Exit 3: the LetterStats tab is missing (see 1a). Write nothing.
>    - Exit 0: it prints `POSTDVIC ...` and then `LETTERSTATS CREATE|UPDATE|APPEND` with the exact Sheets connector write_range (spreadsheet, range, valueInputOption RAW, values). Make exactly that one write, then delete the capture file.

The % is closed vans / (open vans + closed vans). Grounded (not operational) vans are left out. The note reads "N of M vans".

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

## 4. Netradyne events: DISCOVERY NEEDED first

> One time, by hand: sign in to the Netradyne Safety Dashboard, take the browser lock, and run
> `node /workspace/love-letter-design/capture-next/discover-sniffer.js netradyne --url <dashboard page URL> --minutes 2`
> Save the output to `/workspace/love-letter-design/capture-next/discovery/netradyne-<date>.txt`. It records only URL paths and key shapes, never values. Then ask Puddleglum to fill in MAP in netradyne-capture.js and add a fixture test.

After the mapping exists, the routine runs every 30 minutes from 3:00 PM to 1:00 AM station time:
> Save the dashboard's events response, then run `node .../capture-next/netradyne-capture.js <ST> --json <file> --date <station ops date>` and make the one printed write. Exit 6 (DISCOVERY NEEDED) means write nothing.

## 5. Packages RTS: DISCOVERY NEEDED first

Same as step 4, with `discover-sniffer.js rts --url <Cortex page that shows returned packages>` and then `rts-capture.js` (metric `rts_packages`). Run it after the last route is back (about 10:30 PM and 12:30 AM station time). Until it is mapped, the page shows "Packages RTS not read yet" and dispatch types the number in.

## 6. Late RTS on-the-road: late tail + rollout of late-rts-next

**Schedule change** (routine `late-rts-on-the-road-update-every-15-min`): keep :15 and :45, but extend the end from 11:45 PM ET to **1:45 AM ET**. That covers DII4 until 1:00 AM CT. After the normal window, each station keeps running until 1:00 AM local, or stops earlier once its newest live row shows every CX route finished. The staged onroad-prep.js decides this per station, and a skipped station is normal.

**Files to copy** from /workspace/love-letter-design/late-rts-next/ into /workspace/ops-center-build/late-rts/ (all tested, 460/460):
- pipeline/late-rts-core.js: each rescue records the route's own driver (ownName) and per-rescuer stop counts (byDetail). The summary adds pickups, hub and ownTids. The `by` field stays a list of names.
- pipeline/capture-onroad.js: records pickup and HUB flags on each stop (counts only).
- pipeline/onroad-history.js: stores the pk and hub stop keys, and uses the ops date.
- pipeline/onroad-lib.js: opsDate (anything before 1:00 AM local counts as the previous day), the late tail in windowStatus, and allFinishedFromRows.
- pipeline/onroad-prep.js: late-tail check against the Snapshots tab.
- pipeline/onroad-post.js, onroad-ctx.js, onroad-requests.js, onroad-capture.js, onroad-request-check.js and build-snapshot.js: use the ops date for "today".
- test/letter.test.js (new) and test/run-all.sh.

Rollout order: back up the live pipeline folder, copy the files, run `bash test/run-all.sh` in the live folder, then let the next scheduled run go. The Late RTS page doesn't need changes: the new fields are additions, and `by` is unchanged.

### 6a. Exact rollout steps for the live Late RTS pipeline (Lucy runs these; nothing here was run live)

The live pipeline files are executed directly by the routines, so copying them IS the deploy. Do it between two scheduled runs (not while a run holds the lock).

1. Check no on-the-road run is active (no fresh lock under /workspace/ops-center-build/late-rts/runs/), or wait for the :15 / :45 run to finish.
2. Back up: `cp -a /workspace/ops-center-build/late-rts/pipeline /workspace/ops-center-build/late-rts/pipeline.bak-pre-loveletter-$(date +%Y-%m-%d)` and the same for `test`.
3. Copy the 11 changed pipeline files: `for f in build-snapshot capture-onroad late-rts-core onroad-capture onroad-ctx onroad-history onroad-lib onroad-post onroad-prep onroad-request-check onroad-requests; do cp /workspace/love-letter-design/late-rts-next/pipeline/$f.js /workspace/ops-center-build/late-rts/pipeline/$f.js; done`
4. Copy the tests: `cp /workspace/love-letter-design/late-rts-next/test/letter.test.js /workspace/love-letter-design/late-rts-next/test/run-all.sh /workspace/ops-center-build/late-rts/test/`
5. Run the live suite: `cd /workspace/ops-center-build/late-rts && bash test/run-all.sh` and confirm "ALL OK" (460 PASS lines expected).
6. Extend the routine `late-rts-on-the-road-update-every-15-min` end time from 11:45 PM ET to 1:45 AM ET (keep :15 and :45). The staged onroad-prep.js stops each station by itself at 1:00 AM local or once every CX route is finished.
7. Let the next scheduled run go. Verify the Late RTS page still shows routes; on the Love Letter page (Last letter) "Detected so far" shows sweepers and rescues and the Pending note stops saying "waiting for the Late RTS pipeline update". Spot-check one rescue's package count against Cortex.
8. **Rollback:** copy the `*.bak-pre-loveletter-*` folders back over pipeline/ and test/. The Late RTS page needs no change either way (new fields are additions; `by` is still a list of names). The Love Letter page works with or without the rollout (it falls back to stops and says so).

## 7. What the page reads (all gviz CSV, read-only)

| Letter field | Source | Ready? |
|---|---|---|
| Routes, LD, BUDs | Morning Count | live now |
| C0 (TX), first day training (ORE) | Morning Count tx and ore columns | after step 2 (until then, first day training falls back to training shifts and is labelled as such) |
| Total pickups and HUB (stops) | Late RTS Data, Reminders tab | live now |
| Pickups completed, HUB completed | Late RTS Snapshots summary.pickups and summary.hub | after step 6 |
| Poor pace (own driver, more than 60 min) | Late RTS Snapshots | live now (CX309 fix works on the current snapshots) |
| Sweeps and rescues (rescue = more than 2 PACKAGES) | Late RTS byDetail (pkgs) and ownTids | after step 6 / 6a; counted by stops, labelled, until pkgs publish |
| POST DVIC (post-trip vs pre-trip count) | LetterStats fleet_post_trip | after step 1a and the step 3b routine |
| POST DVIC % fallback (computed from DVIRs, labelled) | LetterStats post_trip_pct | after steps 1a and 3 |
| Netradyne hits | LetterStats netradyne_events | after steps 1a and 4 (discovery needed) |
| Packages RTS | LetterStats rts_packages | after steps 1a and 5 (discovery needed) |
