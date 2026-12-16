# Handoff for Puddleglum: Van Affinity (new Dispatch tool, no PIN)

**Update Dec 11 2026:** sheet created, id `1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0`; the code block is built with it.
**Do not publish yet: the sheet is not link-shared** (anonymous gviz returns 401), so the page could not read Fleet/VanHistory.
Last Resort: a driver line holding a Last Resort van now shows a red "Last Resort" label next to the van menu; nursery/On-Road
Experience routes move to their other allowed type when that keeps a single-type route off a Last Resort van.

**Nothing is live. Nothing was saved to Squarespace and no sheet was created or written.**

## What to paste
`/workspace/van-affinity-design/site/van-affinity-codeblock.html` → a NEW Squarespace Code Block (HTML mode, scripts on) on the
password-protected Operations Center page, below the other Dispatch blocks (Morning Count, DVIC, Late RTS, EDV map). One block,
`.va-` scoped CSS, one IIFE, no globals except `VAEngine` inside the IIFE scope. No PIN (Clifford, Dec 11 2026).
- Tile: "Van Affinity" in the Dispatch grid (same `#mc-root [data-mc="launch"] .mc-grid` hook the Late RTS / DVIC blocks use; the
  Morning Count block moves it into the live grid). Tool: `/operations-center#/dispatch/van-affinity`.
- It follows the header DII4/DII5 toggle (`#brdz-dash[data-station]` / `localStorage.brdzStation`), read-only. It hides the other
  blocks' bodies while open (CSS `:has()`, same as the others). It edits no other block.
- **Before pasting:** the "BRDZ Van Affinity Data" sheet must exist and be link-shared, then rebuild with its id:
  `cd /workspace/van-affinity-design/site && VA_SHEET_ID=<id> node build.js`. With the id empty the tool shows
  "Van Affinity isn't connected yet." (safe to paste early). Source of truth is `src/`; the .html is generated.

## How it gets its data (all read-only gviz CSV, no Apps Script, no Form)
- Today's routes: existing **BRDZ Late RTS Data** → `Snapshots` (newest `ok` row for station + today).
- Vans and grounded/Last Resort: new sheet → `Fleet` (box routine from the sign-out sheets + a Cortex Fleet read).
- History: new sheet → `VanHistory` (30-day backfill from Cortex Fleet inspections, then nightly from the DVIC sheet).
- Overrides live in the dispatcher's browser only (localStorage, per station and day). Two dispatchers on two computers do not see each other's overrides.
See DATA-FORMAT.md and ROUTINE.md.

## Check after publish
1. `/operations-center#/dispatch`: Van Affinity tile next to Morning Count; no password/PIN prompt beyond the page's own.
2. Open it, press **Submit**: one row per CX route (no TX), each with a van menu, runs, and a reason. DII4/DII5 toggle switches the list.
3. Pick for row A the van row B holds: row B goes blank and red, the banner says "<B> is now blank: <van> was given to <A>", and its link jumps to row B.
4. Press Submit: overrides stay; reload: they stay; **Reset overrides** clears them.
5. Console: no errors.

## Tests (local, fake history only)
`bash test/run-all.sh` → `engine.test.js` (19, real routes + vans), `pipeline.test.js` (7), `ui.test.js` (20, headless Chrome with the
existing Ops Center block + Morning Count block; every Google request mocked). Screenshots in `test/shots/`.
Rollback: delete the one block.

---
## Update Dec 11 2026 (night): route-sheet PDF overlay (Clifford t155u)
**Replace the existing Van Affinity Code Block with the new `/workspace/van-affinity-design/site/van-affinity-codeblock.html`** (same single block, same sheet id built in; nothing else on the page changes).
New: a "Route sheets with driver, van and VIN" panel above the table. The dispatcher drops/chooses the route sheets PDF; the browser reads it, finds each page's route (`CX293 BRDZ · ...` heading), and stamps a black-on-white box (DRIVER / VAN / VIN) on that page, then downloads `DII5-route-sheets-assigned-<date>.pdf` and shows "76 of 78 pages stamped, 2 blank pages skipped, 0 unmatched routes" plus any unmatched routes / missing VINs / no van / no driver.
- Uses the LIVE table (`cur.res.rows`), so dispatch's van changes are included. Station must match the PDF (refuses otherwise); warns if the PDF date is not today.
- Everything runs in the browser. Libraries load only when a PDF is chosen: pdf-lib 1.17.1 and pdfjs-dist 3.11.174 (UMD) from cdn.jsdelivr.net, fallback unpkg.com (the Operations Center already loads from unpkg). Nothing is uploaded or stored; no phone numbers anywhere.
- Needs the `Fleet` tab column N `vin` (already added and filled, 152 of 153 vans; DII4 van 2050 has none and is flagged "VIN NOT ON FILE"). The page ignores a VIN whose last 4 differ from `vin4`.
- **The morning Fleet routine must write A:N, not A:M.** Updated in repo: `pipeline/lib.js` (FLEET_HEADER + vin), `pipeline/build-fleet.js`, the three capture scripts (emit the full `vin`), ROUTINE-PROMPTS.md (clear A2:N). The live scheduled routine prompt (7:45 AM and 9:05 AM passes) must be refreshed from these or column N will go stale when rows reorder (the page then shows "VIN NOT ON FILE" rather than a wrong VIN).
- Source: `src/overlay.js` (logic, shared with the Node tests) + `src/view-template.html`; `node build.js` inlines both. Tests: `bash test/run-all.sh` (now also `overlay/test/overlay.test.js`, `overlay/test/ui-overlay.test.js`). Samples/PNGs: `overlay/test/samples/`.
Rollback: paste back the previous block.


---
## Update Dec 13 2026: image-only route sheets (text recognition) + new stamp box (Clifford t214u–t219u)
**Replace the Van Affinity Code Block with `/workspace/van-affinity-design/site/van-affinity-codeblock.html`** (SHA-256 9e884c2136ce264adaf2e77e18af80de9276ab08964bf5c19462e56a449ead54, sheet id built in). Same single block; nothing else changes. Previous block backed up at `/workspace/van-affinity-design/site-backups/2026-12-13-pre-ocr-stamp/` (SHA 33e28786…).
- Image-only PDFs (no text layer on any route page): each page is drawn to a canvas with pdf.js and read with **Tesseract.js 5.1.1** (core 5.1.1, @tesseract.js-data/eng 1.0.0 4.0.0_best_int), loaded from cdn.jsdelivr.net only when needed; one worker per session. The PDF never leaves the browser. Text PDFs never load it.
- New CDN URLs the page may request (allow them if a CSP is ever added): `cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/{tesseract.min.js,worker.min.js}`, `cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/*` (wasm), `cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz` (~3 MB once, cached in the browser's IndexedDB). The worker runs from a blob: URL.
- New box: Big Red outline logo, DRIVER, WAVE, PAD (launch pad from wave time), VAN, VIN (last 6), "Big Red Says: …" (Clifford's 19 lines, `SAYINGS` in src/overlay.js). Pads: `PAD_RULES` in src/overlay.js.
- Tests: `bash test/run-all.sh` → 29 + 9 + 23 + 41 + 19 = 121 pass. Overlay/UI tests need overlay/test/node_modules (now also tesseract.js 5.1.1, tesseract.js-core 5.1.1, @tesseract.js-data/eng 1.0.0).
Check after publish: upload a text route sheet PDF (same as before, new box) and an image-only one ("N pages read with text recognition"); console clean.


---
## Update Dec 13 2026 (afternoon): van # on the stamp + VIN last 4 (Clifford t222u, t223u)
**Replace the Van Affinity Code Block with `/workspace/van-affinity-design/site/van-affinity-codeblock.html`** (SHA-256 79b29717707ee5d69c9cb0f4ee9eda0feed87ca6581c8a9676d111a1578329c3, sheet id built in). Previous block (9e884c21…) backed up in `/workspace/van-affinity-design/site-backups/2026-12-13-pre-vanno-vin4/`.
- Stamp VAN reads "#12 BISHOP" (van # from sign-out VAN #). Rental vans whose name is already an id ("#644509") keep the name alone. VIN shows the last 4.
- **Sheet/pipeline change needed for the numbers to appear:** the Fleet tab gets a new column **O `van_no`**. `pipeline/lib.js` (FLEET_HEADER + van_no), `pipeline/build-fleet.js` (van_no from the sign-out VAN #) are updated in the repo. Write Fleet A1:O (header + rows) and clear A2:O instead of A2:N; ROUTINE-PROMPTS.md updated. The live scheduled Fleet routine prompt (7:45 / 9:05 AM) must be refreshed, otherwise column O goes stale or is left blank. Until O is filled the stamp just shows the van name, as before. Ready-made Fleet content from today's live sign-out sheets + Fleet: `/workspace/va-debug/Fleet-with-vanno.csv` (157 vans, all with van_no).
- Tests: `bash test/run-all.sh` → 29 + 9 + 23 + 43 + 19 = 123 pass.


---
## Update Dec 13 2026 (evening): Refresh button (Clifford pt228u)
**Replace the Van Affinity Code Block with `/workspace/van-affinity-design/site/van-affinity-codeblock.html`** (133,274 bytes, SHA-256 f9702a76c588cbd31187d45512e845dba6c8131211b87221827739adf11d38f6, sheet id built in). Previous live block (79b29717…, 115,821 bytes) backed up in `/workspace/van-affinity-design/site-backups/2026-12-13-pre-refresh-button/` (with the pre-change template and docs). Same single block; nothing else on the page changes. Verify the pasted block's SHA matches before and after publishing.
New on the page:
- A **Refresh DII5 / Refresh DII4** button next to Submit (follows the header station toggle). It files two rows on the Late RTS Requests Form (the Form URL and entry ids are copied from the live Late RTS block, nothing secret): fresh drivers (`type refresh`, mode pre/live, the existing Late RTS watcher) and fresh vans (`type va_fleet`, a new step in the same watcher routine). While pending it shows a panel (asked at, elapsed, drivers and vans status, "usually 3 to 8 minutes"), then reloads the list by itself. A "Data as of: drivers HH:MM · vans HH:MM" line sits above the list. Gives up with a warning after 30 minutes.
- New network: reads the Late RTS **Requests** sheet (1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk, link-shared) and RequestStatus with gviz every 15 s while a Refresh is pending (and once after each load); one POST (no-cors) per row to docs.google.com/forms/d/e/1FAIpQLSeIeeHbMcmjc2lhjxXbq2MyFAUyp0jqce4I_hfysEZomhgomQ/formResponse. No new CDN, no keys, no phone numbers.
- **Do not publish before the routine change is in** (otherwise the vans half of a press is never answered and the panel waits 30 min): `ROUTINE-CHANGES-REFRESH.md` (Lucy applies it). The drivers half works today with no change.
- Tests: `bash test/run-all.sh` → 29 + 9 + 23 + 43 + 19 + 17 (box scripts) + 28 (Refresh UI) = 168 pass. The older UI test's "gviz reads of its sheets" check now also allows the Late RTS Requests sheet.
Check after publish: open Van Affinity (DII5): button reads "Refresh DII5", the "Data as of" line shows drivers and vans times. Press Refresh ONCE at a time that is inside the pull hours only if Clifford wants a live test (it files a real request and starts a Cortex pull); otherwise check only that the button, panel text and no console errors are there. Console: no errors.
Rollback: paste back the previous block (SHA 79b29717…).


---
## Update Dec 14 2026: DII4 rentals/spares show the sign-out number on the stamp (Clifford pt274u)
**Replace the Van Affinity Code Block with `/workspace/van-affinity-design/site/van-affinity-codeblock.html`** (133,447 bytes, SHA-256 d1775ec73c3442fbbd21c68ddf8a7ee726c0186b3a07ae9a10291b78dd51ae6f, sheet id built in). Previous live block (f9702a76…, 133,274 bytes) backed up in `/workspace/van-affinity-design/site-backups/2026-12-14-pre-rental-signout-no/` (with the pre-change `src/overlay.js`, overlay test and this file). Same single block; nothing else on the page changes. Verify the pasted block's SHA matches before and after publishing.
- Change: in `src/overlay.js` `vanWithNo(name, no)` (the PDF route-sheet stamp's VAN line). A van whose name is itself a #/number id (DII4 rentals and spares like "#644509") used to print the name alone. It now prints the sign-out number from Fleet column O `van_no` alone, e.g. "#22" (VIN last 4 still printed next to it). If such a van has no `van_no`, it keeps its current name. Every other van is unchanged ("#12 BISHOP"; names that already start with their number stay as they are). The on-page table labels are not affected.
- With today's Fleet (runs/2026-12-14/fleet-now.read.json): all 17 DII4 numbered-name vans change, e.g. #644509 -> #22, #644559 -> #25, #8588 -> #39, #0007 -> #43. 0 of 113 DII5 labels change; no other DII4 label changes.
- No sheet, pipeline or routine change.
- Tests: `bash test/run-all.sh` → 29 + 9 + 23 + 47 + 19 + 17 + 28 = 172 pass, 0 fail (the overlay suite went from 43 to 47 with 4 new checks: unit cases, stamp fields with VIN last 4, live-Fleet DII4 rentals, live-Fleet DII5 unchanged). Note: these are plain Node test scripts, not Vitest.
Check after publish: on Van Affinity DII4, upload a route-sheet PDF that has one of the rental vans; its stamp VAN should read "#<sign-out number>" with the VIN last 4. DII5 stamps still read "#N NAME". Console: no errors.
Rollback: paste back the previous block (SHA f9702a76…).
