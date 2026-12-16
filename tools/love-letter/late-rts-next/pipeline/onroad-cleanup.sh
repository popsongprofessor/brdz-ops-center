#!/usr/bin/env bash
# usage: pipeline/onroad-cleanup.sh [--all]
# Deletes every file that holds driver names from a run (captures in Downloads, build outputs, previous-rows copies), stops the
# 127.0.0.1 capture server and releases the run lock. Today's driver context is kept for the next run unless --all.
# Run it at the end of EVERY run, including failed or refused ones.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUNS="${LRTS_RUNS:-$ROOT/runs}"; DL="${LRTS_DOWNLOADS:-/home/box/Downloads}"
# Dec 14 2026 (slow Cortex): if the run's background capture (onroad-capture.js --worker, LOCK.json bgPid) is still running, KEEP the run lock and
# the capture files: the background finisher releases the lock itself when it is done (and stages its result for the watcher).
BG=""; BGRUN=""
if [[ -f "$RUNS/LOCK.json" ]]; then
  read -r BGPID BGRUN < <(node -e 'try{const l=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log((l.bgPid||"")+" "+(l.runId||""))}catch(e){console.log(" ")}' "$RUNS/LOCK.json")
  if [[ -n "$BGPID" ]] && tr '\0' ' ' < /proc/$BGPID/cmdline 2>/dev/null | grep -q "onroad-capture.js"; then BG="$BGPID"; fi
  PID=$(node -e 'try{console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).pid||"")}catch(e){}' "$RUNS/LOCK.json")
  if [[ -n "$PID" ]] && ps -p "$PID" -o args= 2>/dev/null | grep -q "http.server"; then kill "$PID" 2>/dev/null && echo "stopped capture server pid $PID"; fi
  if [[ -n "$BG" && -n "$BGRUN" ]]; then
    mkdir -p "$RUNS/${BGRUN:0:10}/bg" && touch "$RUNS/${BGRUN:0:10}/bg/$BGRUN.cleanup"
    sleep 2
    if tr '\0' ' ' < /proc/$BG/cmdline 2>/dev/null | grep -q "onroad-capture.js"; then
      echo "run lock KEPT: background capture $BGRUN (pid $BG) is still running; it releases the lock itself and its result goes to the manual-refresh watcher"
    else BG=""; fi
  fi
  if [[ -z "$BG" ]]; then rm -f "$RUNS/LOCK.json" && echo "run lock released"; fi
fi
if [[ -z "$BG" ]]; then
  n=0; for f in "$DL"/lrts-DII[45]-live*.json; do [[ -e "$f" ]] && rm -f "$f" && n=$((n+1)); done; echo "deleted $n capture file(s) from $DL"
else echo "capture files kept for the background capture"; fi
# live Quo pace texts (Dec 11 2026): leave lrts-phones-DII[45].json in place for Moonwood's :25/:55 efficiency run (Moonwood deletes it after each wave; onroad-prep also wipes stale copies before the next capture; --all deletes it here too)
QD="$EFF_QUO_DIR"; [[ -z "$QD" ]] && QD="$DL"
# Dec 12 2026: DII5 + DII4 waves are ONE combined Quo batch: lrts-quo-wave-ALL.json (+ the per-station lrts-quo-wave-DII[45].json it is built from); the glob lrts-quo-wave-*.json deletes all of them
p=0; for f in "$DL"/lrts-phones-DII[45].json.tmp "$DL"/lrts-quo-wave-*.json "$DL"/lrts-quo-wave-*.json.tmp "$QD"/lrts-quo-wave-*.json "$QD"/lrts-quo-wave-*.json.tmp; do [[ -e "$f" ]] && rm -f "$f" && p=$((p+1)); done
if [[ "$1" == "--all" ]]; then for f in "$DL"/lrts-phones-DII[45].json; do [[ -e "$f" ]] && rm -f "$f" && p=$((p+1)); done; fi
echo "deleted $p route-phone / Quo wave file(s)"
# Pace Check v2 private day files (Dec 11 2026): /home/box/pace-check-private/*-phones-*-<date>.json (route + personal phones, mode 600).
# Deletes files from prior dates (a file is kept while its date is today in ET or in CT, so DII4's day is never cut short); --all deletes all of them.
# Skipped when a test redirected the runs/Downloads folders (LRTS_RUNS / LRTS_DOWNLOADS) unless PC_PRIVATE names the folder explicitly.
PCP="${PC_PRIVATE:-}"; if [[ -z "$PCP" && -z "${LRTS_RUNS:-}" && -z "${LRTS_DOWNLOADS:-}" ]]; then PCP=/home/box/pace-check-private; fi
if [[ -n "$PCP" && -d "$PCP" ]]; then
  T5=$(TZ=America/New_York date +%F); T4=$(TZ=America/Chicago date +%F); q=0
  shopt -s nullglob
  for f in "$PCP"/*-phones-*-20??-??-??.json "$PCP"/*-phones-*-20??-??-??.json.tmp* "$PCP"/.all-associates-*; do
    b="$(basename "$f")"
    if [[ "$1" == "--all" || ( "$b" != *"$T5"* && "$b" != *"$T4"* ) ]]; then rm -f "$f" && q=$((q+1)); fi
  done
  for f in "$PCP"/.all-associates-*; do rm -f "$f" && q=$((q+1)); done   # leftover all-associates temp files (normally deleted right after stashing)
  shopt -u nullglob
  echo "deleted $q prior-day private Pace Check phone file(s) from $PCP"
fi
rm -rf "$RUNS"/*/work && echo "deleted build outputs (runs/*/work)"
rm -f "$RUNS"/serve/* 2>/dev/null
TODAY=$(TZ=America/New_York date +%F)
for d in "$RUNS"/20??-??-??; do
  [[ -d "$d" ]] || continue
  if [[ "$(basename "$d")" != "$TODAY" || "$1" == "--all" ]]; then rm -rf "$d"/ctx-*.json "$d"/raw && echo "deleted driver context in $(basename "$d")"; fi
done
exit 0
