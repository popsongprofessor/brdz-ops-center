## {{ST}} (station time now about {{LOCAL}}; today is {{STATION_DATE}})
1. Open exactly this URL (signed in to logistics.amazon.com):
   {{URL}}
2. Open a new tab with http://127.0.0.1:{{PORT}}/lrts-onroad-capture.js . Click in the page, press Ctrl+A, then Ctrl+C. Close that tab.
3. Back on the Cortex tab, open DevTools, Console. Reload the Cortex page. As soon as the Console is ready (a spinner is fine), paste with Ctrl+V and press Enter. You should see `LRTS {{ST}}: hook installed (fresh capture, run <run id>)`. If it says `restored this run's earlier progress`, that is only this run's own progress after an accidental reload. It never restores an earlier run's capture.
4. Wait for `downloaded lrts-{{ST}}-live.json` and `DONE` (about {{MINUTES}} min, hard limit {{BUDGET}} min from the paste). Every 45 seconds look at the Console. If the page reloaded (Console cleared, or `__lrLiveStatus is not defined`), paste the script again immediately; it continues from this run's saved progress. At {{BUDGET}} min without DONE, run `__lrLiveDownload()` once and go to the next station.

