const {targets,connect}=require('./cdp');
(async()=>{
  const port=+process.argv[2]; const url=process.argv[3];
  const v=await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const br=await connect(v.webSocketDebuggerUrl);
  const {targetId}=await br.send('Target.createTarget',{url:'about:blank'});
  const t=(await targets(port)).find(x=>x.id===targetId);
  const pg=await connect(t.webSocketDebuggerUrl);
  await pg.send('Network.enable');
  const reqs={};
  pg.on(async d=>{
    if(d.method==='Network.requestWillBeSent' && /scheduling\/home\/api/.test(d.params.request.url)) { reqs[d.params.requestId]={url:d.params.request.url,method:d.params.request.method}; }
    if(d.method==='Network.loadingFinished' && reqs[d.params.requestId] && /weekly-summary|route-target-trend/.test(reqs[d.params.requestId].url)){
      try{ const b=await pg.send('Network.getResponseBody',{requestId:d.params.requestId}); reqs[d.params.requestId].body=b.body.slice(0,2500);}catch(e){reqs[d.params.requestId].err=String(e)}
    }
  });
  await pg.send('Page.navigate',{url});
  await new Promise(r=>setTimeout(r,15000));
  console.log(JSON.stringify(Object.values(reqs),null,1).replace(/(x-amz|csrf|token)[^"]*/gi,'[r]'));
  await br.send('Target.closeTarget',{targetId});
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
