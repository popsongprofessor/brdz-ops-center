## 3b. Fleet dashboard POST DVIC: DISCOVERY NEEDED first

> One time, by hand: sign in to Cortex, take the browser lock, open the **Fleet dashboard** page that shows the station's POST-trip DVIC figure and the PRE-trip DVIC count for the day, and run
> `node /workspace/love-letter-design/capture-next/discover-sniffer.js fleet --url <Fleet dashboard page URL> --minutes 2`
> Save the output to `/workspace/love-letter-design/capture-next/discovery/fleet-<date>.txt` (URL paths and key shapes only, never values). Do not click anything on the page. Then ask Puddleglum to fill in MAP in `fleet-capture.js` and add a fixture test.

After the mapping exists, run at about 10 PM station time (right after the late DVIC run in step 3):
> Save the dashboard response to a file, then run `node /workspace/love-letter-design/capture-next/fleet-capture.js <ST> --json <file> --date <station ops date>` and make the one printed write (metric `fleet_post_trip`). Exit 6 (DISCOVERY NEEDED) or 4 (REFUSED): write nothing. Keep running the step 3 computed run too: the page only uses it when the Fleet row is missing.

