#!/usr/bin/env bash
# Deletes the private phone and Quo wave files. Default: everything not from today (either station's date). --all: everything.
# Also deletes prior-day Pace Check v2 private phone files in /home/box/pace-check-private/ (--all: all of them).
# Run at the end of the last poll of the day and before each compile.
P="$(printenv PR_PRIVATE || echo /home/box/pickup-cdf-private)"
PC="${PC_PRIVATE:-}"; [ -n "$PC" ] || [ -n "${PR_PRIVATE:-}" ] || PC=/home/box/pace-check-private   # Pace Check v2 day files: tests that redirect PR_PRIVATE never touch the real folder unless PC_PRIVATE is set
pc_clean() {  # $1 = --all or empty
  [ -n "$PC" ] && [ -d "$PC" ] || return 0
  T5=$(TZ=America/New_York date +%F); T4=$(TZ=America/Chicago date +%F); m=0
  for f in "$PC"/*-phones-*-20??-??-??.json "$PC"/*-phones-*-20??-??-??.json.tmp* "$PC"/.all-associates-*; do [ -f "$f" ] || continue
    case "$f" in */.all-associates-*) rm -f "$f"; m=$((m+1)); continue;; esac
    case "$f" in *"$T5"*|*"$T4"*) [ "$1" = "--all" ] && { rm -f "$f"; m=$((m+1)); } ;; *) rm -f "$f"; m=$((m+1));; esac
  done; echo "private Pace Check phone files deleted: $m (from $PC)"
}
if [ ! -d "$P" ]; then pc_clean "$1"; exit 0; fi
if [ "$1" = "--all" ]; then find "$P" -type f -delete; echo "private reminder files deleted (all)"; pc_clean --all; exit 0; fi
T5=$(TZ=America/New_York date +%F); T4=$(TZ=America/Chicago date +%F)
n=0
for f in "$P"/*; do [ -f "$f" ] || continue; case "$f" in *"$T5"*|*"$T4"*) ;; *) rm -f "$f"; n=$((n+1));; esac; done
find "$P" -name 'wave-*' -type f -mmin +120 -print -delete | sed 's/^/stale wave deleted: /'
echo "private reminder files deleted: $n (kept today's)"
pc_clean "$1"
