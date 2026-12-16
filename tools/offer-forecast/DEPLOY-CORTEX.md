# DEPLOY-CORTEX.md — Offer Forecast: routes from Cortex (Refresh + Wed 9 PM / Thu 7 AM / Fri 7 AM)
Status 12/8/26 00:10 ET: everything is built and tested locally. **Nothing is deployed** to Google, Squarespace or the routines. Nothing was written to any sheet.
BRDZ Robot web app (already deployed, URL stays the same): `https://script.google.com/macros/s/AKfycbwvtykONXQb6rhHOQiEoTokniKDVl1o2RYVh_r53eMC-XjnaORtNp9NlieV-CGF1j9G/exec`

## What I need from Clifford (everything else is done)
1. **Create two routines** in the app (you said you will): *Cortex route pull (scheduled)* and *Cortex route pull (on demand)*, using the saved prompts in `routines/scheduled-pull-prompt.txt` and `routines/on-demand-pull-prompt.txt` (the text below the `=== SAVED PROMPT` line). Triggers are written at the top of each file: scheduled = cron `CRON_TZ=America/Detroit 0 21 * * 3` and `0 7 * * 4,5`; on demand = `webhook`.
2. **Webhook URL** of the on-demand routine, pasted in chat (it is not the secret) or put in a file.
3. **Webhook secret = the sender key** from that routine's panel. You can't give me the value, so: save it into a file on the box and give me only the path, e.g. `/home/box/secrets/cortex-webhook.key` (one line, `chmod 600`). The browser agent copies it from the file into the Apps Script property with `xclip` and clears the clipboard. It is never printed or typed into chat.
4. **Confirm the header the routine panel says the webhook expects.** The Apps Script sends `Authorization: Bearer <sender key>`. If the panel shows something else (for example `X-Webhook-Key: <key>`), tell me; it only changes two script properties, no code.
5. **Your Squarespace sign-in on your own computer** for step 9 (swap the Offer Forecast block). No other sign-in is needed; the BRDZ Robot Google session on the box is already signed in.
No WEBHOOK placeholder exists in the block: the webhook URL and secret live only in Apps Script properties. The block already contains the BRDZ Robot URL and API key (filled from `/workspace/brdz-robot-script/.api-key`, never printed).

## Order of steps
Do 1 to 8 first (nothing visible changes for anyone), then 9, then 10.

**Step 1 — Box prerequisites (done tonight, re-check):** `/workspace/brdz-offer-cortex/.env` exists, `chmod 600` (4 lines, made by `box/make-env.sh <robot url>` from the live block backup and `.api-key`; never print it). `node test/run-tests.js` and `/workspace/brdz-robot-script/test/run-tests.sh` pass.

**Step 2 — Routines (Clifford).** Create both. Leave the scheduled one **paused** until step 7 is verified, or enable it right after (its first fire is the next Wednesday 9 PM). Send me the webhook URL + secret file path.

**Step 3 — Robot script, add the code (browser agent, signed in as BRDZ Robot, script.google.com project "BRDZ Robot Tools").**
 a. Files list > **+** > Script > name `CortexPull` > paste `/workspace/brdz-robot-script/paste/CortexPull.gs.txt` (same as `CortexPull.gs`). Save.
 b. Open `Code.gs` > Ctrl+A > paste `/workspace/brdz-robot-script/paste/Code.gs.txt`. Save. (Only change: 3 `case` lines in `doGet`/`doPost`, the version string, and header comments; the driver and van routes are untouched.) Move files with `xclip -selection clipboard < file`, then click in the editor, Ctrl+A, Ctrl+V.
 c. Final file list: `Code.gs`, `DriverTool.gs`, `VanTool.gs`, `CortexPull.gs`, `appsscript.json`. No red syntax errors. No new scopes (the manifest already has spreadsheets and external requests).

**Step 4 — Script properties** (Project Settings > Script properties): `CORTEX_WEBHOOK_URL` = the webhook URL; `CORTEX_WEBHOOK_SECRET` = the secret (copy from the file with xclip, paste, then clear the clipboard). Only if the panel header differs: `CORTEX_WEBHOOK_HEADER` (default `Authorization`) and `CORTEX_WEBHOOK_SCHEME` (default `Bearer`; `none` sends the raw secret). Then run **selfTestCortex** in the editor (read-only; it sends nothing): expect both properties "set", "Ops Center Data opens", tabs "not yet created".

**Step 5 — Deploy the new version of the web app (same URL):** Deploy > Manage deployments > pencil on the active deployment > Version: **New version** > Deploy. Do not create a new deployment (that would change the URL). Check from the box (read only, no key printed): `curl -sL "<robot url>?action=ping"` shows `"version":"2026-12-08-cortex"`; `curl -sL "<robot url>?action=cortexPull&key=$(cat /workspace/brdz-robot-script/.api-key)"` shows `"state":"idle"`.

**Step 6 — Box dry run (watched, nothing written):** `/workspace/brdz-offer-cortex/box/run-pull.sh --dry-run`. Passed tonight at 00:04 ET: 13 of 13 weeks for both stations, all values match the 12/7 read below, page-table check agrees every week.
 Expected (target/scheduled → Routes written): DII5 656/623→656, 659/688→688, 425/437→437, 416/-→416, 471, 386, 376, 379, 372, 387, 360, 372, 356. DII4 260/260→260, 266/259→266, 159/154→159, 135, 159, 135, 126, 125, 123, 129, 116, 123, 119.

**Step 7 — First real pull (watched):** `run-pull.sh --trigger scheduled`. Expect `done: DII4 13 of 13 weeks, DII5 13 of 13 weeks`. Then check: (a) `Weekly Routes` tab shows Source "Cortex" and today's date for all 26 rows; (b) `Cortex Routes` tab (new) has 26 rows with an As-of time; (c) `Cortex Pull Log` shows running and done; (d) the Offer Forecast page (after a reload) shows the new numbers; (e) DII4 W50 should now say Cortex instead of Typed. If anything is off: nothing else needs undoing; just fix and run again (each run overwrites the same weeks).

**Step 8 — Test the on-demand path before touching the page.** From the box, POST a request exactly as the button does (the key is read from the file, never shown): `curl -sL -X POST -H 'Content-Type: text/plain' -d "{\"key\":\"$(cat /workspace/brdz-robot-script/.api-key)\",\"type\":\"cortexPullRequest\",\"by\":\"test\"}" "<robot url>"` → `"state":"requested"`. Within a minute the routine should run (state becomes `running`, then `done`, asOf updates). Poll with the `cortexPull` GET above. If it stays `requested`: the webhook URL/header is wrong (Apps Script log, tab "Cortex Pull Log", shows "request-failed … HTTP nnn").

**Step 9 — Squarespace (Clifford signed in on his computer).** Editor https://pufferfish-tarpon-bz5c.squarespace.com/config/pages > page "BIG RED OPERATIONS CENTER" (Not Linked) > the **main code block** (the one with `<div id="brdz-dash">`; do NOT touch the other code blocks: Driver Performance, Van Planning, Morning Count, DVIC, EDV map, Late RTS).
 a. Back up first: copy the current block text into `/workspace/brdz-ops-center-notes/live-main-block-pre-cortex-<date>.html`.
 b. Replace the block's whole text with `/workspace/brdz-offer-cortex/block/offer-forecast-block.READY-TO-PASTE.html` (`xclip -selection clipboard < file`; the file holds the keys, so never show it on screen), Apply, Save, publish the page.
 c. Verify on https://www.bigreddelivery.com/operations-center → Planning → Offer Forecast: loads with 13 weeks; under Refresh you see "Routes last pulled from Cortex <time> (…)"; press **Refresh**: Onboarding Checklist line appears, then "Cortex pull requested… / running…", then "Routes last pulled from Cortex <new time> (DII4 13 of 13 weeks, DII5 13 of 13 weeks)" within about 3 to 6 minutes, and the Routes column keeps the Cortex tag. The Chrome extension is untouched and still works as a manual backup (the block keeps its hand-off code).

**Step 10 — Enable the scheduled routine** (if you left it paused). First real scheduled run: the next Wed 9 PM ET. Check the next morning that the Offer Forecast shows a new "last pulled" time.

## Rollback
Block: paste the backup from 9a (or `/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html`, which is also the exact pre-change block). Script: Deploy > Manage deployments > edit > choose the previous version. Routines: pause both. Numbers already written are ordinary "Cortex" values; typing over them works as before.

## Fallbacks
- Exit code 3 (no Chrome with a DevTools port): the routine opens Cortex in the box browser with a browser agent, then reruns. Exit 4 (signed out): you sign in on the box browser once; the routine tells you.
- Console fallback if the script can't run: open the station's Capacity Planning page in the box browser, paste `box/cortex-console-fallback.js` in DevTools > Console, copy the downloaded `cortex-routes-<ST>.json` files to `/workspace/brdz-offer-cortex/out/`, then `node box/push-routes.js --trigger scheduled` (flex-up is not checked in this path; it says so in the notes).
