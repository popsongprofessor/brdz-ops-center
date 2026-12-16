const {targets,connect}=require('./cdp');
(async()=>{
  const port=+process.argv[2];
  const v=await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const br=await connect(v.webSocketDebuggerUrl);
  const {targetId}=await br.send('Target.createTarget',{url:'https://logistics.amazon.com/scheduling/planning?serviceAreaId=ee398185-5f7b-4242-b63b-7defc3651b01'});
  const t=(await targets(port)).find(x=>x.id===targetId);
  const pg=await connect(t.webSocketDebuggerUrl);
  await pg.send('Runtime.enable'); await new Promise(r=>setTimeout(r,9000));
  const ev=async(e)=>{const r=await pg.send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true}); return r.result.value;};
  console.log(await ev(`(()=>{
    const h=[...document.querySelectorAll('*')].filter(e=>e.children.length==0&&/^Week \\d+: /.test((e.innerText||'').trim()))[1];
    let p=h; for(let i=0;i<2;i++) p=p.parentElement;
    return p.outerHTML.replace(/<svg.*?<\\/svg>/g,'<svg/>').replace(/\\s+/g,' ').slice(0,3000);})()`));
  await br.send('Target.closeTarget',{targetId}); process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
