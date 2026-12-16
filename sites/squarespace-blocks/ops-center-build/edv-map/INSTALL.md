# EDV Mileage Map + charge check — install guide

Install-ready as of early Dec 7, 2026. For the live Squarespace paste tonight, follow **INSTALL-LIVE.md** exactly. Do not start routines or turn off the Mac Mini Slack EDV map as part of that install.

Start-of-day planning report under **Dispatch** in the Operations Center (Cliff, Dec 6–7 2026). Portal only (no Slack).
Today only. Colors and charge thresholds are unchanged. Long routes are now every EDV route of **100+ planned miles**.

## Files
| File | What it is |
| --- | --- |
| `edv-map-codeblock.html` | The whole tool: one Code Block, `.edv-` CSS, one IIFE, no globals. Tile on `#/dispatch`, report at `#/dispatch/edv-map`. Follows the existing DII4/DII5 toggle (`#brdz-dash[data-station]`, `localStorage.brdzStation`, `?station=`); read-only. |
| `pipeline/edv-snapshot.js` | Pure builder: miles + route centers + charge check + long-route van picks → one snapshot. |
| `pipeline/read_miles.py` | Reads the Sendout / Wave Sheet .xlsx (only Route, Service Type, Miles columns; never "Assigned DA"). |
| `pipeline/collect-*.js` | Read-only snippets for Lucy's signed-in tabs: Cortex route centers, Cortex Fleet vehicles (name + VIN last 6), FleetOS tracker grid. |
| `ROUTINE.md` | How the morning run works. `DATA-FORMAT.md` = sheet and snapshot format. |
| `test/` | Unit + page tests, EXAMPLE data, screenshots. Not part of the install. |
| `apps-script/Code.gs` | Unused leftover. The tool uses a link-shared sheet instead, like Morning Count and DVIC. Do not deploy this. |

## Step 1 — share the data sheet (Clifford, about 15 seconds)
The sheet is already created (headers only, no rows yet):

- Name: **BRDZ EDV Data**
- URL: https://docs.google.com/spreadsheets/d/1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw/edit
- ID: `1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw`
- Tabs: `DII5`, `DII4`
- Row 1 on both tabs: `date` | `builtAt` | `revision` | `json`
- Owned by the connected Google account **clifford.stumme@gmail.com** (not brdzstummec@gmail.com; the Drive connector is on the personal account). Lucy's morning routine writes the rows.

The Drive connector cannot turn on "anyone with the link," so this one click is still needed:
1. Open the sheet link above (signed in as Clifford).
2. **Share → General access → Anyone with the link → Viewer → Done.**

Clifford set "Anyone with the link → Viewer" (confirmed). An unauthenticated gviz read of both tabs returns HTTP 200 with the header row only. If sharing is later turned off, gviz returns HTTP 401 and the portal shows "Could not read the EDV map data."

Privacy trade-off (same idea as the DVIC sheet): anyone who has the sheet URL can read today's route codes, planned miles, route center points, van names, VIN last four, and charge readings. The sheet ID is in the page source, so treat this as unlisted, not secret. Viewers cannot edit it. No driver names, full VINs, or van GPS are stored.

## Step 2 — add the Code Block (below the existing one, and below Morning Count if installed)
1. Squarespace → Pages → **Operations Center** (password-protected) → Edit.
2. Under the last Operations Center code block: **+** → **Code**, same section/column. HTML mode, Display Source off.
3. Paste `edv-map-codeblock.html` (the sheet ID `1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw` is already filled in). Apply → Save.
   Do not touch the existing block. The page password still applies (page level).
4. Check: Dispatch shows an **EDV Mileage Map** tile in the shared tools grid (`[data-mc-tools="1"]`, with a `#mc-root` fallback), after Morning Count and before "More tools." Click it and you get "No EDV map yet for today." until the first morning run.
   Direct link: `https://ops.bigreddelivery.com/operations-center#/dispatch/edv-map`
   Exact click-by-click steps for the browser agent: `INSTALL-LIVE.md`.

## Step 3 — routines + dry run
Lucy creates the morning routines in `ROUTINE.md` only after you approve, then does one supervised dry run (shown to you first).
At go-live, **retire the Slack "EDV Mileage Map + charge check" automation** (DII5 8:40 ET, DII4 8:40 CT on the Mac Mini).
Lucy has not touched it. Turning it off is your change to make.

## Live checks a browser run must do before go-live (not possible offline)
1. **Cortex Fleet `/fleet-management/api/vehicles`**: confirm the field names (`dspVehicleId`, `vin`, `status`), any paging, and whether a
   station/service-area field exists. If it exists, station membership comes from Cortex. If not, it comes from the sign-out sheet TODAY tab.
2. **Cortex routes page**: the `route-summaries` hook still captures `routeCode`, `serviceTypeName` and `centroid` for BRDZ's companyId.
3. **FleetOS Vehicle Tracker**: header text for Name / VIN / Distance to Empty / State of Charge / Charging Status / Last Contact.
   Confirm Name = last 6 of VIN. Confirm Last Contact is an absolute date (a relative "5 min ago" needs one conversion line in
   `collect-fleetos.js`). Also confirm rows per page 100 and that all 53 vans read. Export button format is optional backup only.
4. **Slack (read-only)**: Lucy can find and download today's `BRDZ_Sendout_*.xlsx` (#dii5-brdz) and `BRDZ Wave Sheets *.xlsx`
   (#ext-dii4-brdz). A keyword file search earlier did not return them, so confirm the exact names and the download path.
5. **Sign-out sheets** (VAN NAME + LAST FOUR OF VIN only; never DA NAME). Roles are taken from the **file title**, not from memory of an ID. Both sign-out sheets have TODAY and TOMORROW tabs.
   - DII4: title "DII4 Sign-Out Sheet" `1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk`. Header row 2. VAN NAME and LAST FOUR OF VIN are present.
   - DII5: title "DII5 Sign Out Sheet" `1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0`. Header row 3, plus an extra RTS GOAL column. VAN NAME and LAST FOUR OF VIN are present. The reader looks those headers up in the first 6 rows, so both layouts work.
   - Not used: `1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc` is titled "BRDZ Driver Ranking Scorecard" (Rankings / weekly tabs; no TODAY tab, no VAN NAME or VIN columns).
6. **On the live page**: Leaflet (unpkg, pinned 1.9.4 + SRI) and OpenStreetMap tiles load. Confirm on ops.bigreddelivery.com, or switch tile provider (one line, `TILES`).

## Rollback
Delete the EDV Code Block and Save. Optionally delete or unshare the "BRDZ EDV Data" sheet. Nothing else is changed.

## Refresh buttons (Dec 12 2026): what changed in the block and what must be set up
- The block now has "Refresh charge status" (a plain "Reload" while today's map is missing) and "Refresh map", with the visible caption "Only if the scheduled pull failed". They send requests through the SAME anonymous Google Form + link-shared Requests sheet that Late RTS "Update now" uses (ids are in the block, like Late RTS; no key, no Apps Script). **Nothing for Clifford to deploy.**
- Setup already done: tab `RefreshStatus` (with its header row) exists on "BRDZ EDV Data" and is readable through the same link share.
- The 5-minute auto-reload (only while today's report is still missing; it stops once today's report is loaded) and "Reload" (when there is no map yet) never send requests.
- Without the watcher routine a request just waits and the page says so after 12 min (charge) / 25 min (full).
- Replace the existing EDV Code Block with the whole new `edv-map-codeblock.html` (same one block, same place; no other block is touched).
