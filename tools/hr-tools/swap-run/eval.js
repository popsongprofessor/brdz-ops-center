
const fs=require('fs');const R=require('/workspace/brdz-hr-tools/robot/swap-rules.js');
const chunks=JSON.parse(fs.readFileSync('/workspace/brdz-hr-tools/swap-run/roster-DII5.json'));
const byId={},names={};
chunks.forEach(c=>c.data.forEach(d=>{const id=d.driverPersonId;names[id]=d.driverName;byId[id]=byId[id]||{res:{},sh:{}};Object.assign(byId[id].res,d.reservationsMap||{});Object.assign(byId[id].sh,d.shiftAssignmentsMap||{});}));
const find=re=>Object.keys(names).filter(i=>re.test(names[i]));
const out={};
for(const [k,re] of [['Stacey',/Long/i],['Sergio',/Jarvis/i],['Jody',/Timmins/i],['AB',/Mandujano/i]]) out[k]=find(re).map(i=>names[i]);
console.error(JSON.stringify(out));
function sched(re){const ids=find(re);if(ids.length!=1)throw new Error('ambig '+re+ids.length);const b=byId[ids[0]];const s={};const dates=new Set([...Object.keys(b.res),...Object.keys(b.sh)]);dates.forEach(d=>{s[d]=R.dayFromRoster(b.res[d],(b.sh[d]||[]).map(x=>Object.assign({},x,{shiftPosition:x.shiftName})));});return [names[ids[0]],s];}
const people={Stacey:/^Stacey Marie Long$/,Sergio:/Sergio\s+Sergio Jarvis/,Jody:/Jody Allen Jr Timmins/,AB:/Abram\s+Manuel Mandujano/};
const sch={};const nm={Stacey:'Stacey Long',Sergio:'Sergio Jarvis',Jody:'Jody Timmins',AB:'AB Mandujano'};
for(const k in people){const [n,s]=sched(people[k]);sch[nm[k]]=s;}
const items=[
{station:'DII5',type:'Trade',giver:'Stacey Long',receiver:'Sergio Jarvis',swapDate:'2026-12-11',tradeDate:'2026-12-10',req:'Stacey Long: Anyone want to switch my Friday the 11th for their Thursday the 10th? / Sergio Jarvis: Yes, I can',link:'https://discord.com/channels/1338554115969781834/1338554116175167594/1578575504045248675',rq:'2026-12-04T19:55:00',ac:'2026-12-04T20:01:00'},
{station:'DII5',type:'Trade',giver:'Jody Timmins',receiver:'AB Mandujano',swapDate:'2026-12-09',tradeDate:'2026-12-11',req:"Jody Timmins: Can someone take my tomorrow and I take your Friday or Saturday? / AB Mandujano: I can do if you take my friday",link:'https://discord.com/channels/1338554115969781834/1338554116175167594/1579857916767502458',rq:'2026-12-08T08:51:00',ac:'2026-12-08T08:54:00'}];
const res=items.map(it=>{const r=R.evaluateSwap(it,sch);const g=sch[it.giver][it.swapDate];
 const rec=r.recommendation+(r.manual?' (needs manual work-block change)':'');
 return {'Item ID':R.swapId(it.station,it),Station:it.station,Type:it.type,'Swap Date':it.swapDate,'Trade Date':it.tradeDate,Giver:it.giver,Receiver:it.receiver,Shift:g&&g.shift?(g.shift.name+' '+g.shift.start+' '+g.shift.hours+'h'):'',Request:it.req,'Discord Link':it.link,'Requested At':it.rq,'Accepted At':it.ac,checks:r.checks,'Hard Stop':r.hardStop,Recommendation:rec,Reasons:r.reasons.join('; ')};});
fs.writeFileSync('/workspace/brdz-hr-tools/swap-run/items.json',JSON.stringify(res));
console.log(res.map(x=>x['Item ID']+' | '+x.Recommendation+' | '+x.Shift+' | '+x.Reasons).join('\n'));
