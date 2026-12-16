# Late RTS block live swap (final 2026-12-07b): browser brief (approved by Clifford, Dec 7, 2026)

Replace the contents of **one** code block: the Late RTS Risk block (`<div id="lr-root" ...>`, header comment `Big Red Logistics (BRDZ): LATE RTS RISK`). It is the 2nd embedded code block under the header on the Operations Center page. If you can't tell which block it is, stop and report; don't guess.

**Never edit** the original Operations Center block, the Morning Count block, the DVIC block or the EDV block. Never print, copy or read out any KEY or SHARED_KEY value. Don't post to Slack or Discord.

## What is being pasted
- Source file: `/workspace/ops-center-build/late-rts/late-rts-codeblock.final-2026-12-07b.html`
- Served at: **http://127.0.0.1:18810/late-rts-codeblock.final-2026-12-07b.html** (text/plain; charset=utf-8, so the special characters don't get garbled)
- **640 lines.** Non-ASCII characters: `·` ×19, `—` ×11, `›` ×2, `→` ×2, `×` ×2, `…` ×1. No `Â`, no `â€`.
- Changes vs the live block (the 636-line `final-2026-12-07` pasted on Dec 7 ~10:10 PM ET):
  - **Removed** the "clock-in matched X exact + Y best-guess of N" notice (older data rows still contain it; the page hides it).
  - **Kept** "Only X of N drivers were found on the <station> sign-out sheet's TODAY tab. It may not be updated for today yet; ..." and reworded its end to "unmatched drivers use Amazon's plan, with clock-in set to 15 minutes before departure."
  - **Status line:** the "Updated 9:18 PM CT. Refreshes every minute while open." line is gone (the page still checks for new data every minute). The one data-time label is "Updates every 15 minutes · last updated <time>".
  - **Stale notice:** "This on-road data is N minutes old." now shows only when the data is more than **20** minutes old (was 30), measured from the Cortex capture time.
- Nothing else changed from the live block.

## Steps
1. Squarespace → edit the **Operations Center** page.
2. Find the Late RTS code block (it contains `id="lr-root"`).
3. **Check the live block before replacing it:** count its lines. It should be **636 lines** (the Dec 7 final, `final-2026-12-07`; line 8 contains `Final 2026-12-07 (from draft 2026-12-07b)`). If the count is different, stop and report; don't replace it.
4. In a **new tab**, open http://127.0.0.1:18810/late-rts-codeblock.final-2026-12-07b.html. The page shows the code as plain text. Press **Ctrl+A**, then **Ctrl+C**.
5. Back in the editor, open the Late RTS code block's code editor. Click inside the code, press **Ctrl+A**, then **Ctrl+V**.
6. Verify before applying:
   - The block has **640 lines**.
   - Line 2: `Big Red Logistics (BRDZ): LATE RTS RISK  (Dispatch tool)`
   - Line 8 contains `Final 2026-12-07b (final 2026-12-07 + notice cleanup)`.
   - Line 142 contains `data-lr="pace-wrap"`.
   - Line 178 contains `STALE_MIN = 20`.
   - Line 285 contains `scrollWheelZoom: true, wheelPxPerZoomLevel: 90`.
   - Line 478 contains `clock-in matched` (inside the code that hides that note).
   - Near the bottom: line 639 `</script>`, line 640 `</div>`.
   - Search the block for `Â` and `â€`: **0 hits**. If either appears, don't save. Close without applying and report.
7. **Apply**, then **Save** the page.
8. Check the live page `#/dispatch/late-rts` (hard refresh):
   - No "clock-in matched ..." notice. If a sign-out notice shows, it ends "unmatched drivers use Amazon's plan, with clock-in set to 15 minutes before departure."
   - No "Updated ... Refreshes every minute while open." line under the title. On the road still shows "Updates every 15 minutes · last updated ...".
   - "This on-road data is N minutes old" appears only if the last update is over 20 minutes old.
   - Still working: no Refresh button, pace switch on pre-loadout, two-finger scroll zooms the map, a clicked route's detail is at the top of the right column.

## Rollback
The live version (636 lines, `final-2026-12-07`) is saved as **`/workspace/ops-center-build/late-rts/late-rts-codeblock.rollback-live-2026-12-07b.html`**, served at http://127.0.0.1:18810/late-rts-codeblock.rollback-live-2026-12-07b.html. If the swap looks wrong, paste that file back into the same Late RTS block the same way. It has 636 lines; line 8 contains `Final 2026-12-07 (from draft 2026-12-07b)`.
Older files `late-rts-codeblock.rollback-live-2026-12-07.html` (550 lines) and `late-rts-codeblock.live-2026-12-07.html` (548 lines) are NOT what is live. Don't use them for rollback.
