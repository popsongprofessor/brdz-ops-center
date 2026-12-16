const {targets,connect}=require('./cdp');
const IDS={DII5:'ee398185-5f7b-4242-b63b-7defc3651b01',DII4:'010acaed-66b1-44e8-983f-2165ee4604e3'};
(async()=>{
  const port=+process.argv[2];
  const v=await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const br=await connect(v.webSocketDebuggerUrl);
  const {targetId}=await br.send('Target.createTarget',{url:'https://logistics.amazon.com/scheduling/planning?serviceAreaId='+IDS.DII4});
  const t=(await targets(port)).find(x=>x.id===targetId);
  const pg=await connect(t.webSocketDebuggerUrl);
  await pg.send('Runtime.enable'); await new Promise(r=>setTimeout(r,6000));
  const expr=`(async()=>{ const IDS=${JSON.stringify(IDS)}; const res={};
   for(const st of Object.keys(IDS)){ res[st]=[]; 
    for(let i=0;i<13;i++){ const d=new Date(2026,11,6+7*i,12); const ds=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
      const r=await fetch('/scheduling/home/api/v2/weekly-summary?serviceAreaId='+IDS[st]+'&date='+ds,{credentials:'include'}); const j=await r.json(); const dd=j.data; let rt=0,sc=0,names={};
      Object.values(dd.dailySummaries).forEach(a=>a.forEach(e=>{rt+=e.routeTarget||0; if(e.isPrimaryWorkBlock) sc+=e.scheduledRoutes||0; names[e.serviceTypeName]=1;}));
      res[st].push([dd.fromDate,rt,sc,Object.keys(names).join('|')]); } }
   return JSON.stringify(res);})()`;
  const r=await pg.send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});
  const o=JSON.parse(r.result.value); for(const st in o){console.log(st);o[st].forEach(x=>console.log(x.join(' ')));}
  await br.send('Target.closeTarget',{targetId}); process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
