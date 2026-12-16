# HANDOFF · (see ROUND 5 at the bottom for the current state) Driver Performance v6 (round 4 + 4b: Close removed; includes v5 round 3 + "Populate")
Built 12/10–12/11/2026 for Clifford (round 3: pt55u; button follow-up: pt57u). **Staged only, not deployed.** Nothing was saved to Squarespace, the Apps Script was not redeployed,
nothing was written to Asana and nothing was written to any spreadsheet. Puddleglum publishes.
Secrets: `blocks/drivers-block.NEXT.html` contains the same API key as the live block (unchanged). Don't paste it into chat or screenshots.
`ASANA_PAT` stays in Script Properties; the page never sees it.

This replaces the earlier v4 handoff (severity levels, no-wipe saving, due-date colours, Asana tasks, list history, "On list N days"). Everything from v4 is kept unless listed below.

## Files (all under `/workspace/brdz-robot-script/`)
| File | Replaces | Notes |
|---|---|---|
| `next/DriverTool.NEXT.gs` | the **whole** script file `DriverTool.gs` in "BRDZ Robot Tools" | diff: `next/DriverTool.NEXT.diff`. Version string `2026-12-11-round4b` (round 4b). |
| `next/Code.NEXT.gs` | script file `Code.gs` | **unchanged since v4**: one new line in `doGet` (`case 'driversAsanaTasks'`). diff: `next/Code.NEXT.diff` (40 lines). If another update also changes Code.gs, apply this diff by hand. |
| `blocks/drivers-block.NEXT.html` | the **Driver Performance** Code Block on the Big Red Operations Center page | same exec URL and key as now. diff (key redacted): `blocks/drivers-block.NEXT.diff` |
| `next/drivers-block.template.html` | — | same block with `__DP_URL__`/`__DP_KEY__` placeholders (for review/tests) |
| `next/history-backfill-preview.csv` | — | the 241 rows the backfill will write with the v5 rules (review only) |
| `test/run-tests.NEXT.sh`, `test/driver-next.test.js`, `test/ui-next.build.js`, `test/fixtures/*` | — | tests (all pass) |

No other block, script file, VanTool.gs, CortexPull.gs or appsscript.json changes. No new scopes.

## What changed in round 3

### Data rules (server)
1. **Station = where the driver actually drives.** Counted (non-AT) route days in the 6-week window: the station with at least **75%** of them wins; otherwise (mixed) **DII5**. No counted route days → the scorecard label stays.
   On 12/10 data exactly the 7 expected drivers move from DII4 to DII5: Montana Cates, Shelby Fredenburg, David Myers, Jaymin Velez, Jeison Hernandez Padilla, Rodney Mitchell Jr, Masha Nolte. Nobody moves to DII4.
   The row shows the assigned station, with "scorecard: DII4" underneath when it differs.
2. **Missing 9mo rating does not count against a driver.** When there is no 9mo rating and no 9mo score, the driver's **Safety & Quality average** is used for that category and shown as a percentage ("S&Q 96.8%"), never "pending".
   Colours are the scorecard Settings cutoffs for Safety & Quality: **Blue 94+ (Platinum), Green 90+ (Gold), Yellow 80+ (Silver), Red under 80 (Bronze)**. Blue and Green count as fine, Yellow as yellow, Red as red.
   If there is neither a rating nor an S&Q average, the cell is neutral and 9mo is left out. On 12/10 data 22 drivers have no 9mo rating; all 22 have an S&Q average (13 blue, 5 green, 4 yellow, 0 red).
3. **Efficiency is recomputed from Route Days** with these rules (with all rules off it equals the scorecard's own Efficiency column for all 214 drivers):
   - **AT routes are ignored entirely** (not a route day, not in the average). Detection: the Route Days "Route" name starts with `AT` (AT28 etc.). Route Days has no stop counts, so the name is the marker. 82 AT rows exist, 76 in the window.
   - **Impossible values are dropped:** a day with Min Over below **−300** is left out (routes are ~600 min). This catches Brianne Clayton's −744 on CX296 11/23. 4 days are dropped in the window. Any floor from −200 to none gives the same severities.
   - **Out of order:** the day's value is replaced by (time of the last stop actually completed − planned time of the route's planned last stop). Route Days does **not** contain stop times, so:
     - a built-in one-off fix sets Dakota Mendez, CX296, 11/23 to **+12** (6:48 vs 6:36);
     - more fixes can be added without code in an optional tab **"Driver Tool Route Fixes"** in BRDZ Ops Center Data, columns `Date | Route | Driver ID | Min Over | Why`;
     - if the weekly run ever adds the columns `Out Of Order`, `Last Stop Actual`, `Last Stop Planned` to Route Days, they are used automatically.
   - **Single-day cap ±150:** each remaining day is capped to between −150 and +150 before averaging (297 days affected in the window). A cap of 200 would list 61 drivers, 250 → 62, no cap → 64.
   - Route days and weeks worked are counted the same way, so reliability (points ÷ weeks worked) follows.
4. **Names.** Route Days, Safety & Quality and the Drivers tab carry the Driver ID, so their spelling differences are matched by ID: DeWayne Jr / DeWayne Jackson Jr, Jeremy Lopez / Jeremy Feliciano Lopez, Trinity Beasley / Trinity Michele Dawson Beasley,
   Shawn Regenos / Shawn Colter Regenos, and the two "Brandon Johnson" drivers (Route Days) = Brandon Alexander Johnson "Sr." (A9X93ZST4EURY) and Brandon Damarco Johnson (AKPDWXEKOHHNQ), kept separate by ID.
   The Awareness Log has names only: "Shawn Colter" (11/8, 1 pt) is matched to Shawn Regenos by a conservative fuzzy match (same first name, all its words appear in the other name). A bare "Brandon Johnson" is **not** guessed: it is flagged with both candidates.
   Asana task matching uses the same spellings; a task that only says "Brandon Johnson" is linked to neither and listed under `ambiguous`.
5. **Trend arrows.** Each category compares this 6-week window with the window one week earlier. Lower is better for efficiency, reliability and awareness; higher is better for Safety & Quality (used as the 9mo trend).
   Tolerances for "about the same": efficiency ±5 min, reliability ±0.05, awareness any change, S&Q ±1 point. The arrow beside severity compares with the previous data week's recorded severity.
   ▲ green = better, ▼ red = worse, ▬ = about the same; legend above the table, details in the tooltip.

### The button: "Populate" (pt57u)
- The single button is **"↻ Populate"** again (the earlier "Update list" name is gone everywhere, including helper text, status and error messages). It still re-reads the scorecard and the saved list first.
- Helper text: **"Pulls the latest scorecard, adds newly flagged drivers and greys out ones who no longer qualify. Never removes anyone: use Remove or Close on a row for that."**
- Populate does only two things:
  1. **adds** drivers newly flagged at severity 1–3 (in the current station, or both if "Both stations" is ticked);
  2. **greys out** drivers who no longer qualify: no longer severity 1–3, or no longer in the data. Greyed rows stay on the list, grey, with the date and reason ("No longer severity 1–3" / "Not in the data this week").
- Populate **never removes** a driver and never changes owners, due dates, notes or sent links. Closed drivers are left alone. Drivers added by hand are never greyed.
- A greyed driver who qualifies again becomes **active again**; this starts a **new stay** (history row `reactivated`, "On list" counts from that day).
- Double/triple clicks are ignored. If the saved list can't be read, Populate changes and saves nothing and says so.
- Page load still does not add or grey drivers by itself.

### Remove, Close, Closed section
- Each row has **Remove** and **Close** buttons (the old "Not a problem" checkbox is gone). These are the only ways a driver leaves the list.
  - **Remove** takes the driver off. It lasts for the current data week (Populate won't re-add them until the next week's data) and has Undo.
  - **Close** opens a small form: closed date (default today, Detroit) and a reason/note. The row moves to the **Closed** section (driver, station, closed date, reason, days on list, owner, note, Reopen). The history tab gets a `closed` row, which ends the stay on the closed date.
- **Closed date source:** by default the date entered in this tool (today unless changed). If a matched Asana task in "Cliff Assigned Tasks" is completed, the row shows **"Asana task completed <date> – close?"**; one click closes the driver with that completion date (Detroit date). It never closes by itself.
  The Asana read does return `completed_at` (already in its opt_fields). A closed driver who is flagged again later shows "Flagged again since … – reopen?" in the Closed section; nothing is reopened automatically.
- History: `added by hand` rows are written only for hand-added rows that are still active.

### Asana
- New tasks are titled **"<Driver Name> – <Issue> – <Action>"**, e.g. `Ashley Dill – Severity 2 (Efficiency) – decide at staff mtg`. Issue = severity plus the red categories; Action = the first line of the row's note, or "Review".
- The body includes the note, the summary, and links back to the tool: `https://ops.bigreddelivery.com/operations-center#/planning/drivers?driver=<ID>` (opens the page and highlights that driver) and the plain list link.
- The main Operations Center block's router tolerates `#/planning/drivers?driver=…`: it splits the hash on `/`, sees `planning`, and shows the Planning view, exactly as for `#/planning/drivers`; the Driver Performance block then shows itself. No router change needed.
- Existing Asana tasks are never edited. Greyed and closed rows are not sent.

### Kept from before
Severity 1–3 with no action recommendations; Asana tasks under each person and driver; due dates red = overdue or due today, yellow = due tomorrow (Detroit date); history log and "On list N days"; per-row merge via ops;
nothing cleared when a new week starts; editing locked if the saved list can't be loaded; manual add.

## New server pieces
- Saved-list ops: `grey`, `ungrey`, `close`, `reopen` (plus the existing `upsert`, `dismiss` = Remove, `undismiss`, `remove`). New row fields: `greyed`, `greyReason`, `closed {on, reason, by, source, asanaGid}`, `reactivatedAt`, `stays`, `closedLog`.
- History tab sources added: `closed` (Window start = closed date, Red = reason) and `reactivated`. Backfill rows are now `backfill (S&Q for 9mo)`.
- Optional tab "Driver Tool Route Fixes" (see above). Reads added: Reliability Log, Awareness Log, Safety & Quality.
- New editor function **`driverToolHistoryBackfillRebuild()`**: deletes only earlier-week rows whose Source starts with `backfill`, then writes the backfill with the v5 rules. `live`, `added by hand`, `closed` and `reactivated` rows are never touched.
  The older `driverToolHistoryBackfill()` only adds weeks that have no rows, so it would skip weeks already back-filled with the old rules; use the rebuild.

## Deploy order (Puddleglum)
1. **Apps Script first** (project "BRDZ Robot Tools", signed in as BRDZ Robot brdzstummec@gmail.com):
   1. Copy the current `DriverTool.gs` and `Code.gs` text somewhere safe (rollback).
   2. `DriverTool.gs`: select all → paste `next/DriverTool.NEXT.gs` → save.
   3. `Code.gs`: only needed if the v4 Code.gs is not deployed yet: apply `next/Code.NEXT.diff` → save.
   4. Run **selfTest** (read-only). Expect `selfTest OK`; the driver dry-run line should say about **55 on the list** on 12/10 data.
   5. **Deploy → Manage deployments → pencil on the existing web-app deployment → Version: New version** → description `driver tool round 3` → Deploy. **Same URL** (do not create a new deployment).
   6. Run **driverToolHistoryBackfillRebuild** once from the editor. On 12/10 data it writes **241** backfill rows (W45–W48). It writes only to "Driver Tool History".
2. **Then the block** (Squarespace, page "BIG RED OPERATIONS CENTER"):
   1. Back up the current Driver Performance Code Block text.
   2. Replace its content with `blocks/drivers-block.NEXT.html` (HTML mode on, Display Source off). Save.

## How to test (live, after deploy)
From the box (never print the key):
```bash
URL='https://script.google.com/macros/s/AKfycbwvtykONXQb6rhHOQiEoTokniKDVl1o2RYVh_r53eMC-XjnaORtNp9NlieV-CGF1j9G/exec'; KEY=$(cat /workspace/brdz-robot-script/.api-key)
curl -sL "$URL?key=$KEY&action=drivers" | python3 -c "import sys,json;j=json.load(sys.stdin)['data'];print(j['version'],j['listed'],j['historyAvailable'],len(j['stationChanges']))"
#   → 2026-12-10-round3 {'DII4': 12, 'DII5': 43} True 7   (counts move with new scorecard data)
curl -sL "$URL?key=$KEY&action=driversState" | python3 -c "import sys,json;j=json.load(sys.stdin)['data'];print(len(j['rows']))"
#   → 20 or more (the rows saved on 12/9 must still be there)
```
On the page (`#/planning/drivers`, hard refresh):
- The only list button is **↻ Populate**, with the helper text above. No "Update list", "Refresh data" or "Not a problem" wording.
- Press **Populate**: newly flagged drivers are added; saved drivers who no longer qualify turn grey but stay. Press it again: nothing changes. Nobody disappears.
- Each row has **Remove** and **Close**. Close asks for a date and reason; the driver moves to **Closed**; **Reopen** brings them back.
- Rows show trend arrows, the assigned station, and "S&Q nn.n%" for drivers without a 9mo rating.
- Due cells: red = overdue/today, yellow = due tomorrow.
- A link ending `#/planning/drivers?driver=<Driver ID>` opens the page with that driver's row highlighted.
- **Don't press Send to Asana** to test unless Clifford okays a test task.
Locally any time: `bash /workspace/brdz-robot-script/test/run-tests.NEXT.sh` → `ALL NEXT CHECKS OK`.

## Rollback
Paste back the saved `DriverTool.gs`/`Code.gs`, deploy a new version on the same deployment, and put the backed-up block back. The saved list stays compatible (v5 only adds fields).
Rows greyed or closed by v5 are simply ordinary rows to the old code. The history tab can stay.

## Tests
`bash test/run-tests.NEXT.sh` → `ALL NEXT CHECKS OK` (round 4b): backend 163, router 25, cortex 22, UI 79 + 6 (saved list unreadable) + 6 (deep link) + 32 (round 4/4b: filters, actions, privacy, no Close). Backend also passes with TZ=UTC.
(Under TZ=Pacific/Auckland one history end-date check fails; it failed the same way before round 3.)
(Under TZ=Pacific/Auckland one history end-date check fails; it failed the same way before round 3.)
(Under TZ=Pacific/Auckland one history end-date check fails; it failed the same way before round 3.)

## Round 4 (12/11/2026, Clifford pt63u) · staged as v6, version string `2026-12-11-round4`

### 1. Top cards are filter buttons
- All 8 top cards are `<button>` elements with `aria-pressed`, a hover state, a focus outline, a pointer cursor and a dark outline when active: **All on list**, **Severity 3**, **Severity 2**, **Severity 1**, **Overdue or due today**, **Due tomorrow**, **Greyed out**, **Closed**.
- **All on list** (was "Drivers who qualify") shows every not-closed row on the saved list for the current station view, greyed rows included. Its count is the number of rows in the table, so label, count and table agree. Before this, the card counted drivers who qualify in the data while the table showed the saved list.
- **Severity 3 / 2 / 1** show only the rows on the list whose current severity is that number.
- **Overdue or due today** and **Due tomorrow** show only rows whose due cell has that colour. They use the same `dueInfo` as the cells.
- **Greyed out** shows only greyed rows. **Closed** hides the table rows and shows the Closed section.
- Clicking the active card again, or clicking **All on list**, clears the filter. While a filter is on, a bar above the table says "Showing only: <card> (n)" with a **Show all** button.
- If a filter matches nothing, the table shows "No drivers match <card>" with a **Show all** button.
- While a non-closed filter is on, the Closed section is hidden.
- Card counts and filters share the same helpers (`listIds`, `closedIds`, `dueLevel`, `FILTERS`), so a card's number always equals the rows shown when it is clicked.

### 2. Action choices are back (no automatic recommendations)
- New **Actions** column between **Why** and **Owner**. The free-text **Note** column stays.
- Each row has 5 tick-box choices, in the earlier order: Monitor, Coach, Downgrade, Required Improvement Plan, Termination Review. More than one can be picked. Picked choices are highlighted in their old colours.
- Nothing is pre-ticked. The tool still does not recommend an action. The old saved `actions` from the pre-v4 tool were automatic suggestions, so they are ignored unless the row has `actionsSet: true`.
- A human pick saves `actions` (known choices only, in severity order) and `actionsSet: true` through the existing per-row `upsert` ops. A client cannot set `actionsSet` on its own.
- Once a row is sent to Asana, its action choices are disabled, like Owner, Due and Note.
- **Asana title:** `<Driver Name> – <Issue> – <Chosen Action(s)>`, e.g. `Jane Doe – Severity 3 (9mo, Efficiency) – Required Improvement Plan + Downgrade`. If no action is picked, the first line of the note is used, or `Review`.
- **Asana body:** starts with `Action chosen: …` or `Actions chosen: …` when actions were picked. It keeps the note, the summary and the deep link `…#/planning/drivers?driver=<ID>`.
- Send to Asana needs only an owner, as before. Rows with no action picked can still be sent.

### 3. Bottom "Cliff Assigned Tasks · by person" panel removed
- The panel's HTML, CSS (`.people`, `.person`) and `renderPeople()` are gone.
- `driversAsanaTasks` now returns a private view (`dtAsanaPrivate_`): only tasks this tool created (from the Driver Tool Log) and tasks linked to a driver on the list. Each kept task is marked `sentByTool`. `byAssignee` is always `{}`, and `privateView` is `true`.
- Under a driver's name, the UI lists only tasks this tool created (`sentByTool`).
- The "Asana task completed <date> – close?" check can still use a completed task linked to that driver.

### Answers to Clifford's other questions
- **Remove vs Close:**
  - **Remove** takes the driver off the saved list for the current data week. It has Undo and is disabled for rows already sent to Asana. From the next data week, Populate can add the driver again if they qualify.
  - **Close** records that the issue was dealt with. It asks for a closed date (default today, Detroit) and a reason. The row moves to the Closed section, and the history ends the stay on that date. **Reopen** brings the driver back.
- **Asana column (right side):** it only shows something after a row has been sent: "Sent ✓" with the link, and "done in Asana" if the task is completed. Before that it was blank, which is what Clifford saw. It now shows "—" when nothing was sent, and its header has a tooltip.
- **Trend arrows:** each category arrow compares this 6-week average with the 6-week average of the window ending one week earlier. It is not the most recent week vs the week before.
  - Tolerances: efficiency ±5 min, reliability ±0.05 pts/wk, awareness any change, S&Q ±1.
  - The severity arrow compares the current severity with the severity recorded for the previous data week.
  - The "Latest wk" column is shown next to it for reference only.

### Deploy order for round 4 (Puddleglum)
1. Apps Script: back up the live `DriverTool.gs`, replace it with `next/DriverTool.NEXT.gs`, save, and run **selfTest**. Then Manage deployments → existing deployment → New version `driver tool round 4` (same URL). `Code.gs` is unchanged. No backfill rebuild is needed.
2. Squarespace: back up the current Driver Performance Code Block, replace it with `blocks/drivers-block.NEXT.html`, and save.
3. Check: `action=drivers` returns `2026-12-11-round4`, and `driversAsanaTasks` returns `byAssignee: {}`. On the page, click each card and check the Actions column. Don't press Send to Asana to test.
4. Rollback: restore the round-3 `DriverTool.gs` and block. Saved action picks are simply ignored by round-3 code.

## Round 4b (12/11/2026, Clifford pt66u): Close removed · staged, version string `2026-12-11-round4b`

Clifford: "I think we can just keep remove and not have close. If we were going to close somebody, we would just select [re]move."

- **Removed from the page:**
  - the per-row **Close** button and its inline Close form;
  - the **Closed** section at the bottom;
  - the **Closed** top card, which leaves **7** clickable filter cards: All on list, Severity 3, Severity 2, Severity 1, Overdue or due today, Due tomorrow, Greyed out;
  - the "Asana task completed <date> – close?" prompt, and the Reopen button.
- The first column header is now **Remove**. The intro, the Populate help text, the legend and the rules list mention only Remove. The rules text now says Remove is the only way off the list, including when a driver is done. It also says Remove does not change anything in Asana.
- **Remove works on every row, including rows already sent to Asana.** The button is no longer disabled on sent rows. Undo is still offered, and Undo brings back the Asana link too.
- Remove keeps its behaviour: the driver is off the saved list for the current data week, so Populate will not re-add them this week. If they still qualify in a later data week, Populate can add them again.
- **Server (`next/DriverTool.NEXT.gs`):**
  - The `dismiss` op no longer refuses rows that have a `sentUrl`. This was the only server change; the version string is now `2026-12-11-round4b`.
  - The `close`/`reopen` ops and the history handling stay, so saved data stays compatible.
  - A row that was closed in an earlier version now shows as an ordinary row on the list, so it is not lost. It can be removed with Remove. The 12/10 saved state had no closed rows.
- Round-4 features are unchanged: filter cards, the Actions column and Asana titles/body, and the removed by-person panel.

### Deploy note for round 4b
If round 4 has not been published yet, publish these round-4b files instead. The steps are the same as round 4:
1. Apps Script: replace `DriverTool.gs` with `next/DriverTool.NEXT.gs` and deploy a new version on the same deployment.
2. Squarespace: replace the Driver Performance block with `blocks/drivers-block.NEXT.html`.

`action=drivers` should then return `2026-12-11-round4b`.

## Files, sizes and sha256
| File | Bytes | sha256 |
|---|---|---|
| `next/DriverTool.NEXT.gs` | 79938 | `0942df85812c85e7c9eceaf15cef07abd27bd17bb1d07d7f9b8343f0517d8c20` |
| `next/Code.NEXT.gs` | 8980 | `989b6b741ddb287b00691a0d55614d161f836db0a8805a34dca226c9a60d1e1c` |
| `blocks/drivers-block.NEXT.html` | 56162 | `2e94dcf13e6f202fa83359623ffaf5b028af9dfb6e90c22e41aff4013d01eee7` |
| `next/drivers-block.template.html` | 56022 | `3fed9763b94fee92f0d0fe7c6c70a293a280fd9643f26606112c421f7d88c2c2` |
| `next/DriverTool.NEXT.diff` | 92485 | `d7d1be4fec43c876e8bc37800d05840eabdf73a8b81bddff96fd32b2e76c5796` |
| `next/Code.NEXT.diff` | 3190 | `37977952ec7803588b68c3284d11cdb126e8d9b9b6fb5223991d77ccbfb4a10c` |
| `blocks/drivers-block.NEXT.diff` | 71739 | `b9a5531cac1fc0cb4615c381454f28f81677a7b47db964185c63b77cafa6fe5a` |
| `next/history-backfill-preview.csv` | 24406 | `5beb97a4eb9d510deec3f6b030618944e979d7969c5692cee6c7c198d37f947b` |
| `test/driver-next.test.js` | 48794 | `d7d04a6e625447b04e098ff4de156a3b703b2bb0001edc5eee17302dcfbaa013` |
| `test/ui-next.build.js` | 35516 | `5d42e0dd898e71c64727e31d9bb2b4fee27ef6ba2643ef5dab4ca54389158ecb` |
| `test/run-tests.NEXT.sh` | 3025 | `1affc45129c501a49e3d252e925f82ea5df59607daf403e133986c3805ebebdd` |
| `test/fixtures/load.js` | 1417 | `d9be0dcbf9e62f8c079ae05f26fc32db557d0059ea2a96e97136d1d7eed60409` |
| `test/fixtures/routedays-full.json` | 1086144 | `e6606bac2035ddf40ca4f23bb5540bf98edf55493e74fed07c431dbd1d69bfc6` |
| `test/fixtures/sq-weekly.json` | 103819 | `e51b7d2c4a34cfc6f7957a87b248377ceaabf16a053ee698b03292e3e1714510` |

Files as they were before round 4b are copied in `/workspace/driver-round4b/pre-snapshot/`. Earlier copies: `/workspace/driver-round4/pre-round4-snapshot/`, `/workspace/driver-round3/pre-round3-snapshot/`.

## Layout update (12/13/2026, Clifford pt72u): wider Why column · staged only, not published

Front-end table layout only. No Apps Script change (`DriverTool.NEXT.gs` untouched). Nothing was published; Puddleglum publishes.

**Base:** the live page `https://ops.bigreddelivery.com/tools/drivers` (= `/tmp/cf-deploy/dist/tools/drivers.html`, sha256 `a919aaf6…f63`), whose driver block is exactly the 12/11 round 4b block `blocks/drivers-block.NEXT.html` inside Puddleglum's page shell. The shell is unchanged in the staged file.

**Backup of the pre-layout staged files:** `next/pre-layout-2026-12-13/`.

### Staged files (`/workspace/driver-layout-1213/stage/`)
| File | Bytes | sha256 | Use |
|---|---|---|---|
| `drivers.NEXT.html` | 63530 | `e779cd1ae99004b0d9c1dbdbb20ae928aaf5372ca7010e4c1869a3cbfc73414b` | **Deploy this as `tools/drivers.html`** on ops.bigreddelivery.com. Same exec URL and key as live. |
| `drivers-block.NEXT.html` | 57609 | `5d9837a7c574bf02ba94ee0741c4382b88c87ec1f979d0ae9b2d628f8cd1b7e5` | the edited block alone (with key), for reference |
| `drivers-block.template.NEXT.html` | 57469 | `d9ecb95c4126372558aa1cb956e5b821d5764304c2e69e2b9d16ee9f9f8daeb3` | same block with `__DP_URL__`/`__DP_KEY__` placeholders (tests) |
| `drivers.NEXT.diff` | 14004 | `b4c487c11d3594ffb0681241da1f561dee4d1d549eadc54f165bf85f422790c3` | diff: live `tools/drivers.html` → `drivers.NEXT.html` (no key lines) |
| `drivers-block.NEXT.diff` | 13977 | `879e61a370973d69b328029f1b899f885134116e68cc358b9b710eb7314b66b3` | diff of the block alone |

### Changes
1. Actions checkbox "Required Improvement Plan" shows **RIP**; tooltip = full name.
2. "Termination Review" shows **Term Review**; tooltip = full name. Saved values and Asana text keep the full names.
3. "Last 2 wks" efficiency column removed; "Latest wk" renamed **Last week**. The Asana task body (built by the backend) still lists "last 2 wk"; left unchanged.
4. "Y" column: the only matching header is **Why**, which is the reasons column Clifford wants widened, so nothing was removed. Possible trim (not done): Why repeats the red/yellow reasons and the "no 9mo rating: showing the Safety & Quality average" note already shown in the rating cell.
5. Owner and Due stacked in one **Owner / Due** column (owner select on top, due date under it). Due colours (red overdue/today, yellow tomorrow) and saving unchanged. Rows for drivers no longer in the data show the owner text and "Due <date>".
6. Station merged into Driver: **"Name - DII5"**; badges stay under the name; the "scorecard: …" note moves under the name. Station filtering uses the data, not the column.
7. Widths: Why min-width 300px (260px at ≤1100px), old 260px max-width removed; Actions stacked vertically; tighter cell padding; Note input 120px. 17 → 14 columns.

### Result (fixture data, Both stations + Populate, 61 rows, served over HTTP)
| Width | Why before | Why after |
|---|---|---|
| 1440px | 76px | 300px |
| 1024px | 76px | 260px |
The table is still slightly wider than its container (1440: 1427 vs 1376px; 1024: 1387 vs 992px), so a little horizontal scroll remains. No console errors.
Screenshots: `/workspace/driver-layout-1213/{before,after}-{1440,1024}.png`.

### Tests
Copy of the suite in `/workspace/driver-layout-1213/test/` pointed at the staged template: `bash run-tests.NEXT.sh` → `ALL NEXT CHECKS OK`. Backend 163, router 25, cortex 22, UI 97 (incl. 17 new layout checks) + 6 + 6 + 32. The two cell-index checks were shifted by one because the Station column is gone.
The DII4 / Both-stations checks failed at first because of the test, not the page: the 12/10 saved-list fixture has only DII5 rows (20 DII5 + 1 kept DII5 row), so the DII4 view was correctly empty. The checks now run last, turn on Both stations, press Populate (adds the 12 flagged DII4 drivers), and then check the DII4, DII5 and Both views.

### Deploy (Puddleglum)
1. Back up the current `tools/drivers.html`.
2. Replace it with `/workspace/driver-layout-1213/stage/drivers.NEXT.html` and deploy the site.
3. Check `https://ops.bigreddelivery.com/planning/drivers` at desktop and ~1024px: headers, "Name - DII5", RIP / Term Review, Owner over Due, Why width. Do not press Send to Asana.
No Apps Script deploy.


---

# ROUND 5 (12/13/2026) · Communication, new severity table, sticky headings, Why column removed · STAGED ONLY, NOT PUBLISHED

Version string: `2026-12-13-round5`. This round supersedes the "Layout update" section below. Clifford's decisions (12/13): Communication is the fifth graded category; efficiency per-day cap is now +/-300; 9MO naming; severity table v9; Why column removed; sticky headings; 9MO "High" is blue; the "Due tomorrow" and "Greyed out" cards are gone.

## Rules (backend, `next/DriverTool.NEXT.gs`)
- Categories: 9MO ranking (S&Q fallback kept when there is no 9MO rating), Efficiency, Reliability, Awareness, **Communication** (average 1-5 from the Drivers tab; Settings cutoffs Blue >= 4.0, Green >= 3.0, Yellow >= 2.0, Red < 2.0; no rating = not graded).
- Efficiency keeps its adjustments (AT routes ignored, days under -300 dropped, fewer than 3 route days = not graded, out-of-order fix) but the per-day cap is **+/-300** (was 150).
- Severity (v9): 2 or more reds = 3; 1 red + 2 or more yellows = 3; 1 red + 0-1 yellow = 2; 0 reds + 3 or more yellows = 2; 0 reds + exactly 2 yellows = 1; 0 reds + 0-1 yellow = not listed. Yellows are counted across all five categories.
- Visible text says "9MO" (never "9mo"/"9-month"). Asana summary now reads "Efficiency (6 wk): X · last week: Y" (no "last 2 wk") and adds "Communication: n.nn (avg 1-5)".
- Backfill rows now round pace to one decimal like live; history-backfill-preview.csv regenerated (267 rows). Backfill has no Communication (no weekly history).

## Page (`stage/drivers.NEXT.html` and the two block copies)
- "Why" column removed (header, cells, CSS). Reasons stay in the backend data and in the Asana task. Communication has its own narrow graded column ("Comm. avg 1-5"). Efficiency notes live in a small (i) marker with a tooltip.
- Sticky column headings: th is position:sticky; top:0 with a solid background and z-index. Because the shell stretches the page's iframe to its full content height, page-level sticky cannot work, so the table box (.dp-wrap) is its own scroller with max-height = parent window height - 150px (min 360px), set by sizeWrap() through the CSS variable --dp-wrap-max. Rows scroll under the heading inside that box.
- 9MO "High" chip is blue (t-blue); Normal is green; others unchanged.
- Top cards: All on list, Severity 3, Severity 2, Severity 1, Overdue or due today (five, filling the row; 3 columns under 820px, 2 under 520px). Yellow due-tomorrow highlight in Owner/Due and greyed rows still work.
- Columns rebalanced: 1440px table 1374px in a 1374px box (no horizontal scroll); 1024px table 998px in 998px (no horizontal scroll).
- Kept: RIP, Term Review, "Last week", combined Owner/Due, "Name - Station", compact table.

## Tests
- `bash /workspace/brdz-robot-script/test/run-tests.NEXT.sh` (backend suite, 12/11 UI tests against the old block): backend 183/0, router 25/0, cortex 22/0, UI 79/0, statefail 6/0, deeplink 6/0, round4 33/0. ALL OK. Two old UI checks were adjusted because Severity 3 now has rows.
- `bash /workspace/driver-layout-1213/test/run-tests.NEXT.sh` (tests the real staged page): backend 183/0, router 25/0, cortex 22/0, UI 103/0, statefail 6/0, deeplink 6/0, round4 32/0, step 5 sticky headless checks at 1440 and 1024 (11 checks each, shell-emulating harness in `/workspace/driver-layout-1213/harness/`). ALL OK.
- Note: both run-tests scripts copy `*.gs` with `cp -rL` (a plain `cp -r` copied symlinks and overwrote the repo DriverTool.gs/Code.gs during testing; those two files were restored from the round 3 snapshot, sha 3459a956... and 6313aae2...).

## Replay of the 12/10 snapshot vs scorecard colors (incl. Communication)
- Tool: Severity 3 / 2 / 1 = 7 / 37 / 25 (69 listed; DII5 56, DII4 13). Scorecard colors under the same table: 8 / 40 / 26 (74 listed).
- James Jones now 1, Haley Jones 2 (only 1 non-AT route day, efficiency not graded; reliability red), Kawonna Harris 3.
- 8 remaining differences, all from the kept efficiency rules: Jacob Figueroa, Jeremy Lopez, Damien Fowler, Dennis Lawson, Haley Jones, Jonathon Wise, Preston Shannon, Samuel Pinedo.

## Files, sizes and sha256 (round 5)
| File | Bytes | sha256 |
|---|---|---|
| next/DriverTool.NEXT.gs | 82023 | 6647adcda6e2f3fa5fdc374d44a5a17aaea821521e07bc2f862eaa0695776efc |
| next/Code.NEXT.gs (unchanged) | 8980 | 989b6b741ddb287b00691a0d55614d161f836db0a8805a34dca226c9a60d1e1c |
| stage/drivers.NEXT.html (whole page, replaces /tools/drivers.html) | 66003 | 3689f915047009b212d3c7840319460405a7bee704cd4e7ef253e62a1ca187dd |
| stage/drivers-block.NEXT.html (Squarespace block, with URL/key) | 60082 | 1c55e1eb77a670e8576bada0662e281c0c0ad495656b1459f60029cfae758db4 |
| stage/drivers-block.template.NEXT.html (placeholders) | 59942 | 240eb9857e64d727f4c80fa0cc1c88bbe61e96c39a176055ca63b25a03e8cbc9 |
| next/DriverTool.NEXT.diff (vs repo DriverTool.gs) | 94575 | f727cdf51afae53695e8f74039dece643dfddeb542457d2112fc1e59d58aa6f4 |
| next/DriverTool.NEXT.vs-round4b.diff (vs 12/11 round 4b NEXT) | 15038 | f2dc2c3cab33d21a9c80f41c82aa192cf10ac5692be89a8870f436dac7dc01fa |
| stage/drivers.NEXT.diff (vs live /tools/drivers.html) | 33153 | fc6c1f70172f2f14b8043b3b6da7de6574920c7eafaa12676afe3e7c416d25fb |
| next/history-backfill-preview.csv | 26875 | 4aca93cfeb77893b222551668ba662bc19b75a098230061278294179b8f7030b |
| test/driver-next.test.js | 55830 | 4e5ea41b8137e0910eebcecb1a108ba8eee46798988c1b4db04ec85e7ce7e27c |
| sandbox test/ui-next.build.js (layout tests) | 46366 | e473cd3af11cf00d07091fb45664cb17b914d625b6b032c6f23842eef03f39f1 |
| sandbox test/run-tests.NEXT.sh | 3448 | a13bc384eee0aadb98d96958bd53970509e2baa2de84c6d2beb55f522f2d7f4a |

Backups of the pre-round-5 files: `next/pre-logic-2026-12-13/` (backend/tests/HANDOFF) and `/workspace/driver-layout-1213/stage/pre-comm/` (page).

## Deploy (Puddleglum, only after Clifford approves)
1. Apps Script: back up the current DriverTool.gs, paste `next/DriverTool.NEXT.gs` over it (Code.gs unchanged), run selfTest, Deploy > Manage deployments > edit the existing deployment > New version (same URL). Verify `action=drivers` returns version 2026-12-13-round5.
2. Optional: run `driverToolHistoryBackfillRebuild` (cap and rules changed the backfilled rows).
3. Replace the page `/tools/drivers.html` on ops.bigreddelivery.com with `stage/drivers.NEXT.html` (the Squarespace block copy is only for the old embed route).
4. Rollback: previous DriverTool.gs from step 1 and the previous drivers.html.


---

# ROUND 6 (12/13/2026) · Yellow efficiency + rescued more than 25% = at least Severity 1 · STAGED ONLY, NOT PUBLISHED

Version string: `2026-12-13-round6`. Clifford (pt85u): "a driver should be listed as a Severity 1 if their efficiency is yellow and they are rescued more than 25% of the time."

## Rule
- After the v9 severity is computed: if the driver's **efficiency grade is Yellow** (not Red, not "few", not green/blue) AND the 6-week **rescued %** (rescuedPct: share of counted non-AT route days with a rescue, the same number shown on the page) is **strictly greater than 25%**, severity = max(v9 severity, 1). A v9 Severity 2 or 3 stays.
- New setting `DT_RULES.rescuedSev1 = 0.25`. The bold rescued display threshold `rescued: 0.40` is unchanged. Exactly 25% does not qualify.
- Reason text: `Yellow efficiency + rescued NN%` is added to the driver's reasons (Asana body "Severity: … — …") and to the notes, which the page shows in the (i) tooltip by the driver's name. No page change was needed.
- History backfill now also passes rescuedPct, so rebuilt history follows the same rule (preview grew from 267 to 356 rows).
- Existing rules are unchanged.

## Replay (12/10 snapshot, and the live 12/13 export in /workspace/brdz-rescue-analysis/)
- 12/10: Severity 3 / 2 / 1 = 7 / 37 / 44, 88 listed (DII5 69, DII4 19); round 5 was 7 / 37 / 25, 69 listed.
- Live export: 7 / 37 / 43, 87 listed (round 5: 7 / 37 / 24, 68 listed).
- 19 drivers newly listed at Severity 1 (same 19 in both data sets): Brian Horton Jr (DII4, 50.0%), Kayla Musch (DII4, 35.3%), Khaliyah Stewart (DII4, 32.0%), Michael Brown (DII4, 26.7%), Noah Guardiola (DII4, 60.0%), Tyrone Campbell (DII4, 40.0%), Bryan Benitez (DII5, 35.7%), Carson Sult (DII5, 29.4%), Chaylin Janesheski (DII5, 30.0%), Chloe Hampton (DII5, 47.8%), Dayton William Quinn (DII5, 41.7%), Evan Brown (DII5, 36.4%), Jacob Williams (DII5, 33.3%), Jason Gayosso (DII5, 42.1%), Jordan Stevens (DII5, 36.8%), Luke Wilson (DII5, 26.3%), Marcus Manda (DII5, 42.9%), Terrel Harris (DII5, 33.3%), Tihesha Gary (DII5, 25.9%).
- 7 more tool-yellow drivers are above 25% but were already listed (26 total, matching the rescue analysis): Giovanni Estrada Carlos and Joshua Alcindor (Severity 3), Antjuan Scott, Dandre Jackson, Joseph York, Katelynn Churchill, Kaelyn Sullivan (Severity 1).
- Toney Randle (yellow efficiency, exactly 25%) stays not listed.
- Against the scorecard colours, the differences are now the earlier 8 (kept efficiency rules) plus these 19, which the scorecard does not list because it has no rescued rule.

## Tests
- Backend: 207 passed, 0 failed (was 183; 24 round 6 checks incl. exactly 25%, 25.1%, red efficiency + 60% rescued, higher severities kept, custom setting, Dayton Quinn, Toney Randle).
- `bash /workspace/brdz-robot-script/test/run-tests.NEXT.sh`: ALL OK (UI 79/0, statefail 6/0, deeplink 6/0, round4 33/0, router 25/0, cortex 22/0).
- `bash /workspace/driver-layout-1213/test/run-tests.NEXT.sh`: ALL OK (UI 103/0, statefail 6/0, deeplink 6/0, round4 32/0, sticky 1440 and 1024 11/11).
- Both scripts copy with `cp -rL`; repo Code.gs / DriverTool.gs unchanged.

## Files
| File | Bytes | sha256 |
|---|---|---|
| next/DriverTool.NEXT.gs | 82856 | 3c6fb15bb6cd477b57d7509b5fb0247ae08a60e47ceef350f25ac9da072b1d2a |
| next/Code.NEXT.gs (unchanged) | 8980 | 989b6b741ddb287b00691a0d55614d161f836db0a8805a34dca226c9a60d1e1c |
| stage/drivers.NEXT.html (unchanged in round 6) | 66003 | 3689f915047009b212d3c7840319460405a7bee704cd4e7ef253e62a1ca187dd |
| next/history-backfill-preview.csv (356 rows) | 35244 | 762da105511a518827bcf05078ebc393b15b7d5cedcbcce7d8ab45749bfcb529 |
| test/driver-next.test.js | 61207 | 356c18bd50093c5f3add33504fc39b1a69bde4725492e9fbd032ee30a510f8fb |
| next/DriverTool.NEXT.round6.diff (round 5 -> round 6) | 4093 | af6aa1e6ba2499fc8f09116e23f58db0427c7db603dd9fb755716bd3d32b263c |

Backup of the round 5 files: `next/pre-round6-2026-12-13/` and `/workspace/driver-layout-1213/stage/pre-round6/`.

## Deploy (Puddleglum, only after Clifford approves)
Same as round 5: paste `next/DriverTool.NEXT.gs` over DriverTool.gs, new version on the existing deployment, then replace `/tools/drivers.html` with `stage/drivers.NEXT.html` (unchanged since round 5, so only needed if round 5 was not published yet). `action=drivers` should return 2026-12-13-round6. Optionally rebuild the history backfill.


---

# ROUND 7 (12/13/2026) · page only: "On list since M/D", "Term", blank space below the tool · STAGED ONLY, NOT PUBLISHED

Round 6 is live (Apps Script 2026-12-13-round6, page commit 787d7b6). Round 7 changes only the page. The backend is unchanged, so no Apps Script redeploy is needed.

## Changes (stage/drivers.NEXT.html, blocks regenerated from it)
- Badge: "On list N days" is now "On list since M/D" (shortDate of the start of the current stretch), e.g. "On list since 11/8". If the start is today it shows "Added today". Reactivated stays use the same format. The tooltip is unchanged. The help text ("How severity works") and the header comment now describe the new badge.
- Action label "Term Review" is now "Term" (ACTION_SHORT display map only). The stored/saved value stays "Termination Review"; checkbox values and tooltips keep the full name. The backend and Asana text use "Termination Review" (never "Term Review"), so nothing to change there.
- Blank space below the tool: cause was `#dp-root { min-height:100vh }`. Inside the Ops Center the page is an iframe that the shell sizes to the content height, so 100vh is the iframe's own height: the root was stretched to the iframe height, the height message measured that stretched height, and the iframe never shrank to the real content. Fix in the page: min-height 0, bottom padding 48px (32px at <=1100px) reduced to 12px, and the bottom margin of the last block (the "How severity works" panel, 18px) removed. Gap below the last element, shell-emulating harness: 1440px: 1368px -> 20px; 1024px: 943px -> 20px. Sticky headings still pass.

## Tests
- `bash /workspace/driver-layout-1213/test/run-tests.NEXT.sh` (staged page): ALL OK. backend 207/0, router 25/0, cortex 22/0, UI 108/0 (includes new round 7 checks), statefail 6/0, deeplink 6/0, round4 32/0, sticky 1440 and 1024 11/11.
- `bash /workspace/brdz-robot-script/test/run-tests.NEXT.sh` (backend suite; its UI part still uses the old 12/11 block): ALL OK. backend 207/0, router 25/0, cortex 22/0, UI 79/0, statefail 6/0, deeplink 6/0, round4 33/0.
- Repo Code.gs / DriverTool.gs untouched.

## Files
| File | Bytes | sha256 |
|---|---|---|
| stage/drivers.NEXT.html | 66355 | 2814384754f0732c1ca912c072df2b902c36012ae986383ad76ed2de499660e6 |
| stage/drivers-block.NEXT.html | 60433 | d17dcda4a87475bd9b400da0baac1ba440cfe2909412f9ef6c684d35124c57d9 |
| stage/drivers-block.template.NEXT.html | 60293 | 71be81e6864b52f717d7bacd706d286d347575566b7d883772a266655949fef0 |
| next/DriverTool.NEXT.gs (unchanged, live round 6) | 82856 | 3c6fb15bb6cd477b57d7509b5fb0247ae08a60e47ceef350f25ac9da072b1d2a |

Backup of the round 6 page: `/workspace/driver-layout-1213/stage/pre-round7/`. Screenshot: `/workspace/driver-layout-1213/after-round7-1440.png`. Gap harness: `harness/run-gap.sh <page> <w> <h>`.

## Deploy (Puddleglum, only after Clifford approves)
Page only: replace `/tools/drivers.html` on ops.bigreddelivery.com with `stage/drivers.NEXT.html` (same wrapper as before). No Apps Script change.


---

# ROUND 8 — New task button, close the replaced Asana task, full driver history, green "Done M/D" tag (staged, NOT published)

Requested by Clifford: "Add the New task button, and mark the old RIP task complete when the new one is sent"; "…see the history for that driver, for all the times they've been on this list, what's been done for them when they've been on it, who it was assigned to, and what the due dates were"; and a clear green "Done 12/10" tag instead of the small "done in Asana" text. Nothing has been published; Puddleglum publishes only after Clifford approves.

## What changed — Apps Script (next/DriverTool.NEXT.gs, version 2026-12-13-round8)
- New state ops: {op:'newtask', id} (on a sent row) archives the current sent task in row.prevTasks as {url, gid, actions, actionsSet, owner, due_on, note, sentAt, archivedAt}, clears sentUrl/sentGid/sentAt/owner/due_on/note/actions/actionsSet/error/closeWarning, and sets row.replacing = {gid, url, at}. {op:'cancelnewtask', id} puts the archived task back exactly (link, gid, sent date, owner, due, note, actions) and removes it from prevTasks. prevTasks keeps up to 20 entries.
- The sent link can now change ONLY through this flow. A plain upsert can neither clear it nor replace it with a different one (sentGid/sentAt are protected with it); the legacy merge cannot swap it either and cannot write prevTasks/replacing. sentAt is stamped when a row is first sent.
- Asana send (driversAsana): a row may carry replacesGid / replacesUrl. The de-dupe key then includes |replaces:<gid>, so a second task for the same owner (RIP, then Term) is not skipped. After the NEW task is created, the old task gets a comment "Superseded by a new task: <new url>" (POST /tasks/<oldGid>/stories) and is then marked complete (PUT /tasks/<oldGid>, {data:{completed:true}}), with the same ASANA_PAT. Nothing is deleted or otherwise edited. If the new task cannot be created, the old one is not touched. If completing fails, the new task is kept, the result is ok:true with closed:false and closeError. A repeated send of the same replacement is skipped (no second task) but asks Asana to complete the old one again (harmless if already done).
- New sheet tab "Driver Tool Tasks" (auto-created in the data spreadsheet on the first send): one row per task this tool creates, with Sent at, Driver ID, Driver, Station, Task GID, Task URL, Actions, Owner, Due, Note, Severity, Sent by, Replaces GID, Old task completed, Window start. Append-only, kept per driver, so it survives Remove, close and re-add. GET drivers now returns taskLog keyed by driver id (newest first), merged with the older "Driver Tool Log" rows for sends made before round 8 (those have no actions/due date; the page fills them from the live Asana task).

## What changed — page (stage/drivers.NEXT.html, blocks regenerated from it)
- Sent rows: small "New task" button under "Sent ✓". It unlocks the row (actions, owner, due date, note become editable and are emptied; the note is blank). The row shows "New task: replaces the earlier task…" and "Cancel", which restores the locked sent state with no changes.
- Send to Asana sends such a row as a NEW task with replacesGid/replacesUrl; the confirmation says the earlier task will be marked complete. On success the row points at the new task (sentUrl/sentGid/sentAt) and prevTasks keeps the old one. On a close failure the row shows "Couldn't close the old task in Asana".
- Green tag "Done M/D" (Detroit date of the Asana completed_at; just "Done" if Asana gave no date) replaces the small "done in Asana" text on sent rows and is used in the history. Due flags stay suppressed for completed tasks. The small task list under the driver name now lists only open tasks.
- Driver history ("On the list N times · X wk total · N tasks"): one block per stay, newest first, with dates, weeks, max severity and closed info; under each stay every Asana task sent during it: date sent, actions (e.g. Term + RIP), assignee, due date, note, link, and status: green Done M/D, green "Replaced M/D" (plus "still open in Asana" if the close failed), or Open. Sources merged by task id: the per-driver task log, the row's prevTasks and current task, and live Asana data. A task sent before the first recorded stay is shown under the first stay; one sent in a gap goes to the stay before it. The task log keeps the record after Remove and re-add.
- Help panel ("How severity works") describes New task and the Done tag.
- At 1024 the Note input is 76 px wide (was 84) and the New task/Cancel buttons and Done tag are slightly smaller, so the table still fits without horizontal scrolling.

## Tests (final files)
- Backend driver-next.test.js: 253 passed, 0 failed (207 earlier + 46 round 8: ops, Cancel, guards, prevTasks, mocked Asana complete/comment calls and the right gid, failure paths, task log persistence after Remove and re-add).
- Sandbox UI (/workspace/driver-layout-1213/test): ui-next 108, statefail 6, deeplink 6, round4 32, new round8 page 42 (unlock, Cancel, send, failure, Done tag, history stays and tasks, persistence after Remove + re-add), all 0 failed. Sticky headings 11/11 at 1440 and 1024; gap below the tool 20 px at both.
- Canonical suite (/workspace/brdz-robot-script/test): backend 253, router 25, cortex 22, UI 79 + 6 + 6 + 33, all 0 failed.
- Repo Code.gs (6313aae2…) and DriverTool.gs (3459a956…) unchanged; canonical next/drivers-block.template*.html unchanged (3fed9763…).

## Files
| File | Bytes | sha256 |
|---|---|---|
| next/DriverTool.NEXT.gs | 93842 | b1421b387ef8260ee756de77ea122c41b0cf172ef6f883c1ab6073fda7c793b9 |
| stage/drivers.NEXT.html | 78798 | afc2d1469f7d8da8a91a8117cc1ca5b7843177987b52f6f2697d7cb876905820 |
| stage/drivers-block.NEXT.html | 72876 | ff098c63bcd47240c37977640ba3d97acddb7c03afa3be49685ca5a16d093d18 |
| stage/drivers-block.template.NEXT.html | 72736 | 9c13937a5ba096e3d4c25b58e30c3377ac45e3f88437ea332a9ed4029492c68b |

Backups: /workspace/brdz-robot-script/next/pre-round8-2026-12-13/ and /workspace/driver-layout-1213/stage/pre-round8/. Diffs (key redacted): stage/drivers.NEXT.diff (vs live), stage/drivers.NEXT.vs-round7.diff, stage/drivers-block.NEXT.diff, next/DriverTool.NEXT.round8.diff. Screenshots: /workspace/driver-layout-1213/after-round8-1440.png, after-round8-1024.png.

## Deploy (Puddleglum, only after Clifford approves) — BOTH parts are needed
1. Apps Script: replace DriverTool.gs in the BRDZ Robot Tools project with next/DriverTool.NEXT.gs (round 8) and redeploy the web app as a new version. The "Driver Tool Tasks" tab is created automatically on the first send; no manual setup. The live Apps Script is round 6 (2026-12-13-round6).
2. Page: replace /tools/drivers.html on ops.bigreddelivery.com with stage/drivers.NEXT.html (same wrapper as before). The live page is round 7.
3. Order: deploy the Apps Script first, then the page. The new page's New task button needs the new ops; with the old script the button would do nothing useful. The old round 7 page keeps working with the round 8 script.
4. Check after deploy: a sent row shows New task; clicking it unlocks the row and shows Cancel; Cancel restores it. Optionally send one replacement task and confirm the old task is completed in Asana and the history shows both.
5. Rollback: restore next/pre-round8-2026-12-13/DriverTool.NEXT.gs (round 6) in Apps Script and stage/pre-round8/drivers.NEXT.html (round 7) on the site. The "Driver Tool Tasks" tab can stay; older code ignores it.

## Caveats
- Completing a task uses the same PAT as creating one and should work if the token's user can edit the task. Not tested live (it would change a real task); the failure path shows the warning on the row.
- A note on a row that is removed before it was ever sent is not logged; only sent tasks are logged.
- Tasks completed more than 30 days ago, or missing from the Asana fetch, show no status in the history.


---

# ROUND 9 (2026-12-14): Mockup B "Bold ops console" applied to the real page. Page only, no Apps Script change.

## What changed (stage/drivers.NEXT.html)
- Dark navy theme with BRDZ red accents: KPI cards with big numbers and coloured top borders, a coloured left stripe on every row by severity (red 3, orange 2, yellow 1, grey for 0/greyed rows), solid severity pills, compact table (6px cells above 1100px, round 8 spacing at or below 1100px), wider Note input (124px above 1100px, 76px at or below), dark toolbar and rules panel.
- Behaviour is exactly round 8: New task, Done tags, history, Remove/Undo, Populate, Send, station toggle, due flags, greyed rows, tooltips. The table still scrolls inside its own box with sticky headings, 20px bottom gap, no horizontal scroll at 1024. At 390px the cards go 2-up and the table scrolls inside its box.
- Colours were checked for contrast (computed, WCAG AA 4.5:1 or better for text): grade chips (Blue/Green/Yellow/Red, 9MO High blue, Normal green), the green Done tag (#6EE7B7 on #0F3B27, 8.2:1), severity pills (3 = white on red 4.8:1; 2 and 1 use dark text on orange/yellow instead of the mockup's white, which was only 3.6:1 and 2.9:1), muted greys lifted, placeholders lifted. The UI test checks every pill/chip/tag/action chip in the browser.
- Wrapper head style: html and body background #0E1422, color-scheme dark (plus a meta color-scheme tag), so the iframe document itself is never white.
- Row classes: rowHtml adds sv0..sv3 (svg for greyed) for the stripe.
- KPI trend lines are REAL, computed in renderCards from data the page already has, and left out when they cannot be computed:
  - Severity 3/2/1 cards: "Scorecard ▲/▼ n vs last week" = (drivers in view whose severity is N now) minus (drivers in view whose recorded severity last data week was N, from d.severityTrend.prev). Up is red, down is green, "▬ 0" if flat. Scope: drivers in this week's scorecard for the station(s) in view (not just the rows on the list); departed drivers are not counted. Shown only if last week is recorded for every driver in view (prev is not null); otherwise the line is omitted.
  - All on list: "Flagged ▲/▼ n vs last week" (drivers with severity above 0 now vs last week, same rule and same omission) and "N sent · M not sent" (list rows with and without an Asana task).
  - Overdue or due today: "X overdue · Y due today" from dueInfo on the list rows (omitted when both are 0). It is a breakdown, not a trend.
  - The "click to filter" hint now only shows on the active card.

## Deploy (Puddleglum, only after Clifford approves): page only
1. No Apps Script change. DriverTool.NEXT.gs is unchanged (93842 bytes, b1421b38…); the live Apps Script version stays as is.
2. Replace /tools/drivers.html on ops.bigreddelivery.com with stage/drivers.NEXT.html (same wrapper as before).
3. SHELL BACKGROUND NOTE for Puddleglum (staged, not applied): the shell around the iframe is light (white header, light page behind the iframe, and the shell adds 8px to the iframe height). Give the shell's iframe element and its direct container the background #0E1422 (for example iframe#... { background:#0E1422 }), so there is no white flash before the page loads and no light strip under the 20px gap at the bottom. The page itself already sets html/body to #0E1422. The screenshots after-round9-*.png were taken with that tweak in the emulated shell. Nothing else in the shell needs to change; the shell header stays white unless Clifford wants it dark too.
4. Rollback: stage/pre-round9/drivers.NEXT.html (round 8, 78798 bytes, afc2d146…).

## Tests (final files)
- Backend 253, router 25, cortex 22 (all 0 failed).
- Sandbox UI: ui-next 108, statefail 6, deeplink 6, round4 32, round8 page 54 (42 + 12 new round 9 checks: dark theme, stripes, real severity/flagged/sent/overdue trend lines recomputed from the data, no placeholder text, hint only on active card, contrast of all chips, trend lines omitted when last week is not recorded and back when it is). Sticky checks 12/12 at 1440 and at 1024 (the 11 old ones plus "body and html are dark"); table 1374 in a 1374 box and 998 in a 998 box; gap below content 20px at 1440, 1024 and 390.
- Canonical suite (/workspace/brdz-robot-script/test): backend 253, router 25, cortex 22, UI 79 + 6 + 6 + 33, all 0 failed.
- Repo Code.gs (6313aae2…), DriverTool.gs (3459a956…) and canonical next/drivers-block.template*.html (3fed9763…) unchanged.

## Files
| File | Bytes | sha256 |
|---|---|---|
| stage/drivers.NEXT.html | 89969 | 7c8736f658b181b5875b841a34b6050db7cf5becd465023069e3aca5649f69cf |
| stage/drivers-block.NEXT.html | 83981 | a80d5753861ffb7064284767ae7440b1eae1e7b60d13c1968328bf7995934624 |
| stage/drivers-block.template.NEXT.html | 83841 | 9631b6e0669f7111bb8083e4a22e828a140e953073e76e3befc146543bb78ca1 |

Backup: /workspace/driver-layout-1213/stage/pre-round9/. Diffs (key redacted): stage/drivers.NEXT.diff (vs live /tools/drivers.html), stage/drivers.NEXT.vs-round8.diff, stage/drivers-block.NEXT.diff. Screenshots: /workspace/driver-layout-1213/after-round9-1440.png and after-round9-1024.png (sample data; the previous data week in the sample comes from the fixture's backfilled history, so its trend numbers are sample numbers).
