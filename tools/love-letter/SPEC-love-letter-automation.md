# SPEC: Love Letter Builder automation (for Puddleglum)

Owner: Clifford Stumme (BRDZ DSP; DII5 = Eastern, DII4 = Central). Requirements dated Dec 14 2026 (his message t17u). Written Dec 14 2026 from code and files only; no browser was driven and nothing was changed.
Builder lives at: /workspace/love-letter-design/site (src/engine.js, src/view-template.html, build.js, test/). Live route: /operations-center#/dispatch/love-letter.

## 0. Goal and rules
- Make both letters as automated and preset as possible. Every auto-filled field stays editable. No "override" checkbox anywhere.
- The builder stays read-only and posts nothing. Dispatch still presses Copy for Discord. Output text format stays exactly as today unless this spec says otherwise.
- Keep the existing field-source model in engine.js: applyLive() fills only fields dispatch has not touched; setField() marks a field "dispatch"; useLive() is the "Use <source> value" undo. That model is the whole "editable, no override box" answer. Keep the green Live badge, "<source> says N" hint and "Use it" link.
- Data reaches the page only through link-shared Google Sheets read with gviz CSV (existing pattern). No keys, no secrets, no phone numbers, no transporter ids on any sheet or page. Driver names are allowed where Late RTS already publishes them.
- Cortex stays read-only for every new capture (never Save, Submit, Assign, Edit). New browser work goes through the shared browser lock (/workspace/brdz-discord-efficiency/scripts/browser-lock.js) and the CDP library (/workspace/ops-center-build/cdp/cdp-lib.js), like mc-routes.js and capture-onroad.js. Lucy owns and schedules those routines; Puddleglum writes the scripts and hands Lucy the routine text.
- Same rules at both stations. Day = station-local date (DII5 America/New_York, DII4 America/Chicago).
- Drafts stay in the dispatcher's browser (localStorage key brdzLoveLetter:<ST>:<date>). Known limit: two dispatchers on two computers do not share incidents. Not changed in this build (see section 6).

## 1. Existing data the builder already reads (verified in code)
| Source | Sheet / tab | What it has |
|---|---|---|
| Morning Count | BRDZ Morning Count Data 1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs, tab = station. Header: date, update_time_local, update_type, routes, drivers, bud, lead_da, training, van_maintenance, reductions, notes | Counts only. routes = all BRDZ routes (includes TX); lead_da/bud/training = Cortex scheduling shift names. |
| Late RTS | BRDZ Late RTS Data 1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg, tab Snapshots (one row per station+date+mode, chunked json1..json8; engine.pickSnapshot/unpackSnap) | CX routes with driver names, transporterIds, live.behindMin, live.finished, live.rescue, dep. Refreshed every 30 min, on-road window DII5 12:15 PM to 10:30 PM ET, DII4 12:15 PM to 11:00 PM CT (late-rts/pipeline/onroad-lib.js WINDOW). |
| Driver Reminders | same Late RTS Data sheet, tab Reminders (header station,date,compiledAt,status,parts,json1..json4) | Compiled once a day (DII5 about 10:30 AM ET, DII4 about 10:30 AM CT) from the Cortex route-detail capture: per driver, reasons[] of kind pickup / hub / cdf with stop, count, done. |
| Night Roster | same sheet, tab RosterInputs (counts.ore, counts.c0, ...) | Planned counts for the rostered day, written the evening before. Cross-check only. |
| DVIC | BRDZ DVIC Data 1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M, tabs Status, Rows_DII5, Rows_DII4 | Last check only; auto checks end 12:30 PM ET (DII5) and 2:30 PM ET (DII4). |

## 2. Global behavior changes (engine.js + view-template.html)
1. Remove the override feature: delete ovOn, ovPickups, ovHub (LAST_DEFAULTS, counts(), the toggle and the "Override is on" check in checks()). Draft migration in loadDraft(): if an old draft has ovOn = '1', copy ovPickups into the new pickups total and ovHub into the new hub total as src 'dispatch'; then drop the three keys.
2. Replace the read-only "lockPickups" and "lockHub" fields with normal editable fields (see 4.3 and 4.4). Default for each total = the First letter's value (First letter value, edited or live). If dispatch types a different Last-letter total the field turns "dispatch" and a warning (not a block) says "First letter said N". That warning replaces the old override warning.
3. Re-read live data on open, on the existing Refresh live data button, and every 5 minutes while the tool is open and the tab is visible. Show the age of each source ("Late RTS read 9:45 PM ET"). If the newest Late RTS snapshot is older than 45 minutes and any CX route is unfinished, show a yellow warning next to every Late-RTS-derived field.
4. Live data never overwrites a field dispatch edited (already true). Add "Use live value" for every auto field (extend the existing useLive pattern; no checkbox).
5. New button on the Last letter: Run Last Love Letter logic (see 4.11). Existing Refresh live data stays.
6. Remove the pace calculator (pacePanel(), calc state, the data-ll-calc inputs, tests that cover it).

## 3. FIRST LOVE LETTER
| Field | Behavior | Data source (confirmed unless marked GAP) | Open |
|---|---|---|---|
| Total routes (routes) | Auto, unchanged. | Morning Count latest routes row (engine.morningFromRows). | none |
| Cycle 0 (c0) | Auto count of TX routes. Editable. | GAP (small). mc-routes.js (/workspace/ops-center-build/cdp/mc-routes.js) already counts tx (route code starts TX) and prints ROUTECOUNT {... "tx":N, "cx":N ...}, but the Morning Count sheet has no tx column and the routine (daily-routines/final/1-mc-*.txt, step H) never writes it. Add: new columns tx and ore appended to the END of the station tabs (the page reads by header name, so appending is safe); Lucy updates both routine prompts to write them from ROUTECOUNT. Use the latest routes row that has a tx value. Evidence it is right: the Dec 11 DII5 8:30 AM row says routes = 14 and the Dec 11 letter says 14 C0. Do not use RosterInputs counts.c0: that counts Cycle 0 shifts (drivers), not routes. | none |
| Lead driver (ld) | Auto = number of Lead DA shifts. Editable. | COVERED. Morning Count lead_da (already wired: firstLiveFields maps ld to lead_da). | none |
| Sweepers (sweeps) | Manual, dispatcher types the count. Unchanged. Last letter cross-checks it against detected sweepers (4.11). | Manual. | none |
| First day training (fdt) | Auto = number of ORE routes (service type contains On-Road Experience, excluding Rider). Editable. | GAP (small). Today fdt comes from Morning Count training = count of Cortex Training shifts, which is not the same thing. mc-routes.js already reads serviceTypeName for every route; add an ore count there and write it to the new ore column. Night Roster already uses the same service-type rule (night-roster/src/engine.js svcGroup: ORE vs ORE Rider). Until the ore column exists, keep the training value but label it "Training shifts, not ORE routes". Show a hint when the two differ. | none |
| VTO spots given (vto) | Manual entry. Unchanged. | Manual. | none |
| BUDs given and BUD note (buds, budNote) | Unchanged. buds auto from Morning Count bud; note manual. | COVERED. | none |
| Pickups (pickups) | Auto count for the day. Editable. | COVERED for the total (see Q2 for what a "pickup" is). Reminders row for station+date: sum reasons of kind pickup across entries (dedupe by stop). Source file/code: pickup-cdf-reminder/pipeline/capture-sniffer.js flags customer-return stops (pickup, pickups task count); compile.js writes the Reminders row. Available after the 10:30 AM compile; First letter is posted about 1:30 PM. DII4 shows 0 for Dec 11 to 14 and its letters say 0/0 pickups, so 0 is normal there. | Q2 |
| HUB stops (hub) | Auto-suggest the count of first-leg / deliver-to-hub stops. Editable; badge says "Suggested". | COVERED as a suggestion. Same Reminders row, reasons of kind hub (capture-sniffer.js hub = firstLegStopFlag or deliverToHubStopFlag; stop 1 excluded). NOT yet validated: captures give hub stops 5, 4, 2, 5 for Dec 11 to 14 at DII5, while the Dec 6 to 10 letters say 5, 6, 6, 8. Different days, so not a proof of a mismatch. Puddleglum: add a test that prints the suggestion next to the dispatcher's number for a week. | none |
| Early call-outs, late call-outs, NCNS, late arrivals | Keep exactly as is (manual text). | Manual. | none |
| Staging, last van, scheduling lines | Unchanged (lastVan keeps its Late RTS suggestion). | Existing. | none |

## 4. LAST LOVE LETTER
Printed line order stays as today except where noted. All fields below keep the dispatch-edit protection from section 2.

### 4.1 Opening line, checklist
- Opening line unchanged.
- Checklist: only change the label of phones. Output and form text: "All phones charging" (key phones unchanged so old drafts keep working). Keep exactly: "Sign-in sheet uploaded", "Rostering/Sign out sheet complete" (Clifford said it is accurate; output text unchanged), "All EDVs Charging". Checkboxes stay manual; nothing is automated here.

### 4.2 Netradyne hits (ney)
- Behavior: auto = today's defect count for this station. Editable. Wording tail ", called and coached" stays.
- Source: GAP, new read-only capture. Nothing in /workspace reads the Cortex Safety Dashboard. The only Netradyne files are weekly 9mo driver-scorecard exports (/workspace/netradyne/*.xlsx), which are not daily. Capture: Cortex > Performance > Safety Dashboard > station > real-time dashboard, today only, read the defect total (Clifford: "the number of defects"). Do discovery first with a network sniffer in the style of pickup-cdf-reminder/pipeline/discover-sniffer.js, then a capture script. Keep a breakdown by event type in the note column if the page shows one.
- Output row (section 5, table LetterStats): metric netradyne_events.

### 4.3 Pickups total / completed
- Behavior: two editable fields. Total defaults to the First letter pickups. Completed is auto. Printed as before: "X/Y pickups successfully completed."
- Source: total COVERED (same Reminders count as the First letter). Completed is a GAP in timing: the Reminders row records each stop's done flag only at the morning compile (a stop is done when its Cortex status is COMPLETE), so it cannot give end-of-day completion. Fix with no new Cortex page: the on-road Late RTS run already opens every CX route's detail (capture-onroad.js, 'stops' mapping, and history STOP_KEYS in onroad-history.js keep only seq, drop, status, pe, ae, tid, rc). Add pk (pickup flag, task count) and hub (hub flag) to the per-stop record using the same rule as capture-sniffer.js, and add to the published snapshot summary: summary.pickups = {stops, tasks, done}, summary.hub = {stops, done}. The page reads them from the Snapshots row. Counting rule for done: stop status COMPLETE. Stops with ATTEMPTED stay not done and are listed in the hint.
- Source for "completed" before this change: none. Until it ships, field is manual with the hint "not captured".

### 4.4 Hub deliveries total / completed
- Same as 4.3. Replace the one-number line "N HUB deliveries completed" with "X/Y HUB deliveries completed" (Y total, defaults to First letter HUB; X completed from summary.hub.done). Same editable behavior and same GAP/fix as 4.3.

### 4.5 POST DVIC (dvic)
- Behavior: keep the field and the % formatting (dvicText). Auto-fill the percentage. Editable.
- Clifford wrote "post-EVIC"; the Ops Center data is DVIC. The field is the post-trip DVIC % ("100% POST DVIC completed").
- Source: PARTIAL, needs a late check. The DVIC checker already computes, per station, vans with a post-trip: dvic-check.js van mode counts closedVans (a POST_TRIP_DVIC started at or after the van's newest pre-trip), open vans and notOperationalVans, from Cortex Fleet (api/vehicles, api/inspection-stats, api/inspections/<VIN>). Two gaps: (a) closed count is not written to any sheet (Status has pre_trips, over90, under90, unavailable, routes, ...; closed vans appear only as Rows_<ST> list = closedVan), and (b) auto checks stop at 12:30 PM ET / 2:30 PM ET, long before post-trips. Add: a late run per station (Lucy routine, about 10:00 PM local; confirm with last-route times) that writes one LetterStats row (section 5) metric post_trip_pct with value = closed / (open + closed) x 100, rounded to whole percent, total = open + closed, note = "N of M vans". Operational vans only (notOperational vans left out of the denominator; Puddleglum confirms against a real night's DVIRs). Do not change the existing Status/Rows behavior or the DVIC page.
- Clifford asked for the Fleet dashboard's figure. No file in /workspace reads a Fleet dashboard percentage, so this is a GAP. Default is the computed figure above; see Q3.

### 4.6 Packages RTS (rts)
- Behavior: auto = today's packages returned to station for this station. Editable. Tail " - RTS team alerted" stays.
- Source: GAP, new read-only Cortex capture. Nothing in /workspace reads package-level RTS (searched Cortex captures, Late RTS, DVIC, Driver Reminders, Night Roster). Captured route details only carry per-stop status (COMPLETE, ATTEMPTED, IN_PROGRESS, NOT_STARTED), not package counts. Clifford says "pull from Cortex" but did not name the page. Puddleglum: discovery first (sniffer), report the exact Cortex page and response to Lucy before building; record a reason breakdown in the note column if available (real Dec 10 letter says "91 Packages RTS'd due to closed business, customer unavailable, and Unsafe Due to Dog").
- Output row: LetterStats metric rts_packages.

### 4.7 Incidents (incidents)
- Behavior: replace the single textarea with a list. A text box plus an Add button. Add appends the text as a new entry (shown as a row with Edit and Remove) and leaves a fresh empty box focused for the next one. Enter adds; Shift+Enter is a new line. Repeatable all day.
- Draft model: part.vals.incidents becomes a JSON array of strings (keep reading the old plain-text value: split on blank lines or newlines into entries on first load). Printed: heading INCIDENTS, one entry per line; no entries prints N/A, as today.
- Source: manual. No data needed.

### 4.8 Poor pace
- Behavior: list only drivers whose last actual stop is MORE than 60 minutes after their last scheduled stop (strictly greater than 60; engine POOR_PACE_CUTOFF). Format "First L (1h 20m)", longest first, as today. Rescued stops are ignored; use the last scheduled stop the driver still owns. Dispatch can add or edit lines manually.
- UI: remove the pace calculator. Add an Autofill button on the Poor pace group (label shows the count, e.g. "Autofill (3)"). It reads the existing "poor pace candidates for late RTS" list and merges it into the textarea: adds missing drivers, updates times on lines it added earlier, never deletes or rewrites a line dispatch typed or edited.
- Source: COVERED. Snapshots row, routes[].live.behindMin on routes with live.finished = true; engine.liveFromSnapshot() returns this as live.poor and the page already shows it as "Add ticked to POOR PACE". The Dec 13 2026 Late RTS rebuild computes behindMin as the last completed stop's actual time minus the planned time of the same-position stop in the route's own sequence, with rescued stops left out (late-rts/DATA-FORMAT.md "Rescues" and "Rescuer rule"; late-rts-core.js rescueInfo, lines about 497 to 607). That matches Clifford's rule. Per-stop driver ids exist only in captures from Dec 14 on (Dec 13 history has no tid), so Dec 13 and earlier days are not rescue-aware.
- Required fix (found while reading): liveFromSnapshot uses the FIRST name in the route's driver string (driversOf(r)[0]). On a rescued route that can be the rescuer. Example: the Dec 14 1:03 PM ET DII5 capture, route CX309, driver string lists the rescuer first, while live.rescue.primary (the route's own driver) is the second transporterId. Fix: use the name at the index of live.rescue.primary in transporterIds (verify the name order matches transporterIds on several multi-driver routes; if not, add ownName to the published route in late-rts-core.js). Poor pace is attributed to the route's own driver only, never the rescuer.
- Only finished routes autofill. Routes still running and already over 60 min stay in the existing "on road, behind" panel with a note "not final". If the newest snapshot is older than the last route finish, warn (section 2.3).

### 4.9 Sweeps
- Definition (Clifford): a sweeper had no route of their own that day and pulled packages from other drivers' routes. List every driver they swept.
- Output (unchanged format):
  SWEEPS (Sweeper Name)
  → Driver A
  → Driver B
  One block per sweeper; no sweepers prints SWEEPS then N/A, as today. Optional reason in parentheses stays dispatch-typed (the letters use "(Pace)" and "(late start)"); never invent a reason.
- Data: see 4.11 (shared derivation).

### 4.10 Rescues
- Definition (Clifford): someone with their own assigned route who also pulled MORE THAN 2 packages from someone else's route. Output unchanged: "Rescuer → Driver". Several rescuers of one driver can print "A / B → Driver" as in the Dec 6 letter.
- Threshold constant RESCUE_MIN = 2, rule is strictly greater than. Unit: stops until Q1 is answered (see Q1).
- Consistency check (replace the old one in checks()): SWEEPS count on the First letter vs sweepers detected; warn, never block.

### 4.11 Detection logic and the button (sweeps + rescues)
- Source: PARTIAL. Late RTS already knows who took stops: late-rts-core.js rescueInfo() builds live.rescue = {separable, primary (own driver transporter id), stops, done, by[] (rescuer NAMES)} on every multi-driver route, from per-stop driver ids that capture-onroad.js keeps (stop.tid, stop.rc). Real example in the Dec 14 1:03 PM ET history: CX309, 23 stops taken, by = one name. Gaps in the published data:
  1. by[] is names only, no per-rescuer stop count. Change rescueInfo to publish by as objects {tid, name, stops, done}. Keep names working for existing pages (also publish byNames).
  2. To decide sweeper vs rescuer the page needs to know which drivers had their own route. Publish summary.ownTids = every transporter id that is the own driver of any BRDZ route that day, INCLUDING TX and AmFlex routes (the snapshot leaves them out today, so a TX driver who later rescues would look like a sweeper). Ids stay in the Snapshots JSON as they already do (routes[].transporterIds); no names or phones are added.
  3. live.rescue.separable = false when a capture has no per-stop driver ids (before Dec 14). Page then shows "No rescue data for this day" instead of empty lists.
- Rule (pure function in engine.js, unit-tested): for every route R with live.rescue.separable, for every by[i] with tid T != primary(R): add stops to pulled[T][R]. Then T is a sweeper if T is not in ownTids; otherwise T is a rescuer if sum(stops over all routes) > RESCUE_MIN. Victim name = the route's own driver (see 4.8 fix). Sweepers: list every victim, one line each (a sweeper with 1 stop is still listed). Rescuers with 2 stops or fewer are left out and shown in a collapsed "Below threshold" note. Wrong-route swaps are already handled upstream (correctWrongRoutes); do not re-handle.
- RECOMMENDATION (the "auto-add or button" choice): use the button, plus a live preview.
  - Passive: while the tool is open, the Sweeps and Rescues boxes show a small "Detected so far: N sweepers, M rescues" line and a collapsible preview of the lines. Nothing is written into the letter text without a click.
  - Active: one button, Run Last Love Letter logic. It re-reads all sources, then fills every Last-letter field dispatch has not touched: pickups and hub completed, POST DVIC, RTS, Netradyne, poor pace (Autofill logic), sweeps, rescues. It prints a short result: what filled, what was skipped because dispatch edited it, what is missing and why (for example "Netradyne not read yet"). Running it twice is safe: same merge rule as Autofill (add or refresh machine lines, never touch dispatch lines).
  - Why a button: these lists are only final after the last route finishes, near midnight, and dispatch edits the text. Silent auto-adding all day would put half-finished lines in the box and fight edits. The numbers (counts, percent) refresh passively with the 5-minute re-read because they are single editable values with a Use live undo.

## 5. New data row layout (one tab for the new Cortex numbers)
New tab LetterStats in BRDZ Late RTS Data (1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg), already link-shared and read by the page. Columns: station, date, metric, value, total, asOf_iso, source, note. One row per station+date+metric; each routine replaces its own row (read the tab first, update or append; Sheets connector, valueInputOption RAW so values stay text, no extra tab). Metrics: netradyne_events, rts_packages, post_trip_pct. Counts and percentages only; no names, ids or phones. Page: gviz query where A = '<ST>' and B = '<date>'; show asOf next to the badge. Lucy creates the tab (Puddleglum writes header + routine texts).

## 6. Pipeline changes, in build order (Lucy runs them; Puddleglum writes scripts, tests and routine text)
1. Late RTS (/workspace/ops-center-build/late-rts/pipeline): per-stop pickup/hub flags; summary.pickups, summary.hub, summary.ownTids; rescue.by objects; own-driver name on routes. Extend the history STOP_KEYS. Do not change published behindMin math. Existing tests must still pass.
2. Morning Count routines: add tx and ore columns (append at end). One-time header edit by Lucy on both station tabs; routines 1-mc-DII5.txt and 2-mc-DII4.txt step H.
3. DVIC: late-evening post-trip run writing LetterStats post_trip_pct. First tryout in practice, compare to a hand count.
4. Netradyne: discovery, then daily capture (refresh every 30 min during 12:00 PM to the end of the on-road window; the real-time page already shows "today"). Writes LetterStats netradyne_events.
5. RTS: discovery of the Cortex page, then capture. Writes LetterStats rts_packages.
6. On-road window: the Last letter is posted about midnight (Dec 7 letter 11:53 PM). The window ends 10:30 PM ET / 11:00 PM CT, so late routes after that are not seen. Ask Lucy to run until all routes are finished or 1:00 AM local, whichever is first. The page shows data age either way.
7. Page (Puddleglum): all of sections 2 to 4. Rebuild with node build.js into love-letter-codeblock.html (same tile, same route, same #ll-root, one Code Block, no new globals). Lucy pastes it, as in HANDOFF-PUDDLEGLUM.md. Rollback: previous codeblock.
Not in this build: shared incidents across computers (needs a Form + sheet like Late RTS; ask if wanted), auto-ticking EDV charging / phones, automating early or late call-outs, NCNS, late arrivals or VTO.

## 7. Tests (extend test/engine.test.js and test/ui.test.js; fixtures in test/fixtures)
- Engine: pickups/hub total and completed lines; old drafts with ovOn migrate; checklist label; incidents array (add, edit, remove, old text value); poor pace strictly > 60, rescued stops excluded, rescuer never named, merge never deletes dispatch lines; sweeper vs rescuer rule with ownTids (incl. a TX driver), RESCUE_MIN boundary at 2 and 3 stops, separable false; counts() and checks() with no override.
- Fixture from the real Dec 14 1:03 PM ET DII5 history capture (route CX309) for the primary-driver case; build a synthetic sweeper case.
- UI: no pace calculator, no override checkbox, Add leaves a blank box, Autofill button count, Run Last Love Letter logic button result text, data-age warning, mobile layout (390 px), console clean.
- Pipeline: unit tests for the new summary fields; capture scripts run only against recorded fixtures (no live Cortex in tests).

## 8. Item status at a glance
| Item | Status |
|---|---|
| Total routes, LD, BUDs, BUD note, staging, last van, scheduling, call-out lines, VTO, Sweepers (First) | Existing or manual, no change |
| Cycle 0 (TX count) | Small gap: tx column in Morning Count |
| First day training (ORE) | Small gap: ore column in Morning Count |
| Pickups total, hub (First letter) | Covered by Reminders row (definition question Q2; hub unvalidated) |
| Pickups and hub completed (Last) | Needs Late RTS summary fields (no new Cortex page) |
| Poor pace + Autofill | Covered by Late RTS; one name-attribution fix |
| Sweeps and rescues | Partly covered; needs per-rescuer stop counts and ownTids |
| Incidents, checklist label, remove override and pace calculator | UI only |
| POST DVIC % | Needs a late post-trip run (computed) ; dashboard figure is a gap |
| Netradyne hits | New Cortex capture |
| Packages RTS | New Cortex capture, page not yet identified |

## 9. Open questions for Clifford (Puddleglum builds the default unless Clifford says otherwise)
- Q1. "More than 2 packages" for a rescue: (a) count stops pulled (works today from Late RTS; the scorecard's "Rescues Given" also counts stops), or (b) count real packages (needs a new per-stop package count in the capture). Default (a).
- Q2. "Total pickups" in the letter: (a) number of customer-return stops (Dec 14 DII5: 6), or (b) number of pickup tasks across those stops (Dec 14 DII5: 9). Default (a). Hub always counts stops.
- Q3. POST DVIC %: (a) computed from Cortex Fleet DVIRs as vans with a post-trip / vans pre-tripped (code exists, needs a late-evening run), or (b) the exact figure on the Fleet dashboard (needs discovery and may not be readable). Default (a).
