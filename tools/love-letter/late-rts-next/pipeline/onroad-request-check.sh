#!/usr/bin/env bash
# usage: pipeline/onroad-request-check.sh   (manual Refresh watcher; see onroad-request-check.js). Exit 0 = RUN, 2 = nothing to run.
exec node "$(cd "$(dirname "$0")" && pwd)/onroad-request-check.js" "$@"
