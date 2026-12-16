# EDV Map Data — sheet and snapshot format

## Sheet: "BRDZ EDV Data" (link-shared, Viewer — share still needs to be turned on)
ID: `1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw`
URL: https://docs.google.com/spreadsheets/d/1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw/edit
Two tabs, `DII5` and `DII4`. The portal reads each tab as CSV:

`https://docs.google.com/spreadsheets/d/1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw/gviz/tq?tqx=out:csv&headers=1&sheet=<STATION>`

| Column | Notes |
| --- | --- |
| `date` | Station-local `YYYY-MM-DD`. The portal only uses today's row. |
| `builtAt` | ISO timestamp of the build. |
| `revision` | 1 on the first publish, then 2, 3… when a later miles file triggers a re-run. |
| `json` | One snapshot object (below), compact JSON. Keep it under 50,000 characters (Sheets cell limit). |

Lucy's morning routine writes through the Google Sheets connector (not the portal). Failed runs write nothing, so an older day's row is left alone and the portal shows "No EDV map yet for today." If several of today's rows exist, the portal takes the highest `revision`, then the latest `builtAt`. Overwriting the station's latest row is fine; appending also works.

No driver names, full VINs, transporter IDs, or van GPS (no `latitude`/`longitude` of a van; route center points on each route are stored as `lat`/`lng`).

## Snapshot (v1), built by `pipeline/edv-snapshot.js` `build()`
```
{ v:1, station:"DII5", date:"YYYY-MM-DD", status:"ok", builtAt:ISO, revision:1, example?:true,
  miles:{ file:"BRDZ_Sendout_2026-12-07.xlsx", kind:"BRDZ Sendout"|"Wave Sheet", postedAt:ISO, fileId },
  cortexReadAt: ISO,
  routes:[ { code:"CX318", miles:116, lat, lng, svc } ],      // EDV only; lat/lng = Cortex ROUTE CENTER, never a van
  stats:{ n, lo, hi, avg },
  longRoutes:[ {code, miles} ],                                // every EDV route of 100+ planned miles, longest first
  mismatches:{ fileOnly:[codes], cortexOnly:[codes] },
  charge:{ status:"ok", readAt, counts:{ok,yellow,orange,red,noreading}, charged, partly, uncharged, maintenance, matchBasis,
           vans:[ { name, last4, matchedBy:"cortex"|"signout"|"none", cortexStatus, inMaintenance, dte, soc, charging, chargingLabel,
                    lastContact, safe, flag:"ok"|"yellow"|"orange"|"red"|"noreading" } ] }
        | { status:"unavailable", reason },
  recommend:{ status:"ok", picks:[ { code, miles, van:{name,last4,safe,dte,soc,chargingLabel}|null, margin, note? } ],
              long, covered, uncovered } | {status:"unavailable", picks, long, covered, uncovered},
  rules:{ margin, safe, minSocPct:25, staleHours:12, longRouteMinMi:100 } }
```
Rules (unchanged thresholds): safe = floor((DTE − 15) / 1.1). Red = safe < lo or SoC < 25%. Orange = safe < avg. Yellow = safe < hi. Else charged.
No reading = DTE blank/"-" or Last Contact > 12 h. Portal wording: charged = fine for any route; uncharged = red (charge first);
partly = orange/yellow. Vans in maintenance stay in these counts and get `inMaintenance: true`.
Long-route picks: every EDV route of 100+ planned miles, longest first; each gets the unused charged van with the most safe range that covers it.
Red, no-reading, in-maintenance and Cortex PENDING vans are never suggested. Uncovered routes are listed with an explicit note; `uncovered` is the shortfall count.

## On-demand refresh additions (Dec 12 2026)
- Snapshot field `chargeRefresh: { n, at, mode:"charge" }` is added by `edv-charge-post.js` (n = charge refreshes so far today). A charge refresh replaces ONLY `charge` and `recommend`; `builtAt`, `revision`, `miles`, `cortexReadAt`, `routes`, `stats`, `longRoutes`, `mismatches`, `rules` stay as built. The newest FleetOS read time is `charge.readAt`.
- Tab `RefreshStatus` on "BRDZ EDV Data": `request_id, station, date, mode, status, status_at_iso, detail`. Status values: running, done, failed, rejected, expired, merged. Append only; the last row per request_id wins. Requests themselves are rows on the Requests tab of "BRDZ Late RTS Requests" with `type=edv-refresh` and `mode=charge|full`. See EDV-REFRESH-RUN.md.
