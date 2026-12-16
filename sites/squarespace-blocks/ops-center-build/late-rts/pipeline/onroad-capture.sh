#!/usr/bin/env bash
# usage: pipeline/onroad-capture.sh [flags]   scripted (CDP) capture for the stations in the run lock. See onroad-capture.js. Exit 0 done, 3 = use the printed FALLBACK BRIEF, 4 no lock, 5 sign-in needed.
exec node "$(cd "$(dirname "$0")" && pwd)/onroad-capture.js" "$@"
