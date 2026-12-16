'use strict';
// usage: node call.js <action> '<json body>' ; key from file, never printed
const fs=require('fs');
const URL_=fs.readFileSync('/workspace/brdz-hr-tools/robot/term-pdf/hr.js','utf8').match(/https:\/\/script\.google\.com\/macros\/s\/[^']+\/exec/)[0];
(async()=>{
 const key=fs.readFileSync('/workspace/brdz-hr-tools/.robot-key','utf8').trim();
 const body=Object.assign(JSON.parse(process.argv[3]||'{}'),{action:process.argv[2],robotKey:key,job:'callout-catchup-1214'});
 const r=await fetch(URL_,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body),redirect:'follow'});
 const t=await r.text(); fs.writeFileSync(process.argv[4]||'out.json',t); try{const j=JSON.parse(t);console.log('ok',j.ok,'items',(j.items||[]).length,'ids',(j.ids||[]).length,j.error||'',j.added??'',j.updated??'',j.unchanged??'');}catch(e){console.log('nonjson',t.slice(0,200));}
})().catch(e=>{console.log(String(e.message).replace(/robotKey[^,}]*/g,'[hidden]'))});
