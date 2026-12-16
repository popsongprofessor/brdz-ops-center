# Late RTS Risk: install (phase 1)

Clifford approved putting this tool on the live Operations Center tonight (Dec 7 2026) as its **own new Code Block**, below the existing Dispatch tool blocks. He did **not** approve routines or automations, stopping the Slack Late RTS map posts, deleting the public TEST v0.1 page, or retiring the sync extension. Those wait.

No Apps Script. The page **reads** two link-shared Google Sheets (same method as Morning Count, DVIC and the EDV map) and **writes** (shared statuses and Refresh requests) through an anonymous Google Form. Lucy's box routine, once approved, reads the scorecard and sign-out sheets with the Google Sheets connector, builds the snapshot, and writes only to the data sheet.

## What gets installed
| Piece | Where | Touches anything existing? |
| --- | --- | --- |
| `late-rts-codeblock.html` | A NEW Squarespace Code Block on the password-protected Operations Center page, below the last Dispatch tool block already on the page | No. Reads the station toggle only. Its tile joins Dispatch through the Morning Count block's shared tile hook, before "More tools". Sheet ids, Form URL and entry ids are already filled in. |
| Sheet **"BRDZ Late RTS Data"** | Already created and link-shared Viewer | Snapshots + RequestStatus only. Owned by **clifford.stumme@gmail.com**. |
| Sheet **"BRDZ Late RTS Requests"** | Already created and link-shared Viewer | Form responses (`Requests` tab). Owned by **brdzstummec@gmail.com**. The Form could not be linked to the data sheet because that sheet is on a different account. |
| Google Form **"BRDZ Late RTS requests"** | Already created in the BRDZ account | Responses append to the Requests sheet. The routine (once approved) **reads** that sheet and **never writes** to it. |

`apps-script/UNUSED.gs` is a leftover from the first plan. **Do not deploy it.**

## Sheets
**BRDZ Late RTS Data** · id `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg`
https://docs.google.com/spreadsheets/d/1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg/edit
Tabs: `Snapshots`, `RequestStatus`. Owner: clifford.stumme@gmail.com. Already shared: Anyone with the link, Viewer.

**BRDZ Late RTS Requests** · id `1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk`
https://docs.google.com/spreadsheets/d/1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk/edit
Tab: `Requests` (headers: `Timestamp, request_id, type, station, route_code, status, rescuer, mode, requested_by, client_epoch`). Owner: brdzstummec@gmail.com. Already shared: Anyone with the link, Viewer.

Privacy trade-off: anyone who has either sheet URL can read today's route codes, driver names, projected times, scorecard summaries and shared statuses. The ids are in the page source, so treat the links as unlisted, not secret. Viewers cannot edit them. Clifford chose this path because names are already behind the Operations Center password.

## Form (already built; already in the code block)
- FORM_URL: `https://docs.google.com/forms/d/e/1FAIpQLSeIeeHbMcmjc2lhjxXbq2MyFAUyp0jqce4I_hfysEZomhgomQ/formResponse`
- Entry ids: `request_id` 1354800079, `type` 1652042874, `station` 491494939, `route_code` 899486395, `status` 92776573, `rescuer` 642649876, `mode` 979747064, `requested_by` 1068644355, `client_epoch` 693955874

## Add the Code Block tonight (browser step)
1. Squarespace → Pages → **Operations Center** (password-protected) → Edit.
2. Under the last Operations Center / Dispatch tool Code Block already on the page: **+** → **Code**, same section/column. HTML mode, Display Source off.
3. Paste the whole of `late-rts-codeblock.html`. Do not touch the original Operations Center block, or the Morning Count / DVIC / EDV blocks. Apply → Save.
4. What a correct live result looks like:
   - `#/dispatch` shows a **Late RTS Risk** tile in the same row as Morning Count (and any other Dispatch tool tiles), before **More tools**, same size as the Morning Count tile.
   - The existing header station toggle (DII4 / DII5) stays visible.
   - `#/dispatch/late-rts` opens the report. Until Lucy writes a snapshot from Cortex, both stations show **"No pre-loadout map yet today"** (and On the road shows **"No on-the-road data yet today"**). That is expected tonight; no snapshot has been written, because a real snapshot needs a signed-in Cortex read (see below). Switching the header toggle must change the title to that station.
   - Status buttons and Refresh are enabled (the Form is wired). Pressing Refresh files a row in **BRDZ Late RTS Requests** and shows "Refresh requested…". Without the routine, nothing new is pulled; the banner expires after 20 minutes. One press is enough to confirm the Form; don't keep pressing it.
5. Rollback: delete this one new Code Block and Save. Leave the Form and both sheets as they are.

## Routines (NOT approved tonight)
See `ROUTINE.md`. Do not create them, and do not start automatic Cortex pulls or Slack changes, until Clifford says so.

Proposed, for later:
- Pre-loadout: DII5 from 8:35 AM ET and DII4 from 8:35 AM CT, posted by 8:45, retries until 9:15.
- On the road: every 15 min, about 12:15–9:30 PM station time.
- Refresh queue: every 5 minutes during those windows, reading `Requests` on the Requests sheet (never writing to it) and writing `Snapshots` / `RequestStatus` on the data sheet.
- Weekends included, except no-route days. Supervised dry run before they go live.

## Go-live steps still waiting
- Stop the Slack "Late RTS map" posts (the 8:20/8:45 automation).
- Delete or unpublish the public TEST v0.1 page `bigreddelivery.com/late-rts-risk`.
- Retire the "BRDZ Late RTS Sync" Chrome extension where installed.

## Known limits
- The Form URL is in the page source behind the Operations Center password, and `Requests` is readable by its sheet link. Anyone with both could submit a fake status or Refresh. A forged Refresh only queues another Cortex read (and does nothing until the routine exists); a forged status could mislead dispatch until someone corrects it. There is no key on these writes (same trade-off as DVIC).
- Refresh is **not instant**: once the routine is on, it is picked up on the next 5-minute pass, then the Cortex pull takes a couple of minutes.

## Adding or changing a sign-out sheet later
Edit `SIGNOUT` in `pipeline/sheet-store.js`. A station with no id falls back to Amazon's plan (departure − 15 min) and shows "stand-up times and sign-out data aren't available yet". No portal change is needed.
