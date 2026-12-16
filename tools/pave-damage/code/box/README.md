# Box helper: PAVE Damage imports

`pave-import.mjs` uses the same parser as the dashboard (`../shared/pave-core.js`), fed by `pdftotext -bbox`. It sends no credentials or cookies, because PAVE condition reports are public by session key.

```bash
cd /workspace/pave-damage-tool/code
node box/pave-import.mjs parse ~/Downloads/AMWT-*.pdf                       # summary per report
node box/pave-import.mjs fetch  --csv export.csv --fleet VehiclesData.xlsx --dir pave-pdfs --latest
node box/pave-import.mjs bundle --csv export.csv --fleet VehiclesData.xlsx --dir pave-pdfs --fetch --out pave-bundle.json
```

- `--fleet` limits the PDFs to vans whose `ownershipType` is in `--ownership`. The default is `AMAZON_OWNED`; you can pass a comma list.
- `fetch` skips PDFs already in `--dir`. It waits 250 ms between downloads.
- The bundle `{type:'pave-bundle', csv, fleetCsv, parsed[]}` can be:
  - dropped on the page, or
  - put in the Drive import folder.
- `xlsx-to-csv.py` converts the Cortex .xlsx (first sheet) to CSV. It needs `openpyxl`.

## Drive-folder auto-import (instructions only; nothing is scheduled)
1. Make a **private** Drive folder, e.g. "BROC PAVE imports", owned by the account that runs the Ops Center script. Put its id in the Script Property `PAVE_IMPORT_FOLDER_ID`.
2. In the Apps Script editor, run `paveImportFolder()` once and approve Drive (read-only) access.
3. Anything dropped in the folder is imported on the next run:
   - PAVE Export CSV, Cortex Vehicles CSV, or a `pave-bundle` JSON;
   - `.xlsx` files are skipped and logged; convert them with `xlsx-to-csv.py` or use a bundle.
   - Each file is imported once, tracked by file id on the `PaveImports` tab. The script never moves or deletes files.
4. To make it automatic, add a time-driven trigger: Triggers → Add trigger → `paveImportFolder` → Time-driven → Day timer.
5. For box-side automation later, a routine on this box can:
   - build the bundle with the command above, then
   - upload it to that folder with the Google Drive connector.

   The PAVE CSV export itself still needs someone signed in to the PAVE fleet dashboard, or a PAVE API key from support@pave.ai. Until then, export it by hand weekly, or after inspections.
6. CSV-only drops (no parsed reports) are fine. The dashboard reads the missing condition reports the next time someone opens it.
