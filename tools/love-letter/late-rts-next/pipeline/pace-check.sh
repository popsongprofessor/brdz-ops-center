#!/usr/bin/env bash
# usage: pipeline/pace-check.sh [DII5|DII4|both] [--verify]
# Dispatch Pace check step (see pipeline/pace-check.js). Run AFTER the on-road post/Snapshots write (step 6a of ONROAD-RUN.md).
# Read-only: it prints "PACE-CHECK READY <ST>" plus ONE write_range call for the BRDZ Pace Check Data sheet (the routine makes that call), or
# "PACE-CHECK SKIP/ERROR <ST>: reason". It NEVER touches Cortex or the Late RTS sheets, sends nothing, has a 60-second limit and ALWAYS exits 0:
# a problem here is reported in one line and never changes, delays or breaks the Late RTS capture, post, verify or requests steps.
HERE="$(cd "$(dirname "$0")" && pwd)"
timeout 60 node "$HERE/pace-check.js" "$@" 2>&1 || echo "PACE-CHECK ERROR: exit $? (ignored; the Late RTS run is unaffected)"
exit 0
