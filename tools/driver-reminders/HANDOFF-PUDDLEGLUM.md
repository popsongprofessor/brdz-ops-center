# Handoff for Puddleglum: Driver Reminders (pickups, first-leg/hub, high-risk CDF) · new Dispatch tool, no PIN

Clifford approved building it and putting it live for testing and iteration on Dec 11 2026 (t163u). **Texting stays in PRACTICE mode**: a press records what would be sent, and no driver gets a text until Clifford says to go live. Lucy then runs `node pipeline/mode.js live`. Nothing on the page has to change for that.

## What to paste
`/workspace/pickup-cdf-reminder/site/pickup-cdf-codeblock.html` → a NEW Squarespace Code Block (HTML mode, scripts on) on the password-protected
Operations Center page, below the other Dispatch blocks (Morning Count, DVIC, Late RTS, EDV map, Van Affinity, Love Letter). Do not touch any existing block.
- One block. CSS is scoped to `.pr-`. Everything runs in one IIFE, with `PRCore` inside its scope.
- Tile: "Driver Reminders" in the Dispatch grid, using the same `#mc-root [data-mc="launch"] .mc-grid` hook as the Van Affinity and Love Letter blocks. Tool: `/operations-center#/dispatch/reminders`.
  Breadcrumb `Home › Dispatch › Driver Reminders`.
- It follows the header DII4/DII5 toggle (`#brdz-dash[data-station]` / `localStorage.brdzStation`). It only reads the toggle and never changes it. While the tool is open it hides #mc-root, #dv-root, #lr-root, #edv-root, #va-root and #ll-root, the same way the other blocks do.
- Source of truth is `src/view-template.html` + `src/core.js`. Rebuild with `node build.js`. The build refuses to write if a phone number other than Quo Operations is in the page.

## Data (already in place; nothing to create)
- Reads (gviz CSV, link-shared): **BRDZ Late RTS Data** `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg`.
  - `Reminders`: one row per station and day, with the compiled JSON.
  - `ReminderSends`: per-driver text statuses.
  - Both tabs were created on Dec 11. A real Dec 11 row for each station is already there.
- Writes: only through the existing **Late RTS Google Form** (same FORM_URL and entry ids as the Late RTS block).
  - Rows are `type=remind` (route_code = "CX300,CX301") or `type=remind-refresh` (CDF re-check).
  - The Late RTS block and routine only act on `refresh` and `status` rows, so they ignore these.
- The page holds **no full phone numbers** (last 4 only), no transporter ids, no keys. Lucy rebuilds every message on her box, looks up the personal phone privately, and sends from Quo Operations (555) 555-0100.

## Check after publish (live page)
1. `/operations-center#/dispatch`: the Driver Reminders tile sits in the Dispatch grid. There is no PIN beyond the page password.
2. Open it on DII5.
   - **Before today's 11:00 AM ET compile:** the page says "Today's reminder list isn't compiled yet."
   - **After the compile:** the status line reads "Compiled … ET · N CX routes read · CDF post … · texting practice", the yellow PRACTICE MODE banner shows, and there is one row per driver.
3. Personal cells read `•••-•••-1234`. DII5 CDF chips show 6 digits. Switching the header to DII4 changes the list, and DII4 CDF chips (if any) show the full TBA.
4. **Select All** ticks only "Ready" rows. Sent, No phone on file and Already done in Cortex rows stay unticked and disabled. **Preview text** shows the exact SMS with its character and segment count.
5. Tick 1 row → **Text selected drivers (practice, 1)** → the confirm panel lists that driver → **Cancel**. Nothing is submitted. (Don't press the record button on the live page unless Lucy asks; a press creates a real Form row, which is safe in practice mode.)
6. Console: no errors from `#pr-root`. (The existing Ops Center block's own Apps Script calls are not ours.)
7. Phone width (~390 px): the rows turn into cards with no sideways scroll, and Select all is still visible.
Rollback: delete the one block.

## Tests (local, fixtures only)
`bash test/run-all.sh` runs build + `core.test.js` (56) + `pipeline.test.js` (20) + `ui.test.js` (40, headless Chrome with the existing Ops Center block + Morning Count block, every Google request mocked).
The fixtures use the real Dec 11 DII5 routes, stops and TBAs with **fake** names and last-4 digits. Screenshots are in `site/samples/`.
