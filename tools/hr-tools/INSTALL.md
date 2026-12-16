# BRDZ HR Tools: install guide (NOT installed yet)

Nothing here is live. The "BRDZ HR Tools" Apps Script isn't deployed and the HR Code Block isn't on the Squarespace page.
This guide is for a **browser agent signed in to Google as brdzstummec**.

**Rules for the install**
- Don't message anyone.
- Don't pause or change the old Claude Task 9 / Task 10 scheduled tasks.
- Don't touch Cortex, 9mo or Discord.
- Never echo, screenshot or paste secret values into chat, Squarespace or a sheet. Read them from
  `/workspace/brdz-hr-tools/SECRETS.md` (chmod 600) by path, and type them straight into the Script Properties field.
- Never edit the existing main Operations Center Code Block or the other injected blocks. The HR block is a **new, separate** block.

## Files (on the box)

| File | What |
|---|---|
| `apps-script/Code.gs` | The web app (HR_VERSION 1.2.0): PIN login, queues, Sam's decisions, robot endpoints, Discord flags ingest + review. 1.2.0: Shift Swaps dashboard actions need no PIN |
| `apps-script/appsscript.json` | Manifest: spreadsheets scope only, execute as deploying user, access anyone anonymous |
| `codeblock/hr-codeblock.html` | One new Squarespace Code Block: HR tiles + Shift Swaps, Write-Ups, Discord Flags views. Config line `var HR_URL = 'PASTE_HR_WEB_APP_URL_HERE';` |
| `robot/swap-rules.js` | Rule checks the robot uses (see ROBOT.md) |
| `ROBOT.md` | Robot collector/executor runbook (no routines created) |
| `SECRETS.md` | PIN, ROBOT_KEY, DISCORD_FLAGS_KEY (never print) |
| `test/` | Local tests: `rules.test.js`, `backend.test.js`, `flags.test.js`, `ui.test.js`, `live-roundtrip.js` |

Data sheet: **BRDZ HR Tools Data**, owned by clifford.stumme@gmail.com
- id `1JY_XIz6K2fTzsnxHqhfooThlMMDXZMQ43oWH4_ks4q4`
- https://docs.google.com/spreadsheets/d/1JY_XIz6K2fTzsnxHqhfooThlMMDXZMQ43oWH4_ks4q4/edit
- Tabs: About, SwapQueue, WriteupQueue, DiscordFlags, Log. Headers are written and there are no data rows.
- **Already shared** with brdzstummec as **Editor** (Dec 8 2026, no notification email).

BRDZ Writeup Log, `1sHVU6BeBSP3O38AaB7DdhizCMkWVCEQAibGPJfRSCy8`: **already shared** with brdzstummec as **Editor**.

## Step 0: check nobody else is mid-edit
Before any Squarespace change, check the box notes (`/workspace/brdz-ops-center-notes/`) and teammate transcripts (e.g. Aravis, Lucy)
for an in-progress edit of the Operations Center page. If someone is mid-edit, stop and report it.

## Step 1: create the Apps Script project (~5 min)
1. In the browser signed in as **brdzstummec**, open https://script.google.com → **New project**.
2. Rename "Untitled project" to **BRDZ HR Tools**.
3. Project Settings (gear) → tick **Show "appsscript.json" manifest file in editor**.
4. Editor → open `Code.gs`, select all, and replace it with the full contents of `/workspace/brdz-hr-tools/apps-script/Code.gs`.
   **Do not** also paste `/workspace/brdz-discord-flags/apps-script/DiscordFlags.gs`: its handler is already merged into Code.gs
   (single `doPost`, action `appendDiscordFlag`), and a second `doPost` would break the project.
5. Open `appsscript.json` and replace it with `/workspace/brdz-hr-tools/apps-script/appsscript.json`. **Save** (Ctrl/Cmd+S).

## Step 2: Script Properties
Project Settings → **Script properties** → **Add script property** for each row:

| Property | Value |
|---|---|
| `DATA_SHEET_ID` | `1JY_XIz6K2fTzsnxHqhfooThlMMDXZMQ43oWH4_ks4q4` |
| `PIN` | the **PIN** row in `/workspace/brdz-hr-tools/SECRETS.md` |
| `ROBOT_KEY` | the **ROBOT_KEY** row in SECRETS.md |
| `DISCORD_FLAGS_KEY` | the **DISCORD_FLAGS_KEY** row in SECRETS.md (same value becomes the Worker secret `SHEET_SHARED_KEY`) |
| `WRITEUP_LOG_ID` | optional; default `1sHVU6BeBSP3O38AaB7DdhizCMkWVCEQAibGPJfRSCy8` |

To copy a value without showing it, the agent can use the clipboard, e.g.
`awk -F'|' '/^\| ROBOT_KEY /{gsub(/ /,"",$3); print $3}' /workspace/brdz-hr-tools/SECRETS.md | xclip -selection clipboard`
(don't print it). **Save script properties.**

## Step 3: run the editor helpers
1. Editor → function dropdown → **hrSetup** → **Run**. Approve the permissions prompt (Google Sheets only): **Review permissions → brdzstummec →
   Advanced → Go to BRDZ HR Tools (unsafe) → Allow**.
2. **hrSetup** makes sure the tabs and headers exist. It's safe to re-run. It adds a missing header at the end and never moves data.
3. Function **hrSelfTest** → **Run** → Execution log should show:
   `DATA_SHEET_ID set`, `PIN set`, `ROBOT_KEY set`, `DISCORD_FLAGS_KEY set`, `✓ opened BRDZ HR Tools Data …`, `✓ Writeup Log readable …`, `selfTest done`.
   If any say MISSING, fix Step 2. If the Writeup Log isn't readable, older write-up history is hidden, but everything else works.

## Step 4: deploy the web app
1. **Deploy → New deployment** → gear → **Web app**. Description "HR tools v1.1.0". Execute as **Me** (brdzstummec). Who has access **Anyone**. → **Deploy**.
2. Copy the **Web app URL** (`https://script.google.com/macros/s/…/exec`). Keep it for Steps 5 and 7.
3. Quick check: open the URL in a tab. It should show `{"ok":true,"app":"BRDZ HR Tools","version":"1.1.0"}`.
4. Later code changes: **Deploy → Manage deployments → pencil → Version: New version → Deploy**. This keeps the same URL.

"Anyone" is needed because the Squarespace page and the robot call it without a Google login. Every data action still needs the HR PIN (Write-Ups and Discord Flags dashboard),
the ROBOT_KEY (robot) or the DISCORD_FLAGS_KEY (Discord Worker). **Exception (1.2.0, Clifford, Dec 8 2026): Shift Swaps is not behind the PIN.**
`list` and `decide` with `queue: 'swaps'` work without a session; swap decisions must carry a non-empty reviewer name in `who`
(typed in the "Your name" field on the Shift Swaps page). The server still refuses approval of Hard Stop swaps. No new Script Property. The PIN is checked only in the script. Sessions last 6 h, and there is a lockout after 8 wrong PINs per 15 min.

## Step 5: prepare the Code Block
Open `/workspace/brdz-hr-tools/codeblock/hr-codeblock.html` and replace `PASTE_HR_WEB_APP_URL_HERE` in
`var HR_URL = 'PASTE_HR_WEB_APP_URL_HERE';` with the web app URL from Step 4. Save a copy as `hr-codeblock.live.html` so the source file stays a template.
Don't put the PIN or any key in the Code Block.

## Step 6: back up the live page, then add the block
1. Squarespace (editor login pufferfish-tarpon-bz5c.squarespace.com) → **Pages → Operations Center** → **Edit**.
2. **Back up first:** open the existing **main** Code Block (the one with `<div id="brdz-dash">`), copy its entire contents, and save them on the box as
   `/workspace/brdz-ops-center-notes/live-main-block-pre-hr-<YYYY-MM-DD-HHMM>.html`. Also note the order of all Code Blocks in that section.
3. Below the last existing Code Block, in the **same section**, click **+** → **Code**.
   - Mode **HTML**.
   - Display Source **off**.
   - Scripts enabled.
4. Paste the **entire** contents of `hr-codeblock.live.html` → **Apply** → **Save**. Don't change any other block.

## Step 7: verify (on the live page, read-only checks)
Open https://bigreddelivery.com/operations-center (page password) or https://ops.bigreddelivery.com.
1. Home still shows the 5 department tiles.
2. **Human Resources** (`#/hr`): tiles **Shift Swaps**, **Write-Ups**, **Discord Flags** appear before "More tools". "No tools here yet" is hidden.
3. `#/hr/shift-swaps`: **no PIN screen** (1.2.0). The pending list loads straight away, with a "Your name" field at the top right (remembered in the browser).
   A decision with the name blank is blocked with "Enter your name…".
4. `#/hr/writeups` and `#/hr/discord-flags`: the HR PIN screen appears. Enter a name + the PIN from SECRETS.md → the list loads.
   Discord Flags shows filter chips Open / New / In Review / Resolved / Dismissed / All.
5. The DII4/DII5 toggle in the red header switches the swaps and write-ups lists. Other departments (Planning, etc.) look unchanged.
6. Check on mobile width too.
7. Optional live write test with fake data only: have the robot post one fake `robotUpsert` swap (see ROBOT.md), check it on the dashboard,
   then clear that row from the sheet. Never use real drivers for a test.

## Rollback
- Squarespace: Edit the Operations Center page → delete **only** the HR Code Block → Save. The main block is untouched; the backup from Step 6 is there if needed.
- Apps Script: **Deploy → Manage deployments → archive** the deployment. The sheet keeps its data.

## After install
- Discord "Flag for HR" Worker (`/workspace/brdz-discord-flags/`): set its `SHEET_WEBAPP_URL` to the web app URL and its secret `SHEET_SHARED_KEY`
  to DISCORD_FLAGS_KEY from SECRETS.md. Follow `/workspace/brdz-discord-flags/SETUP.md`. The Worker needs Clifford's Discord developer sign-in.
- Robot jobs: see `ROBOT.md`. None are scheduled. Clifford decides when, and whether to pause the old Claude Task 9 / 10 jobs first.
