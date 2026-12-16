# Pace Check v2 (Dispatch tool, Big Red Operations Center) — built Dec 12 2026, NOT deployed

Clifford's spec (Dec 11 2026): a **Pace Check** tool under **Dispatch** that, on Submit, lists drivers whose current pace projects them **more than 1 hour past their 10-hour mark**, says **why** (pace too slow / long gaps between stops / late start), **how far** behind and **when they'll finish**, lets dispatch **review, uncheck and edit** texts and **mass-send** them from Quo **Operations (+16163334085)** to the **route-assigned or personal** phone, never more than **once per driver every 2 hours**, plus a **Discord pop-up** with a copyable message and a copyable image.

Nothing here is live. No Squarespace, Worker, Sheet, Form, Quo or Discord change was made; no text was sent.

## How the portal works (and where this fits)
- The Operations Center is one password-protected Squarespace page (**BIG RED OPERATIONS CENTER**, https://ops.bigreddelivery.com/operations-center). Each tool is its **own Code Block** (HTML + scoped CSS + one IIFE). The main block owns the header and the DII4/DII5 toggle (#brdz-dash[data-station], localStorage.brdzStation); the Morning Count block owns the Dispatch tile grid (#mc-root [data-mc="launch"] .mc-grid) that other Dispatch blocks append their tile to. Routing is by hash (#/dispatch/<tool>).
- Dispatch tools (Morning Count, DVIC, Late RTS, EDV map, Van Affinity, Pace check v1) have **no server**: they **read** link-shared Google Sheets with gviz CSV and **write** only "requests" through an anonymous Google Form. Box routines (Sheets connector) do the work and write results back. Other areas (drivers, vans, HR, fleet) use Apps Script web apps (BRDZ Robot Tools / HR Tools, keyed) and a Cloudflare Worker for Discord interactions; Pace Check does not need either.
- Pace data already exists: the Late RTS on-road run (every 30 min at :15/:45) saves history/<date>/<ST>-<HHMM>.json.gz and step 6a (late-rts/pipeline/pace-check.sh, v1) writes one row per station to **"BRDZ Pace Check Data"** (1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo, tab PaceCheck; now link-shared, gviz returns 200). So Submit = re-read that row: **no extra Cortex polls**.
- A v1 Pace check block (practice only: graph + copy-a-message) was built at /workspace/pace-check-design/site; a Squarespace-editor screenshot of it exists (brdz-ops-center-notes/combined-2026-12-11/phase7-pace-check.png) but the saved live-page copy does not contain it, so whether v1 is live is unconfirmed. **v2 uses the same #pc-root id and replaces v1** (never install both).

## What was built (all under /workspace/ops-center-build/pace-check/)
| File | What |
| --- | --- |
| src/pc-shared.js | Pure logic shared by page and sender: 60-min cutoff, reasons, driver text, Discord text, 2-hour guard, phone normalise, planSend (sender validation). |
| pipeline/pc-enrich.js | Adds to the v1 pace output: **long gaps** (gap ≥15 min over plan; longest 25+ min gap = the 30-min break; a current stall counts), **needSph** (stops/hr needed to make 10 h), behind/near counts, v=2. The v1 core is not modified. |
| pipeline/pace-check-v2.js | Local builder (same inputs as v1 step 6a). Writes pace-check/runs/<date>/pace-check-<ST>.json + values and only PRINTS the write_range it would make. |
| site/src/view-template.html, site/src/pc.css, site/build.js → site/pace-check-codeblock.html | The v2 Code Block (77 KB). Built with the Pace Check sheet id and **no Form** (Send shows "isn't connected yet"). |
| sender/send-check.js, send-record.js, lib.js, mode.js, config/settings.json | Box sender (same pattern as DVIC / pickup-cdf-reminder): reads Form requests + PaceTexts, validates, resolves the phone privately, writes a 0600 Quo wave file, records results (last 4 digits only). Ships in **practice**. |
| test/unit.test.js, sender.test.js, ui.test.js (+ fixtures, screenshots) | 53 + 18 + 39 checks. |

### Page behaviour
- Tile "Pace Check" in the Dispatch grid; tool at #/dispatch/pace-check. Station selector **DII4 / DII5 / Both** (follows the header toggle unless Both), **Submit**.
- Table (worst first): checkbox, Station, Route, Driver (primary/helper), **Why behind** pills (hover = detail), **How far** ("+3 h 49 min past 10 h", stops, Cortex bar), **Projected finish** (station-local + 10-h mark), **Text status / 2-h guard**, Details (pace graph, reasons, facts, text preview, per-driver Discord button).
- **Text to:** Route-assigned phone / Personal phone. **Review & send texts** → dialog with one editable message per checked driver (uncheck, edit, reset, 600-char limit), phone choice, "Send N texts from Operations". Each driver = one Form request (type pctext, station, route, driver_key, phone_type, message, requested_by, client_epoch). No phone number ever reaches the page.
- **2-hour guard:** rows texted/sending/requested in the last 120 min (PaceTexts tab + this browser's own pending presses) are unchecked, locked and show "Texted 3:05 PM ET · Next text allowed after 5:05 PM ET". The sender enforces it again (authoritative).
- **Discord post:** message (Discord markdown, First L. names, finish, how far, why, speed-up ask) with Copy, and a PNG image (summary card with shift → 10-h mark → projected finish bars; or the per-driver pace graph) with Copy image / Download PNG. Nothing is posted.

### Default text (editable before sending)
"Hi Bryan, BRDZ Dispatch pace check on CX313 (3:00 PM ET): 29 of 175 stops done. At your current pace you'd finish around 12:39 AM ET, 3 h 49 min past your 10-hour mark (8:50 PM). Why: your pace is 21.8 stops/hr vs Amazon's plan of 30.1/hr and you reached your first stop about 57 min later than Amazon's plan. We need you to speed up to about 28.7 stops/hr to finish within 10 hours. If something is slowing you down, reply and let us know how we can help. - BRDZ Dispatch"

## Tests (local; every Google request mocked; nothing sent)
    cd /workspace/ops-center-build/pace-check/test && node unit.test.js && node sender.test.js && node ui.test.js
Results Dec 12 2026: unit 53/53, sender 18/18, UI 39/39 (headless Chrome). Dec 8 DII5 replay at 3:00 PM: 35 past 10 h (v1) → **18 listed** (> 60 min), 17 within 0–60 min.

## Go-live state (Dec 11 2026, Clifford approved t11u)
- **Texts**: signed `- BRDZ Dispatch`; ask "Are you running into any barriers out there, or could you use any assistance? Reply and let us know." Max 600 chars (default texts top out ~470).
- **2-hour guard** counts only Pace Check texts (PaceTexts tab + local sender claims + this browser's pending presses). Hourly efficiency pace texts are never in those, and `cooldown()` ignores any entry whose kind is not 'pace'.
- **Request queue**: the existing anonymous "BRDZ Late RTS requests" Form (no new login, no browser step). Rows use type=pctext, status=message, rescuer=driver key, mode=phone type. The Late RTS, sheet-store and pickup-CDF consumers filter by type, so they ignore these rows. Responses: sheet 1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk, tab Requests. `site/build.js` wires this by default; `PC_FORM_URL=''` builds with sending off.
- **PaceTexts** tab added to BRDZ Pace Check Data (sheetId 1516240673), headers A1:H1.
- **Sender mode**: live (`node sender/mode.js live|practice`). Run by a 5-minute routine: send-check.js, then user-Quo send-message from +16163334085, then send-record.js.
- **Daily private phone files** in /home/box/pace-check-private (dir 0700, files 0600). Written by `sender/stash-phones.js route|personal <ST> <file>`. Deleted nightly by `bash sender/cleanup.sh` (EOD); `--stale` deletes only older days.
- **Step 6a v2**: `bash pipeline/pace-check-v2.sh both` prints one write_range per station (A2 DII5, A3 DII4). It always exits 0.
- **Squarespace**: paste site/pace-check-codeblock.html. It replaces the v1 Pace Check block, which has the same #pc-root. Puddleglum adds the tool to the new app-based site.

## Earlier decisions (resolved Dec 11, see Go-live state)
1. **Request Form.** Texts need a Form with a message field. Either a new Google Form "BRDZ Pace Check requests" (fields request_id, type, station, route_code, driver_key, phone_type, message, requested_by, client_epoch; responses sheet link-shared Viewer), or 3 new questions (driver_key, phone_type, message) on the existing Late RTS Form. Then build with PC_FORM_URL/PC_ENTRY and set reqSheetId in config/settings.json.
2. **PaceTexts tab** on BRDZ Pace Check Data (header request_id,station,date,route,driver_key,status,status_at_iso,detail). Today it does not exist (gviz falls back to the first tab; the page shows "text log could not be read" and the sender refuses to run).
3. **Route-assigned phones.** The only source is the Late RTS capture's transient lrts-phones-<ST>.json, which onroad-cleanup.sh and the :25/:55 efficiency wave delete every run, so a 5-minute sender rarely finds a fresh one. Option: the capture also writes a private day file /home/box/pace-check-private/route-phones-<ST>-<day>.json (0600, deleted at end of day). Needs a change to Lucy's capture/cleanup and Clifford's OK on day-scoped private storage.
4. **Personal phones.** Live only in Cortex Associates (personal_phone_number). pickup-cdf-reminder already reads them for a subset into /home/box/pickup-cdf-private/phones-<ST>-<day>.json (configured as a source). For all drivers: one Associates read per day into a private day file (one extra Cortex page load/day). Same retention question.
5. **Sender routine.** A 5-minute routine (or a step in the existing 5-min Late RTS refresh watcher): send-check.js → user-Quo send-message from +16163334085 per wave call → send-record.js → write PaceTexts rows. Must be created/approved; go-live = node sender/mode.js live (Clifford approved Quo from Operations for pace texts, but this free-text mass send from the portal is new: confirm).
6. **Pace data v2 step.** Long-gap reasons need the v2 build in the on-road run (swap step 6a to pipeline/pace-check-v2.js plus a real write, or add enrich() to pace-check.js). Until then the page works on v1 rows (pace/late/earlier reasons) and says gaps aren't available.
7. **Signature** "- BRDZ Dispatch" (the hourly waves use "- BRDZ Robot"). **Guard scope:** only Pace Check texts count toward the 2 h; should the hourly efficiency texts count too?
8. **Forgery risk:** the Form URL is in the page source behind the portal password; anyone with it could queue a free-text message (≤600 chars) to a driver on today's behind list, at most once per 2 h per driver. Same trade-off as DVIC/Late RTS, but free text: accept, or require an Apps Script keyed endpoint.
9. **Install:** replace the v1 Pace check block (if live) with site/pace-check-codeblock.html; rollback = paste v1 back (/workspace/pace-check-design/site/pace-check-codeblock.html).

## Late start (Dec 14 2026, Clifford)
- **"Late departure" is renamed "Late start"** everywhere: page lede, help list, summary card, reason chip and detail, driver text, Discord text.
- **Rule (refined Dec 15 2026, Clifford, for drivers who go out of order):** take the driver's **earliest actual delivery arrival at ANY stop**, regardless of sequence (min `ae` among done drops). Compare it with the **planned time of the first stop in Amazon's sequence** (drops sorted by seq, `drops[0].pe`). If that first arrival is **more than 15 min after** `drops[0].pe`, it is a late start. If no drop is done yet and the capture time is more than 15 min past `drops[0].pe`, it is also a late start. Skipping the planned first stop is no longer late by itself if another stop was reached within 15 min of the planned first-stop time. (Dec 14 rule, superseded: only the planned first stop's own arrival, `drops[0].ae`, was compared.) Stand-up and planned departure are not used. The 10-hour mark is unchanged (stand-up + 10 h).
- Computed in `late-rts/pipeline/pace-check-core.js` analyze(); row fields `firstStopPlan` (planned first-stop time), `firstStopAct` (earliest actual delivery arrival, any stop), `firstStopDone` (any delivery done), `firstPlannedStopAct` (when the planned first stop itself was done; info only), minutes after station midnight. `lateMin` = earliest actual arrival minus planned first-stop time (negative = early). `expDep`/`expBasis` stay in the output for compatibility only.
- Text wording: "you reached your first stop about N min after Amazon's planned first-stop time" (or "you have not reached a stop yet, about N min after Amazon's planned first-stop time"). The details panel "First stop" line shows the first actual arrival vs the planned first-stop time.
- The v1 practice draft in the core (`msg` field) is now signed `- BRDZ Dispatch` (was `- BRDZ Robot`), matching Clifford's Dec 12 decision. The page and sender texts were already signed `- BRDZ Dispatch`.
- Example: Dec 14 DII5 CX347 Brian Cruz was flagged 34 min late by the old rule; he reached his first stop about 12:55 PM vs a 1:07 PM plan, so he is **not** a late start.
- Rows already written to the sheet before this change keep the old `lateStart` flag until the next Late RTS on-road run rewrites them.
- Backup of the pre-change files: `/workspace/ops-center-build/late-rts-backups/2026-12-14-pre-latestart/`.
- Backup of the files before the Dec 15 refinement: `/workspace/ops-center-build/late-rts-backups/2026-12-15-pre-earliest-arrival/`.
