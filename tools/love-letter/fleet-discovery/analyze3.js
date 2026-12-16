
const d=JSON.parse(require('fs').readFileSync('/tmp/fleet-seen.json','utf8'));
const ins=d.seen.find(s=>/inspection-stats/.test(s.u)).j.inspectionsStatList;
const veh=d.seen.find(s=>/api\/vehicles/.test(s.u)).j.data.vehicles;
const byVin={};veh.forEach(v=>{byVin[v.vin]=v;});
const idKeys=['vin','assetId','dspVehicleId','registrationNo'];
const sample=ins[0].vehicleIdentifier; console.log('id looks like', sample.length, idKeys.filter(k=>veh.some(v=>v[k]===sample)));
const key=idKeys.find(k=>veh.some(v=>v[k]===sample))||'vin'; const m={};veh.forEach(v=>m[v[key]]=v);
let inList=0,notIn=0; const c={}; 
ins.forEach(v=>{const x=m[v.vehicleIdentifier]; if(!x){notIn++;} else inList++; const grp=x?x.operationalStatus:'NOT_IN_ACTIVE_LIST'; v.inspectionStats.forEach(s=>{const k=grp+' '+s.inspectionType;c[k+' vehicles']=(c[k+' vehicles']||0)+1;c[k+' sumTotal']=(c[k+' sumTotal']||0)+s.totalInspectionsDone;});});
console.log({inList,notIn}); console.log(JSON.stringify(c,null,0));
