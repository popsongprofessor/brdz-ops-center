#!/usr/bin/env bash
# EDV prep/post pipeline test with the Dec 7 dry-run data. No network, no sheet writes, no server, no real Downloads.
set -u
D=/workspace/ops-center-build/dryrun/2026-12-07
P=/workspace/ops-center-build/edv-map/pipeline
T=$(mktemp -d); export EDV_RUNS=$T/runs EDV_DOWNLOADS=$T/dl EDV_PRE_SNAP_DIR=$T/pre LRTS_TEST_DIR=$T/sheet
mkdir -p $EDV_DOWNLOADS $EDV_PRE_SNAP_DIR $LRTS_TEST_DIR
pass=0; fail=0; ok(){ if eval "$2"; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1"; fail=$((fail+1)); fi; }
printf 'date,builtAt,revision,json\n' > $LRTS_TEST_DIR/DII4.csv; cp $LRTS_TEST_DIR/DII4.csv $LRTS_TEST_DIR/DII5.csv
export LRTS_FAKE_NOW=2026-12-07T15:50:00Z
# prep: DII4 file pair (Cycle 0 TX first, Cycle 1 CX later), DII5 sendout; DII5 gets a pre snapshot, DII4 must capture
cp $D/DII5-pre-snap.json $EDV_PRE_SNAP_DIR/snap-DII5-2026-12-07-pre.json
out=$(node $P/edv-prep.js --no-serve --file "DII5=F0CPR7424EB|BRDZ_Sendout_2026-12-07.xlsx|2026-12-07T08:54:07-05:00" --file "DII4=F0TXCYCLE0|BRDZ Wave Sheets 12-07-26.xlsx|2026-12-07T09:18:00-05:00" --file "DII4=F0CQB0DCF3N|BRDZ Wave Sheets 12-07-26.xlsx|2026-12-07T09:53:00-05:00" 2>&1); echo "$out" | head -3
R=$EDV_RUNS/2026-12-07
ok "prep writes brief + manifest" "[ -f $R/EDV-BRIEF.md ] && [ -f $R/edv-manifest.json ]"
ok "prep did not start a server" "echo \"\$out\" | grep -q 'NOT started'"
ok "DII5 routes from pre snapshot" "grep -q '\"DII5\": \"pre-snapshot\"' $R/edv-manifest.json && [ -f $R/edv-routes-DII5.json ]"
ok "DII4 routes need capture + script served" "grep -q '\"DII4\": \"capture\"' $R/edv-manifest.json && [ -f $R/serve/edv-routes-DII4.js ] && [ ! -f $R/serve/edv-routes-DII5.js ]"
ok "wrapped scripts parse as JS" "node --check $R/serve/edv-routes-DII4.js && node --check $R/serve/edv-vehicles.js && node --check $R/serve/edv-fleetos.js"
ok "brief names both file ids and vault login, under 25 min" "grep -q F0CPR7424EB $R/EDV-BRIEF.md && grep -q F0CQB0DCF3N $R/EDV-BRIEF.md && grep -q 8168076 $R/EDV-BRIEF.md && grep -q '25 minutes' $R/EDV-BRIEF.md"
ok "brief has no 2026-12-08 / hard-coded other date" "! grep -q 2026-12-08 $R/EDV-BRIEF.md"
# post DII4 before files arrive -> refused
node $P/edv-post.js DII4 >/dev/null 2>&1; ok "post refuses with no download (exit 4)" "[ $? -eq 4 ]"
# simulate the browser downloads (two same-named DII4 sheets: Cycle 0 TX older, Cycle 1 CX newer = ' (1)')
cp "$D/edv/BRDZ Wave Sheets 12-07-26.xlsx" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-07-26.xlsx"
cp "$D/edv/BRDZ_Wave_Sheets_12-07-26_CX_F0CQB0DCF3N.xlsx" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-07-26 (1).xlsx"
cp "$D/edv/BRDZ_Sendout_2026-12-07.xlsx" "$EDV_DOWNLOADS/"
cp $D/edv-routes-DII4.json $EDV_DOWNLOADS/edv-routes-DII4.json
cp $D/cortex-vehicles.json $EDV_DOWNLOADS/edv-cortex-vehicles.json
cp $D/fleetos.json $EDV_DOWNLOADS/edv-fleetos-1.json
node $P/edv-post.js DII4 >/dev/null 2>&1; ok "post asks for sign-out (exit 3)" "[ $? -eq 3 ]"
cp $D/edv/signout-DII4.json $R/work/DII4-signout-TODAY.json; cp $D/edv/signout-DII5.json $R/work/DII5-signout-TODAY.json
o4=$(node $P/edv-post.js DII4 2>&1); e4=$?; echo "$o4" | grep -E "miles:|SUMMARY|target"
ok "DII4 post ready (exit 0)" "[ $e4 -eq 0 ]"
ok "DII4 used the CX file, not Cycle 0" "echo \"\$o4\" | grep -q 'Slack F0CQB0DCF3N'"
ok "DII4 matches Dec 7 dry run (15 EDV routes, charge ok)" "echo \"\$o4\" | grep -q 'SUMMARY DII4: 15 EDV routes' && echo \"\$o4\" | grep -q 'charge ok'"
node -e 'const a=require(process.argv[1]+"/work/DII4-edv-snap.json"),b0=require(process.argv[2]),b=b0.snapshot||b0;const pick=s=>JSON.stringify([s.stats,s.mismatches,s.charge.counts,s.recommend.covered,s.recommend.uncovered]);process.exit(pick(a)===pick(b)?0:1)' $R $D/edv/snapshot-DII4.json; ok "DII4 stats/charge/recommend equal the Dec 7 dry-run snapshot" "[ $? -eq 0 ]"
ok "values file is one row of 4 cells" "node -e 'const v=require(\"$R/work/DII4-edv-values.json\");process.exit(v.length===1&&v[0].length===4&&v[0][2]===1?0:1)'"
o5=$(node $P/edv-post.js DII5 2>&1); e5=$?; echo "$o5" | grep -E "miles:|SUMMARY"
ok "DII5 post ready from pre-snapshot routes" "[ $e5 -eq 0 ]"
node -e 'const a=require(process.argv[1]+"/work/DII5-edv-snap.json"),b0=require(process.argv[2]),b=b0.snapshot||b0;process.exit(a.stats.n===b.stats.n&&a.stats.hi===b.stats.hi?0:1)' $R $D/edv/snapshot-DII5.json; ok "DII5 route stats equal Dec 7 dry run" "[ $? -eq 0 ]"
# simulate the write, then verify / already-published / revision
node -e 'const v=require(process.argv[1]+"/work/DII4-edv-values.json")[0];const q=s=>"\""+String(s).replace(/"/g,"\"\"")+"\"";require("fs").appendFileSync(process.argv[2],v.map(q).join(",")+"\n")' $R $LRTS_TEST_DIR/DII4.csv
node $P/edv-post.js DII4 --verify | tail -1; ok "verify passes after write" "[ ${PIPESTATUS[0]} -eq 0 ]"
node $P/edv-post.js DII4 >/dev/null 2>&1; ok "same file again = ALREADY PUBLISHED (exit 6)" "[ $? -eq 6 ]"
# Refresh map (page fail-safe button, mode=full): --force on the SAME miles file rebuilds without bumping the revision ("Update N" is for a revised Amazon file)
o=$(node $P/edv-post.js DII4 --force 2>&1); ok "full refresh: --force same file rebuilds (exit 0)" "echo \"\$o\" | grep -q 'READY TO WRITE DII4 revision 1'"
ok "full refresh keeps revision 1 and overwrites today's row" "echo \"\$o\" | grep -q 'overwrite today' && node -e 'const v=require(\"$R/work/DII4-edv-values.json\");process.exit(v[0][2]===1?0:1)'"
# TX-only file alone -> NOT YET
mkdir -p $T/tx; cp "$D/edv/BRDZ Wave Sheets 12-07-26.xlsx" $T/tx/a.xlsx
node $P/edv-post.js DII4 --force --miles $T/tx/a.xlsx >/dev/null 2>&1; ok "TX-only wave sheet = NOT YET (exit 7)" "[ $? -eq 7 ]"
# no FleetOS -> charge unavailable but still builds
rm $EDV_DOWNLOADS/edv-fleetos-1.json; o=$(node $P/edv-post.js DII5 --force 2>&1); ok "no FleetOS file = charge unavailable, map still builds" "echo \"\$o\" | grep -q 'charge unavailable' && echo \"\$o\" | grep -q 'READY TO WRITE'"
node $P/edv-post.js --cleanup >/dev/null; ok "cleanup removes downloads + work" "[ -z \"\$(ls $EDV_DOWNLOADS)\" ] && [ ! -d $R/work ]"
echo "RESULT: $pass passed, $fail failed"; rm -rf $T; [ $fail -eq 0 ]
