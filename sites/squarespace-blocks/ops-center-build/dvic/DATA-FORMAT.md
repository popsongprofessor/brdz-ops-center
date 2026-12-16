# DVIC data format (two link-shared spreadsheets)

The page reads both sheets through gviz CSV: `https://docs.google.com/spreadsheets/d/<id>/gviz/tq?tqx=out:csv&headers=1&sheet=<Tab>`.
All cells are plain text; the routine writes with `valueInputOption=RAW` so VINs like `0042` and times keep their form. **No phone numbers are stored in any sheet.** `RequestStatus.phone_last4` is left blank (since Dec 14 the last 4 digits live only in the box's private state, `/home/box/dvic-private/`).

## BRDZ DVIC Data · id `1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M`
The report and the request outcomes live here. The routine writes Status, Rows_* and RequestStatus. The Form does **not** write here.

| Tab | Written by | Content |
| --- | --- | --- |
| `Status` | routine | One row per station, replaced on every check: `station,date,check_id,checked_at_iso,checked_local,status,trigger,reason,pre_trips,over90,under90,unavailable,routes,route_drivers_inspected,sweepers,not_inspected,row_count,notes` |
| `Rows_DII5`, `Rows_DII4` | routine | Latest check's lists only: `station,date,check_id,list,name,vin4,seconds,route_code,route_id,sweeper,started_local` |
| `RequestStatus` | routine | Append-only log: `request_id,type,station,date,status,status_at_iso,detail,phone_last4` (last row per `request_id` wins) |

Only the latest check is kept (no history).

## BRDZ DVIC Requests · id `1eCsweIOr1DQ4N7H4viXBizJ_i1W_EcUIZvo65WKaFOs`
Owned by brdzstummec@gmail.com. One tab, `Requests`, filled only by the anonymous Google Form. The page and the box routine **read** it (gviz or the Sheets connector). They never write to it.

Headers: `Timestamp,request_id,type,station,driver_name,route_code,reason,message,requested_by,client_epoch`

Old `Requests` rows can be trimmed by hand; the routine only acts on today's (and on in-progress statuses).

## Status row
- `status`: `ok` or `failed`. `trigger`: `auto` or `manual`. `reason`: why a check failed. `checked_local` e.g. `11:00 AM ET`.
- Counts: `pre_trips` (newest pre-trip per inspector+van since station-local midnight up to the check; **no time-of-day cutoff**), `over90` (≥ 90 s), `under90`, `unavailable` (no end time), `routes`, `route_drivers_inspected`, `sweepers` (inspected, but not the first-listed driver of any route), `not_inspected`.
- `check_id` = `<station>-<base36 of checkedAt>`. `row_count` = number of rows written to `Rows_<station>` for that check.

## Rows (`list` values)
`under90`, `unavailable`, `notInspected`, `passed`, and since GRO-59 (Dec 14, 2026) `closedVan` (a post-trip started at/after the van newest pre-trip) and `notOperational` (Fleet says the van is not OPERATIONAL). The page ignores the two new values, but they count toward `row_count`. `seconds` empty for unavailable / not inspected. `sweeper` = `true`/`false`. `route_id` is the Cortex route id the sender uses for the Contact → Current device lookup (not a person's data). `vin4` is the last 4 only.

## Atomic update
The routine writes `Rows_<station>` first (clearing leftover tail rows), then `Status` last, both on the data sheet. The page shows only rows whose `check_id` equals Status's, and if the row count differs from `row_count` it retries once after 3 s, then shows "The latest check is still being saved." A failed check writes a Status row with `status=failed` and a `reason`; the page shows "The H:MM XX ET DVIC check failed. <reason>. Press Refresh to try again."

## Requests (written by the page via the Form, into the Requests sheet)
- `type=check`: `request_id` (`C…`), `station`, `requested_by`, `client_epoch`.
- `type=text`: `request_id` (`T…`), `station`, `driver_name`, `route_code` (blank for a sweeper), `reason` (only `under90` is accepted since Dec 14), `message` (default template, possibly edited, ends "- BRDZ Robot"), `requested_by` (dispatcher's name), `client_epoch`.
- `client_epoch` is only used when it looks sane (within a few minutes of the Form timestamp); otherwise the request's age is measured from when the routine first saw it.

## RequestStatus statuses (written to the data sheet)
In progress: `received`, `sending` (texts), `running` (checks). Terminal: `sent`, `failed`, `expired`, `rejected`, `done`, `merged`.
`detail` carries the human reason (e.g. "Texted less than 30 minutes ago", "Driver is not on today's list with a route").

## Rules enforced by the sender (sender/decide.js)
The decision core is pure: it is given the Requests rows (from the Requests sheet) plus RequestStatus and the latest Status/Rows (from the data sheet), and it returns actions. The routine then writes RequestStatus (and, for checks, Rows then Status) back to the data sheet.
- A text is sent only if the driver is on **today's latest under-90 list** (sweepers included: a sweeper request has a blank route code; a route driver's route code must match), and the request's check matches the current Status. No route id is needed any more: the recipient is the driver's **personal phone** from Cortex Administration > Associates, resolved privately on the box at send time (never in a sheet), and the text goes through **Quo** from the Operations number.
- Max 2 sent/sending per driver per day, at least 30 minutes apart. A failed text doesn't count against the limit, and is **never re-sent**; a dispatcher presses Text again.
- Requests expire after 20 minutes. `sending` older than 10 minutes → `failed` (never re-sent; check the Operations inbox in Quo). `running` older than 15 minutes → `failed`.
- Max 10 sends per run. Duplicate request_ids collapse. Several check requests for one station merge into one.
- No-route days (July 4, Thanksgiving, Dec 25, Dec 26, Jan 1): requests are rejected, the page shows "No routes today (…)".
- Signature " - BRDZ Robot" appended if missing, never doubled. Message 10–480 characters including the signature. Plain text only: control and zero-width characters are stripped and links (URLs, www., bare domains) are rejected. Only type=text, reason=under90 requests are sent; type=check requests (the page's Refresh) are ignored by the text sender.

## GRO-59 van mode (Dec 14, 2026)
- Source = Cortex Fleet only: `api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING` (operational status), `api/inspection-stats` (vans with a pre-trip at the station, reporter transporter ids) and `api/inspections/<VIN>` (DVIR rows). The sign-out sheet is not used.
- One record per van with a pre-trip today (station-local midnight to the check). The newest pre-trip decides; its inspector is the person (matched to Cortex by transporter id, then name). `under90`/`unavailable`/`passed` hold **open** vans only (operational, no later post-trip), so texts can only go to open-van inspectors.
- `notInspected` = first-listed route drivers (Cortex routes) with no pre-trip under their transporter id or name.
- Raw DVIR rows for the day (no phone numbers) are kept on the box in `runs/<ET date>/dvir/<check_id>.json` (mode 600); `--cleanup` keeps them.
- `dvic-post.js --legacy` forces the old check (rollback). A capture without a vehicle list runs legacy automatically and the SUMMARY says `mode legacy`.

## Private files added Dec 14, 2026 (box only, never in a sheet)
- `personal-phones-<ET day>.json`: `{ day, updatedAt, rows, complete, stations: {DII4:{associates,withPhone}, DII5:{...}}, associates: [{tid,name,phone,status,station}] }`. `complete` is true only when the ALL, DII4 and DII5 reads all returned rows.
- `driver-ids-<ET day>.json`: `{ day, updatedAt, byName: { "<first last, lowercase>": ["<Cortex transporter id>"] } }` (names + ids only; the sender matches the id first, then the name).
