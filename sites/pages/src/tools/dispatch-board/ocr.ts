/* Text recognition for image-only route sheets (Amazon's pick lists have no text layer). Same pinned Tesseract.js build and
   English data as Grok's Van Affinity page, loaded from the CDN only when a PDF needs it. The PDF is drawn to a canvas and read
   in this browser; it is never uploaded. One worker, kept for the session. */
const TESS_V = '5.1.1'
const TESS = {
  js: [`https://cdn.jsdelivr.net/npm/tesseract.js@${TESS_V}/dist/tesseract.min.js`, `https://unpkg.com/tesseract.js@${TESS_V}/dist/tesseract.min.js`],
  worker: `https://cdn.jsdelivr.net/npm/tesseract.js@${TESS_V}/dist/worker.min.js`,
  core: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
  lang: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int',
}

interface TessWord { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }
interface TessWorker {
  setParameters(p: Record<string, string>): Promise<unknown>
  recognize(c: HTMLCanvasElement): Promise<{ data: { text?: string; confidence?: number; words?: TessWord[] } }>
}
interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number }
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> }
}
interface Img { w: number; h: number; scale: number; gray: Uint8Array | null; canvas: HTMLCanvasElement | null }
interface Rect { left: number; top: number; width: number; height: number }

function loadScript(urls: string[]): Promise<void> {
  return urls.reduce<Promise<void>>((prev, url) => prev.catch(() => new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = url
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => { s.remove(); reject(new Error(`could not load ${url}`)) }
    document.head.appendChild(s)
  })), Promise.reject(new Error('start')))
}

function engine(worker: TessWorker) {
  let mode = ''
  return {
    async render(pg: PdfPage, _pageNo: number, scale: number): Promise<Img> {
      const vp = pg.getViewport({ scale })
      const c = document.createElement('canvas')
      c.width = Math.ceil(vp.width)
      c.height = Math.ceil(vp.height)
      const ctx = c.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('no canvas')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, c.width, c.height)
      await pg.render({ canvasContext: ctx, viewport: vp }).promise
      const d = ctx.getImageData(0, 0, c.width, c.height).data
      const g = new Uint8Array(c.width * c.height)
      for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000
      return { w: c.width, h: c.height, scale, gray: g, canvas: c }
    },
    async recognize(img: Img, rect: Rect, kind: string, whitelist?: string) {
      const c = document.createElement('canvas')
      c.width = rect.width
      c.height = rect.height
      const cx = c.getContext('2d')
      if (!cx || !img.canvas) throw new Error('no canvas')
      cx.fillStyle = '#fff'
      cx.fillRect(0, 0, c.width, c.height)
      cx.drawImage(img.canvas, rect.left, rect.top, rect.width, rect.height, 0, 0, rect.width, rect.height)
      const want = kind === 'line' ? `7|${whitelist || ''}` : '3|'
      if (want !== mode) {
        await worker.setParameters({ tessedit_pageseg_mode: kind === 'line' ? '7' : '3', tessedit_char_whitelist: kind === 'line' ? (whitelist || '') : '' })
        mode = want
      }
      const r = await worker.recognize(c)
      c.width = c.height = 0
      return {
        text: r.data.text || '',
        conf: r.data.confidence || 0,
        words: (r.data.words || []).map((w) => ({ text: w.text, conf: w.confidence, x0: w.bbox.x0 + rect.left, y0: w.bbox.y0 + rect.top, x1: w.bbox.x1 + rect.left, y1: w.bbox.y1 + rect.top })),
      }
    },
    release(img: Img) { if (img.canvas) { img.canvas.width = img.canvas.height = 0; img.canvas = null; img.gray = null } },
  }
}

let ocrP: Promise<ReturnType<typeof engine>> | null = null

export function loadOcr() {
  if (ocrP) return ocrP
  const w = window as unknown as { Tesseract?: { createWorker(lang: string, oem: number, opts: Record<string, unknown>): Promise<TessWorker> } }
  ocrP = (w.Tesseract ? Promise.resolve() : loadScript(TESS.js)).then(() => {
    if (!w.Tesseract) throw new Error('missing')
    return w.Tesseract.createWorker('eng', 1, { workerPath: TESS.worker, corePath: TESS.core, langPath: TESS.lang, gzip: true })
  }).then(engine, () => { ocrP = null; throw new Error('Text recognition did not load. Check the connection and try again.') })
  return ocrP
}
