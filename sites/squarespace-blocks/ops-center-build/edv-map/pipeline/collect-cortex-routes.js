/* Run in Lucy's signed-in Cortex tab IMMEDIATELY after navigating to
   https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&providerType=DA&selectedDay=<today>&serviceAreaId=<SA>
   Read-only. Watches the page's OWN route-summaries responses (signed requests: never call them yourself).
   Keeps only BRDZ routes: routeCode, serviceTypeName, centroid. Never reads transporters/driver names/driver pins.
   Then poll:  for (let i=0;i<38&&!window.__edvRoutes;i++) await new Promise(r=>setTimeout(r,1000)); JSON.stringify(window.__edvRoutes||null)  */
(function () {
  var COMPANY = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
  if (window.__edvHooked) return 'hooked';
  window.__edvHooked = true;
  function take(json) {
    var found = [], seen = 0;
    (function walk(o, depth) {
      if (!o || typeof o !== 'object' || depth > 8) return;
      if (Array.isArray(o)) { o.forEach(function (x) { walk(x, depth + 1); }); return; }
      if (o.routeCode && o.routeId && o.centroid) {
        seen++;
        if (o.companyId === COMPANY || JSON.stringify(o).indexOf(COMPANY) >= 0) {
          found.push({ code: String(o.routeCode), svc: String(o.serviceTypeName || ''),
                       lat: Number(o.centroid.latitude), lng: Number(o.centroid.longitude) });
        }
        return;   // do not descend into transporters
      }
      Object.keys(o).forEach(function (k) { if (k !== 'transporters') walk(o[k], depth + 1); });
    })(json, 0);
    if (found.length) { window.__edvRoutes = found; window.__edvRoutesReadAt = new Date().toISOString(); }
    window.__edvDiag = { seen: seen, kept: found.length };
  }
  var of = window.fetch;
  window.fetch = function (input) {
    var p = of.apply(this, arguments), u = String(input && input.url || input);
    if (u.indexOf('route-summaries') >= 0) p.then(function (r) { r.clone().json().then(take).catch(function () {}); }).catch(function () {});
    return p;
  };
  var oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) {
    if (String(u).indexOf('route-summaries') >= 0) this.addEventListener('load', function () { try { take(JSON.parse(this.responseText)); } catch (e) {} });
    return oo.apply(this, arguments);
  };
  return 'hooked';
})();
