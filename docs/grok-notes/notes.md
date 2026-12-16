# Big Red Operations Center — architecture & Offer Forecast notes
Written 2026-12-07 (ET) by the Aravis investigation run. Read-only investigation; nothing was modified anywhere.
(Secrets are intentionally NOT written into this file. The Apps Script key sits in source/*.html and the extension zip.)

## 1. Where it lives
- **Host: Squarespace** (site "Big Red Logistics", bigreddelivery.com). Page `/operations-center` ("BIG RED OPERATIONS CENTER"), unlinked, protected by
  the **Squarespace page password** (the "Big Red Logistics — Secure" lock screen; saved copy: source/squarespace-lockscreen-ops.html).
  `ops.bigreddelivery.com` is only a forwarding rule to that page. Site-wide and page-level code injection are empty.
- **Code: one Squarespace Code Block** on that page (HTML mode, scripts on): a single `<div id="brdz-dash">` with inline CSS + one IIFE. ~653 lines.
  No repo, no copy on Clifford's Mac, nothing on GitHub (Lucy checked public GitHub; GitHub isn't connected). The Squarespace editor is the only source of truth.
- **Backup of the block**: source/operations-center-codeblock.2026-12-06-BACKUP.html (taken 12/6 23:44 ET by Lucy). **STALE** — see §6.
- Lucy (Dispatch bot) has since added separate Code Blocks BELOW the original in the same section (Morning Count, DVIC, EDV map, Late RTS), each scoped and
  hooking into `#brdz-dash` read-only (reads `data-station`, listens to hash). Her files: /workspace/ops-center-build/{morning-count,dvic,edv-map,late-rts}/ and
  /workspace/lrts-*; install pattern in source/lucy-morning-count-INSTALL.md. Those tools add tiles to Dispatch (Planning was left untouched).
- Lucy edits Squarespace through a signed-in browser on Clifford's Mac (computer-use), pasting code into the Code Block editor.

## 2. App structure (original block)
- Hash router: `#/` home (5 department tiles: HR, Fleet, Onboarding, Dispatch, Planning) → `#/<dept>` tile grid → `#/planning/offers` = Offer Forecast.
- `DEPTS` object drives the tile pages; **Planning currently has exactly one tool: Offer Forecast** (others just show "More tools / Coming soon").
  To add a Planning tool: add an entry to `DEPTS.planning.tools` (name, desc, href `#/planning/<x>`, icon), add a `data-view="<x>"` div, and extend `route()`.
- Station toggle DII4/DII5 in the header (`#brdz-dash[data-station]`, localStorage `brdzStation`, `?station=` URL param). Everything is station-scoped.
- Look & feel: red (#C8102E) header, white cards, `bd-` classes; CSS forces full-screen mode (hides Squarespace header/footer via `body:has(#brdz-dash)`).
- No auth code inside the block. The only gate is the Squarespace page password (so anyone past it sees all departments; the data-script key is in page source).

## 3. Data flow (Offer Forecast)
```
Cortex planning page (logistics.amazon.com/scheduling/planning)
   └─ "BRDZ Cortex Sync" Chrome extension (v0.7.1; MV3; source: cortex-sync-extension/) reads weekly route numbers
      (default = higher of Route Target vs Scheduled Routes), "Pull 12 weeks x 2 stations", optional weekly auto-run
      → POST type:'routes' to the Apps Script web app
Apps Script web app (script.google.com/macros/s/…/exec, key-protected; owner = clifford.stumme@gmail.com)
   ├─ writes Google Sheet "BRDZ Ops Center Data"  (tabs: Sheet1 (empty), Log, Weekly Routes, Data)
   │     Data!A1  = one JSON blob {offerForecast:{DII4:{roster,settings,weeks},DII5:{…}}, updatedAt}
   │     Weekly Routes = flat table (Station, Week of, Routes, Flex-up, VTO %, Seasonal VTO %, Routes/driver, Source)
   │     Log = audit rows (When, Station, Change, By, Details)
   └─ action=obc: reads the "Onboarding Checklist" sheet and returns {found:{DII4:{realFte,trainees,offersInProgress}, DII5:{…}}}
Operations Center page (browser)
   ├─ GET  ?key=…            → pullShared(): loads the JSON blob (every 60 s while Offer Forecast is open, and on load)
   ├─ GET  ?key=…&action=obc → Refresh button: Real FTE / trainees / offers-in-progress
   ├─ POST {type:'station',station,data} → pushStation(): debounced 800 ms save of the whole station object after any edit
   └─ localStorage 'brdzOfferForecast.v1' = per-browser cache/fallback
```
- Sheets read by the Apps Script `obc` action: **Onboarding Checklist** (id 1TAdmIE77cCQnuWyEHU0m0gXecHic7m4xTnsnIR03wig):
  `DIIx CURRENT` "FTE n" = Real FTE; `DIIx ONBOARDING` "TRAINING PROCESS → FTE" = trainees, "ONBOARDING PROCESS → FTE" = offers in progress.
  Verified: DII4 CURRENT FTE 63 / TRAINING 6 / ONBOARDING 21 = Data blob (realFte 63, trainees 6, offersInProgress 21); DII5 CURRENT FTE 161.25.
- The Apps Script SOURCE was not found anywhere I can read (see §7).

## 4. Offer Forecast logic (from the 12/6 backup; per station, per Sunday-start week; Amazon week numbering W1 = week holding first Thursday)
Inputs per station — roster: `asOf` (Sunday), `realFte`, `trainees`, `offersInProgress`, `attritionPerWeek`; settings (defaults): flexUp, sweeperRoutes=20,
buffer(VTO+vacation+injury)=33 %, seasonal=5 %, daysNormal=4 (routes per driver per week), daysPeak=5, traineeRate (DII5 80 %, DII4 60 %), offerRate=50 %,
routesPerFte=3.2, leadWeeks=4. Per-week overrides: routes, flex, vto, seasonal, days, offers (manual).
Demand
1. routes/day = (routes + flex-up) / 7
2. sweepers = round(routes/day / 20)  → drivers/day = routes/day + sweepers
3. buffered = drivers/day × (1+VTO%) × (1+seasonal%)          (multiplicative)
4. **FTE needed = buffered × 7 / routes-per-driver-per-week(days)**
Supply
5. weeks-ahead k = weeks since `asOf` Sunday.  Trainees count 0 at k=0, ½ at k=1, full from k≥2 (× traineeRate).  Job offers in progress count 0 for k≤1, ½ at k=2, full k≥3 (× offerRate).
6. attrition = attritionPerWeek × (k+1)   (stacks every week)
7. **Actual FTE = realFte + trainees×rate×phase + offersInProgress×rate×phase − attrition**
Result
8. FTE difference (gap) = Actual − Needed.
9. **Offers to make** (week i): looks 1..leadWeeks ahead, only weeks where new offers can have "landed" (k ≥ leadWeeks=4), finds the worst gap
   (supply + earlier suggested offers×offerRate that have landed − needed), suggests ceil(−gap / offerRate). Typing a number in the row overrides it (stored `offers`); reset link clears.
10. After offers = actual FTE + landed new offers×rate − needed. "Max routes possible" = actual FTE × 3.2.
Header cards: offers this week, attrition/wk (editable), biggest shortfall ahead, actual FTE this week. Import box accepts "12/6/2026, 656" lines; reset reseeds.
Worked check, DII5 week 12/6 from the live Data blob: 656 routes, flex 0 → 93.7/day; sweepers 5 → 98.7; ×1.13 (vto 13) ×1.00 → 111.5; ×7/5 days → ≈156.1 FTE needed vs supply 161.25 − 5 = 156.25.

## 5. Sheet identification
| Sheet | Id | What it is |
|---|---|---|
| BRDZ OPS WEEKLY LOVE LETTER (user link #1) | 1w0zDRmHViYpBHMB3U6HX2vtAraKU7WNx3fvyXmoT9DU | the "love letter" weekly metrics. Tabs: DII5 WEEKLY, DII4 WEEKLY (metrics down column A, one column per Amazon week, W49…W15), BETA Hours Expenditure (daily route-hour allowance vs payroll by role), Timecard Sandbox (ADP timecard sample). NOT used by Offer Forecast. |
| BRDZ Driver Ranking Scorecard (user link #2) | 1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc | weekly driver scorecard/ranking. Tabs: Rankings, Week 40–48, Review, Drivers, Route Days, Reliability Log, Awareness Log, Communication, Safety & Quality, 9mo, Settings, Run Log, Guide. NOT used by Offer Forecast. Contains driver names — keep out of notes/logs. |
| BRDZ Ops Center Data | 1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY | **Offer Forecast backing store** (written by Apps Script). Owner clifford.stumme@gmail.com, not shared. |
| Onboarding Checklist | 1TAdmIE77cCQnuWyEHU0m0gXecHic7m4xTnsnIR03wig | **Offer Forecast roster source** (Real FTE / trainees / offers). 6 tabs DII5/DII4 × ONBOARDING / CURRENT / FORMER. Shared with ~11 staff accounts. |
| Staffing Projections | 1N1mJCEpQYrqUkuzaLV-i2QeGHzk6riMSyWTcUP7UQgs | the original spreadsheet version of the model (rows: Total Weekly Max Routes, Flex Up, Sweepers, Drivers/Day, VTO, Seasonal, FTE Needed, Real FTE, Trainees, Job Offers, Attrition, Actual FTE, FTE Difference, Offers to Make, Routes per FTE, Max Routes). Tabs DII5, DII4, hidden "DII4 Launch Plan". Stale (columns are 2025 / Jul–Oct 2026 weeks); the web tool's seed() was copied from it. |
| Other related | Fleet P&L 1jFe8slxvjPXwp_EZowukr8WZPdswbl1pZQ32hfMnCCs; BRDZ Volume Share Predictor 19h_PZudqKQ6MGmJnhcUZTRi9eZ4aUK0TcscJIZGefNc; High Urgency Metrics/Performance Tracking 1iH4WLPGunoJpo6IhcrRim0h4-akTmIYeXGkUiU0cmis; BRDZ BONUSES 16IsjzmI9OvQIhIp8eAAk_s6U0Xg6E_fLnzu0axmHMp4 | not opened in depth; likely useful for the fleet-return tool (Fleet P&L) and volume-share work |
Lucy-owned data sheets (Dispatch tools; separate from planning): BRDZ Morning Count Data, DVIC Data, EDV Data, Late RTS Data.

### Love letter metrics seen (goals printed in the row labels)
Capacity Reliability ≥100 %; Driver Sentiment positive ≥98 %; OT hours as % of routes <7 %; VORR ≥95 %; Rolling FCA compliance; Wear & Tear compliance ≥70 %;
DVIC sub-90-second rate ≥95 % (count + rate); On-time staging / departure (≥95 % or ≥OTS); Uniform ≥95 %; Working phone ≥90 %; Van cleanliness ≥95 %;
Efficiency-acceptable driver rate ≥90 %; Safety/Quality-acceptable driver rate ≥80 %; High Performer rate ≥50 %; Plan+60 vs Paid vs Clocked hours (weekly and per day);
payroll overage rows (Used Sweeper/BUD/Dispatch/Fleet/Trainer <0, Route overage <0, Hours difference <0); VTO spots given/per route; Active/Grounded/Excused fleet (Monday); Fleet profit/loss; Number of drivers; Routes run; Percentage of station routes taken (volume share proxy); DSP status & scorecard ranking.
(Rows with no goal printed — e.g. VSA hits, WHC defects, grounded fleet, coachings — need Clifford to say which cutoffs matter.)
### Scorecard tool cutoffs (Settings tab)
Efficiency (avg min over adj. plan+60): Blue ≤+30, Green ≤+60, Yellow ≤+100, else Red. Over Block %: 10/20/35 (info only). Reliability pts/wk: 0/0.25/0.50. Awareness 6-wk pts: 0/1/2.
Communication 1–5: ≥4/3/2 (4 if <3 ratings). Safety & Quality (weekly tabs): 94/90/80. 9mo 6-wk: High 17+, Normal 11–16, 5–10, Low <5. Status = worst color across the counted metrics. 6-week rolling window.

## 6. How to edit / deploy (and what's wrong with the backup)
- **Edit** = open Squarespace → Pages → Operations Center → Edit → click the Code Block → paste full HTML → Apply → Save. Preview vs live: the page is password-gated.
  A new tool can be added either inside the original block (changes the existing code) or as an extra Code Block beneath it (Lucy's pattern — safer, easy rollback by deleting the block).
- **The 12/6 backup is stale.** The live Data blob already contains settings `sweeperPct` (5) and `sweeperFixed` (0) for DII5 that the backup code does not have, so someone changed the Offer Forecast
  (sweepers as % of drivers / fixed number?) after 23:44 on 12/6. Before editing ANYTHING, re-copy the live block from the Squarespace editor (needs a signed-in browser; I have none).
- Offer Forecast Apps Script: deployed Web app under clifford.stumme@gmail.com; changes to it require editing at script.google.com and **Deploy → Manage deployments → new version** (URL stays the same only if you edit the existing deployment).
- Planning password gate: Squarespace allows ONE password per page. Options: (a) put planning tools on a second Squarespace page with its own password (true server-side gate, link the Planning tile to it; tools must then be separate Code Block(s) there), or
  (b) in-block JS gate (hash compare + sessionStorage) – cosmetic only since the source is readable by anyone past the first password. Recommend (a) for real protection.

## 7. Access summary
See the final report to the parent; short version: Drive/Sheets read+write via connectors (account clifford.stumme@gmail.com); no Apps Script API/Drive script files visible; no Squarespace access from the box (needs signed-in browser = Lucy or a browser session on Clifford's Mac); no GitHub/Origin repo for this code; Mac read access works with per-action approval (CopyToBox of single files was refused until approved).

## 8. Saved files
- source/operations-center-codeblock.2026-12-06-BACKUP.html — original block (stale)
- source/squarespace-lockscreen-ops.html — the page-password lock screen as served
- source/lucy-morning-count-INSTALL.md — how Lucy adds blocks
- cortex-sync-extension/brdz-cortex-sync.zip (+ v-zip/ unzipped) — BRDZ Cortex Sync Chrome extension v0.7.1 (README inside says 0.6.0)
- Also in /workspace/ops-center-backup/ (rendered DOM) and /workspace/ops-center-build/ (Lucy's tools).

## 9. Draft recommendations for the Offer Forecast (all grounded in what was seen; all optional)
1. **Replace the fixed 50 % offer rate / 60–80 % trainee rate with measured rates.** Onboarding Checklist has OFFER DATE, TRAINING DATE, START DATE (CURRENT) and a FORMER tab with pre-first-delivery loss reasons
   (DII5 as displayed: Invalid BGC 144, Lost contact/ghosted 101, Changed mind 48, No-showed training 30 …≈414 pre-delivery vs ≈290 post-delivery). Compute offer→started conversion and offer→training/start lag by weekly cohort and feed them in.
2. **Measured lead time instead of fixed 4 weeks / ½-then-full phasing.** Offer dates in the checklist (e.g. 11/20 offers → training 12/7–12/11) show lag in days; use the observed distribution.
3. **Attrition from data, not a typed number.** attritionPerWeek is hand-set (DII5 5, DII4 3). FORMER FINAL DATE + CURRENT roster give real weekly separations; show trailing 6-week average and split by tenure (post-first-delivery reasons: unsafe driving 55, job abandonment 61, personal 49, better job 41).
4. **Link demand to commitments, not just Cortex "scheduled/target" routes**: pull Cortex route commitments/authorized vehicles and show routes vs commitment vs authorized vans per week (also feeds the van-return tool).
5. **Seasonal/peak**: VTO % is set per week by hand (13, 8, 33…). Use Love Letter history (VTO spots per route 11.8–14.4 % on DII5, OT %, capacity reliability) to pre-fill VTO and seasonal values by Amazon week.
6. **Uncertainty band**: show best/likely/worst offers (e.g. offer rate ±10 pts) instead of a single ceil().
7. **Data hygiene**: Apps Script "Weekly Routes" tab stores Routes/driver as a date ("1/4/00") — set the column to plain number/text; Data blob stores everything in one cell (50 K char limit) → fine now, watch growth; add a "last synced by/at" and a change-log diff for manual overrides.
8. **Guard against double-counting**: trainees and "offers in progress" come from the Checklist while offers typed in the tool for earlier weeks are NOT in the Checklist until made — verify the tool adds only future-landed manual offers (it does via `made[]`, but they reset if the page is re-seeded).
9. Confirm with Clifford: what the new `sweeperPct`/`sweeperFixed` settings do, and whether VTO is meant to multiply (current) or add.
