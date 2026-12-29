import { asset } from './assets.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises'
import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { run, uid, validId } from './discovery.js'
import { format } from './catalog.js'
import { info, validate, externalSnapshot, validEntry, withEntry, LocationError } from './snapshot.js'
import { validLocation } from './formats.js'
export { info, validate, LocationError } from './snapshot.js'

const compress = promisify(gzip),
  decompress = promisify(gunzip)
const cache = join(homedir(), '.agent-wrapped', 'sessions')
const inFlight = new Map(),
  inMemory = new Map()
const filename = (id) => join(cache, uid([format, id].join('/')) + '.gz')
const problems = {
  path: 'Enter an absolute path or a path starting with ~/.',
  broad: 'Choose a session folder inside that location.',
  empty: 'No matching files here. Choose a session file or a folder that contains one.',
  duplicate: 'The scanner already includes that location.',
  missing: 'Couldn’t open this location. Check the path and the selected computer.',
  read: 'No dated sessions found. Check the agent and file format.',
}
export async function cached(id) {
  if (inMemory.has(id)) return inMemory.get(id)
  try {
    const snap = validate(JSON.parse(await decompress(await readFile(filename(id)))))
    if (snap.id === id) {
      inMemory.set(id, snap)
      return snap
    }
  } catch {
    /* Missing or outdated cache. */
  }
  return null
}
export async function save(snap, requireWrite = false) {
  const file = filename(snap.id)
  const tmp = file + '.' + process.pid + '.' + Math.random().toString(36).slice(2)
  try {
    await mkdir(cache, { recursive: true, mode: 0o700 })
    await writeFile(tmp, await compress(JSON.stringify(snap), { level: 2 }), { mode: 0o600 })
    await rename(tmp, file)
  } catch {
    await unlink(tmp).catch(() => {})
    if (requireWrite)
      throw new LocationError('Couldn’t save the change. Check permissions for ~/.agent-wrapped.')
  }
  inMemory.set(snap.id, snap)
}
export async function unpack(raw, allowEarlier = false) {
  const snapshot = JSON.parse(
    await decompress(Buffer.from(raw, 'base64'), { maxOutputLength: 384 * 1024 * 1024 }),
  )
  return externalSnapshot(snapshot, allowEarlier)
}
export async function importSnapshot(raw) {
  const snap = await unpack(raw, true)
  if (snap.unchanged.length) throw Error('Incomplete snapshot')
  // Keep imported files separate from live caches, including for the same machine.
  snap.id = 'import-' + uid(raw)
  inMemory.set(snap.id, snap)
  return info(snap)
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
  if (/Node missing|not recognized|createZstdDecompress|node:sqlite/i.test(msg))
    return 'The scanner needs Node.js 22.16 or newer on this machine.'
  return remote
    ? 'Couldn’t scan over SSH. Check the host, operating system and Node installation.'
    : 'Couldn’t read the local session folders.'
}
// Removing a location works even while the machine is offline. The session
// files are read-only and the cache assigns each file to a single location.
export async function forgetLocation(id, locationKey) {
  if (!validId(id) || inFlight.has(id))
    throw new LocationError('Wait for the scan to finish and try again.')
  const task = (async () => {
    const old = await cached(id)
    if (!old?.locations?.some((l) => l.key === locationKey))
      throw new LocationError('Location no longer listed. Refresh and try again.')
    const snap = {
      ...old,
      files: old.files.filter((f) => f.location !== locationKey),
      locations: old.locations.filter((l) => l.key !== locationKey),
    }
    await save(snap, true)
    return info(snap)
  })().finally(() => inFlight.delete(id))
  inFlight.set(id, task)
  return task
}

// Entries supplied by the user belong to this recap. They stay on the
// computer running the app, even if the selected environment uses SSH.
async function addEntry(old, add) {
  const next = withEntry(old, add, uid)
  await save(next, true)
  return info(next)
}

// The companion requests a fresh scan. Only the local app supplies cache keys
// or previously saved locations.
export async function scanHost(route, options) {
  const source = (await asset('scanner.mjs')).toString('utf8')
  const input = source + '\nawait printScan(' + JSON.stringify(options) + ')\n'
  const config = { input, timeout: 360000, limit: 128 * 1024 * 1024 }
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
  return unpack(raw)
}

export function collect({ env, route, add }) {
  if (!env?.local && !route) throw Error('Select a machine.')
  if (env?.local && route) throw Error('Unexpected machine.')
  const key = env?.id || 'connect/' + route.key
  if (add && (!env || !(validLocation(add) || validEntry(add))))
    throw new LocationError('Choose an agent, a computer and a valid path.')
  if (add && inFlight.has(key)) throw new LocationError('Wait for this computer to finish scanning.')
  if (inFlight.has(key)) return inFlight.get(key)
  const task = (async () => {
    const old = env ? await cached(env.id) : null
    if (add?.mode === 'entry') return addEntry(old, add)
    const entries = (old?.locations || []).filter(validEntry)
    const locations = (old?.locations || [])
      .filter(validLocation)
      .map(({ provider, mode, path, key }) => ({
        provider,
        mode,
        path,
        key,
      }))
    if (add) {
      const { provider, mode, path } = add
      const item = { provider, mode, path, key: uid(JSON.stringify([provider, mode, path])) }
      if (locations.some((l) => l.key === item.key)) throw new LocationError(problems.duplicate)
      locations.push(item)
    }
    const previous = new Map(old?.files.filter((f) => f.source !== 'manual').map((f) => [f.key, f]))
    const withoutT3 = env?.local ? env.id === 'local-host' : env?.id === 'peer-' + route?.key
    const options = { known: [...previous.keys()], expected: withoutT3 ? null : env?.id, locations }
    const snap = await scanHost(route, options)
    snap.id = snap.id || (env?.local ? 'local-host' : 'peer-' + route.key)
    if (env && snap.id !== env.id) throw Error('Environment mismatch')
    if (!env) {
      // Direct Tailscale connections learn the environment ID on first contact.
      // Only restore custom paths over a previously verified route.
      const last = await cached(snap.id)
      if (last?.locations?.length) {
        if (last.via !== route.key) throw Error('Environment mismatch')
        return collect({ env: { id: snap.id }, route })
      }
    }
    if (route) snap.via = route.key
    for (const key of snap.unchanged) {
      if (!previous.has(key)) throw Error('Missing cache record')
      snap.files.push(previous.get(key))
    }
    snap.unchanged = []
    snap.files.sort((a, b) => a.key.localeCompare(b.key))
    const found = new Map()
    for (const f of snap.files) {
      if (f.location && (f.events.length || f.observations?.length))
        found.set(f.location, (found.get(f.location) ?? 0) + 1)
    }
    snap.locations = [
      ...entries,
      ...locations.map((l) => {
        const files = found.get(l.key) ?? 0
        const status = snap.locationStatus?.[l.key]
        const problem = files ? '' : Object.hasOwn(problems, status) ? problems[status] : problems.read
        return { ...l, files, problem }
      }),
    ]
    if (entries.length) snap.files.push(...old.files.filter((f) => f.source === 'manual'))
    delete snap.locationStatus
    if (add && snap.locations.at(-1).problem) throw new LocationError(snap.locations.at(-1).problem)
    await save(snap, !!add)
    return info(snap)
  })().finally(() => inFlight.delete(key))
  inFlight.set(key, task)
  return task
}
