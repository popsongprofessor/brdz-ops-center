
const d=JSON.parse(require('fs').readFileSync('/tmp/fleet-seen.json','utf8'));
const x=d.seen.filter(s=>/inspection-stats|\/capacity|station-parking|\/vehicles/.test(s.u));
x.forEach(s=>console.log(s.u.replace(/(key|token)=[^&]+/gi,'$1=<>').slice(0,300)));
const ins=x.find(s=>/inspection-stats/.test(s.u)).j;
const sa={'ee398185-5f7b-4242-b63b-7defc3651b01':'DII5','010acaed-66b1-44e8-983f-2165ee4604e3':'DII4'};
const types={}, per={}, vehPer={};
ins.inspectionsStatList.forEach(v=>v.inspectionStats.forEach(s=>{types[s.inspectionType]=(types[s.inspectionType]||0)+1; s.inspectionDetails.forEach(dt=>{const st=sa[dt.serviceAreaId]||'other'; per[st+' '+s.inspectionType]=(per[st+' '+s.inspectionType]||0)+1;});}));
console.log('types (vehicles)',JSON.stringify(types));console.log('per station',JSON.stringify(per));
const s0=ins.inspectionsStatList[0].inspectionStats[0];
console.log('stat keys', JSON.stringify(Object.keys(s0)), 'detail keys', JSON.stringify(Object.keys(s0.inspectionDetails[0])), JSON.stringify(ins.inspectionsStatList.map(v=>v.inspectionStats.map(s=>s.inspectionType).join('+')).reduce((a,k)=>(a[k]=(a[k]||0)+1,a),{})));
const veh=x.find(s=>/api\/vehicles/.test(s.u)).j.data.vehicles;
const c={};veh.forEach(v=>{const k=(sa[v.serviceAreaId]||'other')+' '+v.status+' '+v.operationalStatus;c[k]=(c[k]||0)+1});console.log('vehicles',JSON.stringify(c), JSON.stringify(Object.keys(veh[0])));
const cap=x.find(s=>/capacity/.test(s.u)); console.log(JSON.stringify(Object.keys(cap.j.data)));
