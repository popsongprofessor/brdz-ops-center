// EXAMPLE DATA ONLY. Deterministic fake routes/vans for tests and screenshots. Not real BRDZ data.
// Van names are obviously fake ("EX-..."), VIN digits are made up, towns are real map areas only.
const E = require('../../pipeline/edv-snapshot.js');
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const TOWNS = {
  DII5: [[41.682,-85.976],[41.582,-85.834],[41.662,-86.159],[41.721,-85.817],[41.675,-85.706],[41.443,-86.001],[41.795,-86.081],[41.665,-86.075],[41.536,-86.020],[41.753,-86.111],[41.841,-85.668],[41.912,-86.010]],
  DII4: [[41.417,-87.365],[41.450,-87.470],[41.365,-87.441],[41.291,-87.420],[41.318,-87.200],[41.195,-87.198],[41.141,-87.315],[41.483,-87.333],[41.479,-87.454]]
};
const WORDS = ['ACORN','BISON','COMET','DINGO','EMBER','FALCON','GECKO','HAZEL','IGLOO','JUNO','KIWI','LLAMA','MANGO','NOVA','OTTER','PIXEL','QUILL','RAVEN','SALSA','TULIP','UMBRA','VIPER','WAFFLE','XENON','YETI','ZEBRA'];
function make(station, date, opts = {}) {
  const r = rng(station === 'DII5' ? 5 : 4), towns = TOWNS[station];
  const nEdv = station === 'DII5' ? 33 : 15, base = station === 'DII5' ? 290 : 150;
  const miles = [], cortex = [];
  for (let i = 0; i < nEdv; i++) {
    const c = 'CX' + (base + i), t = towns[i % towns.length];
    const mi = Math.round(34 + r() * 84);
    const svc = i % 7 === 3 ? 'Nursery Route Level 2 - Electric Vehicle' : 'Standard Parcel Electric - Rivian MEDIUM';
    miles.push({ code: c, miles: mi, svc });
    cortex.push({ code: c, svc, lat: t[0] + (r() - .5) * 0.09, lng: t[1] + (r() - .5) * 0.12 });
  }
  // Guarantee 6+ routes of 100+ planned miles so the 100-mi cutoff (not "top 5") is visible.
  const edvMiles = miles.filter(r => /electric/i.test(r.svc) && !/^TX/i.test(r.code));
  const have = edvMiles.filter(r => r.miles >= 100).length;
  if (have < 6) {
    edvMiles.filter(r => r.miles < 100).sort((a,b) => b.miles - a.miles).slice(0, 6 - have)
      .forEach((row, i) => { row.miles = 100 + i; });
  }
  // gas + TX + mismatches (left off the map)
  miles.push({ code: 'CX' + (base + 60), miles: 70, svc: 'Standard Parcel - Large Van' });
  cortex.push({ code: 'CX' + (base + 60), svc: 'Standard Parcel - Large Van', lat: towns[0][0], lng: towns[0][1] });
  miles.push({ code: 'TX01', miles: 20, svc: 'Standard Parcel Electric - Rivian MEDIUM' });
  miles.push({ code: 'CX' + (base + 70), miles: 88, svc: 'Standard Parcel Electric - Rivian MEDIUM' });        // file only
  cortex.push({ code: 'CX' + (base + 71), svc: 'Standard Parcel Electric - Rivian MEDIUM', lat: towns[1][0], lng: towns[1][1] }); // cortex only
  // vans
  const nVans = station === 'DII5' ? 36 : 17, readAt = Date.parse(date + (station === 'DII5' ? 'T13:58:00Z' : 'T15:10:00Z'));
  const fleetos = [], vehicles = [], signout = [];
  for (let v = 0; v < nVans; v++) {
    const vin6 = String((station === 'DII5' ? 510000 : 410000) + v * 137).slice(-6);
    const name = 'EX-' + WORDS[v % WORDS.length] + (v >= WORDS.length ? '2' : '');
    let dte = Math.round(40 + r() * 120), soc = Math.min(100, Math.round(dte / 1.6));
    let lc = new Date(readAt - Math.round(r() * 50) * 60000).toISOString();
    let chg = ['Charging Complete', 'Charging', 'Ready to Charge', 'Stopped by User', 'Charging Complete'][v % 5];
    if (v === 2) { dte = 18; soc = 9; chg = 'Charging'; }
    if (v === 5) { dte = 70; soc = 22; }
    if (v === 9) { dte = ''; }
    if (v === 11) { lc = new Date(readAt - 20 * 3600000).toISOString(); }
    if (v < 4) { dte = v === 2 ? 18 : 158 - v; soc = v === 2 ? 9 : 98; }
    fleetos.push({ name: vin6, dte: String(dte), soc: soc + '%', charging: chg, lastContact: lc });
    const status = v === 1 ? 'MAINTENANCE' : 'ACTIVE';
    if (v !== 7) vehicles.push({ name, vin6, status, station: '' });          // v7 missing from Cortex -> sign-out fallback
    signout.push({ vanName: v === 7 ? 'EX-SIGNOUT' : (v === 8 && station === 'DII4' ? '??' : name), last4: vin6.slice(-4) });
  }
  // a van from the OTHER station is in FleetOS but not on this sheet -> ignored
  fleetos.push({ name: '999999', dte: '150', soc: '95%', charging: 'Charging Complete', lastContact: new Date(readAt).toISOString() });
  const fileName = station === 'DII5' ? `BRDZ_Sendout_${date}.xlsx` : `BRDZ Wave Sheets ${date.slice(5, 7)}-${date.slice(8)}-${date.slice(2, 4)}.xlsx`;
  const postedAt = new Date(readAt - 40 * 60000).toISOString();
  return E.build({
    station, date, nowMs: readAt + 120000, example: true, revision: opts.revision || 1,
    miles: { rows: miles, file: fileName, postedAt, fileId: 'F_EXAMPLE' },
    cortex: { routes: cortex, readAt: new Date(readAt - 6 * 60000).toISOString() },
    charge: opts.chargeUnavailable ? { unavailable: 'Rivian FleetOS showed a sign-in page' } : { fleetos, vehicles, signout, readAt: new Date(readAt).toISOString() }
  });
}
module.exports = { make };
if (require.main === module) {
  const d = process.argv[2] || '2026-12-07';
  for (const st of ['DII5', 'DII4']) require('fs').writeFileSync(__dirname + `/example-snapshot-${st}.json`, JSON.stringify(make(st, d).snapshot, null, 1));
  console.log('wrote EXAMPLE snapshots for', d);
}
