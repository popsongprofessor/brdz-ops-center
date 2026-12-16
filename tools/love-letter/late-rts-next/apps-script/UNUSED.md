# Unused leftover

`UNUSED.gs` is the phase-1 private Apps Script store. Clifford decided (Dec 7 2026, t61u) that Late RTS should use a link-shared Google Sheet instead, like Morning Count, DVIC and the EDV map, because driver names are already behind the Operations Center password.

**Do not deploy this script.** The live path is:

- Sheet: "BRDZ Late RTS Data" (`pipeline/sheet-store.js` `SHEET_ID`)
- Portal reads it with gviz; statuses and Refresh requests are written through a Google Form into a `Requests` tab
- Lucy's routine reads the scorecard and sign-out sheets with the Google Sheets connector, builds the snapshot, and writes the `Snapshots` / `RequestStatus` tabs
