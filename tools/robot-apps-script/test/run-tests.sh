#!/usr/bin/env bash
# Runs (1) byte-identity checks, (2) the existing driver and van tests against COPIES of the new DriverTool.gs / VanTool.gs
# and the new block files, (3) the combined-project router test. Nothing here touches Google, Asana or Squarespace.
set -u
HERE="$(cd "$(dirname "$0")/.." && pwd)"; RC=0
echo "== 1. identity with source files"
diff -q "$HERE/DriverTool.gs" /workspace/brdz-driver-tool/apps-script.gs && echo "DriverTool.gs == driver tool apps-script.gs" || RC=1
diff -q "$HERE/VanTool.gs" /workspace/brdz-van-tool/apps-script.gs && echo "VanTool.gs == van tool apps-script.gs" || RC=1
strip() { sed -E "s/var (DP|VP)_URL = .*/URL/; s/var (DP|VP)_KEY = .*/KEY/; /Before pasting/d" "$1"; }
diff <(strip /workspace/brdz-driver-tool/planning-drivers-view.html) <(strip "$HERE/blocks/drivers-block.html") >/dev/null && echo "drivers-block == planning-drivers-view.html (apart from URL/KEY lines)" || { echo "drivers-block DIFFERS"; RC=1; }
diff <(strip /workspace/brdz-van-tool/planning-vans-view.html) <(strip "$HERE/blocks/vans-block.html") >/dev/null && echo "vans-block == planning-vans-view.html (apart from URL/KEY lines)" || { echo "vans-block DIFFERS"; RC=1; }
echo "== 2a. driver tool tests against the NEW DriverTool.gs"
T=$(mktemp -d); mkdir -p "$T/drv"; cp -r /workspace/brdz-driver-tool/test "$T/drv/test"; cp "$HERE/DriverTool.gs" "$T/drv/apps-script.gs"; cp "$HERE/blocks/drivers-block.html" "$T/drv/planning-drivers-view.html"
( cd "$T/drv/test" && for t in asana-test.js run.js roster-test.js run3.js; do echo "-- $t"; node $t > "$T/$t.out" 2>&1 && echo "ok ($(tail -n1 "$T/$t.out" | cut -c1-100))" || { echo "FAILED"; tail -n 15 "$T/$t.out"; exit 1; }; done ) || RC=1
echo "== 2b. van tool tests against the NEW VanTool.gs and vans-block.html"
mkdir -p "$T/van"; cp -r /workspace/brdz-van-tool/src /workspace/brdz-van-tool/test "$T/van/"; cp "$HERE/VanTool.gs" "$T/van/apps-script.gs"; cp "$HERE/blocks/vans-block.html" "$T/van/planning-vans-view.html"; cp /workspace/brdz-van-tool/preview.html "$T/van/preview.html"
( cd "$T/van" && node test/engine.test.js > "$T/van.out" 2>&1 && echo "engine.test.js ok ($(tail -n1 "$T/van.out" | cut -c1-100))" || { echo "engine.test.js FAILED"; tail -n 15 "$T/van.out"; exit 1; } ) || RC=1
echo "== 3. combined-project router test (Code.gs + DriverTool.gs + VanTool.gs in one scope)"
node "$HERE/test/router-test.js" > "$T/router.out" 2>&1 && echo "router-test ok ($(tail -n1 "$T/router.out"))" || { echo "router-test FAILED"; tail -n 20 "$T/router.out"; RC=1; }
echo "== 3b. CortexPull.gs (Refresh request, webhook call, status, snapshot) in the combined project"
node "$HERE/test/cortex-test.js" > "$T/cortex.out" 2>&1 && echo "cortex-test ok ($(tail -n1 "$T/cortex.out"))" || { echo "cortex-test FAILED"; grep FAIL "$T/cortex.out"; RC=1; }
echo "== manifest"; python3 -c "import json;m=json.load(open('$HERE/appsscript.json'));assert m['webapp']=={'executeAs':'USER_DEPLOYING','access':'ANYONE_ANONYMOUS'} and m['timeZone']=='America/Detroit' and set(m['oauthScopes'])=={'https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/script.external_request'};print('appsscript.json ok')" || RC=1
echo "== syntax"; for f in Code.gs DriverTool.gs VanTool.gs CortexPull.gs; do node -e "new Function(require('fs').readFileSync('$HERE/$f','utf8'))" && echo "$f parses"; done
rm -rf "$T"; [ $RC -eq 0 ] && echo "ALL OK" || echo "SOME CHECKS FAILED"; exit $RC
