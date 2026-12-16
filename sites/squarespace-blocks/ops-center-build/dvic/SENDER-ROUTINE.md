# Box routines: DVIC under-90 text sender (watcher) and automatic checks (spec; NOT created: Lucy creates the routine)

Updated Dec 14, 2026. The text flow is now: dispatch opens the DVIC page, presses **Text** on an under-90 row, reviews or edits the pre-filled message, presses **Send text** -> the page files a request through the Form -> the **watcher routine** below sends it from the BRDZ Operations line in **Quo** to the driver's **personal phone** -> RequestStatus shows Sent / Failed on the page. **Nothing is automatic.**

Two spreadsheets (see `DATA-FORMAT.md`):
- **BRDZ DVIC Requests** (`1eCsweIOr1DQ4N7H4viXBizJ_i1W_EcUIZvo65WKaFOs`): read the `Requests` tab. Never write here.
- **BRDZ DVIC Data** (`1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M`): the sender appends only to `RequestStatus`.

Private files (never in a sheet or on the page): `/home/box/dvic-private/` (0700, files 0600): `personal-phones-<ET day>.json` (the Associates read), `state-<ET day>.json` (claims; last 4 digits only), transient `wave-*.json` (phone numbers; deleted by send-record) and `results-*.json`, `rows-*.json`. `DVIC_PRIVATE` overrides the folder for tests.

## A. Watcher routine (texts)
**Schedule:** `CRON_TZ=America/Detroit`, `*/3 10-14 * * *` plus `0-30/3 15 * * *` (every 3 minutes, 10:00 AM to 3:30 PM ET, about 120 runs/day; the page promises "within about 3 minutes"). Cheaper: `*/5 10-14 * * *` plus `0-30/5 15 * * *` (about 72 runs; change the page's "about 3 minutes" to 5). Include weekends; skip nothing (a day with no checks has no under-90 rows, so requests are rejected as not on the list).
**Connector approvals:** set **Quo send-message to "always allow"** for this routine (it is the one external send), and let Google Sheets appends run unattended. Otherwise each run waits on an approval card.
**A run with nothing pending** costs one Requests-sheet read inside `send-check.js` (no model work beyond the one command).

### Routine prompt (save exactly)
```
BRDZ DVIC under-90 text sender (Clifford Stumme's DSP). Approved by Clifford Dec 14 2026. Dispatch writes or edits the text on the DVIC page and presses "Send text"; this routine ONLY delivers texts dispatch queued, from the BRDZ Operations line in Quo (+16163334085) to the driver's PERSONAL phone. You never write, change or decide a message yourself.

HARD RULES
- Never print, quote, copy into chat, or save anywhere a phone number or a message body. Print only the lines the scripts print and "request_id=ok|error".
- Send ONLY what is in a SEND WAVE file, ONLY with the send cell below, ONLY once per request_id. Never retry a text whose outcome is unknown or errored; never re-send. Never send to the Operations number.
- No Slack, no Discord, no Cortex writes. Do not change routines or files other than via the commands below.
- Work in /workspace/ops-center-build/dvic (all commands are run from there).

EACH RUN
1. Run: node sender/send-check.js
   - "BUSY: ..." -> stop this run (go to step 7).
   - "NOTHING TO DO" -> go to step 6.
   - "PHONES MISSING: ..." -> run: node pipeline/dvic-associates.js
       exit 0 (prints PHONES OK / PHONES READ) -> run node sender/send-check.js once more.
       exit 5 (Cortex sign-in needed) -> tell Clifford once today: "DVIC texts are waiting but Cortex needs a sign-in to read driver phone numbers." Then go to step 6.
       exit 3, 4 or 6 -> do nothing more now (requests stay pending and expire after 20 minutes); if it is exit 3, tell Clifford once today what the script printed (it never prints phone numbers). Go to step 6.
2. For EACH line "SHEET ROWS: <file>" (and any further ones in later steps): run one code cell that appends that file's rows to the RequestStatus tab, BEFORE any send:
     import { shell } from "bot/box"; import { appendRows } from "connectors/user-google-sheets";
     const f = "<file from the SHEET ROWS line>";
     const rows = JSON.parse((await shell({ command: "cat " + f })).stdout);
     const r = await appendRows({ spreadsheetId: "1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M", sheet: "RequestStatus", values: rows, parseInput: false });
     console.log("appended", rows.length);
   If the append fails, still continue to step 3 (the local claim already prevents double sends); mention it once in your final line.
3. For EACH line "SEND WAVE: <file> (N text(s))" run exactly ONE code cell (set WAVE to the file path from that line, nothing else changes). The cell is safe to run again after an approval prompt: it saves each result the moment it exists and skips ones already saved.
     import { shell, writeFile } from "bot/box"; import { sendMessage } from "connectors/user-quo";
     const WAVE = "<file from the SEND WAVE line>";
     const RES = WAVE.replace("/wave-", "/results-");
     const cat = async (p: string) => { const r = await shell({ command: "cat " + p + " 2>/dev/null; true" }); return r.status === "exited" ? r.stdout : ""; };
     const wave = JSON.parse(await cat(WAVE));
     let results: Record<string, string> = {};
     try { results = JSON.parse((await cat(RES)) || "{}"); } catch { results = {}; }
     if (wave.from !== "+16163334085") throw new Error("wave is not from the Operations number");
     const out: string[] = [];
     for (const c of wave.calls) {
       if (results[c.request_id] === undefined) {
         let v = "ok";
         if (!/^\+1[2-9]\d{9}$/.test(c.to) || typeof c.content !== "string" || c.content.length < 10 || c.content.length > 480) v = "error: bad wave entry (invalid)";
         else {
           try { const res = await sendMessage({ from: wave.from, to: c.to, content: c.content }); const t = JSON.stringify(res); if (/"isError":\s*true|"error"|"success":\s*false/i.test(t)) v = "error: " + t.slice(0, 300); }
           catch (e) { v = "error: " + String((e as any)?.message ?? e).slice(0, 300); }
         }
         results[c.request_id] = v;
         await writeFile({ path: RES, contents: JSON.stringify(results) });
       }
       out.push(c.request_id + "=" + (results[c.request_id] === "ok" ? "ok" : "error"));
     }
     console.log(out.join("\n"));
   If the cell is declined or times out, do NOT start another send; go to step 4 (unrecorded sends stay "sending" and are never re-sent).
4. Run: node sender/send-record.js <wave file> <results file: the wave path with "/wave-" replaced by "/results-">
   If the send cell never ran (no results file), skip this step: those texts stay "sending" and are never re-sent. Then append any "SHEET ROWS: <file>" it prints with the step 2 cell.
5. Lines starting "NOTE: STUCK" -> tell Clifford one short line (it names who: "check the Operations inbox in Quo before sending again"). "NOTE: NO PHONE" lines need no message (the page shows a failed pill to dispatch).
6. SUMMARY STEPS, by the current ET time (the box clock is ET). The scripts remember what they already reported, so calling them on every run in the window is safe:
   - 12:45 PM to 2:00 PM: node sender/summary.js DII5 --always
   - 2:45 PM to 3:30 PM: node sender/summary.js DII4 --always
   - On the last run (3:25 PM or later): node sender/summary.js DII5 --final ; node sender/summary.js DII4 --final ; then: bash sender/cleanup.sh --all
   Send everything printed between SUMMARY START and SUMMARY END to Clifford as your final reply in this chat (not Slack): it is his list of who got texted. If a script prints NOTHING TO REPORT or BUSY, say nothing about it.
7. Finish with ONE short line (e.g. "DVIC texts: 1 sent" or nothing to report). Never mention numbers or message text.
```

## What each script does (all in `sender/`, plus `pipeline/dvic-associates.js`)
- `send-check.js`: reads Requests + RequestStatus (gviz, no auth). Stops with NOTHING TO DO if nothing is pending. Otherwise reads Status + Rows_*, runs `decide()`, resolves personal phones privately (`phones.js`), **claims each text locally as `sending` first**, then writes `rows-*.json` (RequestStatus rows without phone numbers) and `wave-*.json` (the Quo calls). Takes a lock (`lock.d`) so overlapping runs cannot double-claim.
- `pipeline/dvic-associates.js`: read-only Cortex Associates read (shared box browser, takes the browser lock itself). Writes `personal-phones-<ET day>.json`. Skips if today's file exists; 8-minute backoff after a failed try. Exit 0 ok, 3 read failed (prints field names only), 4 lock timeout, 5 sign-in needed, 6 retry later.
- `send-record.js <wave> <results>`: results `ok` -> `sent`; a clear Quo refusal or a declined approval -> `failed` (does not count toward limits; dispatch may press Text again); anything else stays `sending` and is **never re-sent** (after 10 minutes send-check reports it `failed`: "No confirmation from Quo. Check the Operations inbox in Quo before sending again"). Deletes the wave file.
- `summary.js DII5|DII4 [--always] [--final]`: the list for Clifford (name, route or sweeper, van, seconds, who pressed Send, time, sent / not confirmed / not sent). No phone numbers. `--always` prints even when empty; each text is reported once.
- `cleanup.sh [--all|--stale]`: removes transient files; `--all` (end of day) also removes the day's personal-phones and attempt files. State files (names, last 4 only) are kept 3 days.

## B. Automatic checks (separate exact-time routines, CRON_TZ=America/Detroit)
These write only to the **data** sheet (Rows then Status). They do not read the Requests sheet.

| Station | Times | Cron (ET) |
| --- | --- | --- |
| DII5 | 10:30, 11:00, 11:30, 12:00, 12:30 ET | `30 10 * * *`, `0,30 11-12 * * *` |
| DII4 | 11:30, 12:00, 12:30, 1:00, 1:30 CT = 12:30, 1:00, 1:30, 2:00, 2:30 PM ET | `30 12 * * *`, `0,30 13-14 * * *` |

Daily, **weekends included**, skipping no-route days (July 4, Thanksgiving, Dec 25, Dec 26, Jan 1). Each run: read Cortex (read-only) → `computeSnapshot` (all pre-trips from station-local midnight up to now; newest per inspector+van; post-trips ignored) → write Rows then Status (`trigger=auto`). A failed check writes a `failed` Status row with the reason and notifies Clifford in chat. After the last automatic check of the day, only a person pressing Refresh starts a check.
Cron strings: DII5 = `30 10 * * *` plus `0,30 11-12 * * *`; DII4 = `30 12 * * *` plus `0,30 13-14 * * *` (both CRON_TZ=America/Detroit). Overlapping checks are harmless: `decide` merges them.

## Safety summary
- A text goes out only because a dispatcher pressed **Send text** and the request passed `decide()`; no routine texts on its own.
- Recipient is the driver's personal phone from Cortex Associates; never the Operations number; ambiguous or missing -> refuse, never guess.
- Claimed locally before any send, one Quo call per text, result saved immediately, an unknown outcome is never retried.
- 2 per driver per day, 30 minutes apart, expires after 20 minutes, max 10 per run, plain text only, no links, 10-480 characters including "- BRDZ Robot".
- No phone numbers or message bodies in sheets, page, logs, routine output or summaries. No Slack or Discord posts. Read-only Cortex.

## GRO-59 note (Dec 14, 2026)
The 90-second check is now van-based (Cortex Fleet DVIRs; see DATA-FORMAT.md). The sender is unchanged: it texts only names on the latest `under90` list, which now holds only operational vans with no post-trip. The check itself never sends texts.

## Associates list fix (Dec 14, 2026, 2:10 PM ET)
- Root cause: the Cortex Associates page ignores `station=ALL` in its URL and requests only ONE station (`station=DII5`), so reading "the page's own request" gave DII5 only (181 rows; 7 of the DII4 drivers). Fixed in `pipeline/associates-sniffer.js` (`__dvAssocLoad`) + `pipeline/dvic-associates.js`: after the page loads, the same read-only GET (same signed-in session) is made for ALL, DII4 and DII5, merged by transporter id, and each associate is tagged with its station.
- The private file now carries `complete` (true only when all three reads returned rows) and `stations` counts. A file that is not complete (or is from before the fix) is never trusted: `dvic-associates.js` re-reads it (8-minute backoff) and `send-check.js` leaves a request pending ("PHONES MISSING") instead of failing it when the driver is not in an incomplete list. The script also merges the list into Pace Check's private day files (counts only).
- Matching: transporter id first (`<private>/driver-ids-<ET day>.json`, names -> Cortex transporter ids, written by `dvic-post.js` after each check, mode 600, no phones; removed by `cleanup.sh --all/--stale`), then the name rules.
- New wording when the driver is not in the list: "No phone on file for this driver in today's Associates list, so no text was sent" (complete list) or "No phone on file in today's Associates list (list may be incomplete), so no text was sent". The page only shows the detail as a tooltip; it does not parse it.
