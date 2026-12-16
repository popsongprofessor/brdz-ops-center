# Browser brief: Late RTS on-the-road capture, run {{RUN_ID}} ({{DATE_LABEL}})

Stations this run: {{STATIONS}}. Read-only on Cortex. Never click Save, Assign, Unassign or Edit. Don't post to Slack. Don't change any sheet.
Time limit for the whole run: {{RUN_LIMIT}} minutes. When it is up, stop. If a station is mid-capture, run `__lrLiveDownload()` once to save what was captured, then stop.
{{TOTAL_RULE}}
Script (served from this box): http://127.0.0.1:{{PORT}}/lrts-onroad-capture.js   (one script for every station; it reads the station from the page URL)
Files to expect in /home/box/Downloads: {{FILES}}

{{STATION_BLOCKS}}
## What the Console prints (all stations)
- `LRTS <ST>: hook installed`, then `route list: N routes, M CX to open: ...`, then `[i/M] CXnnn ok  (details i/M)` once per CX route (about 3 to 6 s each; DII5 took about 5.5 min, DII4 about 3 min).
- When every CX route is captured it downloads the file by itself and prints `downloaded lrts-<ST>-live.json (...)` and `DONE`. Don't click anything in Cortex while it runs.
- If it ends with routes missing: type `__lrLiveRetry()` once, wait for it to finish, then `__lrLiveDownload()`. `__lrLiveStatus()` shows counts and missing route codes.
- **If the page reloads** (the Console is cleared, the page visibly reloads, or `__lrLiveStatus()` says it is not defined), the capture hook is gone but its progress is saved for this run. Do NOT start over and do NOT reload again. Click in the Console and press Ctrl+V then Enter right away (the clipboard still holds the script; if it doesn't, copy it again from the script URL). It prints `restored this run's earlier progress` and continues with only the missing routes, so a reload costs at most one route. If it reloads 3 times, run `__lrLiveDownload()` after the last paste and move on.
- If it says `STILL NO ROUTES after ~90 s`: reload the station URL and paste the script again right away. If the in-app navigation never loads details (details stays 0 after 3 routes), report that and stop; do not click through routes.

## Report back
For each station: whether the file downloaded, the last `downloaded ...` Console line (route counts, missing route codes) and the time it took. Do nothing else.
