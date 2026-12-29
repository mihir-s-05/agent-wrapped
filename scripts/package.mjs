import { zipSync, strToU8 } from 'fflate'
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { harnesses } from '../server/catalog.js'
import { logoPath } from '../src/data.js'

const bundle = {}
const prefix = 'Agent Wrapped/'
function add(name, data, executable = false) {
  bundle[prefix + name] = [
    typeof data === 'string' ? strToU8(data) : data,
    { os: 3, mtime: new Date(2000, 0, 1), attrs: (executable ? 0o100755 : 0o100644) << 16 },
  ]
}
for (const file of [
  'README.md',
  'docs/banner.png',
  'docs/guide.md',
  'docs/sources.md',
  'docs/credits.md',
  'src/data.js',
  'server/index.js',
  'server/assets.js',
  'server/companion.js',
  'server/collect.js',
  'server/calendar.js',
  'server/work.js',
  'server/formats.js',
  'server/snapshot.js',
  'server/reconcile.js',
  'server/catalog.js',
  'licenses/octicons.txt',
  'dist/scanner.mjs',
  'server/discovery.js',
  'server/locations.mjs',
]) {
  add(file, await readFile(file))
}
// Only ship the app and its registered marks. A personal card or export
// accidentally saved in dist must never make it into the portable release.
const assets = new Set([
  '/index.html',
  '/mark.svg',
  '/custom.svg',
  '/marks/t3.png',
  ...Object.keys(harnesses).map(logoPath),
])
for (const entry of await readdir('dist/assets', { withFileTypes: true })) {
  if (
    entry.isFile() &&
    /^(index-[-\w]+\.(?:css|js)|localWorker-[-\w]+\.js|inter-[-\w]+\.woff2)$/.test(entry.name)
  )
    assets.add('/assets/' + entry.name)
}
for (const name of assets) {
  const path = 'dist' + name
  add(path, await readFile(path))
}
const { name, version, engines, homepage } = JSON.parse(await readFile('package.json', 'utf8'))
add(
  'package.json',
  JSON.stringify(
    {
      name,
      homepage,
      version,
      engines,
      type: 'module',
      private: true,
      scripts: { start: 'node server/index.js --open' },
    },
    null,
    2,
  ),
)
const launch = `#!/bin/sh
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  for bin in "$HOME"/.nvm/versions/node/*/bin; do [ -x "$bin/node" ] && PATH="$bin:$PATH"; done
fi
if ! command -v node >/dev/null; then
  echo "Agent Wrapped requires Node.js 22.16 or later. Download it at https://nodejs.org/"
  read -r reply
  exit 1
fi
exec node server/index.js --open
`
add('Start on macOS.command', launch, true)
add('Start on Linux.sh', launch, true)
add(
  'Start on Windows.cmd',
  '@echo off\r\ncd /d "%~dp0"\r\nnode server/index.js --open\r\nif errorlevel 1 pause\r\n',
)
for (const dep of [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource-variable/inter',
  '@noble/hashes',
  'buffer',
  'base64-js',
  'ieee754',
]) {
  add('licenses/' + dep.replace('/', '-') + '.txt', await readFile(join('node_modules', dep, 'LICENSE')))
}
await mkdir('release', { recursive: true })
await writeFile('release/Agent-Wrapped.zip', zipSync(bundle))
console.log('Created release/Agent-Wrapped.zip')
