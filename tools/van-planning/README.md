# BRDZ Operations Center · Planning → Van Planning

A shared, editable van plan for DII5 and DII4. It lives at **Planning → Van Planning** (`#/planning/vans`) on the hidden `/operations-center` page. It follows the DII4/DII5 toggle (and has its own DII5 / DII4 / Both stations switch), and it saves for the whole team. Nobody has to type a name.

**Status: built and tested locally, not deployed.** Nothing has been written to the sheets, Squarespace or the Apps Script project.

## Files
| File | What it is |
|---|---|
| `planning-vans-view.html` | **Paste this** into the new Squarespace Code Block. It is generated; edit `src/` and rebuild. |
| `apps-script.gs` | **Add this** as a new file (e.g. `VanTool.gs`) in the existing Ops Center Apps Script project. |
| `preview.html` | Local preview with the real 12/7/2026 numbers. Saves and notes stay in that tab. |
| `src/engine.js` | The pure compute engine (between `/*ENGINE-START*/ … /*ENGINE-END*/`). |
| `src/view-template.html` | The view's HTML, CSS and JS. |
| `src/defaults.json` | Embedded snapshot: the Cortex van list (by vendor column), route commitments W50–W09, Fleet P&L W40–W48. |
| `test/` | `run-all.sh` (rebuild + all tests + screenshots), `engine.test.js` (28 Node tests, incl. the server notes round trip and the Both roll-up), `ui-test.js` (51 headless-Chrome checks, incl. a fresh page load against the same fake server), `build-defaults.js` (re-derive the fleet from a new van-list CSV), `shots/`. |

## What the tool does
For each station and each week from W50 to W10:
- **Inputs you can edit**, which are highlighted in yellow once changed:
  - routes, authorized routes, EFR allowance and supplemental, per week
  - sweeper % (default 5), spares (2), shop allowance (6 at DII5, 3 at DII4), the look-ahead window (4 weeks), and **keep vans EFR pays for (on by default)**
  - vendor all-in weekly costs: Merchants $312.51, Budget $319.95, LMR $188.45, and leases
  - insurance per van per day ($12.38, = Fleet P&L $86.66/week) and the free days after activation (30; set 0 for a flat daily rate)
  - PCS rates, from the DII4 card
  - the rental PCS line, **branded $2,070** by default or unbranded $1,200
  - drop order (Budget → Merchants → LMR), Merchants notice period, and the vendor and lead time for adding vans
  - the fleet, by vendor, type and end date
- **Computed weekly:**
  - **EFR** = max(authorized, branded) + allowance + supplemental. Weeks where EFR pays for rentals are shaded green.
  - **Van need** = routes + sweepers + spares + shop vans.
  - The fleet after returns, the gap to need, returns and adds, paid rentals, **buffer vans and buffer cost** (the vans in need above EFR, which Amazon doesn't pay for), Amazon pay, fleet cost, net, and the comparison with keeping today's fleet.
- **Return schedule:**
  - Budget goes first, then Merchants, then LMRs. Within each vendor, the earliest end date goes first.
  - Branded and owned vans never go back.
  - Vendor leases go back only in or after the week their end date falls in.
  - A van goes back only if it isn't needed in the next N weeks **and Amazon isn't paying for it**: with *Keep vans EFR pays for* on (the default), the fleet never drops below the larger of van need and EFR over that window.
  - Each return shows what it saves per week: vendor rent + insurance − any PCS pay lost.
  - Merchants returns come with a call-by date (2 business days' notice) and a PAVE audit reminder. Budget and LMR returns are day-of.
- **Acquire signal:** a banner flags any week where need exceeds the fleet, with how many vans to add and the order-by date.
- **Fleet P&L:**
  - Past weeks come from the Fleet P&L sheet (DII5 W40–W48), recomputed with the current PCS, vendor costs and insurance ($/day × 7 × the sheet's "vans on insurance"). The sheet's own net is shown alongside for comparison.
  - It then shows the plan weeks, the station total, the combined total for both stations, and the savings against keeping today's fleet.
- **Repair or return:** a calculator that takes the damage bill, your repair cost, weeks in the shop, the van's rent and whether it is on the return schedule, and gives a recommendation and the break-even number of weeks. LMRs are flagged as not self-repairable under the Fleetshare terms.
- **Notes** per station or per week, with the time (no author). They are saved on the server straight away, without touching the plan version, so they never conflict. A note that starts with = + - or looks like a date is stored as plain text. A half-typed note is kept in the browser until it is added.
- **Both stations** (12/10 update): a read-only roll-up that sums routes, authorized, allowance, EFR, van need, fleet, returns, adds and every dollar for DII5 + DII4 per week. Each station keeps its own PCS card and costs; returns/adds are tagged with their station; the weekly table flags where one site's spare or returning vans could cover the other's adds (not assumed in the dollars). `VP.combine` / `VP.combinePast` in `src/engine.js`.
- **Reset to defaults** per station, a "last saved at / version" line, and a **version check**: a stale tab gets a "someone saved a newer version" banner with *Load their version* / *Save mine over it*, and never overwrites silently.

### How the savings figure is calculated
- **Baseline:** keep every van you have today for W50–W10: no returns, no adds, and rentals and leases are assumed renewed when they end. Both fleets see the same routes, EFR and PCS rates each week.
- **Profit for a week** = what Amazon pays (PCS rate for each van Amazon pays for, in EFR order) − vendor rent − insurance.
- **Saved** = the plan's profit − the baseline's profit, summed over W50–W10. Lost PCS pay on returned vans is netted out (`Change in Amazon PCS pay`); the old method also did this. The breakdown is shown in the tool: **PCS change + rent no longer paid + insurance no longer paid**.
- Net profit is what drives the number: Amazon pays for far fewer vans after peak (EFR falls to 55–60 at DII5), so keeping 107 vans loses about $13–15k a week at DII5, and the plan removes most of that.
- With the old settings (flat $86.66/van/week on every van, returns not limited to unpaid vans) the same engine gives $256.8k, matching the earlier $257k.
- With insurance at $12.38/day and the 30-day free period, and keeping vans Amazon pays for: **$258.0k for both stations ($156.4k DII5, $101.6k DII4).** At the under-counted $9.62/day it was $245.6k.
- With these defaults the plan's net profit for W50–W10 is $34.5k at DII5 and −$1.7k at DII4 ($32.8k together). Keeping today's fleet: −$121.8k and −$103.3k.

### Data flow
- **GET `?action=vans`** reads only. It returns:
  - Ops Center Data → `Weekly Routes` (weekly totals, shown for reference)
  - an optional `Route Commitments` tab (Station, Week, Routes, Authorized, Allowance, Supplemental), which overrides the embedded commitments
  - an optional `Van List` tab (paste of the Cortex Vehicles export, same headers as `van-list.csv`), which replaces the embedded fleet. Keep the `ownershipStartDate` column: it sets each van's free insurance days
  - Fleet P&L → `DII5 P&L` / `DII4 P&L`, the last 9 weeks with vans present

  If any of these is missing, the embedded 12/7/2026 snapshot is used.
- **GET `?action=vansState`** returns the saved state and the notes.
- **POST `{type:'vansState', baseVersion, data:{stations}}`** (`by` is accepted but optional and not shown) saves under a script lock. It returns `{ok:false, conflict:true, current}` if `baseVersion` is behind.
- **POST `{type:'vansNote', op:'add'|'delete', …}`** adds or deletes a note under the lock.
- **Storage:** a new **"Van Planning"** tab in BRDZ Ops Center Data, created on the first save. A1 holds the state JSON (only the overrides each station has changed). Rows 3 and below hold the notes (id, station, week, author, at, text).

## Deploy steps (when Clifford says go)
1. **Apps Script:**
   1. Open the Ops Center web-app project, signed in as clifford.stumme@gmail.com.
   2. Click **+ → Script** and name it `VanTool`. Paste in `apps-script.gs`.
2. **Hooks:** in the existing `doGet`, right after its key check, add:
   ```js
   if (e.parameter.action === 'vans')      return vanToolGet_(e);
   if (e.parameter.action === 'vansState') return vanToolStateGet_(e);
   ```
   In the existing `doPost`, after it parses the body and checks the key, add:
   ```js
   if (body.type === 'vansState') return vanToolStatePost_(body);
   if (body.type === 'vansNote')  return vanToolNotePost_(body);
   ```
3. **Grant access:**
   1. Run `vanToolSelfTest` once from the editor. It only reads.
   2. Approve the Sheets permission. The Fleet P&L sheet must be readable by the same account.
   3. Check the log: it should show weeklyRoutes > 0 and pastPL DII5 = 9.
4. **Deploy:**
   1. Go to **Deploy → Manage deployments**, edit the existing deployment, choose **New version** and deploy.
   2. Do **not** create a new deployment. Keeping the existing one keeps the `/exec` URL the same.
5. **Squarespace:**
   1. Open `/operations-center` in the editor.
   2. **First copy the live Ops Center block's code into a backup.** The 12/6 backup is stale.
   3. Add a **new Code Block below** the existing block, and below the Driver Performance block if that one is installed.
   4. Open `planning-vans-view.html` and set `VP_URL` and `VP_KEY` to the same values the existing block uses.
   5. Paste the file into the new block and save.
6. **Check:**
   1. Go to Planning: a **Van Planning** tile should appear before "More tools".
   2. Open it, and change one number. The line should read "Last saved … v1", and the **Van Planning** tab should appear in Ops Center Data.
   3. Toggle DII4/DII5 and check the view follows.
   4. Add a note.
7. **Roll back:** delete the new Code Block. Optionally, remove the four hook lines and redeploy. The "Van Planning" tab can stay, or be deleted.

**Optional, to keep it fresh without code changes:**
- Paste each week's Cortex route commitments into a `Route Commitments` tab.
- Paste the Cortex Vehicles export into a `Van List` tab.

The tool picks both up on reload.

## Defaults and assumptions to confirm
- **DII5 PCS is still missing.** DII5 uses the DII4 card (printed 9/28/2026) until it's found. Every rate is editable.
- The rental PCS line is **branded $2,070** ($483.00/wk), per Clifford. Unbranded $1,200 is a toggle.
- **The fleet comes from the vendor column of `van-list.csv`** (`ownershipType` / `vehicleProvider`):
  - **DII5:** 44 branded (35 Rivian, 7 standard/XL, 2 CDV), 55 Merchants rentals, 2 Budget rentals, 3 Merchants leases (ending 12/31, 1/28 and 2/27), 2 LMRs, 1 owned (Bat Van). Total 107; 7 grounded.
  - **DII4:** 16 branded, 14 Merchants rentals, 12 Budget rentals, 3 Budget leases (ending 1/28, 1/31 and 2/1), 3 LMRs. Total 48; 3 grounded.
- **Vendor leases:**
  - They are paid at the PCS "DSP leased van" line ($1,200/mo).
  - Their cost is assumed equal to the same vendor's rental all-in. This is editable; there is no lease invoice yet.
  - They can be returned only at their end date. After that date they are treated as extended until the plan returns them.
- **Rental end dates** set the return order within each vendor. They don't force a return: rentals are treated as renewable.
- **"Keep vans EFR pays for" defaults to Yes** (Clifford: "if Amazon is paying for a van, let's keep it around"). Returns only cut vans above max(van need, EFR). An Amazon-paid rental earns $483/wk against $312.51 rent + $86.66 insurance, so it still nets about +$84/wk; an unpaid rental costs about $399/wk. Switch to No to return down to van need.
- The shop allowance is 6 at DII5 and 3 at DII4. These match the current grounded counts: 6 grounded LP vans at DII5 (the 7th grounded van is a Budget rental), and 3 at DII4. The 7-week averages are 7.1 and 5.0.
- W10 has no Cortex commitment yet, so it carries W09 forward and is marked "carried".
- **Insurance: $12.38 per van per day** ($86.66/van/week, the Fleet P&L rate), free for the first 30 days after a van is activated. **Clifford confirmed on 12/7/2026 that $12.38/day is the actual number.**
  - The $9.62/day figure derived from the Pekin endorsements under-counts (see below). It is kept only as a note.
  - Email source: Pekin Insurance commercial-auto policy 006521161 endorsements, emailed by Moriah Williams (High Street) to Clifford on 12/1/2026, subjects "Endorsements: Big Red Logistics 006521161 Changes 10/28, 10/29, 10/30, 10/31, 11/1, 11/6, 11/7, 11/8/26" and "Endorsements: … D-4391, 0235, 6250 11/7/26; A-10 vans 11/9/26; D-5053 11/13/26; A-1212, 8478, 8588 11/15/26". Rate = pro-rated additional premium ÷ vans added ÷ days left in the term (to 9/3/2027). Pooled across 8 add endorsements it is $9.62; the range is $8.71–$10.57. It doesn't account for something (possibly taxes, fees, surcharges or another coverage billed separately). Workings in `/workspace/brdz-planning-notes/insurance/rate-derivation.md`.
  - The emails show one combined premium per endorsement (no split between liability and physical damage).
  - **Free period:** the agent schedules short-term rentals on the policy only after they pass 30 days. Each van's activation date is the `ownershipStartDate` from the Cortex van list (DII5: 17 of 107 vans are in their free 30 days on 12/7, 90 are paying; the sheet showed 91 insured in W48). Vans the plan adds get the 30 free days from the week they arrive. Branded and owned vans (all activated before August 2026) are treated as paying. A returned van stops costing insurance (the carrier issues a return premium). Set "Free insurance days" to 0 for a flat daily rate.
  - Rolling a rental over to a fresh van would restart the free days; the tool doesn't model that.
