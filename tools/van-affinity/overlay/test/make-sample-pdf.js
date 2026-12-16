/* Builds a realistic 78-page sample route-sheet PDF from the text of Clifford's example (DII5, Fri Dec 11 2026). TEST ONLY.
   Layout is a guess at the Amazon pick list (header top-left, bag table left, overflow table right); the overlay places its badge by
   avoiding whatever text/images are actually on the page, so it does not depend on this exact layout.
   node make-sample-pdf.js [--logo] [--drop-header N] [--out file.pdf] [--dump routesheets-dump.txt] */
'use strict';
const fs = require('fs'), path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const DUMP = arg('dump', path.join(__dirname, 'routesheets-dump.txt'));
function readPages(file) {
  const t = fs.readFileSync(file, 'utf8').replace(/\uFFFD/g, 'fl');
  const parts = t.split(/\n-- (\d+) of (\d+) --\n/); const pages = [];
  for (let i = 0; i < parts.length - 2; i += 3) pages.push(parts[i].replace(/^\n+/, '').split('\n').map(s => s.replace(/\s+$/, '')).filter((s, k, arr) => s.length || false));
  return pages;
}
async function build(opts) {
  const pages = readPages(DUMP);
  const doc = await PDFDocument.create(), F = await doc.embedFont(StandardFonts.Helvetica), B = await doc.embedFont(StandardFonts.HelveticaBold);
  let logo = null;
  if (opts.logo) {
    /* small black/white checker "QR" PNG, drawn top-right on every page, to prove the badge steers around images */
    const { PNG } = (() => { try { return require('pngjs'); } catch (e) { return {}; } })();
    const sz = 33, bytes = Buffer.alloc(0); void sz; void bytes; void PNG;
    const rows = []; const n = 21; const cell = 3;
    for (let y = 0; y < n * cell; y++) { const r = Buffer.alloc(1 + n * cell * 3); r[0] = 0; for (let x = 0; x < n * cell; x++) { const on = (((x / cell | 0) * 7 + (y / cell | 0) * 13) % 5) < 2; const o = 1 + x * 3; r[o] = r[o + 1] = r[o + 2] = on ? 0 : 255; } rows.push(r); }
    const zlib = require('zlib'); const raw = Buffer.concat(rows);
    const crcT = (() => { const t = []; for (let n2 = 0; n2 < 256; n2++) { let c = n2; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n2] = c >>> 0; } return t; })();
    const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n * cell, 0); ihdr.writeUInt32BE(n * cell, 4); ihdr[8] = 8; ihdr[9] = 2;
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
    logo = await doc.embedPng(png);
  }
  pages.forEach((lines, idx) => {
    const pg = doc.addPage([612, 792]);
    if (!lines.length) return;                                   // blank page: nothing at all
    let drop = opts.dropHeader && opts.dropHeader.indexOf(idx + 1) >= 0;
    let y = 742, i = 0;
    const head = lines.slice(0, 4);
    if (!drop) {
      pg.drawText(head[0], { x: 36, y, size: 26, font: B }); y -= 24;
      pg.drawText(head[1], { x: 36, y, size: 14, font: B }); y -= 18;
      pg.drawText(head[2], { x: 36, y, size: 10, font: F }); y -= 26;
      pg.drawText(head[3], { x: 36, y, size: 13, font: B }); i = 4;
    } else { y -= 24 + 18 + 26; i = 4; /* continuation page: the header block is not repeated; the table just carries on */ }
    if (logo) pg.drawImage(logo, { x: 612 - 36 - 63, y: 792 - 36 - 63, width: 63, height: 63 });
    let y1 = y - 22, y2 = y - 22, col = 1, firstOverflow = true;
    pg.drawText('Sort Zone', { x: 36, y: y1, size: 9, font: B }); pg.drawText('Bag', { x: 100, y: y1, size: 9, font: B }); pg.drawText('Pkgs', { x: 290, y: y1, size: 9, font: B });
    y1 -= 14;
    for (; i < lines.length; i++) {
      const L = lines[i];
      if (/^Sort Zone\s+Bag/.test(L)) continue;
      if (/overflow$/.test(L)) { col = 2; pg.drawText(L, { x: 340, y: y - 0, size: 13, font: B }); pg.drawText('Sort Zone', { x: 340, y: y2, size: 9, font: B }); pg.drawText('Bag', { x: 404, y: y2, size: 9, font: B }); pg.drawText('Pkgs', { x: 520, y: y2, size: 9, font: B }); y2 -= 14; continue; }
      if (/^Sort Zone\s+Pkgs/.test(L)) continue;
      if (/^(Total|Commercial) Packages/.test(L)) { const [k, v] = L.split(/\s*\t\s*/); pg.drawText(k, { x: 340, y: y2 - 8, size: 11, font: B }); pg.drawText(v, { x: 520, y: y2 - 8, size: 11, font: B }); y2 -= 16; continue; }
      const c = L.split(/\s*\t\s*/);
      if (col === 1) { pg.drawText(c[0], { x: 36, y: y1, size: 9, font: F }); pg.drawText(c[1] || '', { x: 100, y: y1, size: 9, font: F }); pg.drawText(c[2] || '', { x: 170, y: y1, size: 9, font: F }); pg.drawText(c[3] || '', { x: 290, y: y1, size: 9, font: F }); y1 -= 12; }
      else { pg.drawText(c[0], { x: 340, y: y2, size: 9, font: F }); pg.drawText(c[1] || '', { x: 404, y: y2, size: 9, font: F }); pg.drawText(c[2] || '', { x: 520, y: y2, size: 9, font: F }); y2 -= 12; }
    }
  });
  return doc.save();
}
module.exports = { build, readPages };
if (require.main === module) build({ logo: a.includes('--logo'), dropHeader: arg('drop-header', '').split(',').filter(Boolean).map(Number) }).then(b => { const out = arg('out', path.join(__dirname, 'sample-route-sheets.pdf')); fs.writeFileSync(out, b); console.log('wrote', out, b.length, 'bytes'); });
