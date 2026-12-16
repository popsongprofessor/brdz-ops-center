#!/bin/bash
# All tests: engine + pipeline (Node) + headless Chrome UI. Screenshots -> site/samples/
set -e
cd "$(dirname "$0")/.."
node build.js
node test/engine.test.js | tail -1
node test/pipeline.test.js | tail -1
(cd test && node ui.test.js | tail -1)
node test/requests.test.js | tail -1
