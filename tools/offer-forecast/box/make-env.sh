#!/usr/bin/env bash
# Builds /workspace/brdz-offer-cortex/.env WITHOUT printing any key. Run once at install time.
#   ./make-env.sh <BRDZ_ROBOT_EXEC_URL>
set -euo pipefail
cd "$(dirname "$0")/.."
BLOCK=/workspace/brdz-ops-center-notes/live-main-block-pre-robot-blocks-2026-12-07.html
[ -n "${1:-}" ] || { echo "usage: make-env.sh <BRDZ Robot /exec URL>"; exit 1; }
umask 077
{
  echo "OPS_URL=$(grep -m1 -o "var SHARED_URL = '[^']*'" "$BLOCK" | cut -d"'" -f2)"
  echo "OPS_KEY=$(grep -m1 "var SHARED_KEY" "$BLOCK" | cut -d"'" -f2)"
  echo "ROBOT_URL=$1"
  echo "ROBOT_KEY=$(tr -d '\n' < /workspace/brdz-robot-script/.api-key)"
} > .env
chmod 600 .env
echo ".env written ($(wc -l < .env) lines, not shown)"
