# EDV Mileage Map — live install notes for the browser agent

Clifford approved installing this tool on the live Operations Center tonight as its own new Code Block, one block at a time. He did **not** approve routines, automations, driver texts, or turning off the Mac Mini Slack EDV map.

Do not edit the original Operations Center block. Do not edit the Morning Count, DVIC, or Late RTS blocks if they are already on the page.

## Paste this file, unchanged

- Path: `/workspace/ops-center-build/edv-map/edv-map-codeblock.html`
- The sheet ID is already in the file: `1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw` ("BRDZ EDV Data").
- Do not search-and-replace anything. There are no passwords, portal keys, or API tokens in the file.

## Where the new block goes

1. Open Squarespace → Pages → **Operations Center** (password-protected). Sign in with the saved Squarespace vault login if needed. The site password is the secure value `login_password` (BrowserSecureFill only; it expires 12:40 PM ET on Dec 7, 2026). It is not in the vault and must never be copied into chat, a file, or a screenshot caption.
2. Edit the Operations Center page.
3. In the **same section and column** as the existing Operations Center / tools blocks, add a **new Code Block** **below** the last already-installed block (the original dashboard block, then Morning Count, then any DVIC or Late RTS block already on the page).
4. Set the block to HTML (Display Source off).
5. Paste the **entire** contents of `edv-map-codeblock.html`. Apply → Save the page.
6. Do a hard refresh of `https://ops.bigreddelivery.com/operations-center` (or the live Operations Center URL actually in use).

## What a correct live result looks like

It is about 1:00 AM ET on Monday, Dec 7, 2026. The morning miles files have not been posted yet, and the data sheet has headers only (no snapshot rows). So the live report must **not** show a map or any route/charge numbers. Do not invent or type in sample data.

1. **Home (`#/` or no hash)**  
   The EDV block itself is hidden. The existing home view is unchanged.

2. **Dispatch (`#/dispatch`)**  
   An **EDV Mileage Map** tile is in the Dispatch tools grid. It should sit with the other tool tiles, **after Morning Count** (and after DVIC / Late RTS if those tiles are already there) and **before** the existing **More tools / Coming soon** tile. That "More tools" tile must still be present and unedited. The "No tools here yet." line should stay hidden once any of these tiles are in the grid.

3. **Open the report**  
   Click the EDV tile (or go to `#/dispatch/edv-map`). The hash must become `#/dispatch/edv-map`. The existing DII4/DII5 header toggle stays visible. The existing department / home bodies are hidden. The report heading is "EDV Mileage Map · DII4" or "… · DII5", matching the header toggle. The empty state starts with **"No EDV map yet for today."** There is no map, no route pills, no planned-mile numbers, and no charge list.

4. **Station toggle**  
   Flip the existing header toggle between DII4 and DII5. The heading follows the station. Both stations show the same empty state (no rows in either tab). Times, when they later appear, are station-local (ET for DII5, CT for DII4).

5. **Refresh**  
   Press Refresh. It should still say "No EDV map yet for today." If the sheet cannot be read, the error is "Could not read the EDV map data. Press Refresh to try again." — not a made-up map. A gviz check at install-ready time returned HTTP 200 with only the header row `date,builtAt,revision,json` on both tabs, so the empty state is the expected result.

6. **Leave the report**  
   Go back to `#/dispatch`. The existing Dispatch page returns, and the EDV tile is still in the grid before "More tools." Home still hides the EDV report.

7. **Do not do these tonight**  
   Do not send texts. Do not create or start the morning routines. Do not turn off the Mac Mini Slack EDV automation. Do not write rows into the "BRDZ EDV Data" sheet.

## Rollback

Delete only this new EDV Code Block and Save. Leave every other block alone.

## If something is wrong

- Tile missing, or it appears after "More tools": the new block may be in the wrong section, or the Morning Count block (which owns the `[data-mc-tools="1"]` hook) may not be on the page. The EDV block falls back to Morning Count's own grid, then to its own launch grid. Do not edit the original dashboard block to fix this; report it.
- "Not connected yet." means the pasted file still has the `PASTE_EDV_SHEET_ID_HERE` placeholder. Re-paste the file from the path above, unchanged.
- "Could not read the EDV map data." with a confirmed Save: check that https://docs.google.com/spreadsheets/d/1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw/edit is still "Anyone with the link → Viewer."
