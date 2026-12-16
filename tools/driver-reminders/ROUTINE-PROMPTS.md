# Routine prompts: Driver Reminders (GRO-22)

All schedules are in Clifford's time zone (America/Detroit = ET). Every routine runs 7 days a week because BRDZ delivers every day.
They use these connectors: Slack **user-slack-brdz-robot** (read-only), **user-google-sheets** (write the two tabs), and **user-quo** (send, LIVE mode only).
Texting mode is in `/workspace/pickup-cdf-reminder/config/settings.json` (`node pipeline/mode.js` prints it). It is **practice** until Clifford says the reminder texts can go to drivers.

| Routine | Cron (ET) | Timing | Why |
|---|---|---|---|
| reminders-compile-dii5 | `30 10 * * *` | flexible, lateMinutes 0 | Cortex capture (~5 min) + lock waits finish before 11:00 AM ET |
| reminders-compile-dii4 | `30 11 * * *` (10:30 AM CT) | flexible, lateMinutes 0 | Ready by 11:00 AM CT (12:00 PM ET) |
| reminders-send-poll | `*/10 11-15 * * *` | flexible, ±4 min | Handles Text presses within ~10 min, 11:00 AM to 3:50 PM ET. Last run cleans up |

If Clifford wants the list to *start* compiling at 11:00 instead of being ready by 11:00, use `0 11 * * *` / `0 12 * * *`. The list then appears around 11:10.
Faster option (later): a webhook routine fired by an Apps Script `onFormSubmit` on the Late RTS Requests sheet, with the routine key kept in Script Properties and never on the page. That needs Clifford to set it up once. Until then, the poll is the sender.

---
## 1. reminders-compile-dii5 (prompt)
Compile today's DII5 Driver Reminders list for the Operations Center (pickups, first-leg/hub deliveries and high-risk CDF stops). Work in /workspace/pickup-cdf-reminder. Everything is read-only except the one Google Sheets write in step 5. Never post, react or send anything in Slack. Never click, save or assign anything in Cortex. Never print, copy or summarize a phone number.
1. Run `bash pipeline/cleanup.sh` (removes yesterday's private phone files).
2. With the BRDZ Robot Slack connector (read-only), read the channel #dii5-brdz-co-leaders-est (id C0AEUQZLDML): the messages since midnight ET today (up to 100). Save the connector's text exactly as returned to runs/<today ET>/slack-DII5.txt, then run `node pipeline/slack-cdf.js DII5 runs/<today>/slack-DII5.txt`.
3. Run `node pipeline/capture-reminders.js DII5` (it takes the shared browser lock, waits up to 12 min for it, and always releases it). Exit 5 = Cortex needs sign-in. Exit 3 = capture failed: run it once more. Exit 4 = lock timeout: run it once more.
4. Run `node pipeline/compile.js DII5`.
5. Make the one write_range it prints with the Google Sheets connector (values = the JSON array in the named file, stored literally). Then check the Reminders tab shows today's DII5 row.
Report: when everything worked, stay silent. If the capture or the write fails twice, or Cortex needs sign-in, send Clifford one short message in this Grok Bot chat saying what failed. Nobody else is messaged.

## 2. reminders-compile-dii4 (prompt)
The same as reminders-compile-dii5, but for DII4 (America/Chicago date), with these changes:
- Skip the Slack step. Run `node pipeline/slack-cdf.js DII4` with no file: DII4 has no high-risk CDF source yet, so DII4 gets pickups and first-leg/hub only.
- Then run `capture-reminders.js DII4` and `compile.js DII4`, and make the one write_range.
Same reporting: silent on success, one short message to Clifford in this Grok Bot chat on repeated failure.

## 3. reminders-send-poll (prompt)
Handle Driver Reminders "Text selected drivers" presses and DII5 CDF re-checks. Work in /workspace/pickup-cdf-reminder. Never print, quote, copy or save a phone number anywhere. Slack stays read-only. Never text anyone except what a REMIND QUO WAVE file lists.
1. Run `node pipeline/send-check.js`. If it prints NOTHING TO DO, go to step 5.
2. For each "SENDS ROWS: write_range …" line, make that write with the Google Sheets connector (values = the JSON array in the named file, stored literally, appended at the printed cell).
3. For each "REMIND QUO WAVE: <file>" line (LIVE mode only; it never appears in practice mode):
   - Send its texts with ONE code cell that reads the file inside the code and calls Quo send-message once per entry of `calls`, from the wave's `from` number (Quo Operations +16163334085, inbox PNX0ANYmnR), to `to`, with `content` exactly as written. Phone numbers must never appear in the cell source or its output.
   - In the same cell, write a results file mapping each `route` to "ok" or a short error with no numbers. Print only route=status.
   - Then run `node pipeline/send-record.js <wave file> <results file>` and make the SENDS ROWS write it prints. Never send a wave twice: send-record deletes it.
4. For each "CDF RECHECK: DII5 …" line: re-read #dii5-brdz-co-leaders-est with the BRDZ Robot Slack connector (read-only, today's messages), save the text to runs/<today>/slack-DII5.txt, then run `node pipeline/slack-cdf.js DII5 runs/<today>/slack-DII5.txt` and `node pipeline/compile.js DII5`, and make its Reminders write_range. This uses the morning Cortex capture: do not open the browser.
5. If it is 3:45 PM ET or later, run `bash pipeline/cleanup.sh --all` (deletes today's private phone and wave files).
Report: silent when everything worked, including practice-mode presses. If a Quo send fails, or a sheet write fails twice, send Clifford one short message in this Grok Bot chat with the routes and reasons (masked phones only). Nobody else is messaged.

---
## Before creating the routines
- The Quo connector may ask the owner to approve each send in a scheduled run. Before live mode, Clifford should choose "always allow" for user-quo send-message on this routine.
- Going live = Clifford says so → `node pipeline/mode.js live`. The next compile's banner disappears. Already-compiled lists keep showing practice until the next compile, while sending follows settings.json immediately.
