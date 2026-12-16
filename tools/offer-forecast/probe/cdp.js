// minimal CDP client using Node's built-in WebSocket
async function targets(port){ const r=await fetch(`http://127.0.0.1:${port}/json/list`); return r.json(); }
function connect(wsUrl){ return new Promise((res,rej)=>{ const ws=new WebSocket(wsUrl); let id=0; const pend={}, handlers=[];
  ws.onopen=()=>res({ send:(method,params={})=>new Promise((ok,no)=>{const i=++id; pend[i]={ok,no}; ws.send(JSON.stringify({id:i,method,params}));}), on:(f)=>handlers.push(f), close:()=>ws.close() });
  ws.onerror=e=>rej(e);
  ws.onmessage=m=>{const d=JSON.parse(m.data); if(d.id&&pend[d.id]){ d.error?pend[d.id].no(new Error(JSON.stringify(d.error))):pend[d.id].ok(d.result); delete pend[d.id]; } else handlers.forEach(h=>h(d)); }; }); }
module.exports={targets,connect};
