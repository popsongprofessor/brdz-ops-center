#!/usr/bin/env node
/* DISCOVERY sniffer (staged Dec 14 2026) for the two Love Letter numbers nobody has mapped yet:
     netradyne  - Netradyne Safety Dashboard: events (hits) per day for the station
     rts        - Cortex: packages returned to station (Packages RTS) for the day
     fleet      - Cortex FLEET DASHBOARD: the post-trip DVIC figure and the pre-trip DVIC count for the station and day (Clifford, Dec 14 11:19 PM:
                  "Fleet dashboard figure compared to pre dvic trip count")
   DISCOVERY NEEDED: run once by Lucy, by hand, with the browser lock held and the right page already signed in.
   node discover-sniffer.js netradyne|rts|fleet --url <page url> [--minutes 2] [--port N]
   Observe-only: installs a fetch/XHR hook BEFORE the page loads, records each JSON response's URL PATH (query dropped) and its key SHAPE
   (key names + value types + array lengths). It never keeps values, so no names, ids, phones or tokens are printed or saved.
   Never clicks anything. Prints DISCOVERY lines; save the output to /workspace/love-letter-design/capture-next/discovery/<kind>-<date>.txt. */
'use strict';
const KINDS = { netradyne: /event|alert|safety|score|driverstar|dashboard/i, rts: /rts|return|package|undeliver|reattempt|summary/i, fleet: /fleet|vehicle|dvir|dvic|inspection|post.?trip|pre.?trip|dashboard/i };
function shapeOf(v, depth) {
  depth = depth || 0;
  if (v === null) return 'null';
  if (Array.isArray(v)) return depth > 4 ? 'array[' + v.length + ']' : 'array[' + v.length + ']<' + (v.length ? shapeOf(v[0], depth + 1) : '?') + '>';
  if (typeof v === 'object') { if (depth > 4) return 'object'; const ks = Object.keys(v).slice(0, 40); return '{' + ks.map(k => k + ':' + shapeOf(v[k], depth + 1)).join(',') + (Object.keys(v).length > 40 ? ',…' : '') + '}'; }
  return typeof v;
}
function cleanPath(u) { try { const x = new URL(u); return x.host + x.pathname.replace(/\/[0-9a-f-]{16,}|\/\d{5,}/gi, '/:id'); } catch (e) { return String(u).split('?')[0]; } }
function interesting(kind, u, shape) { return KINDS[kind].test(cleanPath(u)) || KINDS[kind].test(shape); }
const HOOK = "(function(){ if (window.__dsHook) return; window.__dsHook = 1; window.__dsSeen = []; function keep(u, t) { try { var j = JSON.parse(t); window.__dsSeen.push({ u: String(u), j: j }); if (window.__dsSeen.length > 400) window.__dsSeen.shift(); } catch (e) {} }" +
  " var of = window.fetch; window.fetch = function () { return of.apply(this, arguments).then(function (r) { try { var u = r.url; r.clone().text().then(function (t) { keep(u, t); }).catch(function () {}); } catch (e) {} return r; }); };" +
  " var oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', function () { keep(u, this.responseText); }); return oo.apply(this, arguments); }; })();";
function summarize(kind, seen) {
  const out = {}; (seen || []).forEach(x => { const p = cleanPath(x.u), s = shapeOf(x.j); if (!interesting(kind, x.u, s)) return; const k = p + ' ' + s; out[k] = (out[k] || 0) + 1; });
  return Object.keys(out).map(k => 'DISCOVERY ' + kind + ' x' + out[k] + ' ' + k);
}
module.exports = { shapeOf, cleanPath, summarize, HOOK, KINDS };
if (require.main === module) {
  const a = process.argv.slice(2), kind = a[0], opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : d); };
  if (!KINDS[kind] || !opt('url')) { console.error('usage: discover-sniffer.js netradyne|rts|fleet --url <page url> [--minutes 2]'); process.exit(2); }
  const L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
  if (!L.readLock()) { console.log('NO BROWSER LOCK HELD: take it first. Nothing done.'); process.exit(4); }
  const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
  (async () => {
    const br = await CDP.connect({ port: opt('port') ? +opt('port') : undefined }), tab = await br.openTab();
    try { await tab.addInit(HOOK); await tab.navigate(opt('url')); await new Promise(r => setTimeout(r, (+opt('minutes', 2)) * 60000));
      const seen = await tab.evaluate('window.__dsSeen || []', 15000); const lines = summarize(kind, seen);
      console.log(lines.length ? lines.join('\n') : 'DISCOVERY ' + kind + ': no matching JSON responses seen (page not loaded, wrong page, or not signed in).');
    } finally { await tab.close(); await br.close(); }
  })().catch(e => { console.error('discover-sniffer failed: ' + e.message); process.exit(1); });
}
