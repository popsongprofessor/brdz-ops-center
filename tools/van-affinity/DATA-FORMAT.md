# Van Affinity: data format

The page reads two link-shared Google Sheets with gviz CSV (the same way as Morning Count, DVIC and Late RTS):
`https://docs.google.com/spreadsheets/d/<id>/gviz/tq?tqx=out:csv&headers=1&sheet=<Tab>`. It writes nothing and needs no Apps Script.

| Sheet | Tab | Written by | Used for |
| --- | --- | --- | --- |
| **BRDZ Van Affinity Data** `1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0` (created Dec 11 2026; link-share Viewer still pending) | `Fleet` | box routine (Sheets connector, RAW) | Each station's vans: type, grounded, Last Resort, on loan |
| | `VanHistory` | box routine: one-time backfill, then nightly append | Driver-van-day rows for the last 35 days (the page counts 30) |
| | `Status` | box routine | Last build times and counts (shown in the page footer/notes; optional) |
| **BRDZ Late RTS Data** `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg` (exists) | `Snapshots` | Late RTS routine (unchanged) | Today's routes: code, driver, transporterIds, svc (service type), nurseryLevel. The page uses the newest `ok` row for the station and today (pre-loadout or live). |

All cells are written as text (`valueInputOption=RAW`) so `0270` stays `0270` and TRUE/FALSE stay strings.
Privacy: like the DVIC sheet, driver names and VIN last 4 are readable by anyone with the link. No full VINs, phones or IDs other than Amazon transporter IDs are stored.

## Fleet
Header: `station,vin4,van_name,van_type,cortex_status,signout_status,grounded,last_resort,unavailable,unavailable_reason,cortex_read_at,signout_read_at,updated_at,vin`
- One row per van per station, the whole tab rewritten on each build (both stations).
- `van_type`: `EDV`, `XL`, `L`, `CDV` (Cortex `serviceType` when known, else the sign-out `VAN SIZE`). The sign-out "O" (other) van is left out.
- `grounded=TRUE`: Cortex Fleet `operationalStatus` = `GROUNDED`, or sign-out `OPERATIONAL STATUS` = `Down`. Never suggested.
- `last_resort=TRUE`: sign-out status `Last Resort`. Used only after every other van of that type is taken; the row says so.
- `unavailable=TRUE`: sign-out status names the other station (on loan), or a Cortex van of this station that is not on the sign-out sheet.
- `vin` (column N, added Dec 11 2026 for the route-sheet PDF overlay): full 17-character VIN, from the Cortex Fleet vehicle list (`vin` in the capture), else kept from the previous Fleet row, else `overlay/data/vin-lookup.json`. Blank when unknown (DII4 van 2050). The page ignores a VIN whose last 4 do not equal `vin4`. No phone numbers, no driver data.
- `cortex_read_at` empty = no Cortex read; the page then warns "Grounded status today is from the sign-out sheet only".

## VanHistory
Header: `date,station,transporter_id,driver_name,vin4,van_name,van_type,route_code,route_type,source,inspected_at_iso`
- One row per station-local date + van + driver (a driver doing two pre-trips on one van in a day counts once).
- `source`: `backfill` (Cortex Fleet inspections, one-time) or `dvic` (nightly from the DVIC sheet). A `dvic` row replaces a `backfill` row for the same key.
- `transporter_id` may be blank when a name could not be matched; the page then matches on the driver name.
- Kept 35 days (the merge script drops older rows); the page counts days in `[today − 30, today − 1]`.

## Status (optional)
Header: `station,date,built_at_iso,history_from,history_to,history_rows,history_days,backfill_done,fleet_updated_at,cortex_read_at,notes`

## Engine rules (src/engine.js, identical in the page and the tests)
1. Route type from Cortex service type: Rivian/Electric = EDV, Extra Large Van = XL, Large Van = L, Custom Delivery Van = CDV. Nursery (any level, incl. "- Electric Vehicle") and On-Road Experience = nursery: XL or L. TX (Cycle 0) routes are dropped.
2. Affinity = days in the last 30 the driver did the pre-trip on that van. Ranked by runs, then most recent, then name.
3. Saved overrides are placed first. Then the highest run count in the station wins a van (ties: bigger share of that driver's runs, better rank, more recent, route code). Grounded, unavailable and Last Resort vans are skipped.
4. Drivers with no familiar van left get a free normal van of an allowed type (nursery: the type the driver drives more, else XL then L).
5. Only then Last Resort vans (familiar ones first).
6. Still nothing: van blank + "Not service-type compliant: no <type> van available". A van of another size is never suggested and the override menu only lists compliant types.
7. Live override: giving a van that another row holds blanks that row ("Blanked: <van> was given to <driver> (<route>) by dispatch. Pick another van."), highlights it and shows a banner with a link to it. Overrides are kept in the browser (localStorage, per station and day) and re-applied on Submit; everyone else is re-recommended around them.


Driver source (Clifford t139u, Dec 11 2026): which driver is on which route comes from Cortex (Late RTS Snapshots, built from the Cortex Routes page). The sign-out sheet supplies only van name, VIN last 4, size and OPERATIONAL STATUS; its DA NAME column is not read.


- `van_no` (column O, added Dec 13 2026 for the stamp's "#12 BISHOP"): the sign-out sheet's VAN # for that van (matched by VIN last 4). Blank for a Cortex-only van that is not on the sign-out sheet (the stamp then shows the name alone). No driver data.


## Refresh requests (Dec 13 2026, Clifford pt228u): the page's Refresh button
The page writes nothing to these sheets directly; it files rows on the **BRDZ Late RTS Requests** Form (same Form and entry ids as the Late RTS Update button) and reads `Requests`, `RequestStatus`, Status and Snapshots back with gviz.
| Row | Fields | Answered by |
| --- | --- | --- |
| Drivers | `type=refresh`, `mode=pre` (before 12:15 PM station time) or `live`, `station`, `requested_by=van-affinity:<V id>`, `client_epoch` | the existing Late RTS manual Update watcher (Cortex pull, shared browser lock). Done when a newer Snapshots row exists. Rejected "updated N min before the request" = already fresh. |
| Vans | `type=va_fleet`, `request_id=V...`, `station`, `requested_by=van-affinity`, `client_epoch` | the same watcher routine, step 0: `pipeline/va-requests.js check` -> `pipeline/fleet-refresh.js` (connector-only rebuild of Fleet from the sign-out TODAY tab with `build-fleet.js --prev` semantics; the other station's rows are kept untouched) -> `check` again marks it done. |
- RequestStatus rows for va_fleet: `request_id,type=va_fleet,station,date,status,status_at_iso,detail`; statuses running, done, failed (running over 15 min), expired (30 min unanswered), rejected (no-route day). The page also treats `Status.fleet_updated_at` at or after the request (or after the box marked it running) as done.
- `Status.fleet_updated_at` for (station, local today) is what the page shows as "vans as of". `fleet-refresh.js` adds the (station, today) Status row when the morning run has not, and appends "fleet refreshed from sign-out <time>Z" to notes (replaced, not stacked).
- Page behaviour: Refresh is per station (button reads "Refresh DII5" / "Refresh DII4"); drivers are asked for only inside the Late RTS hours (pre 7:30 AM to 2:00 PM, on-the-road 12:15 PM to 10:30 PM ET / 11:00 PM CT, station time) and not when that pull is under 10 minutes old; the vans are always asked for. A Refresh that someone else (or the schedule) started shows up as pending on every open page. Gives up after 30 minutes with a warning.
- Late RTS ignores any request `type` other than refresh / status, so `va_fleet` rows do not affect that page or its watcher. A pre-loadout drivers row does show on the Late RTS page as a normal "Update requested".
- `pipeline/va-requests.js file --station DII5|DII4` files the same pair from the box (for the scheduled 9:00 / 9:30 / 10:00 (10:30 DII4) routine). Tests: `test/refresh.test.js` (box side, 17) and `test/refresh-ui.test.js` (headless Chrome, 28).
