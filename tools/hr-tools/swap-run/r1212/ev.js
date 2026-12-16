
const fs=require('fs');const R=require('/workspace/brdz-hr-tools/robot/swap-rules.js');
const chunks=JSON.parse(fs.readFileSync('roster-DII5.json'));
const byId={},names={};
chunks.forEach(c=>c.data.forEach(d=>{const id=d.driverPersonId;names[id]=d.driverName;byId[id]=byId[id]||{res:{},sh:{}};Object.assign(byId[id].res,d.reservationsMap||{});Object.assign(byId[id].sh,d.shiftAssignmentsMap||{});}));
const find=re=>Object.keys(names).filter(i=>re.test(names[i]));
console.error(find(/Fisher/i).map(i=>names[i]), find(/Bibbs/i).map(i=>names[i]));
function sched(re){const ids=find(re);if(ids.length!=1)throw new Error('ambig '+re+ids.length);const b=byId[ids[0]];const s={};new Set([...Object.keys(b.res),...Object.keys(b.sh)]).forEach(d=>{s[d]=R.dayFromRoster(b.res[d],(b.sh[d]||[]).map(x=>Object.assign({},x,{shiftPosition:x.shiftName})));});return s;}
const sch={'Joe Fisher':sched(/Joseph.*Fisher/i),'Javon Bibbs':sched(/Javon.*Bibbs/i)};
const it={station:'DII5',type:'Trade',giver:'Javon Bibbs',receiver:'Joe Fisher',swapDate:'2026-12-19',tradeDate:'2026-12-17',req:"Joe Fisher: I'll take someone's Saturday next week for my Wednesday or Thursday preferably Wednesday / Javon Bibbs: U can take my Saturday I can take your Thursday? / Joe Fisher: Bet",link:'https://discord.com/channels/1338554115969781834/1338554116175167594/1581378854826803242',rq:'2026-12-12T13:34:00',ac:'2026-12-12T13:35:00'};
const r=R.evaluateSwap(it,sch);const g=sch[it.giver][it.swapDate];
const row={'Item ID':R.swapId('DII5',it),Station:'DII5',Type:'Trade','Swap Date':it.swapDate,'Trade Date':it.tradeDate,Giver:it.giver,Receiver:it.receiver,Shift:g&&g.shift?(g.shift.name+' '+g.shift.start+' '+g.shift.hours+'h'):'',Request:it.req,'Discord Link':it.link,'Requested At':it.rq,'Accepted At':it.ac,checks:r.checks,'Hard Stop':r.hardStop,Recommendation:r.recommendation+(r.manual?' (needs manual work-block change)':''),Reasons:r.reasons.join('; '),weekStrip:R.weekStrip(it,sch,r),giverDiscordId:'1189134439775748127',receiverDiscordId:'1432401596108636323'};
fs.writeFileSync('items.json',JSON.stringify([row]));
console.log(row['Item ID'],'|',row.Recommendation,'|',row.Shift,'|',row.Reasons,'|',r.cardState);
console.log(r.checks.filter(c=>c.result!=='pass').map(c=>c.detail));

