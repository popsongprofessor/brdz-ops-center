
const d=JSON.parse(require('fs').readFileSync('/tmp/fleet-seen.json','utf8'));
const ins=d.seen.find(s=>/inspection-stats/.test(s.u)).j;
const sa={'ee398185-5f7b-4242-b63b-7defc3651b01':'DII5','010acaed-66b1-44e8-983f-2165ee4604e3':'DII4'};
const sum={}, dets={}, vehIn={};
ins.inspectionsStatList.forEach(v=>v.inspectionStats.forEach(s=>{sum[s.inspectionType]=(sum[s.inspectionType]||0)+s.totalInspectionsDone; dets[s.inspectionType]=(dets[s.inspectionType]||0)+s.inspectionDetails.length;
 const sts=new Set(s.inspectionDetails.map(x=>sa[x.serviceAreaId]||'other')); const k=[...sts].sort().join('&'); const kk=s.inspectionType+' '+k; vehIn[kk]=(vehIn[kk]||0)+1;}));
console.log('sum totalInspectionsDone',JSON.stringify(sum)); console.log('detail rows',JSON.stringify(dets)); console.log('vehicles by type & station set',JSON.stringify(vehIn));
// vehicles with pre but no post
let preNoPost=0, postNoPre=0;ins.inspectionsStatList.forEach(v=>{const t=v.inspectionStats.map(s=>s.inspectionType);const p=t.includes('PRE_TRIP_DVIC'),q=t.includes('POST_TRIP_DVIC');if(p&&!q)preNoPost++;if(q&&!p)postNoPre++;});console.log({preNoPost,postNoPre,listLen:ins.inspectionsStatList.length});
console.log(JSON.stringify(Object.keys(d)), d.text.length);
const i=d.text.indexOf('Add Vehicles'); console.log(JSON.stringify(d.text.slice(i-60,i+120)));
