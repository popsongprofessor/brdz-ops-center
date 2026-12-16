# Morning pipeline (Lucy's routines; NOT created yet, needs Clifford's approval)

Runs every day including weekends. Skipped on July 4, Thanksgiving, Dec 25, Dec 26, Jan 1. Station-local time.

| | DII5 (ET) | DII4 (CT) |
| --- | --- | --- |
| Start | 8:40 AM | 8:40 AM |
| Miles file | `BRDZ_Sendout_<date>.xlsx` in #dii5-brdz | newest `BRDZ Wave Sheets <MM-DD-YY>.xlsx` in #ext-dii4-brdz that has EDV rows with planned miles (see below) |
| Give up | 9:15 AM | 9:15 AM |
| Revision watch | every 15 min until 10:30 AM | every 15 min until 10:30 AM |

The give-up time stays 35 minutes after start, the same window DII5 already used.

DII4 often posts two Slack files with the same display name on the same morning: a Cycle 0 TX
sheet first (gas TX routes, Planned Miles empty, no EDV rows), then a later Cycle 1 CX sheet
with Planned Miles filled. Tell them apart by Slack file id and posted time, not the filename.
The pipeline must use the newest file that has EDV rows with miles. A TX-only or no-miles
wave sheet is "not yet," not a failure.

Each run (read-only everywhere; Amazon channels are never posted to or reacted to):
1. Slack: find today's miles file(s). If none, re-check every 3 min until the give-up time. Then stop, put nothing in the portal,
   and message Clifford in the chat. For DII4, collect every same-named wave sheet posted today, not just the first.
2. Download the candidate(s) to a temporary folder → `read_miles.py <ST> <file> [<file> ...] <date>`.
   The script tries the newest file first (by mtime) and uses the newest one that has EDV rows with miles.
   If the result is `notYet` (DII4 TX-only or Planned Miles still empty), re-check every 3 min until the give-up time; do not treat that as a failed run.
   Exit 2 means a real parse error: stop and notify.
3. Cortex routes page: navigate and run `collect-cortex-routes.js` right away, then poll `window.__edvRoutes`. If a login page or
   no routes show by the give-up time, stop and notify.
4. Cortex Fleet: run `collect-cortex-vehicles.js` (van name + VIN last 6 only). Sign-out TODAY tab: VAN NAME + LAST FOUR OF VIN only.
   Roles are taken from the **file title**, not from memory of an ID:
   - DII4: title "DII4 Sign-Out Sheet" `1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk`. Tabs TODAY / TOMORROW. Header is row 2. VAN NAME and LAST FOUR OF VIN are present.
   - DII5: title "DII5 Sign Out Sheet" `1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0`. Same two tabs. Header is row 3, with an extra RTS GOAL column between WAVE TIME/Q LANE and VAN NAME. VAN NAME and LAST FOUR OF VIN are present.
   - Not used: `1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc` is titled "BRDZ Driver Ranking Scorecard."
   - The reader finds the header by the words "VAN NAME" and "VIN" in the first 6 rows, so both layouts work. It reads only those two columns, never DA NAME.
5. FleetOS last, so readings are fresh: Vehicle Tracker, 100 rows per page, run `collect-fleetos.js`. On a sign-in page, sign in with
   the saved vault login (8168076). If that fails, use `charge:{unavailable:"<reason>"}`; the map still publishes.
6. `edv-snapshot.build(...)` → write the snapshot to **BRDZ EDV Data** (`1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw`), tab for that station (date, builtAt, revision, json).
   Delete the temp folder.
7. Notify Clifford in chat only on failure or mismatches (counts and codes only).

Revision rule (Cliff Q7; window chosen by Lucy): after the first publish, every 15 min until 10:30 AM local, look for a miles file
posted later than the one used. If found, re-run steps 2–6 and publish `revision+1` (the page shows "Update N").
If a revision run fails, the earlier map stays and Clifford is told in chat. A later TX-only or no-miles file is `notYet` and must not replace a published CX map.
Why 10:30: Late changes still help dispatch before most vans leave. After that, the start-of-day report is past its use.

## On-demand refresh (Dec 12 2026)
The morning build above is the only scheduled FleetOS pull. "Refresh charge status" (FleetOS only) and "Refresh map" (fail-safe, only if the scheduled pull failed) on the page are answered by a separate watcher (every 5 min, 7:00 AM-9:55 PM ET, silent unless it runs). Runbook: EDV-REFRESH-RUN.md. A full refresh re-runs steps 1-6 above with `edv-post.js <ST> --force` (same miles file keeps the revision).
