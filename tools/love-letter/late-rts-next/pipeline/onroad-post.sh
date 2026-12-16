#!/usr/bin/env bash
# usage: pipeline/onroad-post.sh DII5|DII4 [--fail "reason"]   builds the live snapshot, prints the row + values file for write_range. Writes nothing.
exec node "$(cd "$(dirname "$0")" && pwd)/onroad-post.js" "$@"
