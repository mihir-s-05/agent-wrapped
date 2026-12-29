import { readFile, writeFile, copyFile } from 'node:fs/promises'
import { join } from 'node:path'

// Never copy the project directory, a session cache, or a user's exports.
await copyFile('public/mark.svg', 'site/mark.svg')
await copyFile('dist/scanner.mjs', 'site/scanner.mjs')
await copyFile('release/Agent-Wrapped.zip', 'site/Agent-Wrapped.zip')
await writeFile('site/.nojekyll', '')
const policy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  'connect-src data:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')
const html = (await readFile('site/index.html', 'utf8'))
  .replace('href="/mark.svg"', 'href="./mark.svg"')
  .replace(
    '<head>',
    '<head>\n    <meta http-equiv="Content-Security-Policy" content="' +
      policy +
      '" />\n    <meta name="referrer" content="no-referrer" />',
  )
await writeFile('site/index.html', html)
const notices = [
  await readFile('docs/credits.md', 'utf8'),
  await readFile('licenses/octicons.txt', 'utf8'),
]
for (const dep of [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource-variable/inter',
  'sql.js',
  'fzstd',
  '@noble/hashes',
  'buffer',
  'ieee754',
  'base64-js',
  'path-browserify',
]) {
  notices.push(dep + '\n' + (await readFile(join('node_modules', dep, 'LICENSE'), 'utf8')))
}
await writeFile('site/credits.txt', notices.join('\n\n'))
