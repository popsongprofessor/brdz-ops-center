// Checks cortex-helper.js against a fake Edit Route Assignments page (built from the read-only capture).
// Run: node scripts/cortex-helper-check/run.cjs src/tools/dispatch-board/cortex-helper.js
const { chromium } = require('playwright'); const fs=require('fs');
(async()=>{ const b=await chromium.launch(); const p=await b.newPage(); p.on('pageerror',e=>console.log('PAGEERR',e.message));
  await p.goto('file://'+require('path').join(__dirname,'fake.html')+'?date=2026-12-18'+(process.env.CASE?'&case='+process.env.CASE:''));
  if (process.env.CASE==='dii4') await p.evaluate(()=>{
    const D4='010acaed-66b1-44e8-983f-2165ee4604e3', D5='ee398185-5f7b-4242-b63b-7defc3651b01';
    const vl=[{assetId:'a9',displayName:'#9 ARROW - 0191 - EDV',serviceAreaId:D4},{assetId:'a43',displayName:'#43 CEASAR - 4333 - ELEMENT',serviceAreaId:D5}];
    const pg={[D4]:{timeZone:'US/Central',vehicleList:vl,associateList:[{transporterId:'T1',fullName:'Dan Four'}],cycles:[{waves:[{rows:[{vehicleId:'a43',transporterId:'T1',startTime:Date.UTC(2026,11,18,18,5),serviceTypeName:'Standard Parcel Electric - Rivian MEDIUM'}]}]}]},
      [D5]:{timeZone:'US/Eastern',vehicleList:vl,associateList:[{transporterId:'T2',fullName:'Geno Five'}],cycles:[{waves:[{rows:[{vehicleId:'a9',transporterId:'T2',startTime:Date.UTC(2026,11,18,16,20),serviceTypeName:'Standard Parcel Electric - Rivian MEDIUM'}]}]}]}};
    window.fetch=async(u)=>{ const id=new URL(u,'https://x/').searchParams.get('serviceAreaId'); return {ok:true,json:async()=>pg[id]}; };
    history.replaceState(null,'',location.pathname+location.search+'&serviceAreaId='+D4);
    window.__BRDZ_OWN_VANS=['TITAN_0130_EDV','#9 ARROW - 0191 - EDV','lm_aaid_3838ae55','#11 KNIGHT - 0295 - EDV'];
    window.__BRDZ_PAYLOAD={app:'brdz-roster',v:1,station:'DII4',date:'2026-12-18',rows:[
    {driver:'Ana Alpha',kind:'EDV',nursery:false,van:'TITAN',vanNo:'41',vin4:'0130'},
    {driver:'Ben Beta',kind:'EDV',nursery:false,van:'#0007',vanNo:'43',vin4:'0007'},
    {driver:'Cy Gamma',kind:'EDV',nursery:false,van:'ARROW',vanNo:'9',vin4:'0191'},
    {driver:'Eve Eps',kind:'L',nursery:false,van:'',vanNo:''}]}; });
  else await p.evaluate(()=>{ window.__BRDZ_PAYLOAD={app:'brdz-roster',v:1,station:'DII5',date:'2026-12-18',rows:[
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
