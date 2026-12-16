'use strict';
// READ-ONLY: opens its own tab, loads a Cortex page, lists same-origin link hrefs + nav text (no clicks).
const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js'), L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
if (!L.readLock()) { console.log('NO LOCK'); process.exit(4); }
(async () => { const br = await CDP.connect(), tab = await br.openTab();
 try { await tab.navigate(process.argv[2]); await new Promise(r => setTimeout(r, +(process.argv[3] || 12) * 1000));
  const j = await tab.evaluate("JSON.stringify({href: location.href, title: document.title, links: Array.from(document.querySelectorAll('a[href]')).map(a => [a.textContent.trim().slice(0,40), a.getAttribute('href')]).filter(x => x[1] && x[1][0] !== '#').slice(0,150), text: document.body.innerText.slice(0,1500)})", 20000);
  console.log(j); } finally { await tab.close(); await br.close(); } })().catch(e => { console.error(e.message); process.exit(1); });
