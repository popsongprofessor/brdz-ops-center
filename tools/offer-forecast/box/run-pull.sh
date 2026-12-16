#!/usr/bin/env bash
# One command for a routine run: lock -> mark running -> read Cortex (CDP) -> validate + write -> report -> unlock.
#   run-pull.sh [--request-id ID] [--trigger scheduled|refresh] [--dry-run] [--no-write]
# Exit: 0 done (or partial, see output) | 10 busy (another pull running, do nothing) | 3 no Chrome DevTools port | 4 Cortex signed out | 5 read failed | 1 write failed
# On 3/4/5 the tool is told "failed" with a plain reason; fix the cause (see routines/*.txt) and run this again, it overrides.
set -uo pipefail
D=/workspace/brdz-offer-cortex; LOCK=$D/.lock
RID=""; TRIG=""; DRY=""; NOWRITE=""
while [ $# -gt 0 ]; do case "$1" in
  --request-id) RID="$2"; shift 2;; --trigger) TRIG="$2"; shift 2;; --dry-run) DRY="--dry-run"; shift;; --no-write) NOWRITE=1; shift;; *) echo "unknown arg $1"; exit 2;; esac; done
case "$RID" in ""|*[!0-9a-f]*) [ -n "$RID" ] && { echo "bad request id"; exit 2; };; esac
[ ${#RID} -gt 16 ] && { echo "bad request id"; exit 2; }
[ -z "$TRIG" ] && TRIG=$([ -n "$RID" ] && echo refresh || echo scheduled)
COMMON=(${RID:+--request-id "$RID"} --trigger "$TRIG")
if [ -f "$LOCK" ] && [ -n "$(find "$LOCK" -mmin -15 2>/dev/null)" ]; then echo "BUSY: another pull is running (lock under 15 min old). Do nothing."; exit 10; fi
touch "$LOCK"; trap 'rm -f "$LOCK"' EXIT
rm -f "$D"/out/cortex-routes-DII4.json "$D"/out/cortex-routes-DII5.json
[ -z "$DRY" ] && [ -z "$NOWRITE" ] && { node "$D/box/push-routes.js" --running "${COMMON[@]}" >/dev/null 2>&1 || echo "(could not mark running; carrying on)"; }
node "$D/box/pull-cdp.js"; rc=$?
if [ $rc -ne 0 ]; then
  case $rc in 3) why="No browser with Cortex was available on the box";; 4) why="Cortex is signed out and needs a sign-in";; *) why="Cortex could not be read";; esac
  [ -z "$DRY" ] && [ -z "$NOWRITE" ] && node "$D/box/push-routes.js" --fail "$why" "${COMMON[@]}" >/dev/null 2>&1
  echo "PULL FAILED ($rc): $why"; exit $rc
fi
[ -n "$NOWRITE" ] && { echo "read ok (--no-write: nothing written)"; exit 0; }
node "$D/box/push-routes.js" $DRY "${COMMON[@]}"; exit $?
