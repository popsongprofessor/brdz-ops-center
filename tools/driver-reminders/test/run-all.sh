#!/bin/bash
# All tests: logic (Node) + headless Chrome UI. Screenshots -> site/samples/
set -e
cd "$(dirname "$0")/.."
node build.js
node test/core.test.js | tail -1
node test/pipeline.test.js | tail -1
node test/associates.test.js | tail -1
(cd test && node ui.test.js | tail -1)
