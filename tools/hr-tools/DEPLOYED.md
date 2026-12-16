# BRDZ HR Tools deployment (2026-12-08 00:35 ET)
- Apps Script project "BRDZ HR Tools" (BRDZ Robot / brdzstummec): https://script.google.com/home/projects/1NCteJPiJdZD3YntrET0DpRdVhbBmBno_dc4bOLr2Cvl4-B_ep-En5QDh/edit
- Web app (v1.1.0, deployment "HR tools v1.1.0", execute as me, anyone): https://script.google.com/macros/s/AKfycbzjoLNOBGM5tiRp1xvzSoYh4blPQwnDGWFsE68QMEoVQ_RdlQUuPnamwOA0trKDLoxwxQ/exec
- GET health: {"ok":true,"app":"BRDZ HR Tools","version":"1.1.0"}; hrSetup + hrSelfTest passed.
- Data sheet: https://docs.google.com/spreadsheets/d/1JY_XIz6K2fTzsnxHqhfooThlMMDXZMQ43oWH4_ks4q4/edit
- codeblock/hr-codeblock.html has HR_URL set; ready to paste. NOT on Squarespace (Puddleglum publishes).

## v1.2.0 prepared on the box (2026-12-08 ~1:45 AM ET): Shift Swaps without the PIN
- Clifford (via Puddleglum, 1:40 AM ET): Shift Swaps should NOT be behind the PIN; Write-Ups and Discord Flags keep it.
- `apps-script/Code.gs` → 1.2.0: `list`/`decide` with `queue: 'swaps'` work with no PIN session; swap decisions need a non-empty `who`
  (fallback: the session name, so the current live block keeps working if the backend is redeployed first). Hard Stop refusal, robot key and
  Discord Worker key unchanged. No new Script Property.
- `codeblock/hr-codeblock.html`: `#/hr/shift-swaps` opens the queue directly with a remembered "Your name" field (no Sign out); Write-Ups and
  Discord Flags still show the PIN gate. HR_URL unchanged.
- Backups of the 1.1.0 files: `apps-script/Code.gs.v1.1.0.bak`, `codeblock/hr-codeblock.v1.1.0.bak`.
- **Not redeployed yet**: the live web app is still 1.1.0 until Code.gs 1.2.0 is pasted and a new version is deployed on the same deployment.
  After redeploy, GET should show `"version":"1.2.0"`.

## v1.2.1 prepared on the box (2026-12-08 ~5:00 PM ET): date fix. NOT redeployed yet
- Cause: the data spreadsheet "BRDZ HR Tools Data" time zone is **Etc/GMT (UTC)**, the script's is America/New_York. Sheets turned the written
  `yyyy-MM-dd` / `yyyy-MM-ddTHH:mm:ss` strings into real date cells. `getValues()` hands those back as Date objects at the sheet's wall clock,
  and `hrCell_` formatted them in Eastern, 5 h behind, so Swap Date 2026-12-11 came out as `2026-12-10T19:00:00`.
- `apps-script/Code.gs` → 1.2.1 (backup `apps-script/Code.gs.v1.2.0.bak`):
  - `hrRead_` and `hrOlderWriteups_` pass the spreadsheet's own time zone (`getSpreadsheetTimeZone()`) to `hrCell_` (new helper `hrBookTz_`).
  - `hrWriteRow_` sets plain-text format `@` on the row before `setValues`, so date-looking strings stay text.
- `appsscript.json`: **no change needed** (timeZone stays America/New_York; "now" stamps are still Eastern). Don't change the data sheet's time zone either.
- Front-end block `codeblock/hr-codeblock.html`: unchanged (it shows the leading yyyy-MM-dd it receives).
- Live sheet: SwapQueue D2:E3 (Swap Date / Trade Date of the two DII5 trades) set to plain text with the correct dates. The timestamp columns
  (Requested At, Accepted At, Created At, Updated At, Log "When") are still date cells; the 1.2.1 read fix handles them.

### Redeploy steps (browser, Apps Script editor)
1. Open https://script.google.com/home/projects/1NCteJPiJdZD3YntrET0DpRdVhbBmBno_dc4bOLr2Cvl4-B_ep-En5QDh/edit
2. Replace all of `Code.gs` with `/workspace/brdz-hr-tools/apps-script/Code.gs` (1.2.1). Leave `appsscript.json` as it is. Save.
3. Deploy → Manage deployments → pencil on **"HR tools v1.1.0"** → Version: **New version** → Description: `HR tools v1.2.1 (date fix)` → Deploy.
   (Editing the existing deployment keeps the same /exec URL.)
4. Check: GET the /exec URL → `{"ok":true,"app":"BRDZ HR Tools","version":"1.2.1"}`.
5. Check a swaps `list` (no PIN): Swap Date / Trade Date are `2026-12-11` / `2026-12-10` (Stacey/Sergio) and `2026-12-09` / `2026-12-11`
   (Jody/AB); Requested At / Accepted At match the sheet (e.g. `2026-12-04T19:55:00`), not 5 h early.

## 1.3.0 – NOT yet deployed (prepared on the box 2026-12-10 ~11:30 PM ET): Termination Rationale
Nothing below is live. Apps Script is still 1.2.1, Squarespace still has block v1.2.0, no routine exists for Job E.

What's new
- `apps-script/Code.gs` → 1.3.0 (backup `Code.gs.v1.2.1.bak`). New tabs **Drivers** and **TermRequests** (created automatically).
  - PIN session: `termDrivers {station, q?}`, `termCreate {station, driver, reasons[], email, note?}`, `termList {station}`, `termDownload {id}`.
  - Robot key: `robotDriversUpsert`, `robotTermList`, `robotTermMark`, `robotTermUpload` (see ROBOT.md Job E).
  - Upload saves the PDF in a private Drive folder "BRDZ HR – Termination Rationale (private)" (created on first upload, id saved in
    Script Property `TERM_FOLDER_ID`; nothing is ever shared by the script), emails the requester the PDF (MailApp), and marks the request Ready.
  - Optional Script Property `TERM_WEBHOOK_URL` (https only): on each new request the script POSTs `{event:'term_request_created', requestId, station}`
    (no driver name). Leave unset until the Job E webhook routine exists.
- `apps-script/appsscript.json` (backup `.v1.2.1.bak`): adds scopes `drive`, `script.send_mail`, `script.external_request`.
  **The owner (brdzstummec) must re-authorise once** after pasting it.
- `codeblock/hr-codeblock-v1.3.0.html`: copy of the live v1.2.0 block plus a 4th HR tile **Termination Rationale** (`#/hr/termination`, behind the HR PIN).
  The live file `codeblock/hr-codeblock.html` is unchanged. HR_URL is the same /exec URL.
- `robot/term-pdf/`: PDF generator + robot helper (`hr.js`); sample `sample-output.pdf` (EXAMPLE, fake data).
- Tests: `test/term.test.js`, `test/ui-term.test.js`, `test/term-pdf.test.js`, `test/term-robot-cli.test.js` (+ all earlier tests still pass).

Deploy steps (when Clifford says go)
1. Apps Script editor → https://script.google.com/home/projects/1NCteJPiJdZD3YntrET0DpRdVhbBmBno_dc4bOLr2Cvl4-B_ep-En5QDh/edit
   - Project Settings → tick "Show appsscript.json"; replace it with `apps-script/appsscript.json` (1.3.0). Replace all of `Code.gs` with `apps-script/Code.gs`. Save.
   - Run `hrSetup` once from the editor and accept the new permissions (Drive, send email as you, external requests). Then run `hrSelfTest`.
2. Deploy → Manage deployments → pencil on the existing deployment → Version: **New version** → `HR tools v1.3.0 (termination rationale)` → Deploy (same /exec URL).
3. Check: GET /exec → `"version":"1.3.0"`. `node robot/term-pdf/hr.js robotTermList` → `{"ok":true,"items":[]}`.
4. Seed the driver list (Job E step 10) for DII4 and DII5 so HR gets suggestions.
5. Hand `codeblock/hr-codeblock-v1.3.0.html` to **Puddleglum** to replace HR Code Block 8 (keep a backup of the live v1.2.0 block). Don't edit Squarespace directly.
6. Create the Job E routine (webhook trigger + a poll fallback, e.g. every 30 min 8 AM–10 PM ET), then set Script Property `TERM_WEBHOOK_URL` to its https URL (no redeploy needed).
7. End-to-end test with a real request for a driver Clifford names: PDF appears as Ready on the page, Download works with the PIN, requester gets the email.
   Rollback: redeploy the previous version (1.2.1) and restore block v1.2.0; the extra tabs are harmless.

### 1.3.0 follow-ups (2026-12-10 ~11:30 PM ET), still NOT deployed
Backups of the state just before these follow-ups: `*.v1.3.0-pre-followup.bak` (Code.gs, appsscript.json, hr-codeblock-v1.3.0.html, ROBOT.md, DEPLOYED.md,
test/flags.test.js, robot/term-pdf/README.md).
- **Discord Flags: Solvable / Solved / Why not** (`brdz-discord-flags/backend-patch-solvable.md` applied to `Code.gs`):
  DiscordFlags gets `Solvable By Reporter`, `Solved By Reporter`, `Why Not Solved` appended at the far right (existing columns don't move; added
  automatically on the first read). `hrAppendDiscordFlag_` stores `flag.solvableByReporter` / `solvedByReporter` (Yes/No only) and `whyNotSolved`.
  Older Worker payloads leave them blank. Version stays 1.3.0.
  `brdz-discord-flags/codeblock-patch-solvable.md` applied to `codeblock/hr-codeblock-v1.3.0.html` only: badges on flag cards, the yellow why-not box,
  and the old `[Solvable by reporter: …]` note line is read and hidden. Live `hr-codeblock.html` untouched.
- **Termination date (optional)** on the termination form and `termCreate {…, terminationDate:'YYYY-MM-DD'}`. TermRequests gets `Termination Date`,
  `Period From`, `Period To` (appended). Period To = termination date if given, else the request date; Period From = Period To minus 6 months
  (month-end clamped). Refused: not a real date, in the future, or more than 2 years ago. Job E in ROBOT.md uses these columns.
- Tests added: flags +5 (17 total), term +4 (27), ui-term +2 (16). All suites pass.

Extra deploy steps (add to the 1.3.0 steps above):
- After step 3, check the DiscordFlags tab has the three new columns at the far right, and TermRequests has the three period columns.
- After the backend is live, optionally set `APPEND_SOLVABLE_TO_NOTE = "0"` in the Discord Worker (`brdz-discord-flags/wrangler.toml`) and redeploy it,
  so new flags stop repeating the answers in the Note (see the backend patch, section 6). Not done.
- Puddleglum publishes `codeblock/hr-codeblock-v1.3.0.html`, which now carries both the Termination Rationale page and the Flags badges.

### 1.3.0 follow-up: Cortex pages known (2026-12-11 ~12:30 AM ET), still NOT deployed
Backups just before this follow-up: `*.v1.3.0-pre-cortex.bak` (ROBOT.md, DEPLOYED.md, robot/term-pdf/generate.js, README.md,
example/example-bundle.json, sample-output.pdf, test/term-pdf.test.js). No backend or code block change.
- `ROBOT.md` Job E: every "URL TBD" step replaced with the Cortex pages and in-page `fetch(..., {credentials:'include'})` endpoints from
  `notes/cortex-recon-2026-12-11.md` (scorecard getData data sets matched by transporter ID; DAs/DPs summaries, route-summaries, route-details;
  Associates fetchDSPAssociates). Includes the 90-day pace window, Clifford's "significantly behind" rule, driver vs station average, and
  the no-phone/no-email rule for the Drivers list.
- `robot/term-pdf/generate.js`: per-section date ranges (`scorecard.period`, `pace.period`, `reliability.period`, `writeups.period`) shown in each
  section and in a coverage table under "Data sources and date range" (with `coverageNote`); pace table labels the station average
  "(all drivers, same days)", shows `averageMethod`, and shows a route's `rescue`; warnings for missing pace averages / more than 5 pace routes.
  Sample regenerated from the updated EXAMPLE bundle.

## v1.3.0 Squarespace block (published 2026-12-11, ~1:00 AM ET)
- Replaced HR tools Code Block on `/operations-center` (673 lines, sha `2261ad8b`).
- Verified in Preview: 4 tiles including Termination Rationale behind HR PIN, Shift Swaps with no PIN, zero console errors.


## 1.4.0 Shift Swaps upgrade – prepared on the box 2026-12-12 (~4:30 PM ET), backend NOT deployed yet (EHR-6)
Clifford approved "enact this and set it live" (Dec 12 2026). Live /exec still reports 1.3.0 until the steps below are done.
- `robot/swap-rules.js`: pay_period (Sun–Sat) + week_40h are overrideable DENY; hard blocks unchanged; `cardState`, `overrideable`, `weekStrip()`, `toBool()`.
  Backup `robot/swap-rules.js.v1.3.1.bak`. Tests `node test/rules.test.js` → 23 pass.
- `apps-script/Code.gs` → 1.4.0 (backup `Code.gs.v1.3.0-live.bak`): `triggerSwapScan` (open, 180 s cooldown), `reportSwapScan` (robot key),
  `scanStatus` in swaps `list`, `swap_decided` webhook after Approve/Deny (fail-soft), Override column, optional Week Strip / Discord id columns,
  `robotList` swaps default = unexecuted Approved + unposted Denied, Hard Stop normalisation. No new OAuth scope. Tests `node test/backend.test.js` → 41 pass.
- `codeblock/hr-codeblock-v1.4.0.html` (from v1.3.1, all earlier features kept). Smoke: `/workspace/hr-swaps-140/smoke.js` (playwright-core + mock backend).
- `ROBOT.md` Jobs A/B rewritten for 1.4.0 (backup `ROBOT.md.v1.3.1-pre-swaps140.bak`).

### Deploy steps (order matters: backend first, then the block)
1. Apps Script project (scriptId `1NCteJPiJdZD3YntrET0DpRdVhbBmBno_dc4bOLr2Cvl4-B_ep-En5QDh`): replace all of Code.gs with `apps-script/Code.gs` (1.4.0), save.
   (Or, once clasp is logged in as brdzstummec: `cd apps-script && clasp push && clasp deploy -i AKfycbzjoLNOBGM5tiRp1xvzSoYh4blPQwnDGWFsE68QMEoVQ_RdlQUuPnamwOA0trKDLoxwxQ -d "v1.4.0 Shift Swaps upgrade"`;
   `.clasp.json` / `.claspignore` are in apps-script/.)
2. Deploy → Manage deployments → pencil on the existing deployment → New version → "v1.4.0 Shift Swaps upgrade" → Deploy (same /exec URL).
3. Check: GET /exec → `"version":"1.4.0"`; POST `{"action":"list","queue":"swaps","station":"DII5"}` → has `scanStatus`.
4. Create the two webhook routines (Job A scan, Job B decide), then set Script Properties `SWAP_SCAN_WEBHOOK_URL`, `SWAP_SCAN_WEBHOOK_SECRET`,
   `SWAP_DECIDE_WEBHOOK_URL`, `SWAP_DECIDE_WEBHOOK_SECRET` (no redeploy needed). Move Job A to 4:00 PM ET and Job B fallback to 4:00–11:00 PM ET.
5. Hand `codeblock/hr-codeblock-v1.4.0.html` to Puddleglum to replace the HR Code Block (keep a backup of the live v1.3.1 block).
   Rollback: redeploy the previous version (1.3.0) and restore block v1.3.1; the extra SwapQueue columns are harmless.

## 1.5.0 Write-Ups Unsigned tab + driver texts – prepared on the box 2026-12-12 (~10:10 PM ET), backend NOT deployed yet
- `apps-script/Code.gs` → 1.5.0 (backup `Code.gs.v1.4.0-live.bak`): new tab UnsignedWriteups; `list` (writeups) returns `unsigned`; PIN action `queueWriteupText`
  (+ webhook WRITEUP_TEXT_WEBHOOK_URL / Bearer WRITEUP_TEXT_WEBHOOK_SECRET); robot actions `robotSyncUnsigned`, `robotListUnsigned`, `robotMarkWriteupText`.
  Editor helper `hrSetWriteupTextWebhookUrl()` sets WRITEUP_TEXT_WEBHOOK_URL (never the secret). Tests: `node test/backend.test.js` → 50 pass.
- `codeblock/hr-codeblock-v1.5.0.html`; UI test `node test/ui-150.test.js` → 17 pass.
- Deploy: replace Code.gs in the Apps Script editor (or clasp push) → Deploy → Manage deployments → pencil on the existing deployment → New version "v1.5.0 Unsigned write-ups" → Deploy.
  Then run `hrSetWriteupTextWebhookUrl` once and add Script Property WRITEUP_TEXT_WEBHOOK_SECRET by hand. Check GET /exec → "version":"1.5.0".

## 1.6.2 Unsigned "Dismiss" – prepared on the box 2026-12-14 (PM ET), NOT deployed / NOT published (Clifford handles both)
- Clifford (Dec 14): each Unsigned card gets a Dismiss button that deletes the pending write-up in 9mo; it may wait for the batch when write-ups go out (Tue/Fri 12:00 AM ET).
- `apps-script/Code.gs` → 1.6.2 (backup `Code.gs.v1.6.0.bak`). **Needs a new deployment** (Version 9 on the existing deployment; same /exec URL). No new OAuth scope, no new Script Property.
  UnsignedWriteups gets 5 columns (auto-added): Dismiss Status, Dismissed By, Dismissed At, Dismiss Note, Dismiss Processed At.
  Statuses: '' | Dismissed | Processing | Deleted | Failed. PIN actions `dismissUnsigned`, `undoDismissUnsigned`; robot actions `robotListDismissals`, `robotMarkDismissal`.
  `robotSyncUnsigned` keeps Dismissed/Processing rows, keeps Deleted rows hidden, never resets dismiss columns. `queueWriteupText` is refused for dismissed rows.
  Tests: `node test/backend.test.js` (52) and `node test/backend-162.test.js` (15).
- `codeblock/hr-codeblock-v1.6.2.html` (from the live v1.6.1; all earlier features kept). UI test `node test/ui-162.test.js` (18 steps), screenshots in `mockups/unsigned-v162-*.png`.
- `ROBOT.md`: Job D step 8 (dismissals), Job C step 6 note, robot action table, safety line. Backups: `ROBOT.md.v1.6.1.bak`, `DEPLOYED.md.v1.6.1.bak`.
- Deploy order: Code.gs first (new version on the existing deployment, check GET /exec → "version":"1.6.2"), then Puddleglum publishes the block. An old block against the new backend, and the new block against the old backend (Dismiss would just show an "Unknown action" error), both fail safe.
- Update the Job C and Job D routine prompts (see ROBOT.md) before the first Tue/Fri batch after deploy.
