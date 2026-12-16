# Nighttime Rostering — Squarespace Deployment Handoff

## Artifact
- **File:** `/workspace/night-roster/site/night-roster-codeblock.html` (55,788 characters)
- **Route:** `/operations-center#/dispatch/night-roster`
- **Tile title:** `Nighttime Rostering` (in Dispatch, no PIN)
- **Breadcrumb:** `Home › Dispatch › Nighttime Rostering`
- **Root element:** `#nr-root`
- **Data source:** Google Sheet `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg` ("BRDZ Late RTS Data"), tab `RosterInputs` (`A2` = DII5, `A3` = DII4) — existing link-shared sheet already read by Late RTS and Driver Reminders.

## Placement in Squarespace
1. Open the Operations Center page editor in Squarespace.
2. Add a new **Code Block** directly below the **Driver Reminders** (`#pr-root`) Code Block.
3. Paste the entire contents of `/workspace/night-roster/site/night-roster-codeblock.html` unchanged.
4. Save and publish.

## Post-Publish Verification Checklist
1. **Dispatch tile:** Open `/operations-center#/dispatch` — verify the **Nighttime Rostering** tile appears with no PIN prompt.
2. **Breadcrumb & route:** Click the tile — verify URL hash `#/dispatch/night-roster` and breadcrumb `Home › Dispatch › Nighttime Rostering`.
3. **Live RosterInputs read:** Verify DII5 loads tomorrow's live driver table and route counts from `RosterInputs` with no fetch error.
4. **Pre-assignment → Build Roster:** Pick an ORE trainer and/or Sweeper (or an EDV/Gas affinity override), click **Build Roster**, and verify Step 2 renders the full roster table.
5. **BUD styling:** Verify BUD summary card and any BUD rows use the yellow (`#FCDE4D`) dashed-border styling.
6. **Unrostered section:** Switch to **DII4** and verify the **Unrostered (Recent Call-Out / NCNS)** section renders at the bottom (and call-out/NCNS leftovers are never placed on BUD).
7. **Draft persistence:** Reload the page and confirm the station's picks/overrides survive reload (and **Reset** clears them cleanly).
8. **Station switch:** Toggle between **DII5** and **DII4** and confirm each station loads its own counts, drivers, and draft state.
9. **Mobile layout:** Check at `390px` width — verify Step 1 and Step 2 stack cleanly with no horizontal overflow.
10. **Console:** Confirm 0 console errors.
