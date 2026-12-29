import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { harnesses } from './server/catalog.js'
import { logoPath } from './src/data.js'

// Bundle the complete, fixed set of marks. A visitor’s choice of agent or model
// must not be visible in requests to the static host.
function image(path) {
  const type = { '.png': 'png', '.svg': 'svg+xml', '.ico': 'x-icon' }[extname(path)]
  return 'data:image/' + type + ';base64,' + readFileSync('public' + path, 'base64')
}
const marks = { custom: image('/custom.svg') }
for (const id of Object.keys(harnesses)) marks[id] = image(logoPath(id))

export default defineConfig({
  base: './',
  publicDir: false,
  resolve: { conditions: ['pages', 'module', 'browser', 'production'] },
  define: { __AW_MARKS__: JSON.stringify(marks) },
  worker: { format: 'es' },
  build: {
    outDir: 'site',
    emptyOutDir: true,
    assetsInlineLimit: (file) => file.endsWith('.woff2'),
  },
})
