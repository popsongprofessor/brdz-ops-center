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

Coming next: Late RTS (route plan + progress), Pace Check, morning pulls, EDV miles (Slack), PAVE, 9mo.

## Run

```
cp .env.example .env      # fill in SINK_URL, SINK_KEY; keep DRY_RUN=1 while checking against Grok
npm install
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

The DVIC test drives a real Chromium against a fake Cortex (same URLs and JSON shapes, made-up people) and checks the rows equal what Grok's checker gives on the same data.
