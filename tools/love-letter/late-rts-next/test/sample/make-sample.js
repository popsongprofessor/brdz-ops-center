// EXAMPLE DATA ONLY — every name, ID, route and time here is made up for tests and screenshots.
// Names are "Sample Driver <Word>" (unique last word so name matching works); IDs start with TEST-. Nothing here came from Cortex or the scorecard.
const C = require('../../pipeline/late-rts-core.js');
const WORDS = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliet Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey Xray Yankee Zulu Amber Birch Cedar Dune'.split(' ');
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function build(station, day, mode, now, opts = {}) {
  const r = rng(station === 'DII5' ? 7 : 11), tz = C.CFG.STATIONS[station].tz;
  const center = station === 'DII5' ? { lat: 41.55, lng: -86.35 } : { lat: 41.27, lng: -87.45 };
  const n = station === 'DII5' ? 30 : 16;
  const routes = [], drivers = {}, details = {}, standups = [], byId = {}, byName = {};
  const waves = station === 'DII5' ? ['11:15 AM', '11:45 AM'] : ['12:05 PM'];
  for (let i = 0; i < n; i++) {
    const code = 'CX' + (900 + i), tid = 'TEST-T' + String(i).padStart(3, '0'), name = 'Sample Driver ' + WORDS[i];
    const wave = waves[i % waves.length], dep = C.wallToMs(day, wave, tz);
    const nursery = i % 11 === 5;
    const far = i >= n - 6;                                   // a cluster of long routes far from the station
    const ang = r() * Math.PI * 2, rad = far ? 0.28 + r() * 0.05 : 0.04 + r() * 0.22;
    const lat = center.lat + (far ? -0.25 : Math.sin(ang) * rad), lng = center.lng + (far ? 0.35 + r() * 0.1 : Math.cos(ang) * rad * 1.3);
    const block = 600;
    let routed = Math.round((block - 60) * (far ? 0.97 + r() * 0.08 : 0.78 + r() * 0.16));
    routes.push({ routeId: 'TEST-R' + i, routeCode: code, serviceTypeName: nursery ? 'Nursery Route Level 2 - Rivian MEDIUM' : 'Standard Parcel Electric - Rivian MEDIUM', routeDuration: routed * 60,
      lat, lng, transporterIds: [tid], plannedDepartureTime: dep, blockMin: block, progressStatus: null });
    drivers[tid] = name;
    if (!opts.noStandups) standups.push({ name, standup: C.localParts(dep - 25 * 60000, tz).min >= 0 ? new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(dep - 25 * 60000)) : '', wave: wave + ' X' });
    const eff = i % 7 === 2 ? 85 : i % 5 === 1 ? -12 : Math.round((r() - 0.4) * 50);
    if (i !== 4) byId[tid] = { name, status: eff > 60 ? 'Red' : eff > 30 ? 'Yellow' : 'Green', eff, obPct: eff > 60 ? 40 : 12, routeDays: 10 + (i % 15) };
    if (mode === 'live') {
      const stops = [], nStops = 150, per = routed / nStops, pace = 0.9 + r() * 0.3 + (i % 7 === 2 ? 0.2 : 0);
      const start = dep + 25 * 60000;
      for (let k = 0; k < nStops; k++) {
        const pe = start + k * per * 60000, ae = start + k * per * pace * 60000;
        const doneStop = ae < now - (i === 8 ? 60 * 60000 : 0);
        stops.push({ seq: k + 1, drop: true, status: doneStop ? 'COMPLETE' : 'PENDING', pe, ae: doneStop ? ae : null,
          lat: lat + (k / nStops - 0.5) * 0.05, lng: lng + (k / nStops - 0.5) * 0.04 });
      }
      details[code] = { plannedDepartureTime: dep, plannedRtsTime: start + routed * 60000 + 25 * 60000, routeStatus: 'IN_PROGRESS', stops };
    }
  }
  // DII4 sheet quirks seen in the real DII4 sign-out sheet layout (values here are made up):
  //  "First L" abbreviations, first-name-only entries, and a PM typo on an early stand-up time.
  if (station === 'DII4' && !opts.noStandups) {
    drivers['TEST-T003'] = 'Quinn Delta';
    standups[1].name = 'Sample B';                 // abbreviated last name -> matches Sample Driver Bravo (only "B")
    standups[3].name = 'Quinn';                    // first name only -> matches Quinn Delta (only Quinn)
    standups[6].standup = standups[6].standup.replace('AM', 'PM');   // 11:40 PM: doesn't fit a 12:05 PM departure
  }
  routes.push({ routeId: 'TEST-RAX', routeCode: 'AX1', serviceTypeName: 'AmFlex Vehicle', routeDuration: 200 * 60, lat: center.lat + 0.05, lng: center.lng, transporterIds: [], blockMin: null });
  routes.push({ routeId: 'TEST-RTX', routeCode: 'TX1', serviceTypeName: 'Training', routeDuration: 300 * 60, lat: center.lat, lng: center.lng, transporterIds: ['TEST-TX'], blockMin: 600 });
  const raw = { station, day, mode, pulledAt: now, routes, drivers, details };
  const ctx = { history: { window: 'Oct 18 – Nov 28 (sample)', byId, byName }, standups: opts.noStandups ? null : standups, standupsAvailable: !opts.noStandups,
    stationLL: station === 'DII5' ? { lat: 41.72, lng: -86.00 } : { lat: 41.42, lng: -87.37 } };
  return { raw, ctx };
}
module.exports = { build, WORDS };
