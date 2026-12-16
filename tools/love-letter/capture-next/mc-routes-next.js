#!/usr/bin/env node
/* Morning Count route counts, SCRIPT-DRIVEN (Dec 11 2026). STAGED NEXT (Dec 14 2026): adds the ORE count (Love Letter: first day training = ORE routes). Replaces step D's "install a hook in the console" for the route numbers.
   node mc-routes.js DII5|DII4 [--origin URL] [--budget 2 (min)] [--port N] [--take-lock (tests)]      Run while the browser lock (job morning-count-<ST>) is held.
   Opens its OWN tab, installs an observe-only hook on fetch/XHR BEFORE the page's code runs, loads the Cortex routes page, and counts the routes in the page's own route-summaries
   response (never calls the signed API itself, never reads names: it keeps only route code, company id and service type). Counts only; prints one line:
     ROUTECOUNT {"station":..,"readAt":..,"brdzTotal":N,"cx":N,"tx":N,"amflex":N,"ore":N,"unknownCompany":N,"pageTotal":N}
   ore = BRDZ routes whose serviceTypeName matches /on-?road experience/i and not /rider/i (On-Road Experience = first-day training route; Rider = ride-along, not counted).
   brdzTotal = routes whose companyId is BRDZ's; cx = BRDZ routes that are not TX and not AmFlex add-ons; tx = BRDZ routes whose code starts with TX; amflex = BRDZ routes with serviceTypeName
   "AmFlex Vehicle" or a code like AX12 / AV12; pageTotal = every company's routes on the page (the number the page header shows).
   Exit 0 counted; 3 failed (use the GUI path); 4 no lock; 5 sign-in needed. Read-only. */
'use strict';
const fs = require('fs'), cp = require('child_process');
const CDP_PATH = '/workspace/ops-center-build/cdp/cdp-lib.js';
const L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
const a = process.argv.slice(2), st = a.find(x => /^DII[45]$/.test(x));
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' }, TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const ORIGIN = String(opt('origin', 'https://logistics.amazon.com')).replace(/\/$/, ''), BUDGET = (+opt('budget', 2)) * 60000, POLL = +process.env.CDP_POLL_MS || 1500, NOROUTE = +process.env.CDP_NOROUTE_MS || 30000, STABLE = +process.env.CDP_STABLE_MS || 12000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HOOK = `(function(){ if (window.__mcHook) return; window.__mcHook = 1; var CO = '46b0bb24-be3c-42d9-8fac-125a799bfdd8', seen = {}, lastChange = Date.now(), last = 0;
  function walk(o, f, d) { if (!o || typeof o !== 'object' || d > 8) return; f(o); for (var k in o) walk(o[k], f, (d || 0) + 1); }
  function take(u, j) { if (!/route-summaries/.test(String(u))) return; walk(j, function (o) { if (o.routeId && o.routeCode && o.routeDuration != null) seen[o.routeCode] = { co: o.companyId || '', svc: o.serviceTypeName || '' }; }, 0); var n = Object.keys(seen).length; if (n !== last) { last = n; lastChange = Date.now(); } }
  var of = window.fetch; window.fetch = function () { return of.apply(this, arguments).then(function (r) { try { var u = r.url; r.clone().json().then(function (j) { take(u, j); }).catch(function () {}); } catch (e) {} return r; }); };
  var oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', function () { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
  window.__mcState = function () { var c = { pageTotal: 0, brdzTotal: 0, cx: 0, tx: 0, amflex: 0, ore: 0, unknownCompany: 0 }; Object.keys(seen).forEach(function (code) { var r = seen[code]; c.pageTotal++; if (r.co && r.co !== CO) return; if (!r.co) c.unknownCompany++; c.brdzTotal++; if (/on-?road experience/i.test(r.svc) && !/rider/i.test(r.svc)) c.ore++; if (/^TX/i.test(code)) c.tx++; else if (r.svc === 'AmFlex Vehicle' || /^A[XV]\\d/i.test(code)) c.amflex++; else c.cx++; }); c.stableMs = Date.now() - lastChange; return c; };
})();`;
if (require.main !== module) { module.exports = { HOOK }; return; }
const CDP = require(CDP_PATH);
(async () => {
  if (!SA[st]) { console.error('usage: mc-routes.js DII5|DII4'); process.exit(2); }
  let tookLock = false;
  if (!L.readLock()) { if (!opt('take-lock')) { console.log('NO BROWSER LOCK HELD: take it first. Nothing done.'); process.exit(4); }
    const r = cp.spawnSync('node', ['/workspace/brdz-discord-efficiency/scripts/browser-lock.js', 'acquire', '--job', 'mc-cdp-test', '--wait-min', '1'], { encoding: 'utf8' }); if (r.status !== 0) { console.log('could not take the lock'); process.exit(4); } tookLock = true; }
  const now = L.nowMs(), day = L.parts(now, TZ[st]).date, url = `${ORIGIN}/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${day}&serviceAreaId=${SA[st]}`;
  let br = null, reason = 'UNKNOWN', out = null; const t0 = Date.now();
  try {
    try { br = await CDP.connect({ port: opt('port', 0) ? +opt('port') : undefined }); } catch (e) { if (e.code === 'NO_BROWSER') reason = 'NO_BROWSER'; else throw e; }
    if (br) {
      const tab = await br.openTab(); let reloads = 2, lastLoad = Date.now(), loads = 0;
      try {
        await tab.addInit(HOOK); await tab.navigate(url);
        for (;;) {
          await sleep(POLL); const t = Date.now();
          if (tab.crashed) { reason = 'PAGE_CRASH'; break; } if (t - t0 > BUDGET) { reason = out && out.pageTotal ? 'BUDGET_AFTER_ROUTES' : 'BUDGET'; break; }
          if (tab.loads !== loads) { loads = tab.loads; lastLoad = t; }
          const href = await tab.url(); let hu = null; try { hu = new URL(href); } catch (e) {}
          if (hu && /^https?:$/.test(hu.protocol) && (hu.host !== new URL(ORIGIN).host || /signin|\/ap\/|login/i.test(hu.pathname))) { reason = 'SIGNIN'; break; }
          let s = null; try { s = await tab.evaluate('window.__mcState ? window.__mcState() : null', 8000); } catch (e) {}
          if (!s) continue; out = s;
          if (s.pageTotal > 0 && s.stableMs >= STABLE) { reason = null; break; }
          if (s.pageTotal === 0 && t - lastLoad > NOROUTE) { if (reloads-- > 0) { await tab.reload(); lastLoad = Date.now(); continue; } reason = 'NOROUTES'; break; }
        }
      } finally { await tab.close(); }
    }
  } catch (e) { reason = 'EXCEPTION:' + String(e.message).slice(0, 80); }
  finally { if (br) await br.close(); if (tookLock) cp.spawnSync('node', ['/workspace/brdz-discord-efficiency/scripts/browser-lock.js', 'release', '--job', 'mc-cdp-test']); }
  if (!reason && out) { const { stableMs, ...c } = out; console.log('ROUTECOUNT ' + JSON.stringify(Object.assign({ station: st, readAt: new Date().toISOString(), secs: Math.round((Date.now() - t0) / 1000) }, c))); process.exit(0); }
  console.log(`FAILED ${st} ${reason}` + (reason === 'SIGNIN' ? '\nSIGN-IN NEEDED: no GUI fallback; note it.' : '\nFALLBACK: read the page header count with the GUI subagent as before and note "header count only".')); process.exit(reason === 'SIGNIN' ? 5 : 3);
})().catch(e => { console.error('mc-routes failed: ' + e.message); process.exit(1); });
