# BRDZ Morning Count Data — row format

One row is appended per update, to the tab of the station (`DII5` or `DII4`). Counts only — never names or IDs.
Columns (row 1): date, update_time_local, update_type, routes, drivers, bud, lead_da, training, van_maintenance, reductions, notes

- date: station-local date, `YYYY-MM-DD` (DII5 = America/New_York, DII4 = America/Chicago). Columns A–C are formatted plain text, so write them as text.
- update_time_local: station-local `H:MM` or `HH:MM` (24h or "8:30 AM" both parse), e.g. `8:30`, `8:35`, `8:40`, `8:45`.
- update_type: `routes` (routes + roster counts at 8:30/8:35/8:40/8:45) or `reductions` (DII5 8:40/8:50/9:00 ET, DII4 8:40/8:50/9:05 CT).
- routes: from Cortex delivery page. drivers, bud, lead_da, training, van_maintenance: from the scheduling roster.
- reductions: only on `reductions` rows. Leave unknown cells blank (the page shows a dash; it never invents numbers).
- notes: short free text, optional, no names.
The page shows only rows whose date equals today's date in the station's time zone.
