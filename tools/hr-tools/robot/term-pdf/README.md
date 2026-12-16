# BRDZ HR · Termination Rationale PDF generator (1.3.0)

```bash
cd /workspace/brdz-hr-tools/robot/term-pdf
node generate.js --bundle /path/to/bundle.json --out /path/to/out.pdf [--html out.html]
```
Renders HTML → PDF with headless Chrome (`/usr/bin/google-chrome`, or `CHROME_PATH`). `node_modules` is a symlink to
`/workspace/ops-center-build/test/node_modules` (puppeteer-core), the same one `test/` uses. If the box is replaced, run
`npm i puppeteer-core` here.

Rules built in: every sentence is either fixed section wording or a number/text taken from the bundle (counts, averages,
percentages are arithmetic on it). Missing evidence is printed as "No … data was included in this evidence bundle". All text is
HTML-escaped. Tables are sorted most recent first. A screenshot path that doesn't exist stops the build (exit 1).

Files: `generate.js` (CLI + `buildHtml/generate/validate`), `hr.js` (robot web-app calls, key read from file),
`example/example-bundle.json` (**EXAMPLE, fake data**), `make-example-assets.js` (fake route screenshots),
`sample-output.pdf` + `sample-output-page1.png` (rendered example). Tests: `test/term-pdf.test.js`, `test/term-robot-cli.test.js`.

## Bundle schema (JSON)
Relative screenshot paths are resolved from the bundle's folder.

| key | type | notes |
|---|---|---|
| `example` | bool | prints an EXAMPLE banner + footer note. Never set for real requests. |
| `requestId`, `requestedBy`, `generatedAt` | string | from the TermRequests row; `generatedAt` e.g. `Dec 10, 2026 11:15 PM ET` |
| `requesterNote` | string | the HR note from the request, printed as "Note from the requester" |
| `terminationReasonText` | string | optional; only if HR wrote it (printed as "Reason recorded by HR"). The robot never writes this. |
| `driver` | `{name, station:'DII4'\|'DII5', transporterId?, position?, hireDate?, terminationDate?}` | dates `YYYY-MM-DD` |
| `reasons` | `['Safety','Quality','Pace','Reliability']` subset | sections appear in that fixed order |
| `period` | `{from, to, note?}` | `YYYY-MM-DD`; use the row's `Period From` / `Period To` (to = termination date if HR entered one, else the request date; from = 6 months earlier) |
| `scorecard.period` | `{from, to, note?}` | actual scorecard coverage (full 6-month review period). If missing, derived from `weekStart` of the weeks |
| `scorecard.weeks[]` | `{week:'2026-W49', weekStart:'YYYY-MM-DD', overall:{tier,score?}, safety:{tier,score?,metrics:{name:value}}, quality:{…}}` | metric names/values exactly as shown in Cortex |
| `scorecard.metricNotes` | `{safety?, quality?}` | optional one-line notes copied from the scorecard legend |
| `pace` | `{unit, higherIsBetter?, driverAverage, stationAverage, averageMethod?, routesCount?, period?, coverageNote?, behindDefinition, notes?, routes:[…]}` | `driverAverage` = driver's average stops/hour across their routes in the window; `stationAverage` = station average of all drivers on the same days. Both are shown (warning if missing) |
| `pace.period` | `{from, to, note?}` | the pace window: last 90 days of the review period (Cortex route history only goes back about 90 days) |
| `*.coverageNote` | string | optional note in the "Data sources and date range" coverage table, e.g. the 90-day route-history limit |
| `pace.routes[]` | `{date, route, stops?, planned?, actual?, behindBy, rescue?, notes?, screenshots:[{path, caption?, capturedAt?}]}` | only routes meeting `behindDefinition` ("needed a rescue, or 60+ minutes behind at the last stop"), up to the 5 most recent; `rescue` = text as recorded (or true) |
| `reliability.period`, `writeups.period` | `{from, to, note?}` | actual coverage of that section (full review period) |
| `reliability` | `{period?, shiftsScheduled, shiftsWorked, callOuts:{total?, early, late, ncns, walkedOff, other?}, events:[{date,type,shift?,comment}], extraStats?:[{label,value}], notes?}` | |
| `writeups` | `{source, items:[{date, issuedDate?, area, violation?, level, status, issuedBy?, description}]}` | ALL 9MO records for the driver, as recorded |
| `sources[]` | `{name, detail?, range?, retrievedAt?}` | printed in "Data sources and date range" |

## Coverage table (12/11)
Each section can carry `period {from, to, note?}`. The PDF prints "Date range covered" in the section and a table under
"Data sources and date range" listing each included section with its range and `coverageNote`. Pace covers only the last 90 days of the
review period because Cortex route history stops there; scorecard and reliability cover the full 6 months. Job E fills these from the Cortex endpoints
listed in ROBOT.md.
