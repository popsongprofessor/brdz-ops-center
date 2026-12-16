# Live checks before install (Lucy's signed-in browser, READ-ONLY on Cortex)

Never click Save / Assign / Unassign / Edit. Read only. Times in station-local time.

## Cortex: Routes page (each station)
Open `ROUTES_URL(station, today)` (pipeline/capture-cortex.js), run HOOK right away, then READ.
1. route-summaries captured: route count matches what the page shows (≈ today's CX count). Check that routeDuration is in seconds, centroid latitude/longitude are present, `transporters[].blockDurationInMinutes` is present (540/600 vs 420/480), and `serviceTypeName` covers nursery levels and AmFlex.
2. **plannedDepartureTime**: is it on route-summaries, or only on route-details? If only on details, decide whether pre-loadout opens each route (slower) or uses stand-up times only (DII5 + DII4 now both have sheets).
3. route-details: opening one route captures `rmsRouteDetails` with stops. Confirm the field names used (sequenceNumber, tasks[].type DROP_OFF, status values COMPLETE/ATTEMPTED/…, plannedEndTime, actualEndTime) and **where each stop's lat/lng lives**.
4. plannedRtsTime: does Amazon's plan already include the 30-min break? (The code adds the unused share only if departure→RTS leaves < 25 min beyond routed time.)
5. **Live driver position**: Cortex draws drivers with MapLibre "cortex-pins". Run DISCOVER after the map has been open a few minutes and list endpoints whose path suggests location/tracking. Confirm field names (transporterId, latitude/longitude, timestamp). Until confirmed, dots use the last completed stop.
6. Timestamps: seconds vs ms (both handled; confirm).
7. Cortex looks the same as when the Slack map was built (no layout change that breaks HOOK).

## Sheets (as Clifford, through the Google Sheets connector, read-only)
8. Scorecard Drivers tab: Driver ID equals the Cortex transporterId for most drivers (`historyMatched` vs CX count). Confirm the routine can read Drivers + Settings and both sign-out TODAY tabs.
9. **Sign-out matching rate, each station**: stand-up matches vs drivers. If low, see whether the sheet uses nicknames. DII4 entries like "First L" and first-name-only are handled when unique. Check that the TODAY tab is filled before 8:35 AM. (DII4's TODAY tab had a "12/3/2026" cell and a TOMORROW tab, so check that TODAY is today's.)
10. DII4 "CYCLE 0" rows: stand-ups like 7:40 AM / 7:40 PM. Confirm with Clifford whether Cycle 0 routes appear in Cortex for BRDZ, and that "PM" there is a typo. The tool ignores times that don't fit Amazon's departure and lists them.

## Station coordinates
11. DII5 and DII4 building lat/lng (Cortex station or Clifford). Set `CFG.STATIONS.<st>.ll` or `--station-ll`. Until then the "keep slow drivers near the station" swap rule is off. Margin-based swaps still work.

## End to end (dry run)
12. Build both stations' pre-loadout at 8:45 and an on-road snapshot mid-afternoon. Compare High/Watch with the Slack map and dispatcher judgment, then review with Clifford.
