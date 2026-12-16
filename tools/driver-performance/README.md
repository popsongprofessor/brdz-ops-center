# BRDZ Driver Performance tool (Planning → #/planning/drivers)
Status: v3 redesign (short high-urgency list), built and tested locally on Dec 7, 2026. **Not deployed.** Nothing was written to production sheets or Asana.

## Files
| File | What |
|---|---|
| `apps-script.gs` | New functions for the existing Ops Center Apps Script (compute list, save list state, create Asana tasks). |
| `planning-drivers-view.html` | A new Squarespace Code Block that goes below the existing Operations Center block. It adds the tile, view and JS. |
| `preview.html` | Standalone local preview that uses the same block plus a mock API. Names are made up; metrics come from the anonymized run. |
| `test/run.js` | Runs the real `dtCompute` from `apps-script.gs` on `test/scorecard-snapshot.json`, an anonymized copy of the scorecard (W43–W48), with the `9mo Detail` readback at `/workspace/9mo-detail-build/sheet-9mo-detail-readback.csv`. |
| `test/run3.js`, `test/detail3.js` | v3 counts and the per-listed-driver breakdown (driver ids truncated). |
| `test/asana-test.js` | Asana destination, section and one-task-per-driver checks (Asana mocked). |
| `test/roster-test.js` | Checks that drivers who are not Active in Associates are excluded. |
| `test/uitest.html`, `test/shots/preview-v3.png` | Headless UI test of the v3 page and a screenshot. |
| `test/build-preview.js`, `test/autotest.html`, `test/shots/preview.png` | Preview builder, headless UI test and screenshot. |

## How it works
1. **Data.** `GET ?key=…&action=drivers` makes Apps Script read the BRDZ Driver Ranking Scorecard:
   - Drivers tab: pace, Over Block %, 9mo, reliability, awareness, In Rankings
   - Route Days tab: rescued days, weekly pace
   - Settings tab: window and cutoffs
   - Optional 9mo Detail tab
   - It returns every ranked driver whose **Amazon Status is "Active"**, with the suggested actions. Drivers marked "Not in Associates" or "Inactive" are left out (Clifford confirmed on 12/7 that those people have left BRDZ). If the "Amazon Status" column is missing, the run stops with an error rather than guessing.
2. **List state.** `GET action=driversState` and `POST {type:'driversState'}` store rows, owners and dismissals as JSON in BRDZ Ops Center Data → tab `Driver Tool`!A1. The tab is created on first use, and everyone sees the same list.
3. **Asana.** `POST {type:'driversAsana', rows}` creates **one task per driver** in the Asana project "Cliff's Tasks for People" (gid 1220749872866861, always found by gid, so renaming it doesn't matter; Asana's API now shows the name "Cliff Assigned Tasks"), in the section named after the owner. One task lists all of that driver's actions, because one person owns the driver and it avoids duplicate tasks.
   - Assignee is the owner's Asana user.
   - Title is `<Actions joined with " + ">: <Driver> (<Station>)`, e.g. "Termination Review + Downgrade: … (DII5)".
   - Notes hold the metric summary.
   - `due_on` is optional.
   - Each send is logged to tab `Driver Tool Log`. Re-sending the same driver, action, owner and window is skipped, which prevents duplicates.

### UI workflow
1. Press **Populate**. It adds every driver the rules put on the high-urgency list for the current station. Tick "Both stations" to include both.
2. Tick **Not a problem** to remove a driver. A 6-second Undo is offered. This applies to the current data window only: the driver can be recommended again the very next week (Clifford, 12/7). When the page loads with a newer data window than the saved list, it starts a fresh list (rows already sent are in the Driver Tool Log), so last week's dismissals don't carry over.
3. Tick one or more **Actions** (checkboxes: Monitor, Coach, Downgrade, Required Improvement Plan, Termination Review) and pick an **Owner** (Cliff, Gerardo, Orlando, Sam or Drew). Rows suggested as Coach or Monitor default to **Drew**. A **Due** date is optional.
4. Press **Send to Asana (n)**. It asks for confirmation, then creates one task per driver. Sent rows turn green and link to the task.
5. **+ Add a driver…** puts any active driver on the list by hand, with the suggested actions (or Monitor) pre-ticked so you can choose any actions and an owner.

## Rules (high-urgency list, v3)
This is the **high-urgency list**, not a coaching list; small mistakes are handled by other coaching systems. A driver can carry **several actions at once**. Downgrade can sit alongside Required Improvement Plan or Termination Review.

**Pace** is the 6-week **average** of minutes over adjusted plan+60 (scorecard Efficiency). Blue is ≤30, green ≤60, yellow ≤100, red >100; the cutoffs are read from the Settings tab. The page also shows the same measure over the **last 2 weeks** and for the **latest week**.

Other inputs: rescued % of route days, 9mo rating (with the safety/quality sentence), reliability (pts/wk), awareness (6 wk), route-day counts (6 weeks and last 2 weeks), weeks since the driver's first route day in the data ("new" = 4 weeks or fewer).

- **Termination Review** (actively bad enough that it may not be worth keeping them):
  - 6-week average pace over **+120**, on its own (Clifford, 12/7); or
  - red 6-week pace (> +100) that is still red in the last 2 weeks, for a driver past 4 weeks, with another bad metric (rescued ≥40% of days, 9mo Low, reliability >0.50, awareness >2).
- **Data-anomaly guard:** a driver with **fewer than 3 route days in the 6-week window**, or **no route days in the last 2 weeks**, is never put in Termination Review or Required Improvement Plan. At most they are flagged **Coach + Downgrade** with the note "Held at Coach: low route count, check data before escalating" or "low route count, check data".
- **Required Improvement Plan** (paper trail or last-warning step before a termination): red 6-week pace that is still red in the last 2 weeks. New drivers only if there is another bad metric. Not if the driver is in Termination Review.
- **Coach** (really bad in one or more metrics but not ready for termination, often new or not lately; owner defaults to Drew): red 6-week pace but not sustained recently; or last-2-week pace over +150 with a 6-week average over +80; or 9mo Low with a yellow-or-worse pace or another bad metric. Not if TR or RIP.
- **Downgrade** (slipping in one category; only on drivers already listed): last 2 weeks red with a 6-week average over +60, or rescued on ≥50% of days, or 9mo Low.
- **Monitor** (was on the list recently or bad earlier, doing better lately): earlier weeks of the window red (or the tool's own history: sent to Asana or saved on the list in an earlier window) and the latest week at +60 or better. Not if TR or RIP.
- **OK:** not listed.

Every threshold sits in `DT_RULES` at the top of `apps-script.gs`.

### Result on current data (W43–W48, Oct 18 – Nov 28, 2026; 220 active ranked drivers: DII5 166, DII4 54)
| Station | Drivers on list | Monitor | Coach | Downgrade | Required Improvement Plan | Termination Review |
|---|---|---|---|---|---|---|
| DII5 | 28 (17%) | 5 | 10 | 24 | 4 | 11 |
| DII4 | 4 (7%) | 1 | 1 | 3 | 1 | 1 |

A driver can count in several action columns. Combinations: Downgrade + Termination Review 12; Downgrade + Required Improvement Plan 5; Downgrade + Coach 8; Monitor + Downgrade + Coach 2; Coach only 1; Monitor only 4.

- 16 drivers have a 6-week pace over +120; 12 are in Termination Review and 4 are held at Coach by the low-route guard. No Termination Review driver has fewer than 3 route days or none in the last 2 weeks.
- 4 listed drivers (all DII5) carry a low-route note.
- Of the 27 drivers on Clifford's old W43 high-urgency list, 25 are still active; 11 of those 25 are on this list. The misses are mostly yellow-pace or 9mo/quality or conduct cases (CDF, attitude, call-outs) that the pace-driven rules don't catch; they can be added by hand with **+ Add a driver…**.

## "What's driving the 9mo rating"
The scorecard keeps only the 9mo rating and score, with no safety or quality breakdown. The sentence comes from the **`9mo Detail`** tab in the Driver Ranking Scorecard, which now exists and is filled for weeks 43–48 (1,143 rows):
- One row per driver per week.
- Headers: `Driver ID | Week Start | FICO | Seatbelt | Speeding | Distraction | Following Distance | Signs/Signals | Safety Def | CDF Def | DSB Def | DC Def | PSB Def`. Missing columns are skipped.
- It can be filled by the Wednesday weekly run from the 9mo weekly scorecard Excel export.

The tool compares the safety events and FICO (below 800 counts as bad; a **blank FICO is unknown, not bad**, and FICO is filled on only 14 rows) against the quality defects. Signs/Signals = U-turn + stop sign + red light. It writes a sentence such as "Safety: distraction." or "Quality: DC/CDF defects (11 in 6 wk)." for drivers rated Low or Normal 2. A driver with no rows in the tab shows "No 9mo detail rows for this driver in this window." (2 drivers right now).

## Deploy steps (after Clifford approves the preview)
1. **Apps Script** (script.google.com, signed in as clifford.stumme@gmail.com, the Ops Center project):
   1. Add a new file `DriverTool.gs` and paste in `apps-script.gs`. Delete the final `if (typeof module …)` line if you like; it's harmless.
   2. In the existing `doGet`, after its key check, add:
      `if (e.parameter.action === 'drivers') return driverToolGet_(e);`
      `if (e.parameter.action === 'driversState') return driverToolStateGet_(e);`
   3. In the existing `doPost`, after it parses the body and checks the key, add:
      `if (body.type === 'driversState') return driverToolStatePost_(body);`
      `if (body.type === 'driversAsana') return driverToolAsanaPost_(body);`
   4. Set these Script Properties:
      - `ASANA_PAT` (required): an Asana personal access token from Clifford's Asana account (My Settings → Apps → Developer apps → Personal access token).
      - `ASANA_PROJECT_GID`: optional; the default is 1220749872866861, "Cliff's Tasks for People".
      - `ASANA_SECTION_CLIFF`, `ASANA_SECTION_GERARDO`, `ASANA_SECTION_ORLANDO`, `ASANA_SECTION_SAM`, `ASANA_SECTION_DREW`: optional overrides of the section gid for each owner.
   5. Run `driverToolCompute_` once in the editor to grant permissions. It needs Sheets access to the scorecard and Ops Center Data, plus UrlFetch.
   6. Deploy → Manage deployments → edit the **existing** deployment → New version, so the URL stays the same.
2. **Squarespace:**
   1. Copy the live Operations Center block first as a backup.
   2. Add a new Code Block directly below the existing one, in the same section, with HTML mode on.
   3. Paste `planning-drivers-view.html` with `DP_URL` and `DP_KEY` set to the same values the existing block uses.
   4. Save.
3. **Check:**
   - Planning shows a "Driver Performance" tile. `#/planning/drivers` loads, the station toggle works, and Populate fills the list.
   - Send one test row assigned to Cliff, then delete the test task in Asana.
4. **Rollback:** delete the new Code Block. The Apps Script additions are inert unless called.

## Asana mapping (read-only lookup, Dec 7, 2026)
Workspace "My workspace" 1212728078212708. Destination project **Cliff's Tasks for People**, gid **1220749872866861**, board view, found by gid so a rename doesn't matter.

| Section | gid | Owner |
|---|---|---|
| Orlando | 1220749872866862 | Orlando |
| Sam | 1220749872866864 | Sam |
| Kate | 1220749872866865 | (not an owner) |
| Jared | 1220749758377066 | (not an owner) |
| Dispatch | 1220749872866866 | (not an owner) |
| Drew | 1221265387769592 | Drew |
| Gerardo | 1221265387769596 | Gerardo (section added by Clifford on 12/7/2026) |
| Clifford | 1221265387769595 | Cliff (section added by Clifford on 12/7/2026) |

Every owner now has a section, so no owner's tasks fall into the first column.

**How a section is chosen:**
1. Use the configured section gid (`DT_OWNER_SECTIONS` in `apps-script.gs`, or a Script Property override), but only if that gid is still in the project's section list.
2. Otherwise match the section title against the owner's name and aliases (Cliff/Clifford, Sam/Samantha) as a whole word.
3. Otherwise use the project default section.

The section list is read once per send.

| Owner | Asana user | gid |
|---|---|---|
| Cliff | Clifford Stumme (stummeclifford@gmail.com) | 1212728078212696 |
| Orlando | Orlando Gillon (brdzorlandor@gmail.com) | 1212728082985577 |
| Sam | Samantha Hill (brdzhills@gmail.com) | 1212728090380941 |
| Drew | Drew Myers (brdzmyersa@gmail.com) | 1219519802449444 |
| Gerardo | account named "brdzmorang@gmail.com" (no display name) | 1218030978408274 |

Owners are Cliff, Gerardo, Orlando, Sam and Drew. Gerardo was added back on 12/7/2026 after Clifford confirmed the brdzmorang account is his.

## Known limits
- **Sweepers:** there is no per-driver sweeper field. The rescue share counts only rescues the driver received.
- **Tenure:** weeks since the first route day in Route Days, which starts 9/27. A driver first seen that week is treated as established.
- **Monitor history:** until the tool has run for a few weeks, "on the list recently" is approximated by the earlier 4 weeks of the current window.
- **Data freshness:** the data is only as fresh as the scorecard's Wednesday run; the latest week is currently W48.
- **Security:** the page key sits in the page source, the same as the Offer Forecast. Anyone past the page password could call the Asana endpoint, but it creates tasks only in the "Cliff's Tasks for People" project and de-duplicates them.
