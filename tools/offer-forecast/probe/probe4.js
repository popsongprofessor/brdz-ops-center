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
    const out={tables:[]};
    document.querySelectorAll('table,[role=table],[role=grid]').forEach(t=>{ const rows=[...t.querySelectorAll('tr,[role=row]')].map(r=>[...r.querySelectorAll('th,td,[role=cell],[role=gridcell],[role=columnheader],[role=rowheader]')].map(c=>c.innerText.replace(/\\s+/g,' ').trim())); out.tables.push(rows.slice(0,12)); });
    out.btns=[...document.querySelectorAll('button,[role=button]')].filter(b=>/^(<|>|«|»|‹|›)$/.test(b.innerText.trim())||/next|previous|week/i.test(b.getAttribute('aria-label')||'')).map(b=>[b.innerText.trim().slice(0,10),b.getAttribute('aria-label'),b.outerHTML.slice(0,200)]);
    out.hdr=[...document.querySelectorAll('*')].filter(e=>e.children.length==0&&/Week \\d+: /.test(e.innerText||'')).map(e=>e.innerText).slice(0,5);
    return JSON.stringify(out,null,0);})()`));
  await br.send('Target.closeTarget',{targetId}); process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
