# BRDZ Onboarding Tool: install guide (phase 1 was installed 2026-12-11; v1.1.0 upgrade notes are at the very bottom)

Nothing here is live. No texts have been sent. The existing Ops Center Code Block, its Apps Script and
"BRDZ Ops Center Data" are not touched. The Onboarding Checklist is only ever read, never written.

## Files
- `apps-script/Code.gs`, `apps-script/Logic.gs`, `apps-script/appsscript.json`: a NEW, separate Apps Script web app.
- `codeblock/onboarding-codeblock.html`: one new Squarespace Code Block, placed below the existing one.
- Data store: private Google Sheet **BRDZ Onboarding Data**
  - id `1CSWa6LFr5qXyWIXMk_KeevW0XpS2RQKFK-z0BvsECjs`
  - https://docs.google.com/spreadsheets/d/1CSWa6LFr5qXyWIXMk_KeevW0XpS2RQKFK-z0BvsECjs/edit
  - Only an `About` tab for now. The script creates `Candidates`, `Events`, `Drug Tests`, `Cortex Snapshot`,
    `Nudges`, `Settings` (plain-text format, headers in row 1) on first run.
  - Keep it **private** (do not share by link). The page never reads it directly; only the script does.
- `test/`, `screenshots/`: local tests with fake people only. Not part of the install.

## Step 1: create the Apps Script project (~5 min)
1. Signed in as the Google account that owns/can open **both** the Onboarding Checklist and BRDZ Onboarding Data,
   go to https://script.google.com → **New project**. Name it **BRDZ Onboarding**.
2. Project Settings (gear) → tick **Show "appsscript.json" manifest file in editor**.
3. Replace `Code.gs` with `apps-script/Code.gs`. Add a script file **Logic** and paste `apps-script/Logic.gs`.
   Replace `appsscript.json` with `apps-script/appsscript.json`. Save.

## Step 2: script properties
Project Settings → **Script properties** → add:

| Property | Value |
|---|---|
| `DATA_SHEET_ID` | `1CSWa6LFr5qXyWIXMk_KeevW0XpS2RQKFK-z0BvsECjs` |
| `PIN` | the onboarding PIN (4 to 12 digits). Share it only with onboarding staff. |
| `SYNC_TOKEN` | a long random string (used later by the Cortex Sync extension and the drug-test review). |
| `CHECKLIST_ID` | optional; defaults to the Onboarding Checklist `1TAdmIE77cCQnuWyEHU0m0gXecHic7m4xTnsnIR03wig` |

Leave `QUO_API_KEY` **unset** for now (see Step 6). While it's unset the "Send text" button stays disabled.

## Step 3: seed candidates from the checklist (one time)
1. In the editor pick function **obSeedFromChecklist** → **Run** → approve the permissions
   (Sheets + "connect to an external service", which is only for Quo).
2. It reads the `DII5 ONBOARDING` and `DII4 ONBOARDING` tabs and writes one row per person into `Candidates`
   (ids `OB-DII5-0001`…), with each finished step marked "from checklist". It refuses to run twice.
3. Open BRDZ Onboarding Data and spot-check `Candidates` and `Events`.

## Step 4: deploy the web app
1. **Deploy → New deployment** → type **Web app**. Execute as **Me**. Who has access **Anyone**.
2. Copy the web app URL (`https://script.google.com/macros/s/…/exec`).
   "Anyone" is needed because the Squarespace page calls it without a Google login. Every data action still
   needs the onboarding PIN (checked in the script, 6-hour sessions, lockout after 8 wrong PINs per 15 minutes).
3. Later code changes: **Deploy → Manage deployments → edit → Version: New version**, so the URL stays the same.

## Step 5: add the Code Block (below the existing one)
1. Open `codeblock/onboarding-codeblock.html` and set the first line of the script:
   `var OB_URL = 'https://script.google.com/macros/s/…/exec';` (the URL from Step 4).
2. Squarespace → Pages → **Operations Center** (password-protected) → **Edit**.
3. Under the existing Operations Center Code Block, click **+** → **Code**, in the same section/column.
   Mode **HTML**, Display Source **off**, scripts enabled.
4. Paste the **entire** file, Apply, **Save**. Do not touch the existing block.

## Step 6: turn on texting (Quo), when the team is ready
Texts only, through Quo (formerly OpenPhone), from the **Operations** number **+1 555-555-0100** (inbox PNX0ANYmnR).
No email reminders are sent by this tool.
1. In Apps Script → Project Settings → Script properties, add **`QUO_API_KEY`** = the Quo API key
   (Quo → Settings → API). Paste it only there: never into the Code Block, a sheet, or a doc.
2. Optional: `QUO_FROM` to use another Quo number (E.164, e.g. `+16163334085`).
3. Kill switch: set `TEXTING_ENABLED` = `false` to turn texting off without deleting the key.
How sending works: a person opens a profile, picks the step, reads the text, presses **Send text…**, and confirms.
The script POSTs to `https://api.openphone.com/v1/messages` with `from`, `to` (candidate phone in E.164) and
`content`, `Authorization: <QUO_API_KEY>`. Every send (or failure) is logged in `Nudges` and `Events`.
Limit: one text per person per step per day (Settings → `maxPerCandidateStepPerDay`). Offboarded people can't be texted.
Text templates and stall thresholds are editable in the tool under **Stall thresholds & text templates**.

## Step 7: check it
1. Open `/operations-center`, go to **Onboarding**: four tiles (Pipeline Board, Flags, New Hire Intake, Offboarding)
   appear before "More tools".
2. Click **Pipeline Board** → enter your name and the PIN. The DII4/DII5 toggle in the top bar switches stations.
3. Direct links: `#/onboarding/board`, `#/onboarding/intake`, `#/onboarding/flags`, `#/onboarding/offboard`.

## Optional: daily checklist comparison
Triggers (clock icon) → **Add trigger** → function `obDailyChecklistCompare`, time-driven, day timer, 6–7am.
It re-reads the checklist (read-only) and records differences as flags. Cortex still wins in the tool.

## Not in phase 1 (next)
- **Cortex Sync extension**: add a daily pull of Administration → Associates per station, POSTed to this web app as
  `{action:'cortexSnapshot', syncToken, station, takenAt, associates:[{cortexId,name,status,step,bgc,dtConfirmed,idExpiry}]}`.
  Cortex-owned fields (invite/loaded, background check, drug test in Cortex, ID expiry, Cortex status) then follow Cortex.
- **Daily drug-test review** of the stummeclifford@gmail.com inbox (Quest, DRS, Corporate Care Clinic): parsed results are
  POSTed as `{action:'drugTestProposals', syncToken, items:[…]}`; a person confirms each match under **Flags**.

## Privacy rules built in
- SSNs are never stored: only an "SSN acquired" yes/no step.
- Offer letter and I-9 are Drive links only. Phone numbers are masked in the page.
- The PIN gate sits on top of the Squarespace page password; the PIN is checked server-side only.
- Offboarding needs a final date, a reason from the unified list, and the "removed from Cortex and Drive" box.

## Tests (local, fake data)
From this folder: `node test/backend.test.js` (34 pass) and `node test/ui-test.js` (14 pass, writes `screenshots/`).


## v1.1.0 upgrade (Pipeline only, dark line, Paperwork = 4 steps, Onboarding, drop-off rule)
Both halves change, so publish BOTH, Apps Script first:
1. Apps Script "BRDZ Onboarding": replace Code.gs and Logic.gs with the v1.1.0 files (see publish-v1.1.0/), Save,
   then Deploy → Manage deployments → pencil → Version: **New version** → Deploy (the /exec URL does not change).
   Script properties, triggers and the data sheet stay as they are. The first request after deploying appends three
   columns (briefed_on_training, _at, _by) to the end of the Candidates tab; nothing is moved or deleted.
2. Squarespace Block 9 (the Onboarding Code Block): replace its contents with publish-v1.1.0/onboarding-codeblock.html
   (OB_URL is already the live endpoint). Do this AFTER step 1: against the old script the new page just shows a
   "backend hasn't been updated to v1.1.0 yet" note instead of the board.
Rollback: backup-v1.0.0/ has the previous Code.gs, Logic.gs and Code Block.
