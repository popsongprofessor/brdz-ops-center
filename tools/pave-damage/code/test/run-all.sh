#!/usr/bin/env bash
# Rebuild, syntax-check everything, run every test. Usage: bash test/run-all.sh   (from code/)
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d test/node_modules/pdfjs-dist ] || (cd test && npm install --no-audit --no-fund >/dev/null 2>&1)   # pdfjs-dist 3.11.174 (package-lock pinned)
node build.mjs
echo "== syntax"
node --check shared/pave-core.js
for f in apps-script/*.gs; do cp "$f" /tmp/pd-check.js; node --check /tmp/pd-check.js && echo "ok   $f"; done
node -e "const h=require('fs').readFileSync('dashboard/pave-damage-codeblock.html','utf8');const m=h.match(/<script>([\s\S]*)<\/script>/);require('fs').writeFileSync('/tmp/pd-block.js',m[1]);"
node --check /tmp/pd-block.js && echo "ok   dashboard/pave-damage-codeblock.html <script>"
node --check box/pave-import.mjs && echo "ok   box/pave-import.mjs"
python3 -c "import ast,sys; ast.parse(open('box/xlsx-to-csv.py').read())" && echo "ok   box/xlsx-to-csv.py"
node -e "JSON.parse(require('fs').readFileSync('apps-script/appsscript.json.example','utf8'))" && echo "ok   appsscript.json.example"
echo "== unit + parser + apps script + box helper"
(cd test && node --test core.test.mjs parse.test.mjs appsscript.test.mjs box.test.mjs 2>&1 | grep -v "Cannot polyfill")
echo "== dashboard (headless Chrome)"
node dashboard/test/ui-test.mjs
