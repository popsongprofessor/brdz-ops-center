# Morning Route & Shift Count — install guide (NOT yet installed on the live site)

Files
- `morning-count-codeblock.html` — the whole tool (one Code Block; scoped `.mc-` CSS, one IIFE, no globals).
- Data store: Google Sheet **BRDZ Morning Count Data**
  - id `1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs`
  - https://docs.google.com/spreadsheets/d/1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs/edit
  - Tabs `DII5`, `DII4`; headers only (no rows) until the live updates start.
- `test/` — local test harness (`node run.js`) and screenshots. Not part of the install.

## Step 0 — one-time: let the page read the sheet (Clifford, ~15 seconds)
The Drive connector can't create an "anyone with the link" share, so this is a manual click:
1. Open the sheet link above (signed in as Clifford).
2. **Share** → General access → **Anyone with the link** → role **Viewer** → Done.
Until this is done the report shows "Could not read the Morning Count sheet."
Privacy trade-off: anyone who has the sheet URL can read the counts (routes, driver/BUD/Lead DA/training/van-maintenance
counts, reductions). They are counts only — no names or IDs are ever written — but they are not behind the portal password.
The sheet id is in the page source, so treat the counts as "unlisted", not secret. Viewers can't edit it.

## Step 1 — add the Code Block (below the existing one)
1. Squarespace → Pages → open the password-protected **Operations Center** page → **Edit**.
2. Find the existing Operations Center Code Block. Hover just under it, click **+** (Add Block) → **Code**.
   Put the new block in the **same section/column**, directly below the existing one (this keeps the page's
   full-screen styling and the password gate; the gate is page-level, so it applies automatically).
3. In the Code Block settings: mode **HTML**, "Display Source" **off**, and make sure **Run scripts / Disable parsing** is
   left at the default (scripts enabled).
4. Open `morning-count-codeblock.html`, copy the **entire** file, paste it into the new block.
5. Click away / **Apply**, then **Save** the page. Do not touch the existing block.

## Step 2 — check it
1. Open `/operations-center` (enter the page password), go to **Dispatch**: a red **Morning Route & Shift Count** tile
   shows below the existing "More tools" tile.
2. Click it. Use the DII4 / DII5 toggle in the top bar; the report follows it. Before any rows exist you should see
   only **"No count recorded yet for today."** Press **Refresh** to re-read.
3. Direct link: `https://ops.bigreddelivery.com/operations-center#/dispatch/morning-count`

## How it integrates with the existing block (read-only)
- Reads `data-station` on the existing `#brdz-dash` element (and `localStorage.brdzStation`) and listens for changes — it never writes to either.
- Routes by URL hash: shows its tile only on `#/dispatch`, and the report only on `#/dispatch/morning-count`; hidden everywhere else.
- While the report is open, a CSS-only rule hides the existing block's page bodies (the existing header and toggle stay visible).
  Browsers without CSS `:has()` (old browsers) would show the report below the existing Dispatch page instead.
- If the existing block isn't on the page, the report shows its own small DII5/DII4 toggle.

## Rollback
Delete the one new Code Block in the Squarespace editor and Save. Nothing else was changed: the existing block, the
"BRDZ Ops Center Data" sheet and its Apps Script are untouched. (Optionally remove the sheet's public link: Share → General access → Restricted.)

## Writing data (for the live routines — not part of the page)
See `DATA-FORMAT.md`.

## Dispatch tile placement
The Morning Count tile is inserted into the existing Dispatch grid, in the first spot, with the original
"More tools / Coming soon" tile immediately to its right. The existing block is not edited; a MutationObserver
re-inserts the tile if that grid is re-rendered. If the grid isn't found, the tile appears in this block's own grid.

Later tools (DVIC, EDV maps, Late RTS) should append to `[data-mc-tools="1"]` (the live Dispatch `.bd-grid`).
The older selector `#mc-root [data-mc="launch"] .mc-grid` still works: this block moves any tiles left there
into the live grid, before "More tools."
