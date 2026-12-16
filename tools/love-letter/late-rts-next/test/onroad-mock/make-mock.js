/* Builds a MOCK on-road capture (fake stop times, real route list from this morning's pre-loadout capture) + sheet CSV fixtures.
   usage: node make-mock.js <outDir> <station> <fakeNowISO> [ratio] [capturedSecAgo]. Local test data only. */
const fs = require('fs'), path = require('path');
const [out, st, fakeIso, ratioArg, agoArg] = process.argv.slice(2);
const fake = Date.parse(fakeIso), ratio = +(ratioArg || 1.1), ago = +(agoArg || 90);
const pre = JSON.parse(fs.readFileSync('/home/box/Downloads/lrts-' + st + '-pre.json', 'utf8'));
const cap = { routes: pre.routes, drivers: pre.drivers, details: {}, positions: {}, responses: 9 };
let k = 0;
pre.routes.filter(r => !/^TX/.test(r.routeCode)).forEach(r => {
  const dep = +r.plannedDepartureTime, n = 150, stops = [];
  const finishAll = (k++ % 7) === 0;
  for (let i = 1; i <= n; i++) {
    const pe = dep + i * 4 * 60000, ae = dep + i * 4 * 60000 * ratio, done = finishAll || ae < fake - ago * 1000;
    stops.push({ seq: i, drop: i > 1, status: done ? 'COMPLETE' : 'NOT_STARTED', pe, ae: done ? Math.min(ae, fake - ago * 1000 - 1000) : null });
  }
  cap.details[r.routeCode] = { capturedAt: fake - ago * 1000, plannedDepartureTime: dep, plannedRtsTime: dep + n * 4 * 60000 + 15 * 60000, routeStatus: finishAll ? 'COMPLETED' : 'DEPARTED', stops };
});
cap.captureMeta = { station: st, mode: 'live', day: '2026-12-07', downloadedAt: new Date(fake - ago * 1000 + 5000).toISOString(), cxTargets: Object.keys(cap.details).length, detailsCaptured: Object.keys(cap.details).length, missingDetails: [] };
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'lrts-' + st + '-live.json'), JSON.stringify(cap));
console.log('mock capture', st, 'routes', pre.routes.length, 'details', Object.keys(cap.details).length);
