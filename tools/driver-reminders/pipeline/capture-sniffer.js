/* In-page capture for the reminder compile (injected before Cortex's own code). READ-ONLY: it only watches Cortex's own
   route-summaries / route-details responses. Keeps ONLY: route code, transporter ids + names, and the flagged stops
   (customer-return pickups, first-leg / deliver-to-hub, deliver-to-store): sequence, counts, planned/actual times, status.
   Plus [seq, planned time, done] for every stop (to time CDF stops). No addresses, no geocodes, no phones, no package ids. Read with JSON.stringify(window.__prCap). */
(() => {
  if (window.__prCap) return;
  const C = window.__prCap = { routes: {}, drivers: {}, n: 0 };
  const CO = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
  const walk = (o, f, d) => { if (!o || typeof o !== 'object' || d > 8) return; f(o); for (const k in o) walk(o[k], f, (d || 0) + 1); };
  const take = (u, j) => {
    u = String(u);
    if (/route-summaries/.test(u)) walk(j, o => {
      if (o.routeId && o.routeCode && o.routeDuration != null && (!o.companyId || o.companyId === CO)) {
        const r = C.routes[o.routeCode] || (C.routes[o.routeCode] = { code: o.routeCode, stops: null });
        r.routeId = o.routeId; r.tids = (o.transporters || []).map(t => t.transporterId).filter(Boolean);
      }
      if (o.transporterId && (o.firstName || o.lastName)) C.drivers[o.transporterId] = [o.firstName, o.lastName].filter(Boolean).join(' ');
    });
    if (/route-details/.test(u)) walk(j, o => {
      const d = o.rmsRouteDetails || (o.stops && o.plannedRtsTime !== undefined ? o : null); if (!d || !d.stops) return;
      const code = d.routeCode || (Object.values(C.routes).find(r => r.routeId === d.routeId) || {}).code; if (!code) return;
      const r = C.routes[code] || (C.routes[code] = { code });
      const per = {}; const flagged = [];
      d.stops.forEach(s => {
        if (s.transporterId) per[s.transporterId] = (per[s.transporterId] || 0) + 1;
        const tk = Array.isArray(s.tasks) ? s.tasks : [];
        const cr = !!(s.customerReturnStopFlag || s.isCustomerReturnStop) || tk.some(t => t && t.customerReturnTaskFlag);
        const hub = !!(s.firstLegStopFlag || s.deliverToHubStopFlag) || tk.some(t => t && (t.firstLegTaskFlag || t.deliverToHubTaskFlag));
        const store = !!s.deliverToStoreStopFlag || tk.some(t => t && t.deliverToStoreTaskFlag);
        if (s.sequenceNumber === 1 || !(cr || hub || store)) return;
        const sub = (s.lockerPickupStopFlag ? 'locker' : s.counterPickupStopFlag ? 'counter' : s.doorstepPickupStopFlag ? 'doorstep' : '');
        const st = String(s.status || '').toUpperCase();
        flagged.push({ seq: s.sequenceNumber, pickup: cr, hub, store, sub,
          pickups: tk.filter(t => t && t.taskType === 'PICK_UP' && (t.customerReturnTaskFlag || !tk.some(x => x && x.customerReturnTaskFlag))).length,
          pkgs: tk.filter(t => t && t.taskType === 'DROP_OFF').length,
          pe: s.plannedEndTime || s.plannedStartTime || null, ae: s.actualEndTime || null, status: st, done: /COMPLETE|DELIVERED|ATTEMPTED/.test(st) || !!s.actualEndTime, tid: s.transporterId || null });
      });
      const prim = Object.keys(per).sort((a, b) => per[b] - per[a])[0] || null;
      r.all = d.stops.map(s => { const st = String(s.status || '').toUpperCase(); return [s.sequenceNumber, s.plannedEndTime || s.plannedStartTime || null, (/COMPLETE|DELIVERED|ATTEMPTED/.test(st) || !!s.actualEndTime) ? 1 : 0]; });
      r.stopsTotal = d.stops.length; r.stopsByTid = per; r.tid = prim; r.stops = flagged; r.detailAt = Date.now(); C.n++;
    });
  };
  const of = window.fetch;
  window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
  const oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
  window.__prExport = () => JSON.stringify({ routes: Object.values(C.routes).map(r => Object.assign({}, r, { driver: r.tid ? (C.drivers[r.tid] || '') : '' })), drivers: C.drivers, details: C.n });
  window.__prCleanup = () => { delete window.__prCap; delete window.__prExport; return 'clean'; };
})();
