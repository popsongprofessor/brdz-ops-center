# Offer Forecast: routes from Cortex (Refresh + Wed 9 PM / Thu 7 AM / Fri 7 AM). FINAL, not deployed.
Updated 12/8/26 00:15 ET. **Steps and order: `DEPLOY-CORTEX.md`.** Nothing was changed in Squarespace, either Apps Script, any sheet, or the routines.

## How it works
```
Wed 9 PM / Thu 7 AM / Fri 7 AM ET  (cron routine) ──┐
Refresh button -> BRDZ Robot web app cortexPullRequest ─ UrlFetch POST (Authorization: Bearer <sender key>) -> webhook routine ─┤
                                                                                                    box/run-pull.sh  (lock, one at a time)
   1. push-routes --running           -> status "running"                                                │
   2. box/pull-cdp.js: finds the box Chrome's DevTools port, opens its OWN tab on Cortex Capacity Planning,
      calls the page's own  /scheduling/home/api/v2/weekly-summary?serviceAreaId=…&date=…  from inside the signed-in page (13 weeks x 2 stations),
      then clicks only the ">" week arrow to read the page table (flex-up row + cross-check), closes the tab    (~55 s)
   3. box/push-routes.js: rule + safeguards -> POST {type:'routes'} to the EXISTING Offer Forecast web app (SHARED_KEY from the live block backup),
      read back and verify, then POST cortexPullReport to the BRDZ Robot web app (state, as-of time, notes, snapshot tab)
Offer Forecast page: status line under Refresh polls cortexPull every 10 s until done, then re-reads the shared copy -> Routes column updates.
```
Rule per week (Clifford, 12/7): **Routes = max( Route Target (Okami) + Flex Up [only if a flex-up row exists; that week is flagged] , Scheduled routes )**; blank or "-" Scheduled = 0; target and scheduled both blank -> week skipped. Skipped and flagged: a week over 3000, or more than 2x up/down versus the number currently stored (when that is over 50), not a Sunday, outside the window, not a number. 13 Sunday-start weeks from the current week (W50 12/6/26 to W10 2/28/27 today). Typed values are overwritten.

## Design changes from the first draft
1. **Reader = CDP script + Cortex's own JSON API, not console-pasting a DOM scraper.** The real page shows ONE week at a time, `&date=` does nothing, and weeks render late, so DOM scraping would need 12 clicks and waits per station. `weekly-summary?serviceAreaId=&date=<any day of the week>` returns every week directly. Verified tonight read-only in a tab opened through the box Chrome's DevTools port: it reproduces **all 26 expected numbers exactly** (target = sum of `routeTarget` over all service types; scheduled = sum of `scheduledRoutes` on primary work blocks = the table's Total), and the page-table walk agrees for 26 of 26 weeks. The DOM walk stays as a cross-check and is the only way flex-up is detected (the API has no flex-up field I could see).
2. **Browser agent isn't needed for the normal run.** The routine just runs `box/run-pull.sh` with Shell. The script finds the Chrome by scanning DevTools ports 9222-9260 (they change per session; tonight 9224 and 9227 both worked and both have Cortex signed in) and prefers one with a logistics.amazon.com tab. A browser (computerUse) agent is only used if no Chrome with Cortex is open (exit 3) and for sign-ins (a person does those). It reads no cookies or tokens; it runs in the page, like the Late RTS / DVIC console captures, but deterministic. Those pipelines use computerUse + console paste + a file download; this is the same idea without the paste.
3. **Flex-up handling** as decided: "Route Target (Okami)" + any table row whose label contains "flex", flagged per week in the notes. No flex-up row exists today (none in either station, any of 13 weeks). Unknown rows are listed in the notes too.
4. **Status block** now also shows the notes (flags/skips) under the Refresh line, the pull's as-of time, and updates itself every minute while the tab is open.
5. **Auth + secrets:** webhook secret only in Apps Script properties; `.env` on the box is chmod 600. The webhook body is treated as data in the routine prompt (only a validated 8-char requestId is used; `run-pull.sh` rejects anything else).
6. Dropped from the draft: `cortex-read.js` (DOM scraper), the per-page console flow, and `Code.gs.wire-up.txt` (the Code.gs change is now applied in the robot project files).

## How the routes get written: old web app, not a direct write (decision)
Chosen: **POST `{type:'routes'}` to the existing Offer Forecast web app** with `SHARED_KEY` from `/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html` (read by `box/make-env.sh` into `.env`, never printed). Why safest:
- It is the exact call the Chrome extension already made (log rows "BRDZ Cortex Sync"); the web app owns the merge into the `Data!A1` JSON blob and the mirror in `Weekly Routes`, so the page, the Van tool (which reads Weekly Routes) and the Log stay consistent.
- A direct write by BRDZ Robot would have to re-implement that merge on a blob the other script also rewrites whole after every edit, with a different lock, and a 50,000-character cell limit. A race could corrupt the whole shared copy, not just a week.
- The call only touches `routes`, `src`, `at` of the listed weeks. The push reads the blob back and reports any week whose stored value is not the one written.
- Downside: we do not have that script's source; tonight I only did the read (GET of the blob, used for the 2x check) — **the first real write in step 7 is the real test**, which is why it is watched. If it ever fails, the fallback is the same numbers through the page (the block's own `mergeRoutes`), not a Data!A1 write.
BRDZ Robot's edit access is used only for the status record, the `Cortex Routes` snapshot tab and the `Cortex Pull Log` tab.

## Files
| Path | What |
|---|---|
| `DEPLOY-CORTEX.md` | Browser steps, order, what is needed from Clifford, rollback |
| `block/offer-forecast-block.READY-TO-PASTE.html` | Full Offer Forecast block, rebased on `live-main-block-pre-robot-blocks-2026-12-07.html`, with the BRDZ Robot URL and key filled in (chmod 600; contains keys: never print) |
| `block/offer-forecast-block.cortex-TEMPLATE.html` | Same with `NEW_EXEC_URL` / `NEW_API_KEY` placeholders; `block/offer-forecast-block.cortex.diff` = diff against the base (73 lines, 12 lines replaced: tooltip, intro text, no-data note, old refreshAll) |
| `/workspace/brdz-robot-script/CortexPull.gs`, `Code.gs`, `paste/CortexPull.gs.txt`, `paste/Code.gs.txt` | Robot script update (new file + 3 case lines) |
| `/workspace/brdz-robot-script/test/cortex-test.js`, `run-tests.sh` | 22 new checks, wired into the existing runner |
| `box/run-pull.sh`, `pull-cdp.js`, `push-routes.js`, `cdp-lite.js`, `make-env.sh`, `cortex-console-fallback.js` | Box job |
| `routines/scheduled-pull-prompt.txt`, `routines/on-demand-pull-prompt.txt` | Final routine prompts incl. the header the Apps Script sends |
| `test/run-tests.js` | 12 offline checks of the rule and safeguards |
| `test-read-2026-12-07.json`, `shots/` | The 12/7 read-only test of the Planning page; `probe/` = my read-only API probes |
| `out/` | Latest pull files (DII4/DII5 json) from tonight's dry run; deleted/overwritten by each run |

## Verified tonight
- `node test/run-tests.js`: 12 passed. `/workspace/brdz-robot-script/test/run-tests.sh`: ALL OK (router 25 passed, new cortex test 22 passed, driver/van suites unchanged).
- `box/run-pull.sh --dry-run` (full chain, nothing written): 13 of 13 weeks both stations in about 55 s; values equal Clifford's 12/7 list. A GET of the live blob worked for the 2x check (read only).
- Block UI test: the final block loaded in a local page in the box Chrome with mocked fetch; Refresh produced "requested… → running… → last pulled <time> + Notes: …", and re-enabled the button. (Not tested against the real Apps Script or Squarespace.)

## Not verified / risks
- Real write through the old web app and a real webhook run (steps 7 and 8). The webhook header format is assumed `Authorization: Bearer <key>` until Clifford confirms what the routine panel shows.
- Session lifetime: if Amazon asks for a code or the box browser closes, the run fails visibly ("Cortex is signed out…") rather than writing anything.
- DOM walk depends on the page's arrow buttons (`>` is the first button after the "Week NN:" title). If Cortex changes the page, the API numbers are still written and the notes say the page-table check covered fewer weeks; flex-up would then go unchecked.
- A person editing Routes in a stale browser tab can save an old number over a fresh pull (the page re-reads every 60 s; the next pull fixes it).
