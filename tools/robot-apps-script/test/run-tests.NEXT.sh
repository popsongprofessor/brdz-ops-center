#!/usr/bin/env bash
# Tests for the staged Driver Performance v4 update (next/*.NEXT.gs + blocks/drivers-block.NEXT.html).
# Nothing here touches Google, Asana or Squarespace. Needs node and google-chrome (headless).
set -u
HERE="$(cd "$(dirname "$0")/.." && pwd)"; RC=0; export TZ=America/Detroit
echo "== 1. syntax"
for f in next/Code.NEXT.gs next/DriverTool.NEXT.gs; do node -e "new Function(require('fs').readFileSync('$HERE/$f','utf8'))" && echo "$f parses" || RC=1; done
node -e "const s=require('fs').readFileSync('$HERE/blocks/drivers-block.NEXT.html','utf8');const m=s.match(/<script>([\s\S]*)<\/script>/);new Function(m[1]);console.log('drivers-block.NEXT.html script parses')" || RC=1
cmp -s <(sed -E "s/var DP_(URL|KEY) = '[^']*'/X/" "$HERE/blocks/drivers-block.NEXT.html") <(sed -E "s/var DP_(URL|KEY) = '[^']*'/X/" "$HERE/next/drivers-block.template.html") && echo "NEXT block == template (apart from URL/key)" || { echo "NEXT block differs from template"; RC=1; }
cmp -s <(grep -o "var DP_URL = '[^']*'" "$HERE/blocks/drivers-block.html") <(grep -o "var DP_URL = '[^']*'" "$HERE/blocks/drivers-block.NEXT.html") && echo "same exec URL as the live block" || { echo "URL differs"; RC=1; }
cmp -s <(grep -o "var DP_KEY = '[^']*'" "$HERE/blocks/drivers-block.html") <(grep -o "var DP_KEY = '[^']*'" "$HERE/blocks/drivers-block.NEXT.html") && echo "same key as the live block" || { echo "key differs"; RC=1; }
echo "== 2. backend (severity, saved-list safety, history, backfill, Asana, combined project)"
node "$HERE/test/driver-next.test.js" > /tmp/dn.out 2>&1 && echo "driver-next.test.js ok ($(tail -n1 /tmp/dn.out))" || { echo "driver-next.test.js FAILED"; grep -v ^PASS /tmp/dn.out; RC=1; }
echo "== 3. existing router test with the NEXT Code.gs + DriverTool.gs swapped in"
T=$(mktemp -d); cp -rL "$HERE"/*.gs "$HERE/test" "$T/"; cp "$HERE/next/Code.NEXT.gs" "$T/Code.gs"; cp "$HERE/next/DriverTool.NEXT.gs" "$T/DriverTool.gs"
node "$T/test/router-test.js" > /tmp/rt.out 2>&1 && echo "router-test ok ($(tail -n1 /tmp/rt.out))" || { echo "router-test FAILED"; grep FAIL /tmp/rt.out; RC=1; }
node "$T/test/cortex-test.js" > /tmp/ct.out 2>&1 && echo "cortex-test ok ($(tail -n1 /tmp/ct.out))" || { echo "cortex-test FAILED"; grep FAIL /tmp/ct.out; RC=1; }
rm -rf "$T"
echo "== 4. UI (headless Chrome, mock API backed by the real v5 server functions)"
node "$HERE/test/ui-next.build.js" >/dev/null
for p in ui-next ui-next-statefail ui-next-deeplink ui-next-round4; do
  OUT=$(timeout 90 google-chrome --headless=new --no-sandbox --disable-gpu --virtual-time-budget=45000 --dump-dom "file://$HERE/test/$p.html" 2>/dev/null | python3 -c "import sys,re,html;s=sys.stdin.read();m=re.search(r'<pre id=\"out\">(.*?)</pre>',s,re.S);print(html.unescape(m.group(1)) if m else 'NO OUTPUT')")
  echo "$OUT" | grep -q " 0 failed" && echo "$p ok ($(echo "$OUT" | tail -n1))" || { echo "$p FAILED"; echo "$OUT" | grep -v ^PASS; RC=1; }
done
[ $RC -eq 0 ] && echo "ALL NEXT CHECKS OK" || echo "SOME NEXT CHECKS FAILED"; exit $RC
