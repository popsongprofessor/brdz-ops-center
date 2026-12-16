# Combined Ops Center deploy: runbook (prepared 12/11/2026, ~1:00 AM ET)

Clifford approved the full update at 12:41 AM ET on 12/11/2026. A browser agent does every click, one phase per session.
Working folder (all paths below are relative to it unless absolute): `/workspace/brdz-ops-center-notes/combined-2026-12-11/`

## Ground rules (every phase)
- **Never press or call "Send to Asana".** Never send a message to anyone. Never type, screenshot or log a key, PIN or secret.
  Files that contain keys: `phase4-*` none, `phase5-block1/2/3-*`, `phase7-*`, `secrets/*`, plus the existing `phase1/2/3` blocks carry sheet ids only.
- Move a file into the browser with `xclip -selection clipboard < <file>` on the box, click into the editor, Ctrl+A, Ctrl+V. Clear the clipboard after any key (`printf '' | xclip -selection clipboard`).
- Squarespace Code Blocks: **HTML mode on, "Display Source Code" off.** Edit only the block named in the phase. Save the page after each phase.
- If any check fails: stop, roll back only that phase (rollback file listed), and report the exact text you saw.
- Before replacing a block, **copy the block's current text** from the Code Block editor into `pre-<phase>-blockN-live.html` in this folder (box, `xclip -o -selection clipboard > file`). If that copy's `<script>` differs from the rollback file named, stop and report.

## Where things live (verified on the box 12/11)
| Thing | Value |
|---|---|
| Squarespace editor | https://pufferfish-tarpon-bz5c.squarespace.com/config/pages → **BIG RED OPERATIONS CENTER** (under Not Linked) → Edit. Sign-in goes through Clifford / the secure in-chat form. |
| Live page | https://bigreddelivery.com/operations-center (page password; `ops.bigreddelivery.com` forwards here) |
| Robot web app ("BRDZ Robot Tools", account **brdzstummec@gmail.com**) | exec `https://script.google.com/macros/s/AKfycbwvtykONXQb6rhHOQiEoTokniKDVl1o2RYVh_r53eMC-XjnaORtNp9NlieV-CGF1j9G/exec`. Used by blocks 1 (Cortex refresh), 2, 3, and the new Fleet blocks. Live ping 12/11 00:50: version `2026-12-08-cortex`, `driversAsanaTasks` → "Unknown action" ⇒ **v4 Code.gs is NOT deployed**. Script ID is not recorded anywhere on the box: open https://script.google.com/home as brdzstummec, open "BRDZ Robot Tools", and write the ID from the URL (`/home/projects/<id>/edit`) into `FACTS.md`. |
| Ops Center Data web app (owner clifford.stumme@gmail.com) | exec `…/AKfycbwhiI…wa98ts2B/exec` = `SHARED_URL` in block 1. Source not on the box. **Not changed by this deploy.** |
| HR web app "BRDZ HR Tools" (brdzstummec) | https://script.google.com/home/projects/1NCteJPiJdZD3YntrET0DpRdVhbBmBno_dc4bOLr2Cvl4-B_ep-En5QDh/edit; exec `…AKfycbzjoL…KDLoxwxQ/exec` reports **1.3.0 live** (checked 12/11 00:52). No HR backend step needed. |
| Data sheet | BRDZ Ops Center Data `1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY` (tabs today: Sheet1, Cortex Routes, Cortex Pull Log, Driver Tool, Log, Weekly Routes, Data) |
| Discord Worker | `/workspace/brdz-discord-flags` (v1.1.0 live, version 22611b33…), Cloudflare account d8b26a15…, wrangler OAuth at `/home/box/.config/.wrangler/config/default.toml` |

## Current page (confirmed from the 12:43 AM snapshot; script bodies compared byte-for-byte)
| # | Block | Squarespace block id | Live script matches |
|---|---|---|---|
| 1 | main dashboard / Offer Forecast | block-yui_3_17_2_1_1796587623882_2007 | 12/8 backup = READY-TO-PASTE base (sha 852e4cc1…) ✔ |
| 2 | Driver Performance | …1796704961548_3227 | 12/8 backup = `brdz-robot-script/blocks/drivers-block.html` ✔ |
| 3 | Van Planning | …1796704961548_3538 | `brdz-robot-script/blocks/vans-block.html` (DII5 PCS) ✔ |
| 4 | Morning Count | …1796619867782_1999 | 12/8 backup ✔ |
| 5 | DVIC | …1796623238210_2295 | 12/8 backup ✔ |
| 6 | Late RTS | …1796623863581_2618 | 12/8 backup = `ops-center-build/late-rts/late-rts-codeblock.final-2026-12-07b.html` = page.diff base ✔ |
| 7 | EDV map | …1796624115771_2885 | 12/8 backup ✔ |
| 8 | HR tools v1.2.0 | …1796711134361_3803 | `brdz-hr-tools/codeblock/hr-codeblock.html` (v1.2.0) ✔ |
| 9 | Onboarding | …1796712926467_4072 | `brdz-onboarding-tool/codeblock/onboarding-codeblock.html` ✔ |

**Final page order after this runbook:** 1 main · 2 Driver Performance · 3 Van Planning · 4 Morning Count · 5 DVIC · 6 Late RTS · 7 EDV map · **8 Van Affinity (new)** · 9 HR v1.3.0 · 10 Onboarding · **11 Vehicle Flags (new)** · **12 PAVE Damage (new)**.
Phases below name blocks by their **current** name, not number, so the numbering shift doesn't matter.

---

## Phase 1: Van Affinity (new block). Wanted before 9:00 AM ET 12/11. No backend.
- Open: Squarespace editor → BIG RED OPERATIONS CENTER → Edit.
- **Insert a new Code Block directly after the EDV map block** (current block 7), before HR. Paste `phase1-van-affinity-codeblock.html` (sha 8eba4bc5…, 693 lines; source `/workspace/van-affinity-design/site/van-affinity-codeblock.html`). Save.
- Deployment: none. Functions: none. Sheet "BRDZ Van Affinity Data" is link-shared (anonymous gviz 200, checked 12/11 00:55); its tabs Fleet/VanHistory/Status exist but are **empty until tonight's backfill and the 7:45 AM Fleet write**, so empty history / no Fleet rows is expected right now.
- Checks (live page, hard refresh):
  1. `#/dispatch`: a **Van Affinity** tile next to Morning Count; no prompt beyond the page password.
  2. Open it, press **Submit**: one row per CX route (no TX) with a van menu, runs and a reason (may be thin until the Fleet tab fills).
  3. DII4/DII5 toggle switches the list.
  4. Pick for row A the van row B holds → row B goes blank and red, banner "<B> is now blank: <van> was given to <A>".
  5. Submit again: overrides stay; reload: they stay; **Reset overrides** clears them.
  6. Console: no red errors. Morning Count, DVIC, Late RTS, EDV map tiles still open.
- Rollback: delete the new block.

## Phase 2: Late RTS (replace block 6). Wanted before 12:15 PM ET 12/11. No backend.
- Open: same editor. Copy the **Late RTS** block's current text to `pre-phase2-block6-live.html` (expect it to match `rollback/block6-late-rts.html`).
- **Replace the whole Late RTS block** with `phase2-late-rts-codeblock.html` (sha 81c38e49…, 761 lines). Save.
- Checks (Lucy's three live checks + basics):
  1. Late RTS opens from `#/dispatch`; intro has the box "How projections work: before 3:00 PM station time …"; footer says "Updates every 30 minutes".
  2. **Colours and legend:** legend bar green → lime, hard jump at 50% to pale yellow → yellow → red → black; labels "90+ min spare" · "At limit · then yellow" · "30 over yellow · 60 red · 90+ black". No green on any over-limit route.
  3. **Swap switch:** "Show recommended swaps" appears on Pre-loadout only when tomorrow's pre-loadout row exists (may be hidden now; that's a pass if no `paceSwaps` yet).
  4. **Refresh:** On the road view only. Before 12:15 PM ET it must refuse (outside hours). **Do not press it outside a test window Lucy agrees to.** Once on-road (≥12:15 PM ET) one press → exactly one new row in the "BRDZ Late RTS Requests" sheet (`1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk`) and "Refresh requested at h:mm ET". This posts to Lucy's own Requests Form (no person is messaged).
  5. Console: no red errors.
- After install (box): `cp /workspace/lrts-audit/site/late-rts-codeblock.2026-12-11.html /workspace/ops-center-build/late-rts/late-rts-codeblock.html` (first `cp` the old one to `late-rts-codeblock.pre-2026-12-11.html`). Note: that ops-center-build file was the **12/7 first install** (= `rollback-live-2026-12-07.html`), not what was live.
- Rollback: paste `rollback/block6-late-rts.html`.

## Phase 3: HR tools v1.3.0 (replace block 8). Backend already live (1.3.0).
- Copy the **HR** block's current text to `pre-phase3-block8-live.html` (expect `rollback/block8-hr-v1.2.0.html`).
- **Replace the whole HR block** with `phase3-hr-codeblock-v1.3.0.html` (sha 2261ad8b…). Do **not** apply `/workspace/brdz-discord-flags/codeblock-patch-solvable.md` (already inside). Save.
- Checks: `#/hr` shows **4 tiles** incl. **Termination Rationale** (`#/hr/termination`, asks for the HR PIN; don't enter the PIN unless Clifford/Emeth provide a test session). Shift Swaps still opens without a PIN. Discord Flags (behind PIN) shows the Solvable/Solved/Why-not badges on flags that have them. Console clean. Then Emeth runs the end-to-end test.
- Rollback: paste `rollback/block8-hr-v1.2.0.html`.

## Phase 4: BRDZ Robot Tools Apps Script: Driver round 3 + Van Planning + CortexPull (one new version)
Account **brdzstummec@gmail.com**. Open https://script.google.com/home → **BRDZ Robot Tools** (record the script ID). Do steps in order.
1. **Backup**: copy the current text of `Code.gs`, `DriverTool.gs`, `VanTool.gs`, `CortexPull.gs` into `pre-phase4-<file>.txt` on the box.
   Base check: `CortexPull.gs` must be **111 lines** and match `rollback/CortexPull.gs.txt` (9,177 bytes, sha ec812b21…); `Code.gs` 127 lines with `RS_VERSION = '2026-12-08-cortex'` and no `driversAsanaTasks`. If CortexPull differs, **stop and tell Aravis**.
2. Paste (select all → paste → save each):
   - `Code.gs` ← `phase4-Code.gs.txt` (133 lines). This is Aravis's `Code.NEXT.gs` (needed: v4 isn't live) **plus 5 guarded hook lines** for Vehicle Flags / PAVE (`Code.COMBINED.diff`); the hooks do nothing until phase 6 adds those files.
   - `DriverTool.gs` ← `phase4-DriverTool.gs.txt` (1,124 lines, `DT_VERSION = '2026-12-10-round3'`).
   - `VanTool.gs` ← `phase4-VanTool.gs.txt` (334 lines).
   - `CortexPull.gs` ← `phase4-CortexPull.gs.txt` (175 lines).
   - Do not touch `appsscript.json` (no new scopes).
3. Project Settings → Script properties: confirm `API_KEY`, `ASANA_PAT`, `CORTEX_WEBHOOK_URL`, `CORTEX_WEBHOOK_SECRET` exist (HEADER/SCHEME are optional; defaults Authorization/Bearer). Don't open or copy values.
4. Run, in the editor, reading the Execution log:
   - `selfTest` → last line `selfTest OK`; driver dry-run about **55 on the list** (moves with data).
   - `vanToolSelfTest` → logs row counts, no error (approve permissions if asked: Sheets + external requests only).
   - `selfTestCortex` → `CORTEX_WEBHOOK_URL set · CORTEX_WEBHOOK_SECRET set`.
5. **Deploy → Manage deployments → pencil on the existing web-app deployment (URL ends `…-CGF1j9G/exec`) → Version: New version** → description `combined 12/11: driver round 3, van round 4, cortex pull` → Deploy. **Never "New deployment".**
6. Run **`driverToolHistoryBackfillRebuild`** once (NOT `driverToolHistoryBackfill`). Expect ~**241** backfill rows (W45–W48), written only to "Driver Tool History" (tab is created; it doesn't exist yet).
7. Box checks (Puddleglum runs; never prints the key):
   ```bash
   URL='https://script.google.com/macros/s/AKfycbwvtykONXQb6rhHOQiEoTokniKDVl1o2RYVh_r53eMC-XjnaORtNp9NlieV-CGF1j9G/exec'; KEY=$(cat /workspace/brdz-robot-script/.api-key)
   curl -sL "$URL?key=$KEY&action=drivers" | python3 -c "import sys,json;j=json.load(sys.stdin)['data'];print(j['version'],j['listed'],j['historyAvailable'],len(j['stationChanges']))"   # 2026-12-10-round3 {...} True 7
   curl -sL "$URL?key=$KEY&action=driversState" | python3 -c "import sys,json;print(len(json.load(sys.stdin)['data']['rows']))"   # >= 20
   curl -sL "$URL?key=$KEY&action=cortexPull" | head -c 300; echo   # JSON status, not HTML
   ```
8. Then tell **Aravis** the Apps Script is deployed so Aravis installs the box pull scripts (`pull-cdp`/`push-routes`). We don't install them.
- Rollback: paste the four `pre-phase4-*` files (or `rollback/*.gs.txt`), deploy a new version on the same deployment. Extra tabs can stay.

## Phase 5: Planning blocks (replace blocks 1, 2, 3). Needs phase 4.
Squarespace editor. For each block: copy current text → `pre-phase5-blockN-live.html`, replace whole block, save.
- **Main dashboard block (#brdz-dash)** ← `phase5-block1-offer-forecast.html` (sha f58c704b…). Base is confirmed live (sha 852e4cc1… script match), so paste wholesale. No other tool changes block 1 in this batch.
- **Driver Performance** ← `phase5-block2-driver-performance.html` (sha 03e3e117…).
- **Van Planning** ← `phase5-block3-van-planning.html` (sha 7a25c9d3…).
- Checks (hard refresh):
  - Home and the 5 department tiles unchanged; station toggle works; Dispatch/HR/Onboarding tiles still open.
  - Offer Forecast (`#/planning/offers`): starts at this week, subtitle "showing N weeks, W50–W…"; cap note where a suggestion > 15 ("capped · needs N"); **SmartRecruiters** and **Indeed** buttons next to Refresh, both active (URLs filled) and open in a new tab; no "Reset to Staffing Projections" button; manual Flex-up column present. Flex-up badges on DII5 W51/W52 appear only after Aravis's box scripts run.
  - Driver Performance (`#/planning/drivers`): the only list button is **↻ Populate** with the "Never removes anyone…" helper text; rows have **Remove** and **Close**; trend arrows; "S&Q nn.n%" for drivers without 9mo; due colours red/yellow. The **20 saved rows are still there**. Press Populate once: new drivers added, non-qualifying ones grey, nobody disappears; press again: no change. **Do not press Send to Asana.** Don't Close/Remove real rows (or Undo/Reopen immediately).
  - Van Planning (`#/planning/vans`): header line says routes/fleet from the 12/7 snapshot until the first pull; "Fleet history: Tracking starts week of 12/13"; "Forecast P&L by week" with no "actual" rows; DII5 / DII4 / Both stations work; **Reload** does not start a pull. Only press **Refresh from Cortex** after Aravis's box scripts are installed (it triggers the box routine). Route Commitments, if it appears, must show peak-day numbers (~90–105 DII5, ~33–43 DII4); weekly totals (650+) ⇒ stop and tell Clifford.
- Rollback: `rollback/block1-main-dashboard.html`, `rollback/block2-driver-performance.html`, `rollback/block3-van-planning.html`.

## Phase 6: Fleet backend in BRDZ Robot Tools (Vehicle Flags + PAVE Damage), second new version
Decision taken for this runbook: both Fleet backends go into **BRDZ Robot Tools** (not the Clifford-owned Ops Center Data project Mr. Beaver named: its source isn't on the box, so hooks can't be placed safely). Robot Tools already edits BRDZ Ops Center Data; no name collisions (checked); VM smoke test passes (health, forbidden, missing flagId, robot routes unchanged).
1. In BRDZ Robot Tools add three script files (+ → Script; the editor adds .gs): `VehicleFlags` ← `phase6-VehicleFlags.gs.txt`; `PaveCore` ← `phase6-PaveCore.gs.txt`; `PaveDamage` ← `phase6-PaveDamage.gs.txt`. **Do not add** `VehicleFlagsStandalone.gs` / `PaveDamageStandalone.gs`. Save.
2. Script properties → add (values from box files, via xclip; never typed or shown):
   - `VEHICLE_FLAGS_KEY` ← `secrets/VEHICLE_FLAGS_KEY` (Worker append key)
   - `VEHICLE_FLAGS_DASH_KEY` ← `secrets/VEHICLE_FLAGS_DASH_KEY` (already filled in the phase 7 VF block)
   - `PAVE_DAMAGE_DASH_KEY` ← `secrets/PAVE_DAMAGE_DASH_KEY` (already filled in the phase 7 PAVE block)
   - Leave unset: `VEHICLE_FLAGS_PHOTO_FOLDER_ID`, `PAVE_IMPORT_FOLDER_ID` (they need Drive scopes; not in this deploy). Leave `PAVE_*` rule properties at defaults.
3. Run `vehicleFlagsSetup` (creates the **VehicleFlags** tab, writes no flag) and `paveDamageSetup` (creates **PaveSessions, PaveReports, PaveFleet, PaveTriage, PaveCosts, PaveImports**). No new permission prompt expected.
4. Deploy → Manage deployments → pencil on the same deployment → New version → `combined 12/11: vehicle flags + pave damage` → Deploy.
5. Box checks (no row written):
   - `curl -sL "$URL?action=vehicleFlagsHealth"` → `{"ok":true,"app":"BRDZ Vehicle Flags","version":"1.0.0"}`
   - `curl -sL "$URL?action=paveDamageHealth"` → `{"ok":true,"app":"BRDZ PAVE Damage",…}`
   - POST text/plain `{"action":"appendVehicleFlag","key":"wrong","flag":{}}` → `forbidden`; with `secrets/VEHICLE_FLAGS_KEY` and `flag:{}` → `missing flagId`; `{"action":"vehicleFlagsList","key":<dash key>}` → `{"ok":true,"flags":[]…}`.
   - `curl -sL "$URL?action=ping"` still `brdz-robot`; phase 4 driver checks still pass.
- Rollback: delete the three files, redeploy a new version (the guarded hooks in Code.gs then do nothing). Tabs can stay.

## Phase 7: Fleet blocks (two new blocks at the end). Needs phase 6.
- **Insert a new Code Block after the Onboarding block** (the last block): paste `phase7-vehicle-flags-codeblock.html` (VF_URL = robot exec, VF_KEY filled; router fix `h[1] === 'vehicle-flags'` is present at line 212 — don't edit it). Save.
- **Insert another new Code Block after it**: paste `phase7-pave-damage-codeblock.html` (PD_URL/PD_KEY filled). Skip PAVE HANDOFF step 8 (already in the VF block). Save.
- Checks: `#/fleet` shows **Vehicle Flags** and **PAVE Damage** tiles ("No tools here yet" hidden). `#/fleet/vehicle-flags` loads an empty list (no "isn't connected yet"), chips/filters work. `#/fleet/pave-damage` opens (not bounced to `#/fleet`), shows the meter/empty state and the "WTG groundings paused" note (default on for Q4 2026); no import yet (Clifford/Mr. Beaver do the first VehiclesData.xlsx + PAVE export import, entering their name in "Updated by"). Other departments still work. Console clean.
- Rollback: delete the two new blocks.

## Phase 8: Discord Developer Portal: rename the app (approved)
- Open https://discord.com/developers/applications (Clifford's Discord login) → app **Flag for HR** → General Information → Name → **BRDZ Flags** → Save Changes. Do not touch the Interactions Endpoint URL, Public Key, or reset the token.
- While there, note (not secret): the **Application ID**, and confirm the Interactions Endpoint URL reads `https://brdz-discord-flags.brdz-discord-flags.workers.dev/interactions`. Write both into `FACTS.md`.
- Check: the "Flag for HR" command still works (Emeth's next real flag lands in DiscordFlags). Rollback: rename back.

## Phase 9 (HOLD): Worker "Flag Vehicle Issue" + command registration
**Blocked:** `/workspace/fleet-discord-flags/code/worker.patch` was built on the pre-v1.1.0 Worker. Against the live v1.1.0 Worker (Solvable flow, deployed 12/10 ~11 PM) 4 of 8 `src/index.js` hunks and the `wrangler.toml` hunk fail, and copying `worker/` over would **remove the HR Solvable/Solved flow**. Mr. Beaver must rebase on `/workspace/brdz-discord-flags` as it is now. When a rebased version passes `npm test`, the box commands are (do not run before then):
```bash
cd /workspace/brdz-discord-flags && cp -a . ../brdz-discord-flags.pre-vehicle-$(date +%F)   # backup
# apply the rebased patch; set FLEET_WEBAPP_URL in wrangler.toml to the robot exec URL
npm install && npm test
npx wrangler secret put FLEET_SHARED_KEY < /workspace/brdz-ops-center-notes/combined-2026-12-11/secrets/VEHICLE_FLAGS_KEY
npx wrangler deploy                                  # uses wrangler OAuth in /home/box/.config/.wrangler/config/default.toml
DISCORD_APP_ID=<from FACTS.md> DISCORD_BOT_TOKEN="$(cat /workspace/brdz-discord-flags/.bot-token)" node scripts/register-command.mjs   # bulk PUT: must contain BOTH commands
```
Checks: GET `/` → 200; unsigned POST `/interactions` → 401; register → 200 with both "Flag for HR" and "Flag Vehicle Issue"; then Mr. Beaver's manual test plan (throwaway DM message, delete the test row after). Rollback: `npx wrangler rollback` to 22611b33…, re-register with the HR command only.

## Phase 10: Wrap-up (box)
- Late RTS copy-over (phase 2 note). Update `DEPLOYED.md`s: `/workspace/brdz-hr-tools/DEPLOYED.md` (1.3.0 block live), `/workspace/brdz-discord-flags/DEPLOYED.md` (app renamed), robot notes (new deployment version numbers, script ID).
- Tell: Aravis (Apps Script live → install box scripts; blocks live), Emeth (HR block live → run E2E), Lucy (Van Affinity + Late RTS live, results of checks), Mr. Beaver (backend + blocks live, Worker blocked pending rebase).
