# DVIC block live swap: browser brief (approved by Clifford, Dec 7, 9:29 PM ET)

Replace the contents of **one** code block: the DVIC 90-Second Compliance block, which was installed live at 1:05 AM ET on Dec 7 below the Morning Count block on the Operations Center page.

**Never edit** the original Operations Center block, the Morning Count block, the Late RTS block or the EDV block. Never print, copy or read out any KEY or SHARED_KEY value. Don't send texts or post to Slack.

## What is being pasted
- Source file: `/workspace/ops-center-build/dvic/dvic-codeblock.html`
- Served at: **http://127.0.0.1:8931/dvic-codeblock.html** (text/plain; charset=utf-8, so the special characters don't get garbled)
- 589 lines. 17 non-ASCII characters: 6 × `·`, 6 × `—`, 2 × `›`, 2 × `…`, 1 × `→`. No 🔴 anywhere.
- Change vs the live version: two lines, 395 ("Duration unavailable" card) and 396 ("Not yet inspected" card) are now neutral (no `alert` class). The live version is saved as `dvic-codeblock.live-2026-12-07.html`.

## Steps
1. Squarespace → edit the **Operations Center** page.
2. Find the code block that contains the DVIC root element: `<div id="dv-root" class="dv-root" ...>`. Its header comment says `DVIC 90-SECOND COMPLIANCE`. It sits directly below the Morning Count block. If you can't tell which block it is, stop and report; don't guess.
3. In a **new tab**, open http://127.0.0.1:8931/dvic-codeblock.html. The page shows the code as plain text. Press **Ctrl+A**, then **Ctrl+C**.
4. Back in the editor, open that DVIC code block's code editor. Click inside the code, press **Ctrl+A**, then **Ctrl+V**.
5. Verify before applying:
   - The block has **589 lines**.
   - Near the top (line 2): `Big Red Logistics (BRDZ): DVIC 90-SECOND COMPLIANCE  (Dispatch tool)`
   - Near the bottom (line 581): `setInterval(function () { if (view === 'report' && !document.hidden && !busy && el.modal.hidden) load(true); }, AUTO_MS);`
   - Lines 395–396 contain the comment `neutral: red is only for actual pre-trips under 90 s` (twice, once per line).
   - Search the block for `Â` and `â€`: **0 hits**. If either appears, don't save. Close without applying and report.
6. **Apply**, then **Save** the page.
7. Check the live page `/operations-center#/dispatch`: the **DVIC 90-Second Compliance** tile is still beside the Morning Count tile. Open `#/dispatch/dvic`. If today's check is showing, only the "Under 90 seconds" card number is red; "Duration unavailable" and "Not yet inspected" are dark/neutral. Check the breadcrumbs read `Home › Dispatch › DVIC 90-Second Compliance` with clean characters.

## Rollback
If the swap looks wrong, paste the saved live version back into the same DVIC block the same way (serve `/workspace/ops-center-build/dvic/dvic-codeblock.live-2026-12-07.html` as text/plain; charset=utf-8), then Apply and Save. That version is 589 lines and has the old `alert` class on lines 395–396.
