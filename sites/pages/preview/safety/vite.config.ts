import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: import.meta.dirname, base: './', plugins: [react(), tailwindcss()],
  build: { outDir: '../../dist-preview', emptyOutDir: true, modulePreload: false, minify: false, rollupOptions: { output: { entryFileNames: 'app.js', assetFileNames: 'app[extname]' } } },
})
