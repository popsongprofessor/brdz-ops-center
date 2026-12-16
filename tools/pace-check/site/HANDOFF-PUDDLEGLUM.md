# Handoff for Puddleglum: Pace check (new Dispatch tool)

**Sheet created Dec 11 2026:** "BRDZ Pace Check Data", id `1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo`, tab `PaceCheck`. The code block is built with that id.
**Do not publish yet, for two reasons:**
1. The site update is on hold (Clifford, Dec 11 2026: "Hold the site update for now.").
2. The sheet is not link-shared yet: an anonymous gviz read returns 401, so the page cannot read it.
Nothing is live. Nothing was saved to Squarespace. Nothing was sent to anyone.

## What to paste
`/workspace/pace-check-design/site/pace-check-codeblock.html` goes into a NEW Squarespace Code Block (HTML mode, scripts on) on the
password-protected Operations Center page, below the other Dispatch blocks (Morning Count, DVIC, Late RTS, EDV map, Van Affinity).
It is one block, with `.pc-` scoped CSS and one IIFE, and it edits no other block.

**Where the tile goes:** "Pace check" goes in the Dispatch grid. It uses the same `#mc-root [data-mc="launch"] .mc-grid` hook that the
Late RTS, DVIC and Van Affinity blocks use, and the Morning Count block moves it into the live grid.
The tool itself is at `/operations-center#/dispatch/pace-check`.

- The page follows the header DII4/DII5 toggle (`#brdz-dash[data-station]` / `localStorage.brdzStation`), read-only.
- While it is open, it hides the other blocks' bodies with CSS `:has()`, the same way the others do.
- **Sheet id:** `PC_SHEET_ID` = `1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo`, already in the built file.
  Rebuild with `cd /workspace/pace-check-design/site && node build.js`.
  To build it with no id, run `PC_SHEET_ID='' node build.js`; the tool then shows "Pace check isn't connected yet." and is safe to paste early.
  The source of truth is `src/`; the .html is generated.

## Sharing requirement
The sheet must be shared **Anyone with the link, as Viewer**. The Dispatch page reads it with gviz from the browser, with no login.
The Drive connector cannot make an anyone-with-link grant, so Clifford does this himself in the sheet's Share dialog.
Check it with:
`curl -s -o /dev/null -w "%{http_code}" "https://docs.google.com/spreadsheets/d/1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo/gviz/tq?tqx=out:csv&sheet=PaceCheck"`
It should return 200. It was 401 when this handoff was written.

## How it gets its data (read-only gviz CSV, no Apps Script, no Form)
- The page reads the `PaceCheck` tab of the sheet above. There is one row per station: row 2 is DII5 and row 3 is DII4.
  The columns are station, date, pulledAt, builtAt, status, parts, json1..json8, the same packing as Late RTS Snapshots.
- Those rows are written by the Late RTS on-road run, after the post step. The new step is `pipeline/pace-check.sh` (ONROAD-RUN.md section 6a).
  It reads the newest `history/<ET date>/<ST>-<HHMM>.json.gz` and the day's stand-up list, and prints the `write_range` call.
  It always exits 0, so it never blocks the Late RTS run.
- So the page shows the newest on-road capture, about every 30 minutes. Submit re-reads the sheet and starts no Cortex pull.
- **Practice mode:** the page only writes message text for dispatch to copy. It sends nothing (no Discord, no Quo, no texts) and never touches Cortex.

## Check after publish
1. Go to `/operations-center#/dispatch`. The Pace check tile should sit next to the other Dispatch tiles, with no extra password or PIN prompt beyond the page's own.
2. Open it and press **Submit**. The flags table should appear, and the status line should read "Last updated <time> ET/CT (on-road capture; N min ago)".
   The DII4/DII5 toggle should switch the list. Before the first on-road capture of the day, it says "No pace data for today yet."
3. The summary cards should show Flagged, Moving too slowly, Started late, Behind from earlier, Watch, On track and Too early to project.
   The filter buttons should narrow the table.
4. Click **Details** on a row. The pace graph should show (Amazon plan dashed, actual solid, projection dotted, and the 10-hour mark).
   Then press **Generate message**. An editable text should appear, ending in
   "Are you running into a problem out there, and is there either any way that we can help or that you can increase your pace? - BRDZ Robot".
   **Generate for all flagged** should give one combined note with the same closing line.
5. A route with more than one Cortex driver should show the primary driver with "Primary (inferred)", or "Primary unconfirmed" with all names, plus the helper names.
6. The explanations should be on the page: "Late start, explained" (stand-up + 40, late only if more than 15 min past that),
   "Behind from earlier", "Who is on a route", and "How the flag works".
7. The console should show no errors.

## Tests (local; every Google request is mocked)
Run from `/workspace/pace-check-design/site/test`:
- `node core.test.js`: 22 checks. Dec 8 DII5 replay at 3:00 PM ET, the late-start rule and its boundary, Cortex roster, primary driver, and message text.
- `node pipeline.test.js`: 11 checks. `pace-check.sh` on a temp history tree: READY / write_range / verify / SKIP / never blocks.
- `node ui.test.js`: 24 checks. Headless Chrome with stand-ins for the dashboard and the tile grid. Covers tile, table, filters, graph, messages, station switch, stale, old date, 401 and missing sheet id.
- The Dec 8 replay gives 35 flagged, 8 watch, 25 on track and 5 too early.

## Rollback
Delete the one code block. The sheet and the pipeline step are separate; the pipeline step is a no-op for the site and never blocks Late RTS.
