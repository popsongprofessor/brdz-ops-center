/* Node stand-in for the browser's text recognition engine (tests only): pdftoppm renders the page like pdf.js does in the browser,
   tesseract.js (same pinned 5.1.1 + eng 4.0.0_best_int as the page) reads crops. Same interface as the page's engine. */
'use strict';
const T = require('tesseract.js'), cp = require('child_process'), path = require('path');
function parsePgm(buf) {
  let pos = 0; const tok = () => { while (/\s/.test(String.fromCharCode(buf[pos]))) pos++; if (buf[pos] === 35) { while (buf[pos] !== 10) pos++; return tok(); } let s = ''; while (!/\s/.test(String.fromCharCode(buf[pos]))) s += String.fromCharCode(buf[pos++]); return s; };
  if (tok() !== 'P5') throw new Error('not P5'); const w = +tok(), h = +tok(); tok(); pos++;
  return { w, h, gray: new Uint8Array(buf.buffer, buf.byteOffset + pos, w * h) };
}
function pgm(gray, w, rect) {
  const head = Buffer.from('P5\n' + rect.width + ' ' + rect.height + '\n255\n'), body = Buffer.alloc(rect.width * rect.height);
  for (let y = 0; y < rect.height; y++) body.set(gray.subarray((rect.top + y) * w + rect.left, (rect.top + y) * w + rect.left + rect.width), y * rect.width);
  return Buffer.concat([head, body]);
}
async function create(pdfPath) {
  const D = path.dirname(require.resolve('@tesseract.js-data/eng/package.json'));
  const worker = await T.createWorker('eng', 1, { langPath: path.join(D, '4.0.0_best_int'), gzip: true, cacheMethod: 'none' });
  let mode = '';
  return {
    calls: 0,
    async render(pg, pageNo, scale) {
      const out = cp.execFileSync('pdftoppm', ['-r', String(72 * scale), '-gray', '-f', String(pageNo), '-l', String(pageNo), pdfPath], { maxBuffer: 1 << 28 });
      const p = parsePgm(out); return { w: p.w, h: p.h, scale, gray: p.gray };
    },
    async recognize(img, rect, kind, whitelist) {
      this.calls++;
      const want = kind === 'line' ? '7|' + (whitelist || '') : '3|';
      if (want !== mode) { await worker.setParameters({ tessedit_pageseg_mode: kind === 'line' ? '7' : '3', tessedit_char_whitelist: kind === 'line' ? (whitelist || '') : '' }); mode = want; }
      const r = await worker.recognize(pgm(img.gray, img.w, rect));
      return { text: r.data.text || '', conf: r.data.confidence || 0, words: (r.data.words || []).map(w => ({ text: w.text, conf: w.confidence, x0: w.bbox.x0 + rect.left, y0: w.bbox.y0 + rect.top, x1: w.bbox.x1 + rect.left, y1: w.bbox.y1 + rect.top })) };
    },
    release() {},
    terminate() { return worker.terminate(); }
  };
}
module.exports = { create };
