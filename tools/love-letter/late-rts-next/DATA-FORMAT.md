# Late RTS Risk: data format

Two link-shared sheets (Viewer):

1. **"BRDZ Late RTS Data"** · id `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg` · owned by clifford.stumme@gmail.com
   https://docs.google.com/spreadsheets/d/1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg/edit
   Tabs: `Snapshots`, `RequestStatus`. Lucy's routine writes these (once approved). The portal reads them with gviz.

2. **"BRDZ Late RTS Requests"** · id `1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk` · owned by brdzstummec@gmail.com
   https://docs.google.com/spreadsheets/d/1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk/edit
   Tab: `Requests`. Written only by the Google Form. The portal and the routine **read** this sheet; the routine **never writes** to it. (The Form could not be linked to the data sheet, which is on a different account.)

The portal reads tabs as CSV:
`https://docs.google.com/spreadsheets/d/<id>/gviz/tq?tqx=out:csv&headers=1&sheet=<Tab>`

Lucy writes `Snapshots` and `RequestStatus` with the Google Sheets connector (`valueInputOption=RAW`). The portal writes only through the Form.

## Tabs
| Tab | Sheet | Written by | Content |
| --- | --- | --- | --- |
| `Snapshots` | Late RTS Data | routine | One row per station+date+mode. Header: `station,date,mode,pulledAt,status,parts,json1…json8`. JSON is split every 45,000 characters (Sheets cell limit is 50,000). |
| `RequestStatus` | Late RTS Data | routine | Append-only log: `request_id,type,station,date,status,status_at_iso,detail` (last row per `request_id` wins). Used for Refresh progress. |
| `Requests` | Late RTS Requests | the Form only | `Timestamp,request_id,type,station,route_code,status,rescuer,mode,requested_by,client_epoch` |

## Source sheets (all read-only, through the Sheets connector)
| Source | What is read | Used for |
| --- | --- | --- |
| BRDZ Driver Ranking Scorecard `1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc`, **Drivers** tab (also Rankings, Settings, …) | Driver ID (= Amazon transporter ID), Driver, Other Names, Route Days (6 wk), Efficiency, Over Block %, Status; Settings window | Driver history |
| DII5 Sign Out Sheet `1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0`, **TODAY** tab (also TOMORROW) | DA NAME, STAND UP TIME, WAVE TIME (header found by "STAND UP TIME" in the first 6 rows; row 3 today) | Clock-in |
| DII4 Sign-Out Sheet `1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk`, **TODAY** tab (also TOMORROW) | Same three columns (header row 2; no RTS GOAL column) | Clock-in |

These IDs were confirmed by opening each file on Dec 7 2026. Clifford's chat labels for the first two have been swapped; the titles above are the source of truth.

No van, VIN, phone or status columns are read from the sign-out sheets.

### Sign-out sheet rules
- Rows with a blank name, "N/A", or no h:mm stand-up time (for example "CYCLE 0" rows with no time) are skipped.
- Reading stops at a second "DA NAME" header (DII4 has a helper/sweeper table below the van list).
- "Name A/Name B" on one line becomes two drivers with the same stand-up time.
- Matching to Cortex drivers (a stand-up row is never given to two drivers; ambiguous guesses are left unmatched):
  1. Exact: full first + last name (accents, apostrophes, punctuation and Jr/Sr/II ignored).
  2. Otherwise "First L" when exactly one Cortex driver today has that first name and last initial.
  3. Otherwise a first-name-only entry when exactly one Cortex driver today has that first name.
  4. Best-guess, only when unambiguous: nicknames (Mike/Michael, Chris/Christopher, Tony/Anthony, …), hyphenated or double last names, first initial + last, close spelling (Jaro-Winkler / Levenshtein) on first and last, or a unique last-name match when only one candidate remains and the first names also fit.
  Two sheet rows with the same name and different times are not guessed. The snapshot notes "clock-in matched X exact + Y best-guess of Z".
- A stand-up time is used only if it falls between 3 h before and 5 min after Amazon's planned departure. Otherwise (for example "7:40 PM" for a noon departure) the route uses Amazon's plan, and the portal lists it so the sheet can be fixed.
- If fewer than half of today's drivers match, the portal warns that the TODAY tab may not be updated yet.

## Timing model: Dec 13 2026 rebuild (Clifford, t237u–t252u). Replaces the "before departure / on the road" bullets below.
- R = Cortex routeDuration, floored to minutes (CX322 31311 s = 521). It runs from departure to planned RTS and already includes the drive back; the stem is never added again.
- Clock-in = departure − 40 (15 stand-up + 25 loadout). Limit = clock-in + 600. Day target: 10-hr 600, 8-hr 480, nursery L1/L2/L3 465/519/557 (8-hr nursery = round(420 × 75/85/92%) + 60). Percent = whole projected day ÷ target. Margin = 600 − day. Projected clock-out = clock-in + day.
- **View 1** (pre, unadjusted): day = 15 + 25 + R + 15 RTS + 30 break = R + 85 (CX322 606 = 101%).
- **View 2** (pre, adjusted): view 1 + the FULL scorecard Efficiency (minutes vs plan+60), no days/(days+5) shrink (Clifford, t253u Dec 13 2026); 0 with no history. CX322 +39.9 → 645.9 = 107.7%. `hist.effAdj` = `hist.eff`.
- **View 3** (on the road before 2:00 PM station time): same as view 2.
- **View 4** (on the road from 2:00 PM): ratio = actual ÷ planned minutes between the first and latest completed stops (out-of-order planned segments; needs 45 planned min; 0.6–1.6, else view 3). Projected last stop = latest actual + time lost (stalled) + planned minutes left × ratio. Projected return = projected last stop + stem (planned RTS − planned time of the route's original last stop), NOT scaled. Break left = 30 × remaining ÷ (delivered + remaining), delivered = first → latest completed stop. Day = 40 + (projected return − departure) + 15 + break left. CX322 at 8:31 PM: 623.5 = 103.9%.
- Auto view: pre-loadout view 2; on the road view 3 before 2 PM, view 4 from 2 PM (`summary.view`, `summary.switchAt`). Risk tiers (Clifford, Dec 13 2026, t261u), from projected minutes over the 10-hour limit (over = -margin): **High** = 60+ over, **Watch** = 20-59 over, **Low risk** (`low`) = from 20 under to 19 over, **On track** = more than 20 min to spare. Constants `CFG.HIGH_MIN_OVER` 60, `CFG.WATCH_MIN_OVER` 20, `CFG.LOW_MAX_SPARE` 20; `riskFor(margin)`. `summary.low` / `summary.ok` are new; `summary.byView` holds high/watch/low/ok for every view. Page controls (t258u): pre-loadout Plan (view 1) / Plan + pace (view 2, default, remembered as `lrPrePlan`); on the road has no toggle and uses view 3 before 2 PM, view 4 from 2 PM, with a label.
- **Rescues:** stops whose per-stop Cortex driver (`stop.tid`) is another driver are left out of the route: stop counts, pace, planned minutes left, minutes behind and the projected last stop. The stem stays the route's ORIGINAL planned stem (Clifford t252u). Cortex reassigns rescued stops to the rescuer before they are delivered (Clifford, t254u), so rescued stops are recognisable while still open. The route's own driver = its only driver; on a multi-driver route, the listed driver who has no other CX route of their own (rescuers come from their own route), else the listed driver with the most stops; they keep their scorecard modifier. Without per-stop driver ids (every capture before this change) rescued stops can't be told apart and still count; `live.rescue = {separable:false}` on multi-driver routes.
- **Rescuer rule (Clifford, t254u):** a rescuer is judged only on their own original route. Stops they rescue on someone else's route never count toward the rescuer's stop count, pace, planned minutes, latest completed stop, projected last stop or day, even when they carry the rescuer's id or appear on the rescuer's route details. A stop is treated as foreign to a route when `stop.rc` (the stop's own Cortex routeCode, kept by the capture and history) names another route, or, without rc, when it has the same planned end time AND location as a stop of a route this driver rescues on (the driver is a non-own driver on that multi-driver route). Foreign stops are also left out of the route's original last stop used for the stem. If the rescuer has finished their own route, it shows done. `live.rescue.foreign` counts foreign stops left out.
- **Wrong-route swaps:** if all of route A's last 5 completed stops were done by driver T, T isn't on A, and T is the only driver of CX route B, A and B swap drivers (names, scorecard, projections); clock-in stays with the route. Skipped (with a note) if B's own last stops point to a third driver or T is on no / several routes. Notes in `sources.routeNotes`, details in `corrections[]`, and `swappedFrom` / `swappedFromName` on the routes.
- Stored `views` are compact (see Snapshots); use `expandViews(route)` (core export, same function in the page).

## Timing model (Clifford, Dec 7 2026) — superseded by the rebuild above
- **Dec 13 2026 (Clifford): clock-in = Cortex planned departure − 40 min** (25 load-out + 15 stand-up/prep), for every route; `clockInSrc` is `cortex-departure`. The sign-out sheet is NOT used for clock-in any more (a bad sheet row once gave CX322 a 10:50 AM stand-up instead of 11:20 AM). The sheet-matching notes ("Only N of M drivers found…", "stand-up times don't fit…") are gone: `sources.sheetNotes` is always [] and `sources.standupNote` null. Old fields stay in the snapshot for compatibility: `clockInMatch`, `sheetStandup`, `wave` are null, and `sources.clockIn` keeps its old counters at 0 and adds `cortexDeparture` (routes) and `beforeDepartureMin` (40). `routedMin` = Cortex routeDuration in whole minutes, truncated (CX322 31311 s = 521.85 -> 521, as Cortex's route page shows).
- (Superseded wording kept for history:) Clock-in = stand-up time from the sign-out sheet. Otherwise Amazon's plan, departure − 15 min (marked * in the list).
- Limit = clock-in + 10 h (everyone clocks out within 10 hours).
- **Before departure:** projected clock-out = clock-in + routed minutes + 60 (15 pre-trip + 30 break + 15 RTS) + scorecard Efficiency × days ÷ (days + 5). The scorecard's Efficiency is already "average minutes over plan + 60", so it fits directly. The shrink keeps thin history from swinging the number.
- **On the road:** pace = actual ÷ planned minutes between completed stops, once 45 planned minutes are done (ignored outside 0.6–1.6). It is blended with history and fully trusted after 180 planned minutes. Projected last stop = last actual stop + time already lost if stalled + pace × planned minutes left. Then add the drive back (Amazon plan), the unused share of the 30-min break if Amazon's plan doesn't already include it, and 15 min RTS.
- Risk: **High** = past the limit. **Watch** = within 20 min of the 10-hour limit (or, rarely, over a shorter block if Cortex still reports one). **On track** otherwise. **Done** = all stops complete.
- TX routes are left out. AmFlex routes are shown in gray, not scored. Nursery routes always use a 10-hour block. Other CX routes default to a 10-hour (600 min) block when Cortex omits `blockDurationInMinutes`; that block is treated as known. There are no regular 8-hour blocks (only a leftover Cortex value would still be read as 8).

## Recommendations
- **Possible sweeper areas (pre-loadout and on the road):** High/Watch routes within 8 mi are grouped. Helpers are routes projected to finish 60+ min early within the group radius + 10 mi. A group with 0–1 helpers is red (circled), 2–3 amber, more is "covered" and not circled. Every circled group is listed, ranked, and named by the nearest town. The reason includes how many High/Watch routes are there, the worst projected overage, slow drivers (scorecard +60 min or more vs plan) on those routes, and nearby early finishers. Help needed = deficit + 30 min per route (scorecard rescue overhead: 20 pickup + 10 hassle). There is no sweeper count: dispatch decides how many to send.
- **Driver swaps (pre-loadout):** only same wave (±5 min), same block length, same van type, no nursery. A swap is suggested if the worst margin improves 10+ min, or if a slow driver (Efficiency ≥ +60) moves 5+ mi closer to the station without going under 20 min. Up to 8. The station location is needed for the "closer" rule (see LIVE-CHECKS).
- **Rescues (on the road):** for each High route, the nearest helper with spare time after 30 mph travel and the 30-min overhead. Stops to move = deficit ÷ minutes per stop. If nobody fits: "send the sweeper".

## Snapshots
A failed pull never overwrites today's last good snapshot; it is stored as `lastFailure` on it. The routine writes the packed row with `pipeline/sheet-store.js` `writeSnapshot`.

Dec 13 2026 rebuild additions (all optional; older readers ignore them): route `dayTarget, dayMin, dayPct, lenMin, view, views{1:{day,margin}, 2:{day,margin,modifier?}, 3:{sameAs:2}|{…}, 4:{day,margin,routeMin,breakMin,ratio,projLast,projReturn,stemMin,plannedLeftMin,lostMin,deliveredMin,remainingMin,basis?}}, swappedFrom?, swappedFromName?`; `live.rescue{separable, primary, stops, done, by[]}`; `live.breakAdded` (30 in views 2/3, prorated in view 4, whole minutes) and `live.projLast` follow the applied view; `summary.view, switchAt, byView`; `sources.routeNotes[], sources.stopDrivers`; top-level `corrections[]`. Captures keep the per-stop driver as `stop.tid` (Cortex route-details stops[].transporterId, else the first task's), and history keeps it (STOP_KEYS).

Snapshot JSON: `{v, station, date, mode, pulledAt, status, sources{standups, standupNote, sheetNotes[], history, positions, clockIn{standup, amazonNoMatch, amazonNoSheet, amazonBadStandup, standupShortName, exact, bestGuess, other}, historyMatched}, summary{cxRoutes, addons, avgRoutedMin, high, watch, done, avgPace, paceRoutes}, routes[{code, driver, svc, lat, lng, addon, nurseryLevel, blockHrs, routedMin, pct, dep, clockIn, clockInSrc, clockInMatch, sheetStandup, limit, projOut, margin, marginBlock, hist{status, eff, obPct, routeDays}, risk, reasons[], live{done, total, ratio, todayRatio, lastAt, behindMin, stalledMin, lostMin, finished}, pos{lat, lng, src}}], zones[], covered[], recs{areas[], swaps?} or {areas[], rescues[]}, alerts[], missingDetails[]}`

## Requests (written by the page via the Form)
- `type=status`: `request_id` (`S…`), `station`, `route_code`, `status` (`watch` / `rescue` / `ok`, or blank to clear), `rescuer` (route code, only with rescue), `requested_by`, `client_epoch`. Last row per route for today wins.
- `type=refresh`: `request_id` (`R…`), `station`, `mode` (`pre` / `live`), `requested_by`, `client_epoch`. Repeats within 5 min are merged by the portal and the routine. Requests expire after 20 min.

## RequestStatus statuses
In progress: `queued` (implied, no row yet), `running`. Terminal: `done`, `failed`, `expired`, `merged`, `rejected`.
