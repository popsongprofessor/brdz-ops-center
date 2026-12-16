#!/usr/bin/env bash
# usage: pipeline/onroad-prep.sh   (see ONROAD-RUN.md). Exit 0 ready, 2 nothing to do, 10 previous run still going.
exec node "$(cd "$(dirname "$0")" && pwd)/onroad-prep.js" "$@"
