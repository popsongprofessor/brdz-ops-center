const {classifyCallout}=require('../robot/swap-rules.js');
const ro=require('../swap-run/r1212/roster-DII5.json');
const q=require('./wq-live.json'); const ids=new Set(q.ids);
const out=[];
for(const w of ro) for(const x of w.data){ const m=x.shiftAssignmentsMap||{}; for(const day in m) for(const s of m[day]){ if(String(s.shiftName).toUpperCase()==='CALL OUT' && String(s.mappingStatus).toUpperCase()==='ACTIVE' && day>='2026-12-01' && day<='2026-12-13') out.push({day,driver:x.driverName,comment:s.comment||'',status:x.driverOperationalStatus}); } }
out.sort((a,b)=>a.day.localeCompare(b.day)||a.driver.localeCompare(b.driver));
const per={}; for(const o of out){per[o.day]=(per[o.day]||0)+1;}
console.log(JSON.stringify(per));
const wc=require('../swap-run/wc-1214.json').callouts.filter(c=>c.station==='DII5');
for(const o of out){ const c=classifyCallout(o.comment); const code=c.code==='UNK'?'ECO':c.code; const id='DII5-'+o.day+'-'+o.driver+'-'+code; const inq=ids.has(id)||[...ids].some(i=>i.startsWith('DII5-'+o.day+'-'+o.driver+'-')); const inwc=wc.some(c=>c.date===o.day&&c.driver===o.driver);
 console.log(o.day,o.driver,'|',JSON.stringify(o.comment),'|',c.code,'| queue:',inq,'| inWc:',inwc, o.status); }
console.log('--- wc DII5 not in roster snapshot');
for(const c of wc) if(!out.some(o=>o.day===c.date&&o.driver===c.driver)) console.log(c.date,c.driver,JSON.stringify(c.comment));
