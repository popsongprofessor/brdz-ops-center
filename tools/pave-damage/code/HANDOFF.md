# HANDOFF: "PAVE Damage" for the Big Red Operations Center (BROC)

Status: **code complete and tested on the box. Nothing has been deployed.** The live site, the Apps Script project and the
sheet have not been changed. Nobody has been messaged. This repo folder is the whole deliverable:
`/workspace/pave-damage-tool/code/`.

## Changelog
- **12/11/2026 (blank-page report):** No code crash was found. The live endpoint and the deployed block work with the real data.
  The page looked empty because it opened on the main block's default station (DII4), where every van is Fair and the default
  "Below 3" list is empty. Fixes in `dashboard/src/template.html` (rebuild with `node build.mjs`):
  default view is now both stations (DII4 + DII5) with a "By station" line under the meter; if nothing is below 3 the page opens on
  "All vans" once; the empty state explains itself and has a "Show all N vans" button; a clearer first-load message; a 90 s fetch
  timeout with readable network errors and a "Try again" button. `test/run-all.sh` now runs `npm install` in `test/` if
  `pdfjs-dist` is missing, and the Chrome tests find puppeteer-core in a list of locations (override with `PUPPETEER_CORE`). 39 tests pass.
  To apply: re-paste the rebuilt `dashboard/pave-damage-codeblock.html` into the PAVE Code Block, keeping the existing PD_URL / PD_KEY.
- **12/10/2026:** Clifford: vans deployed in the last 30 days still count toward the 70% whenever they have a PAVE. The
  new-deployment exclusion is removed from `compliance()`. Vans with no PAVE stay out, as before. The "New deployment" pill
  and `PAVE_NEW_DEPLOY_DAYS` are now display-only. The meter note and rules panel are reworded, and the tests are updated.

## What it is
A Fleet tool (`#/fleet/pave-damage`) for **Amazon-owned vans only** (Cortex `ownershipType = AMAZON_OWNED`; configurable, so
rentals can be added later). It covers:
- **Grades.** Each van is graded with the Wear & Tear SOP: FCS = sum of damage points, with the Fair/Poor bands. Priority damages force grade 2 (Poor).
- **Compliance.** A 70% / 90% meter, and how many vans are still needed to reach each target.
- **History.** A quarter-vs-previous-quarter comparison, plus breakdowns by vehicle type × grade and by damage type.
- **Repair plans.**
  - Per van: the **cheapest path to Fair**. All priority damages come first, then the lowest cost per point until FCS ≤ 17.
  - Fleet-wide: the cheapest set of vans to reach 70% / 90%.
- **Triage.** Each van gets a bucket (Repair immediately / later / never), owner, shop, target date, quote and notes, plus an **Invoice sent to LSC** checkbox.
- **Links.** Condition report PDF, PAVE results page, previous PDF, and **Dispute in PAVE**.
- **Rules panel.** Lists the rules above in plain text.
- **Refresh.** Re-ranks the list. Importing a new PAVE export picks up new sessions, highlights them as "New PAVE" and puts them first.

### Decisions (from Clifford) and how they are built
| Decision | Built as |
|---|---|
| Amazon-owned only, from the Cortex list; keep it configurable | `PAVE_OWNERSHIP_TYPES` Script Property, default `AMAZON_OWNED`. The fleet list comes from the Cortex Vehicles export (.xlsx or .csv) |
| PAVE has no $ estimates. Use a typical-cost table, editable, with overrides per damage or van; the override wins | `PaveCosts` tab, edited in the page (component group × repair method). Per-component **"Your $"** on a van, and a **quote** on the van's plan, both win over the table |
| "Repair never" vans stay in the 70% count | They are counted in the meter, and left out of the cheapest-path suggestions |
| Remove the 2-day / 14-day clocks | No clocks anywhere: not in the code, the sheet or the mockup |
| Same structure as Vehicle Flags | A Squarespace Code Block, plus `PaveDamage.gs` hooked into the Ops Center Apps Script project, writing to BRDZ Ops Center Data. No PIN; uses a page key |

## Data path (what was chosen and why)
1. **PAVE sessions.**
   - Source: the PAVE fleet dashboard (https://fleet-dashboard.paveapi.com/) → **Export CSV**, then drop it on the page.
   - `paveImportSessions` **upserts by Session Key**. It keeps every session (history for the quarter view), tracks which import first saw each session as Completed, and returns the new keys.
   - The page uses the **latest Completed session per VIN**.
2. **Damage details.**
   - The condition-report PDF URL `https://reports.paveapi.com/api/report/<SESSION KEY>` is **public**. Checked with `curl -sI`: HTTP 200, `application/pdf`, `access-control-allow-origin: *`.
   - So the **browser** fetches each new report directly and parses it with **pdf.js 3.11.174** (CDN, SRI-pinned), using the shared parser in `shared/pave-core.js`. It then saves the parsed damages to the `PaveReports` tab (`paveSaveParsed`), so each report is read once.
   - Apps Script never fetches PAVE and has no PDF parser. Up to 40 reports are read per page load, vans below 3 first.
3. **Fallbacks and automation.**
   - **Box helper** (`box/pave-import.mjs`): uses `pdftotext` with the same parser. It downloads public PDFs (no credentials), parses them, and writes a `pave-bundle` JSON that can be dropped on the page.
   - **Drive folder**: Apps Script `paveImportFolder()` imports PAVE CSVs, Cortex CSVs and bundles dropped in a private Drive folder (`PAVE_IMPORT_FOLDER_ID`). It is **not scheduled**; see "Automating later" below.
   - **Manual PDF upload**: condition-report PDFs dropped on the page are parsed there.

> Security note: because the report URL is public, **anyone with a session key can read that van's report**. Treat session keys
> like links to the report. The page only shows them to people past the Squarespace page password and page key, which is the
> same exposure as the existing PAVE emails. `?token=` report links from the old "PAVE AUDITS" sheet are not used anywhere.

## Files
| Path | What |
|---|---|
| `shared/pave-core.js` | **The one source of logic.** SOP grading, CSV / fleet parsing, repair units, cheapest path, compliance, quarters and the PDF word parser. ES5, no I/O. |
| `build.mjs` | Generates `apps-script/PaveCore.gs` and `dashboard/pave-damage-codeblock.html` from the shared core and the template. Run it after any edit. |
| `apps-script/PaveCore.gs` | GENERATED copy of the core for Apps Script. |
| `apps-script/PaveDamage.gs` | Server: actions, tabs, imports, Drive folder import, setup. |
| `apps-script/PaveDamageStandalone.gs` | Option B only: doGet/doPost if deployed as its own project. |
| `apps-script/appsscript.json.example` | Scopes to merge (spreadsheets; drive.readonly only for the folder import). |
| `dashboard/src/template.html` | Code Block source (CSS + UI). The core is inlined at `/*@@PAVECORE@@*/`. |
| `dashboard/pave-damage-codeblock.html` | GENERATED. **Paste this into the new Code Block.** About 100 KB. |
| `dashboard/test/ui-test.mjs`, `dashboard/test/shots/*.png` | Headless Chrome test and screenshots. |
| `box/pave-import.mjs`, `box/xlsx-to-csv.py`, `box/README.md` | Box helper and Drive-folder instructions. |
| `test/*.test.mjs`, `test/gas-env.mjs`, `test/run-all.sh` | Unit, parser, Apps Script (VM mock) and box-helper tests. Run everything with `bash test/run-all.sh`. |

## Sheet tabs (created on first use in BRDZ Ops Center Data `1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY`)
All tabs are plain-text formatted, and every write is formula-neutralised (same rules as Vehicle Flags). Columns are read by header name.

| Tab | Holds | Key |
|---|---|---|
| `PaveSessions` | Every PAVE export row ever imported (Status, PAVE grade/FCS, Created At, First Import, Completed Import) | Session Key |
| `PaveReports` | Parsed condition reports: grade, FCS total and row sum, priority, previous session, damages JSON, warnings | Session Key |
| `PaveFleet` | Cortex fleet list. An import replaces only the stations in the file | VIN |
| `PaveTriage` | Bucket, Owner, Shop, Target Date, Plan Notes, LSC Invoice, Quote, Overrides JSON, Updated By/At | VIN |
| `PaveCosts` | Edited typical costs (the defaults live in code) | Group + Method |
| `PaveImports` | Log of every import (who, file, rows, new) | Import ID |

## Script Properties (names only)
| Property | Required | Default / meaning |
|---|---|---|
| `PAVE_DAMAGE_DASH_KEY` | **yes** | Page key. Must equal `PD_KEY` in the Code Block. May be the same value as `VEHICLE_FLAGS_DASH_KEY` |
| `PAVE_DAMAGE_SHEET_ID` | no | BRDZ Ops Center Data |
| `PAVE_OWNERSHIP_TYPES` | no | `AMAZON_OWNED` (comma list, e.g. `AMAZON_OWNED,AMAZON_RENTAL`) |
| `PAVE_NEW_DEPLOY_DAYS` | no | `30`. Vans whose ownershipStartDate is within this many days are "new deployments", left out of the % |
| `PAVE_NO_PAVE_RULE` | no | `exclude` (vans with no PAVE are left out of the %) or `notFair` |
| `PAVE_GROUNDINGS_PAUSED` | no | `true` shows the Q4 2026 "groundings paused" note. Set `false` in Q1 2027 if enforcement resumes |
| `PAVE_IMPORT_FOLDER_ID` | no | Private Drive folder for `paveImportFolder()` |

## Deploy steps (in order; nothing here has been done)
1. Run `node build.mjs` (already run; the outputs are current).
2. In the **Ops Center Apps Script project**, add two files: `PaveCore.gs` and `PaveDamage.gs`, pasted from `apps-script/`.
3. Add the hook lines to the existing handlers, before their own key check. This is the same pattern as Vehicle Flags:
   - `doGet(e)`: `var pdg = pdHandleGet_(e); if (pdg) return pdg;`
   - `doPost`, after the body is parsed: `var pdp = pdHandlePost_(body); if (pdp) return pdp;`
   - Option B, deploying as its own project: add `PaveDamageStandalone.gs` instead.
4. Add the Script Property `PAVE_DAMAGE_DASH_KEY`. Merge scopes only if the manifest lists them (`appsscript.json.example`).
5. Run `paveDamageSetup()` once from the editor. It creates the 6 tabs.
6. **Deploy → Manage deployments → edit the existing web app → New version**, so the /exec URL stays the same.
7. Check health: `<exec URL>?action=paveDamageHealth` should return `{ok:true, app:'BRDZ PAVE Damage'}`.
8. **Fix the Vehicle Flags block's routing** (one line; it is needed for any second Fleet tool). Today its router sends *every*
   `#/fleet/<anything>` to its own page, and `render()` then bounces unknown pages back to `#/fleet`, so `#/fleet/pave-damage`
   would never open. In `vehicle-flags-codeblock.html` `route()`, replace
   `else { view = 'app'; sub = h[1]; }`
   with
   `else if (h[1] === 'vehicle-flags') { view = 'app'; sub = h[1]; } else view = 'other';`
   The UI test applies exactly this line in memory and also reproduces the bounce without it.
   **Update 12/10 23:32:** the Vehicle Flags file on the box (`/workspace/fleet-discord-flags/code/dashboard/vehicle-flags-codeblock.html`)
   already contains this line. Confirm the merged copy has it; don't apply it twice.
9. On `/operations-center`, add a new Code Block **below** the existing blocks and paste `dashboard/pave-damage-codeblock.html`.
   Set `PD_URL` (the same /exec URL) and `PD_KEY`.
10. On the page, enter your name in "Updated by". Drop **VehiclesData.xlsx** (or the van-list CSV), then the **PAVE Export CSV**.
    The page reads the condition reports itself.

## Behaviour notes
- **Station.** Follows the main block's DII4/DII5 toggle. A "Stations" selector also shows DII4 + DII5 together.
- **Grade source.** A van's grade comes from the parsed report when there is one, otherwise from the export. If the export says Poor but the FCS is in the Fair band, the van is treated as having priority damage.
- **Mismatches.** If PAVE's grade or FCS disagrees with the SOP math, a warning shows on the card. PAVE's grade is shown.
- **Repair units.** One unit per component: fixing the component removes every damage on it, including "Included" rows. Points are the non-Included scores. Method is the strongest on the part.
- **Cost groups.** Lights, trim, molding, mirrors, handles and similar are **Part/trim**; glass is **Glass**; wheels and tires are **Wheel/tire**; everything else is **Body** (panels, doors, bumpers, roof). The keyword list is `DEFAULT_GROUP_RULES` in the core.
- **Saving.** Every save needs a name ("Updated by"; no PIN, same as Vehicle Flags) and records who and when.
- **Model year.** MY < 2020 vans below 3 show the Phase 2 note: they can't be picked for repair but still count. The model year comes from the .xlsx export; the van-list CSV has no year.
- **Libraries.** pdf.js and SheetJS load only when needed, from cdnjs / cdn.sheetjs.com with SRI hashes. To self-host them, change `PDFJS_URL`, `PDFJS_WORKER`, `XLSX_URL` and the hashes at the top of the block.
- **Tile coexistence.** The tile placement doesn't fight other Fleet blocks: it only moves when it is missing or after the "soon" tiles. Two blocks that both insisted on "right before soon" looped through their MutationObservers in testing.

## Automating later (not scheduled; see `box/README.md`)
- **Apps Script.**
  - Set `PAVE_IMPORT_FOLDER_ID` to a private folder.
  - Run `paveImportFolder()` once by hand to authorise Drive.
  - Optionally add a time-driven trigger for it (Triggers → Add → `paveImportFolder` → Time-driven → e.g. every morning).
  - It imports each file once (tracked by file id in `PaveImports`) and never changes Drive.
- **Box.** A routine could run `node box/pave-import.mjs bundle --csv <export> --fleet <xlsx> --fetch --out pave-bundle.json` and
  upload the bundle to that folder. Getting the PAVE export onto the box still needs a signed-in PAVE session or a PAVE API key
  (ask support@pave.ai). Without one, someone exports the CSV by hand.

## Test results (run `bash test/run-all.sh`)
- **Syntax:** `node --check` on the core, the 3 .gs files, the Code Block script and the box helper; `py_compile` on the xlsx converter; JSON check on the manifest example. All OK.
- **37 Node tests pass** (12/10, after the new-deployment change):
  - 20 core: bands, priority cap, Included, units, cost groups, overrides, cheapest path ×3, evaluateFleet, export-only priority inference, quote, ranking, compliance incl. recently deployed vans with a PAVE, "Repair never" and the 10 × 70% = 7 rounding, quarters, CSV, dates, real PAVE CSV (80 rows / 53 Completed), real Cortex list.
  - 5 parser: both sample PDFs through **pdftotext and pdf.js**, exact rows. For AD6OHD06GT: 18 rows, 7 priority, new 19/17/18, FCS 15 = header, plan → FCS 5 / grade 4.
  - 9 Apps Script: VM mock with the real `PaveDamage.gs`.
  - 2 box helper: a local server stands in for PAVE.
- **12 headless Chrome checks pass.** The block runs next to the real main block and Vehicle Flags, backed by the real `PaveDamage.gs`; the PDFs are local copies. They cover:
  - drop-zone import and the ownership filter (the AMAZON_RENTAL van is excluded);
  - reading the report from the public URL;
  - the SOP plan;
  - triage save with an override (→ $1,850);
  - filters and scope;
  - the cost edit;
  - .xlsx import via SheetJS;
  - re-import finding 0 new;
  - route isolation;
  - mobile;
  - backend down.

## Assumptions and open questions for Clifford
1. **Typical costs** are starting values only, e.g. Body replace $900, Part/trim replace $150. They need real numbers from the body shop / invoices. They're editable on the page.
2. ~~New deployment = ownershipStartDate within 30 days~~ **Resolved 12/10:** recently deployed vans count toward the 70% once they have a PAVE. The "New deployment" label (within 30 days) is display-only.
3. **Vans with no PAVE** are left out of the % for now. Should they count as not Fair?
4. **AMAZON_RENTAL** ("Amazon Branded Last Mile Rental", e.g. the 2027 EDV with session KONBQAT7IA) is *not* in scope by default, because Clifford said Amazon-owned. Add it to `PAVE_OWNERSHIP_TYPES` if those count toward the 70%.
5. **CDN use** for pdf.js / SheetJS (SRI-pinned). Is that OK, or should they be self-hosted?
6. **PAVE API key** (support@pave.ai) would let the export itself be automated.
7. **Max individual damage score per grade** (1/3/4/4/4/4) isn't enforced. PAVE's own grade is shown, and a mismatch is flagged.
8. **Export "Created At" time zone.** It looks like UTC: 14:21 vs the PDF's 14:33 UTC. It is stored as printed and only matters at quarter edges.
9. **The quarter view** uses the latest PAVE per van inside each quarter. The PAVE export covers 90 days by default, so history builds up as exports are imported. A one-time export with a wider date range would backfill it.
