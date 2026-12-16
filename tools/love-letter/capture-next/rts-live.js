#!/usr/bin/env node
/* Packages RTS for the Last Love Letter (Lucy, Dec 14 2026). READ-ONLY: loads the Cortex Delivery > Routes page (the one with the "Package status" card) in its own tab and sums the
   page's own route-summaries response: rmsRouteSummaries[].routeDeliveryProgress.routePackageSummary.{RETURNED, UNDELIVERABLE, PICKUP_FAILED, REMAINING}. Counts only; no names or ids.
     node rts-live.js DII5|DII4 [--date YYYY-MM-DD] [--basis returned|returned+undeliverable] [--rows-file tab.json]     run while the browser lock is held
   The sum for RETURNED must equal the page card "Returned to station" (checked against the page text; a mismatch refuses).
   Prints the LetterStats write (metric rts_packages, value = chosen basis, note = the other card numbers). Writes nothing.
   Exit 0 plan printed | 2 usage | 3 tab missing or load failed | 4 refused / no lock | 5 sign-in needed | 1 error. */
'use strict';
const fs = require('fs'), S = require('./letterstats-lib.js'), LL = require('./ll-live-lib.js');
/* Pure: seen = [{u, j}] with the route-summaries response, text = page text. */
function compute(st, date, seen, text) {
  const s = (seen || []).filter(x => /route-summaries/.test(x.u || '') && x.j && Array.isArray(x.j.rmsRouteSummaries)).pop();
  if (!s) return { ok: false, reason: 'route-summaries response not seen' };
  const routes = s.j.rmsRouteSummaries.filter(r => !r.companyId || r.companyId === LL.CO); if (!routes.length) return { ok: false, reason: '0 BRDZ routes in the response' };
  const sa = routes.map(r => r.serviceAreaId).filter(Boolean); if (sa.some(x => x !== LL.SA[st])) return { ok: false, reason: 'response holds routes of another service area' };
  if (routes.some(r => Array.isArray(r.localDate) && r.localDate.length === 3 && (r.localDate[0] + '-' + String(r.localDate[1]).padStart(2, '0') + '-' + String(r.localDate[2]).padStart(2, '0')) !== date)) return { ok: false, reason: 'routes are not for ' + date };
  const sum = { RETURNED: 0, UNDELIVERABLE: 0, PICKUP_FAILED: 0, REMAINING: 0, DELIVERED: 0 };
  routes.forEach(r => { const p = (r.routeDeliveryProgress || {}).routePackageSummary || {}; Object.keys(sum).forEach(k => { sum[k] += +p[k] || 0; }); });
  const card = /([\d,]+)\s+Returned to station/.exec(String(text || '')); let cardTxt = null;
  if (card) { cardTxt = +card[1].replace(/,/g, ''); if (cardTxt !== sum.RETURNED) return { ok: false, reason: 'summed RETURNED ' + sum.RETURNED + ' differs from the page card ' + cardTxt }; }
  return { ok: true, routes: routes.length, sum, cardChecked: card !== null };
}
module.exports = { compute };
if (require.main === module) {
  const a = process.argv.slice(2), st = a.find(x => /^DII[45]$/.test(x)), opt = k => { const i = a.indexOf('--' + k); return i < 0 ? '' : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : ''); };
  (async () => {
    if (!st) { console.error('usage: rts-live.js DII5|DII4 [--date D] [--basis returned|returned+undeliverable]'); process.exit(2); }
    const basis = opt('basis') || 'returned'; if (basis !== 'returned' && basis !== 'returned+undeliverable') { console.error('bad --basis'); process.exit(2); }
    const date = opt('date') || LL.opsDate(st, Date.now());
    const url = 'https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=' + date + '&serviceAreaId=' + LL.SA[st];
    const got = await LL.load(url, [/route-summaries/], { budgetMs: 90000, settleMs: 6000 });
    if (!got.ok) { console.log((got.code === 5 ? 'SIGN-IN NEEDED' : got.code === 4 ? got.reason : 'FAILED ' + got.reason) + '. Nothing written.'); process.exit(got.code); }
    const r = compute(st, date, got.seen, got.text);
    if (!r.ok) { console.log('REFUSED: ' + r.reason + '. Nothing written.'); process.exit(4); }
    const v = basis === 'returned' ? r.sum.RETURNED : r.sum.RETURNED + r.sum.UNDELIVERABLE;
    console.log('RTSPKGS ' + st + ' ' + date + ' routes=' + r.routes + ' returned=' + r.sum.RETURNED + ' undeliverable=' + r.sum.UNDELIVERABLE + ' pickupFailed=' + r.sum.PICKUP_FAILED + ' remaining=' + r.sum.REMAINING + ' cardChecked=' + r.cardChecked + ' basis=' + basis);
    const row = S.makeRow({ station: st, date, metric: 'rts_packages', value: String(v), asOf: new Date().toISOString(), source: 'rts-live', note: (basis + '; returned ' + r.sum.RETURNED + ', undeliverable ' + r.sum.UNDELIVERABLE + ', remaining ' + r.sum.REMAINING + ' on ' + r.routes + ' routes').slice(0, 200) });
    let rows; if (opt('rows-file')) rows = { missing: false, rows: JSON.parse(fs.readFileSync(opt('rows-file'), 'utf8')) }; else rows = await S.fetchRows();
    if (rows.missing) { console.log('LetterStats tab not found. Nothing written.'); process.exit(3); }
    console.log(S.planText(S.planWrite(rows.rows, row), st + ' rts_packages'));
  })().catch(e => { console.error('rts-live failed: ' + e.message); process.exit(1); });
}
