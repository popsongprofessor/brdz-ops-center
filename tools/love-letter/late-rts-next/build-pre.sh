#!/usr/bin/env bash
# Build a Late RTS pre-loadout snapshot from a Cortex capture + today's ctx.
# Does not write to the BRDZ Late RTS Data sheet.
# usage: ./build-pre.sh DII5|DII4 /path/to/lrts-<ST>-pre.json
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
DAY="${DRYRUN_DAY:-2026-12-07}"
DIR="/workspace/ops-center-build/dryrun/${DAY}"
ST="${1:-}"
CAP="${2:-}"
if [[ -z "$ST" || -z "$CAP" || ! "$ST" =~ ^DII[45]$ ]]; then
  echo "usage: $0 DII5|DII4 <capture.json>" >&2
  echo "  reads  ${DIR}/ctx-<ST>.json" >&2
  echo "  writes ${DIR}/<ST>-pre-snap.json (and a local packed sheet-row file)" >&2
  echo "  does not write to Google Sheets" >&2
  exit 2
fi
CTX="${DIR}/ctx-${ST}.json"
OUT="${DIR}/${ST}-pre-snap.json"
ROW="${DIR}/${ST}-pre-sheet-row.json"
if [[ ! -f "$CAP" ]]; then echo "missing capture: $CAP" >&2; exit 1; fi
if [[ ! -f "$CTX" ]]; then echo "missing context: $CTX" >&2; exit 1; fi
node "$ROOT/pipeline/build-snapshot.js" \
  --station "$ST" --mode pre \
  --capture "$CAP" --context "$CTX" \
  --out "$OUT" --sheet-row "$ROW"
echo "wrote $OUT (local only; the data sheet was not updated)"
