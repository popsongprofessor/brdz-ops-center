# Grok routines as of 2026-12-16 (Ops Center only)

Taken from Grok's routine export. Personal routines are left out.

| Bot | Routine | State | Cron | Last status |
|---|---|---|---|---|
| Aravis (Planning) | 9mo weekly pull: Tuesday night check | enabled | `CRON_TZ=America/Detroit 0 21 * * 2` | succeeded |
| Aravis (Planning) | 9mo weekly pull: Wednesday 1:30 check | enabled | `CRON_TZ=America/Detroit 30 13 * * 3` | succeeded |
| Aravis (Planning) | 9mo weekly pull: Wednesday checks | enabled | `CRON_TZ=America/Detroit 0 8,12,18 * * 3` | succeeded |
| Aravis (Planning) | Cortex route pull (Refresh button) | enabled | `webhook` | succeeded |
| Aravis (Planning) | Cortex route pull (Thu & Fri morning) | enabled | `CRON_TZ=America/Detroit 0 7 * * 4,5` | succeeded |
| Aravis (Planning) | Cortex route pull (Wed night) | enabled | `CRON_TZ=America/Detroit 0 21 * * 3` | succeeded |
| Aravis (Planning) | Reminder: DII5 PCS rates | paused | `CRON_TZ=America/Detroit 0 9 8 12 *` | succeeded |
| Emeth (Human Resources) | HR Shift Swaps decision executor (on request) | enabled | `webhook` |  |
| Emeth (Human Resources) | HR Shift Swaps scan (on request) | enabled | `webhook` | succeeded |
| Emeth (Human Resources) | HR Swap collector (daily 4:00 PM ET) | enabled | `CRON_TZ=America/New_York 0 16 * * *` | succeeded |
| Emeth (Human Resources) | HR Termination rationale builder (on request) | enabled | `webhook` | succeeded |
| Emeth (Human Resources) | HR Write-Up collector (Mon & Thu 9:00 AM ET) | enabled | `CRON_TZ=America/New_York 0 9 * * 1,4` | succeeded |
| Emeth (Human Resources) | HR Write-Up executor (Mon & Thu night after 12:00 AM ET) | enabled | `CRON_TZ=America/New_York 0 0 * * 2,5` | succeeded |
| Emeth (Human Resources) | HR Write-Up text sender (on request) | enabled | `webhook` |  |
| Lucy (Dispatch) | Check for DII4 CX wave sheet (Mon Dec 7) | paused | `CRON_TZ=America/Detroit 10 10 7 12 *` | succeeded |
| Lucy (Dispatch) | Cortex extension fill-preview test (Dec 15 evening) | enabled | `CRON_TZ=America/Detroit 15 17,18 15 12 *` | succeeded |
| Lucy (Dispatch) | DVIC 90-second check (daily) | enabled | `CRON_TZ=America/Detroit 0,30 10-14 * * *` | succeeded |
| Lucy (Dispatch) | DVIC live block swap (one-time, after Late RTS runs end) | paused | `CRON_TZ=America/Detroit 5 0 8 12 *` |  |
| Lucy (Dispatch) | DVIC under-90 text sender (watcher) | enabled | `CRON_TZ=America/Detroit */5 10-15 * * *` | succeeded |
| Lucy (Dispatch) | Driver Reminders compile DII4 (daily) | enabled | `CRON_TZ=America/Detroit 30 11 * * *` | succeeded |
| Lucy (Dispatch) | Driver Reminders compile DII5 (daily) | enabled | `CRON_TZ=America/Detroit 30 10 * * *` | succeeded |
| Lucy (Dispatch) | Driver Reminders send & CDF poll (daily) | enabled | `CRON_TZ=America/Detroit */10 11-15 * * *` | succeeded |
| Lucy (Dispatch) | EDV map manual refresh watcher (charge & full) | enabled | `CRON_TZ=America/Detroit */5 7-21 * * *` | succeeded |
| Lucy (Dispatch) | EDV morning map DII4 (daily) | enabled | `CRON_TZ=America/Detroit 55 9 * * *` | succeeded |
| Lucy (Dispatch) | EDV morning map DII5 (daily) | enabled | `CRON_TZ=America/Detroit 40 8 * * *` | succeeded |
| Lucy (Dispatch) | EDV revision watch (daily) | enabled | `CRON_TZ=America/Detroit 0,15,30,45 9-11 * * *` | succeeded |
| Lucy (Dispatch) | Efficiency DII4 enrollment (Discord reactions) | paused | `CRON_TZ=America/Detroit 0 13 * * *` |  |
| Lucy (Dispatch) | Efficiency DII4 morning post (route plan + opt-in) + DII5 sign-ups | paused | `CRON_TZ=America/Detroit 44 11 * * *` | succeeded |
| Lucy (Dispatch) | Efficiency DII5 enrollment (Discord reactions) | paused | `CRON_TZ=America/Detroit 15 11 * * *` |  |
| Lucy (Dispatch) | Efficiency DII5 morning post (route plan + opt-in) | paused | `CRON_TZ=America/Detroit 44 9 * * *` | succeeded |
| Lucy (Dispatch) | Efficiency DII5 opt-in (Discord) | paused | `CRON_TZ=America/Detroit 15 10 * * *` |  |
| Lucy (Dispatch) | Efficiency end-of-day summary | paused | `CRON_TZ=America/Detroit 20 23 * * *` | succeeded |
| Lucy (Dispatch) | Efficiency leaderboards (Discord, 3:15/6:15/9:15 PM) | paused | `CRON_TZ=America/Detroit 15 15,18,21 * * *` |  |
| Lucy (Dispatch) | Efficiency progress texts (practice mode) | paused | `CRON_TZ=America/Detroit 30,45 12-22 * * *` |  |
| Lucy (Dispatch) | Late RTS live page swap (one-time, after Late RTS runs end) | paused | `CRON_TZ=America/Detroit 30 0 8 12 *` |  |
| Lucy (Dispatch) | Late RTS manual Update watcher | enabled | `CRON_TZ=America/Indianapolis */5 8-23 * * *` | succeeded |
| Lucy (Dispatch) | Late RTS on-the-road update (every 30 min) | enabled | `CRON_TZ=America/Detroit 15,45 12-23 * * *` | succeeded |
| Lucy (Dispatch) | Love Letter catch-up DII4 (1:00 AM CT) | enabled | `CRON_TZ=America/Chicago 0 1 * * *` | succeeded |
| Lucy (Dispatch) | Love Letter catch-up DII5 (1:00 AM ET) | enabled | `CRON_TZ=America/New_York 0 1 * * *` | succeeded |
| Lucy (Dispatch) | Love Letter late stats DII4 (10:30 PM CT) | enabled | `CRON_TZ=America/Chicago 30 22 * * *` | succeeded |
| Lucy (Dispatch) | Love Letter late stats DII5 (10:30 PM ET) | enabled | `CRON_TZ=America/New_York 30 22 * * *` | succeeded |
| Lucy (Dispatch) | Morning Count + Late RTS pre-loadout DII4 (daily) | enabled | `CRON_TZ=America/Detroit 20 9 * * *` | succeeded |
| Lucy (Dispatch) | Morning Count + Late RTS pre-loadout DII5 (daily) | enabled | `CRON_TZ=America/Detroit 20 8 * * *` | succeeded |
| Lucy (Dispatch) | Morning Count catch-up for Dec 8 (one-time) | paused | `CRON_TZ=America/Detroit 35 11 8 12 *` | succeeded |
| Lucy (Dispatch) | Morning Count practice run DII4 (Mon Dec 7) | paused | `CRON_TZ=America/Detroit 20 9 7 12 *` | succeeded |
| Lucy (Dispatch) | Morning Count practice run DII5 (Mon Dec 7) | paused | `CRON_TZ=America/Detroit 20 8 7 12 *` | succeeded |
| Lucy (Dispatch) | Nighttime Rostering DII4 (daily) | enabled | `CRON_TZ=America/Chicago 0 17 * * *` | succeeded |
| Lucy (Dispatch) | Nighttime Rostering DII5 (daily) | enabled | `CRON_TZ=America/New_York 0 17 * * *` | succeeded |
| Lucy (Dispatch) | Rostering compile request watcher | enabled | `CRON_TZ=America/New_York */5 17-20 * * *` | succeeded |
| Lucy (Dispatch) | Rostering route re-check DII4 (5–6:50 PM CT) | enabled | `CRON_TZ=America/Chicago 0,10,20,30,40,50 17-18 * * *` | succeeded |
| Lucy (Dispatch) | Rostering route re-check DII5 (5–6:50 PM ET) | enabled | `CRON_TZ=America/New_York 0,10,20,30,40,50 17-18 * * *` | succeeded |
| Lucy (Dispatch) | VTO later route, roster & reductions pulls | enabled | `CRON_TZ=America/Detroit 0,15,30 9,10 * * *` | succeeded |
| Lucy (Dispatch) | Van Affinity + Late RTS scheduled pulls | enabled | `CRON_TZ=America/Detroit 0,30 9-11 * * *` | succeeded |
| Lucy (Dispatch) | Van Affinity daily history append (3:05 PM) | enabled | `CRON_TZ=America/Detroit 5 15 * * *` | succeeded |
| Lucy (Dispatch) | Van Affinity morning van list (7:45 AM build) | enabled | `CRON_TZ=America/Detroit 45 7 * * *` | succeeded |
| Moonwood (Efficiency) | BRDZ Efficiency: DII4 Morning Post & DII5 Sign-Ups | enabled | `CRON_TZ=America/Detroit 0 12 * * *` | succeeded |
| Moonwood (Efficiency) | BRDZ Efficiency: DII5 Morning Post | enabled | `CRON_TZ=America/Detroit 30 10 * * *` | succeeded |
| Moonwood (Efficiency) | BRDZ Efficiency: End-of-Day Summary | enabled | `CRON_TZ=America/Detroit 20 23 * * *` | succeeded |
| Moonwood (Efficiency) | BRDZ Efficiency: On-the-Road Leaderboards, Sign-Ups & Pace Texts | enabled | `CRON_TZ=America/Detroit 25,55 12-22 * * *` | succeeded |
| Moonwood (Efficiency) | BRDZ Pace Check: 5-Minute Quo Text Sender | enabled | `CRON_TZ=America/Detroit */5 12-23 * * *` | succeeded |
