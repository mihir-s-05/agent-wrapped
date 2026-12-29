import { readFile, writeFile, copyFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'rolldown'
import { unzipSync } from 'fflate'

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

// A single download for the website. Embed exactly the assets already allowed
// into the portable ZIP. It runs with stock Node and never installs packages.
const zip = unzipSync(await readFile('site/Agent-Wrapped.zip'))
const distPrefix = 'Agent Wrapped/dist/'
const assets = Object.fromEntries(
  Object.entries(zip)
    .filter(([name]) => name.startsWith(distPrefix))
    .map(([name, bytes]) => [name.slice(distPrefix.length), Buffer.from(bytes).toString('base64')]),
)
const { homepage } = JSON.parse(await readFile('package.json', 'utf8'))
const bundled = [
  'export const standalone = true',
  'export const website = ' + JSON.stringify(homepage),
  'const files = ' + JSON.stringify(assets),
  "export function asset(name){if(!Object.hasOwn(files,name)) throw Object.assign(Error('Not found'),{code:'ENOENT'}); return Buffer.from(files[name],'base64')}",
].join('\n')
const banner = ['Agent Wrapped companion. Run with Node.js 22.16 or newer.', ...notices]
  .join('\n')
  .split('\n')
  .map((line) => '// ' + line)
  .join('\n')
await build({
  input: 'server/index.js',
  platform: 'node',
  external: ['vite'],
  plugins: [
    {
      name: 'companion-assets',
      load(id) {
        if (resolve(id) === resolve('server/assets.js')) return bundled
      },
    },
  ],
  output: { format: 'esm', file: 'site/companion.mjs', banner },
})
