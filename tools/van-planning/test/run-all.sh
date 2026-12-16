#!/usr/bin/env bash
# Rebuild everything from src/ and run all local tests. Nothing here touches Google, Squarespace or Apps Script.
set -e
cd "$(dirname "$0")/.."
node test/build-view.js
node test/build-preview.js
node test/engine.test.js
node test/ui-test.js
google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --window-size=1500,3400 --virtual-time-budget=3000 --screenshot=test/shots/preview.png "file://$PWD/preview.html#/planning/vans" 2>/dev/null
google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --window-size=1500,1250 --virtual-time-budget=3000 --screenshot=test/shots/preview-top.png "file://$PWD/preview.html#/planning/vans" 2>/dev/null
echo "screenshots: test/shots/preview.png, test/shots/preview-top.png"
# screenshot of the Both-stations view
node -e "const fs=require('fs');const b=fs.readFileSync('preview.html','utf8');fs.writeFileSync('test/both-shot.html',b.replace('</body>','<script>setTimeout(function(){document.querySelector(\'#vp-root .js-view button[data-vv=BOTH]\').click();},400);</script></body>'))"
google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --window-size=1500,4200 --virtual-time-budget=3000 --screenshot=test/shots/both.png "file://$PWD/test/both-shot.html#/planning/vans" 2>/dev/null
echo "screenshot: test/shots/both.png"
