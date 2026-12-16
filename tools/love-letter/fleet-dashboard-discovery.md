# Cortex Fleet dashboard: post-trip / pre-trip DVIC figure (discovery)

Discovered 2026-12-14 at 11:26 PM-11:33 PM ET (04:26-04:33Z Dec 15) by Lucy, read-only, box Chrome over the local DevTools port with the shared browser lock held (job fleet-discovery / dvic-fleet-discovery), Cortex already signed in. No clicks, no Save, nothing written anywhere.
No tokens, cookies, phones, driver names or transporter IDs are in this file.

## 1. Where the card is
Page: `https://logistics.amazon.com/fleet-management?navMenuVariant=external` (Administration > Fleet > Dashboard).
Card "Today's completed DVIC & VSA" shows, in this reading order (number first, label after):
`141 Pre-trip DVIC`, `132 Post-trip DVIC`, `9 Post-trip remaining`, `0 New defects`.

## 2. Which request carries it
There is no dashboard-specific endpoint. The card is computed IN THE BROWSER from one same-origin GET:

- Method: GET (cookie session, same-origin, no body)
- URL pattern: `https://logistics.amazon.com/fleet-management/api/inspection-stats?startTimestamp=<epoch ms>`
- `startTimestamp` = start of "today" in the browser's zone: seen 1797224400000 = 2026-12-14T05:00:00Z = midnight ET Dec 14. Passing another value was NOT tested.
- Station: NOT a request parameter. The response is DSP-wide (all stations in one list). Station is split client-side (see section 4).
- Date: only through startTimestamp above (there is no date param; the card is always "today" since that timestamp).
- Same call is what the DVIC pipelines already use (capture-dvic.template.js, loadStats).

Companion call the page also makes (needed to split by station): `GET /fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING`.

### Response shape (inspection-stats; key names and types only)
```
{ inspectionsStatList: [ { vehicleIdentifier: <VIN string>,
      inspectionStats: [ { inspectionType: "PRE_TRIP_DVIC" | "POST_TRIP_DVIC" | "VSA" | ...,
                           totalInspectionsDone: number,
                           inspectionDetails: [ { serviceAreaId: string, reporterId: string } ] } ] } ],
  providerId: string }
```
Vehicles response (fields used): `data.vehicles[].vin`, `.operationalStatus` (OPERATIONAL | GROUNDED), `.status`, `.serviceStation.{serviceAreaId, stationCode, serviceAreaName}`.

## 3. The exact formula (from the page's own bundle, function XJ with counter KL)
For every vehicle in the list (the dashboard's station filter, default "All", filters this vehicle list):
```
KL(type) = number of DISTINCT (reporterId + "-" + serviceAreaId) pairs in inspectionStats[inspectionType == type].inspectionDetails
preTrip   += KL(PRE_TRIP_DVIC)
postTrip  += KL(POST_TRIP_DVIC)
remaining += max(0, KL(PRE) - KL(POST))
```
So the figure is a count of distinct driver+station pre-trips / post-trips per van, summed. It is NOT vans, and not a percent. A van pre-tripped by two DAs counts 2. Raw `totalInspectionsDone` sums (143 pre / 134 post) do NOT match the card (141 / 132); the distinct-pair counter does.
Replica: `/workspace/love-letter-design/fleet-discovery/dashboard-formula.js` (prints counts only).

## 4. Values seen (all taken the evening of 2026-12-14, ET date 2026-12-14)
Card as shown on screen (read twice, at 11:26 PM and 11:29 PM ET, same both times): **Pre-trip 141, Post-trip 132, Post-trip remaining 9** (station filter "All" = both stations together; 159 total active vans, 148 operational, 11 grounded).

Per station, by running the same formula on the vehicles whose `serviceStation.stationCode` is that station (this is what the dashboard shows when its station dropdown is set to that station; I did NOT click the dropdown, so this is derived, not read off the screen):

| Station | Pre-trip | Post-trip | Remaining | Post/Pre |
|---|---|---|---|---|
| DII5 | 99 | 93 | 6 | 93.9% |
| DII4 | 42 | 39 | 3 | 92.9% |
| Both (card "All") | 141 | 132 | 9 | 93.6% |

Check: 99+42 = 141, 93+39 = 132, 6+3 = 9, which reproduces the on-screen card exactly.
Vans in the response: 137 vehicles with any stats (DII5 98, DII4 39 by vehicle home station).
The page re-fetched nothing between loads and the numbers were identical at 04:26Z, 04:29Z and 04:32Z (nothing new late at night).

Service area ids: DII5 ee398185-5f7b-4242-b63b-7defc3651b01, DII4 010acaed-66b1-44e8-983f-2165ee4604e3.

Two ways to split by station and they differ slightly:
- by `vehicle.serviceStation` (what the dashboard filter does): DII5 99/93, DII4 42/39
- by `inspectionDetails[].serviceAreaId` (where the inspection was reported): DII5 vans 97 pre / 92 post, DII4 vans 39 pre / 37 post (van counts, see section 5)

## 5. Comparison with the computed figure (dvic-late.js, van mode, fresh capture at 11:32 PM ET Dec 14)
Capture made with the existing DVIC CDP capture in a sandbox (DVIC_RUNS and DVIC_DOWNLOADS pointed at /tmp, so the real DVIC run files and Downloads were not touched). dvic-late.js printed a plan only; NOTHING was written to LetterStats.

| Station | dvic-late.js (vans closed / vans with pre-trip) | Dashboard card Post/Pre (distinct DA+station pairs) |
|---|---|---|
| DII5 | 95% (92 of 97 vans) | 93 of 99 = 93.9% |
| DII4 | 92% (36 of 39 vans) | 39 of 42 = 92.9% |

They differ because the units differ: dvic-late counts vans (a van is closed only if a POST_TRIP comes after its last pre-trip; grounded vans left out), the dashboard counts distinct DA+station pre/post pairs, and splits by the van's home station. For the Love Letter "Fleet dashboard figure compared to pre dvic trip count" the dashboard pair is: post = 93 / pre = 99 (DII5), post = 39 / pre = 42 (DII4).

## 6. Tooling notes for Puddleglum
- discover-sniffer.js only knows kinds netradyne and rts. LUCY-HANDOFF.md step 4 tells the routine to run it with kind `fleet`, which exits with usage. fleet-capture.js (mentioned there) does not exist in capture-next/. Probes I used: `/workspace/love-letter-design/fleet-discovery/fleet-probe.js` (the sniffer's HOOK, own tab, no clicks), `fleet-bundle-probe.js`, `fleet-bundle-save.js`.
- Recommended capture: reuse the existing capture's inspection-stats + vehicles GETs (same calls the DVIC capture makes) and apply dashboard-formula.js. The DVIC capture's saved `vehicles` entries do not keep `serviceStation`, so a fleet capture must keep `vehicles[].vin` + `serviceStation.stationCode`, or split by home-station from the vehicle list.
- The "today" window flips at midnight ET (startTimestamp). DII4's 10 PM CT run is still safe (11 PM ET), but anything after midnight ET reads the next day.
- A station dropdown exists on the dashboard ("All" combobox next to the Dashboard tab). Not clicked; it only filters the already-loaded list.
