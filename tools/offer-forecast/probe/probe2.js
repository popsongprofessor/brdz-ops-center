const {targets,connect}=require('./cdp');
(async()=>{
  const port=+process.argv[2];
  const v=await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const br=await connect(v.webSocketDebuggerUrl);
  const {targetId}=await br.send('Target.createTarget',{url:'https://logistics.amazon.com/scheduling/planning?serviceAreaId=ee398185-5f7b-4242-b63b-7defc3651b01'});
  const t=(await targets(port)).find(x=>x.id===targetId);
  const pg=await connect(t.webSocketDebuggerUrl);
  await pg.send('Runtime.enable');
  await new Promise(r=>setTimeout(r,8000));
  const expr=`(async()=>{
    const out={};
    const sa='ee398185-5f7b-4242-b63b-7defc3651b01';
    const r=await fetch('/scheduling/home/api/v2/weekly-summary?serviceAreaId='+sa+'&date=2026-12-07',{credentials:'include'});
    out.status=r.status; const j=await r.json(); const d=j.data;
    out.keys=Object.keys(d);
    out.other={}; for(const k of Object.keys(d)) if(k!=='dailySummaries') out.other[k]=JSON.stringify(d[k]).slice(0,400);
    const days=d.dailySummaries; out.days={};
    for(const day of Object.keys(days)){ let rt=0,sc=0,rtp=0,scp=0,cap=0; const types=[];
      for(const e of days[day]){ rt+=e.routeTarget||0; sc+=e.scheduledRoutes||0; cap+=e.dspCapacity||0; if(e.isPrimaryWorkBlock){rtp+=e.routeTarget||0;scp+=e.scheduledRoutes||0;} if(e.routeTarget) types.push(e.serviceTypeName+':'+e.cycleId+':'+e.routeTarget+'/'+(e.scheduledRoutes||0)); }
      out.days[day]={rt,sc,rtp,scp,cap,types}; }
    out.example=JSON.stringify(days['2026-12-06'][0]);
    return JSON.stringify(out);})()`;
  const r=await pg.send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});
  console.log(r.result.value||JSON.stringify(r));
  await br.send('Target.closeTarget',{targetId}); process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
