# BRDZ Driver Performance tool (Planning → #/planning/drivers)
Status: built and tested locally on Dec 7, 2026. **Not deployed.** Nothing was written to production sheets or Asana.

## Files
| File | What |
|---|---|
| `apps-script.gs` | New functions for the existing Ops Center Apps Script (compute list, save list state, create Asana tasks). |
| `planning-drivers-view.html` | A new Squarespace Code Block that goes below the existing Operations Center block. It adds the tile, view and JS. |
| `preview.html` | Standalone local preview that uses the same block plus a mock API. Names are made up; metrics come from the anonymized run. |
| `test/run.js` | Runs the real `dtCompute` from `apps-script.gs` on `test/scorecard-snapshot.json`, an anonymized copy of the scorecard (W43–W48). |
| `test/build-preview.js`, `test/autotest.html`, `test/shots/preview.png` | Preview builder, headless UI test and screenshot. |

## How it works
1. **Data.** `GET ?key=…&action=drivers` makes Apps Script read the BRDZ Driver Ranking Scorecard:
   - Drivers tab: pace, Over Block %, 9mo, reliability, awareness, In Rankings
   - Route Days tab: rescued days, weekly pace
   - Settings tab: window and cutoffs
   - Optional 9mo Detail tab
   It returns every active ranked driver with a suggested action.
2. **List state.** `GET action=driversState` and `POST {type:'driversState'}` store rows, owners and dismissals as JSON in BRDZ Ops Center Data → tab `Driver Tool`!A1. The tab is created on first use, and everyone sees the same list.
3. **Asana.** `POST {type:'driversAsana', rows}` creates one task per row in the Asana project "Cliff's Tasks for People" (gid 1220749872866861, always found by gid, so renaming it doesn't matter), in the section named after the owner:
   - Assignee is the owner's Asana user.
   - Title is `<Action>: <Driver> (<Station>)`.
   - Notes hold the metric summary.
   - `due_on` is optional.
   - Each send is logged to tab `Driver Tool Log`. Re-sending the same driver, action, owner and window is skipped, which prevents duplicates.

### UI workflow
1. Press **Populate**. It adds drivers at or above the "Include" level, which defaults to Downgrade and worse, for the current station. Tick "Both stations" to include both.
2. Tick **Not a problem**, or set Action to OK, to remove a driver. A 6-second Undo is offered. A dismissed driver stays off until the next data window.
3. Pick an **Action** and an **Owner** (Cliff, Gerardo, Orlando, Sam or Drew). A **Due** date is optional.
4. Press **Send to Asana (n)**. It asks for confirmation, then creates the tasks. Sent rows turn green and link to the task.
5. **+ Add a driver…** puts any driver on the list by hand.

## Rules (tiering)
**Pace** is the 6-week **average** of minutes over adjusted plan+60 (scorecard Efficiency). Blue is ≤30, green ≤60, yellow ≤100, red >100; the cutoffs are read from the Settings tab.

Other inputs:
- **Rescued %:** route days where planned minutes were rescued from the driver ÷ route days.
- **Over paid hours %:** the scorecard's Over Block %, which is clocked time past the 10 h or 8 h block.
- **9mo:** the 6-week rating.
- **Reliability (pts/wk)** and **Awareness (6 wk):** shown separately.

The worst matching action wins:
- **Termination Review** in either case:
  - red pace AND one of these: pace over +150, rescued ≥40%, 9mo Low, reliability >0.50, or awareness >2
  - 9mo Low AND yellow or red pace AND bad reliability or awareness
- **Improvement Plan** in any of these cases:
  - red pace
  - yellow pace with rescued ≥40%, 9mo Low, or bad reliability or awareness
  - 9mo Low with reliability >0.25 or awareness >1
- **Downgrade** (move one route to an off day) in either case:
  - yellow pace with rescued ≥25% or over paid hours on >35% of days
  - 9mo Low
- **Coach:** yellow pace; or 9mo Normal 2; or reliability >0.25 or awareness >1.
- **Monitor:** green pace with rescued ≥25% or over paid hours >35%.
- **OK:** none of the above.

A driver with fewer than 5 route days in the window is capped at Monitor, because there is too little data. Every threshold sits in `DT_RULES` at the top of `apps-script.gs`.

### Result on current data (W43–W48, Oct 18 – Nov 28, 2026; 220 active ranked drivers)
| Station | OK | Monitor | Coach | Downgrade | Improvement Plan | Termination Review |
|---|---|---|---|---|---|---|
| DII5 | 53 | 21 | 39 | 28 | 15 | 10 |
| DII4 | 17 | 6 | 17 | 6 | 6 | 2 |
| Total | 70 | 27 | 56 | 34 | 21 | 12 |

Populate at the default level (Downgrade and worse) adds DII5 53 and DII4 14. Coach and worse would add 123.

## "What's driving the 9mo rating"
The scorecard keeps only the 9mo rating and score, with no safety or quality breakdown. The sentence therefore needs a new optional tab, **`9mo Detail`**, in the Driver Ranking Scorecard:
- One row per driver per week.
- Headers: `Driver ID | Week Start | FICO | Seatbelt | Speeding | Distraction | Following Distance | Signs/Signals | Safety Def | CDF Def | DSB Def | DC Def | PSB Def`. Missing columns are skipped.
- It can be filled by the Wednesday weekly run from the 9mo weekly scorecard Excel export.

The tool compares the safety events and FICO (below 800 counts as bad) against the quality defects. It then writes a sentence such as "Safety: following distance and speeding (FICO 742)." or "Quality: DC/CDF defects (6 in 6 wk).". Until the tab exists, Low and Normal 2 drivers (18 right now) show "9mo detail not loaded yet."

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
      - `ASANA_USER_GERARDO`: optional; Gerardo's Asana gid once he has an account.
      - `ASANA_SECTION_CLIFF`, `ASANA_SECTION_GERARDO`, `ASANA_SECTION_ORLANDO`, `ASANA_SECTION_SAM`, `ASANA_SECTION_DREW`: optional overrides of the section gid for each owner. Use these when Cliff's or Gerardo's section is created.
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

**Unmatched:** there's no Cliff section and no Gerardo section. Tasks for Cliff and Gerardo go into the project with no section set, so Asana puts them in the first column, currently "Orlando". Once those sections exist, name matching picks them up automatically, or you can set their `ASANA_SECTION_*` property.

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
| Gerardo | **not found.** There is an unnamed account brdzmorang@gmail.com (1218030978408274); is that Gerardo? | — |

Until Gerardo is mapped, his tasks are created unassigned with "Owner: Gerardo" at the top of the notes.

## Known limits
- **Sweepers:** there is no per-driver sweeper field. The rescue share counts only rescues the driver received.
- **Data freshness:** the data is only as fresh as the scorecard's Wednesday run; the latest week is currently W48.
- **Security:** the page key sits in the page source, the same as the Offer Forecast. Anyone past the page password could call the Asana endpoint, but it creates tasks only in the "Cliff's Tasks for People" project and de-duplicates them.
