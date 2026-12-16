#!/usr/bin/env bash
# Local test of the on-road run kit with MOCK captures (no Cortex, no sheet writes). usage: test/onroad-mock/run-kit-test.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; T=/workspace/lrts-diag/kit-test; rm -rf $T/dl $T/sheets; mkdir -p $T/dl $T/sheets
rm -rf $T/runs; mkdir -p $T/runs
export LRTS_DOWNLOADS=$T/dl LRTS_TEST_DIR=$T/sheets LRTS_PORT_START=18800 LRTS_RUNS=$T/runs   # isolated: never touches the real runs/ folder
fail=0; ok(){ echo "PASS - $1"; }; no(){ echo "FAIL - $1"; fail=1; }
REAL_BEFORE=$(cd "$ROOT/runs" 2>/dev/null && find . -type f -exec md5sum {} + 2>/dev/null | sort | md5sum; ls "$ROOT/runs" 2>/dev/null | md5sum)
trap 'pkill -f "http.server 1880[0-9] --bind 127.0.0.1" 2>/dev/null' EXIT
chk(){ if eval "$2"; then ok "$1"; else no "$1"; fi; }
SHEETID=1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg
# (Dec 11 2026: Rold1 50 min old, past the new 45-min request expiry)
# fixtures: current real Snapshots (pre rows + tonight's live rows), Requests, RequestStatus header only
curl -sL "https://docs.google.com/spreadsheets/d/$SHEETID/gviz/tq?tqx=out:csv&headers=1&sheet=Snapshots" -o $T/sheets/Snapshots.full.csv
head -3 <(python3 - <<'PY'
import csv,sys
rows=list(csv.reader(open('/workspace/lrts-diag/kit-test/sheets/Snapshots.full.csv')))
w=csv.writer(sys.stdout); [w.writerow(r) for r in rows]
PY
) >/dev/null
python3 - <<'PY'
import csv
T='/workspace/lrts-diag/kit-test/sheets/'
rows=list(csv.reader(open(T+'Snapshots.full.csv')))
pre=[r for i,r in enumerate(rows) if i==0 or r[2]=='pre']
for name,data in (('Snapshots.pre-only.csv',pre),('Snapshots.csv',rows)):
    w=csv.writer(open(T+name,'w',newline='')); [w.writerow(r) for r in data]
open(T+'RequestStatus.csv','w').write('request_id,type,station,date,status,status_at_iso,detail\n')
import time
import datetime
fake=int(datetime.datetime.fromisoformat('2026-12-07T21:45:00-05:00').timestamp()*1000)
def row(i,ep,st='DII5',mode='live'): return ['12/7/2026 21:00:00',i,'refresh',st,'','','',mode,'',str(ep)]
w=csv.writer(open(T+'Requests.csv','w',newline=''))
w.writerow(['Timestamp','request_id','type','station','route_code','status','rescuer','mode','requested_by','client_epoch'])
w.writerow(row('Rold1',fake-50*60000)); w.writerow(row('Rbefore1',fake-6*60000)); w.writerow(row('Rafter1',fake+30000)); w.writerow(row('Rpre1',fake-5*60000,'DII5','pre')); w.writerow(row('Rother4',fake-6*60000,'DII4'))
PY
export LRTS_FAKE_NOW=2026-12-07T21:45:00-05:00
# fixture sheet = real Snapshots; make any published live row older than the mock captures (9:43:30 / 9:42:30 PM ET) so the "not newer" refusal only fires in its own test
python3 - <<'PY'
import csv
T='/workspace/lrts-diag/kit-test/sheets/'
rows=list(csv.reader(open(T+'Snapshots.csv')))
for r in rows:
    if len(r)>3 and r[2]=='live' and r[3] > '2026-12-08T02:30:00': r[3]='2026-12-08T02:25:00.000Z'
csv.writer(open(T+'Snapshots.csv','w',newline='')).writerows(rows)
PY
echo "--- mock captures"; node $HERE/make-mock.js $T/dl DII5 $LRTS_FAKE_NOW 1.12 90; node $HERE/make-mock.js $T/dl DII4 $LRTS_FAKE_NOW 1.02 150
cp $T/dl/lrts-DII5-live.json $T/dl.DII5.keep; cp $T/dl/lrts-DII4-live.json $T/dl.DII4.keep
echo "--- prep (leftover captures are deleted, so re-copy them after)"
OUT=$("$ROOT/pipeline/onroad-prep.sh" 2>&1); RC=$?; echo "$OUT" | sed 's/^/   /'
chk "prep exit 0 and READY" '[[ $RC -eq 0 ]] && echo "$OUT" | grep -q "RESULT: READY"'
chk "prep removed leftover captures from Downloads" '[[ ! -e $T/dl/lrts-DII5-live.json ]]'
chk "both stations in window at 9:45 PM ET (DII5 ET, DII4 8:45 PM CT)" 'echo "$OUT" | grep -q "stations     : DII5, DII4"'
PORT=$(echo "$OUT" | sed -n 's#.*127.0.0.1:\([0-9]*\)/lrts.*#\1#p' | head -1)
chk "server serves capture script on 127.0.0.1:$PORT" '[[ "$(curl -s -o /dev/null -w %{http_code} http://127.0.0.1:$PORT/lrts-onroad-capture.js)" == 200 ]]'
chk "serve folder holds only the script" '[[ "$(ls $LRTS_RUNS/serve)" == "lrts-onroad-capture.js" ]]'
BRIEF=$(echo "$OUT" | sed -n 's/^brief *: //p'); chk "brief has today + both station URLs" 'grep -q "selectedDay=2026-12-07&serviceAreaId=ee398185" "$BRIEF" && grep -q "selectedDay=2026-12-07&serviceAreaId=010acaed" "$BRIEF" && ! grep -q "{{" "$BRIEF"'
echo "--- second prep must skip (lock; LRTS_LOCK_WAIT_MIN=0 = no waiting, as before Dec 8)"; LRTS_LOCK_WAIT_MIN=0 "$ROOT/pipeline/onroad-prep.sh" >$T/prep2.out 2>&1; RC2=$?; chk "second prep exits 10 (skip)" '[[ $RC2 -eq 10 ]]'
cp $T/dl.DII5.keep $T/dl/lrts-DII5-live.json; cp $T/dl.DII4.keep $T/dl/lrts-DII4-live.json
for ST in DII5 DII4; do
  echo "--- post $ST (existing live row in sheet -> overwrite)"; P=$("$ROOT/pipeline/onroad-post.sh" $ST 2>&1); RC=$?; echo "$P" | grep -E "SUMMARY|RESULT|target|REFUSED|housekeeping|write_range" | sed 's/^/   /'
  chk "$ST post exit 0 / ready" '[[ $RC -eq 0 ]] && echo "$P" | grep -q "READY TO WRITE"'
  chk "$ST targets the existing live row (not a pre row)" 'echo "$P" | grep -q "overwrite existing"'
  chk "$ST summary shows mode live, date 2026-12-07, status ok, paceRoutes > 0" 'echo "$P" | grep -q "mode live, date 2026-12-07, status ok" && ! echo "$P" | grep -q "paceRoutes 0,"'
  VAL=$(echo "$P" | sed -n 's/^values file  : //p'); chk "$ST values file is one 14-cell row" '[[ "$(node -e "const v=require(process.argv[1]);console.log(v.length+\",\"+v[0].length)" "$VAL")" == "1,14" ]]'
  chk "$ST pulledAt is the capture time (9:43:30 PM ET), not the build time" 'node -e "const v=require(process.argv[1])[0];const s=JSON.parse(v.slice(6,6+v[5]).join(\"\"));const t=new Date(s.pulledAt).toISOString();console.log(t);process.exit(Math.abs(s.pulledAt-(Date.parse(process.env.LRTS_FAKE_NOW)-($([[ $ST == DII5 ]] && echo 90 || echo 150))*1000))<2000?0:1)" "$VAL" >/dev/null'
done
echo "--- post with only pre rows (new row appended)"; cp $T/sheets/Snapshots.csv $T/sheets/Snapshots.keep.csv; cp $T/sheets/Snapshots.pre-only.csv $T/sheets/Snapshots.csv
P=$("$ROOT/pipeline/onroad-post.sh" DII5 2>&1); echo "$P" | grep -E "target" | sed 's/^/   /'; chk "DII5 appends as row 4 when no live row exists" 'echo "$P" | grep -q "target row   : 4 (new row"'
echo "--- refusals"; node -e '
const fs=require("fs"),f=process.argv[1];const c=JSON.parse(fs.readFileSync(f));const k=Object.keys(c.details);k.slice(0,Math.ceil(k.length*0.3)).forEach(x=>delete c.details[x]);fs.writeFileSync(f,JSON.stringify(c))' $T/dl/lrts-DII5-live.json
P=$("$ROOT/pipeline/onroad-post.sh" DII5 2>&1); RC=$?; chk "30% of stop details missing -> refused (exit 4)" '[[ $RC -eq 4 ]] && echo "$P" | grep -q "REFUSED"'
node $HERE/make-mock.js $T/dl DII5 2026-12-07T20:00:00-05:00 1.12 90 >/dev/null
P=$("$ROOT/pipeline/onroad-post.sh" DII5 2>&1); RC=$?; chk "capture 1h45m old -> refused" '[[ $RC -eq 4 ]] && echo "$P" | grep -q "min old"'
rm -f $T/dl/lrts-DII5-live.json; P=$("$ROOT/pipeline/onroad-post.sh" DII5 2>&1); RC=$?; chk "missing capture file -> refused" '[[ $RC -eq 4 ]]'
cp $T/sheets/Snapshots.keep.csv $T/sheets/Snapshots.csv
P=$("$ROOT/pipeline/onroad-post.sh" DII5 --fail "capture did not download" 2>&1); RC=$?; echo "$P" | grep -E "RESULT|target" | sed 's/^/   /'; chk "--fail annotates the existing live row (lastFailure), same row" '[[ $RC -eq 0 ]] && echo "$P" | grep -q "overwrite existing"'
echo "--- stale capture: capture time not newer than the published live row"
cp $T/sheets/Snapshots.csv $T/sheets/Snapshots.before-stale.csv
node $HERE/make-mock.js $T/dl DII5 $LRTS_FAKE_NOW 1.12 90 >/dev/null
python3 - <<'PY'
import csv, json, datetime
T='/workspace/lrts-diag/kit-test/sheets/'
c=json.load(open('/workspace/lrts-diag/kit-test/dl/lrts-DII5-live.json'))
cap=max(+d['capturedAt'] for d in c['details'].values())
rows=list(csv.reader(open(T+'Snapshots.csv')))
for r in rows:
    if r[0]=='DII5' and r[2]=='live': r[3]=datetime.datetime.fromtimestamp(cap/1000, datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
csv.writer(open(T+'Snapshots.csv','w',newline='')).writerows(rows)
PY
P=$("$ROOT/pipeline/onroad-post.sh" DII5 2>&1); RC=$?; echo "$P" | grep -E "REFUSED" | sed 's/^/   /'
chk "capture with the same pulledAt as the published live row -> refused (exit 4)" '[[ $RC -eq 4 ]] && echo "$P" | grep -q "not newer than the published"'
cp $T/sheets/Snapshots.before-stale.csv $T/sheets/Snapshots.csv
echo "--- capture script: run id stamped by prep"
SERVED=$LRTS_RUNS/serve/lrts-onroad-capture.js
chk "served capture script has this run's id stamped in" 'grep -q "const RUN_ID = .2026-12-07-[0-9]\{4\}." "$SERVED" && ! grep -q "__LRTS_RUN_ID__" "$SERVED"'
echo "--- verify: first against the sheet BEFORE the write (must fail), then after simulating the write_range"
"$ROOT/pipeline/onroad-post.sh" DII4 >/dev/null 2>&1 || node $HERE/make-mock.js $T/dl DII4 $LRTS_FAKE_NOW 1.02 150 >/dev/null; node $HERE/make-mock.js $T/dl DII4 $LRTS_FAKE_NOW 1.02 150 >/dev/null; "$ROOT/pipeline/onroad-post.sh" DII4 >/dev/null 2>&1
V=$("$ROOT/pipeline/onroad-verify.sh" DII4 2>&1); chk "verify refuses while the sheet still has the old live row" 'echo "$V" | grep -q "VERIFY FAILED"'
python3 - <<'PY'
import csv,json,os
T='/workspace/lrts-diag/kit-test/sheets/'
rows=list(csv.reader(open(T+'Snapshots.csv')))
v=json.load(open(os.environ['LRTS_RUNS']+'/2026-12-07/work/DII4-live-values.json'))[0]
rows[4]=[str(c) for c in v]
w=csv.writer(open(T+'Snapshots.csv','w',newline='')); [w.writerow(r) for r in rows]
PY
V=$("$ROOT/pipeline/onroad-verify.sh" DII4 2>&1); echo "$V" | sed 's/^/   /'
chk "verify DII4 after the write: page selects live, pre rows unchanged, pulledAt = capture time" 'echo "$V" | grep -q "VERIFIED DII4" '
echo "--- requests (DII5 capture end = 9:43:30 PM ET)"; echo "9:43:30" >/dev/null; node $HERE/make-mock.js $T/dl DII5 $LRTS_FAKE_NOW 1.12 90 >/dev/null; "$ROOT/pipeline/onroad-post.sh" DII5 >/dev/null 2>&1
R=$("$ROOT/pipeline/onroad-requests.sh" DII5 2>&1); echo "$R" | sed 's/^/   /'
chk "Rbefore1 marked done, Rold1 expired, Rafter1 left, Rpre1 and DII4's untouched" 'echo "$R" | grep -q "Rbefore1=done" && echo "$R" | grep -q "Rold1=expired" && echo "$R" | grep -q "Rafter1" && ! echo "$R" | grep -q "Rpre1=" && ! echo "$R" | grep -q "Rother4"'
chk "RequestStatus append goes to row 2 (header only so far)" 'echo "$R" | grep -q "cells \"A2\""'
echo "--- discord extras hook (never breaks the run)"; mkdir -p $T/effbad/scripts; echo 'process.stdout.write("boom\n"); process.exit(3)' > $T/effbad/scripts/discord-tasks.js
X1=$(EFF_ROOT=$T/effbad "$ROOT/pipeline/onroad-extras.sh" 2>&1); XR1=$?; X2=$(EFF_ROOT=$T/none "$ROOT/pipeline/onroad-extras.sh" 2>&1); XR2=$?
chk "extras hook exits 0 when the tool fails or is missing, and leaves the run lock for cleanup" '[[ $XR1 -eq 0 && $XR2 -eq 0 ]] && echo "$X1" | grep -q "EXTRAS ERROR" && echo "$X2" | grep -q "not installed" && [[ -e $LRTS_RUNS/LOCK.json ]]'
echo "--- cleanup"; CL=$("$ROOT/pipeline/onroad-cleanup.sh" 2>&1); echo "$CL" | sed 's/^/   /'
chk "server stopped" '[[ "$(curl -s -o /dev/null -w %{http_code} http://127.0.0.1:$PORT/lrts-onroad-capture.js)" != 200 ]]'
chk "lock released, captures + work files gone" '[[ ! -e $LRTS_RUNS/LOCK.json && -z "$(ls $T/dl 2>/dev/null)" && ! -d $LRTS_RUNS/2026-12-07/work ]]'
echo "--- outside window"; export LRTS_FAKE_NOW=2026-12-07T23:30:00-05:00; "$ROOT/pipeline/onroad-prep.sh" >$T/prep3.out 2>&1; RC3=$?; chk "11:30 PM ET: DII5 closed, DII4 (10:30 PM CT) still in window -> ready" '[[ $RC3 -eq 0 ]] && grep -q "stations     : DII4" $T/prep3.out'; "$ROOT/pipeline/onroad-cleanup.sh" >/dev/null 2>&1
export LRTS_FAKE_NOW=2026-12-08T00:30:00-05:00; "$ROOT/pipeline/onroad-prep.sh" >$T/prep4.out 2>&1; RC4=$?; chk "12:30 AM ET: nothing to do (exit 2), no server" '[[ $RC4 -eq 2 ]] && [[ ! -e $LRTS_RUNS/LOCK.json ]]'
export LRTS_FAKE_NOW=2026-11-26T15:00:00-05:00; "$ROOT/pipeline/onroad-prep.sh" >$T/prep5.out 2>&1; RC5=$?; chk "Thanksgiving: no-route day -> nothing to do" '[[ $RC5 -eq 2 ]] && grep -q "NO-ROUTE" $T/prep5.out'
"$ROOT/pipeline/onroad-cleanup.sh" --all >/dev/null 2>&1
REAL_AFTER=$(cd "$ROOT/runs" 2>/dev/null && find . -type f -exec md5sum {} + 2>/dev/null | sort | md5sum; ls "$ROOT/runs" 2>/dev/null | md5sum)
if [[ -e "$ROOT/runs/LOCK.json" ]]; then echo "SKIP - real run in progress, not comparing real runs/"; else chk "the test did not touch the real runs/ folder" '[[ "$REAL_BEFORE" == "$REAL_AFTER" ]]'; fi
[[ $fail -eq 0 ]] && echo "ALL KIT TESTS PASSED" || echo "SOME KIT TESTS FAILED"; exit $fail
