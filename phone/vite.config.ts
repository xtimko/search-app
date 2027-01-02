import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Список файлов и версия для работы без интернета.
const offline: Plugin = {
  name: 'offline',
  apply: 'build',
  generateBundle(_, bundle) {
    const pub = path.join(__dirname, 'public')
    const files = ['./', ...Object.keys(bundle).filter((f) => f !== 'index.html' && !/vietnamese|greek/.test(f)), ...readdirSync(pub)].map((f) => (f === './' ? f : `./${f}`))
    const hash = createHash('sha1').update(files.join()).update(readFileSync(path.join(__dirname, 'index.html')))
    for (const f of readdirSync(pub)) hash.update(readFileSync(path.join(pub, f)))
    const code = readFileSync(path.join(__dirname, 'src/sw.js'), 'utf8')
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: code.replace('= __FILES__', `= ${JSON.stringify(files)}`).replace('shell-__VERSION__', `shell-${hash.update(code).digest('hex').slice(0, 10)}`) })
  },
}

export default defineConfig({
  root: __dirname,
  base: './',
  plugins: [react(), offline],
  build: { outDir: path.join(__dirname, 'dist'), emptyOutDir: true, target: 'safari16.4', modulePreload: false },
})
