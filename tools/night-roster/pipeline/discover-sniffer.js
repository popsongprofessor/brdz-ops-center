(() => {
  if (window.__nrDisc) return;
  const S = window.__nrDisc = { urls: {}, shapes: {} };
  const shape = (o, d) => { if (d > 3 || o === null) return typeof o; if (Array.isArray(o)) return o.length ? ['len ' + o.length, shape(o[0], d + 1)] : []; if (typeof o !== 'object') return typeof o; const r = {}; Object.keys(o).slice(0, 25).forEach(k => r[k] = shape(o[k], d + 1)); return r; };
  const take = (u, j) => { const p = String(u).split('?')[0].replace(/^https?:\/\/[^/]+/, ''); const qk = (String(u).split('?')[1] || '').split('&').map(x => x.split('=')[0]).join(','); const k = p + (qk ? '?' + qk : ''); S.urls[k] = (S.urls[k] || 0) + 1; if (!S.shapes[k] && /schedul|block|capacity|forecast|plan|roster|demand|offer|route/i.test(p)) S.shapes[k] = shape(j, 0); };
  const of = window.fetch; window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
  const oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
})();
