# RUNBOOK: BRDZ Discord efficiency (scheduled routines)

Everything runs from `/workspace/brdz-discord-efficiency` (`cd` there first). Times are America/Detroit (= ET). DII4 is Central: 10:51 CT = 11:51 ET.
Decisions (Clifford, Dec 8; lean schedule approved Dec 8): Discord posts go out FOR REAL as BRDZ Robot. Progress texts: PRACTICE until texting is switched live (Dec 11 2026: Clifford approved live Quo texts from the Operations number to each enrolled driver's ROUTE-ASSIGNED phone, never their personal number; see 3.5 and 6c-live; the shipped mode in config/texting.json is still practice until the routine prompt is updated). In practice mode nothing is sent to drivers or through Quo and the text bodies go to Clifford in the routine's final chat message. Check-in texts use the trimmed one-segment format (Dec 13 2026): "CX311 at 7:28p: 142/167 stops. ~41 min BEHIND plan. Last delivery ~8:32p. Clock-out ~9:54p vs 10-hr block end 10:00p = ~6 min EARLY." No pace %, no sign-off; only the route-complete text is signed "- BRDZ Robot". Texts go to the newest phone on record for the route. Morning post = the simple Stand-up / Departs / Clock Out table. Block end = 10 h. Browser clashes: **never skip; whichever job comes second waits for the browser and runs late.**

Hard rules: post only in the two #🕗-efficiency-aka-daily-progress channels below. Never post anywhere else (no Slack, no other channel, no DMs). Never reply to, react to or click anyone's messages. Never touch Squarespace. Never print keys or passwords. Cortex is read-only (never Save/Assign/Unassign/Edit). Never type a password: sign-in goes through the vault + the sign-in skill only (see 1.6).

| Station | Discord server / channel | URL |
| --- | --- | --- |
| DII5 (ET) | BIG RED DII5 / #🕗-efficiency-aka-daily-progress | https://discord.com/channels/1338554115969781834/1338554116175167592 |
| DII4 (CT) | BIG RED DII4 / #🕗-efficiency-aka-daily-progress | https://discord.com/channels/1532467808103829696/1532467811341828309 |

## 0. Where things live
| What | Where |
| --- | --- |
| Message text to post (one file per message) | `out/<date>/send/<ST>-routeplan-1.txt`, `-2.txt`…, `<ST>-optin.txt`, `<ST>-leaderboard-<slot>.txt` |
| Drafted data (route plan rows, enrollment, text waves, leaderboards) | `out/<date>/*.json` |
| Day state (what was posted, message ids, enrolled drivers + routes, waves, failures; never phone numbers) | `state/<date>-<ST>.json` (`node scripts/eff.js status --station DII5`) |
| Reactor lists | `state/reactors-<ST>-<date>.json` |
| Snapshots used (names inside) | `data/snap-<ST>-<date>-pre.json`, `-live.json`; driver context `data/ctx-<ST>.json`; sign-out CSV `data/raw/` |
| Browser lock (shared with the Late RTS 15-minute run) | `/workspace/ops-center-build/late-rts/runs/LOCK.json` |
Files with driver names are deleted by `scripts/cleanup.sh` (run by the end-of-day routine, section 4).

## 1. Building blocks (used by every slot)

### 1.1 Browser lock: take it, hold it only while the browser is in use, always release it
Only one computerUse may use the browser. The Late RTS 15-minute run (`:01/:16/:31/:46`) holds `runs/LOCK.json` for about 3 to 14 minutes. Discord morning jobs and the Late RTS run **wait for each other** instead of skipping. Leaderboards and the DII4 sign-up read run INSIDE the Late RTS run, under its lock (section 3).
```
# 1) start waiting (background; a Shell call times out after 13 min, the wait can be up to 30)
node scripts/browser-lock.js acquire --job <job-name> --wait-min 30        # Shell block_until_ms: 0
# 2) wait for the answer (repeat AwaitShell up to 3 times if needed; pattern below)
AwaitShell shell_id=<id> pattern="LOCK (ACQUIRED|TIMEOUT)" block_until_ms=780000
# 3) ... browser work ...
# 4) ALWAYS, even after a failure:
node scripts/browser-lock.js release --job <job-name>
node scripts/browser-lock.js status                                           # shows who holds it
```
- `LOCK ACQUIRED` (exit 0) means the browser is yours. Start the browser work right away; a lock older than 25 minutes counts as stale and may be taken over by anyone, so finish within ~20 minutes (or `node scripts/browser-lock.js renew --job <name>` once).
- `LOCK TIMEOUT` (exit 10) means nothing was taken after 30 minutes. Do not use the browser; tell Clifford which slot was missed (one line) and stop. The state file still says "not posted", so a later manual run is safe.
- `release` only removes a lock this job took. If it says "not ours", leave it alone.
- Job names: `morning-DII5`, `morning-DII4` (the only routines that take the lock themselves).
- Order matters: do all no-browser work first (sheet reads, builds); take the lock only when the browser is needed.

### 1.2 Never double-post (guard / record)
Before opening the browser to post anything:
```
node scripts/eff.js guard --station DII5 --what routePlan            # or: --what optIn   |   --what leaderboard --slot 3:15p
```
- exit 0 `OK TO POST`: it marks the item "posting". Go ahead.
- exit 20 `ALREADY POSTED`: do **not** post. Release the lock and end.
- exit 21 `UNKNOWN`: an earlier attempt started but was never confirmed. Open the channel and run the read-back (1.4). If the message(s) are there, `record --status posted`; if none are there, `record --status failed`, then `guard` again. For a multi-part route plan, if only some parts exist, post only the missing parts.
After the read-back shows the post is there exactly once:
```
node scripts/eff.js record --station DII5 --what routePlan --status posted          # opt-in adds: --what optIn --status posted --message-id <id>
node scripts/eff.js record --station DII5 --what leaderboard --slot 3:15p --status posted
```
If posting failed and the read-back proves nothing was posted: `record ... --status failed --note "what happened"`. If you cannot tell, leave it as "posting" and tell Clifford (the next guard will force a channel check).

### 1.3 Posting (the browser agent's steps; `scripts/discord-tasks.js` writes these into each brief for you)
Prepare, in the shell, before starting the browser agent:
```
node scripts/msg-serve.js start          # prints http://127.0.0.1:<port>/<file>.txt for every message file of today
```
Browser steps (computerUse), per station:
1. Open the channel URL from the table above. Confirm the server name (BIG RED DII5 or BIG RED DII4), the channel header (#🕗-efficiency-aka-daily-progress) and that you are signed in as BRDZ Robot (bottom-left user panel). If you see a login page, account picker or "Welcome back", STOP (see 1.6).
2. Open DevTools (F12) > Console. First time only: type `allow pasting` and Enter. Run this "before" listing and keep the output:
   `[...document.querySelectorAll('li[id^="chat-messages-"]')].slice(-8).map(li=>li.id.split('-').pop()+' | '+(li.querySelector('[id^=message-username]')?.innerText||'')+' | '+(li.querySelector('[id^=message-content]')?.innerText||'').replace(/\s+/g,' ').slice(0,70)).join('\n')`
   Close DevTools (F12).
3. For each message file, in order (route plan: part 1 is the intro + title, then the table parts (1/n)…(n/n)):
   - New tab, open `http://127.0.0.1:<port>/<file>.txt`, click the page, Ctrl+A, Ctrl+C, close the tab. (The server sends UTF-8; the text must look right, with no "Â" or "â€".)
   - Click the Discord message box, Ctrl+V. Look at the box: the first line, the table (inside ``` marks) and the last line must match the file. Do not edit it.
   - Press Enter ONCE. Wait 3 seconds. Never press Enter twice, never re-paste if the box is empty and you are unsure: do the read-back first.
4. Read-back (1.4). Report the message ids.
Then in the shell: `node scripts/msg-serve.js stop`.
Typing long text is NOT allowed (slow, loses emoji); only paste.

### 1.4 Read-back (proves each message posted exactly once)
Run the same console line as in step 2 again. Compare with the "before" list: exactly the new messages you intended appear, each once, in order, from BRDZ Robot, and the table text is complete (the last row of the table is present). The opt-in is its own last message; its id is the one to record (`--message-id`). The listing also shows each message's time, so "posted today" is visible. If something is duplicated: do not delete anything yourself; tell Clifford which message ids are duplicates.

### 1.5 If a step fails (general)
- Browser/page problem before pressing Enter: nothing posted. `record --status failed --note "..."`, release the lock, tell Clifford in one line.
- Problem after pressing Enter (page froze, unsure): read the channel (1.4). Only if the message is definitely absent may you retry, and only once.
- Cortex capture failure (route plan): see 2.4.
- Never post a partial table as if it were complete, and never post explanations or apologies in the channel; tell Clifford instead.
- Lock timeout: see 1.1. Data too old or missing: do not post; tell Clifford.

### 1.6 Sign-in readiness check (every browser job, first thing)
If Discord shows a login page / account picker / "Welcome back" / captcha: STOP. Release the lock. Use the sign-in skill and the vault login for Discord (vault ref 8156432, account BRDZ Robot / brdzstummec@gmail.com); the password is only ever filled by the browser's secure-fill, never read. A 2FA code or captcha means ask Clifford. Do not use another account. If you cannot sign in within ~5 minutes: tell Clifford, mark the slot failed, release the lock.


## 2. Morning run, one per station (one browser trip each)
| Routine | Fires | Posts at | What |
| --- | --- | --- | --- |
| DII5 morning | 9:44 AM ET | 9:51 AM ET | DII5 route plan (Departs / Last Stop / Clock Out; no Stand-up since Dec 14 2026), then the DII5 red-heart opt-in as its own final message right under the table |
| DII4 morning | 11:44 AM ET | 10:51 AM CT = 11:51 AM ET | DII4 route plan, then the DII4 opt-in; **plus** the DII5 ❤️ sign-up read (DII5 deadline 11:15 AM ET has passed) |
The opt-in text keeps Claude's exact wording ("by 11:15am" for DII5, "by 12:00pm" for DII4; constants in `src/efficiency.js`, not built from the post time).

### 2.1 No-browser prep
```
node scripts/other-names.js --fetch                    # scorecard "Other Names" (used for enrollment); safe to repeat
node scripts/eff.js routeplan --station DII5 --fresh   # Dec 14 2026: ALWAYS exit 6 (NEED CAPTURE) -> always do a new Cortex capture right before posting (see the last section). --auto now only builds from a local snapshot <= 30 min old.
                                                       # exit 6 "NEED CAPTURE": do 2.2 steps 1-2 now, steps 3-6 after taking the lock
```
### 2.2 Pre-loadout capture (Dec 14 2026: always, every morning, right before posting)
1. (Optional since Dec 14 2026: the route plan no longer uses the sign-out sheet; skip steps 1 and, if no CSV is saved, step 2 still works.) Sign-out stand-ups (no browser): Sheets connector `user-Google-sheets` `read_range` (read-only), `ranges:[{"sheet":"TODAY"}]`, `maxChars:250000`, spreadsheetId DII5 `1B8bi6RBEtOCqBQnwVyCAgzTM-LGXOjLv4qcusN2mzP0`, DII4 `1J_zCY2OTr2Y2Dqy_CPedJlMoBzO8V5HlM9lleL43uCk`. Save the result (the raw JSON file the tool writes is fine) as `data/raw/<ST>-signout-TODAY.csv`. Check it says `"truncated": false`.
2. `node scripts/make-ctx.js DII5`  (exit 3 prints what is missing). It prints how many stand-up rows were read.
3. Take the lock (1.1, job `morning-DII5`).
4. `node scripts/pre-prep.js DII5`  prints the server port and writes `out/<date>/PRE-BRIEF-DII5.md`.
5. Start ONE computerUse subagent with the full text of that brief (Read the file and pass it as the task). It opens Cortex for the station, pastes `brdz-pre-capture.js` in the Console and waits for `DONE` (route list, then each CX route's detail view for the Last Stop column: about 5 to 9 minutes for DII5, 3 to 4 for DII4; hard limit 11; routes it cannot read stay blank). When the box Chrome is up, `node scripts/pre-capture-cdp.js DII5` does the same without a GUI subagent (budget 11 min). The file `brdz-pre-DII5.json` lands in `/home/box/Downloads`. (Only the Cortex route list is read; nothing is clicked.)
6. `node scripts/pre-build.js DII5`  builds `data/snap-DII5-<date>-pre.json` locally (it does NOT write to the Late RTS sheet), deletes the capture and stops the capture server. Exit 4 = REFUSED (bad capture): retry steps 4 to 6 once; if it fails again, go to 2.4. It warns when fewer than half of the drivers matched a stand-up time (then the sign-out TODAY tab probably is not updated yet): continue; those rows are marked `*` (Stand-up blank; footnote `* = check VTO channel for stand-up time`). (No longer relevant since Dec 14 2026: no Stand-up column.)
Keep the lock for 2.3 (do not release in between): the capture and the posts are one browser trip.

If the capture fails twice: no route plan (never a guess). `node scripts/eff.js record --station DII5 --what routePlan --status failed --note "capture failed"`, tell Clifford one line, continue with 2.3: it then posts only the opt-in. `src/capture-routeplan.js` stays unused.

### 2.3 Plan the trip and post
```
node scripts/discord-tasks.js morning DII5      # or DII4
```
- Prints `DISCORD BRIEF: out/<date>/DISCORD-BRIEF-morning-<ST>.md` and `AFTER:` lines. It runs the guards itself (an item already posted is left out; a half-done one is marked "check the channel first" in the brief), drafts the route plan + opt-in files, starts the 127.0.0.1 message server, and for DII4 adds task T3 (DII5 reactions) when DII5's opt-in is posted, its deadline has passed and DII5 is not enrolled yet.
- `NOTHING TO POST` = all done: release the lock, end quietly. Exit 6 = no snapshot yet (2.2).
- Wait until the post time (9:51 ET / 11:51 ET) if early, then hand the brief's full text to ONE computerUse subagent: T1 route plan parts, T2 opt-in (last message), T3 reaction read. It reports `POSTED <ids>` / `ALREADY THERE <id>` / `FAILED <reason>` / `REACTORS ...` / `REACTORS NONE`.
- Run the matching `AFTER:` commands: `eff.js record ... --status posted` (opt-in with `--message-id <opt-in id>`), and for T3 `reactors.js DII5` + `eff.js enroll --station DII5 ... --auto`, which prints a `ONE-LINE:` for Clifford.
- Always: `node scripts/discord-tasks.js finish` and `node scripts/browser-lock.js release --job morning-<ST>`.

## 3. Late RTS 15-minute run extras (leaderboards, DII4 sign-ups, practice waves)
No separate routines. The Late RTS run (fires :01/:16/:31/:46) calls `pipeline/onroad-extras.sh` AFTER its capture, sheet writes, verify and requests, and BEFORE its cleanup (ONROAD-RUN.md step 6b). The hook calls `node scripts/discord-tasks.js extras`, always exits 0, and decides from the run's start time (`runs/LOCK.json` startedAt) and the day state (`src/schedule.js`):
| Item | Due in | Data | Guard |
| --- | --- | --- | --- |
| Leaderboards, both stations (top 5 fastest vs. Amazon's plan, minutes ahead only; the "Best pace today" % list was dropped Dec 13 2026) | the run starting within 15 min after 3:15, 6:15, 9:15, 10:30 PM ET (fires ~3:16, 6:16, 9:16, 10:31). Slots are labelled DII5 3:15p/6:15p/9:15p/10:30p, DII4 2:15p/5:15p/8:15p/9:30p | the Snapshots live row this run just wrote and verified (at 10:31 DII5 is out of its window, so its 10:16 row is used; limit 35 min) | guard/record per slot; stale or missing data = recorded `missed`, never posted later |
| DII4 sign-up read | first run at or after 12:00 PM CT (1:01 PM ET), until done | ❤️ reactors on the DII4 opt-in (message id from the morning) | `enrolledAt` set by enroll; only if the opt-in was posted |
| DII5 sign-up read (fallback) | only if the DII4 morning run did not do it | same | same |
| Text waves (no browser) | **Both stations on the :30** (Dec 12 2026, one combined Quo batch): DII5 12:30p..9:30p ET, DII4 1:30p..9:30p CT. DII5 hour h ET and DII4 hour h-1 CT are the same instant, so 12:30p ET has DII5 only, 2:30p..9:30p ET both stations, 10:30p ET (= DII4 9:30p CT) DII4 only. Built by the :15 ET run (window: run start from 15 min before to 30 min after the wave, so the :45 run catches a skipped :15 run). PRACTICE mode: one block per station as before; LIVE: ONE combined batch (3.5) | newest live row (35 min limit) | once per wave per station (`waves[].slot`); only when someone is enrolled |
Output lines: `PRACTICE BLOCK: <file>` (send the text to Clifford in chat), `DISCORD BRIEF: <file>` (ONE computerUse, still under the Late RTS lock; the hook resets the lock clock so the next prep cannot take over mid-post), `AFTER: ...` (commands per reported result; enroll prints the `ONE-LINE:` for Clifford), `NOTE: ...`, `EXTRAS: nothing due`, `EXTRAS ERROR` (ignored). Text waves are PRACTICE unless texting is live (3.5): then the hook prints `LIVE QUO WAVE: <file>` / `LIVE SUMMARY: <file>` instead of `PRACTICE BLOCK`, and the routine sends through user-Quo.

### 3.5 LIVE Quo pace texts (Dec 11 2026; Clifford: "use Quo to send these pace updates to the drivers' phone numbers of record, using the Operations number", then "use their phone number assigned to their route, not necessarily their personal number under associates")
Mode: `node scripts/eff.js texting` shows it; `--set live|practice` saves it in config/texting.json (shipped as **practice**: flip it in the same step that the routine prompt is updated, see 6c-live). `EFF_TEXTING=live|practice` overrides the file; `discord-tasks.js extras --practice` / `eff.js textwave --practice` always force practice.
- **From:** Quo inbox "Operations", id `PNX0ANYmnR`, number `+16163334085` (confirmed with user-Quo list-inboxes). The send file always uses that exact E.164 value.
- **To:** each enrolled driver's ROUTE-ASSIGNED phone (Cortex route page, Contact, Current device). The on-road capture (`capture-onroad.js`) watches the page's own responses for phone-like fields whose field/parent key or sibling label says device/work/assigned (never personal/associate/emergency/home) AND that are tied to exactly one route (an ancestor routeId/routeCode, or the route id in the request URL). The CDP driver writes them to `/home/box/Downloads/lrts-phones-<ST>.json` (0600; its OWN file: never in the capture JSON that goes to the sheet and history, and deliberately not named lrts-<ST>-live*.json, which onroad-post.sh would pick up as the capture). The capture log prints `PHONES <ST> n/m ...` (counts and field PATHS only, never numbers). **The exact Cortex field name is still to be confirmed on a live run**: if n=0 the line lists the phone-like field paths it saw, and nobody is texted.
- **Never falls back** to a personal number: `eff.js textwave` takes numbers only from that file, normalises to `+1XXXXXXXXXX` (NANP only), and skips (with a `NOTE:` naming the driver and reason) anyone whose route phone is missing, invalid, equal to the Operations number, or shared with another enrolled route (ambiguous). The file must be this station and day and under 60 min old.
- **Dedupe:** state `texts[]` holds `{code, slot, at, status}`; building a live wave first CLAIMS every text as `sending`, and any code already `sent` or `sending` for the same (date, station, slot, route) is skipped, so a re-run never texts a driver twice for a wave. `record --status sent` confirms; `--status failed` (clear refusal, nothing sent) releases the claim so the wave can be rebuilt; an unknown outcome is left as `sending` (never retried). `--codes CX1,CX2` records one Quo call at a time. A route-complete text is never repeated.
- **Output of the hook (live):** `LIVE QUO WAVE: <file>` (transient `lrts-quo-wave-ALL.json` since Dec 12 2026, built from each station's `lrts-quo-wave-<ST>.json`, holds phone numbers: `calls: [{tool, codes, args}]`; one recipient = `send-message {from,to,content}`, 2 to 40 = `send-bulk-messages {from, messages:[{to,content}]}` (personalized mode, a phone may appear once), more than 40 = several bulk calls), `LIVE SUMMARY: <file>` (names, codes, text bodies, last 4 digits only), `NOTE:` lines for skipped drivers, and `AFTER:` record commands. **eff.js and discord-tasks.js never send anything**; the routine sends through user-Quo.
- **Combined batch (Dec 12 2026, Clifford: "combine them"):** DII5 and DII4 waves are due in the same run (both on the :30, `src/schedule.js` `WAVES`). `discord-tasks.js extras` still builds each station separately with `eff.js textwave` (per-station claims `sending` in `state/<date>-<ST>.json`, per-station wave file `out/<date>/textwave-<ST>-*.json`, last 4 digits only), then merges the stations' transient send files into ONE `lrts-quo-wave-ALL.json` (0600; the per-station `lrts-quo-wave-<ST>.json` are deleted right after the merge): `{combined, date, slot, stations, from, inbox, inboxId, waves:{ST:{slot,waveFile}}, calls:[{tool, codes, refs, args}]}`. 1 total recipient = one `send-message`; 2 to 40 = ONE `send-bulk-messages` mixing both stations; more than 40 = several bulk calls (a lone leftover = `send-message`). `refs` are `ST:CODE` (the same route number can exist at both stations). A phone that two different stations would both text is ambiguous: neither is texted, the claims are released as `failed`, and a NOTE names them. Output: ONE `LIVE QUO WAVE:` line, ONE `LIVE SUMMARY: out/<ET date>/LIVE-ALL-<ET slot>.md` (station sections, route codes, names, last 4 digits, texts, 'Not texted' reasons) and `AFTER: ALL <slot> ET ...` lines: one `accepted` line (or one per call when chunked) that records each station's own codes (`eff.js record --station DII5 ... --codes ... && ... --station DII4 ... --codes ...`; always with `--codes`, so a released claim is never flipped to sent), plus `REFUSED` lines (`--status failed`) and an UNKNOWN-outcome note (record nothing). `onroad-prep.js` (start) and `onroad-cleanup.sh` (end of every run) delete `lrts-quo-wave-*.json`, the combined file included.
- **Privacy:** phone numbers exist only in the two transient files of one run (and the run's browser tab until the driver calls __lrLiveCleanup). `onroad-prep.sh` (start) and `onroad-cleanup.sh` (end, every run) delete both. State, out/*.json (wave files hold only `toLast4`), history/, the Snapshots sheet and chat never get a number.
- Tests (dry run, nothing is sent): `npm test` (test/texting.test.js) and `node /workspace/ops-center-build/late-rts/test/capture/route-phones.test.js`.

## 4. End of day (10:55 PM ET, no browser)
```
node scripts/eff.js eod                 # both stations: posts, enrollees, unmatched, practice waves, leaderboards posted/missed, failures
node scripts/discord-tasks.js finish    # stops a leftover message server
bash scripts/cleanup.sh                 # name-bearing files older than 2 days, sign-out CSVs, driver contexts
```
Send the eod text to Clifford in chat (one message).

## 5. Routine list (lean schedule)
| Routine | When (ET) | Browser |
| --- | --- | --- |
| DII5 morning | daily 9:44 AM | yes (own lock) |
| DII4 morning | daily 11:44 AM | yes (own lock) |
| Late RTS on-the-road (existing, prompt updated) | every 15 min, 12:15 PM to 12:00 AM | yes (its lock; extras inside) |
| End of day | daily 10:55 PM | no |
Retire the old separate opt-in, enrollment, text-wave and leaderboard routines.

## 6. Saved prompts (exact text; copies in `prompts/`)
### 6a. DII5 morning (9:44 AM ET daily)
```
BRDZ Discord efficiency: DII5 morning post (route plan + red-heart opt-in). Clifford Stumme asked for this to run every day. The target post time is 9:51 AM ET, and this routine fires at 9:44 AM ET so the post lands on time.

Work in /workspace/brdz-discord-efficiency and follow RUNBOOK.md section 2 exactly (station DII5).
1. No-browser prep: run node scripts/other-names.js --fetch, then node scripts/eff.js routeplan --station DII5 --auto. If it exits 6 (NEED CAPTURE), read the DII5 sign-out sheet's TODAY tab with the Google Sheets connector read_range (read-only, RUNBOOK 2.2 step 1), save it as data/raw/DII5-signout-TODAY.csv, and run node scripts/make-ctx.js DII5.
2. Take the shared browser lock: run node scripts/browser-lock.js acquire --job morning-DII5 --wait-min 30 in the background, then AwaitShell for "LOCK ACQUIRED" or "LOCK TIMEOUT". If the Late RTS run or another job holds the browser, wait for it; Clifford would rather this run late than skip. On LOCK TIMEOUT, don't use the browser: tell Clifford in one line that the DII5 morning post was missed, and end.
3. Only if step 1 said NEED CAPTURE: run node scripts/pre-prep.js DII5, hand the full text of the PRE-BRIEF file it writes to ONE computerUse subagent (Cortex route list only, read-only), then run node scripts/pre-build.js DII5. If it is REFUSED, retry once. If it fails again, don't post the route plan (never a guess): run node scripts/eff.js record --station DII5 --what routePlan --status failed --note "capture failed", tell Clifford in one line, and still continue with step 4, which then posts only the opt-in.
4. Run node scripts/discord-tasks.js morning DII5. It prints DISCORD BRIEF: <file> and AFTER: lines. (NOTHING TO POST means it's already done: release the lock and end quietly. Exit 6 means go back to step 3.) If it is still before 9:51 AM ET, wait until 9:51. Then hand the brief's full text to ONE computerUse subagent. It posts the route plan messages, then the opt-in as its own final message right under the table, in BIG RED DII5 > #🕗-efficiency-aka-daily-progress, and reads them back with message ids.
5. Run the AFTER: commands that match what the subagent reported, including recording the opt-in's message id. Then always run node scripts/discord-tasks.js finish and node scripts/browser-lock.js release --job morning-DII5, even after a failure.

Hard rules:
- Post only the files named in the brief, only in that one channel, as BRDZ Robot. Never post anywhere else: no Slack, no other channel, no DMs, and never send texts. Never reply, react or click reaction pills.
- Cortex is read-only: never click Save, Assign, Unassign or Edit.
- If Discord or Cortex shows a sign-in page, stop, release the lock, and report through WakeParent. Never type, read or print a password; sign-in goes through the vault and the sign-in skill only.
- Never print, copy or edit KEY/SHARED_KEY, any API key, token or password. Don't open or edit the live Squarespace page.
- Never invent numbers, and never post a guessed or partial table as if it were complete.
- Never post anything twice. If the brief or a guard says it's already there, don't repost. If the read-back shows a duplicate, don't delete anything; tell Clifford the message ids.

Reporting: when everything worked, stay silent. Only when something fails (missed post, capture refused twice, partial post, duplicate) send Clifford one short message here in this Grok Bot chat saying what and why.
```
### 6b. DII4 morning (11:44 AM ET daily)
```
BRDZ Discord efficiency: DII4 morning post (route plan + red-heart opt-in), plus reading the DII5 sign-ups. Clifford Stumme asked for this to run every day. The target post time is 10:51 AM CT (11:51 AM ET), and this routine fires at 11:44 AM ET. The DII5 opt-in deadline (11:15 AM ET) has passed by then, so this same browser trip also reads the DII5 red-heart reactions.

Work in /workspace/brdz-discord-efficiency and follow RUNBOOK.md section 2 exactly (station DII4).
1. No-browser prep: run node scripts/other-names.js --fetch, then node scripts/eff.js routeplan --station DII4 --auto. If it exits 6 (NEED CAPTURE), read the DII4 sign-out sheet's TODAY tab with the Google Sheets connector read_range (read-only, RUNBOOK 2.2 step 1), save it as data/raw/DII4-signout-TODAY.csv, and run node scripts/make-ctx.js DII4.
2. Take the shared browser lock: run node scripts/browser-lock.js acquire --job morning-DII4 --wait-min 30 in the background, then AwaitShell for "LOCK ACQUIRED" or "LOCK TIMEOUT". If the Late RTS run or another job holds the browser, wait for it; Clifford would rather this run late than skip. On LOCK TIMEOUT, don't use the browser: tell Clifford in one line that the DII4 morning post was missed, and end. The DII5 sign-up read will then happen in the next Late RTS run.
3. Only if step 1 said NEED CAPTURE: run node scripts/pre-prep.js DII4, hand the full text of the PRE-BRIEF file it writes to ONE computerUse subagent (Cortex route list only, read-only), then run node scripts/pre-build.js DII4. If it is REFUSED, retry once. If it fails again, don't post the route plan: run node scripts/eff.js record --station DII4 --what routePlan --status failed --note "capture failed", tell Clifford in one line, and still continue with step 4, which then posts only the opt-in (and the DII5 read).
4. Run node scripts/discord-tasks.js morning DII4. It prints DISCORD BRIEF: <file> and AFTER: lines. (NOTHING TO POST means it's already done: release the lock and end quietly.) The brief has T1 (route plan), T2 (the opt-in as its own final message, right under the table) and T3 (read the ❤️ reactors on today's DII5 opt-in) when each is due. If it is still before 11:51 AM ET, wait until 11:51. Then hand the brief's full text to ONE computerUse subagent.
5. Run the AFTER: commands that match what the subagent reported: record the posts and the DII4 opt-in message id, and for T3 run reactors.js plus eff.js enroll for DII5. Then always run node scripts/discord-tasks.js finish and node scripts/browser-lock.js release --job morning-DII4, even after a failure.

Hard rules:
- Post only the files named in the brief, only in BIG RED DII4 > #🕗-efficiency-aka-daily-progress, as BRDZ Robot. In the DII5 channel only read reactions (View Reactions, red heart tab); never post, react or click reaction pills there. Never post anywhere else: no Slack, no other channel, no DMs, and never send texts.
- Cortex is read-only: never click Save, Assign, Unassign or Edit.
- If Discord or Cortex shows a sign-in page, stop, release the lock, and report through WakeParent. Never type, read or print a password; sign-in goes through the vault and the sign-in skill only.
- Never print, copy or edit KEY/SHARED_KEY, any API key, token or password. Don't open or edit the live Squarespace page.
- Never invent numbers, and never post a guessed or partial table as if it were complete.
- Never post anything twice. If the brief or a guard says it's already there, don't repost. If the read-back shows a duplicate, don't delete anything; tell Clifford the message ids.

Reporting: send Clifford, here in this Grok Bot chat, the ONE-LINE that eff.js enroll prints for DII5 (who signed up and anyone who couldn't be matched). Otherwise stay silent when everything worked. Only when something fails (missed post, capture refused twice, partial post, duplicate, failed reaction read) add one short line saying what and why.
```
### 6c. Late RTS routine prompt (every 30 minutes at :15/:45 ET since Dec 11 2026)
```
Late RTS on-the-road update for the Big Red Operations Center portal, plus the BRDZ Discord efficiency extras. Clifford Stumme asked for this to run every 30 minutes (at :15 and :45 ET). The on-road windows are station-local: DII5 from 12:15 PM to 10:30 PM ET, and DII4 from 12:15 PM to 11:00 PM CT. The prep script decides which stations are in their window, so this schedule is wider than both.

Work in /workspace/ops-center-build/late-rts and follow ONROAD-RUN.md exactly.
1. Run pipeline/onroad-prep.sh. If another job (such as the Discord efficiency morning posts) holds the shared browser lock, prep now waits up to 10 minutes for it rather than skipping, because Clifford would rather this run late than skip. So run it in the background, or with a Shell timeout of at least 11 minutes, and wait for it to finish. Exit 10 means the lock was still held after the wait, and exit 2 means no station is in its window or it's a no-route day. In either case, end quietly with no message.
2. Otherwise, hand the browser brief it prints to ONE computerUse subagent. It captures each in-window station (DII5 first) in the box Chrome, which is already signed in to Amazon Logistics. If the browser is busy with another job, or Cortex shows a sign-in page, treat that as a failed capture.
3. For each station that downloaded a file, run pipeline/onroad-post.sh ST. Then write the row it prints to the BRDZ Late RTS Data sheet, Snapshots tab, with the Google Sheets connector's write_range (parseInput false, values via $file:). Run pipeline/onroad-verify.sh ST, then pipeline/onroad-requests.sh ST, and write any RequestStatus rows it prints. The post step also saves this refresh to history/<date>/ (its "history :" line); nothing to do for that.
4. If a build is REFUSED or a capture failed, don't write that station's live row. Run onroad-post.sh ST --fail "reason" instead, so the last good data stays.
5. Discord efficiency extras, only after steps 3 and 4 are finished for every station: run pipeline/onroad-extras.sh (ONROAD-RUN.md step 6b). It always exits 0, and nothing in it may hold up, change or undo the capture or the sheet writes. Most runs it prints "EXTRAS: nothing due"; then go straight to step 6. Otherwise:
   a. For each "PRACTICE BLOCK: <file>" line, Read that file and send its text to Clifford here in this Grok Bot chat, one message per block. These are practice texts: never send them to drivers, never through Quo or any texting tool.
   b. If it prints "DISCORD BRIEF: <file>", hand that file's full text to ONE computerUse subagent now, while this run still holds the browser lock. It posts only the leaderboards that are due, and/or reads the red-heart reactions on an opt-in post, in the two #🕗-efficiency-aka-daily-progress channels. Then run the "AFTER:" commands that match what the subagent reported (record each leaderboard as posted or missed; for a reaction read, run reactors.js then eff.js enroll). Always finish with the "AFTER: always" command (discord-tasks.js finish).
   c. If the extras print "EXTRAS ERROR", or the Discord subagent fails, don't retry in this run; the next run picks up anything still due except a leaderboard, which is never posted late. Carry on with step 6.
6. Always finish with pipeline/onroad-cleanup.sh unless prep exited 10. It deletes the raw captures and build files, and releases the browser lock. The dated history in /workspace/ops-center-build/late-rts/history/ (driver names and stop times, kept 30 days on Clifford's instruction) is kept on purpose; never delete it.

Hard rules:
- Cortex is read-only: never click Save, Assign, Unassign or Edit.
- Post to Discord only the efficiency leaderboards/enrollment reads this hook says are due, only in the two #🕗-efficiency-aka-daily-progress channels; never Slack; never texts.
- Never touch the pre-loadout rows.
- Never print, copy or edit KEY/SHARED_KEY, any API key, token or password.
- Don't open or edit the live Squarespace page.
- Never invent numbers.

Reporting: when everything worked, stay silent. The only exceptions are the practice-text block(s) from step 5a, sent when a wave was drafted, and a one-line note with the DII4 sign-up result (the ONE-LINE that eff.js enroll prints). Only when something fails (a refused build, a failed capture, a Cortex or Discord sign-in wall, a write or verify error, or a leaderboard that could not be posted) send Clifford one short message here in this Grok Bot chat saying which station and why. If the same problem already came up on the previous run tonight, don't repeat it. Report through WakeParent only for a sign-in wall that needs him.
```
### 6c-live. PROPOSED Late RTS routine wording for LIVE Quo texts (Dec 11 2026; not applied until the owner approves the UpdateRoutine; apply together with `node scripts/eff.js texting --set live`)
Replace step 5a with:
```
   a. For each "PRACTICE BLOCK: <file>" line (only appears if texting is switched back to practice), Read that file and send its text to Clifford here in this Grok Bot chat. Those are practice texts: never send them to drivers.
   a2. For each "LIVE QUO WAVE: <file>" line (since Dec 12 2026 there is at most ONE per run: the combined DII5 + DII4 batch, lrts-quo-wave-ALL.json), this is a REAL pace-text wave that Clifford approved on Dec 11 2026. Read that file (it holds driver phone numbers: never print, quote, copy, save or summarize them anywhere). It has "calls", a list of {tool, codes, refs, args}; one call can mix drivers of both stations. For each call in order, call the user-Quo tool named in "tool" (send-message or send-bulk-messages) with exactly the "args" in the file. The "from" is always the Operations number +16163334085; never change from, to or content, and never use another Quo number. Then run the matching "AFTER: ALL ..." record command exactly as printed (it records each station's own texts, DII5 and DII4, in one line: run the whole line): after the only call was accepted, the "accepted" line; for a batch with several calls, that call's own "call N ... accepted" line. If a call is refused with a clear error and nothing was sent, run that call's "REFUSED" line and do not retry in this run. If the result is unclear (timeout, no answer), record nothing: it stays "sending" and is never texted again for that wave. Never resend, and never send any text that is not in the file.
   a3. Then Read the "LIVE SUMMARY: <file>" (LIVE-ALL-<time>.md) and send its text to Clifford here in this Grok Bot chat as ONE message for both stations (it has names, codes, the texts and the last 4 digits only). For each "NOTE:" line about drivers who were not texted (no usable route-assigned phone), include it as one short line.
```
Replace the Hard-rules line "Post to Discord only ...; never Slack; never texts." with:
```
- Post to Discord only the efficiency leaderboards/enrollment reads this hook says are due, only in the two #🕗-efficiency-aka-daily-progress channels; never Slack.
- The ONLY texts you may send are the user-Quo calls listed in a "LIVE QUO WAVE" file, exactly as written, from the Operations number. Never text anyone else, never look up or use any other phone number (no personal or associate numbers, nothing from Cortex or a sheet), never put a phone number in chat, a sheet, a file or history.
```
Replace the first sentence of Reporting with:
```
Reporting: when everything worked, stay silent except: the ONE combined LIVE SUMMARY message from step a3 (one per :30 wave, both stations together), a one-line note with the DII4 sign-up result, and any "NOTE:" about drivers who were not texted. Also tell Clifford one line when the capture log prints "PHONES <ST> 0/..." (nobody can be texted: the route-assigned phone was not found in Cortex).
```
In step 6 add: "(it also deletes the route-phone and Quo wave files)". Quo sends may ask the owner for approval each time in a scheduled run: the routine's Quo connector must be allowed to send without a prompt, or no wave goes out (the claims stay "sending"; nothing is double-sent).
### 6c-2. Late RTS manual refresh watcher prompt (every 5 minutes, 12:15 PM to 11:55 PM ET; Dec 11 2026)
```
Late RTS manual Refresh watcher for the Big Red Operations Center portal. Clifford Stumme asked for a Refresh button dispatch can press between the 30-minute updates. This checks for presses every 5 minutes. Most runs find nothing and end in seconds.

Work in /workspace/ops-center-build/late-rts and follow ONROAD-RUN.md, section "Manual Refresh run".
1. Run pipeline/onroad-request-check.sh. If it prints a write_range for the RequestStatus tab, call it exactly as printed with the Google Sheets connector (append only, parseInput false, values via $file:). Exit 2 means nothing to run: end quietly with no message.
2. Exit 0 prints "RESULT: RUN  LRTS_ONLY=<stations> LRTS_MANUAL=1". Run the on-road steps for those stations with BOTH variables set on every pipeline command: LRTS_ONLY=<stations> LRTS_MANUAL=1 pipeline/onroad-prep.sh (it waits up to 10 minutes for the shared browser lock, so use a Shell timeout of at least 11 minutes; exit 10 or 2 = end quietly), then ONE computerUse subagent with the brief it prints, then onroad-post.sh ST, the Snapshots write_range, onroad-verify.sh ST and onroad-requests.sh ST (write any RequestStatus rows it prints), exactly as in the on-road routine.
3. Do NOT run pipeline/onroad-extras.sh (no Discord work in a manual run).
4. Always finish with pipeline/onroad-cleanup.sh unless prep exited 10. Keep history/ (never delete it).

Hard rules: the same as the on-road routine. Cortex is read-only. No Discord, Slack or texts. Never touch the pre-loadout rows or the Requests sheet. Never print, copy or edit KEY/SHARED_KEY or any key, token or password. Don't open or edit the live Squarespace page. Never invent numbers.

Reporting: silent when it worked or there was nothing to do. If a manual capture fails or a build is refused, send Clifford one short line here saying which station and why (once per evening for the same problem).
```
### 6d. End of day (10:55 PM ET daily)
```
BRDZ Discord efficiency: end-of-day summary. Clifford Stumme asked for this to run every day at 10:55 PM ET, after the last leaderboards (posted by the Late RTS run that starts about 10:45 PM ET since Dec 11 2026; recommend moving this routine to 11:20 PM ET so that run has finished). No browser is needed.

Work in /workspace/brdz-discord-efficiency.
1. Run node scripts/eff.js eod. It summarizes both stations for today: route plan and opt-in posted or not, who enrolled, unmatched reactors, practice text waves drafted, leaderboards posted or missed, and any failures.
2. Send that summary to Clifford here in this Grok Bot chat as one message. Driver names are fine; never include phone numbers.
3. Run node scripts/discord-tasks.js finish (stops a leftover message server, if any), then bash scripts/cleanup.sh. It deletes name-bearing files older than 2 days, plus today's sign-out CSVs and driver contexts.

Hard rules: don't use the browser. Don't post to Discord or Slack, and never send texts. Don't touch the Late RTS files, the browser lock, the sheets or Squarespace. Never print, copy or edit any key, token or password. Never invent numbers: report only what eff.js eod prints.

Reporting: the summary message only. If eff.js eod fails, send one short line saying so instead.
```

## 7. Failure quick table
| Symptom | Do |
| --- | --- |
| `LOCK TIMEOUT` (morning) | Browser untouched. Tell Clifford the post was missed. DII5 sign-ups then get read by the next Late RTS run. |
| Discord asks to log in | Stop, release the lock (morning) / let Late RTS cleanup release it; 1.6; WakeParent. |
| Brief says "MAY ALREADY BE POSTED" | The subagent checks the listing; ALREADY THERE = record posted. |
| Read-back shows a duplicate | Do not delete. Report the ids to Clifford. |
| `NEED CAPTURE` (exit 6) | 2.2. |
| pre-build REFUSED twice | No table; record routePlan failed; the opt-in still posts. |
| Leaderboard `NOT posted` note | Data too old / no row (capture failed). Recorded missed; never posted late. |
| `EXTRAS ERROR` | Late RTS run unaffected. Mention once if it repeats. |
| Practice wave `not drafted` | Data too old; the next run catches the wave if still within 15 min. |

## Route plan stand-ups and Clock Out (Clifford, Dec 12 2026)
_Superseded Dec 14 2026: the Stand-up column is removed; see the last section._
- `node scripts/eff.js routeplan` re-matches each Cortex driver to the sign-out TODAY tab itself (`src/standup-match.js`) from `data/raw/<ST>-signout-TODAY.csv` saved today (else `data/ctx-<ST>.json` saved today). Handles middle names / second surnames, nicknames and short first names, spelling, case, suffixes; duplicate names are filled only when every candidate row has the same stand-up, otherwise `*`. A matched row with a blank STAND UP TIME shows `*`. There is no "departure - 15" default.
- If no sign-out file from today is available, the snapshot's own match is used, and a stand-up the Late RTS builder rejected as not fitting departure is still shown as the sheet has it.
- Stand-up `*` footnote: `* = check VTO channel for stand-up time`.
- Clock Out (Dec 12 rule, SUPERSEDED Dec 13 2026, see "Clock Out = Cortex planned RTS + 15" below; the sheet-based rule was itself superseded the same day) = Departs + Amazon's plan (Cortex routed duration, snapshot `routedMin`) - 25 min (loadout) + 15 min (close-out + RTS) = Departs + routed - 10 min.


## Route plan Last Stop column (Clifford, Dec 13 2026: "include when the last stop is scheduled to be complete by")
- The snapshot route plan table is now `Route | Driver | Stand-up | Departs | Last Stop | Clock Out` (both stations, station-local time). Nothing else changed at that point: Clock Out = Departs + routed - 25 + 15 (later changed, see below), intro wording, `* = check VTO channel for stand-up time`, blank stand-up shown as `*`.
- **Last Stop = Cortex's planned completion of the route's last delivery stop**: the latest planned end (`pe` = Cortex `plannedEndTime`) among the route's DROP_OFF stops in a Cortex route-details capture.
- **Not** Departs + Cortex routed duration: on every CX route in the Dec 11-13 on-road captures, Departs + `routeDuration` equals Cortex `plannedRtsTime` (planned return to station), which is typically 20-60 min AFTER the last stop (median gap ~55 min DII5, ~32 min DII4; a few DII5 routes have gap 0).
- Where the times come from (`scripts/eff.js` `loadLastStops`, read-only), first hit wins:
  1. `--last-stops <file>` (a capture JSON with `details`, or `{stops:{CODE: ms}}`);
  2. `data/laststop-<ST>-<date>.json` (same formats);
  3. the earliest Late RTS on-road history capture of that station and day that has route details: `/workspace/ops-center-build/late-rts/history/<date>/<ST>-HHMM.json.gz` (override dir with `EFF_LRTS_HISTORY`).
  The route plan prints `NOTE: Last Stop times from <file>`. A route with no planned last-stop time gets a **blank** Last Stop cell (never computed), and the JSON notes list those routes.
- **Morning capture now reads route details (Dec 13 2026, later the same day).** So the Last Stop is filled at post time: `src/capture-pre.js` (after the route list) opens each CX route's detail view by in-app navigation, one route at a time, read-only (same method as the Late RTS on-road capture; never Save/Assign/Unassign/Edit; it adds no click of any kind), and keeps a slim copy of the stops (seq, delivery or not, planned end; no addresses or coordinates). `scripts/pre-build.js` then writes `data/laststop-<ST>-<date>.json` (route codes + epoch ms only; `eff.js routeplan` reads it first, before the Late RTS history).
  - **Time:** about 4 to 6 s per route (DII5 ~75 routes about 5 to 7 min, DII4 ~25 routes about 2 min). The detail phase has its own budget of 7 min (`window.__preDetailBudgetMs`); the CDP driver's total budget is now 11 min (was 5; `--budget`); the GUI brief's limit is 11 min (was 4).
  - **Fail soft, per route:** a route whose details do not arrive (one retry), a budget stop, or details that never load (gives up after 4 misses) just leave that route's Last Stop **blank**; the route plan is still built and posted. If the CDP driver runs out of time after the route list is complete it still saves what it has (`PARTIAL`). `window.__preNoDetails = true` skips the phase (old behaviour).
  - **Lock:** unchanged (the morning job takes the lock before the capture and holds it through the posts). The lock now lives ~7 min longer; the 25-minute stale limit still has room, but if a run is slow, `node scripts/browser-lock.js renew --job morning-<ST>` once before posting (section 1.1).
  - **Station return rule (Clifford, Dec 13 2026: "If the final stop is a return to station, do the actual final delivery stop right before that."):** if the latest delivery stop's planned end is at or after the planned RTS time, that entry is the station return (it is flagged as a delivery, so the RTS time is what identifies it). It and any other entry at or after the RTS are skipped, and Last Stop = the planned end of the latest delivery stop before the RTS. Blank only if no delivery stop is left. (4 DII5 routes on Dec 13: CX280 6:11p, CX283 7:46p, CX315 7:26p, CX350 7:30p; gap 0 min to RTS on the final entry, every other route has 17+ min.) This replaces the earlier "leave blank" rule.
  - **Last Stop shift: settled (Clifford, Dec 13 2026, final process).** Last Stop stays Cortex's own planned time, with no -10 min shift: Cortex is the source for Departs, Last Stop and Clock Out.
  - **Day of Ops / Amazon send-out sheet:** its Route Duration = Cortex routed duration + 15 min (the RTS allowance), and its Planned RTS = Wave Start + that duration = the old Clock Out. The sheet is not used for any route-plan times (final process: Clock Out = Cortex planned RTS + 15). See "Sheet vs Cortex" below.
- Message length: the extra column adds ~12 characters per row. Splitting is automatic (`splitTable`, 1,900-char limit, header repeated, (n/m) labels). Dec 13: DII5 stayed at 4 messages (intro + 3 parts), DII4 at 2.
- The Last Stop column lives only in this tool's route plan; the Late RTS code and ops.bigreddelivery.com are not affected and need no redeploy.

### Sheet vs Cortex (Dec 13 2026): why the Amazon send-out / Day of Ops sheet says 499 and Cortex says 8:04 (484)
Evidence, Dec 7 send-out workbook (`BRDZ_Sendout_2026-12-07.xlsx`, tab "12.07 Routes": Wave Start, Dispatch Time, Planned RTS, Route Duration) against that day's Cortex pre snapshot (74 CX routes, all matched):
- **Corrected Dec 14 2026 (Clifford: "Departure is never wave + 25"): departure comes ONLY from Cortex `plannedDepartureTime` and is not derivable from the sheet wave.** The Dec 7 comparison above only showed that, on that one sheet, the sheet's Dispatch Time column happened to equal the Cortex planned departure.
- Sheet Route Duration = Cortex routed duration + 15 min on 74/74 (difference 14 or 15 only because Cortex seconds are rounded to whole minutes). Example: CX309 sheet 499, Cortex 485.
- Sheet Planned RTS = Wave Start + sheet Route Duration on 74/74 = Wave + Cortex duration + 15 = the OLD Clock Out (Departs - 25 + routed + 15). Later note the same day: the DII4 wave sheet's planned RTS is 15 min before Cortex's. (Corrected Dec 14 2026: no wave-to-departure offset is assumed; departure is Cortex only.) Final rule (below): Clock Out = Cortex planned RTS + 15, no sheet.
- Cortex plannedRtsTime = plannedDepartureTime + routeDuration on every CX route on Dec 11, 12 and 13 (exact to the second): Cortex counts the duration from Departs, i.e. its return-to-station is counted from the Cortex departure. Cortex has no wave / loadout start field in the captured route-summaries or route-details (details carry only departure, plannedRts, status, stops).
- Last stop to Cortex RTS gap (CX routes, first capture of the day): DII5 median 47.5 / 54.6 / 54.8 min on Dec 11 / 12 / 13 (10th to 90th percentile about 18 to 78), DII4 median 32.2 / 32.8 / 32.5 (about 25 to 69).

## Clock Out = sheet planned RTS + 15 (SUPERSEDED the same day by "Clock Out = Cortex planned RTS + 15" below) (Clifford, Dec 13 2026: "We've been shaving 15 minutes off of drivers' routes ... Yes, planned RTS + 15")
- The Amazon morning sheet's **Planned RTS** (wave + sheet Route Duration, and sheet Route Duration = Cortex routed + 15) is when the van is back at the station. Clock-out adds 15 more minutes for RTS on top of it.
- **Clock Out = sheet planned RTS + 15 = Departs - 25 (loadout) + (routed + 15 Amazon sheet buffer) + 15 (RTS) = Departs + routed + 5.** Constants in src/efficiency.js CFG: PLAN_CLOCKOUT_LOADOUT_MIN 25, PLAN_CLOCKOUT_SHEET_BUFFER_MIN 15, PLAN_CLOCKOUT_RTS_MIN 15. Was Departs + routed - 10, so every Clock Out moves 15 min later. CX290 today (dep 11:45, Cortex 484.15 min): 7:39p -> **7:54p**.
- Unchanged: intro wording and break disclaimer, "* = check VTO channel for stand-up time", stand-up rules, Last Stop (Cortex's planned time, no shift).
- **Pace texts** (liveFigures in src/efficiency.js): projected clock-out was Late RTS projOut minus break minutes = projected last delivery + drive back to **Cortex** planned RTS + 15. Cortex planned RTS is 10 min later than the sheet's planned RTS, so the text clock-out is now 10 min earlier (TEXT_CLOCKOUT_SHIFT_MIN 10) = projected return by the sheet's clock + 15. The 10-hr block end (clock-in + 10 h) is unchanged. Takes effect on the next wave built after the change; waves already sent are not affected.

## Clock Out = Cortex planned RTS + 15 (Clifford, Dec 13 2026, FINAL regular process: "Let's just do that then. Can you go ahead and make that the regular process?")
Regular sources and rules for the morning route plan, both stations:
- **Stand-up:** the sign-out sheet TODAY tab (unchanged).
- **Departs:** Cortex planned departure (snapshot `dep`).
- **Last Stop:** Cortex planned completion of the last delivery stop, skipping the station return (see the Last Stop section).
- **Clock Out = Cortex planned return to station + 15 min RTS = Departs + Cortex routed (`routedMin`) + 15.** Constant: CFG.PLAN_CLOCKOUT_RTS_MIN 15; the old sheet terms PLAN_CLOCKOUT_LOADOUT_MIN 25 and PLAN_CLOCKOUT_SHEET_BUFFER_MIN 15 are removed. Example: CX290 departs 11:45, Cortex RTS 7:49p, Clock Out **8:04p** (was 7:54p under the sheet-based rule). Every Clock Out moves 10 min later than the sheet-based rule, at both stations.
- **Amazon wave sheets / Day of Ops sheet are not used for any times.** Their planned RTS differs from Cortex's (DII5 about 10 min, DII4 about 15 min early). Departure is never derived from a wave time (Clifford, Dec 14 2026). Nothing in the morning / route-plan pipeline reads them: the route plan uses the Cortex pre-loadout snapshot and Cortex route details (Last Stop); since Dec 14 2026 it does not use the sign-out sheet.
- The snapshot's `routedMin` is Cortex routeDuration rounded to whole minutes; compared with Cortex `plannedRtsTime` on all 99 CX routes on Dec 13, the displayed Clock Out minute was identical on every route.
- Unchanged: intro wording and break disclaimer, "* = check VTO channel for stand-up time", stand-up rules.
- **Pace texts** (liveFigures): projected clock-out = projected Cortex return + 15 = Late RTS on-road projOut minus break minutes (projOut = projected last delivery + drive back to Cortex RTS + break added + 15). **TEXT_CLOCKOUT_SHIFT_MIN is now 0** (was 10 for the sheet-based rule). An on-plan driver gets the same projected clock-out as the route plan's Clock Out. The 10-hr block end is unchanged. Takes effect on the next wave built after the change (today: from the 4:30 PM waves); waves already sent are not affected.
- Originals before this change: `/workspace/eff-last-stop/orig5/`.

## Re-match of the opt-ins before the FIRST text wave (Clifford, Dec 13 2026)
Clifford: "check whether people are on routes for the opt-in later in the day, because sometimes they're switched into a route later in the day ... If somebody gets swapped to a different route, start using their new route. That doesn't apply if they're going to go rescue somebody: if they finish their original route, we don't need to do anything." Then: "I only need you to rematch it or check it before the first text wave. After that ... there shouldn't be any more changes."
- **Once per station per day.** `eff.js textwave` runs the re-match itself (no routine change needed) right before building a station's first wave, against the live on-road snapshot that wave uses (already checked fresh). It saves `state.rematch = {ranAt, slot, dataAt, enrolledBefore, enrolledAfter, events}` and never runs again that day (idempotent: `ranAt` is the marker; later waves keep the routes set then, even if Cortex shows more moves). Catch-up: if a station has not re-matched yet (state has no `rematch.ranAt`), the next wave does it. A station with no enrollment yet (`enrolledAt` unset, e.g. DII4 with no opt-in) is skipped WITHOUT a marker, so it re-matches before the first wave after it enrolls. `--no-rematch` skips it for one run.
- **Code:** `src/rematch.js` (pure logic), `doRematch` and the `rematch` command in `scripts/eff.js`, NOTE lines in `scripts/discord-tasks.js` (liveWavePrep / practice), one line in `eodSummary`. Tests: `test/rematch.test.js`. Originals before this change: `/workspace/eff-rematch/orig/`.
- **What it re-matches:** ALL of the day's reactors (`state/reactors-<ST>-<date>.json`, not the late ones, server nicknames filled as in enrollment) with the same name rules (`matchReactors`, now also over multi-driver routes: `A + B` names are split in transporter-id order; add-on SV/SA/AT routes are never candidates).
- **Swap vs rescue (identity = Cortex transporter id).** On Dec 11-13 captures a rescue is ADDITIVE: the rescuer keeps their own route and is added to the rescued route (CX347 Toney Randle also appears on CX348) or sits on a short-lived add-on route; a swap REMOVES the driver from their original route.
  - Still on the enrolled route (even if finished) -> **rescue/keep**: stay on it, no text for the other route, nothing to do once their own route is done.
  - Not on the enrolled route and on exactly ONE other standard route -> **swap**: `code`/`routeId` switch to it (`prevCode` kept), texts and phone come from that route (route-assigned phones only, as always).
  - Not on the enrolled route and on 2+ standard routes, or the enrolled route is not in the data but the driver is elsewhere -> **ambiguous**: not switched, `rematchSkip` set, textwave skips them with that reason (shown as a skip line; the hook prints a NOTE).
  - On no route: left as is (textwave: "driver no longer on this route"). Add-on-only: not switched.
  - Reactor not enrolled yet, now on exactly one standard route -> **enrolled** (matchedBy "..., late assignment"); on 2+ routes the pre-loadout snapshot's route breaks the tie, else not enrolled (listed as unmatched with the reason). Still-unmatched reactors stay in `state.unmatched` and in the end-of-day summary.
- **Output:** textwave prints `REMATCH (once per day, before the first wave): ...`; the wave JSON gets `rematch.lines`; the hook prints `NOTE: <ST> <slot> wave RE-MATCH ... (n -> m enrolled): Davontae G CX285 -> CX309 (swap); ...` (names and route codes only, never phones). The routine relays NOTE lines to Clifford as before: include this one when it appears.
- **Manual dry run:** `node scripts/eff.js rematch --station DII5 --fetch [--allow-stale]` (prints who would be enrolled or switched, saves nothing); `--apply [--force]` saves (once per day unless forced).
- Dec 13 2026 dry run (15:24 ET capture): DII5 14 would be enrolled (10 now): Grace CX285->CX309, Jones CX302->CX308 (swaps); Borkholder CX302, Timmins CX311, McDonald CX332, Ortiz Lopez CX339 (late assignments); Gayosso still unmatched (never on a route). DII4: nobody enrolled (opt-in post missing), skipped.


### Off-route reactors are ignored silently (Clifford, Dec 13 2026)
Clifford: "he just isn't working today. He hearted it, but he doesn't have a matching route, so you don't need to worry about him anymore, or people in a similar situation when they're not on route." (In the data: Jason Gayosso / QuirkyRaccoon.)
- A reactor who cannot be matched and whose name / nickname / display name / username resembles NO driver on any of today's routes is treated as **not working today** and is left out of the unmatched list. It is not shown in the enrollment output / `ONE-LINE:`, the REMATCH lines, the re-match NOTE lines, the wave output, or the end-of-day summary (`Reactors not matched`). Do not mention such people in handoffs either.
- Still reported: an unmatched reactor who DOES resemble a driver on a route today (e.g. a bare first name that fits two drivers, or a name that could not be matched confidently), and the ambiguous multi-route cases (`ambiguous` events).
- "Today's routes" = the morning pre-loadout snapshot, every Late RTS on-road capture of the day (`history/<date>/<ST>-HHMM.json.gz`, route drivers and the capture's driver list) and the live routes, so someone who was on a route earlier and dropped off is still reported. The resemblance test (`resemblesAnyDriver` in `src/rematch.js`) is deliberately loose (nicknames, one-letter typos, handles like "jacobwilliams22", bare first names), so a possible driver is kept rather than hidden.
- Where: `eff.js enroll` filters before saving state; the re-match (`src/rematch.js`) filters its unmatched list; `eff.js eod` filters again when printing, so a state written before this rule (today's DII5 still lists Gayosso in `state.unmatched`) is cleaned up in the summary without editing state. Backups before this change: `/workspace/eff-rematch/orig2/`.


## Reliability fixes (Clifford approved Dec 13 2026): box watchdog, no pace lines, verified posts

### A. Box-side backup watchdog (scripts/watchdog.js, src/watchdog.js; tests in test/watchdog.test.js)
- Why: some runs of the Late RTS routine start with no shell tools, so nothing due got done until the parent picked it up.
- It is a plain node loop on the box (no agent, no crontab / systemd --user on this box): launched by `node scripts/watchdog.js ensure` as `setsid nohup bash -c 'while true; do node watchdog.js run; sleep 15; done'` (pid in state/watchdog.pid, heartbeat state/watchdog-status.json, log state/watchdog.log). Every 180 s (EFF_WATCHDOG_INTERVAL_SEC). It restarts itself when its code changes and after 20 h. `ensure` is called from pipeline/onroad-extras.sh on every Late RTS run (a no-op when it is alive), so it comes back after a box rebuild at the next run. `node scripts/watchdog.js status|stop|once [--dry]`; disable with state/watchdog.disabled or EFF_WATCHDOG_DISABLE=1.
- LEADERBOARDS (it does them itself, BRDZ Robot bot API): a slot is eligible 15 min after its time (the routine gets first go) until 40 min after; never when a Late RTS run lock (runs/LOCK.json) is younger than 25 min; never a slot recorded posted / missed / failed / deleted; a 'posting' claim younger than 10 min is the routine mid-post (skipped), an older one is checked in the channel first (found -> recorded posted, absent -> posted). It generates the text with `eff.js leaderboard --fetch` (same fresh-data rule: older than 45 min = not posted), claims with `guard`, posts, then `record --status posted --by watchdog` (which verifies it in the channel). From 35 min after the slot a leaderboard that still cannot be generated is recorded 'missed' (never posted late). A Discord permission error records 'missed' at once and is not retried.
- TEXT WAVES (it cannot send them): Quo is reachable only through the MCP connector inside an agent run, and the box has no Quo login (a Quo API key file exists on the box, but nothing uses it: that needs Clifford's explicit OK). Instead it writes state/OVERDUE.json + OVERDUE.md when a LIVE wave is 10+ min late (up to 60 min), enrolled drivers exist, nothing is recorded in state.waves, and station time is before 10:00 PM. Each item holds the exact pick-up command: `cd /workspace/brdz-discord-efficiency && EFF_RUN_START=<slot ms> node scripts/discord-tasks.js extras` (state.waves dedupes: a second pick-up cannot double-send). It also lists texts stuck as 'sending' for 15+ min (a run built the wave and died before recording: check Quo, then record sent / failed; never resend what went out) and any unreported FLAG. The marker clears itself.
- `discord-tasks.js extras` prints every OVERDUE item first as an `OVERDUE:` line and every new verification flag as `FLAG:`. A run with tools does the OVERDUE items before anything else. A tool-less run cannot, so it must hand them off (see the proposed routine text in the Dec 13 report).
- `node scripts/eff.js flags [--ack]` lists the attention flags; --ack marks them reported.

### B. Leaderboards are minutes-ahead only
The "Best pace today ... X% faster than plan" section is gone (`withPace` / `--pace` are accepted and ignored). A leaderboard is the header, the top 5 by minutes ahead, and ~BRDZ Robot.

### C. A post is only 'posted' when it is in the channel
- `eff.js record --what optIn|routePlan|leaderboard --status posted` first asks the bot API (src/discord.js) whether the message exists (by --message-id, else by its text among today's messages). Present -> posted, verified:true. NOT there -> status 'missing' (never posted), a flag, exit 7 and "NOT RECORDED AS POSTED"; a later guard allows a repost. Discord unreachable -> recorded posted, verified:false, noted in failures (the daily check re-verifies). `--no-verify` / EFF_NO_VERIFY=1 skips the check (tests).
- DAILY CHECK: `eff.js verify [--station ST] [--force]` (run by every `extras` and by the watchdog, throttled to once per post per 50 min): a recorded opt-in / route plan that is no longer in the channel becomes 'deleted' with ONE flag (`FLAG:` line, failures list, end-of-day ATTENTION line). 'deleted' counts as done: the morning job does not repost, guard answers 20, and the sign-up read (enrollmentsDue needs status 'posted') is not retried.
- The end-of-day summary shows deleted / missing posts and an ATTENTION line per flag.

## Route plan without the Stand-up column (Clifford, Dec 14 2026: "Just remove the stand-up column entirely")
- Both stations' route plan tables are now `Route | Driver | Departs | Last Stop | Clock Out`. The "* = check VTO channel for stand-up time" line and note are gone.
- **Departs** = Cortex planned departure (`plannedDepartureTime`) only. It is never computed from a wave or stand-up time.
- **Last Stop** = Cortex planned completion of the last delivery stop (unchanged; a final return-to-station entry is skipped).
- **Clock Out** = Departs + Cortex routed duration + 15 (unchanged).
- **No sign-out sheet for the route plan:** `eff.js routeplan` no longer reads `data/raw/<ST>-signout-TODAY.csv` or `data/ctx-<ST>.json`. `make-ctx.js` still builds `data/ctx-<ST>.json` (needed by `pre-build.js`) but no longer needs the sign-out CSV: without it, it builds the context from the scorecard alone. So the morning runs can skip the sign-out sheet read entirely. The saved routine prompts still include that read; it is harmless if left in.
- Today's DII5 route plan was already posted with the old format and is not reposted.


## Fresh Cortex capture right before the route plan post (Clifford, Dec 14 2026: "this data [should] be current and fresh as of 10:30 a.m.")
Routes get swapped in the morning, so the route plan must be built from a Cortex capture made right before posting, never from the earlier pre-loadout snapshot (e.g. today's DII5 snapshot from 8:50 AM).

**Commands**
- `node scripts/eff.js routeplan --station <ST> --fresh` ALWAYS exits 6 (`NEED CAPTURE: --fresh ...`), even if a snapshot from earlier today exists. It ignores saved snapshots and the Late RTS Snapshots sheet, and writes nothing.
- Capture: `node scripts/pre-prep.js <ST>` -> Cortex capture (`node scripts/pre-capture-cdp.js <ST>`, or the PRE-BRIEF with ONE computerUse subagent) -> `node scripts/pre-build.js <ST>`.
- Build: `node scripts/discord-tasks.js morning <ST>` (or `node scripts/eff.js routeplan --station <ST> --auto`).
- **Age check:** `routeplan --auto` and `--snap` use only a LOCAL snapshot whose `pulledAt` is at most 30 minutes old at build time. Older = exit 6 with `STALE DATA: the <ST> snapshot was captured at ... N min ago (limit 30 min)`. `discord-tasks.js morning <ST>` then exits 6 with `NEED CAPTURE` and `reason: STALE DATA ...`, and writes no route plan send files. The Late RTS Snapshots sheet pre row is no longer used by `--auto`.
- `--allow-stale` turns the age check off (manual dry runs of old data only; never in a routine).
- **Capture time stamp:** `pre-build.js` sets the snapshot's `pulledAt` (and `capturedAt`) to the capture's `captureMeta.downloadedAt` (when the Cortex read finished), not the build time. `builtAt` is the build time. The route plan's `source:` line (stdout / JSON, not posted) shows `Cortex data captured at <time>`.
- Last Stop still comes from the same capture's route details (`data/laststop-<ST>-<date>.json`, overwritten by each pre-build; deleted if the new capture has no details).
- If the route plan was already posted today, `morning` does not rebuild it (no repost).

**Morning flow (both stations)**
1. `node scripts/other-names.js --fetch`, then `node scripts/eff.js routeplan --station <ST> --fresh` (always exit 6).
2. Take the browser lock. `node scripts/make-ctx.js <ST>` if `data/ctx-<ST>.json` is not from today.
3. `node scripts/pre-prep.js <ST>` -> Cortex capture -> `node scripts/pre-build.js <ST>`.
4. `node scripts/discord-tasks.js morning <ST>`. Exit 6 here means the new capture is missing or stale: do step 3 again once; never post from an older snapshot.

**Timing (from state/cdp-pre-log.jsonl and file times)**
- DII5 with route details (today, Dec 14): the script capture took 299 s (about 5 min) for 74/74 CX route details; PRE-BRIEF 8:45:41 -> snapshot 8:50:45 (5 min 4 s).
- Before details were added (Dec 11-13), captures took about 19-20 s.
- DII4 has about 25 CX routes (DII5 about 75), so roughly 2-3 min is expected; no DII4 capture with details has been logged yet.
- Add about 1 min for pre-prep, pre-build and the brief, and about 4 min for posting and read-back (DII5 today: brief 10:07:51, verified 10:11:36-38). A fresh capture plus build plus post is about 10-12 min for DII5, about 7-9 min for DII4.
- Data older than 30 min at build time is refused, so the post must go out within about 30 min of the capture finishing.
