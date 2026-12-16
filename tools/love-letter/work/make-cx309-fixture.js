
// Builds test fixtures from the real Dec 14 2026 DII5 Late RTS history capture (14:03 ET file, route CX309 rescued, rescuer listed first).
// Transporter ids are replaced by opaque tokens (T1, T2, ...). Driver names stay (Late RTS already publishes them on the page).
// A = the snapshot as published today (old pipeline: by = names, no ownName/byDetail/ownTids).
// B = the same capture rebuilt with the staged Late RTS core (late-rts-next): ownName, byDetail, ownTids.
// Both: CX309 is marked finished with behindMin 75 (SYNTHETIC change so it is a poor-pace candidate; the real route was still out at 14:03).
const fs = require('fs'), path = require('path');
const H = require('/workspace/ops-center-build/late-rts/pipeline/onroad-history.js');
const Cnext = require('/workspace/love-letter-design/late-rts-next/pipeline/late-rts-core.js');
const rec = H.read('/workspace/ops-center-build/late-rts/history/2026-12-14/DII5-1403.json.gz'), cap = rec.capture;
const ids = {}; let n = 0;
const tok = id => ids[id] || (ids[id] = 'T' + (++n));
function redact(o) { let s = JSON.stringify(o); Object.keys(cap.drivers).concat(cap.routes.flatMap(r => r.transporterIds || [])).forEach(id => { if (id && id.length > 6) s = s.split(id).join(tok(id)); }); return JSON.parse(s); }
function trim(snap) {
  const keep = ['CX309'].concat(snap.routes.filter(r => r.code !== 'CX309' && !r.addon).slice(0, 7).map(r => r.code));
  const routes = snap.routes.filter(r => keep.indexOf(r.code) >= 0).map(r => ({ code: r.code, driver: r.driver, transporterIds: r.transporterIds, ownName: r.ownName, addon: r.addon, dep: r.dep, live: r.live ? { finished: r.live.finished, behindMin: r.live.behindMin, rescue: r.live.rescue } : null }));
  const c = routes.find(r => r.code === 'CX309'); c.live.finished = true; c.live.behindMin = 75;
  routes.filter(r => r.code !== 'CX309').forEach((r, i) => { if (r.live) { r.live.finished = true; r.live.behindMin = [12, 61, 60, 95, 30, 140, 5][i]; } });
  return { v: 1, station: 'DII5', date: '2026-12-14', mode: 'live', pulledAt: snap.pulledAt, status: 'ok', summary: { cxRoutes: routes.length, ownTids: snap.summary.ownTids, pickups: snap.summary.pickups, hub: snap.summary.hub }, routes };
}
const A = trim({ routes: rec.routes, pulledAt: Date.parse(rec.meta.capturedAt), summary: rec.summary || {} });
delete A.summary.ownTids; delete A.summary.pickups; delete A.summary.hub;
const raw = { station: 'DII5', day: '2026-12-14', mode: 'live', pulledAt: Date.parse(rec.meta.capturedAt), routes: cap.routes, drivers: cap.drivers, details: cap.details, positions: cap.positions };
const B = trim(Cnext.buildSnapshot(JSON.parse(JSON.stringify(raw)), {}, raw.pulledAt));
const FX = '/workspace/love-letter-design/site/test/fixtures';
fs.writeFileSync(path.join(FX, 'snap-DII5-2026-12-14-cx309-published.json'), JSON.stringify(redact(A)));
fs.writeFileSync(path.join(FX, 'snap-DII5-2026-12-14-cx309-next.json'), JSON.stringify(redact(B)));
const b = redact(B), c = b.routes.find(r => r.code === 'CX309');
console.log('routes', b.routes.length, 'ownTids', (b.summary.ownTids || []).length, 'cx309 tids', c.transporterIds.length, 'primaryIdx', c.transporterIds.indexOf(c.live.rescue.primary), 'byDetail', JSON.stringify((c.live.rescue.byDetail || []).map(x => ({ stops: x.stops, done: x.done }))), 'hasOwnName', !!c.ownName, 'idsLookRedacted', !/"[A-Z0-9]{10,}"/.test(JSON.stringify(b)));
