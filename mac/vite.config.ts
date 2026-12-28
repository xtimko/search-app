import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Только страница «Наличие» — без основного сайта.
const root = path.resolve(__dirname, '../frontend')
export default defineConfig({
  root,
  publicDir: false,
  plugins: [react()],
  build: { outDir: path.resolve(__dirname, 'build/web'), emptyOutDir: true, target: 'safari17', modulePreload: false, rollupOptions: { input: path.join(root, 'sklad.html') } },
})
