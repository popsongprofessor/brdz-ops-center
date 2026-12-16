'use strict';
// READ-ONLY: loads the Fleet dashboard in its own tab (no clicks), re-reads the card numbers + inspection-stats at the same moment,
// and GETs the page's own static JS bundles to find how the Post-trip card is computed. Prints code snippets and numbers only.
const S = require('/workspace/love-letter-design/capture-next/discover-sniffer.js');
const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
const L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
if (!L.readLock()) { console.log('NO BROWSER LOCK'); process.exit(4); }
const url = process.argv[2];
(async () => {
  const br = await CDP.connect(), tab = await br.openTab();
  try {
    await tab.addInit(S.HOOK); await tab.navigate(url);
    await new Promise(r => setTimeout(r, 40000));
    const r = await tab.evaluate('(async function(){ var o={}; var t=document.body.innerText; var i=t.indexOf("Today\'s completed"); o.card=t.slice(i,i+160).replace(/\\s+/g," ");'
      + ' o.inputs=Array.prototype.map.call(document.querySelectorAll("[role=combobox],select,[aria-haspopup=listbox]"),function(e){return (e.getAttribute("aria-label")||"")+"|"+(e.textContent||"").trim().slice(0,40)}).slice(0,10);'
      + ' o.url=location.search; var st=(window.__dsSeen||[]).filter(function(x){return /inspection-stats/.test(x.u)}); o.statsUrls=st.length; var tot={};'
      + ' st.forEach(function(x){(x.j.inspectionsStatList||[]).forEach(function(v){v.inspectionStats.forEach(function(s){tot[s.inspectionType]=(tot[s.inspectionType]||0)+s.totalInspectionsDone})})}); o.sumTotals=tot;'
      + ' var srcs=Array.prototype.map.call(document.scripts,function(s){return s.src}).filter(Boolean); o.nScripts=srcs.length; o.snips=[];'
      + ' for (var k=0;k<srcs.length;k++){ try{ var tx=await (await fetch(srcs[k],{credentials:"omit"})).text(); var re=/Post-trip remaining|postTripRemaining|POST_TRIP_DVIC/g, m, c=0; while((m=re.exec(tx))&&c<4){ o.snips.push(srcs[k].split("/").pop().slice(0,40)+": "+tx.slice(Math.max(0,m.index-260),m.index+260).replace(/\\s+/g," ")); c++; } }catch(e){} }'
      + ' return JSON.stringify(o); })()', 120000);
    const o = JSON.parse(r); console.log('CARD:', o.card); console.log('combos:', JSON.stringify(o.inputs), 'search:', o.url); console.log('statsCalls', o.statsUrls, 'sumTotals', JSON.stringify(o.sumTotals)); console.log('scripts', o.nScripts, 'snips', o.snips.length); o.snips.slice(0,8).forEach(s => console.log('SNIP', s));
  } finally { await tab.close(); await br.close(); }
})().catch(e => { console.error('failed: ' + e.message); process.exit(1); });
