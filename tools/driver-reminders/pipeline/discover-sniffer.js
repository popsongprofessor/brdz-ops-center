(() => {
  if (window.__pcSniff) return;
  const S = window.__pcSniff = { n: 0, routes: {}, typeCounts: {}, stopKeys: {}, taskKeys: {}, odd: [], hubHits: {}, flagCounts: {} };
  const TYPEK = /(type|category|kind|subtype|reason|label|purpose|class|mode)$/i;
  const short = v => typeof v === 'string' && v.length < 48;
  const scanTypes = (o, pre, out, d) => { if (!o || typeof o !== 'object' || d > 4) return; for (const k in o) { const v = o[k]; if (short(v) && TYPEK.test(k)) out.push(pre + k + '=' + v); else if (v && typeof v === 'object' && !Array.isArray(v)) scanTypes(v, pre + k + '.', out, d + 1); } };
  const hub = (o, p, d) => { if (!o || typeof o !== 'object' || d > 7) return; for (const k in o) { const v = o[k]; if (/hub|firstleg|first_leg|pickup|return/i.test(k)) S.hubHits['K:' + p + k] = (S.hubHits['K:' + p + k] || 0) + 1; if (short(v) && /HUB|FIRST.?LEG|PICK.?UP|RETURN|LOCKER/i.test(v)) S.hubHits['V:' + p + k + '=' + v] = (S.hubHits['V:' + p + k + '=' + v] || 0) + 1; if (v && typeof v === 'object') hub(v, Array.isArray(o) ? p : p + k + '.', d + 1); } };
  const take = (u, j) => {
    if (!/route-details/.test(String(u))) return; S.n++;
    const walk = (o, d) => { if (!o || typeof o !== 'object' || d > 8) return; const det = o.rmsRouteDetails || (o.stops && o.plannedRtsTime !== undefined ? o : null);
      if (det && det.stops) { const code = det.routeCode || det.routeId || '?'; const r = S.routes[code] = { stops: det.stops.length, special: [], flagged: [] }; hub(det, '', 0);
        det.stops.forEach(s => { Object.keys(s).forEach(k => S.stopKeys[k] = (S.stopKeys[k] || 0) + 1); const ty = []; scanTypes(s, '', ty, 0);
          const fl = Object.keys(s).filter(k => /Flag$|^is[A-Z]/.test(k) && s[k] === true); const tk0 = s.tasks || []; const tfl = {}; tk0.forEach(t => { if (t && typeof t === 'object') { Object.keys(t).filter(k => (/Flag$/.test(k) || k === 'customerReturn' || k === 'swaTask') && t[k] === true).forEach(k => tfl[k] = (tfl[k] || 0) + 1); } });
          const ttypes = {}; tk0.forEach(t => { const x = t && t.taskType; if (x) ttypes[x] = (ttypes[x] || 0) + 1; });
          fl.forEach(k => S.flagCounts[k] = (S.flagCounts[k] || 0) + 1);
          if (s.sequenceNumber !== 1 && (fl.length || Object.keys(tfl).length || ttypes.PICK_UP)) r.flagged.push({ seq: s.sequenceNumber, fl, tfl, ttypes, pe: s.plannedEndTime || null, ae: s.actualEndTime || null, status: s.status || null, pickCount: s.btcwForecastPickupCount });
          const tk = s.tasks || []; tk.forEach(t => { if (t && typeof t === 'object') { Object.keys(t).forEach(k => S.taskKeys[k] = (S.taskKeys[k] || 0) + 1); scanTypes(t, 'task.', ty, 0); } else if (short(t)) ty.push('task=' + t); });
          const sig = Array.from(new Set(ty)).sort().join(' | '); S.typeCounts[sig] = (S.typeCounts[sig] || 0) + 1;
          if (!/DROP_OFF/.test(sig) || /PICK|HUB|RETURN|FIRST/i.test(sig)) r.special.push({ seq: s.sequenceNumber, sig, tasks: tk.length, pe: s.plannedEndTime || s.plannedStartTime || null, status: s.status || null }); });
        return; }
      for (const k in o) walk(o[k], d + 1); };
    walk(j, 0);
  };
  const of = window.fetch; window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
  const oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
})();