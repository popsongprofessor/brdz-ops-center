# Nighttime Rostering — Daily Routine Specs

## 1. `night-roster-dii5`
- **Schedule:** `CRON_TZ=America/New_York 0 17 * * *` (5:00 PM ET, daily; moved from 7:00 PM on Dec 15 2026)
- **Station:** `DII5`

## 2. `night-roster-dii4`
- **Schedule:** `CRON_TZ=America/Chicago 0 17 * * *` (5:00 PM CT = 6:00 PM ET, daily; moved from 7:00 PM CT on Dec 15 2026)
- **Station:** `DII4`

## Shared Run Steps (for `<ST>` = `DII5` or `DII4`)
1. Run `cd /workspace/night-roster && node pipeline/backfill-pace.js`. Write its printed range (and clear range, if printed) to Google Sheet `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg` (`PaceHistory` tab).
2. Run `cd /workspace/night-roster && node pipeline/capture-roster.js <ST>`.
   - Cortex is strictly READ-ONLY.
   - If it exits with code `3` or `4`, retry once.
   - If it exits with code `5`, Cortex needs a sign-in — stop and send Clifford one short message asking him to sign in to Cortex.
3. Run `cd /workspace/night-roster && node pipeline/compile.js <ST>`. Write its printed range to Google Sheet `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg` (`RosterInputs` tab) and verify the written row.
4. Stay completely silent on success (no chat message, no Slack, no Discord). Send one short message to Clifford only on repeated failure or exit code 5.

## Page-triggered compiles (Dec 15 2026)
See ROUTINE-CHANGES-ROUND3.md: the new 'Rostering compile request watcher' (pipeline/roster-requests.js) answers the page's roster-compile requests with capture-roster.js / compile.js --day <roster day>.
