'use strict';
// READ-ONLY: loads the Fleet dashboard (no clicks), then GETs the page's own static JS bundles and saves them to /tmp/fleet-bundles (public app code, no user data).
const S = require('/workspace/love-letter-design/capture-next/discover-sniffer.js');
const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
const L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
const fs = require('fs'); if (!L.readLock()) { console.log('NO BROWSER LOCK'); process.exit(4); }
(async () => {
  const br = await CDP.connect(), tab = await br.openTab();
  try {
    await tab.navigate(process.argv[2]); await new Promise(r => setTimeout(r, 15000));
    const r = await tab.evaluate('(async function(){ var srcs=Array.prototype.map.call(document.scripts,function(s){return s.src}).filter(Boolean); var o=[]; for (var k=0;k<srcs.length;k++){ try{ o.push({u:srcs[k], t: await (await fetch(srcs[k],{credentials:"omit"})).text()}); }catch(e){} } return JSON.stringify(o); })()', 120000);
    fs.mkdirSync('/tmp/fleet-bundles', { recursive: true });
    JSON.parse(r).forEach((x, i) => { fs.writeFileSync('/tmp/fleet-bundles/' + i + '-' + x.u.split('/').pop().split('?')[0].slice(0, 40), x.t); });
    console.log('saved', JSON.parse(r).length);
  } finally { await tab.close(); await br.close(); }
})().catch(e => { console.error('failed: ' + e.message); process.exit(1); });
