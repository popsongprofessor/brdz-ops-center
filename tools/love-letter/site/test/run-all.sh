#!/bin/bash
set -e
cd "$(dirname "$0")/.."
node build.js
node test/engine.test.js | tail -1
(cd test && node ui.test.js | grep -v '^PASS' | cut -c1-160)
(cd /workspace/love-letter-design/capture-next && node test/capture.test.js | tail -1)
