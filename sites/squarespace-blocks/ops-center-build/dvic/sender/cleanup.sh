#!/usr/bin/env bash
# Deletes the DVIC text sender's private files. Never touches anything outside the private folder.
#   bash sender/cleanup.sh          today's transient files: wave-*.json (phone numbers), rows-*.json
#   bash sender/cleanup.sh --all    also today's personal-phones-*.json (the Associates read). Run it after the last poll of the day.
#   bash sender/cleanup.sh --stale  phone / wave files from earlier days, and state files older than 3 days
P="${DVIC_PRIVATE:-/home/box/dvic-private}"; [ -d "$P" ] || { echo "cleanup: no private folder"; exit 0; }
TODAY=$(TZ=America/Detroit date +%F); n=0
rm_() { for f in "$@"; do [ -f "$f" ] || continue; rm -f "$f"; n=$((n+1)); done; }
rm_ "$P"/wave-*.json "$P"/rows-*.json "$P"/results-*.json
case "$1" in
  --all) rm_ "$P"/personal-phones-$TODAY.json "$P"/associates-attempt-$TODAY.json "$P"/driver-ids-$TODAY.json ;;
  --stale) for f in "$P"/personal-phones-*.json "$P"/associates-attempt-*.json "$P"/driver-ids-*.json; do [ -f "$f" ] || continue; case "$f" in *"$TODAY"*) ;; *) rm_ "$f";; esac; done
           find "$P" -name 'state-*.json' -mtime +3 -print0 2>/dev/null | while IFS= read -r -d '' f; do rm -f "$f"; done ;;
esac
echo "cleanup: removed $n private file(s)"
