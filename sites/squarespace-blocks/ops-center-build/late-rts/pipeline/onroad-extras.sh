#!/usr/bin/env bash
# usage: pipeline/onroad-extras.sh
# Discord efficiency extras hook (BRDZ Discord efficiency tool, /workspace/brdz-discord-efficiency). Run AFTER every station's
# write/verify/requests step and BEFORE onroad-cleanup.sh, only when prep exited 0. It never touches Cortex, the sheet or this run's data.
# It prints what is due this run:
#   PRACTICE BLOCK: <file>   practice text wave drafted (no browser, nothing sent): send the file's text to Clifford in chat
#   DISCORD BRIEF: <file>    leaderboard posts / sign-up reads due: hand it to ONE computerUse subagent (the run lock is still held)
#   AFTER: ...               commands to run after that subagent reports
#   NOTE: / ONE-LINE: ...    information; EXTRAS: nothing due
# It ALWAYS exits 0, and has a 90-second limit: a problem here never affects the Late RTS capture or sheet write.
EFF="${EFF_ROOT:-/workspace/brdz-discord-efficiency}"
if [[ ! -f "$EFF/scripts/discord-tasks.js" ]]; then echo "EXTRAS: not installed (skipped)"; exit 0; fi
# Dec 13 2026: make sure the box-side backup watchdog (leaderboards + OVERDUE marker) is alive. Instant when it already is; never fails this hook.
[[ -f "$EFF/scripts/watchdog.js" ]] && timeout 20 node "$EFF/scripts/watchdog.js" ensure 2>&1 | sed "s/^/WATCHDOG: /"
timeout 90 node "$EFF/scripts/discord-tasks.js" extras 2>&1 || echo "EXTRAS ERROR: exit $? (ignored; the Late RTS run is unaffected)"
exit 0
