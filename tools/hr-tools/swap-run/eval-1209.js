
const fs=require('fs');const R=require('/workspace/brdz-hr-tools/robot/swap-rules.js');
const d='/workspace/brdz-hr-tools/swap-run/';
const byId={},names={};
for(const f of ['1122','1129','1206','1213','1220']){const c=JSON.parse(fs.readFileSync(d+'c9_'+f+'.json'));c.data.forEach(x=>{const id=x.driverPersonId;names[id]=x.driverName;byId[id]=byId[id]||{res:{},sh:{}};Object.assign(byId[id].res,x.reservationsMap||{});Object.assign(byId[id].sh,x.shiftAssignmentsMap||{});});}
const find=re=>Object.keys(names).filter(i=>re.test(names[i]));
console.error(find(/Fisher/i).map(i=>names[i]), find(/Manda/i).map(i=>names[i]));
function sched(re){const ids=find(re);if(ids.length!=1)throw new Error('ambig '+re+ids.length);const b=byId[ids[0]];const s={};new Set([...Object.keys(b.res),...Object.keys(b.sh)]).forEach(x=>{s[x]=R.dayFromRoster(b.res[x],(b.sh[x]||[]).map(y=>Object.assign({},y,{shiftPosition:y.shiftName})));});return s;}
const sch={'Joe Fisher':sched(/Fisher/i),'Marcus Manda':sched(/Manda/i)};
const it={station:'DII5',type:'Trade',giver:'Joe Fisher',receiver:'Marcus Manda',swapDate:'2026-12-10',tradeDate:'2026-12-12',announcement:null};
const r=R.evaluateSwap(it,sch);const g=sch[it.giver][it.swapDate];
const row={'Item ID':R.swapId('DII5',it),Station:'DII5',Type:'Trade','Swap Date':'2026-12-10','Trade Date':'2026-12-12',Giver:'Joe Fisher',Receiver:'Marcus Manda',Shift:g&&g.shift?(g.shift.name+' '+g.shift.start+' '+g.shift.hours+'h'):'',Request:"Joe Fisher: @Marcus Manda take my Thursday I'll take your Saturday? / Marcus Manda: works perfectly",'Discord Link':'https://discord.com/channels/1338554115969781834/1338554116175167594/1580302392791011439',checks:r.checks,'Hard Stop':r.hardStop,Recommendation:r.recommendation+(r.manual?' (needs manual work-block change)':''),Reasons:r.reasons.join('; '),'Requested At':'2026-12-09T13:37:00','Accepted At':'2026-12-09T14:17:00'};
fs.writeFileSync(d+'items-1209.json',JSON.stringify([row]));
console.log(row['Item ID'],row.Recommendation,row.Shift,row['Hard Stop'],row.Reasons);
console.log(JSON.stringify(sch['Joe Fisher']['2026-12-10']),JSON.stringify(sch['Marcus Manda']['2026-12-12']));
