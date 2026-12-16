# Deploy: BRDZ Robot web app (Driver Performance + Van Planning)
Status: built and tested locally on Dec 7, 2026. **Not deployed.** Nothing was written to Google, Asana or Squarespace.
Account to use in the browser: **BRDZ Robot, brdzstummec@gmail.com** (not clifford.stumme@gmail.com).
The existing Offer Forecast block and its Apps Script (owned by clifford.stumme@gmail.com) are **not touched**. This is a separate project with its own URL and key.

## Files (all in `/workspace/brdz-robot-script/`)
| File | Goes where |
|---|---|
| `Code.gs` | Script file `Code.gs`: `doGet`, `doPost`, key check, `selfTest`, `selfTestAsana` |
| `DriverTool.gs` | Script file `DriverTool.gs` (byte copy of `/workspace/brdz-driver-tool/apps-script.gs`) |
| `VanTool.gs` | Script file `VanTool.gs` (byte copy of `/workspace/brdz-van-tool/apps-script.gs`) |
| `appsscript.json` | The manifest (web app: execute as me, anyone can access; time zone America/Detroit; scopes: spreadsheets + script.external_request) |
| `.api-key` | The API key (chmod 600). **Never print it, paste it in chat, or put it in a screenshot.** It is already filled into the two blocks. |
| `blocks/drivers-block.html`, `blocks/vans-block.html` | The two Squarespace Code Blocks. Key is filled in; URL is `NEW_EXEC_URL` until step 6. |
| `test/run-tests.sh` | Re-run all local checks any time |

## Step 0. Prerequisite: sharing (done by Clifford's account, NOT by the browser agent)
BRDZ Robot must be able to open these three spreadsheets. Check that each is shared with brdzstummec@gmail.com before step 4, or `selfTest` will report "cannot open".

| Spreadsheet | ID | Access the script needs | Why |
|---|---|---|---|
| BRDZ Driver Ranking Scorecard | `1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc` | **Viewer** (read only) | Reads Drivers, Route Days, Settings, 9mo Detail |
| BRDZ Ops Center Data | `1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY` | **Editor** | Reads Weekly Routes (and optional Route Commitments, Van List). Writes its own tabs: Driver Tool, Driver Tool Log, Van Planning (created on first save) |
| Fleet P&L | `1jFe8slxvjPXwp_EZowukr8WZPdswbl1pZQ32hfMnCCs` | **Viewer** (read only) | Reads DII5 P&L (past weeks of vans, rent) |

"Weekly Routes" is a **tab inside BRDZ Ops Center Data**, not a separate spreadsheet. Those three are the only spreadsheets either tool touches.

## Step 1. Create the project
1. Sign in at https://script.google.com as **brdzstummec@gmail.com** (BRDZ Robot). Confirm the avatar/email top right.
2. **New project**. Rename it (click "Untitled project") to `BRDZ Robot Tools`.

## Step 2. Show and set the manifest
1. Left sidebar → **Project Settings** (gear) → tick **Show "appsscript.json" manifest file in editor**.
2. Back in **Editor** → click `appsscript.json` → select all → paste the contents of `/workspace/brdz-robot-script/appsscript.json` → Save (Ctrl+S).
   - Easiest way to move a file into the browser on the box: `xclip -selection clipboard < /workspace/brdz-robot-script/appsscript.json` (install xclip if missing), then click in the editor, Ctrl+A, Ctrl+V.

## Step 3. Add the three code files
1. Default file `Code.gs`: select all, paste `Code.gs`, save.
2. **+** (Files) → **Script** → name it `DriverTool` (the editor adds `.gs`) → paste `DriverTool.gs`, save.
3. **+** → **Script** → name it `VanTool` → paste `VanTool.gs`, save.
4. Final file list must be exactly: `Code.gs`, `DriverTool.gs`, `VanTool.gs`, `appsscript.json`. (File order does not matter; the code is written so it doesn't.)
5. Click **Save project**. If the editor shows a red syntax error, stop and report it; all three files parse in Node and in a combined sandbox.

## Step 4. Script Properties, then selfTest
1. **Project Settings** → **Script Properties** → **Add script property**:
   - `API_KEY` = the contents of `/workspace/brdz-robot-script/.api-key` (copy with `xclip -selection clipboard < /workspace/brdz-robot-script/.api-key`, paste, then clear the clipboard). Do not type it into any chat or log.
   - `ASANA_PAT` = the Asana personal access token Clifford supplied (same clipboard approach; never echo it).
   - Save script properties.
2. Editor → function dropdown → **selfTest** → **Run**.
   - First run: **Review permissions** → choose BRDZ Robot → if "Google hasn't verified this app": **Advanced → Go to BRDZ Robot Tools (unsafe) → Allow**. Expected scopes: "See, edit, create, and delete all your Google Sheets spreadsheets" and "Connect to an external service". Nothing else.
3. Open **Execution log**. Expected: `API_KEY set · ASANA_PAT set`, a ✓ for each of the three spreadsheets (with their tabs), "Driver tool dry run: … 220 active drivers, 32 on the list", "Van tool read: weeklyRoutes …". Last line: `selfTest OK`.
   - A "cannot open" line = Step 0 sharing is missing. Stop and report which spreadsheet.
   - Expected, harmless: tabs `Driver Tool`, `Driver Tool Log`, `Van Planning` "not yet created"; optional tabs `Route Commitments`, `Van List` not present; **Fleet P&L has no `DII4 P&L` tab** (as of 12/7 it has a `DII5 P&L` tab only, plus non-P&L tabs), so the van tool shows no DII4 past-week P&L.
   - selfTest is read-only. It never creates a tab or calls Asana.
4. Optional: run **selfTestAsana**. Expected `HTTP 200 · connected as …`. It only reads `/users/me`.

## Step 5. Deploy as a new web app
1. **Deploy → New deployment** → gear → **Web app**.
2. Description: `v1 driver + van tools`. **Execute as: Me (brdzstummec@gmail.com)**. **Who has access: Anyone**. (This matches the manifest.)
3. **Deploy** (authorize if asked). Copy the **Web app URL** (`https://script.google.com/macros/s/…/exec`). It is not secret, but the key is.
4. Check from the box (do not print the key):
   ```bash
   URL='<paste exec URL>'; KEY=$(cat /workspace/brdz-robot-script/.api-key)
   curl -sL "$URL?action=ping"                                   # → {"ok":true,"service":"brdz-robot",...}
   curl -sL "$URL?action=drivers"                                # → {"ok":false,"error":"Unauthorized"}   (no key)
   curl -sL "$URL?key=$KEY&action=drivers" | python3 -c "import sys,json;j=json.load(sys.stdin);print(j['ok'],len(j['data']['drivers']))"   # → True 220 (count may differ with new data)
   curl -sL "$URL?key=$KEY&action=vans"    | python3 -c "import sys,json;j=json.load(sys.stdin);print(j['ok'],list(j['data']))"
   ```
   The first successful `action=drivers` creates the `Driver Tool` tab in BRDZ Ops Center Data (needs Editor access, Step 0). **Do not POST `driversAsana`** during verification; it creates real Asana tasks.

## Step 6. Fill NEW_EXEC_URL in both blocks
```bash
cd /workspace/brdz-robot-script/blocks
sed -i "s#NEW_EXEC_URL#<paste exec URL>#" drivers-block.html vans-block.html
grep -c NEW_EXEC_URL drivers-block.html vans-block.html   # both should print 0 now (the comment text in line 8 mentions NEW_EXEC_URL once; 'var DP_URL'/'var VP_URL' must hold the real URL)
grep -n "var DP_URL\|var VP_URL" drivers-block.html vans-block.html
```
(Line 8's header comment also contains the word NEW_EXEC_URL; replacing it there is harmless. If the `grep -c` shows 1 for a file, check that the `var …_URL` line itself was replaced.)

## Step 7. Squarespace: add the two Code Blocks
1. Sign in to Squarespace (Clifford's site, `https://pufferfish-tarpon-bz5c.squarespace.com/config/pages`). **Sign-in goes through Clifford on his own computer / the in-chat secure form, not through Lucy.**
2. Pages → **BIG RED OPERATIONS CENTER** (under Not Linked) → Edit.
3. **Backup first:** open the existing Operations Center Code Block and copy its code to `/workspace/brdz-planning-notes/ops-center-block-backup-<date>.html` (already done once on 12/7; repeat if the page changed). **Do not edit or save that block.**
4. In the same section, directly **below** the main block, add a **Code** block: paste `blocks/drivers-block.html`; HTML mode on; "Display Source Code" **off**. Add a second **Code** block below it with `blocks/vans-block.html`. Save the page.
5. Leave the old block's `SHARED_URL` / `SHARED_KEY` as they are. The new blocks use their own URL and key.

## Step 8. Verify (do not press "Send to Asana")
1. Open the live page `/operations-center` (the real URL, hard-refresh). The Planning grid should now show **Driver Performance** and **Van Planning** tiles (they are added to the existing grid by the new blocks).
2. `#/planning/drivers`: status line shows the data window (Oct 18 – Nov 28, 2026), DII5 cards; **Populate** fills the list (about 32 drivers across both stations on the 12/7 snapshot) with action checkboxes and an Owner dropdown listing Cliff, Gerardo, Orlando, Sam, Drew. Toggle DII4/DII5 and the list follows. Tick **Not a problem** on one row and Undo it.
3. `#/planning/vans`: the plan loads for DII5 and DII4, insurance shows $12.38/van/day, the savings line reads about $258k (DII5 $156k, DII4 $102k). Change a value, Save, reload: the saved version persists (it writes the `Van Planning` tab).
4. Offer Forecast still works exactly as before.
5. Browser console: no red errors about CORS or "Unauthorized". If you see "Unauthorized", the key in the block does not match `API_KEY`.
6. Report: the exec URL, the selfTest log, what each tile showed, and any error text.

## Updating later
Edit the file in the script editor → **Deploy → Manage deployments → pencil → Version: New version → Deploy** (the URL stays the same). Changing the key means changing the Script Property and the `*_KEY` line in both blocks.

## Rollback
Delete the two new Code Blocks in Squarespace (the old block is untouched). Optionally **Deploy → Manage deployments → Archive**. Nothing else depended on this project.

## What the key protects, and limits
- Every data route needs the key (`ping` returns no data). The key sits in the page source of the two blocks, same as the Offer Forecast key; anyone past the Operations Center page could read it.
- The script runs as BRDZ Robot, so it can only touch what BRDZ Robot can open. Asana tasks are created only in project 1220749872866861, in the owner's section, and de-duplicated.
- The first `drivers` read creates a `Driver Tool` tab; the first saves create `Driver Tool Log` and `Van Planning`. All three live in BRDZ Ops Center Data.
