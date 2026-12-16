#!/bin/bash
set -e
cd "$(dirname "$0")/.."
node build.js
node test/engine.test.js
node test/pipeline.test.js
(cd test && node ui.test.js)
# Route-sheet PDF overlay (Dec 11 2026): Node logic test + headless Chrome upload test (needs overlay/test/node_modules: pdf-lib, pdfjs-dist, puppeteer-core)
(cd overlay/test && node overlay.test.js && node ui-overlay.test.js)
# Refresh button (Dec 13 2026): box scripts + headless Chrome UI test
node test/refresh.test.js
(cd test && node refresh-ui.test.js)
# build.js above leaves VA_SHEET_ID empty in van-affinity-codeblock.html; put the real sheet id back.
VA_SHEET_ID="${VA_SHEET_ID:-1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0}" node build.js
