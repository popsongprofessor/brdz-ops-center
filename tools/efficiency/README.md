# BRDZ Discord efficiency tool (data + message side)

Replaces Claude automations **3A Daily Route Plan post** and **3B Efficiency opt-in, progress texts & leaderboard**.
This folder only **generates text and keeps the day's state**. It never posts to Discord/Slack, never sends a text and never writes a sheet.
Reads (read-only): Late RTS `Snapshots` (BRDZ Late RTS Data `1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg`, gviz) and the scorecard Drivers tab (Other Names, for matching).
Reuses `/workspace/ops-center-build/late-rts/pipeline/` (onroad-lib, sheet-store) without changing it.

## Spec source
Clifford's "BRDZ Automations — Grok Handoff" (Overview tab, uploaded Dec 6 11:20 PM ET), section "Automation group 3". The "Full task instructions" tab
(Task 7 and Task 8) is the exact version; sub-agents could not open it, so check Task 7 steps and Task 8 STEP B–D against this tool.

## Files
| File | What |
| --- | --- |
| `src/efficiency.js` | Pure functions: route plan, opt-in, reactor matching, progress text, leaderboard, end-of-day summary |
| `src/capture-routeplan.js` | Console capture for the Claude-exact route plan (copy of Late RTS capture-onroad.js: all routes incl. TX, records plannedStart + plannedEnd per stop). **Not yet run on real Cortex.** Downloads `brdz-routeplan-<ST>.json` |
| `scripts/eff.js` | CLI (routeplan, optin, enroll, textwave, leaderboard, record, eod). Prints text, saves a copy in `out/<date>/` |
| `scripts/fetch-snapshots.js` | Read-only copy of today's Snapshots rows into `data/` |
| `scripts/other-names.js` | Scorecard "Other Names (for matching)" → `state/other-names.json` |
| `scripts/cleanup.sh` | Deletes name-bearing files older than 2 days |
| `config/aliases.json` | Known Discord identities (K1NG SKITZO = Jaime Cerda) |
| `test/efficiency.test.js` | `npm test` (15 tests; includes real-data checks on whatever is in `data/`) |

## Math (Claude 3B on Late RTS snapshot fields)
- Delta (+ = AHEAD) = planned − actual at the latest completed stop = `−live.behindMin`.
- Pace % (used internally only; no longer shown on leaderboards since Dec 13 2026) = round((1 − today's ratio) × 100), today's ratio from late-rts-core (stop-set based, handles out-of-order stops; null when < 45 planned min or outside 0.6–1.6 → no pace %, same as Claude's fallback).
- Projected last delivery = Late RTS `live.projLast` (today's pace blended with scorecard history until 180 planned min; adds time lost while stalled).
- Projected clock-out = Late RTS `projOut` minus any break minutes Late RTS added (Claude adds nothing for breaks) = last delivery + planned drive back + 15.
- Block end = clock-in (sign-out stand-up, else departure − 15) + 10 h. Margin = block end − clock-out.
- Leaderboard: CX only, skip TX/AX/AV, rescues (2+ drivers on a route), no deliveries yet. Ranked by delta.
- Texts: skip no-delivery routes; one "route complete" text then stop; none after 10:00 PM station time; refuse data older than 35 min.

## What the browser does per run (estimates; nothing here has run live)
| Time | Station | Browser work | Est. browser time |
| --- | --- | --- | --- |
| 9:51 AM ET | DII5 | Route plan: (Claude-exact) paste `capture-routeplan.js` in Cortex, ~80 route details, then post 1 intro + ~3 table messages in #🕗-efficiency-aka-daily-progress, read back. (Proposed snapshot format: posting only.) | ~9–10 min exact / ~3–4 min snapshot |
| 10:15 AM ET | DII5 | Post opt-in, read back, save message ID | ~1.5 min |
| 11:15 AM ET | DII5 | Opt-in post → View Reactions → ❤️ only; nickname popouts if unsure → `reactors.json` | ~1.5–3 min |
| 11:51 AM ET (10:51 CT) | DII4 | Route plan (as above, ~25 routes) | ~5 min exact / ~2 min snapshot |
| 12:00 PM ET (11:00 CT) | DII4 | Opt-in post | ~1.5 min |
| 1:00 PM ET (12:00 CT) | DII4 | Read ❤️ reactions | ~1.5–3 min |
| 3:15 / 6:15 / 9:15 / 10:30 PM ET | both | One leaderboard post per station, read back | ~3–4 min (both) |
| text waves (DII5 :45 from 12:45 PM ET, DII4 :30 CT from 1:30 PM CT) | | Practice mode (default until switched): none. LIVE mode (Dec 11 2026, RUNBOOK 3.5): none extra; the on-road capture already reads each route's assigned phone (Contact → Current device) into a transient file, and the routine sends through Quo Operations | 0 now; ~0.5 min per driver later |

## Fit with the Late RTS 15-minute routine
- Before 12:15 PM ET the on-road routine exits without using the browser, so 9:51, 10:15, 11:15, 11:51 and 12:00 are free of it
  (the DII4 pre-loadout window, 8:35–9:15 CT = 9:35–10:15 ET, overlaps 9:51 ET; the EDV/DVIC routines aren't scheduled yet).
- After 12:15 PM ET the routine holds `runs/LOCK.json` ~10–14 min of each 15 while both stations run (Dec 7 log: 10.1 and 14.1 min), ~3–6 min once only DII4 runs (after 10:30 PM ET).
  Leaderboards (:15) and the DII4 enrollment (1:00 PM ET) land at the end of a run.
- Options: (A) Discord job waits for the lock to clear, posts within ~4 min; if the next Late RTS run starts while Discord holds the browser, it skips (exit 10) → up to 5 missed 15-min updates a day.
  (B) Change the Late RTS routine to do the Discord posts in the same browser session at those slots (routine change; needs a decision).
  (C) A Discord bot/webhook in both servers (no browser; needs Clifford to add a bot and a token stored as a secret).
- Leaderboard/texts use the newest verified live snapshot and refuse data older than 35 min; the "as of" time is the capture time.

## Added Dec 8 (scheduling readiness)
See `RUNBOOK.md` for the exact per-slot commands and browser steps. New files: `scripts/browser-lock.js` (shared lock with wait/stale handling),
`scripts/pre-prep.js` + `src/capture-pre.js` + `scripts/make-ctx.js` + `scripts/pre-build.js` (local pre-loadout snapshot for the route plan; writes nothing to any sheet),
`scripts/msg-serve.js` (serves message files as UTF-8 for copy/paste into Discord), `scripts/reactors.js` (❤️ reactor list → JSON),
`eff.js guard|status|due|record` (never double-post, text-wave schedule), `test/lock.test.js`, `test/cli.test.js`.
Decisions: simple Stand-up/Departs/Clock Out route plan (`src/capture-routeplan.js` stays unused); posts are real; texts are practice only; block end 10 h.
Late RTS change: `pipeline/onroad-prep.js` waits up to 10 min for a held lock (backup: `/workspace/ops-center-build/late-rts-backups/2026-12-08-pre-lockwait/`).

## Lean schedule (Dec 8)
`scripts/discord-tasks.js` plans each browser trip: `morning DII5|DII4` (route plan + opt-in as the final message; DII4 also reads DII5's ❤️ sign-ups), `extras` (Late RTS 15-minute run hook via `/workspace/ops-center-build/late-rts/pipeline/onroad-extras.sh`: leaderboards at 3:16/6:16/9:16/10:31 PM ET, DII4 sign-up read after 12:00 PM CT, practice text waves), `finish`. Due logic: `src/schedule.js`; brief text: `src/brief.js`. Routines and exact prompts: RUNBOOK.md sections 5 and 6 (copies in `prompts/`).

## Dec 13 reliability fixes
- scripts/watchdog.js (+ src/watchdog.js): box-side backup that posts due leaderboards via the bot API and writes state/OVERDUE.json for Quo waves it cannot send.
- src/discord.js: bot-API wrapper; records of 'posted' are verified, and eff.js verify flags opt-ins / route plans that vanish.
- Leaderboards: minutes-ahead only (no pace %).
Details: RUNBOOK.md, last section.

## Dec 14 2026: route plan without Stand-up
Route plan tables are `Route | Driver | Departs | Last Stop | Clock Out` for both stations. Departs = Cortex planned departure only; Last Stop = Cortex last delivery stop; Clock Out = Departs + routed + 15. The route plan no longer reads the sign-out sheet. See RUNBOOK, last section.

## Dec 14 2026: fresh Cortex capture before the route plan
`eff.js routeplan --station <ST> --fresh` always exits 6 (NEED CAPTURE). After the new capture, `routeplan --auto` / `discord-tasks.js morning` refuse (exit 6, STALE DATA) a snapshot older than 30 minutes, and the Late RTS sheet is no longer used. See RUNBOOK "Fresh Cortex capture right before the route plan post".
