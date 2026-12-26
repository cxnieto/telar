import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: { build: { rollupOptions: { input: 'src/main/index.ts', output: { format: 'es' } } } },
  preload: { build: { rollupOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: { root: 'src/renderer', plugins: [react()], resolve: { alias: [{ find: /^monaco-vim$/, replacement: resolve('node_modules/monaco-vim/dist/index.mjs') }, { find: /^monaco-editor\/esm\/vs\/(.*?)(\.js)?$/, replacement: 'monaco-editor/$1.js' }] }, worker: { format: 'es' }, build: { target: 'esnext', chunkSizeWarningLimit: 9000, rollupOptions: { input: 'src/renderer/index.html' } } }
})
