'use strict';
// READ-ONLY probe: opens its own tab, hooks fetch/XHR before page code runs, loads a Fleet page, never clicks/types.
const S = require('/workspace/love-letter-design/capture-next/discover-sniffer.js');
const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
const url = process.argv[2], secs = +(process.argv[3] || 30), outFile = process.argv[4];
const L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
if (!L.readLock()) { console.log('NO BROWSER LOCK'); process.exit(4); }
(async () => {
  const br = await CDP.connect(), tab = await br.openTab();
  try {
    await tab.addInit(S.HOOK); await tab.navigate(url);
    await new Promise(r => setTimeout(r, secs * 1000));
    const href = await tab.url();
    const text = await tab.evaluate('document.body ? document.body.innerText.slice(0,6000) : ""', 15000);
    const seen = await tab.evaluate('JSON.stringify((window.__dsSeen||[]).map(function(x){return {u:x.u,j:x.j}}))', 30000);
    require('fs').writeFileSync(outFile, JSON.stringify({ href, text, seen: JSON.parse(seen) }), { mode: 0o600 });
    console.log('final host+path:', new URL(href).host + new URL(href).pathname, 'responses:', JSON.parse(seen).length);
  } finally { await tab.close(); await br.close(); }
})().catch(e => { console.error('probe failed: ' + e.message); process.exit(1); });
