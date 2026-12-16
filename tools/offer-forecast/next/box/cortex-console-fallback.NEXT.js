/* FALLBACK (use only if box/pull-cdp.js cannot run): paste into DevTools > Console on a signed-in Cortex Capacity Planning page for ONE station
 * (https://logistics.amazon.com/scheduling/planning?serviceAreaId=<id>). Read-only: calls the page's own weekly-summary API for up to 20 weeks
 * (NEXT 12/10: keeps only the weeks Cortex has published, so the rolling window matches box/pull-cdp.js)
 * and downloads cortex-routes-<ST>.json into ~/Downloads. Copy that file to /workspace/brdz-offer-cortex/out/ and run:
 *   node /workspace/brdz-offer-cortex/box/push-routes.js --trigger scheduled
 * (flex-up is NOT checked by this fallback; the file has flexUp null. Tell Clifford if you used it.)  */
(async () => {
  const IDS = { 'ee398185-5f7b-4242-b63b-7defc3651b01': 'DII5', '010acaed-66b1-44e8-983f-2165ee4604e3': 'DII4' };
  const sa = new URLSearchParams(location.search).get('serviceAreaId'), st = IDS[sa];
  if (!st) { console.error('Unknown serviceAreaId'); return; }
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - d.getDay());
  const first = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const res = await ((async (sa, firstSunday, weeks) => {
  const pad = (n) => String(n).padStart(2, '0');
  const out = []; const get = async (u) => { for (let a = 0; a < 3; a++) { try { const r = await fetch(u, { credentials: 'include' }); if (r.status === 401 || r.status === 403) return { auth: r.status }; if (r.ok) return { j: await r.json() }; } catch (e) {} await new Promise((r) => setTimeout(r, 1500 * (a + 1))); } return { err: 1 }; };
  for (let i = 0; i < weeks; i++) {
    const p = firstSunday.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2] + 7 * i, 12);
    const ds = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const r = await get('/scheduling/home/api/v2/weekly-summary?serviceAreaId=' + sa + '&date=' + ds);
    if (r.auth) return { signedOut: r.auth };
    if (!r.j || !r.j.data) { out.push({ date: ds, error: 'no data' }); continue; }
    const dd = r.j.data; let t = null, s = null, types = {};
    Object.keys(dd.dailySummaries || {}).forEach((day) => (dd.dailySummaries[day] || []).forEach((e) => {
      if (e.routeTarget != null) t = (t || 0) + e.routeTarget;
      if (e.isPrimaryWorkBlock && e.scheduledRoutes != null) s = (s || 0) + e.scheduledRoutes;
      if (/flex/i.test(e.serviceTypeName || '')) types[e.serviceTypeName] = 1;
    }));
    out.push({ date: dd.fromDate, week: dd.week, target: t, scheduled: s, flexTypes: Object.keys(types) });
  }
  return { weeks: out };
}))(sa, first, 20);
  if (res.signedOut) { console.error('Signed out'); return; }
  let keep = 0; (res.weeks || []).forEach((w, i) => { if (!w.error && ((+w.target || 0) > 0 || (+w.scheduled || 0) > 0)) keep = i + 1; }); res.weeks = res.weeks.slice(0, keep);
  const file = { station: st, serviceAreaId: sa, capturedAt: new Date().toISOString(), source: 'console fallback (API only)', weeks: res.weeks.map((w) => ({ date: w.date, target: w.target, scheduled: w.scheduled, flexUp: null, domCheck: null, error: w.error })), notes: ['console fallback: flex-up not checked'] };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
  a.download = 'cortex-routes-' + st + '.json'; document.body.appendChild(a); a.click(); a.remove();
  console.info('downloaded cortex-routes-' + st + '.json', file.weeks.map((w) => w.date.slice(5) + ' ' + w.target + '/' + (w.scheduled == null ? '-' : w.scheduled)).join('  '));
})();
