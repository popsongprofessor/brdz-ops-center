# Slow Cortex: late finish + per-route time limit (Dec 14 2026, Clifford approved "Do it", t288u)

Why: run 2026-12-14-0867 (2:27 PM ET): DII5 took 661 s (route-details p90 29 s, max 48 s). The routine's Shell call hit its 13-min limit (exit -1),
the run posted --fail for both stations, and the capture then finished at 2:41:47 PM ET with full data that nobody built or posted.
Run 2026-12-14-1069 (5:50 PM ET): DII5 failed at once with "EXCEPTION:navigate failed: net::ERR_TIMED_OUT" (no retry).

## 1. Late finish (pipeline/onroad-capture.js, onroad-slow.js, onroad-late.js, onroad-cleanup.sh, onroad-request-check.js)
- `pipeline/onroad-capture.sh` now starts the CDP capture in a detached background worker and waits for it up to 690 s (LRTS_FG_SEC).
  Done in time: output and exit codes exactly as before (0 / 3 FALLBACK BRIEF / 4 / 5).
  Not done: prints `PENDING <runId>: ... This is NOT a failure ...` and exits **6**. The run lock stays held by the worker.
- `pipeline/onroad-capture.sh --wait` waits again (same 690 s cap) and then prints the normal capture output. Other exits:
  **6** still pending (call --wait again), **7** DISCARDED (finished after the next scheduled run started; nothing to post or --fail),
  **8** HANDED OFF (the result was already staged for the watcher), **4** nothing to wait for.
- The worker never runs past the next scheduled run start (:15/:45 ET after this run's prep). A station that would start within 90 s of it prints
  `SKIPPED <ST>` (not a failure; the next run captures it).
- If nobody is waiting when the worker finishes (no --wait heartbeat for 120 s, or cleanup already ran), the worker claims the result as "late",
  writes runs/<ET date>/bg/<runId>.late.json and releases the run lock itself. The manual-refresh watcher's `onroad-request-check.sh` then prints
  `LATE RESULT ...` with numbered steps and `RESULT: LATE-POST  LRTS_ONLY=... LRTS_LATE=<runId>` (exit 0). It is posted only if the capture finished
  before the next scheduled run and no newer run (prep) has started since; otherwise it is discarded (capture files deleted, nothing written).
  A staged result is handed out once (status posting; done by `node pipeline/onroad-late.js done <runId>`).
- Exactly one consumer per result: an atomic claim file (routine / late / discard).
- Lock: the worker renews the run lock while it runs. `onroad-cleanup.sh` keeps the lock and the capture files while the worker is alive
  ("run lock KEPT"); the worker releases the lock itself when it finishes in the late path. In the normal path the routine's cleanup releases it, as before.
- Files: runs/<ET date>/bg/<runId>.{json,log,result.json,claim,waiter,cleanup,late.json}. The log has counts and route codes only (no names, no phones).

## 2. Per-route time limit + stale carry (capture-onroad.js, onroad-post.js, late-rts-core.js, onroad-history.js)
- Each CX route gets at most 20 s (ROUTE_CAP_MS) from its first detail navigation (first wait = the adaptive wait, max 20 s; one quick re-open within the
  same 20 s). Healthy runs today: route-details p90 1.7-4.1 s, max <= 5.1 s (runs 0803, 0837, 0898, 0920, 1040, 1101), so 20 s (~4x the slowest healthy
  response) never cuts a normal route; the slow runs had p90 21-32 s, max 40-54 s, and each such route used to cost up to ~63 s (two 12-30 s waits).
  A route over the limit is skipped (listed in captureMeta.slowRoutes); a response that still arrives later is kept. Hitting the limit counts as progress
  for the stall detector (no needless page reloads). The end-of-loop retry pass only runs if the station's time box can still fit it.
- onroad-post.js: CX routes with no details get their details from the newest history file of this station and day, if at most 60 min old, marked
  `stale: true` with their ORIGINAL read time (so the core computes them as of that read: same numbers as the previous update). Chained carries never
  exceed 60 min because the original read time is kept.
- Coverage (replaces the old 90% check): at least **75% fresh** AND at least **90% fresh+stale**, else REFUSED (the last good row stays, as before).
- Output: routes[].stale = true and routes[].staleAt (ms) on carried routes; snapshot.staleDetails = [codes] (only present when some route is stale).
  SUMMARY line shows "stale N (codes)"; run-log "built" has fresh/stale counts. History keeps the stale flag.
- Page (NOT changed; site deploys go through Puddleglum): suggested change for late-rts-codeblock.html - when a route has `stale`, show a small grey
  "as of <staleAt time>" tag on its card/row and dim its map dot; when `staleDetails` is non-empty, add "N routes shown from the previous update
  (Cortex was slow)" next to "last updated". Without the change the page shows stale routes like the others (numbers from the previous update).

## 3. Navigation retry (onroad-slow.js navigateWithRetry)
- Opening the station page: on net::ERR_TIMED_OUT / connection / proxy / DNS errors, wait 20 s (CDP_NAV_BACKOFF_MS) and try once more. A second failure
  is reported as before (FAILED EXCEPTION:navigate failed ..., FALLBACK BRIEF). run-log cdp-capture now has navRetries, slowRoutes and mode.

## Tests
`node test/slow.test.js` (45 checks; in test/run-all.sh): unit rules, 1069 replay (mock browser), 0867 profile replay (mock browser, old vs new capture script),
late-finish flows (PENDING -> --wait, routine gone -> watcher LATE-POST, newer run -> discard), and onroad-post on real Dec 14 DII5 history shifted to the 0867 timeline.

## Rollback
See SLOW-CORTEX-ROLLBACK.sh (restores only the files this change touched, from late-rts.bak-2026-12-14-slowfix).
