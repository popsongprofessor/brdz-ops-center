// @ts-nocheck
/* Ported from the live Van Affinity route-sheet overlay. */
/* VAOverlay: route-sheet PDF -> which route is on which page, and where the driver / van / VIN badge goes.
   Pure logic (no DOM, no network). pdf.js and pdf-lib are passed in by the caller, so the page and the Node tests run the same code. */
export const VAOverlay = (function () {
  'use strict';
  var MARGIN = 18;                       // never put the badge closer than this to the paper edge (pt)
  var SIZES_TOP = [13, 12, 11, 10];      // value font sizes tried first (bigger = easier to read)
  var SIZES_SMALL = [9, 8];

  /* ---------- reading a page ---------- */
  function isFin(n) { return typeof n === 'number' && isFinite(n); }
  /* pdf.js text items -> lines, top to bottom, left to right. */
  function linesFromItems(items) {
    var its = [];
    (items || []).forEach(function (it) {
      if (!it || typeof it.str !== 'string' || !it.transform || !it.str.replace(/\s/g, '')) return;
      var h = Math.abs(it.height) || Math.abs(it.transform[3]) || 10;
      its.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: isFin(it.width) ? it.width : it.str.length * h * 0.5, h: h });
    });
    its.sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });
    var lines = [];
    its.forEach(function (it) {
      var ln = lines.length ? lines[lines.length - 1] : null;
      if (ln && Math.abs(ln.y - it.y) <= Math.max(2.5, it.h * 0.35)) ln.items.push(it); else lines.push({ y: it.y, items: [it] });
    });
    lines.forEach(function (ln) {
      ln.items.sort(function (a, b) { return a.x - b.x; });
      var t = '', prevEnd = null;
      ln.items.forEach(function (it) {
        if (t && prevEnd !== null && it.x - prevEnd > 1 && !/\s$/.test(t) && !/^\s/.test(it.str)) t += ' ';
        t += it.str; prevEnd = it.x + it.w;
      });
      ln.text = t.replace(/\s+/g, ' ').trim();
    });
    return lines;
  }
  var MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* One page's text items -> { blank } or { code, stg, svc, station, date, cycle, wave }. */
  function parsePage(items) {
    var lines = linesFromItems(items);
    if (!lines.length) return { blank: true, lines: 0 };
    var out = { blank: false, lines: lines.length, code: '', stg: '', svc: '', station: '', date: '', cycle: '', wave: '' };
    var top = lines.slice(0, 12), i, m;
    for (i = 0; i < top.length; i++) {
      var t = top[i].text;
      if (!out.stg && /^STG\.[A-Z0-9.\-]+$/i.test(t)) out.stg = t;
      if (!out.code && (m = t.match(/^([A-Z]{1,3}\d{2,4})\s+BRDZ\b\s*\S?\s*(.*)$/) || t.match(/^([A-Z]{1,3}\d{2,4})\s+[A-Z]{3,6}\s*[^\w\s]\s*(.*(?:Parcel|Nursery|Van|Rivian|Route).*)$/i))) { out.code = m[1].toUpperCase(); out.svc = (m[2] || '').trim(); }
      if (!out.station && (m = t.match(/^(DII\d)\b.*?([A-Z]{3})\w*,?\s+([A-Z]{3})\w*\s+(\d{1,2}),?\s+(\d{4})\s*\S?\s*(CYCLE_?\s*\d+)?\s*\S?\s*(\d{1,2}:\d{2}\s*[AP]M)?/i))) {
        out.station = m[1].toUpperCase(); var mo = MONTHS[m[3].toUpperCase()];
        if (mo) out.date = m[5] + '-' + pad2(mo) + '-' + pad2(+m[4]);
        out.cycle = (m[6] || '').replace(/\s+/g, ''); out.wave = (m[7] || '').replace(/\s+/g, ' ');
      }
    }
    return out;
  }
  /* parsed pages -> one entry per page: stamp / skip-blank / no-route. A page with text but no route header continues the previous route. */
  function planPages(parsed) {
    var cur = '', out = [];
    parsed.forEach(function (p, idx) {
      var e = { page: idx + 1, action: '', code: '', continued: false, stg: p.stg || '', svc: p.svc || '', station: p.station || '', date: p.date || '', cycle: p.cycle || '', wave: p.wave || '' };
      if (p.blank) e.action = 'skip-blank';
      else if (p.code) { cur = p.code; e.code = p.code; e.action = 'stamp'; }
      else if (cur) { e.code = cur; e.continued = true; e.action = 'stamp'; }
      else e.action = 'no-route';
      out.push(e);
    });
    return out;
  }

  /* ---------- assignments (live state from the Van Affinity table) ---------- */
  /* engine rows + byVin (+ vins: { vin4: fullVin } fallback) -> { CODE: { driver, van, vin, vin4, flags[] } } */
  function assignmentsFromRows(rows, byVin, vins) {
    var out = {};
    (rows || []).forEach(function (r) {
      var v = r.vin4 && byVin ? byVin[r.vin4] : null;
      var vin = v && v.vin ? v.vin : ((vins && r.vin4 && vins[r.vin4]) || '');
      if (vin && String(vin).slice(-4) !== String(r.vin4)) vin = '';
      out[String(r.code).toUpperCase()] = { code: r.code, driver: String(r.driver || '').trim(), van: v ? v.name : '', vin4: r.vin4 || '', vin: vin };
    });
    return out;
  }
  function stampFields(a) {
    return { driver: a.driver || 'NO DRIVER', van: a.vin4 ? (a.van || a.vin4) : 'NO VAN ASSIGNED', vin: a.vin || (a.vin4 ? 'VIN NOT ON FILE (…' + a.vin4 + ')' : '—') };
  }
  /* plan + assignments -> { stamps:[{page,code,fields,...}], unmatched:[{page,code}], blanks:[page], noRoute:[page], missingVin:[{code,van}], noVan:[], noDriver:[], noSheet:[code], dup } */
  function match(plan, assignments, selected) {
    var res = { stamps: [], unmatched: [], blanks: [], noRoute: [], missingVin: [], noVan: [], noDriver: [], noSheet: [], continued: [], stationMismatch: '', dateSeen: '', stationSeen: '' };
    var seen = {};
    plan.forEach(function (e) {
      if (e.station && !res.stationSeen) res.stationSeen = e.station;
      if (e.date && !res.dateSeen) res.dateSeen = e.date;
      if (e.action === 'skip-blank') { res.blanks.push(e.page); return; }
      if (e.action === 'no-route') { res.noRoute.push(e.page); return; }
      var a = assignments[e.code];
      if (!a) { res.unmatched.push({ page: e.page, code: e.code }); return; }
      seen[e.code] = 1;
      if (e.continued) res.continued.push({ page: e.page, code: e.code });
      var f = stampFields(a);
      res.stamps.push({ page: e.page, code: e.code, fields: f, continued: e.continued });
      if (!e.continued) {
        if (!a.vin4) res.noVan.push(e.code); else if (!a.vin) res.missingVin.push({ code: e.code, van: a.van });
        if (!a.driver) res.noDriver.push(e.code);
      }
    });
    Object.keys(assignments).forEach(function (c) { if (!seen[c]) res.noSheet.push(c); });
    res.noSheet.sort();
    if (selected && res.stationSeen && res.stationSeen !== selected) res.stationMismatch = res.stationSeen;
    return res;
  }
  function pages(n) { return n + ' page' + (n === 1 ? '' : 's'); }
  function summaryLine(m, total) {
    var routes = {}; m.stamps.forEach(function (s) { routes[s.code] = 1; });
    return m.stamps.length + ' of ' + total + ' pages stamped (' + Object.keys(routes).length + ' routes), ' + m.blanks.length + ' blank page' + (m.blanks.length === 1 ? '' : 's') + ' skipped, ' + m.unmatched.length + ' unmatched route' + (m.unmatched.length === 1 ? '' : 's') + '.';
  }
  function fileName(m, selected, today) {
    var st = m.stationSeen || selected || 'routes', d = m.dateSeen || today || '';
    return st + '-route-sheets-assigned' + (d ? '-' + d : '') + '.pdf';
  }

  /* ---------- where the badge goes ---------- */
  function rectsFromItems(items) {
    var out = [];
    (items || []).forEach(function (it) {
      if (!it || typeof it.str !== 'string' || !it.transform || !it.str.replace(/\s/g, '')) return;
      var h = Math.abs(it.height) || Math.abs(it.transform[3]) || 10, w = isFin(it.width) ? it.width : it.str.length * h * 0.5;
      out.push({ x0: it.transform[4], y0: it.transform[5] - h * 0.3, x1: it.transform[4] + w, y1: it.transform[5] + h });
    });
    return out;
  }
  /* pdf.js operator list -> bounding boxes of images (logos, QR codes, barcodes) so the badge never sits on one. */
  function imageRects(opList, OPS) {
    var out = [], ctm = [1, 0, 0, 1, 0, 0], stack = [];
    function mul(m, n) { return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]; }
    var imgOps = {}; ['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject', 'paintJpegXObject'].forEach(function (k) { if (OPS && OPS[k] !== undefined) imgOps[OPS[k]] = 1; });
    var fn = (opList && opList.fnArray) || [], ar = (opList && opList.argsArray) || [];
    for (var i = 0; i < fn.length; i++) {
      var f = fn[i];
      if (OPS && f === OPS.save) stack.push(ctm.slice());
      else if (OPS && f === OPS.restore) { if (stack.length) ctm = stack.pop(); }
      else if (OPS && f === OPS.transform) ctm = mul(ar[i], ctm);
      else if (imgOps[f]) {
        var xs = [], ys = [];
        [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (p) { xs.push(ctm[0] * p[0] + ctm[2] * p[1] + ctm[4]); ys.push(ctm[1] * p[0] + ctm[3] * p[1] + ctm[5]); });
        var r = { x0: Math.min.apply(null, xs), y0: Math.min.apply(null, ys), x1: Math.max.apply(null, xs), y1: Math.max.apply(null, ys) };
        if (r.x1 - r.x0 > 4 && r.y1 - r.y0 > 4) out.push(r);
      }
    }
    return out;
  }
  function hits(r, occ, gap) {
    for (var i = 0; i < occ.length; i++) { var o = occ[i]; if (r.x0 < o.x1 + gap && r.x1 > o.x0 - gap && r.y0 < o.y1 + gap && r.y1 > o.y0 - gap) return true; }
    return false;
  }
  /* measure(text, 'bold'|'mono', size) -> width in pt. Returns the box and its text layout. */
  function badgeSize(fields, size, measure) {
    var lab = 8, labW = Math.max(measure('DRIVER', 'bold', lab), measure('VAN', 'bold', lab), measure('VIN', 'bold', lab)) + 7, pad = 6, row = size + 6;
    var vs = Math.max(size - 1, 8);
    var w = pad + labW + Math.max(measure(fields.driver, 'bold', size), measure(fields.van, 'bold', size), measure(fields.vin, 'mono', vs)) + pad;
    return { w: w, h: pad * 2 + row * 3 - 3, size: size, vs: vs, lab: lab, labW: labW, pad: pad, row: row };
  }
  /* view = [x0, y0, x1, y1] (pdf.js page.view); occ = rects to stay clear of. */
  function placeBadge(view, occ, fields, measure) {
    var L = view[0] + MARGIN, R = view[2] - MARGIN, B = view[1] + MARGIN, T = view[3] - MARGIN, H = view[3] - view[1];
    var GAP = 5, STEP_Y = 3, STEP_X = 8;
    function tryAt(size, yFrom, yTo) {
      var b = badgeSize(fields, size, measure);
      if (b.w > R - L) return null;
      for (var yt = yFrom; yt - b.h >= Math.max(B, yTo); yt -= STEP_Y) {
        for (var xr = R; xr - b.w >= L; xr -= STEP_X) {
          var r = { x0: xr - b.w, y0: yt - b.h, x1: xr, y1: yt };
          if (!hits(r, occ, GAP)) return { x: r.x0, y: r.y0, w: b.w, h: b.h, size: size, b: b, covers: false };
        }
      }
      return null;
    }
    var i, p;
    for (i = 0; i < SIZES_TOP.length; i++) if ((p = tryAt(SIZES_TOP[i], T, T - H * 0.35))) return p;       // top third, right side first
    for (i = 0; i < SIZES_TOP.length; i++) if ((p = tryAt(SIZES_TOP[i], T, B))) return p;                    // anywhere on the page
    for (i = 0; i < SIZES_SMALL.length; i++) if ((p = tryAt(SIZES_SMALL[i], T, B))) return p;
    var b = badgeSize(fields, 10, measure);                                                                  // nothing is free: cover the top-right corner, flagged
    return { x: Math.max(L, R - b.w), y: T - b.h, w: b.w, h: b.h, size: 10, b: b, covers: true };
  }

  /* ---------- drawing ---------- */
  function winAnsi(font, s) {
    s = String(s == null ? '' : s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...');
    var out = '';
    for (var i = 0; i < s.length; i++) { var ch = s[i]; try { font.widthOfTextAtSize(ch, 10); out += ch; } catch { var d = ch.normalize ? ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : ch; try { font.widthOfTextAtSize(d, 10); out += d; } catch { out += '?'; } } }
    return out;
  }
  /* Stamp the matched pages. ctx: { PDFLib, pdfDoc, pageInfo: { pageNo: { view, occ, rotate } } }. Returns { placed:[{page,code,x,y,size,covers}] }. */
  async function stamp(PDFLib, pdfDoc, m, pageInfo) {
    var SF = PDFLib.StandardFonts, rgb = PDFLib.rgb;
    var bold = await pdfDoc.embedFont(SF.HelveticaBold), mono = await pdfDoc.embedFont(SF.CourierBold);
    var black = rgb(0, 0, 0), white = rgb(1, 1, 1);
    var pgs = pdfDoc.getPages(), placed = [];
    var measure = function (t, kind, size) { return (kind === 'mono' ? mono : bold).widthOfTextAtSize(t, size); };
    m.stamps.forEach(function (s) {
      var page = pgs[s.page - 1]; if (!page) return;
      var info = pageInfo[s.page] || {}, sz = page.getSize();
      var view = info.view || [0, 0, sz.width, sz.height];
      var f = { driver: winAnsi(bold, s.fields.driver), van: winAnsi(bold, s.fields.van), vin: winAnsi(mono, s.fields.vin) };
      var p = placeBadge(view, info.occ || [], f, measure), b = p.b;
      page.drawRectangle({ x: p.x, y: p.y, width: p.w, height: p.h, color: white, borderColor: black, borderWidth: 1.6, opacity: 1, borderOpacity: 1 });
      var rows = [['DRIVER', f.driver, bold, p.size], ['VAN', f.van, bold, p.size], ['VIN', f.vin, mono, b.vs]];
      rows.forEach(function (r, i) {
        var baseY = p.y + p.h - b.pad - (i + 1) * b.row + 5 + (r[3] === b.vs && i === 2 ? 0 : 0);
        page.drawText(r[0], { x: p.x + b.pad, y: baseY, size: b.lab, font: bold, color: black });
        page.drawText(r[1], { x: p.x + b.pad + b.labW, y: baseY - (r[3] - b.lab) * 0.12, size: r[3], font: r[2], color: black });
      });
      placed.push({ page: s.page, code: s.code, x: p.x, y: p.y, w: p.w, h: p.h, size: p.size, covers: p.covers, rotated: !!(info.rotate) });
    });
    return { placed: placed };
  }
  /* The whole job: read the PDF, find each page's route, stamp the matched pages, return the new PDF bytes.
     libs = { pdfjsLib, PDFLib }; assignments from assignmentsFromRows(); opts = { selected: 'DII5', today: 'YYYY-MM-DD', onProgress(i, n) } */
  async function run(libs, srcBytes, assignments, opts) {
    opts = opts || {};
    var task = libs.pdfjsLib.getDocument({ data: new Uint8Array(srcBytes).slice(), isEvalSupported: false, useSystemFonts: false, standardFontDataUrl: opts.standardFontDataUrl, verbosity: 0 });
    var doc = await task.promise, n = doc.numPages, parsed = [], info = {}, i;
    for (i = 1; i <= n; i++) {
      var pg = await doc.getPage(i), tc = await pg.getTextContent(), p = parsePage(tc.items);
      parsed.push(p);
      if (!p.blank) {
        var occ = rectsFromItems(tc.items);
        try { occ = occ.concat(imageRects(await pg.getOperatorList(), libs.pdfjsLib.OPS)); } catch { /* text-only avoidance */ }
        info[i] = { view: pg.view, occ: occ, rotate: pg.rotate || 0 };
      }
      if (opts.onProgress) opts.onProgress(i, n);
      if (pg.cleanup) pg.cleanup();
    }
    try { await doc.destroy(); } catch { /* ignore */ }
    var plan = planPages(parsed), m = match(plan, assignments, opts.selected);
    m.total = n; m.plan = plan; m.fileName = fileName(m, opts.selected, opts.today); m.summary = summaryLine(m, n);
    if (m.stationMismatch) { m.bytes = null; m.placed = []; return m; }          // wrong station's sheets: never stamp
    var pdfDoc = await libs.PDFLib.PDFDocument.load(new Uint8Array(srcBytes).slice(), { ignoreEncryption: true });
    var st = await stamp(libs.PDFLib, pdfDoc, m, info);
    m.placed = st.placed; m.covered = st.placed.filter(function (x) { return x.covers; }).map(function (x) { return x.page; });
    m.bytes = await pdfDoc.save();
    return m;
  }
  return { run: run, parsePage: parsePage, planPages: planPages, linesFromItems: linesFromItems, assignmentsFromRows: assignmentsFromRows, match: match, summaryLine: summaryLine, fileName: fileName,
    rectsFromItems: rectsFromItems, imageRects: imageRects, placeBadge: placeBadge, badgeSize: badgeSize, stamp: stamp, stampFields: stampFields, winAnsi: winAnsi };
})();
