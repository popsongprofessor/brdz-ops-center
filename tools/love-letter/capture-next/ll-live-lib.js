/* Shared read-only page loader for the Love Letter live captures (netradyne-live.js, rts-live.js). Lucy, Dec 14 2026.
   Opens its OWN tab in the box Chrome (CDP), installs the observe-only fetch/XHR hook from discover-sniffer.js BEFORE the page runs, navigates,
   waits until every wanted response has been seen, returns those responses + the page text. Never clicks, types or calls an API itself; closes only its tab. */
'use strict';
const SN = require('./discover-sniffer.js');
const CO = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' }, TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
/* station ops date: the station-local date, except before 3:00 AM local, which is still the previous day (late runs after midnight belong to the evening's letter) */
function opsDate(st, nowMs) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ[st], year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs)).reduce((m, x) => (m[x.type] = x.value, m), {});
  let d = p.year + '-' + p.month + '-' + p.day; if (+p.hour < 3) { const t = new Date(Date.UTC(+p.year, +p.month - 1, +p.day) - 86400000); d = t.toISOString().slice(0, 10); } return d;
}
async function load(url, wanted, o) {
  o = o || {}; const L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
  if (!L.readLock()) return { ok: false, code: 4, reason: 'NO BROWSER LOCK HELD: take it first' };
  const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js'); let br = null;
  try { br = await CDP.connect({ port: o.port || undefined }); } catch (e) { return { ok: false, code: 3, reason: e.code === 'NO_BROWSER' ? 'NO_BROWSER' : String(e.message).slice(0, 80) }; }
  const tab = await br.openTab(), t0 = Date.now(), budget = (o.budgetMs || 90000), sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    await tab.addInit(SN.HOOK); await tab.navigate(url);
    const re = wanted.map(w => w.source), test = 'var u=(window.__dsSeen||[]).map(function(x){return x.u});' + JSON.stringify(re) + '.map(function(s){var r=new RegExp(s);return u.some(function(x){return r.test(x)})}).every(Boolean)';
    let ready = false;
    for (;;) {
      await sleep(1500); if (Date.now() - t0 > budget) break;
      const href = await tab.url(); let hu = null; try { hu = new URL(href); } catch (e) {}
      if (hu && /^https?:$/.test(hu.protocol) && (hu.host !== 'logistics.amazon.com' || /signin|\/ap\/|login/i.test(hu.pathname))) return { ok: false, code: 5, reason: 'SIGN-IN NEEDED' };
      let ok = false; try { ok = await tab.evaluate(test, 8000); } catch (e) {}
      if (ok) { ready = true; break; }
    }
    if (!ready) return { ok: false, code: 3, reason: 'TIMEOUT: expected responses not seen in ' + Math.round(budget / 1000) + ' s' };
    await sleep(o.settleMs || 3000);
    const pick = 'JSON.stringify((window.__dsSeen||[]).filter(function(x){return ' + JSON.stringify(re) + '.some(function(s){return new RegExp(s).test(x.u)})}))';
    const seen = JSON.parse(await tab.evaluate(pick, 40000)), text = await tab.evaluate('document.body ? document.body.innerText.slice(0,12000) : ""', 15000);
    return { ok: true, seen, text, href: await tab.url() };
  } finally { await tab.close(); await br.close(); }
}
module.exports = { CO, SA, TZ, opsDate, load };
