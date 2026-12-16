# New design: one collector, plain code, Claude only for judgment

## The problem with the Grok setup

On 2026-12-16 Grok had about 790 bot runs scheduled per day for the Ops Center, spread across five bots. All of them shared one machine and one Chrome profile.

- **666 of those runs were polling.** Watchers woke up every 5 or 10 minutes to check whether someone had pressed a button (Late RTS Update 192/day, EDV refresh 180, Rostering 48) or whether there was a text to send (Pace Check 144, DVIC 72, Driver Reminders 30).
- **Many jobs opened Cortex on their own.** These included Late RTS, Van Affinity, VTO, DVIC, Morning Count, EDV, Rostering re-checks, Love Letter, the Efficiency leaderboards and Aravis's route pulls. Each one had to take a lock file on the shared browser, so they queued up behind each other and timed out.

## The new shape

```
  Cortex / FleetOS            Collector (one browser, one queue)
  (signed-in browser)  --->   - fixed timetable + on-demand requests
                              - one trip at a time, grabs everything for that slot
                              - writes raw snapshots
                                        |
                                        v
                              Data store (Google Sheets today)
                                        |
             +--------------------------+---------------------------+
             v                          v                           v
   Compute (plain code on a      Site (Cloudflare Pages)     Claude scheduled tasks
   timer: Cloudflare Worker      reads results; buttons      (only work that needs
   cron or Apps Script)          call a webhook that adds    judgment: rostering,
   - Late RTS, DVIC, pace,       a request to the queue      love letters, write-up
     van affinity, counts        (no watchers)               review, odd cases)
   - sends Quo texts and
     Discord posts directly
```

1. **One collector.** One job, on one browser, is the only thing that ever opens Cortex or FleetOS. It runs on a fixed timetable, for example every 15 minutes in the morning and every 15 to 30 minutes on the road. Each trip grabs every view that the tools need for that time slot and saves the raw data. When possible it reads the data the Cortex page itself loads, rather than clicking through screens, so a trip takes seconds instead of minutes. Since there is only one queue, jobs can't collide.
2. **Buttons call webhooks.** "Update", "Refresh map", "Compile" and the like send a request straight to the collector's queue through a small Cloudflare function. Nothing polls anymore.
3. **The math and the sending are plain code.** Late RTS projections, DVIC checks, pace checks, van affinity and the counts are fixed rules, so they run as ordinary code right after each pull. Texts go out through Quo's API and Discord posts through the BRDZ Robot bot. No AI is involved.
4. **Claude handles judgment only.** Claude scheduled tasks are kept for nightly rostering, the love letter write-up, HR write-up review, and flagging anything that looks wrong. That's roughly 10 runs a day instead of about 790.

## Where the collector runs

- Step 1: Grok's machine keeps doing the Cortex pulls while the compute and sending layers are rebuilt.
- Step 2: The collector moves to the Mac mini as a plain browser script with its own Chrome profile. Claude is only called when it hits a sign-in wall or an error.

## Rebuild order

1. Late RTS and DVIC, on the shared layout, station toggle and Sheets access.
2. Pace Check and Driver Reminders, which reuse the same on-road pull and text sender.
3. EDV map, Van Affinity, VTO and Morning Count (the morning pulls).
4. Rostering, Love Letter, HR and Planning.

Each rebuilt tool runs alongside the old one and goes live only once their outputs match.
