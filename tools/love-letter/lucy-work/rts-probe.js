'use strict';
// READ-ONLY probe (no clicks): loads a Cortex page with the observe-only hook, saves raw responses to a 0600 temp file (deleted by the caller),
// prints the page text slice and the response paths.
const S = require('/workspace/love-letter-design/capture-next/discover-sniffer.js'), CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js'), L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
const [url, secs, out] = [process.argv[2], +(process.argv[3] || 30), process.argv[4]];
if (!L.readLock()) { console.log('NO LOCK'); process.exit(4); }
(async () => { const br = await CDP.connect(), tab = await br.openTab();
 try { await tab.addInit(S.HOOK); await tab.navigate(url); await new Promise(r => setTimeout(r, secs * 1000));
  const text = await tab.evaluate('document.body.innerText.slice(0,6000)', 15000);
  const seen = await tab.evaluate('JSON.stringify((window.__dsSeen||[]).map(function(x){return {u:x.u,j:x.j}}))', 40000);
  require('fs').writeFileSync(out, JSON.stringify({ href: await tab.url(), text, seen: JSON.parse(seen) }), { mode: 0o600 });
  console.log('saved', JSON.parse(seen).length, 'responses'); } finally { await tab.close(); await br.close(); } })().catch(e => { console.error(e.message); process.exit(1); });
