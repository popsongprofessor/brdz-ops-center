# DVIC 90-Second Compliance: install guide

No Apps Script. The page **reads** two link-shared Google Sheets (same gviz CSV method as the Morning Count) and **writes** (Text / Refresh requests) through an anonymous Google Form. The Form's responses land in a **separate** spreadsheet, "BRDZ DVIC Requests". Lucy's box routines read those requests and write results (RequestStatus, and the latest check) back to "BRDZ DVIC Data" with the Google Sheets connector.

## Files
| File | What |
| --- | --- |
| `dvic-codeblock.html` | The portal tool. Its own Squarespace Code Block, `.dv-` scoped CSS, one IIFE. Tile on `#/dispatch` next to the Morning Count tile; report at `#/dispatch/dvic`. `FORM_URL`, `ENTRY`, `SHEET_ID` and `REQ_SHEET_ID` are already filled in. |
| `checker/dvic-check.js` | Check core: Cortex Fleet reads (in Lucy's signed-in browser) → snapshot → sheet rows (`toSheetRows`). |
| `sender/decide.js` | Pure decision core for the box routine: every safety rule lives here and is unit-tested. |
| `SENDER-ROUTINE.md` | The box routines: the DVIC text-sender watcher (Quo, manual sends from the page) with its exact prompt, and the timed automatic checks. |
| `DATA-FORMAT.md` | The two sheets, tabs, headers, request/status format, rules. |
| `test/` | `node unit.test.js`, `node ui.test.js` (headless Chrome: existing block + Morning Count + DVIC; fake sheets and a **mock** Form — tests never post to the live Form). Screenshots in `test/screenshots/`. **Sample data only.** |

Nothing touches the existing Offer Forecast Apps Script, its `SHARED_KEY`, or the "BRDZ Ops Center Data" sheet.

## Sheets (already created and link-shared, Viewer)
**BRDZ DVIC Data** · id `1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M`
https://docs.google.com/spreadsheets/d/1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M/edit
Tabs: `Status`, `Rows_DII5`, `Rows_DII4`, `RequestStatus`. The routine writes here. The page reads here for the report and for request outcomes.

**BRDZ DVIC Requests** · id `1eCsweIOr1DQ4N7H4viXBizJ_i1W_EcUIZvo65WKaFOs` · owned by brdzstummec@gmail.com
https://docs.google.com/spreadsheets/d/1eCsweIOr1DQ4N7H4viXBizJ_i1W_EcUIZvo65WKaFOs/edit
One tab, `Requests`, filled by the Form. The page and the routine **read** it; they never write to it (only the Form does).

Accepted trade-off: names, VIN last 4, and the request messages in `Requests` are readable by anyone who has either link. No phone numbers are ever stored.

## Form (already created; owned by brdzstummec@gmail.com)
Title "BRDZ DVIC requests". Anonymous (no sign-in, no email collection), accepting responses. Nine questions, titles exactly `request_id`, `type`, `station`, `driver_name`, `route_code`, `reason`, `message` (Paragraph), `requested_by`, `client_epoch`. None required. Responses are linked to "BRDZ DVIC Requests", tab `Requests`.

The block already has:
- `FORM_URL` = `https://docs.google.com/forms/d/e/1FAIpQLSerG43-eEKnZXdHNTJPKewS-Yiy4QJXqQGxf77JXBh5H9FmxA/formResponse`
- `ENTRY` ids: request_id 1915854750, type 1063646274, station 237159695, driver_name 694994007, route_code 1042211260, reason 1118394979, message 1208777681, requested_by 564516367, client_epoch 1646730673

If the Requests sheet is ever unshared or renamed, the page still shows the report; Text buttons are disabled ("Text sending is not connected yet") and Refresh only re-reads the data sheet. The page checks for a `request_id` header because Google returns the *first* tab of a spreadsheet when a tab name doesn't exist.

## Still to do before go-live
1. **Live read-only Cortex Fleet checks** in Lucy's signed-in box browser (see below). Do not invent numbers.
2. **Quo** (Operations inbox PNX0ANYmnR, +16163334085) sends the texts; set send-message to "always allow" on the watcher routine. The driver's **personal phone** comes from a read-only Cortex Administration > Associates read in the box browser (`pipeline/dvic-associates.js`); Cortex must be signed in. See `DEPLOY-DEC14.md`.
3. **Code Block: INSTALLED LIVE at 1:05 AM ET, Dec 7 2026.** It is its own Squarespace Code Block, placed below the Morning Count block on the password-protected Operations Center page. The Dispatch tile is **DVIC 90-Second Compliance**; the report is at `#/dispatch/dvic`.
   - **Pending swap (approved by Clifford, Dec 7, 9:29 PM ET):** replace the contents of that one DVIC block with the current `dvic-codeblock.html`. The change makes the "Duration unavailable" and "Not yet inspected" cards neutral; red is kept only for the "Under 90 seconds" card and its seconds. Compared with the live version, that is two lines (395 and 396). Steps are in `LIVE-SWAP-BRIEF.md`. The previous live version is saved as `dvic-codeblock.live-2026-12-07.html` for rollback.
   - One block at a time. Never edit the original Operations Center block, the Morning Count block, the Late RTS block or the EDV block.
   - Check after the swap: `/operations-center#/dispatch` still shows the **DVIC 90-Second Compliance** tile beside the Morning Count tile, and on `#/dispatch/dvic` only the "Under 90 seconds" card number is red.
4. After install, press Refresh or Text once and confirm a row lands in `Requests` (the page's no-cors POST).
5. **Routines** (see `SENDER-ROUTINE.md`) and a **supervised dry run** (no sending) before go-live.

## Live checks still needed (Lucy's browser, read-only)
1. `/fleet-management/api/inspection-stats` and `/inspections/{VIN}` still answer from the Fleet page, with the same field names (`vehicleIdentifier`, `inspectionDetails[].reportType/serviceAreaId`, `data[].reportType/startDate/endDate/reporterName`).
2. Whether a POST_TRIP report type exists (it's ignored either way).
3. A routes-list read for route code + **routeId** + first-listed driver (routeId is needed for the Contact lookup).
4. Route page **Contact → Current device** shows the work phone in the box browser.
5. Name matching between Cortex route names and inspector names (shortened names). Fallback: unique last name + first initial, plus an optional alias list.

## Known limits
- The Form URL is in the page source behind the Operations Center password, and both sheets are readable by their links. Anyone with those could submit a fake request. The sender validates every request (driver on today's latest list with a route, 2 per driver per day, 30 minutes apart, expires after 20 minutes), so the most a forged request can do is send one of those texts. The message body is whatever is submitted (480-character cap, signature enforced).
- Text is **not instant**: the watcher picks it up within about 3 minutes (10 AM to 3:30 PM ET).
- Texts need today's Associates read (a shared-browser Cortex page); if Cortex is signed out the text is not sent and the request expires. The Refresh button still files check requests that no routine processes (pre-existing).
