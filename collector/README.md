# BRDZ collector

One plain program (no AI) that pulls the data for every Ops Center tool, on the Mac mini.
Design: [Ops Center data collector plan](https://claude.ai/artifact/6X76FexksCLSQF6T7k5VWp) and `docs/ARCHITECTURE.md`.

- **One browser, one queue.** Only the collector opens Cortex, one job at a time, so jobs never collide (Grok's lock-file timeouts).
- **Fixed timetable** in `src/config.js` (station-local times). A slot up to 10 minutes late still runs; older slots are skipped.
- **Plain code after each pull.** Each job reuses Grok's tested tool code under `sites/squarespace-blocks/ops-center-build/`, so the output matches the old routines, and writes the same sheet rows the site already reads.
- **One sheet writer.** All writes go through the `apps-script/CollectorSink.gs` web app (key in Script properties, allow-listed sheet ids).
- **Read-only in Cortex.** Never clicks Save, Assign, Unassign or Edit, and never calls Cortex's signed route APIs itself; it reads what the page loads.

## Jobs

| Job | When | Pull | Writes |
|---|---|---|---|
| `dvic` | 11:30, 12:00, 12:30, 1:00, 1:30, 2:00 station-local | Cortex routes page + Fleet inspections | "BRDZ DVIC Data": `Rows_<station>`, `Status` |
| `late-rts` | every 30 min at :15/:45 station-local; DII5 12:15 PM to 10:15 PM ET, DII4 12:15 PM to 10:45 PM CT | Cortex routes page, each CX route opened in the app | "BRDZ Late RTS Data": `Snapshots` (one packed row per station per day) |
| `morning-count` | 8:30, 8:35, 8:40, 8:45 station-local | Cortex routes page + scheduling roster (same-origin GET) | "BRDZ Morning Count Data": station tab, counts only |
| `van-affinity` | 7:45 AM ET, both stations in one run | Cortex Fleet vehicle list (one GET) + sign-out TODAY (vans only) | "BRDZ Van Affinity Data": `Fleet`, `Status` |
| `edv` | 8:40 to 9:15 every 5 min, then 9:30 to 10:30 every 15 min, station-local | Slack (read-only) xlsx posted today, matched by content not name; Cortex route centers only when there is a new file | "BRDZ EDV Data": station tab, one row per day (revision +1 on a newer file) |

Late RTS still to port from Grok: carrying slow routes over from the previous update, the pace texts, and the page's Update button (it should call the collector instead of a Google Form that a watcher polls).
Coming next: Pace Check, morning pulls, EDV miles (Slack), PAVE, 9mo.

Nothing runs on no-route days (Jul 4, Thanksgiving, Dec 25, Dec 26, Jan 1).

## Run

```
cp .env.example .env      # fill in SINK_URL, SINK_KEY; keep DRY_RUN=1 while checking against Grok
npm install
node src/main.js --signin           # opens Cortex in the collector's Chrome for a person to sign in (about weekly)
node src/main.js --check-sink       # can the sheet writer reach every sheet? (reads only)
node src/main.js --once dvic DII4   # one check now
node src/main.js                    # run on the timetable
```

The first run opens a Chrome window with its own profile: sign in to Cortex there once (about weekly after that).
With `DRY_RUN=1` nothing is written to sheets; each write is saved under `DATA_DIR/dry-run/` for comparison.
Raw captures (driver names) are kept under `DATA_DIR/captures/` for 14 days, private to the Mac user.

## Test

```
npm test
```

Late RTS reads the scorecard and today's sign-out sheet through the same Apps Script (it runs as brdzstummec, so the sign-out sheets need no link sharing).

The DVIC and Late RTS tests drive a real Chromium against a fake Cortex (same URLs and JSON shapes, made-up people) and checks the rows equal what Grok's checker gives on the same data.

## Morning group notes
- `edv` needs `SLACK_BOT_TOKEN` in `.env` (scopes groups:history, groups:read, files:read) and Python 3 with openpyxl (`pip3 install --user openpyxl`). `node src/main.js --check-slack` downloads the newest miles file of the last 2 days, reads it, deletes it, prints counts only.
- EDV charge check reads Rivian FleetOS in the collector profile (`node src/main.js --signin fleetos` once). Not ported yet: Morning Count reductions (Slack), Late RTS pre-loadout snapshot, VTO requests.
- Before going live the sink's ALLOWED_SHEETS needs the Morning Count, Van Affinity and EDV sheet ids, and brdzstummec needs edit access to Van Affinity Data (owned by Clifford's personal Gmail).

## HR jobs (moved from Grok's Emeth, Dec 2026)

Runbook of what Emeth did: `tools/hr-tools/ROBOT.md`. Same web app, same queues, same rules (`tools/hr-tools/robot/swap-rules.js`).

| Job | When | Status |
|---|---|---|
| `hr-swaps` (Job A) | 4:00 PM ET daily + the Shift Swaps "Check Discord" button (polled every minute) | built, HR dry run |
| `hr-callouts` (Job C) | Mon & Thu 8:52 AM ET | built: 9mo window + already-in-9mo skip + prior count + Unsigned mirror |
| `hr-swap-exec` (Job B: Cortex shift moves + tagged Discord posts) | decisions polled every 2 min, 6 AM-11:30 PM ET | built; Cortex moves only with `HR_CORTEX_WRITES=1` |
| `hr-writeups-exec` (Job D: 9mo issue, reminder texts, Dismiss deletes) | Tue & Fri 12:05 AM ET; texts polled every 2 min 8 AM-9 PM ET | built; `HR_9MO_SEND=0` = drafts only |
| `hr-term` (Job E: termination rationale PDF) | Queued requests polled every 5 min, 6 AM-11:30 PM ET; one per run, up to ~20 min | built; read only in Cortex and 9mo |
| `hr-drivers` (driver search list for Job E) | 5:40 AM ET daily | built |

- Reading #shift-swaps is the one AI step: `src/hr/swap-match.js` sends the last 7 days of messages and the station's roster
  names to the Claude API (Clifford's choice, 2026-12-18) and checks every answer in plain code. Sam still approves every swap.
- `HR_DRY_RUN=1` (default) keeps every HR write (queue upserts and marks, scan reports, Discord posts, texts) in
  `DATA_DIR/hr-dry-run/`. It is separate from `DRY_RUN`, which is already 0 for the sheet pulls.
- `.env` needs `HR_URL`, `HR_ROBOT_KEY`, `DISCORD_BOT_TOKEN`, `ANTHROPIC_API_KEY`, `HR_SAM_PHONE` (see `.env.example`),
  and `npm install` in this folder for `@anthropic-ai/sdk`.
- The button: HR web app 1.7.0 (`tools/hr-tools/apps-script/Code.gs`) adds `robotWork` and a `poll` value for the webhook
  Script Properties. Set `SWAP_SCAN_WEBHOOK_URL` (and later `SWAP_DECIDE_WEBHOOK_URL`) to `poll` only at switch-over, when
  Emeth's webhook routines are turned off.
- Try one run: `node src/main.js --once hr-swaps DII5` (both stations) or `--once hr-callouts DII4`.
- Cortex shift moves (`src/hr/cortex-shifts.js`) use the week page's own calls (POST / PUT `/scheduling/home/api/v2/provisionalASMs`),
  add first then delete, re-reading the roster after each. Repeating shifts, work blocks, unavailable shift types and unclear
  drivers are refused for a person. Open question: the page adds shifts as DRAFT; check after the first real swap whether
  the new shift shows as published to AtoZ.
- 9mo (`src/hr/ninemo.js`): the page's own API (`https://api.9mo.ai/api`, cookie session of the collector's Chrome), opened via
  `/scorecard/daily` (the homepage asks to log in). Write-ups carry no station: it comes from the driver in 9mo people.
  Sent write-ups use the signed-in 9mo login's saved signature (Clifford's), Coached By Samantha Hill.
- Job E (`src/jobs/hr-term.js`, readers in `src/hr/term-data.js`): Associates -> transporter id (unique name match, else Failed),
  weekly scorecard `da_dsp_station_weekly_performance` in 4-week blocks, rosters for reliability, pace from the page's own
  `summaries` / `route-summaries` / `route-details` responses (those calls are signed; never fetched directly) on the driver's
  worked days in the last 90 days, 9mo records. "Significantly behind" = Cortex recorded a rescue, or the driver's last
  drop-off ended 60+ min after plan (`HR_TERM_RESCUE=multi` also counts a second driver on the route; `HR_TERM_ROUTES=0` = averages only).
  PDF = Grok's `tools/hr-tools/robot/term-pdf/generate.js` HTML printed by a separate headless Chrome (JS off, no network).
  The work folder (`DATA_DIR/term-run/<id>`, personnel data) is deleted after upload.

## Weekly Ops Manager report

`ops-report-pull` (Mon 5:30 AM ET) and `ops-report` (Mon 6:00 AM ET) email Clifford the week before: Ops Manager check-offs next to the
numbers behind them, led by whether each task was done on time. Sources and how each number is worked out are at the top of `src/jobs/ops-report.js`; targets are in `src/ops-report-view.js`.
Monthly and quarterly tasks are reported for the period the week started in. Later tries at 6:20 and 7:00 only send if 6:00 did not (the web app sends each week once).
Setup: Pages secret `REPORT_KEY` (same value in `.env`), the sink web app with `REPORT_TO` set, the "BRDZ OPS WEEKLY LOVE LETTER" sheet in the
sink's `READ_SHEETS` and shared to brdzstummec as Viewer, then `OPS_REPORT=live`. Try it: `node src/main.js --once ops-report DII5`
(without `live` nothing is sent; the page is kept in `DATA_DIR/ops-report/`).

## Daily Dispatcher report

When dispatch presses Submit on the Dispatcher checklist, `src/dispatch-report.js` (looks once a minute, both stations) emails that station's day to the
addresses in the sink's `DISPATCH_REPORT_TO` property, then texts `DISPATCH_TEXT_TO` that it is there. One report per station per day. With no Submit by 11:30 PM
station time, it goes out as filled out so far and says it was not submitted (not on no-route days).
Setup: `REPORT_KEY` as above, the current `CollectorSink.gs` deployed with `DISPATCH_REPORT_TO` set, then `DISPATCH_REPORT=live`.
Look at one without sending: `node src/main.js --once dispatch-report DII5` (today's page so far, kept in `DATA_DIR/dispatch-report/`).

`dispatch-week` (Mon 6:00 AM ET, later tries 6:20 and 7:00) emails the same addresses the week's red flags by dispatcher: tasks finished late and tasks marked
not completed, both stations. Tasks nobody ticked are listed by station and day without a name. Look at one without sending: `node src/main.js --once dispatch-week DII5`.

## Netradyne hits for Safety Downgrades

`safety-feed` (6:35 AM, 2:40 PM and 9:50 PM station time) reads Cortex's Safety Dashboard events and posts them to the site's Safety Downgrades page (HR),
where new ones wait in Undetermined. The site skips drivers who are inactive or not on the HR driver list, and never changes a hit it already has.
The first run per station loads everything since 2026-11-26; later runs read the last 8 days. To load it all again, delete `DATA_DIR/safety-feed/<station>.json`.
Setup: `REPORT_KEY` as above. Run it now: `node src/main.js --once safety-feed DII5` (with `DRY_RUN=1` it only logs counts).
