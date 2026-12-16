### 6a. Exact rollout steps for the live Late RTS pipeline (Lucy runs these; nothing here was run live)

The live pipeline files are executed directly by the routines, so copying them IS the deploy. Do it between two scheduled runs (not while a run holds the lock).

1. Check no on-the-road run is active (no fresh lock under /workspace/ops-center-build/late-rts/runs/), or wait for the :15 / :45 run to finish.
2. Back up: `cp -a /workspace/ops-center-build/late-rts/pipeline /workspace/ops-center-build/late-rts/pipeline.bak-pre-loveletter-$(date +%Y-%m-%d)` and the same for `test`.
3. Copy the 11 changed pipeline files: `for f in build-snapshot capture-onroad late-rts-core onroad-capture onroad-ctx onroad-history onroad-lib onroad-post onroad-prep onroad-request-check onroad-requests; do cp /workspace/love-letter-design/late-rts-next/pipeline/$f.js /workspace/ops-center-build/late-rts/pipeline/$f.js; done`
4. Copy the tests: `cp /workspace/love-letter-design/late-rts-next/test/letter.test.js /workspace/love-letter-design/late-rts-next/test/run-all.sh /workspace/ops-center-build/late-rts/test/`
5. Run the live suite: `cd /workspace/ops-center-build/late-rts && bash test/run-all.sh` and confirm "ALL OK" (460 PASS lines expected).
6. Extend the routine `late-rts-on-the-road-update-every-15-min` end time from 11:45 PM ET to 1:45 AM ET (keep :15 and :45). The staged onroad-prep.js stops each station by itself at 1:00 AM local or once every CX route is finished.
7. Let the next scheduled run go. Verify the Late RTS page still shows routes; on the Love Letter page (Last letter) "Detected so far" shows sweepers and rescues and the Pending note stops saying "waiting for the Late RTS pipeline update". Spot-check one rescue's package count against Cortex.
8. **Rollback:** copy the `*.bak-pre-loveletter-*` folders back over pipeline/ and test/. The Late RTS page needs no change either way (new fields are additions; `by` is still a list of names). The Love Letter page works with or without the rollout (it falls back to stops and says so).

