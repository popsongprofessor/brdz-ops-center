# EDV on-demand refresh (Charge refresh + Refresh map): watcher runbook

Clifford's rule (Dec 12 2026): the morning build stays the only SCHEDULED FleetOS pull. Everything else happens only when someone presses a button on the EDV Mileage Map page (`#/dispatch/edv-map`):

| Button | Mode | What Lucy does | Typical time |
| --- | --- | --- | --- |
| **Refresh charge status** (primary; also reloads the sheet) | `charge` | Rivian FleetOS ONLY. Rewrites today's row's `charge` + `recommend`; routes, planned miles, route centers, miles-file ids, Cortex time, builtAt, revision are kept byte for byte. | 2–5 min |
| **Refresh map** (fail-safe, only if the scheduled pull failed; also shown when today's map is missing) | `full` | The whole morning pipeline: Slack miles file + Cortex routes/fleet + FleetOS + sign-out sheet. Rebuilds today's row, or creates it if it does not exist yet. | 5–15 min |

The page's own 5-minute auto-reload only reads the sheet, and only while today's report is still missing; once today's report is loaded it stops (dispatchers use the Refresh buttons). It never requests anything.

## How a request travels (no Apps Script, no key, nothing for Clifford to deploy)
page button -> the existing anonymous Google Form "BRDZ Late RTS requests" (all-text fields) -> a row on the `Requests` tab of **BRDZ Late RTS Requests** (`1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk`) with `type=edv-refresh`, `station=DII5|DII4`, `mode=charge|full`, `client_epoch` = click time (ms).
The Late RTS watcher only looks at `type=refresh`, so it ignores these rows (and the EDV watcher ignores Late RTS rows).
Lucy answers on the **RefreshStatus** tab of **BRDZ EDV Data** (created Dec 12 2026; header `request_id, station, date, mode, status, status_at_iso, detail`; link-shared like the other tabs). The page reads it and shows the status/detail. Append only, last row per `request_id` wins. Never write to the Requests sheet.
Same trade-off as Late RTS and DVIC: the Form URL is in the page source behind the Operations Center password; a forged request can only queue one more refresh (rate-limited by the cooldowns below).

## The watcher routine (every 5 minutes, 7:00 AM–9:55 PM ET; silent unless something runs or fails)
1. `node pipeline/edv-charge-request-check.js` (gviz reads only, no browser). If it prints a `write_range` for RefreshStatus, run it exactly as printed (append only, `parseInput` false).
2. Exit **2** = `RESULT: NOTHING TO DO` -> stop, silent. (Also silent when it only wrote done/expired/rejected/merged/failed rows.)
3. Exit **0** = `RESULT: RUN  CHARGE=<stations|->  FULL=<stations|->`. A station is in exactly one list. **Full supersedes charge**: if both modes are open for a station it is in FULL and its charge requests are already marked `merged`. Duplicate clicks are already folded into one run; every request id was marked `running`.
   Take the shared browser lock once for the whole run: `node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job edv-refresh --wait-min 10` (background; "LOCK TIMEOUT" = nothing taken -> `edv-refresh-mark.js <ST> failed --detail "the browser was busy; try again"` for each station, stop). Release it with `release --job edv-refresh` when done (also on failure).
4. **CHARGE stations (FleetOS only)**
   1. `node pipeline/edv-charge-prep.js <ST> [<ST2>]` (one FleetOS read serves both stations). Exit 4 / "NOTHING TO REFRESH" = no map row today -> mark `failed` ("no map yet; if the scheduled pull failed, use Refresh map").
   2. Run the browser brief `runs/<date>/EDV-CHARGE-BRIEF.md` (FleetOS tracker only; never Slack, Cortex or Discord). Limit 10 min.
   3. `node pipeline/edv-charge-post.js <ST>`. Exit 0 prints `write_range` for the station tab: run it as printed (overwrites today's row; revision and builtAt stay). Exit 4 = REFUSED (sign-in page, partial FleetOS read, nothing newer, ...): write nothing, then step 6 with the printed reason.
   4. `node pipeline/edv-charge-post.js <ST> --verify` must print VERIFIED.
5. **FULL stations** (the morning pipeline, `ROUTINE.md` steps 1–6, for the listed stations only)
   1. Slack (read only): find today's miles file(s) (DII5 `BRDZ_Sendout_<date>.xlsx` in #dii5-brdz; DII4 every same-named `BRDZ Wave Sheets <MM-DD-YY>.xlsx` in #ext-dii4-brdz, newest with EDV miles wins).
   2. `node pipeline/edv-prep.js --file "<ST>=<fileId>|<name>|<postedAt>" ...` -> run `runs/<date>/EDV-BRIEF.md` (Slack download, Cortex routes if no Late RTS pre snapshot, Cortex vans, FleetOS) -> read the sign-out TODAY tab when `edv-post.js` asks (exit 3).
   3. `node pipeline/edv-post.js <ST> --force`. `--force` is required (otherwise "already published"). Same miles file = revision stays the same (no "Update N" note); a newer file = revision + 1. Exit 0 -> run the printed `write_range` (overwrites today's row, or appends the first row when none exists). Exit 7 NOT YET (no CX miles file posted) -> step 6 `failed --detail "Amazon has not posted today's miles file yet"`. Exit 4 -> step 6 with the reason. Exit 3 -> read the sign-out tab, run again.
   4. `node pipeline/edv-post.js <ST> --verify` must print VERIFIED; then `node pipeline/edv-post.js --cleanup`.
6. Close out every station you touched (append-only write_range as printed):
   - success: `node pipeline/edv-refresh-mark.js <ST> done`
   - problem: `node pipeline/edv-refresh-mark.js <ST> failed --detail "<plain reason, counts and codes only, no secrets>"`. The page shows the reason; for a failed charge refresh it points to Refresh map.
7. `node pipeline/edv-charge-post.js --cleanup` (charge runs), release the browser lock.
8. Tell Clifford in chat ONLY for a failure he must act on (for example "FleetOS sign-in needs Clifford", a missing miles file after a Refresh map). Nothing else is reported.

## Built-in guards (edv-refresh-lib.js `CFG`)
- Charge refresh refused if FleetOS was read less than 5 min before the click (message shows when to try again). Refresh map (full) refused if the map was built less than 10 min before the click.
- Unanswered requests expire after 30 min (charge) / 45 min (full); a run that stays `running` for 25 / 50 min with no new data is marked `failed`.
- A new click waits (stays queued) while another refresh for the same station is running; the next 5-minute tick picks it up.
- Charge refresh needs today's row WITH charge data; otherwise it is rejected with "if the scheduled pull failed, use Refresh map". No-route days are rejected.
- Charge post refuses a FleetOS read that is not newer than the published one, or that matched fewer than 70% of the vans in the morning build (a FleetOS page missing); the earlier numbers stay on the map.
- Never post to Slack/Discord, send texts, or print passwords/keys. FleetOS sign-in only through the vault secure-fill; a 2FA/captcha stops the run ("FLEETOS SIGN-IN NEEDS CLIFFORD").

## Files
`pipeline/edv-charge-request-check.js` (watcher check), `edv-refresh-lib.js` (planner), `edv-charge-prep.js` (FleetOS-only brief), `edv-charge-post.js` (rebuild charge + recommend, --verify, --cleanup), `edv-refresh-mark.js` (done/failed status rows), `edv-post.js` (`--force` same file keeps the revision). Tests: `test/refresh.test.js`, `test/refresh-ui.test.js`.
