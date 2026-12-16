#!/usr/bin/env bash
# Deletes files with driver names older than 2 days (snapshot copies, drafts, day state). Never touches config/ or src/.
cd "$(dirname "$0")/.." || exit 1
find data -name 'snap-*.json' -mtime +1 -delete 2>/dev/null
find out -mindepth 1 -maxdepth 1 -type d -mtime +1 -exec rm -rf {} + 2>/dev/null
find state -name '20??-??-??-DII?.json' -mtime +1 -delete 2>/dev/null

rm -rf data/raw data/ctx-*.json state/serve-* 2>/dev/null   # sign-out CSVs + driver contexts hold names; rebuilt each morning
echo cleaned
