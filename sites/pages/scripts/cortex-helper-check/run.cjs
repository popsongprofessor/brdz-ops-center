// Checks cortex-helper.js against a fake Edit Route Assignments page (built from the read-only capture).
// Run: node scripts/cortex-helper-check/run.cjs src/tools/dispatch-board/cortex-helper.js
const { chromium } = require('playwright'); const fs=require('fs');
(async()=>{ const b=await chromium.launch(); const p=await b.newPage(); p.on('pageerror',e=>console.log('PAGEERR',e.message));
  await p.goto('file://'+require('path').join(__dirname,'fake.html')+'?date=2026-12-18');
  await p.evaluate(()=>{ window.__BRDZ_PAYLOAD={app:'brdz-roster',v:1,station:'DII5',date:'2026-12-18',rows:[
    {driver:'Ana Alpha',kind:'XL',nursery:true,van:'BIGRED',vanNo:'12'},
    {driver:'Ben Beta',kind:'L',nursery:false,van:'LITTLERED',vanNo:'4'},
    {driver:'Cy Gamma',kind:'EDV',nursery:false,van:'NOPE',vanNo:'99'},
    {driver:'Dee Delta',kind:'CDV',nursery:false,van:'',vanNo:''},
    {driver:'Eve Eps',kind:'L',nursery:false,van:'',vanNo:''},
    {driver:'Frederick Rene Griffin III',kind:'XL',nursery:false,van:'',vanNo:''},
    {driver:'Terrel Lamar Harris',kind:'L',nursery:false,van:'',vanNo:''},
    {driver:'Toney Curtis Randle',kind:'L',nursery:false,van:'',vanNo:''},
    {driver:'Sergio Sergio Jarvis',kind:'L',nursery:false,van:'',vanNo:''},
    {driver:'Zed Unknown',kind:'EDV',nursery:false,van:'',vanNo:''}]}; });
  await p.addScriptTag({content: fs.readFileSync(process.argv[2],'utf8')});
  await p.waitForFunction(()=>!window.__brdzRosterRunning,null,{timeout:150000});
  console.log(await p.evaluate(()=>document.getElementById('brdz-status').textContent));
  console.log(await p.evaluate(()=>Array.from(document.querySelectorAll('#brdz-log li')).map(l=>l.textContent).join('\n')));
  console.log(await p.evaluate(()=>Array.from(document.querySelectorAll('tr')).map(tr=>tr.children[1].textContent+' | '+tr.querySelectorAll('[mdn-select-value]')[0].textContent+' | '+(tr.querySelectorAll('[mdn-select-value]')[1]||{}).textContent+' | '+tr.style.background).join('\n')));
  await p.screenshot({path:''+require('path').join(__dirname,'shot.png')+'',fullPage:true}); await b.close(); })();
