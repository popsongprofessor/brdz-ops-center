#!/usr/bin/env bash
# Regression test for the same-filename bug (Dec 12 2026): DII4 Cycle 0 TX and Cycle 1 CX wave sheets share one Slack
# filename, and edv-post.js used to map every Slack file id onto the newest DOWNLOAD (downloadsMatching()[0]).
# Uses copies of the real Dec 12 2026 and Dec 7 2026 wave sheets. No network, no sheet writes, no real Downloads.
set -u
P=/workspace/ops-center-build/edv-map/pipeline
DLD=/home/box/Downloads
CX12="$DLD/BRDZ Wave Sheets 12-12-26.xlsx"        # F0CRZV61CEN, 10:27 AM ET, Cycle 1 CX
TX12="$DLD/BRDZ Wave Sheets 12-12-26 (1).xlsx"    # F0CRU75S621, 7:43 AM ET, Cycle 0 TX
D7=/workspace/ops-center-build/dryrun/2026-12-07
pass=0; fail=0; ok(){ if eval "$2"; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1"; fail=$((fail+1)); fi; }

# setup <date> <routes json or empty>
setup() {
  T=$(mktemp -d); export EDV_RUNS=$T/runs EDV_DOWNLOADS=$T/dl EDV_PRE_SNAP_DIR=$T/pre LRTS_TEST_DIR=$T/sheet
  mkdir -p $EDV_DOWNLOADS $EDV_PRE_SNAP_DIR $LRTS_TEST_DIR $EDV_RUNS/$1
  printf 'date,builtAt,revision,json\n' > $LRTS_TEST_DIR/DII4.csv; cp $LRTS_TEST_DIR/DII4.csv $LRTS_TEST_DIR/DII5.csv
  R=$EDV_RUNS/$1
}
manifest12() {  # prep "now", both Dec 12 DII4 files listed
  cat > $R/edv-manifest.json <<EOF
{"date":"2026-12-12","prepAt":$(date +%s000),"routes":{"DII4":"pre-snapshot"},"charge":false,"files":[
{"station":"DII4","fileId":"F0CRU75S621","name":"BRDZ Wave Sheets 12-12-26.xlsx","postedAt":"2026-12-12T07:43:54-05:00"},
{"station":"DII4","fileId":"F0CRZV61CEN","name":"BRDZ Wave Sheets 12-12-26.xlsx","postedAt":"2026-12-12T10:27:17-05:00"}]}
EOF
  cp /workspace/ops-center-build/edv-map/runs/2026-12-12/edv-routes-DII4.json $R/edv-routes-DII4.json
}
check12() {  # $1 label
  o=$(node $P/edv-post.js DII4 --force --date 2026-12-12 2>&1); e=$?
  echo "$o" | grep -E "miles:|SUMMARY|NOT YET|REFUSED"
  ok "$1: exit 0" "[ $e -eq 0 ]"
  ok "$1: used the 10:27 AM CX file F0CRZV61CEN" "echo \"\$o\" | grep -q 'Slack F0CRZV61CEN'"
  ok "$1: 15 EDV routes, READY TO WRITE" "echo \"\$o\" | grep -q 'SUMMARY DII4: 15 EDV routes' && echo \"\$o\" | grep -q 'READY TO WRITE DII4'"
  ok "$1: snapshot has the 15 EDV routes, all CX" "node -e 'const s=require(\"$R/work/DII4-edv-snap.json\");const c=(s.routes||[]).map(r=>r.code);process.exit(c.length===15&&c.every(x=>/^CX/.test(x))?0:1)'"
  ok "$1: read_miles.py reads 25 CX rows from that work copy" "python3 $P/read_miles.py DII4 $R/work/F0CRZV61CEN.xlsx 2026-12-12 2>/dev/null | node -e 'let t=\"\";process.stdin.on(\"data\",d=>t+=d).on(\"end\",()=>{const j=JSON.parse(t);process.exit(j.ok&&j.rows.length===25&&j.rows.every(r=>/^CX/.test(r.code))?0:1)})'"
  ok "$1: work copy F0CRZV61CEN.xlsx is the CX workbook" "cmp -s $R/work/F0CRZV61CEN.xlsx \"$CX12\""
  ok "$1: work copy F0CRU75S621.xlsx is the TX workbook" "cmp -s $R/work/F0CRU75S621.xlsx \"$TX12\""
  rm -rf $T
}

setup 2026-12-12; manifest12
cp "$CX12" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-12-26.xlsx"; sleep 1.1
cp "$TX12" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-12-26 (1).xlsx"
check12 "Dec 12, CX downloaded first, TX last (the real order)"

setup 2026-12-12; manifest12
cp "$TX12" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-12-26.xlsx"; sleep 1.1
cp "$CX12" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-12-26 (1).xlsx"
check12 "Dec 12, TX downloaded first, CX last"

# Only the TX sheet downloaded (CX not posted/downloaded yet) must still be NOT YET
setup 2026-12-12; manifest12
cp "$TX12" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-12-26.xlsx"
o=$(node $P/edv-post.js DII4 --force --date 2026-12-12 2>&1); e=$?
ok "Dec 12, only the TX sheet downloaded = NOT YET (exit 7)" "[ $e -eq 7 ]"
rm -rf $T

# Manifest lists only the CX file id, but both same-named copies are downloaded and TX finished last
setup 2026-12-12; manifest12
node -e 'const f=process.argv[1],m=require(f);m.files=m.files.filter(x=>x.fileId==="F0CRZV61CEN");require("fs").writeFileSync(f,JSON.stringify(m))' $R/edv-manifest.json
cp "$CX12" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-12-26.xlsx"; sleep 1.1
cp "$TX12" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-12-26 (1).xlsx"
o=$(node $P/edv-post.js DII4 --force --date 2026-12-12 2>&1); e=$?
echo "$o" | grep -E "miles:|SUMMARY|NOT YET"
ok "Dec 12, manifest lists only F0CRZV61CEN, TX downloaded last: CX still used (exit 0, 15 EDV)" "[ $e -eq 0 ] && echo \"\$o\" | grep -q 'Slack F0CRZV61CEN' && echo \"\$o\" | grep -q 'SUMMARY DII4: 15 EDV routes'"
rm -rf $T

# Dec 7 dry-run pair, both orders, full build with charge
d7() {  # $1 label, $2 first download, $3 second download
  T=$(mktemp -d); export EDV_RUNS=$T/runs EDV_DOWNLOADS=$T/dl EDV_PRE_SNAP_DIR=$T/pre LRTS_TEST_DIR=$T/sheet LRTS_FAKE_NOW=2026-12-07T15:50:00Z
  mkdir -p $EDV_DOWNLOADS $EDV_PRE_SNAP_DIR $LRTS_TEST_DIR
  printf 'date,builtAt,revision,json\n' > $LRTS_TEST_DIR/DII4.csv
  node $P/edv-prep.js --no-serve --date 2026-12-07 --file "DII4=F0TXCYCLE0|BRDZ Wave Sheets 12-07-26.xlsx|2026-12-07T09:18:00-05:00" --file "DII4=F0CQB0DCF3N|BRDZ Wave Sheets 12-07-26.xlsx|2026-12-07T09:53:00-05:00" >/dev/null 2>&1
  R=$EDV_RUNS/2026-12-07
  cp "$2" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-07-26.xlsx"; sleep 1.1
  cp "$3" "$EDV_DOWNLOADS/BRDZ Wave Sheets 12-07-26 (1).xlsx"
  cp $D7/edv-routes-DII4.json $EDV_DOWNLOADS/; cp $D7/cortex-vehicles.json $EDV_DOWNLOADS/edv-cortex-vehicles.json; cp $D7/fleetos.json $EDV_DOWNLOADS/edv-fleetos-1.json
  mkdir -p $R/work; cp $D7/edv/signout-DII4.json $R/work/DII4-signout-TODAY.json
  o=$(node $P/edv-post.js DII4 2>&1); e=$?
  echo "$o" | grep -E "miles:|SUMMARY"
  ok "$1: exit 0, CX file F0CQB0DCF3N, 15 EDV routes, charge ok" "[ $e -eq 0 ] && echo \"\$o\" | grep -q 'Slack F0CQB0DCF3N' && echo \"\$o\" | grep -q 'SUMMARY DII4: 15 EDV routes' && echo \"\$o\" | grep -q 'charge ok'"
  rm -rf $T; unset LRTS_FAKE_NOW
}
d7 "Dec 7, TX downloaded first, CX last" "$D7/edv/BRDZ Wave Sheets 12-07-26.xlsx" "$D7/edv/BRDZ_Wave_Sheets_12-07-26_CX_F0CQB0DCF3N.xlsx"
d7 "Dec 7, CX downloaded first, TX last" "$D7/edv/BRDZ_Wave_Sheets_12-07-26_CX_F0CQB0DCF3N.xlsx" "$D7/edv/BRDZ Wave Sheets 12-07-26.xlsx"

echo "RESULT: $pass passed, $fail failed"; [ $fail -eq 0 ]
