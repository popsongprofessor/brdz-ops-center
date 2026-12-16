# HANDOFF for Puddleglum: Offer Forecast update (rolling weeks, 15-offer cap, SmartRecruiters/Indeed links, max-of-three routes)

Prepared 12/10/2026, ~10:40 PM ET; revised ~11:30 PM ET for Clifford's 12/10 decisions (see section 9). **Nothing is deployed.** Nothing was saved to Squarespace, the Apps Script was not redeployed, and the live box scripts and routines are unchanged.
Everything is staged in `/workspace/brdz-offer-cortex/next/`. These files contain keys, the same as the live block does, so do not paste file contents into chat.

**Who does what**
- **Puddleglum:** the Squarespace main code block, and the Apps Script `CortexPull.gs` new version.
- **Aravis:** the box scripts (`box/*`) and the two routine prompts (`routines/*`). Aravis installs these in coordination with Puddleglum's steps. Puddleglum does not touch them.

## 1. What each change does
1. **Rolling weeks.** The table runs from **this** Sunday–Saturday week through the last week that has routes.
   - A finished week drops off on Sunday. Old weeks stay in the shared copy; they are only hidden. A missing Sunday inside the window is shown as an empty row, so "4 weeks out" stays 4 rows down.
   - The box pull now scans up to 20 weeks and keeps only the weeks Cortex has published (target or scheduled > 0). Tonight Cortex has W10 (3/7/27) for both stations, so the next pull would show 14 weeks, W50–W10.
   - Week labels roll over correctly (W52 → W53 → W1).
2. **15-offer cap, per week per station.** Only the *suggestion* is capped (`MAX_OFFERS_PER_WEEK = 15` at the top of the block). A number typed into the row is not capped.
   - When the cap binds, the cell shows "capped · needs N" and a note appears above the table. The uncovered shortfall still shows in After offers.
   - On today's data, DII5 W50 would need 57 and DII5 W4 would need 24. Both already have 15 typed in.
3. **SmartRecruiters and Indeed buttons** next to Refresh. Until their URLs are filled in, each button is greyed out and its tooltip says "link not set yet".
4. **Routes = the highest of Flex-up Route Target, Route Target (Okami) and Scheduled routes.** This replaces the old "Route Target + Flex Up" rule.
   - 0, blank or "-" counts as absent. A week is flagged only when flex-up is strictly the highest.
   - Cortex's "Flex-up Route Target" row shows "-" in its Total column, which is why the Thursday pull logged "flex-up row of 0 added". The new reader sums the 7 day cells instead.
   - Result on tonight's read: DII5 W51 becomes **681** (live now: 668) and DII5 W52 becomes **440** (live now: 437). DII4 has no flex-up row, so it doesn't change.
   - The page marks flagged weeks with a "flex-up" badge. The badge needs the CortexPull.gs change; without it, the page still works and just shows no badges.
5. **Fix for the Thursday "HTML instead of JSON" issue.** The stored-weeks read now retries 3 times and reports plainly what came back. If the 2x safety check is skipped, that now shows under Refresh; before, it only went to the routine log.
   - The URL and key were checked and are correct. The read returned JSON on every try tonight, so this was most likely a passing Google error page.

Also corrected in the block's "How the math works" text: it said trainees × 80%, and now says 85% DII5 / 80% DII4. The math itself did not change.

6. **Clifford's 12/10 decisions (applied ~11:30 PM ET):**
   - The manual **Flex-up** column stays, with its logic unchanged. It is Clifford's own manual extra flex-up, separate from Cortex's Flex-up Route Target. The column header now has the tooltip "Your manual extra flex-up: routes added on top of the Routes column for this week", and "How the math works" says the same.
   - The **"Reset this station to the Staffing Projections sheet"** button is removed, along with its click handler. `seed()` stays, because the initial load and the default fill still use it. The per-row "reset" link under a typed offer number is a different control and stays.
   - The **Chrome backup add-on (BRDZ Cortex Sync)** is removed. The block's two message listeners for it (`brdz-` + `ext` hello/progress/saved, and the routes hand-off plus its `brdz-` + `page` ready message) and the unused `ext` variable are gone, and the header comment no longer mentions it. Its folder on the box (`cortex-sync-*` under `/workspace/brdz-ops-center-notes/`) was moved into `/workspace/brdz-ops-center-notes/archive-retired-2026-12-10/`. It is not installed in the box Chrome.
   - The smaller fixes stay as they were.

## 2. Files, and what each replaces
| NEXT file | Replaces | Owner |
|---|---|---|
| `block/offer-forecast-block.NEXT.html` (56615 bytes) | The **whole main code block** on `/operations-center` (`#brdz-dash`, which holds Home, departments and Offer Forecast). The base is `block/offer-forecast-block.READY-TO-PASTE.html`. | Puddleglum |
| `block/offer-forecast-block.NEXT.diff` | Review diff against READY-TO-PASTE (284 lines) | review |
| `apps-script/CortexPull.NEXT.gs.txt` (10,042 bytes) | `CortexPull.gs` in the BRDZ Robot Apps Script "BRDZ Robot Tools". Base: `/workspace/brdz-robot-script/paste/CortexPull.gs.txt`. | Puddleglum |
| `apps-script/CortexPull.NEXT.diff` | Review diff | review |
| `box/pull-cdp.NEXT.js` | `/workspace/brdz-offer-cortex/box/pull-cdp.js` (rename) | **Aravis** |
| `box/push-routes.NEXT.js` | `box/push-routes.js` | **Aravis** |
| `box/cortex-console-fallback.NEXT.js` | `box/cortex-console-fallback.js` (manual console fallback only) | **Aravis** |
| `routines/scheduled-pull-prompt.NEXT.txt`, `routines/on-demand-pull-prompt.NEXT.txt` | The saved prompts of the scheduled and on-demand Cortex pull routines (only the rule wording and the expected "13 of 13" text change) | **Aravis** |
| `test/run-tests.NEXT.js` + `test/fixture-shared-2026-12-10.json` | Tests (32 checks). Run: `cd /workspace/brdz-offer-cortex/next && node test/run-tests.NEXT.js` | none |

`box/run-pull.sh` and `box/cdp-lite.js` don't change. `next/box/cdp-lite.js` is only an unchanged copy so the NEXT reader can run from `next/`.

### Confirm the base matches the live block (Puddleglum)
Before replacing the main block, copy the live main code block and check it against the base:
```
wc -c   <live copy>   # expect 52347
sha256sum <live copy> # expect 852e4cc11c47911c70727f5bf5b255eb768dacf573a35a0114f9ebc9aa748eba
diff <live copy> /workspace/brdz-offer-cortex/block/offer-forecast-block.READY-TO-PASTE.html   # expect no output
```
READY-TO-PASTE is byte-identical to the 12/8 backup of the live main block (`/workspace/brdz-ops-center-notes/live-backup-2026-12-08/block-01-main-dashboard-brdz-dash.html`).
If the live block differs, stop. Re-apply `block/offer-forecast-block.NEXT.diff` on top of the current live block instead of pasting NEXT wholesale, and tell Aravis.
If another tool's change is going into the same main block in the same combined update, combine them before saving, and check the result.

For CortexPull.gs, the base is `/workspace/brdz-robot-script/paste/CortexPull.gs.txt`: 9,177 bytes, sha256 `ec812b21285fe973dfc193e422af24312571ee5c952207a24da3f84c15f27564`. Check that the project's `CortexPull.gs` matches it first. If it doesn't, stop and tell Aravis.

## 3. Apps Script change (Puddleglum)
- Replace `CortexPull.gs` with the contents of `apps-script/CortexPull.NEXT.gs.txt`. Round 3: also add/replace `VanTool.gs` in the same project (section 10); nothing else changes.
- Deploy a **new version on the same deployment**, so the `/exec` URL stays the same (`AKfycbwv…CGF1j9G/exec`). Don't create a new deployment.
- What it changes:
  - The pull status now also returns `lastWeek` and `flexWeeks`, taken from the box report.
  - Two headers on the "Cortex Routes" snapshot tab are renamed, to "Flex-up Route Target" and "Routes written (highest of Flex-up Route Target, Route Target, Scheduled)".
- It is backward compatible. An old box report without `lastWeek` just stores empty values, and the old page ignores the new fields.

## 4. Deploy order and safety
Recommended order:
1. Apps Script `CortexPull.gs` new version (same URL).
2. Box scripts, plus the routine prompts (Aravis).
3. Squarespace main block (Puddleglum).

**Any order is functionally safe.** I checked each combination offline against today's real shared data (`test/fixture-shared-2026-12-10.json`):

| Page block | Box pull | Result |
|---|---|---|
| old (live) | old (live) | Today. |
| old (live) | **new** | **Doesn't break.** The old block lists every week in the shared copy, so W10 (3/7/27) shows up as a 14th row with the right label. DII4: no earlier row changes. DII5: the W7 (2/7/27) suggestion goes from 0 to 10, because offers look 4 weeks ahead and W10 is exactly 4 weeks after W7. The old pull still uses the old target + flex rule, but flex reads as 0 there, so DII5 W51/W52 stay 668/437 until the new pull runs. |
| **new** | old (live) | **Works.** Rolling window: the block shows the weeks that have routes, from this week on. Finished weeks drop off. W10 appears only once some pull writes it, and the old pull never writes W10. Routes stay on the old rule until the new pull is installed. No flex-up badges, because the old pull sends no flags. |
| **new** | **new** | Full behaviour. DII5 W51/W52 become 681/440. |

Between steps, the Cortex status line may say "DII5 FLAG … flex-up …" either way; that is only text.

**One caution for the old block, not caused by this update:** the old block shows past weeks. From Sunday 12/13 it would keep showing W50, and offers typed into W50 would keep counting toward supply. This is existing behaviour, and the new block fixes it by hiding finished weeks.

**Data web app (unchecked):** its source isn't on the box. It isn't known whether it stores a new week key (2027-03-07) when routes are written. If it drops the key, the box read-back check will report "partial" and name the week, and the page won't show W10. Watch the first real pull after the box install.

## 5. Job-site links (filled in 12/10)
In `block/offer-forecast-block.NEXT.html`, lines 250-251 under "EASY SETTINGS", SMARTRECRUITERS_URL = https://www.smartrecruiters.com/app/jobs/all and INDEED_URL = https://employers.indeed.com/home. Clifford sent these on 12/10, and they're already in the file, so there's nothing to fill in.

## 6. Test steps
1. `cd /workspace/brdz-offer-cortex/next && node test/run-tests.NEXT.js` gives "32 passed". It covers rolling weeks, year rollover, the cap, max-of-three, flex-up 0 = absent, and no regression against the live block on today's data, plus: the reset button is gone, no staged NEXT file refers to the removed Chrome backup add-on, the manual Flex-up column is kept, and the job-site links are filled.
2. After Aravis installs the box scripts, Aravis runs `/workspace/brdz-offer-cortex/box/run-pull.sh --dry-run`. Expect:
   - `DII5 (14 published of 20 scanned) … 12-13 659/668+flex681  12-20 425/437+flex440 … 03-07 365/-`
   - `done: DII4 14 weeks to 03/07, DII5 14 weeks to 03/07 · 2 notes`
   - FLAG lines for DII5 12/13 and 12/20 saying "Flex-up Route Target … is the highest"
   - The dry run writes nothing.
3. After the first real pull, check the Ops Center Data sheet, Data!A1, for `2027-03-07` under both stations, and check DII5 `2026-12-13` = 681 and `2026-12-20` = 440.
4. On the page (Planning › Offer Forecast), for each station:
   - The table starts at this week and ends at the last published week. The card subtitle says "showing N weeks, W50–W10".
   - The cap note appears where a suggestion was above 15.
   - SmartRecruiters and Indeed appear next to Refresh: greyed out if empty, opening in a new tab if set.
   - DII5 W51 and W52 carry a "flex-up" badge under the Routes source (after the Apps Script and box steps).
   - Refresh still pulls the Onboarding Checklist numbers and the Cortex routes, and the status line updates.
   - The station toggle, Home and department tiles are unchanged.
5. On Sunday 12/13 or later, W50 no longer shows.

## 7. sha256
| File | sha256 |
|---|---|
| block/offer-forecast-block.NEXT.html | f58c704b838018f4d0cb3d94807d05cf097ae71934110fee08b691a6822d1004 |
| block/offer-forecast-block.NEXT.diff | 665754eb4d95dd2a19c93132cd09cafc3ff4f2db299e8f22607f48e350ddfdd1 |
| apps-script/CortexPull.NEXT.gs.txt | 705e864862784a0696855b6d4a74bfe6be361a84da494b52f5cf718bc7d91d0e |
| apps-script/CortexPull.NEXT.diff | 10ff9276a5d6e7676e3993bf89e62b91fb50cd19411aee1ef22715ef1e942063 |
| box/pull-cdp.NEXT.js | ea4f7b0dc2632149a7998bb283aeea73ab4fe7bb9c72374abdd852e71eb15dfb |
| box/pull-cdp.NEXT.diff | 4db29c9ff60e6d29e4f95673a2883892935480dc3d0d8782d3790123d8c3f7b0 |
| box/push-routes.NEXT.js | 4f11b6f493ccb6ae85f3e6ff62eb297bffb2e6a60fa2475bd32fe843ad66f254 |
| box/push-routes.NEXT.diff | 56ad4bd34f601f3f9d7690b3d83253b83cbcb8bb1af5c3e5cf849c6327003544 |
| box/cortex-console-fallback.NEXT.js | 59700f90b566b7217bbf7e6a60256d43aee5133c4930ba4728b4fb4fe812bf91 |
| box/cortex-console-fallback.NEXT.diff | a73c1d28cb16cbd6e4f5ac8f0bf8a6dcf25a3066bf75e2f21d902a0e86745e02 |
| routines/scheduled-pull-prompt.NEXT.txt | 30850632de164d9eb338a13e3c1744341e7ed53f9ea7664de91c37676272c7a5 |
| routines/on-demand-pull-prompt.NEXT.txt | 7854e286f99f0b6b82327fab7fe63a35b2e3e5eb70a673f4fbde801d73d900b9 |
| test/run-tests.NEXT.js | 9725d3fb6e609a0973158386a05ca2b83066d121dc85320ab2ad12f1d9ba0d53 |
| BASE block/offer-forecast-block.READY-TO-PASTE.html | 852e4cc11c47911c70727f5bf5b255eb768dacf573a35a0114f9ebc9aa748eba |
| BASE paste/CortexPull.gs.txt | ec812b21285fe973dfc193e422af24312571ee5c952207a24da3f84c15f27564 |

## 8. For Clifford to revisit (not part of this update)
- **Whole-station save:** each save sends the whole station from that browser, so a stale open page could write old routes back over newer Cortex numbers. Clifford said on 12/10 he isn't worried about this.

Decided by Clifford on 12/10: the manual Flex-up column stays (it is his own number, not Amazon's flex-up, so it doesn't double count). The Reset button and the Chrome backup add-on are removed (see section 9).

## 9. Removals and changes from Clifford's 12/10 decisions (~11:30 PM ET)
- **Reset button:** removed from `block/offer-forecast-block.NEXT.html`: the button in "Import routes" and its click handler. Nothing in `CortexPull.NEXT.gs.txt` or the other staged Apps Script existed only for the reset.
- **Chrome backup add-on (BRDZ Cortex Sync, v0.7.1):** this was the unpacked Chrome add-on that read Cortex in the user's own browser ("Pull 12 weeks x 2 stations", with an optional weekly auto-run) and sent routes to the Offer Forecast using the old rule (higher of Route Target vs Scheduled). It was replaced by the box pull. Removed from the NEXT block: both message listeners for its `brdz-` + `ext` messages, its `brdz-` + `page` ready message and the unused `ext` variable, plus the header-comment mention. Comment-only mentions were reworded in `apps-script/CortexPull.NEXT.gs.txt` (line 7) and `box/push-routes.NEXT.js` (line 10); the code there is unchanged. The add-on folder (the `cortex-sync-*` folder) moved from `/workspace/brdz-ops-center-notes/` to `/workspace/brdz-ops-center-notes/archive-retired-2026-12-10/`. It is not installed in any box Chrome profile. The routine prompts don't mention it, so no routine text changes are needed. `cortex-console-fallback.NEXT.js` and `pull-cdp.NEXT.js` are the real pull path and are unchanged.
- **Manual Flex-up column:** kept, logic unchanged; tooltip and help text now say it is the manual extra flex-up added on top of Routes.
- A copy of the staged files from before these edits is in `next/pre-decisions-2026-12-10/`.

<!--ROUND3-START-->
## 10. Round 3 (12/10): the same pull now also feeds Van Planning
- **What is new in the pull:** `pull-cdp.NEXT.js` also returns the busiest-day number of each of the three rows (`peakTarget`, `peakScheduled`, `peakFlexUp`); `push-routes.NEXT.js` turns them into one `peak` per week (highest of the three, with guards) and sends it in the existing `cortexPullReport`. The Offer Forecast write is unchanged: weekly totals, same numbers.
- **Round 4 (12/11): the pull also reads Amazon's Fleet dashboard** (read-only, same Chrome; `pull-cdp.NEXT.js` writes `out/fleet-vehicles.json` or `out/fleet-error.json`, `push-routes.NEXT.js` sends the vans in the same report, never making the pull partial). `CortexPull.gs` passes them to `VanTool.gs`, which rewrites the Van List and Fleet Counts tabs. A failed fleet read only adds a note. Details: `/workspace/brdz-van-tool/HANDOFF.md` section 3 and `/workspace/brdz-planning-notes/cortex/fleet-dashboard-probe.md`.
- **`CortexPull.gs` (section 3) must now be pasted together with the new `VanTool.gs`.** After the snapshot tab it rewrites the **Route Commitments** tab (rolling weeks, both stations, peak-day routes, keeps typed Authorized/Allowance/Supplemental) and then records finished weeks into **Van History** (`vtHistoryCapture_()`, locked rows, never duplicates). If `VanTool.gs` is missing the pull still works and just skips this.
- **Routines: no text change.** Both prompts only run `run-pull.sh`, which runs the two scripts above. Status text shown on the pages can now include `commitmentsNote` and `historyNote`.
- **Peak-day numbers checked live 12/10** (read-only run of the staged pull): DII5 W50 97, W51 103, W52 94; DII4 43, 40, 33. If the Route Commitments tab ever shows weekly totals (650+), stop and tell Clifford. `box/cortex-console-fallback.NEXT.js` has no peak fields, so a by-hand pull leaves Route Commitments unchanged.
- **Round 5 (12/14): the pull also reads the two finished weeks** (Cortex weekly-summary per day + Fleet dashboard afs-summary EFR; read-only; `out/past-weeks.json` / `out/past-error.json`; `--no-past` skips; never changes the exit code). `push-routes.NEXT.js` sends them as `past`; `CortexPull.NEXT.gs.txt` calls `vtPastCapture_()` which writes the new Week Actuals tab (see the Van Planning HANDOFF section 5b). `pastNote` is added to the status. Tests: 5 new pull/push checks.
- Full Van Planning handoff: `/workspace/brdz-van-tool/HANDOFF.md`.
<!--ROUND3-END-->

<!--CARDS1212-START-->
## 11. Clifford's 12/12 Offer Forecast changes (staged 12/12, ~9:30 PM ET). Nothing deployed.
Nothing was saved to Squarespace, no Apps Script was redeployed, and the box scripts are unchanged. A copy of the staged files from before these edits is in `next/pre-cards-2026-12-12/` (block sha256 f58c704b…2d1004, the version published on 12/11).

**Changes in `block/offer-forecast-block.NEXT.html`**
1. **"Biggest shortfall ahead" → "Offers projected".** Value = the sum of the **Offers to make** column over every week shown for the active station. Each week counts the typed number if one was entered, otherwise the suggestion, which is capped at 15 per week. Sub-line: "offers across N forecast weeks, W50–W9", plus "includes your typed numbers in K weeks" when any week has a typed number. Hover text explains it.
   - Fixture (12/10 shared copy, today Sat 12/12, still W50): **DII5 68** (15+10+0+3+15+0+1+15+9; 4 weeks typed: W50 15, W1 15, W2 0, W4 15). **DII4 34** (8+2+11+7+6).
   - Because capped suggestions count as 15, this is the number of offers the table plans, not the uncapped need. The uncapped need is higher where the cap note shows (DII5 W50 needs 57, W4 needs 24).
2. **"Actual FTE this week" → "Weeks solved (after offers)".** The After offers column is `r.final` = supply + offers landed − FTE needed, and a week is green when `final >= 0`. Value = weeks with routes and `final >= 0`, divided by weeks with routes, shown as a percentage. Sub-line: "X of Y weeks at 0 or above after offers". All weeks in the table count, including the last 4 marked "no routes 4 wks out".
   - Fixture: **DII5 54%, 7 of 13** (negative: W50, W52, W53, W1, W6, W8). **DII4 77%, 10 of 13** (negative: W50, W51, W52).
3. **Blank space under the page.** Measured in a local copy of the Squarespace page (12/11 snapshot) at 1440 px wide, DII5. Before, about 130 px sat below "How the math works":
   - the last panel's 20 px margin
   - the offers view's 28 px bottom padding
   - `#brdz-dash` 48 px bottom padding
   - a 34 px empty Squarespace text block (block …1118) after the last tool block, which showed as a red strip
   
   Other tool blocks collapse to 0 height. Changes, applied only while the Offer Forecast view is showing:
   - `#brdz-dash` bottom padding 48 → 12 px
   - offers view bottom padding 28 → 12 px
   - last panel margin 0
   - the empty text block is hidden
   
   Removing Import routes also takes out about 80 px. The page is now about 187 px shorter, and about 24 px remains below the last panel. Home and department views are unchanged. On `big-red-operations-center.pages.dev`, the wrapper already sets `#brdz-dash` bottom padding to 0. There the offers view padding and the last panel margin are the block's own share.
4. **"Import routes" removed:**
   - the `<details>` panel (hint, textarea `.js-paste`, Import button `.js-import`)
   - its click handler
   - `mergeRoutes()`, which only that handler called
   - `toast()` and the `.bd-toast` CSS, which only Import used
   
   The "No route numbers…" note now ends "or type them into the Routes column." Refresh, the SmartRecruiters/Indeed links, the manual Flex-up column and the per-row offers reset are unchanged.

**Tests:** `node test/run-tests.NEXT.js` gives **51 passed** (43 before + 8 new 12/12 checks). In a headless Chrome render of the staged block with the fixture, DII5 showed "Offers projected 68" and "Weeks solved (after offers) 54% · 7 of 13", and DII4 showed 34 and 77% · 10 of 13. There were no page errors, and both job-site links were filled.

**Deploy (Puddleglum):** replace the whole main code block on Squarespace `/operations-center` with `block/offer-forecast-block.NEXT.html`. If the live block is not the 12/11 published NEXT (sha f58c704b…), apply only the 12/12 part of `block/offer-forecast-block.NEXT.diff` instead. No Apps Script or box change is needed. Then copy the same block into the pages.dev `/tools/offers.html` build for parity. Check both stations' cards, that Import routes is gone, and the bottom of the page.

| File | Bytes | sha256 |
|---|---|---|
| block/offer-forecast-block.NEXT.html | 56011 | 0daa6f6c353e156052e58448f08c2eed67438297fc96f3e1e9bbaef28fe12008 |
| block/offer-forecast-block.NEXT.diff | 29131 | 9ebc7aa4c8cff457e42726b38b80d62f5ebec1bf0fc7c8ff4bcd900e99020b8e |
| test/run-tests.NEXT.js | 28829 | 83fa678f504a0eea5273d569680d380e2dfcaa3c546921d5b76a203dfd922821 |
<!--CARDS1212-END-->

- **12/15 hang fix:** `box/cdp-lite.js` and `pull-cdp.js` now time out unanswered CDP calls and each step, so a pull cannot hang (see Van Planning HANDOFF section 11). Live and NEXT copies are identical.
