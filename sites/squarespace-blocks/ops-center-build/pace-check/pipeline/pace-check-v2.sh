#!/usr/bin/env bash
# usage: pipeline/pace-check-v2.sh [DII5|DII4|both]   (Late RTS ONROAD-RUN step 6a, replaces late-rts/pipeline/pace-check.sh)
# Prints "PACE-CHECK-V2 READY <ST>" + ONE write_range line per station (make that call exactly as printed), or SKIP/ERROR in one line.
# Read-only, 60-second limit, ALWAYS exits 0: a problem here never changes, delays or breaks the Late RTS capture, post, verify or requests steps.
HERE="$(cd "$(dirname "$0")" && pwd)"
timeout 60 node "$HERE/pace-check-v2.js" "${@:-both}" 2>&1 || echo "PACE-CHECK-V2 ERROR: exit $? (ignored; the Late RTS run is unaffected)"
exit 0
