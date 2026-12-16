#!/usr/bin/env bash
# Pace Check EOD cleanup (Clifford, Dec 11 2026: the daily private phone files are deleted every night).
#   bash sender/cleanup.sh          delete ALL Pace Check private files: route-phones-*, personal-phones-*, pace-wave-* (run at end of day)
#   bash sender/cleanup.sh --stale  keep today's (America/Chicago date, the later station) files; delete older ones (safe any time)
# Prints counts only. Never touches Late RTS, pickup-cdf-reminder or efficiency files. Always exits 0.
DIR="${PC_PRIVATE:-/home/box/pace-check-private}"
[ -d "$DIR" ] || { echo "PACE CLEANUP: nothing to delete ($DIR missing)"; exit 0; }
n=0
if [ "$1" = "--stale" ]; then
  if [ -n "$PC_NOW" ]; then AT="@$((PC_NOW/1000))"; else AT="now"; fi   # PC_NOW (ms) = test clock
  T5=$(TZ=America/New_York date -d "$AT" +%F); T4=$(TZ=America/Chicago date -d "$AT" +%F)
  for f in "$DIR"/route-phones-*.json "$DIR"/personal-phones-*.json "$DIR"/pace-wave-*.json; do
    [ -e "$f" ] || continue
    case "$f" in *"-$T5.json"|*"-$T4.json") continue;; esac
    case "$(basename "$f")" in pace-wave-*) [ -n "$(find "$f" -mmin -120 2>/dev/null)" ] && continue;; esac
    rm -f -- "$f" && n=$((n+1))
  done
else
  for f in "$DIR"/route-phones-*.json "$DIR"/personal-phones-*.json "$DIR"/pace-wave-*.json; do [ -e "$f" ] && rm -f -- "$f" && n=$((n+1)); done
fi
echo "PACE CLEANUP: deleted $n private file(s) in $DIR"
exit 0
