'use strict';
// Re-implements the Fleet dashboard "Today's completed DVIC & VSA" card from the page's own inspection-stats + vehicles responses.
// usage: node dashboard-formula.js <capture-or-seen.json>   (read-only; prints counts only)
const fs=require('fs'); const f=process.argv[2]; const j=JSON.parse(fs.readFileSync(f,'utf8'));
let ins, veh;
if (j.seen) { ins=j.seen.find(s=>/inspection-stats/.test(s.u)).j.inspectionsStatList; veh=j.seen.find(s=>/api\/vehicles/.test(s.u)).j.data.vehicles; }
else { ins=j.inspectionStats.inspectionsStatList; veh=Array.isArray(j.vehicles)?j.vehicles:j.vehicles.data.vehicles; }
const KL=e=>e&&e.details?new Set(e.details.map(x=>x.reporterId+'-'+x.serviceAreaId)).size:0;   // dashboard's own counter: distinct reporter+serviceArea pairs
const m={}; veh.forEach(v=>m[v.vin]=v); const out={ALL:{pre:0,post:0,remaining:0}};
ins.forEach(v=>{ const x=m[v.vehicleIdentifier]; const st=x&&x.serviceStation?x.serviceStation.stationCode:'?'; const t={}; v.inspectionStats.forEach(s=>t[s.inspectionType]={details:s.inspectionDetails});
  const a=KL(t.PRE_TRIP_DVIC), b=KL(t.POST_TRIP_DVIC), r=a>b?a-b:0;
  [out.ALL, out[st]=out[st]||{pre:0,post:0,remaining:0}].forEach(o=>{o.pre+=a;o.post+=b;o.remaining+=r;}); });
console.log(JSON.stringify(out));
