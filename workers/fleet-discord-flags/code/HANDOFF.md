# HANDOFF: "Vehicle Flags" for the Big Red Operations Center (BROC)

Written 2026-12-10 (ET) for the engineer who will merge and deploy this. **Nothing here has been deployed, pushed, registered or
messaged.** The live site, the live Worker, Discord, the Apps Script projects and the sheets were not touched; everything below was
built and tested locally. Approved mockup: `../mockup.html` / `../mockup.png` (it still says "Drivable?" and "PIN-gated"; both were
changed by Clifford's later answers, see Decisions).

## What it is
Second message command **"Flag Vehicle Issue"** on the *existing* Discord app and the *existing* `brdz-discord-flags` Worker, built as a copy of
"Flag for HR". Anyone right-clicks (or long-presses) a message → **Apps → Flag Vehicle Issue** → a 5-field form → a row on a new
**VehicleFlags** tab of **BRDZ Ops Center Data** → **Operations Center → Fleet → Vehicle Flags** (new tile with a red New-count badge, and a
review page). Only the flagger sees a private confirmation; nothing is posted in the chat; nobody is pinged.

### Decisions (from Clifford) and how they are built
| Decision | Implementation |
|---|---|
| Second command on the existing app/Worker; HR unchanged | `src/index.js` adds a branch; HR code paths, KV prefix (`flag:`), sheet, wording and tests are unchanged (the original `test/flags.test.mjs` passes untouched) |
| 5 fields | Vehicle (text, required, ≤60) · Issue type (select, the 10 types, kept as proposed) · "Is this groundable for this reason?" Yes / No / Not sure (select) · Station DII4 / DII5 (select) · Note (optional paragraph, ≤1000) |
| Same automatic fields as HR | flagger, message author, message text (+ forwarded/embed text), attachment URLs (also appended to the text), message link, context (server channel / group DM / DM …), sent-at, flagged-at (America/Detroit) |
| IDs `VFLAG-YYMMDD-XXXX` | `makeFlagId(d, tz, "VFLAG")`; HR still `FLAG-…` |
| Same private confirmation / failure wording, worded for Fleet | `✅ Sent to Fleet for review (VFLAG-…). Only you and Fleet can see this; the other person isn't notified.` / `⚠️ That did NOT reach Fleet: …  Please try again, or tell Fleet directly.` |
| Same hold, retry, dedupe | form snapshot held in KV `FLAGS` for 1 h under `vflag:<interaction id>`; one automatic retry; sheet ignores a repeated Flag ID; snapshot kept on failure so the flagger can retry |
| No ping on a groundable flag | nothing is sent anywhere except the sheet. The dashboard shows a red **⛔ Groundable** pill (Yes). "Not sure" gets a small amber "Groundable? Not sure" pill; "No" shows nothing |
| Fleet Manager reviews; no separate PIN | see **PIN finding** below |
| Statuses New / In Review / Resolved / Dismissed with "Handled by" and resolution notes | columns `Status`, `Handled By`, `Resolution Notes`, `Reviewed At` |
| Tile + dashboard page in BROC style | `dashboard/vehicle-flags-codeblock.html` (own Code Block, same pattern as the HR block) |

### PIN finding (what "the same PIN gating as the existing Fleet/BROC area" turned out to be)
**The Fleet / BROC area has no PIN.** From the code and notes (`brdz-ops-center-notes/notes.md` §2 and §6, `brdz-van-tool/README.md`,
the 12/8 live block backup): the only gate on `/operations-center` is the **Squarespace page password** ("Big Red Logistics — Secure"). The
original block has no auth code; Fleet has no tools of its own yet; Van Planning (Planning) talks to the Ops Center web app with a key held in
the page source and asks for no PIN. The PINs that exist are *per-tool and per-Apps-Script-project*: the HR PIN (Write-Ups, Discord Flags),
the Onboarding PIN; and Shift Swaps was made PIN-free on 12/8 with a typed name recorded on each decision.
So "no separate PIN" = the Squarespace page password + a page key. I followed the Shift Swaps pattern for accountability: a decision (any
status other than New) is **refused without a "Handled by" name**, and the name is stored with the time (`Reviewed At`). Consequence to be
aware of: anyone past the page password can review flags; there is no Fleet-Manager-only check. If Clifford wants that, it needs a real PIN, which he
declined for now.

## Where the backend lives, and why
**The Ops Center Apps Script project** (the web app behind Offer Forecast, Driver tool and Van Planning; owner clifford.stumme@gmail.com; data
sheet **BRDZ Ops Center Data**). Reasons: it is the Fleet/BROC area's backend, it already hosts the Van tool in this same way (new file + hook lines),
its sheet is where Fleet data lives, and it needs no PIN machinery. The alternatives were rejected:
- **BRDZ HR Tools project** (where HR Discord flags go): its login is the HR PIN and the sheet is HR's private data; Fleet reviewers would need the HR PIN.
- **New standalone project**: works (supported, see Option B) but adds one more deployment/URL for no gain.

**Caveat:** the Ops Center script's source was never found on the box (notes §3, §7), so I could not read its `doGet`/`doPost`. The hook lines below
are written to the pattern the Van tool README documents; the merging engineer must place them against the real code. If that turns out awkward,
use **Option B** (standalone project, no hooks); only `FLEET_WEBAPP_URL` and `VF_URL` change.

## Files (all under `/workspace/fleet-discord-flags/code/`)
| Path | What |
|---|---|
| `worker.patch` | `git apply`/`patch -p1` diff against `/workspace/brdz-discord-flags` (verified: applies cleanly to a pristine copy, result identical to `worker/`, 31/31 tests pass, `wrangler deploy --dry-run` bundles) |
| `worker/` | the **full updated Worker project** (no `node_modules`): `src/index.js`, `src/sheets.js`, `src/util.js`, `src/discord.js` (unchanged), `scripts/register-command.mjs`, `wrangler.toml`, `package.json`, tests, docs |
| `worker/src/index.js` | adds `VEHICLE_COMMAND_NAME`, `ISSUE_TYPES`, `GROUNDABLE`, `STATIONS`, `buildVehicleModal`, `buildVehicleFlag`, the two Fleet interaction branches; `sendWithRetry` now takes a function; `readModal` also reads vehicle/issue/groundable/station |
| `worker/src/sheets.js` | `appendVehicleFlag` (own URL + key, `Fleet sheet:` errors); shared `postToScript`; HR `appendFlag` behaves as before |
| `worker/src/util.js` | `makeFlagId(d, tz, prefix = "FLAG")` |
| `worker/scripts/register-command.mjs` | **command registration update**: array now holds both commands (it is a bulk PUT that replaces the list, so both must stay) |
| `worker/wrangler.toml` | adds var `FLEET_WEBAPP_URL = ""` (+ comments). KV id, account id, HR URL untouched |
| `worker/CONTRACT-VEHICLE.md` | request/response/sheet contract for the Fleet flag |
| `worker/apps-script/VehicleFlags.gs` | **Apps Script additions**: `appendVehicleFlag` + list / count / update / photo endpoints, `vehicleFlagsSetup()` |
| `worker/apps-script/VehicleFlagsStandalone.gs` | Option B only: `doGet`/`doPost` wrapper. **Do not add if you hook into the existing project** |
| `worker/apps-script/appsscript.json.example` | scopes to merge if the project lists `oauthScopes` (Drive is needed only for photo copies) |
| `worker/test/vehicle.test.mjs`, `vehicle-appsscript.test.mjs` | new tests (Worker flow; Apps Script run in a Node VM against an in-memory sheet) |
| `dashboard/vehicle-flags-codeblock.html` | **the dashboard**: Fleet tile + `#/fleet/vehicle-flags` page, one Squarespace Code Block |
| `dashboard/test/ui-test.js`, `dashboard/test/shots/` | headless-Chrome test (runs the block next to the real 12/8 live main block with a mocked backend) and screenshots |

## Behaviour of the dashboard
- Route `#/fleet` gets a **Vehicle Flags** tile inserted in the existing Fleet grid before "More tools" (it also hides "No tools here yet"); `#/fleet/vehicle-flags` is the page.
- Follows the header DII4/DII5 toggle (read-only). The tile badge = New flags for the current station (fetched with a cheap `vehicleFlagsCount`, throttled to 30 s). A "Stations" select on the page switches to "Both stations".
- Chips: Open (New + In Review), New, In Review, Resolved, Dismissed, All, with live counts. Filters: issue type, groundable (Yes/No/Not sure), vehicle search (ignores spaces/dashes/case, so `van-318` finds "Van 318"). Sort: status (New, In Review, Resolved, Dismissed), Groundable first, newest first.
- Card: issue · vehicle, flag id, time (ET), context, station, pills (Groundable / status), flagged by, message author, message text, flagger's note, photo thumbnails, "Open message in Discord", then Status / Handled by / Resolution notes / Save. "Handled by" is remembered in the browser and prefilled.
- **Photos.** Discord attachment links expire (roughly a day), so thumbnails cannot rely on them. If the Script Property `VEHICLE_FLAGS_PHOTO_FOLDER_ID` is set, `VehicleFlags.gs` copies up to 6 images (≤8 MB, images only, Discord hosts only) into that private Drive folder at flag time, and the page shows them through the script (click = enlarge). If it is not set, the page tries the Discord link and falls back to "Photo link expired · open message ↗"; the flag itself is never affected. PDFs/videos show as an "attachment ↗" link.
- Links are only rendered if they point at discord.com or the Discord CDN; all text is HTML-escaped.

## Sheet setup (`VehicleFlags` tab in BRDZ Ops Center Data, id `1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY`)
Nothing to do by hand: the tab is created on first use (or by running `vehicleFlagsSetup` once) with this header row, bold, frozen, Status dropdown
(New / In Review / Resolved / Dismissed), and plain-text formatting:
`Flag ID | Flagged At | Station | Vehicle | Issue Type | Groundable | Status | Handled By | Resolution Notes | Reviewed At | Flagger | Message Author | Message Text | Message Link | Context | Note | Photos | Photo Files`.
The script reads and writes **by header name**, so columns can be reordered or extended. Rows are written with plain-text format first (the HR 1.2.1 lesson: that
spreadsheet's zone is Etc/GMT and Sheets turns date-looking strings into date cells); any date cell that still appears is read back in the sheet's own zone.
To use a different sheet set Script Property `VEHICLE_FLAGS_SHEET_ID`.

## Env vars and secrets (names only)
| Where | Name | Kind | Notes |
|---|---|---|---|
| Worker `wrangler.toml` | `FLEET_WEBAPP_URL` | var | Ops Center web app `/exec` URL (or the standalone project's) |
| Worker secret | `FLEET_SHARED_KEY` | secret | `npx wrangler secret put FLEET_SHARED_KEY`; must equal Apps Script `VEHICLE_FLAGS_KEY`. 40+ random chars, **different** from the HR key and from the page key |
| Apps Script property | `VEHICLE_FLAGS_KEY` | secret | append-only key used by the Worker |
| Apps Script property | `VEHICLE_FLAGS_DASH_KEY` | secret-ish | key the Code Block carries (`VF_KEY`). May be set equal to the key the Ops Center blocks already use so one key serves the page |
| Apps Script property | `VEHICLE_FLAGS_PHOTO_FOLDER_ID` | optional | a **private** Drive folder id for photo copies |
| Apps Script property | `VEHICLE_FLAGS_SHEET_ID` | optional | override the data sheet |
| Code Block | `VF_URL`, `VF_KEY` | config | placeholders `PASTE_…` are in the file; the block shows "isn't connected yet" until set |
| Reused, unchanged | `DISCORD_PUBLIC_KEY`, `SHEET_SHARED_KEY`, `SHEET_WEBAPP_URL`, `ALLOWED_USER_IDS`, `TIMEZONE`, KV `FLAGS` | | `ALLOWED_USER_IDS` applies to **both** commands. For `register`: `DISCORD_APP_ID`, `DISCORD_BOT_TOKEN` (one-time, never stored) |
No real key, token or URL secret appears in any file here (a test greps for it).

## Deploy steps (in this order; backend first so the first flag can land)
1. **Apps Script (Ops Center project, signed in as clifford.stumme@gmail.com).** Add a new file `VehicleFlags.gs` with `worker/apps-script/VehicleFlags.gs`. Add the hooks at the **top** of the existing handlers, *before* their own key checks (the Worker and the page use their own keys; the helpers return `null` for anything that is not theirs):
   ```js
   // doGet(e), first lines:
   var vfg = vfHandleGet_(e);    if (vfg) return vfg;
   // doPost(e), right after the body is parsed as JSON, before any key check:
   var vfp = vfHandlePost_(body); if (vfp) return vfp;
   ```
   Project Settings → Script properties: add `VEHICLE_FLAGS_KEY` and `VEHICLE_FLAGS_DASH_KEY` (and optionally the photo folder id). If `appsscript.json` lists `oauthScopes`, merge the ones in `appsscript.json.example` (Drive only if using photos). Run `vehicleFlagsSetup` once from the editor and approve the permissions (creates the tab, writes no flag). **Deploy → Manage deployments → pencil on the existing deployment → New version** (keeps the `/exec` URL).
   *Option B instead:* new project, files `VehicleFlags.gs` + `VehicleFlagsStandalone.gs`, same properties, deploy as Web app (Execute as: me, Access: Anyone), use that `/exec` URL everywhere below. (It must be created by an account that can edit the data sheet.)
2. **Check the backend without writing a row:** `GET <exec>?action=vehicleFlagsHealth` → `{"ok":true,"app":"BRDZ Vehicle Flags","version":"1.0.0"}`. `POST` (text/plain) `{"action":"appendVehicleFlag","key":"wrong","flag":{}}` → `forbidden`; with the real key and `flag:{}` → `missing flagId`; `{"action":"vehicleFlagsList","key":"<dash key>"}` → `{"ok":true,"flags":[],…}`.
3. **Worker** (`/workspace/brdz-discord-flags`, wrangler OAuth login on the box): apply `worker.patch` (or copy `worker/` over), set `FLEET_WEBAPP_URL` in `wrangler.toml`, `npm install`, `npm test`, `npx wrangler secret put FLEET_SHARED_KEY`, `npx wrangler deploy`. `GET /` still answers "BRDZ Flag for HR is running." (left unchanged on purpose). Update `DEPLOYED.md`.
4. **Register the command:** `DISCORD_APP_ID=… DISCORD_BOT_TOKEN=… node scripts/register-command.mjs` (add `GUILD_INSTALL=1` only if the HR one used it). Expect `200` and JSON containing both `"Flag for HR"` and `"Flag Vehicle Issue"`. Discord can take a few minutes; fully restart Discord to see it. *Check first:* `DEPLOYED.md` (12/8) listed the Interactions Endpoint URL and command registration as still outstanding for HR; if that is still true, do that part of `SETUP.md` step 4 too, or neither command will appear.
5. **Squarespace:** open `/operations-center` in the editor, **first copy the live main block as a backup** (the 12/6 backup is stale), add a **new Code Block below** the existing ones (same pattern as the HR / Van blocks), set `VF_URL` and `VF_KEY` at the top of `dashboard/vehicle-flags-codeblock.html`, paste, save. Do not edit any other block.
6. Run the manual test plan below. **Rollback:** delete the new Code Block; unregister the command (re-run `register` with the HR command only); remove the Worker branch (`wrangler rollback` to the previous version); delete the two hook lines and the file in Apps Script and redeploy. The `VehicleFlags` tab can stay.

## Test plan
**Automated (already green; rerun after merging)**
- `cd worker && npm test` → 31 tests: signature checks and HR flows (original suite, unmodified); Fleet modal shape; submit contract; every issue/groundable value; Detroit time and `VFLAG-` id; allow-list wording; failure → retry → "did NOT reach Fleet"; non-JSON answer; missing `FLEET_WEBAPP_URL`/`FLEET_SHARED_KEY`; expired form; HR still independent; Apps Script (VM): key checks, header-name rows, plain-text format, dedupe, validation, formula guard, list/count/update rules, date-cell zone, photo copy + access rules, hook returns `null` for other actions, standalone wrapper.
- `node dashboard/test/ui-test.js` (needs puppeteer-core and Chrome; the script uses `/workspace/ops-center-build/test/node_modules`) → 18 checks (tile placement and badge, filters, sort, pills, photos and fallback, save rules, error states, no-PIN, mobile screenshot). Screenshots in `dashboard/test/shots/`.
- Syntax: `node --check` on all Worker JS, the `.gs` files and the Code Block script.

**Manual, after deploy (use a throwaway test message in a private DM; delete the test row afterwards)**
1. Right-click a message → Apps shows **both** "Flag for HR" and "Flag Vehicle Issue". Form has the 5 fields; the groundable question reads "Is this groundable for this reason?".
2. Submit with a photo attached: private ✅ with a `VFLAG-…` id; one new row on `VehicleFlags` (Status New); the other person sees nothing; no ping anywhere.
3. BROC → Fleet: the tile shows a red badge (1 for that station); open it: card shows the red Groundable pill when you answered Yes, photo thumbnail (Drive copy, if configured), "Open message in Discord" works.
4. Set In Review without a name → refused; with a name + notes → Save → pill, Handled by, Reviewed At and the sheet row update; badge drops. Resolve and Dismiss the same way; chips and filters (issue type, groundable, vehicle search, both stations) behave.
5. Failure paths: temporarily set a wrong `FLEET_SHARED_KEY` → the flagger sees "⚠️ That did NOT reach Fleet: Fleet sheet: forbidden" and no row is written; fix it and re-flag.
6. Dedupe: POST the same `flag` twice → second answer has `duplicate:true`, one row.
7. **Regression:** "Flag for HR" still lands on `DiscordFlags` with the HR wording; HR dashboard, Van Planning, Offer Forecast still load and save (the hooks sit in front of their handlers).
8. Mobile: long-press → Apps → Flag Vehicle Issue; dashboard at phone width.

## Assumptions and things to know
- The Ops Center Apps Script source was not available, so the hook placement is untested against it (the code itself is tested in a VM). Its web app must be deployed with access "Anyone" (it already is for the page).
- The page key is readable by anyone past the Squarespace password (same as the existing blocks). The Worker uses a different, append-only key.
- Vehicle is free text (as asked), with no check against the fleet dashboard list. The page search is a substring match that ignores spaces, dashes and case, so "204" finds "Van 204" and "van-318" finds "Van 318".
- The flag list is station-scoped like every BROC tool; the form's station field decides which station a flag belongs to, not the channel.
- Message text is capped at 45,000 chars in the sheet and 3,000 in the page.
- The dashboard returns every New/In Review flag plus the 300 newest closed ones per request.
- `ALLOWED_USER_IDS` is shared by both commands (one allow-list); the refusal names the right command.
- The Discord app is still named "Flag for HR" in the Developer Portal; teammates installing it for the Fleet command will see that name (see Clifford's input).
- Not built (not asked): pings, pre-filling the vehicle from the message text, a per-Fleet-Manager role check, linking flags to the PAVE damage tool or the fleet dashboard vehicle list.

## Rename the Discord app (approved by Clifford, 12/10/2026)
Rename the existing Discord application from "Flag for HR" to **BRDZ Flags** in the Discord Developer Portal (General Information > Name) as part of this deploy. The command names ("Flag for HR", "Flag Vehicle Issue") stay as they are. Update any docs/messages that refer to the app by its old name.

## Router fix (12/10/2026)
The Fleet route in dashboard/vehicle-flags-codeblock.html now only claims #/fleet/vehicle-flags, so other Fleet tools (e.g. #/fleet/pave-damage) can open. Vehicle Flags UI tests: 18/18 pass after the fix.

## Changelog: rebased onto Worker v1.1.0 (12/11/2026)
The earlier `worker.patch` and `worker/` were built against the pre-v1.1.0 Worker. The live Worker at `/workspace/brdz-discord-flags` has since become **v1.1.0**, which added the HR **Solvable by reporter? / Solved by reporter?** flow
(new HR reasons, `pend:`/`done:` KV keys, Yes/No buttons, the "Why wasn't this solved?" form, `APPEND_SOLVABLE_TO_NOTE` in `wrangler.toml`). The old patch no longer applied, and copying the old `worker/` over would have removed that HR flow.

- `worker/` was rebuilt **from the v1.1.0 tree** (all of `src/`, `wrangler.toml`, `package.json`, `package-lock.json`, `scripts/`, `test/flags.test.mjs`, `apps-script/DiscordFlags.gs`, `CONTRACT.md`, and the `.bak` files are the v1.1.0 versions), then the Vehicle Flags additions were re-applied on top.
- `src/index.js`: the HR code is byte-for-byte v1.1.0 apart from the header comment, the `appendVehicleFlag` import, the new constants, and the allow-list refusal wording (which only changes for Fleet interactions; HR keeps "Flag for HR").
  The Fleet branches are **new branches 5 and 6**, placed just before the final "Sorry, I didn't understand that." HR branches 1–4 (form, solvable = Yes buttons, why form) are untouched and run first.
  Fleet keeps its own KV prefix `vflag:` (HR uses `flag:`, `pend:`, `done:`). Fleet has no Solvable/Solved follow-up: a Fleet flag is sent straight away.
  HR's `sendWithRetry(env, flag)` is unchanged; Fleet has its own `sendVehicleWithRetry`. `readModal` gained the four Fleet fields and still reads `reason`, `solvable`, `note`, `why`.
- `src/sheets.js`: HR `appendFlag` is unchanged; `appendVehicleFlag` was added as a separate function (own URL/key, "Fleet sheet:" errors). `src/util.js`: `makeFlagId` gained an optional prefix (default `FLAG`).
- `wrangler.toml`: v1.1.0 content kept, including `APPEND_SOLVABLE_TO_NOTE = "0"`; only `FLEET_WEBAPP_URL = ""` and the `FLEET_SHARED_KEY` comment were added. `package.json`: test script lists the two new test files.
- `scripts/register-command.mjs`: registers both "Flag for HR" and "Flag Vehicle Issue" (bulk PUT, so both must stay listed).
- Tests: v1.1.0 `test/flags.test.mjs` kept unmodified (26 tests). `test/vehicle.test.mjs` was updated for the v1.1.0 HR form (3 fields) and now also drives the HR Solvable/Solved flow with the Fleet command installed, and checks Fleet never touches HR's KV keys.
- **Result:** `worker.patch` regenerated against `/workspace/brdz-discord-flags` v1.1.0. On a temporary copy it applied with `git apply --check` and `patch -p1 --dry-run` with no conflicts or fuzz, and the result matched `worker/`.
  `npm test`: **46/46 pass** in `worker/` and in the patched copy (26 HR v1.1.0 + 13 Fleet Worker + 7 Fleet Apps Script).
- **Do not copy the old `worker/` over the live folder**; apply the regenerated `worker.patch`. The `apps-script/` files (`VehicleFlags.gs`, `VehicleFlagsStandalone.gs`, `appsscript.json.example`) are backend files, not Worker code; they are unchanged by this rebase and belong wherever the backend is hosted.
- Test counts elsewhere in this file (31 tests) refer to the pre-rebase build.

## Changelog: Vehicle Flags page redesign (12/11/2026)
Clifford's feedback on the live `#/fleet/vehicle-flags` page: it looked sparse and didn't show who posted or what was said, like the HR Discord Flags page does; the Save button looked like "just a white box" with faint text; and he wants the Stations filter to default to **Both stations**.

`dashboard/vehicle-flags-codeblock.html` changes (front-end only; no Worker or Apps Script change, and the API calls `vehicleFlagsList`, `vehicleFlagsCount`, `vehicleFlagUpdate` and `vehicleFlagPhoto` are unchanged):
- **Every flag card now shows all details in the view**, laid out like the HR Discord Flags cards. There is a labeled facts grid (4 columns on desktop, 2 under 900px, 1 under 480px) with: Issue type, Vehicle, Station, Groundable for this reason? (as a badge), **Flagged by**, **Message author**, **Channel** (the "#channel" name, or "Group DM"/"DM"), Status, Flagged at, Flag ID, and Last reviewed / Handled by when present. Below it are the **full Message** box (the trailing `[attachments]` line the Worker adds is hidden because attachments show as thumbnails; attachment-only messages say so), the **Flagger's note** box (always shown, says "No note added" when empty), "Photos / attachments (n)" thumbnails, the "Open message in Discord" link, and the review row (Status, Handled by, Resolution notes, Save). Empty fields say "Not recorded".
- **Squarespace-safe buttons and controls.** All buttons (Save, Refresh, status chips, Try again), selects and inputs under `#vf-root` now set `background`, `background-color`, `color`, `border`, font and size with `#vf-root` specificity plus `!important`. Save is solid green `#15803D` with white bold text; Refresh and unselected chips are white with dark `#1A1A1A` text and a grey border; the selected chip is red with white text. Selects get a drawn chevron. A UI test injects hostile theme CSS (`button { background:#fff !important; color:#f4f4f4 !important; ... }`) and checks Save stays green with white text.
- **Stations filter defaults to Both stations** (`scope: 'both'`). Your deployed copy `phase7-vehicle-flags-codeblock.html` already had this change (22:58); this file matches it.
- The router fix (`else if (h[1] === 'vehicle-flags') { view = 'app'; sub = h[1]; } else view = 'other';`) is unchanged.

**To publish:** replace the Vehicle Flags Code Block on `/operations-center` with `dashboard/vehicle-flags-codeblock.html`, and first copy your live `VF_URL` and `VF_KEY` values into it (this file still has the `PASTE_..._HERE` placeholders). Nothing else changes.

Tests: `dashboard/test/ui-test.js` updated for the new layout and the Both-stations default, with new checks for full details, button contrast and hostile theme CSS. It now loads puppeteer-core from `/workspace/hr-term-dropdown/node_modules/`. **22/22 pass.** Preview inside the saved live page styles: `/workspace/fleet-discord-flags/dashboard-preview.png`.

Note: when rendered inside the saved live page CSS, the old page also showed a green Save button and the card details, so the white-box report may come from a different state (for example Squarespace editor styles or a cached page). The new CSS pins every control so the theme can't override it either way.

## Changelog: Vehicle Flags v2, statuses + ETAs + overdue + permanent notes (12/12/2026)
Clifford approved `/workspace/fleet-discord-flags/mockup-v2.html` (screenshot `mockup-v2.png`) and added one rule: **an In Review flag is overdue once it has been In Review for more than 72 hours without being set to In Progress.** This section supersedes the earlier "New / Resolution notes" behaviour anywhere above.

### What changed
- **Statuses:** `New` is gone. A flag from Discord starts **In Review**. Statuses are In Review, In Progress, Resolved, Dismissed. An existing row that says `New` (such as Clifford's `VFLAG-261211-TAWV`) is read as In Review with all its data intact; `vehicleFlagsSetup` also rewrites those Status cells to "In Review".
- **ETA dates:** every In Review / In Progress update must carry a date (`etaDate`, YYYY-MM-DD): **Review by** while In Review, **Fix ETA** while In Progress. Resolved / Dismissed need no date and clear it.
- **Overdue** (page badge, red card cue, Overdue filter chip, tile tooltip, `vehicleFlagsCount.overdue`):
  - In Review: more than 72h since the flag was posted (Detroit time, exactly 72h is not yet over), **or** a Review by date before today.
  - In Progress: Fix ETA before today. Resolved / Dismissed: never overdue.
  - Badge copy: `Overdue · >72h in Review`, `Overdue · 2d past Review by`, `Overdue · 2d past Fix ETA`, or two reasons joined with ` + `. A fresh flag with no date shows an amber `Review by date needed` pill.
  - Sort: open flags first; overdue, then groundable, then newest.
- **Permanent notes history:** new sheet column `NotesHistory` = JSON array `[{at, by, status, eta, note}]` (`at` = ISO UTC). Every save appends one entry; the script never edits or deletes an entry, the page has no edit/delete control, and a save that would overflow the cell is refused instead of truncated. "Your name" is required on every save. A v1 row's old `Resolution Notes` text is shown as the first ("Earlier note") entry and copied into `NotesHistory` on that flag's first v2 update; the old column itself is no longer written.
- **Sheet columns:** `EtaDate` and `NotesHistory` are appended at the far right of an existing `VehicleFlags` tab automatically (on first read and by `vehicleFlagsSetup`); no existing row or column moves.
- **Tile badge** on the Fleet page is now the **open** count (In Review + In Progress), tooltip adds overdue and groundable counts. `vehicleFlagsCount` returns `{open, inReview, inProgress, overdue, groundable, new}` per station (`new` = In Review, kept so the v1 page keeps showing a number).
- **API:** `vehicleFlagUpdate {id, status?, handledBy (required), etaDate, note?}` (the `resolutionNotes` field is no longer used). `vehicleFlagsList` flags now include `etaDate` and `notesHistory` (and the legacy `resolutionNotes`). `appendVehicleFlag` always stores `In Review`. Keys, URL and the other actions are unchanged.
- **Dashboard page** matches the approved mockup (same card layout, labeled detail grid, Both stations default, Squarespace-safe `#vf-root` `!important` buttons/inputs). The router line `else if (h[1] === 'vehicle-flags') { view = 'app'; sub = h[1]; } else view = 'other';` is unchanged.

### Files
- `worker/apps-script/VehicleFlags.gs` (v2.0.0; `VehicleFlagsStandalone.gs` is unchanged), `dashboard/vehicle-flags-codeblock.html`, `dashboard/test/ui-test.js`, `worker/test/vehicle-appsscript.test.mjs`, `worker/test/vehicle.test.mjs`, `worker/src/index.js` (one line), `worker/CONTRACT-VEHICLE.md`.
- `worker-v2.patch` (new, **against the live `/workspace/brdz-discord-flags` as it is now**, including the nickname change). Do not re-apply the old `worker.patch`: it is already in the live Worker.
- Preview: `/workspace/fleet-discord-flags/dashboard-preview-v2.png` (the page as rendered by the UI test, with the TAWV-shaped flag).

### Deploy steps for Puddleglum (in this order, same sitting; nothing has been deployed)
1. **Apps Script (BRDZ Robot Tools):** replace the contents of `VehicleFlags.gs` with `worker/apps-script/VehicleFlags.gs`. The hook lines, Script Properties (`VEHICLE_FLAGS_KEY`, `VEHICLE_FLAGS_DASH_KEY`, optional photo folder / sheet id) and the web app URL stay as they are. Run **`vehicleFlagsSetup`** once from the editor (adds the two columns, turns `New` into `In Review`, updates the Status drop-down; its log shows how many rows it moved), then **Deploy → Manage deployments → edit the existing web app → New version** so the `…/exec` URL does not change.
2. **Check the backend** (before the page): GET `…/exec?action=vehicleFlagsHealth` shows version `2.0.0`. `vehicleFlagsList` shows `VFLAG-261211-TAWV` with `status: "In Review"`, `etaDate: ""`, `notesHistory: []`. A wrong key still returns `forbidden`. Do not post a `vehicleFlagUpdate` test against a real flag (it adds a permanent history entry); if you need one, use a throwaway flag and say so in a note.
3. **Code Block on `/operations-center`:** replace the Vehicle Flags block with `dashboard/vehicle-flags-codeblock.html`, first copying your live `VF_URL` and `VF_KEY` values into it (this file still has the `PASTE_..._HERE` placeholders). Keep it below the other blocks as now. Hard-refresh and check: filter bar `Open · Overdue · In Review · In Progress · Resolved · Dismissed · All` (no New), Both stations selected, TAWV shows the amber `Review by date needed` pill and "No notes yet", and Save update is solid green. Until step 3 is done an open v1 page will refuse saves with "Enter a Review by date…" (it does not know the new fields); that is expected.
4. **Worker redeploy: NOT needed.** The Worker only set `status: "New"` on a Fleet flag, and the Apps Script now forces `In Review` whatever the Worker sends, so new flags are correct with the Worker as deployed. `worker-v2.patch` just changes that one Worker line to `"In Review"` (plus tests/contract). Optional: from `/workspace/brdz-discord-flags`, `patch -p1 < /workspace/fleet-discord-flags/code/worker-v2.patch`, `npm test` (51 pass there), `wrangler deploy`.
5. **Cloudflare Pages parity:** port the new Vehicle Flags block the same way as the Squarespace one (same file).

### Tests
- `cd code/worker && npm test` → **49 pass, 0 fail** (26 HR + 13 Fleet Worker + 10 Fleet Apps Script). Applied to a copy of the live Worker folder with `worker-v2.patch`: 51 pass (the live folder has 2 extra nickname tests).
  New Apps Script tests: append-only history (earlier entries byte-identical, hostile fields ignored, overflow refused), required name / ETA validation per status, `New` refused as an input status, v1 → v2 migration of an existing tab (rows and columns do not move, `New` reads as In Review, legacy Resolution Notes kept as the first entry, setup rewrites `New`), counts with overdue, and the overdue rules including the 72h boundary and Detroit DST.
- `cd code/dashboard && node test/ui-test.js` (headless Chrome, clock pinned to 12/12/2026 10:00 AM ET) → **35 pass, 0 fail**: filter chips and counts, sort order, every overdue wording, 72h and past-ETA rules, hidden date for Resolved/Dismissed, history shown read-only with no edit/delete control, client validation, append on save (including a second save leaving the first entry untouched), tile badge, hostile-theme button contrast, error states.

## Changelog: Vehicle Flags v2.1, automatic In Review due time (12/12/2026)
Clifford, after seeing v2 live: *"I don't need it to ask me to put in an 'in-review by' date. The 'in-review' due date should default to 72 hours (or 3 days) after the ticket opens, with no option to edit the date and no need to enter my name for the review. The first time somebody should have to enter it is when they're switching it to 'in progress': then they enter their ETA, put their name, and add their notes."*

### What changed
- **In Review is automatic.** The review due time is always **the time the flag was posted + 72 hours**. Nobody enters or edits it.
  - The card shows `REVIEW DUE` = that date and time, e.g. `12/14/2026 2:02 PM ET · 2d 5h left · automatic (72h)`. Once more than 72h have passed it is red: `12/11/2026 9:00 AM ET · overdue (>72h)`.
  - Header pill: green `Review due M/D` while within 72h; red `Overdue · >72h in Review` after 72h.
  - The amber `Review by date needed` pill is gone. An old v2 "Review by" date stored on an In Review flag is ignored for overdue and cleared on that flag's next In Review save.
- **In Review saves need no name and no date.** The In Review form has Status, Your name (optional), Add a note and Save update, with no date field. A note saved without a name is appended to the history with an empty author (shown as "Unknown"). A save with no name and no note records nothing. A nameless save does not erase the last "Handled by".
- **In Progress** still requires a **Fix ETA** date and **Your name**. Moving a flag to In Progress shows an empty required Fix ETA field.
- **Resolved / Dismissed** require a name, no date.
- **In Progress overdue** is unchanged (Fix ETA date passed). Resolved / Dismissed are never overdue. Everything else from v2 stays: Both stations default, Overdue chip, sort (overdue, then groundable, then newest), permanent read-only notes history, Squarespace-safe button styling, router line.
- `VehicleFlags.gs` version is **2.1.0** (`?action=vehicleFlagsHealth`). No sheet columns change. The Discord Worker is untouched: **no Worker redeploy**.

### Files for Puddleglum (nothing deployed)
- `worker/apps-script/VehicleFlags.gs` → replace `VehicleFlags.gs` in **BRDZ Robot Tools**, then Deploy → Manage deployments → edit the existing web app → New version (same `/exec` URL). No setup run is needed. Check `?action=vehicleFlagsHealth` returns version `2.1.0`.
- `dashboard/vehicle-flags-codeblock.html` → replace the Vehicle Flags block on **ops.bigreddelivery.com** (`/fleet/vehicle-flags`), first copying in the live `VF_URL` / `VF_KEY` (the file has `PASTE_..._HERE` placeholders). Squarespace `/operations-center` is the inactive backup.
- Deploy the Apps Script first: the v2.1 page sends In Review saves with no date, which the v2.0.0 script would refuse.
- Preview: `/workspace/fleet-discord-flags/dashboard-preview-v2.1.png` (UI-test render, clock pinned to 12/12/2026 10:00 AM ET).

### Tests
- `cd code/worker && npm test` → **50 pass, 0 fail** (adds a v2.1 test: In Review with no name/date, empty save records nothing, In Progress needs both name and Fix ETA, back to In Review clears the date and keeps the last handler, old Review by ignored, health version).
- `cd code/dashboard && node test/ui-test.js` → **35 pass, 0 fail** (automatic Review due, no date field or required name on In Review, no "date needed" pill, switching status shows/hides Fix ETA and the name requirement, validation per status, nameless In Review note appends, append-only history, button contrast under hostile theme CSS).
