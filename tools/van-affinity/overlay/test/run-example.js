/* Run the overlay on ANY real route-sheets PDF and look at the result: node run-example.js <route-sheets.pdf> [station=DII5]
   Parses every page (route code, STG, wave, blanks), stamps each page with FAKE drivers + real van names/VINs from the Fleet tab export,
   writes samples/example-stamped.pdf and PNGs of the first pages. For checking the layout of Clifford's real PDF; nothing is sent anywhere. */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const PDFLib = require('pdf-lib'), pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
const O = require('../../src/overlay.js'), E = require('../../src/engine.js'), L = require('../../pipeline/lib.js');
const pdf = process.argv[2], st = process.argv[3] || 'DII5'; if (!pdf) { console.error('usage: node run-example.js route-sheets.pdf [DII5|DII4]'); process.exit(2); }
const OUT = path.join(__dirname, 'samples'); fs.mkdirSync(OUT, { recursive: true });
const SFD = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';
const lookup = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/vin-lookup.json'), 'utf8'));
const fr = L.objects(L.parseCsv(fs.readFileSync(path.join(__dirname, '../data/Fleet-live-2026-12-11.csv'), 'utf8'))); fr.forEach(r => { r.vin = lookup[r.station + ':' + r.vin4] || ''; });
const fleet = E.fleetFromRows(fr, st).filter(v => v.vin), byVin = {}; fleet.forEach(v => { byVin[v.vin4] = v; });
(async () => {
  const bytes = fs.readFileSync(pdf), doc = await pdfjsLib.getDocument({ data: new Uint8Array(bytes), standardFontDataUrl: SFD, verbosity: 0 }).promise;
  const codes = []; for (let i = 1; i <= doc.numPages; i++) { const p = O.parsePage((await (await doc.getPage(i)).getTextContent()).items); console.log(String(i).padStart(3), p.blank ? '(blank)' : [p.code || '(no route heading)', p.stg, p.station, p.date, p.cycle, p.wave, p.svc].join(' | ')); if (p.code) codes.push(p.code); }
  const rows = codes.map((c, i) => ({ code: c, driver: 'Test Driver ' + (i + 1), vin4: fleet[i % fleet.length].vin4 }));
  const m = await O.run({ pdfjsLib, PDFLib }, bytes, O.assignmentsFromRows(rows, byVin), { selected: st, standardFontDataUrl: SFD });
  console.log(m.summary, m.covered && m.covered.length ? 'COVERS CONTENT on pages ' + m.covered : '', m.stationMismatch ? 'station mismatch ' + m.stationMismatch : '');
  if (!m.bytes) return; const out = path.join(OUT, 'example-stamped.pdf'); fs.writeFileSync(out, m.bytes);
  [1, 2, 8, 9].filter(n => n <= doc.numPages).forEach(n => cp.execFileSync('pdftoppm', ['-f', String(n), '-l', String(n), '-r', '110', '-png', '-singlefile', out, path.join(OUT, 'example-stamped-page' + n)]));
  console.log('wrote', out, 'and PNGs in', OUT);
})();
