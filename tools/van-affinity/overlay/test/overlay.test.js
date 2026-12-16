/* Overlay tests (Node): the SAME src/overlay.js the page uses, run with pdfjs-dist + pdf-lib on a realistic 78-page sample built from the
   text of Clifford's example PDF. FAKE driver names (test only); real van names / VINs from the Fleet tab. Writes PNGs to ./samples/. */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const D = __dirname, OUT = path.join(D, 'samples'); fs.mkdirSync(OUT, { recursive: true });
const PDFLib = require('pdf-lib'), pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
const O = require('../../src/overlay.js'), E = require('../../src/engine.js'), mk = require('./make-sample-pdf.js'), L = require('../../pipeline/lib.js');
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x ? ' :: ' + x : '')); }
const libs = { pdfjsLib, PDFLib }; const SFD = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';

/* ---- expected truth from the text dump ---- */
const dumpPages = mk.readPages(path.join(D, 'routesheets-dump.txt'));
const expected = dumpPages.map((l, i) => ({ page: i + 1, blank: !l.length, code: l.length ? (l[1].match(/^(\S+) BRDZ/) || [])[1] : '', stg: l[0], wave: l.length ? (l[2].match(/(\d+:\d+ [AP]M)$/) || [])[1] : '' }));
const codes = expected.filter(e => !e.blank).map(e => e.code);

/* ---- fleet with VINs (the live Fleet tab export) -> engine fleet -> assignments ---- */
const fleetRows = L.objects(L.parseCsv(fs.readFileSync(path.join(D, '../data/Fleet-live-2026-12-11.csv'), 'utf8')));
const vinLookup = JSON.parse(fs.readFileSync(path.join(D, '../data/vin-lookup.json'), 'utf8'));
fleetRows.forEach(r => { r.vin = vinLookup[r.station + ':' + r.vin4] || ''; });
const fleet = E.fleetFromRows(fleetRows, 'DII5').filter(v => !v.grounded && !v.unavailable && v.vin);
const names = ['Junior Flores Romero', 'Casey Mendosa Sosa', 'Alexandria Montgomery-Whitfield', "D'Andre O'Neil", 'Zoë Ñúñez', 'Jo Li', 'Bartholomew Featherstonehaugh III'];
const rows = codes.map((c, i) => { const v = fleet[i % fleet.length]; return { code: c, driver: i % 11 === 3 ? names[(i / 11 | 0) % names.length] : 'Test Driver ' + String.fromCharCode(65 + i % 26) + (i + 1), vin4: v.vin4 }; });
const byVin = {}; fleet.forEach(v => { byVin[v.vin4] = v; });
const base = O.assignmentsFromRows(rows, byVin);

(async () => {
  const sample = fs.readFileSync(path.join(D, 'sample-route-sheets.pdf'));
  /* 1. header parsing on all 78 pages */
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(sample), standardFontDataUrl: SFD, verbosity: 0 }).promise;
  const parsed = []; for (let i = 1; i <= doc.numPages; i++) parsed.push(O.parsePage((await (await doc.getPage(i)).getTextContent()).items));
  check('sample PDF has 78 pages', doc.numPages === 78);
  const badHdr = expected.filter((e, i) => e.blank ? !parsed[i].blank : (parsed[i].code !== e.code || parsed[i].stg !== e.stg || parsed[i].station !== 'DII5' || parsed[i].date !== '2026-12-11' || parsed[i].cycle !== 'CYCLE_1' || parsed[i].wave.replace(/\s/g, '') !== e.wave.replace(/\s/g, '')));
  check('all 76 route pages parse: STG code, route code, station DII5, 2026-12-11, CYCLE_1, wave time', badHdr.length === 0, badHdr.slice(0, 3).map(e => e.page).join(','));
  check('blank pages found are exactly 9 and 78', parsed.map((p, i) => p.blank ? i + 1 : 0).filter(Boolean).join() === '9,78');
  check('every route code is CX### and unique', codes.length === 76 && new Set(codes).size === 76 && codes.every(c => /^CX\d{3}$/.test(c)));
  const svcs = {}; parsed.forEach(p => { if (p.svc) svcs[p.svc] = (svcs[p.svc] || 0) + 1; });
  console.log('   service types:', JSON.stringify(svcs));

  /* 2. full run: all 76 stamped */
  const m = await O.run(libs, sample, base, { selected: 'DII5', today: '2026-12-11', standardFontDataUrl: SFD });
  check('summary: 76 stamped, 2 blank skipped, 0 unmatched', m.stamps.length === 76 && m.blanks.length === 2 && m.unmatched.length === 0 && m.noSheet.length === 0, m.summary);
  check('file name', m.fileName === 'DII5-route-sheets-assigned-2026-12-11.pdf', m.fileName);
  fs.writeFileSync(path.join(OUT, m.fileName), m.bytes);
  const outDoc = await pdfjsLib.getDocument({ data: new Uint8Array(m.bytes), standardFontDataUrl: SFD, verbosity: 0 }).promise;
  check('output keeps 78 pages', outDoc.numPages === 78);
  let textOk = 0, keep = 0, blankOk = 0, tooSmall = 0, covers = 0, overlap = 0; const badText = [];
  for (let i = 1; i <= 78; i++) {
    const items = (await (await outDoc.getPage(i)).getTextContent()).items, txt = items.map(x => x.str).join(' ');
    if (expected[i - 1].blank) { if (!txt.trim()) blankOk++; continue; }
    const a = base[expected[i - 1].code], f = O.stampFields(a);
    if (txt.includes(f.driver) && txt.includes(f.van) && txt.includes(f.vin) && txt.includes('DRIVER') && txt.includes('VIN')) textOk++; else badText.push(i + ':' + f.driver);
    const nOrig = (await (await doc.getPage(i)).getTextContent()).items.length; if (items.length >= nOrig + 6) keep++;
  }
  check('every stamped page has driver, van name and VIN text on it', textOk === 76, badText.slice(0, 3).join('; '));
  check('original page text is all still there (stamp is on top, nothing removed)', keep === 76);
  check('blank pages stay blank', blankOk === 2);
  const occByPage = {}; for (let i = 1; i <= 78; i++) if (!expected[i - 1].blank) occByPage[i] = O.rectsFromItems((await (await doc.getPage(i)).getTextContent()).items);
  m.placed.forEach(p => { if (p.size < 9) tooSmall++; if (p.covers) covers++; if (occByPage[p.page].some(r => p.x < r.x1 && p.x + p.w > r.x0 && p.y < r.y1 && p.y + p.h > r.y0)) overlap++; });
  check('badge never overlaps original text on any page', overlap === 0, overlap + ' overlaps');
  check('badge font >= 8pt everywhere, no forced cover-ups', tooSmall === 0 && covers === 0, 'min size ' + Math.min.apply(null, m.placed.map(p => p.size)) + ', sizes ' + JSON.stringify(m.placed.reduce((a, p) => (a[p.size] = (a[p.size] || 0) + 1, a), {})));
  check('badge stays inside the paper margins', m.placed.every(p => p.x >= 18 && p.x + p.w <= 594 && p.y >= 18 && p.y + p.h <= 774));

  /* 3. edge cases */
  const asg2 = JSON.parse(JSON.stringify(base)); delete asg2.CX312;                                    // PDF route not on the list
  asg2.CX999 = { code: 'CX999', driver: 'Ghost', van: 'X', vin4: '1234', vin: '' };                    // listed route not in the PDF
  asg2.CX293.vin = ''; asg2.CX305.vin4 = ''; asg2.CX305.van = ''; asg2.CX305.vin = ''; asg2.CX306.driver = '';
  const m2 = await O.run(libs, sample, asg2, { selected: 'DII5', today: '2026-12-11', standardFontDataUrl: SFD });
  check('unmatched PDF route (CX312) is listed and its page left alone', m2.unmatched.length === 1 && m2.unmatched[0].code === 'CX312' && m2.stamps.length === 75, JSON.stringify(m2.unmatched));
  check('route with no sheet in the PDF is listed (CX999)', m2.noSheet.join() === 'CX999');
  check('van without a VIN is listed (CX293); no van (CX305); no driver (CX306)', m2.missingVin.map(x => x.code).join() === 'CX293' && m2.noVan.join() === 'CX305' && m2.noDriver.join() === 'CX306', JSON.stringify([m2.missingVin, m2.noVan, m2.noDriver]));
  const mm = await O.run(libs, sample, base, { selected: 'DII4', today: '2026-12-11', standardFontDataUrl: SFD });
  check('PDF for DII5 while the tool is on DII4: refuses to stamp', mm.stationMismatch === 'DII5' && mm.bytes === null);
  /* a route that spills onto a second page with no header, and a bad van-assignment override */
  const noHdr = await mk.build({ dropHeader: [3] }); const m3 = await O.run(libs, Buffer.from(noHdr), base, { selected: 'DII5', standardFontDataUrl: SFD });
  check('page without a header continues the previous route (page 3 -> CX305), and is stamped', m3.continued.length === 1 && m3.continued[0].page === 3 && m3.continued[0].code === 'CX305' && m3.stamps.length === 76, JSON.stringify(m3.continued));
  /* live-state override: dispatcher changes CX293 to another van */
  const other = fleet.find(v => v.vin4 !== base.CX293.vin4);
  const rows3 = rows.map(r => r.code === 'CX293' ? Object.assign({}, r, { vin4: other.vin4 }) : r);
  const asg3 = O.assignmentsFromRows(rows3, byVin);
  const m4 = await O.run(libs, sample, asg3, { selected: 'DII5', standardFontDataUrl: SFD });
  const p1 = (await (await (await pdfjsLib.getDocument({ data: new Uint8Array(m4.bytes), standardFontDataUrl: SFD, verbosity: 0 }).promise).getPage(1)).getTextContent()).items.map(x => x.str).join(' ');
  check('overridden van shows up (CX293 now ' + other.name + ')', p1.includes(other.vin.slice(-4)) && p1.includes(other.name) && !p1.includes(base.CX293.vin.slice(-4)) && !p1.includes(other.vin));
  /* wrong VIN in the sheet (row order drift): ignored, flagged as missing VIN, never printed */
  const badFleet = fleet.map(v => Object.assign({}, v)); const rowsBad = fleetRows.map(r => Object.assign({}, r)); rowsBad.forEach(r => { if (r.station === 'DII5' && r.vin4 === base.CX293.vin4) r.vin = '1FTYE1C84TKA35001'; });
  const fb = E.fleetFromRows(rowsBad, 'DII5'); check('engine ignores a VIN whose last 4 do not match vin4', fb.find(v => v.vin4 === base.CX293.vin4).vin === '');
  /* 4. logo variant: badge steers around an image at the top-right */
  const logoPdf = fs.readFileSync(path.join(D, 'sample-route-sheets-logo.pdf'));
  const m5 = await O.run(libs, logoPdf, base, { selected: 'DII5', today: '2026-12-11', standardFontDataUrl: SFD });
  fs.writeFileSync(path.join(OUT, 'logo-' + m5.fileName), m5.bytes);
  const logoRect = { x0: 612 - 36 - 63, y0: 792 - 36 - 63, x1: 612 - 36, y1: 792 - 36 };
  check('with a QR/logo image top-right: badge avoids it on all pages', m5.placed.length === 76 && m5.placed.every(p => !(p.x < logoRect.x1 && p.x + p.w > logoRect.x0 && p.y < logoRect.y1 && p.y + p.h > logoRect.y0)) && m5.covered.length === 0, 'first at ' + JSON.stringify(m5.placed[0]));

  /* 4b. Dec 13 2026: new box (wave, launch pad, last 4 of VIN, Big Red, sayings) */
  check('VIN on the box is the last 4 only (full VIN never printed)', (() => { const f = O.stampFields(base.CX293); return f.vin === base.CX293.vin.slice(-4) && f.vin.length === 4; })());
  const SAY = ["Don't do anything I wouldn't do.", 'Keep it safe out there.', "Don't have too much fun.", 'Buckle your seatbelt.', 'Watch those speed limits.', 'Check customer notes.', "It's not a race, but keep the pace.", 'Missorts build character.', 'Paradise is a state of mind.', "Look me in the eyes and tell me you're not having a great day.", 'The weather could always be worse.', "What's on your mind?", 'Keep the van clean for the next driver.', 'Thanks for being here today.', 'You make our team a better team.', 'If you were late today, do five push-ups. If you were on time today, give yourself five high-fives.', 'You got that dog in you?', "If you think that's a lot of packages, you should see the other guy.", 'Would you like some more packages, or is this enough?'];
  check("Big Red Says list = Clifford's 19 lines, word for word", JSON.stringify(O.SAYINGS) === JSON.stringify(SAY));
  check('logo is stroke-only outline art (path data, no fill in the drawing call)', /^M [\d. ]/.test(O.LOGO.d) && O.LOGO.d.length > 3000 && !/fill|color:/.test(O.stamp.toString().match(/drawSvgPath\([^)]*\)/)[0]));
  const longest = SAY.slice().sort((a, b) => b.length - a.length)[0];
  const ms = await O.run(libs, sample, base, { selected: 'DII5', today: '2026-12-11', standardFontDataUrl: SFD, pickSaying: () => longest });
  const msTxt = (await (await (await pdfjsLib.getDocument({ data: new Uint8Array(ms.bytes), standardFontDataUrl: SFD, verbosity: 0 }).promise).getPage(1)).getTextContent()).items.map(x => x.str).join(' ').replace(/\s+/g, ' ');
  check('longest saying wraps to <= 3 lines, all words printed, no overlap with page text', ms.placed.every(p => p.sayLines >= 2 && p.sayLines <= 3) && longest.split(' ').every(w => msTxt.includes(w)) && msTxt.includes('Big Red Says:') && ms.placed.every(p => !occByPage[p.page].some(r => p.x < r.x1 && p.x + p.w > r.x0 && p.y < r.y1 && p.y + p.h > r.y0)), 'lines ' + JSON.stringify(ms.placed.reduce((a, p) => (a[p.sayLines] = (a[p.sayLines] || 0) + 1, a), {})));
  fs.writeFileSync(path.join(OUT, 'longest-saying.pdf'), ms.bytes);
  cp.execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-r', '110', '-png', '-singlefile', path.join(OUT, 'longest-saying.pdf'), path.join(OUT, 'overlay-longest-saying-page01')]);
  const d5 = O.padsFor('DII5', ['11:15 AM', '11:20 AM', '11:25 AM', '11:40 AM', '11:45 AM', '11:50 AM', '12:05 PM', '12:10 PM', '12:15 PM', '12:42 PM', '12:44 PM']);
  check('DII5 pads: 11:15 X, 11:20 Y, 11:25 Z, 11:40 X ... 12:10 Y, 12:15 Z; 12:42/12:44 (2 min apart) unknown', ['X', 'Y', 'Z', 'X', 'Y', 'Z', 'X', 'Y', 'Z'].join() === ['11:15 AM', '11:20 AM', '11:25 AM', '11:40 AM', '11:45 AM', '11:50 AM', '12:05 PM', '12:10 PM', '12:15 PM'].map(w => d5[w].pad).join() && d5['12:42 PM'].unknown && d5['12:44 PM'].pad === '', JSON.stringify(d5));
  const d4 = O.padsFor('DII4', ['12:05 PM', '12:10 PM', '12:00 PM', '12:40 PM']);
  check('DII4 pads: 12:05 ORANGE, 12:10 BLUE; 12:00 / 12:40 only inferred -> blank + guess', d4['12:05 PM'].pad === 'ORANGE' && d4['12:10 PM'].pad === 'BLUE' && d4['12:00 PM'].pad === '' && d4['12:00 PM'].guess === 'GREEN' && d4['12:00 PM'].inferred && d4['12:40 PM'].pad === '' && d4['12:40 PM'].inferred, JSON.stringify(d4));
  check('sample (DII5, 2026-12-11): every stamped page has a wave; pad issues listed', m.stamps.every(s => /^\d{1,2}:\d\d [AP]M$/.test(s.fields.wave)), 'pads ' + JSON.stringify(Object.keys(m.pads).map(w => w + '=' + (m.pads[w].pad || '?'))));

  /* 4d. Dec 13 2026 (t222u): van # in front of the van name, from Fleet column O van_no (sign-out VAN #) */
  const vw = [['BISHOP', '12', '#12 BISHOP'], ['LT. SURGE', '1', '#1 LT. SURGE'], ['#12 BISHOP', '12', '#12 BISHOP'], ['12 BISHOP', '12', '12 BISHOP'], ['KING', '', 'KING'], ['KING', undefined, 'KING']].map(([n, k, w]) => O.vanWithNo(n, k) === w);
  check('van # + name: "#12 BISHOP"; names already starting with the number stay as they are; no number -> name alone', vw.every(Boolean), JSON.stringify(vw));
  /* 4e. Dec 14 2026 (Clifford pt274u): rental/spare vans whose name is a #/number id show the sign-out number alone; no sign-out number -> current name */
  const vr = [['#644509', '22', '#22'], ['#644559', '25', '#25'], ['#8588', '39', '#39'], ['#0007', '43', '#43'], ['644509', '22', '#22'], ['#22', '22', '#22'],
    ['#644509', '', '#644509'], ['#644509', undefined, '#644509'], ['#644509', 'x', '#644509']].map(([n, k, w]) => [n, k, w, O.vanWithNo(n, k)]);
  check('numbered-name rentals/spares: "#644509" + van_no 22 -> "#22"; no van_no -> current name "#644509"', vr.every(x => x[2] === x[3]), JSON.stringify(vr.filter(x => x[2] !== x[3])));
  const sf = O.stampFields({ vin4: '4994', van: '#644509', vanNo: '22', vin: '1FTYE1C82TKA34994', driver: 'Test Driver' }, {});
  check('stamp fields for a numbered-name rental: VAN "#22", VIN last 4 "4994"', sf.van === '#22' && sf.vin === '4994', JSON.stringify({ van: sf.van, vin: sf.vin }));
  const NOW = JSON.parse(fs.readFileSync(path.join(D, '../../runs/2026-12-14/fleet-now.read.json'), 'utf8'));
  const nowRows = L.objects(L.parseCsv(NOW.ranges[0].content));
  const nowOut = {}; for (const st of ['DII4', 'DII5']) { const fl = E.fleetFromRows(nowRows, st); nowOut[st] = fl.map(v => ({ name: v.name, vin4: v.vin4, vanNo: v.vanNo, label: O.vanWithNo(v.name, v.vanNo) })); }
  const d4n = nowOut.DII4.filter(v => /^#?\s*\d+$/.test(v.name));
  check('live Fleet 2026-12-14: all ' + d4n.length + ' DII4 numbered-name vans read "#<sign-out number>"', d4n.length === 17 && d4n.every(v => v.vanNo && v.label === '#' + v.vanNo), d4n.map(v => v.name + '/' + v.vanNo + '->' + v.label).join(', '));
  check('live Fleet 2026-12-14: DII5 labels unchanged (named vans "#<no> <NAME>" or name alone; no numbered names)', nowOut.DII5.every(v => !/^#?\s*\d+$/.test(v.name) && (v.vanNo ? v.label === '#' + v.vanNo + ' ' + v.name : v.label === v.name)) && !nowOut.DII4.some(v => !/^#?\s*\d+$/.test(v.name) && v.vanNo && v.label !== '#' + v.vanNo + ' ' + v.name), nowOut.DII5.slice(0, 3).map(v => v.label).join(', '));
  fs.writeFileSync(path.join(OUT, 'rental-labels-2026-12-14.json'), JSON.stringify(nowOut, null, 1));
  const LIVE = JSON.parse(fs.readFileSync('/workspace/va-debug/live-sheets.json', 'utf8'));
  const soNo = {}; for (const st of ['DII4', 'DII5']) { const g = L.parseCsv(LIVE[st]); const hi = g.findIndex(r => r.some(c => String(c).trim().toUpperCase() === 'VAN NAME')); const H = g[hi].map(c => String(c).trim().toUpperCase());
    for (let i = hi + 1; i < g.length; i++) { if (g[i].some((c, k) => k !== H.indexOf('VAN #') && String(c).trim().toUpperCase() === 'DA NAME')) break; const l4 = String(g[i][H.indexOf('LAST FOUR OF VIN')] || '').replace(/\D/g, ''), n = String(g[i][H.indexOf('VAN #')] || '').trim(); if (/^\d+$/.test(n) && l4.length === 4) soNo[st + ':' + l4] = n; } }
  const liveFleet = L.objects(L.parseCsv(LIVE.Fleet));
  const built = []; for (const st of ['DII5', 'DII4']) { const so = path.join(D, '../../runs/2026-12-13/so-' + st + '.read.json'); }
  const eng4 = E.fleetFromRows(liveFleet.map(r => Object.assign({}, r, { van_no: soNo[r.station + ':' + r.vin4] || '' })), 'DII4');
  check('engine reads van_no (and ignores junk)', eng4.find(v => v.name === 'KING').vanNo === '1' && E.fleetFromRows([{ station: 'DII4', vin4: '8847', van_name: 'KING', van_type: 'EDV', van_no: 'x1' }], 'DII4')[0].vanNo === '');
  global.__soNo = soNo;

  /* 4c. text recognition (image-only PDFs) */
  const CODES = ['CX159', 'CX160', 'CX167', 'CX170', 'CX179'];
  const mcs = [['CX159', 'CX159', 'exact'], ['Ccx160', 'CX160', 'trim'], ['CX 1 5 9', 'CX159', 'exact'], ['CXl6O', 'CX160', 'exact'], ['CX1S9', 'CX159', 'exact'], ['CX70', 'CX170', 'fuzzy'], ['CX17le)', null, null]].map(([raw, code, kind]) => { const r = O.matchCode(raw, CODES); return code ? (r && r.code === code && r.kind === kind) : !r; });
  check('OCR route-code matching tolerates O->0, I/l->1, S->5, spaces; near-misses are only "fuzzy"', mcs.every(Boolean), JSON.stringify(mcs));
  const meta = O.parseOcrMeta(['BRDZ - Standard Parcel Electric - Rivian MEDIUM', 'DIl4 - SUN, DEC 13, 2026 - CYCLE_1- 12:10 PM']);
  check('OCR header text -> DII4, 2026-12-13, CYCLE_1, 12:10 PM', meta.station === 'DII4' && meta.date === '2026-12-13' && meta.cycle === 'CYCLE_1' && meta.wave === '12:10 PM', JSON.stringify(meta));
  let ocrAsked = 0; const mt = await O.run(libs, sample, base, { selected: 'DII5', today: '2026-12-11', standardFontDataUrl: SFD, getOcr: async () => { ocrAsked++; throw new Error('should not load'); } });
  check('text PDF: text recognition never loads, same result as before', ocrAsked === 0 && mt.stamps.length === 76 && mt.blanks.length === 2 && !mt.ocrCount && mt.summary === m.summary, mt.summary);
  /* image-only copy of the sample (first 8 pages incl. blank page 9 -> pages rasterized at 150 dpi, no text layer) */
  const RAS = path.join(OUT, 'raster'); fs.mkdirSync(RAS, { recursive: true }); fs.readdirSync(RAS).forEach(f => fs.unlinkSync(path.join(RAS, f)));
  cp.execFileSync('pdftoppm', ['-f', '1', '-l', '9', '-r', '150', '-png', path.join(D, 'sample-route-sheets.pdf'), path.join(RAS, 'p')]);
  const imgDoc = await PDFLib.PDFDocument.create();
  for (const f of fs.readdirSync(RAS).filter(f => /\.png$/.test(f)).sort()) { const png = await imgDoc.embedPng(fs.readFileSync(path.join(RAS, f))); imgDoc.addPage([612, 792]).drawImage(png, { x: 0, y: 0, width: 612, height: 792 }); }
  const imgBytes = Buffer.from(await imgDoc.save()); fs.writeFileSync(path.join(OUT, 'sample-image-only.pdf'), imgBytes);
  const imgText = cp.execFileSync('pdftotext', [path.join(OUT, 'sample-image-only.pdf'), '-']).toString().replace(/\s/g, '');
  const OE = require('./ocr-node-engine.js'), eng = await OE.create(path.join(OUT, 'sample-image-only.pdf')); const prog = [];
  const mi = await O.run(libs, imgBytes, base, { selected: 'DII5', today: '2026-12-11', standardFontDataUrl: SFD, getOcr: async () => eng, onProgress: (i, n, k) => prog.push(k || '') });
  const want = expected.slice(0, 9).map(e => e.blank ? 'blank' : e.code).join(), got = mi.parsed.map(p => p.blank ? 'blank' : p.code || '?').join();
  check('image-only sample has no text layer', imgText === '');
  check('image-only sample: all 8 routes read by text recognition, page 9 blank', got === want && mi.stamps.length === 8 && mi.blanks.join() === '9' && mi.ocrCount === 9, got + ' vs ' + want);
  check('image-only sample: waves and DII5 date/station read from the image', mi.parsed.slice(0, 8).every((p, i) => p.station === 'DII5' && p.date === '2026-12-11' && p.wave.replace(/\s/g, '') === expected[i].wave.replace(/\s/g, '')), JSON.stringify(mi.parsed.slice(0, 3).map(p => [p.station, p.date, p.wave])));
  check('summary says how many pages used text recognition; progress reports the OCR pages', /9 pages read with text recognition\./.test(mi.summary) && prog.includes('ocr-load') && prog.filter(k => k === 'ocr').length === 9, mi.summary);
  const imgInk = {}; for (const p of mi.placed) { const im = await eng.render(null, p.page, 2), ink = O.inkMap(im, [0, 0, 612, 792], 3); imgInk[p.page] = ink.rects.filter(r => p.x < r.x1 - 1 && p.x + p.w > r.x0 + 1 && p.y < r.y1 - 1 && p.y + p.h > r.y0 + 1).length; }
  check('image-only sample: box lands on blank paper (no ink under it)', Object.values(imgInk).every(n => n === 0) && mi.placed.every(p => !p.covers), JSON.stringify(imgInk));
  fs.writeFileSync(path.join(OUT, 'sample-image-only-stamped.pdf'), mi.bytes);
  cp.execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-r', '110', '-png', '-singlefile', path.join(OUT, 'sample-image-only-stamped.pdf'), path.join(OUT, 'overlay-image-only-page01')]);
  /* unsure readings are never stamped: engine that reads only a near-miss code */
  const fakeEng = { render: eng.render.bind(eng), recognize: async (img, rect, kind) => kind === 'line' ? { text: 'CX29', conf: 40, words: [] } : { text: '', conf: 0, words: [{ text: 'CX29', conf: 40, x0: 60, y0: 230, x1: 260, y1: 290 }] } };
  const mf = await O.run(libs, imgBytes, base, { selected: 'DII5', today: '2026-12-11', standardFontDataUrl: SFD, getOcr: async () => fakeEng });
  check('unreadable route codes -> "check by hand" pages, nothing stamped', mf.stamps.length === 0 && mf.check.length === 8 && /8 pages to check by hand/.test(mf.summary), mf.summary + ' ' + JSON.stringify(mf.check.slice(0, 2)));
  /* real DII4 route sheets from Dec 13 2026 (image-only), when present on this box (kept out of the repo: driver data) */
  const REAL = '/workspace/va-debug/dii4-2026-12-13.pdf';
  if (fs.existsSync(REAL)) {
    const R = ['CX159', 'CX164', 'CX167', 'CX171', 'CX172', 'CX174', 'CX175', 'CX176', 'CX177', 'CX178', 'CX179', 'CX180', 'CX181', 'CX182', 'CX186', 'CX160', 'CX161', 'CX162', 'CX163', 'CX165', 'CX166', 'CX169', 'CX170', 'CX173'];
    const ra = {}; R.slice().sort().forEach((c, i) => { ra[c] = { code: c, driver: 'Test Driver ' + (i + 1), van: 'Test Van ' + (i + 1), vin4: String(1000 + i), vin: '7FCTGAAL0NN00' + (1000 + i) }; });
    const re = await OE.create(REAL), mr = await O.run(libs, fs.readFileSync(REAL), ra, { selected: 'DII4', today: '2026-12-13', standardFontDataUrl: SFD, getOcr: async () => re });
    await re.terminate();
    check('REAL DII4 Dec 13 (image-only): 24 of 25 stamped, 24 routes in page order, page 25 blank, nothing to check', mr.parsed.map(p => p.blank ? 'blank' : p.code || '?').join() === R.concat('blank').join() && mr.stamps.length === 24 && mr.check.length === 0 && mr.unmatched.length === 0 && mr.noSheet.length === 0, mr.summary);
    check('REAL DII4: station DII4, date 2026-12-13; 12:05 PM = ORANGE x15, 12:10 PM = BLUE x9', mr.stationSeen === 'DII4' && mr.dateSeen === '2026-12-13' && mr.stamps.filter(s => s.fields.wave === '12:05 PM' && s.fields.pad === 'ORANGE').length === 15 && mr.stamps.filter(s => s.fields.wave === '12:10 PM' && s.fields.pad === 'BLUE').length === 9 && !mr.padIssues.length);
    check('REAL DII4: no box covers ink', mr.placed.every(p => !p.covers));
    fs.writeFileSync('/workspace/va-debug/real-DII4-stamped-test.pdf', mr.bytes);
  } else console.log('   (real DII4 PDF not on this box: skipped)');
  await eng.terminate();

  /* 5. render PNGs for a look */
  const stampPdf = path.join(OUT, m.fileName), pngs = [];
  [[1, 'page01-CX293'], [4, 'page04-CX308'], [3, 'page03']].forEach(([pg, nm]) => { cp.execFileSync('pdftoppm', ['-f', String(pg), '-l', String(pg), '-r', '110', '-png', '-singlefile', stampPdf, path.join(OUT, 'overlay-' + nm)]); pngs.push(nm); });
  const longI = m.placed.findIndex(p => p.size < 13); if (longI >= 0) { const pg = m.placed[longI].page; cp.execFileSync('pdftoppm', ['-f', String(pg), '-l', String(pg), '-r', '110', '-png', '-singlefile', stampPdf, path.join(OUT, 'overlay-longname-page' + pg)]); }
  cp.execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-r', '110', '-png', '-singlefile', path.join(OUT, 'logo-' + m5.fileName), path.join(OUT, 'overlay-logo-page01')]);
  cp.execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-r', '110', '-png', '-singlefile', path.join(D, 'sample-route-sheets.pdf'), path.join(OUT, 'original-page01')]);
  check('PNGs rendered with pdftoppm', fs.existsSync(path.join(OUT, 'overlay-page01-CX293.png')), fs.readdirSync(OUT).filter(f => /png$/.test(f)).join(', '));
  const bad = results.filter(r => !r.ok).length; fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ pass: results.length - bad, fail: bad, results }, null, 1));
  console.log('\n' + (results.length - bad) + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(2); });
