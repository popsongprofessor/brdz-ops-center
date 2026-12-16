#!/usr/bin/env bash
# DVIC live pipeline tests with the Dec 7 dry-run capture + mock sheet tabs. No network, no writes, no server, no real Downloads.
set -u
P=$(cd "$(dirname "$0")/../pipeline" && pwd); D=/workspace/ops-center-build/dryrun/2026-12-07/dvic
T=$(mktemp -d); export DVIC_RUNS=$T/runs DVIC_DOWNLOADS=$T/dl LRTS_TEST_DIR=$T/sheet DVIC_PRIVATE=$T/priv; mkdir -p $DVIC_DOWNLOADS $LRTS_TEST_DIR
pass=0; fail=0; ok(){ if eval "$2"; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1"; fail=$((fail+1)); fi; }
SH='station,date,check_id,checked_at_iso,checked_local,status,trigger,reason,pre_trips,over90,under90,unavailable,routes,route_drivers_inspected,sweepers,not_inspected,row_count,notes'
RH='station,date,check_id,list,name,vin4,seconds,route_code,route_id,sweeper,started_local'
printf '%s\nDII4,2026-12-06,DII4-old,x,x,ok,auto,,1,1,0,0,1,1,0,0,1,\n' "$SH" > $LRTS_TEST_DIR/Status.csv
{ echo "$RH"; for i in $(seq 1 100); do echo "DII5,2026-12-06,DII5-old,passed,Old Name $i,0000,95,CX$i,r$i,FALSE,9:00 AM"; done; } > $LRTS_TEST_DIR/Rows_DII5.csv
echo "$RH" > $LRTS_TEST_DIR/Rows_DII4.csv
# windows
LRTS_FAKE_NOW=2026-12-07T15:00:00Z node $P/dvic-prep.js --auto --no-serve >/dev/null; ok "10:00 ET: nothing due (exit 2)" "[ $? -eq 2 ]"
o=$(LRTS_FAKE_NOW=2026-12-07T17:30:00Z node $P/dvic-prep.js --auto --no-serve); ok "12:30 ET: both stations, DII5 first" "echo \"\$o\" | grep -q 'STATIONS: DII5 DII4'"
o=$(LRTS_FAKE_NOW=2026-12-07T19:30:00Z node $P/dvic-prep.js --auto --no-serve); ok "2:30 PM ET (1:30 CT): DII4 only" "echo \"\$o\" | grep -q 'STATIONS: DII4$'"
LRTS_FAKE_NOW=2026-12-25T16:00:00Z node $P/dvic-prep.js --auto --no-serve >/dev/null; ok "Dec 25: nothing due" "[ $? -eq 2 ]"
# template: filled for DII5/2026-12-07 must equal the Dec 7 dry-run script byte for byte
export LRTS_FAKE_NOW=2026-12-07T15:52:00Z
node $P/dvic-prep.js DII5 DII4 --no-serve >/dev/null; R=$DVIC_RUNS/2026-12-07
# Dec 11 2026: the template gained the scripted-capture additions (no-download switch for the CDP driver, in-app route-list re-request,
# __dvicState/__dvicExport handles, optional extension-tap seed, __dvicWaitingFleet flag). The golden check stays byte-exact: those known lines are
# removed from the generated script first, and each addition must be present exactly once. Anything else that changed still fails.
cat > $T/dvic-strip-dec11.js <<'EOFJS'
const fs = require('fs'); const [f, mode] = process.argv.slice(2); let s = fs.readFileSync(f, 'utf8');
const added = [
  "    if (typeof document === 'undefined' || root.__dvicNoDownload) return text;   // __dvicNoDownload: the scripted CDP driver (dvic-capture.js) reads __dvicExport() instead of a browser download\n",
  "          // Dec 11 2026: ask the app to re-request its list from inside the page (in-app navigation, no reload, so this hook stays installed)\n          try {\n            if (typeof history !== 'undefined' && typeof PopStateEvent !== 'undefined') {\n              var back = location.pathname + location.search, kick = function (u) { history.pushState(history.state, '', u); window.dispatchEvent(new PopStateEvent('popstate', { state: history.state })); };\n              kick('/operations/execution/dv'); setTimeout(function () { try { kick(back); } catch (e) {} }, 1500);\n              log('DVIC: asked the app to reload its route list (in-app navigation).');\n            }\n          } catch (e) {}\n",
  "    root.__dvicState = function () { return { routes: Object.keys(cap.routes).length, hasStats: !!cap.inspectionStats, vins: Object.keys(cap.inspectionsByVin).length, done: !!root.__dvicLastCapture, waitingFleet: !!root.__dvicWaitingFleet, page: location.pathname }; };\n    root.__dvicExport = function () { return root.__dvicLastCapture ? JSON.stringify(root.__dvicLastCapture) : null; };\n",
  "    try { if (root.__brdzTap && root.__brdzTap.byUrl) Object.keys(root.__brdzTap.byUrl).forEach(function (u) { ingest(cap, u, root.__brdzTap.byUrl[u]); }); } catch (e) {}   // optional extension tap: responses seen before this script ran\n",
  "          root.__dvicWaitingFleet = true;\n",
  // GRO-59 (Dec 14 2026): van-based check additions
  "    function loadVehicles() {   // GRO-59: Fleet vehicle list (operational status per van), the same GET the Fleet dashboard makes\n      if (cap.vehicles) return Promise.resolve(cap.vehicles);\n      return getJson('/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING').then(function (j) {\n        var l = (j && j.data && Array.isArray(j.data.vehicles)) ? j.data.vehicles : (j && Array.isArray(j.vehicles) ? j.vehicles : []);\n        cap.vehicles = l.map(function (v) { var s = v.serviceStation || {}; return { vin: String(v.vin || ''), name: String(v.dspVehicleId || ''), operationalStatus: String(v.operationalStatus || ''), stationCode: String(s.stationCode || '') }; });\n        return cap.vehicles;\n      }).catch(function (e) { cap.errors.push('vehicles: ' + e.message); cap.vehicles = null; return null; });\n    }\n    var loadStatsOnly = loadStats; loadStats = function () { return loadVehicles().then(loadStatsOnly); };   // GRO-59: vehicles first, then inspection-stats\n",
  // GRO-59 (Dec 14 2026): van-based check additions
  "    routes.forEach(function (r) { var c = cap.routes[r.routeCode]; r.transporterIds = c ? arr(c.transporterIds) : []; });   // GRO-59: Cortex transporter ids per route (person match by id)\n",
  // GRO-59 (Dec 14 2026): van-based check additions
  "      drivers: cap.drivers,   // GRO-59: transporterId -> name (Cortex)\n      vehicles: cap.vehicles || null,   // GRO-59: Fleet vehicle list (vin, name, operationalStatus, stationCode)\n",
];
const counts = added.map(a => s.split(a).length - 1);
if (mode === 'check') { process.exit(counts.every(c => c === 1) ? 0 : 1); }
if (!counts.every(c => c === 1)) process.exit(2);
added.forEach((a, i) => { s = s.replace(a, i === 0 ? "    if (typeof document === 'undefined') return text;\n" : ''); });
process.stdout.write(s);
EOFJS
ok "DII5 script has each Dec 11 scripted-capture addition exactly once" "node $T/dvic-strip-dec11.js $R/serve/dvic-capture-DII5.js check"
ok "DII4 script has each Dec 11 scripted-capture addition exactly once" "node $T/dvic-strip-dec11.js $R/serve/dvic-capture-DII4.js check"
ok "DII5 script = Dec 7 dry-run script (only the weekday comment differs; Dec 11 additions removed)" "diff -q <(sed 's/(DII5, Mon /(DII5, /' $D/capture-dvic-DII5.js) <(node $T/dvic-strip-dec11.js $R/serve/dvic-capture-DII5.js strip) >/dev/null"
ok "DII4 script: DII4 SA, CT, no DII5 / ET left" "grep -q 010acaed-66b1-44e8-983f-2165ee4604e3 $R/serve/dvic-capture-DII4.js && grep -q America/Chicago $R/serve/dvic-capture-DII4.js && ! grep -q 'DII5\|ee398185\|America/New_York\|'\"' ET'\" $R/serve/dvic-capture-DII4.js && node --check $R/serve/dvic-capture-DII4.js"
ok "brief: both stations, sign-in stop, no texts" "grep -q 'dvic-capture-DII4.js' $R/DVIC-BRIEF.md && grep -q 'CORTEX SIGN-IN' $R/DVIC-BRIEF.md && grep -q 'Do not send texts' $R/DVIC-BRIEF.md"
# no capture -> refused
node $P/dvic-post.js DII5 >/dev/null; ok "no capture = refused (exit 4)" "[ $? -eq 4 ]"
node -e 'const fs=require("fs"),c=JSON.parse(fs.readFileSync(process.argv[1]));c.drivers=Object.assign({},c.drivers,{"TID-FAKE-1":"Fake Middle Bravo","TID-FAKE-2":"Echo Delta Jr"});fs.writeFileSync(process.argv[2],JSON.stringify(c))' $D/dvic-DII5-capture.json $DVIC_DOWNLOADS/dvic-DII5-capture.json
o=$(node $P/dvic-post.js DII5); e=$?; echo "$o" | grep SUMMARY
ok "DII5 ready" "[ $e -eq 0 ]"
# Dec 14 2026: the check also leaves a private names -> Cortex transporter ids file for the text sender (ids first, then name); names + ids only, mode 600
ok "driver-ids file written in the private folder (mode 600), keyed by normalized name, ids only" "node $P/../test/check-driver-ids.js $DVIC_PRIVATE/driver-ids-2026-12-07.json"
ok "counts equal the Dec 7 dry-run report (15 pre-trips, 74 not inspected, 88 routes)" "echo \"\$o\" | grep -q 'pre_trips 15, over90 15, under90 0, unavailable 0, routes 88, not_inspected 74, sweepers 1'"
ok "Rows written FIRST, Status second, Status appended at row 3" "echo \"\$o\" | grep -n write_range | head -1 | grep -q Rows_DII5 && echo \"\$o\" | grep -q 'sheet \"Status\", cells \"A3:R3\"'"
ok "Rows range clears the 100 old rows (A2:K101)" "echo \"\$o\" | grep -q 'cells \"A2:K101\"'"
node -e 'const r=require(process.argv[1]),b=require(process.argv[2]).sheetRowsWouldHaveBeen;const rows=r.filter(x=>x[0]);process.exit(rows.length===(b.rows||b.Rows_DII5||[]).length||rows.length===89?0:1)' $DVIC_RUNS/2026-12-07/work/DII5-rows-values.json $D/dvic-DII5-report.json; ok "row count equals the dry run's would-be rows" "[ $? -eq 0 ]"
# apply the writes to the mock, then verify
node -e '
const fs=require("fs"),L=require("/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js"),[w,dir]=process.argv.slice(1);
const q=r=>r.map(s=>"\""+String(s).replace(/"/g,"\"\"")+"\"").join(",");
const rows=JSON.parse(fs.readFileSync(w+"/DII5-rows-values.json"));const head=fs.readFileSync(dir+"/Rows_DII5.csv","utf8").split("\n")[0];
fs.writeFileSync(dir+"/Rows_DII5.csv",[head].concat(rows.map(q)).join("\n")+"\n");
const st=JSON.parse(fs.readFileSync(w+"/DII5-status-values.json"))[0];fs.appendFileSync(dir+"/Status.csv",q(st)+"\n");' $DVIC_RUNS/2026-12-07/work $LRTS_TEST_DIR
o=$(node $P/dvic-post.js DII5 --verify); ok "verify passes after the writes" "[ $? -eq 0 ] && echo \"\$o\" | grep -q VERIFIED"
echo "$o"
# second check replaces the DII5 Status row (row 3), not a new one
o=$(LRTS_FAKE_NOW=2026-12-07T15:58:00Z node $P/dvic-post.js DII5); ok "next check replaces Status row 3" "echo \"\$o\" | grep -q 'cells \"A3:R3\"'"
# stale + wrong station + failure path
LRTS_FAKE_NOW=2026-12-07T16:30:00Z node $P/dvic-post.js DII5 >/dev/null; ok "capture 37 min old refused" "[ $? -eq 4 ]"
node $P/dvic-post.js DII4 --capture $DVIC_DOWNLOADS/dvic-DII5-capture.json >/dev/null; ok "DII5 capture refused for DII4" "[ $? -eq 4 ]"
o=$(node $P/dvic-post.js DII4 --fail "Cortex sign-in needed"); ok "--fail writes only a Status row (DII4 replaces row 2)" "[ \$(echo \"\$o\" | grep -c write_range) -eq 1 ] && echo \"\$o\" | grep -q 'cells \"A2:R2\"' && grep -q failed $DVIC_RUNS/2026-12-07/work/DII4-status-values.json"
node $P/dvic-post.js --cleanup >/dev/null; ok "cleanup removes captures + work" "[ -z \"\$(ls $DVIC_DOWNLOADS)\" ] && [ ! -d $DVIC_RUNS/2026-12-07/work ]"
echo "RESULT: $pass passed, $fail failed"; rm -rf $T; [ $fail -eq 0 ]
