
const d=JSON.parse(require('fs').readFileSync('/tmp/fleet-seen.json','utf8'));
const ins=d.seen.find(s=>/inspection-stats/.test(s.u)).j.inspectionsStatList;
const veh=d.seen.find(s=>/api\/vehicles/.test(s.u)).j.data.vehicles;
const m={};veh.forEach(v=>m[v.vin]=v);
const ss=veh[0].serviceStation; console.log('serviceStation type', typeof ss, ss&&typeof ss==='object'?Object.keys(ss):String(ss).slice(0,12));
const stOf=v=>{const s=v.serviceStation; return typeof s==='object'&&s?(s.stationCode||s.serviceAreaName||'?'):String(s)};
const dist={};veh.forEach(v=>{const k=stOf(v)+' '+v.operationalStatus;dist[k]=(dist[k]||0)+1});console.log('vehicles by serviceStation/opStatus',JSON.stringify(dist));
const KL=e=>{if(!e||!e.details)return 0;return new Set(e.details.map(x=>x.reporterId+'-'+x.serviceAreaId)).size};
const tot={all:{pre:0,post:0,miss:0}}, byVeh={}, byDet={};
const sa={'ee398185-5f7b-4242-b63b-7defc3651b01':'DII5','010acaed-66b1-44e8-983f-2165ee4604e3':'DII4'};
ins.forEach(v=>{const x=m[v.vehicleIdentifier]; const st=stOf(x); const t={};v.inspectionStats.forEach(s=>t[s.inspectionType]={details:s.inspectionDetails});
 const a=KL(t.PRE_TRIP_DVIC), b=KL(t.POST_TRIP_DVIC);
 tot.all.pre+=a;tot.all.post+=b;tot.all.miss+=a>b?a-b:0;
 byVeh[st]=byVeh[st]||{pre:0,post:0,miss:0,vans:0}; byVeh[st].pre+=a;byVeh[st].post+=b;byVeh[st].miss+=a>b?a-b:0;byVeh[st].vans++;
});
console.log('ALL (dashboard formula XJ)',JSON.stringify(tot.all)); console.log('by vehicle.serviceStation',JSON.stringify(byVeh));
