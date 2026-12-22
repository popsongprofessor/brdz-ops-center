// Fold dist-preview into one self-contained page: node preview/safety/inline.mjs
import { readFileSync, writeFileSync } from 'node:fs'
const d = new URL('../../dist-preview/', import.meta.url), read = (f) => readFileSync(new URL(f, d), 'utf8')
const js = read('app.js').replace(/<\/script/gi, '<\\/script'), css = read('app.css')
writeFileSync(new URL('one.html', d), read('index.html')
  .replace(/\s*<script type="module"[^>]*><\/script>/, '')
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
  .replace('</body>', () => `<script type="module">${js}</script></body>`))
