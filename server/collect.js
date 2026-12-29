import { gunzip, zstdDecompress } from 'node:zlib'
import { promisify } from 'node:util'
import { asset } from './assets.js'
import { run, uid } from './discovery.js'
import { externalSnapshot, LocationError } from './snapshot.js'
import { validLocation } from './formats.js'
export { info, validate, LocationError } from './snapshot.js'

const decompress = promisify(gunzip)
const decodeLive = promisify(zstdDecompress)
const maxOutputLength = 384 * 1024 * 1024
const problems = {
  path: 'Enter an absolute path or a path starting with ~/.',
  broad: 'Choose a session folder inside that location.',
  empty: 'No matching files here. Choose a session file or a folder that contains one.',
  duplicate: 'The scanner already includes that location.',
  missing: 'Couldn’t open this location. Check the path and the selected computer.',
  read: 'No dated sessions found. Check the agent and file format.',
}
export async function unpack(raw, allowEarlier = false) {
  const snapshot = JSON.parse(await decompress(Buffer.from(raw, 'base64'), { maxOutputLength }))
  return externalSnapshot(snapshot, allowEarlier)
}
// Live scans end with the metadata for every file in discovery order.
// Resolve each earlier event block exactly once before validating the scan.
export async function receiveScan(raw) {
  const blocks = JSON.parse(await decodeLive(Buffer.from(raw, 'base64'), { maxOutputLength }))
  if (!Array.isArray(blocks)) throw Error('Invalid scan')
  const report = blocks.pop()
  if (!Array.isArray(report?.files)) throw Error('Invalid scan')
  let remaining = blocks.length
  for (const file of report.files) {
    const index = file?.events
    if (Array.isArray(index)) continue
    if (!Number.isSafeInteger(index) || !Array.isArray(blocks[index])) throw Error('Invalid scan')
    file.events = blocks[index]
    blocks[index] = null
    remaining--
  }
  if (remaining) throw Error('Invalid scan')
  return externalSnapshot(report)
}
const posixNode = `export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if command -v node >/dev/null; then exec node --no-warnings --input-type=module -; fi
for n in "$HOME"/.nvm/versions/node/*/bin/node; do [ -x "$n" ] && bin="$n"; done
if [ -n "$bin" ]; then exec "$bin" --no-warnings --input-type=module -; fi
echo 'Node missing' >&2; exit 127`
export function safeError(err, remote) {
  const msg = String(err.message)
  if (/Host key verification|host identification has changed/i.test(msg))
    return 'SSH couldn’t verify the host key. Check the machine in your SSH client.'
  if (/Permission denied|Authentication failed/i.test(msg))
    return 'SSH needs an authorized key for this machine.'
  if (
    /Timed out|refused|route to host|connection (reset|closed)|unreachable|resolve hostname/i.test(msg)
  )
    return 'The machine didn’t answer. Check its connection and try again.'
  if (/Environment mismatch/.test(msg))
    return 'The machine does not match this T3 environment. Choose another SSH host.'
  if (/Node missing|not recognized|createZstd|node:sqlite/i.test(msg))
    return 'The scanner needs Node.js 22.16 or newer on this machine.'
  return remote
    ? 'Couldn’t scan over SSH. Check the host, operating system and Node installation.'
    : 'Couldn’t read the local session folders.'
}
export async function scanHost(route, options, onProgress) {
  // Give the bundled scanner a real module URL so its workers can load it
  // even over SSH. Only the shipped code goes in the URL, never scan inputs.
  const source = (await asset('scanner.mjs')).toString('base64')
  // Keep the error message at the start of stderr. An uncaught stack
  // would print the entire module URL before the actual failure.
  const input = `try {
  const { sendScan } = await import('data:text/javascript;base64,${source}')
  await sendScan(${JSON.stringify(options)}, ${!!onProgress} && ((done, total) => console.error('AW', done, total)))
} catch (error) {
  console.error(String(error.message).slice(0, 512))
  process.exitCode = 1
}\n`
  const config = { input, timeout: 360000, limit: 128 * 1024 * 1024, onProgress }
  const raw = route
    ? await run(
        'ssh',
        [
          '-T',
          '-o',
          'BatchMode=yes',
          '-o',
          'StrictHostKeyChecking=yes',
          '-o',
          'ClearAllForwardings=yes',
          '-o',
          'ForwardAgent=no',
          '-o',
          'ConnectTimeout=7',
          '--',
          route.name,
          route.os === 'windows' ? 'node --no-warnings --input-type=module -' : posixNode,
        ],
        config,
      )
    : await run(process.execPath, ['--no-warnings', '--input-type=module', '-'], config)
  return receiveScan(raw)
}

// The caller supplies the paths selected in this tab. Nothing from one
// request is used to answer a later request, even for the same device.
export async function collect({ env, route, locations = [], add, onProgress }) {
  if (!env?.local && !route) throw Error('Select a machine.')
  if (env?.local && route) throw Error('Unexpected machine.')
  if (!Array.isArray(locations) || (!env && (locations.length || add)))
    throw new LocationError('Choose a computer before adding folders.')
  const paths = []
  for (const item of add ? [...locations, add] : locations) {
    if (!validLocation(item)) throw new LocationError('Choose an agent, a computer and a valid path.')
    const { provider, mode, path } = item
    const key = uid(JSON.stringify([provider, mode, path]))
    if (paths.some((p) => p.key === key)) throw new LocationError(problems.duplicate)
    paths.push({ provider, mode, path, key })
  }
  const withoutT3 = env?.local ? env.id === 'local-host' : env?.id === 'peer-' + route?.key
  const snap = await scanHost(
    route,
    { expected: withoutT3 ? null : env?.id, locations: paths },
    onProgress,
  )
  snap.id = snap.id || (env?.local ? 'local-host' : 'peer-' + route.key)
  if (env && snap.id !== env.id) throw Error('Environment mismatch')
  if (snap.unchanged.length) throw Error('Incomplete snapshot')
  snap.files.sort((a, b) => a.key.localeCompare(b.key))
  const found = new Map()
  for (const f of snap.files) {
    if (f.location && (f.events.length || f.observations?.length || f.spans?.length))
      found.set(f.location, (found.get(f.location) ?? 0) + 1)
  }
  snap.locations = paths.map((l) => {
    const files = found.get(l.key) ?? 0
    const status = snap.locationStatus?.[l.key]
    const problem = files ? '' : Object.hasOwn(problems, status) ? problems[status] : problems.read
    return { ...l, files, problem }
  })
  delete snap.locationStatus
  if (add && snap.locations.at(-1).problem) throw new LocationError(snap.locations.at(-1).problem)
  return snap
}
