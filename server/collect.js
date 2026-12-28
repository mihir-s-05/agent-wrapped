import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises'
import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { run, uid, validId } from './discovery.js'
import { format, knownProvider } from './catalog.js'
import { validLocation } from './locations.mjs'

const compress = promisify(gzip),
  decompress = promisify(gunzip)
const cache = join(homedir(), '.agent-wrapped', 'sessions')
const inFlight = new Map(),
  inMemory = new Map()
const filename = (id) => join(cache, uid([format, id].join('/')) + '.gz')
const fingerprint = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{20}$/.test(s)
const validNumber = (n) => Number.isSafeInteger(n) && n >= 0
const validTime = (t) => validNumber(t) && t >= 946684800000 && t < 4102444800000
export class LocationError extends Error {}
function validEntry(item) {
  return (
    item?.mode === 'entry' &&
    knownProvider(item.provider) &&
    validTime(item.time) &&
    (item.tokens === null || validNumber(item.tokens)) &&
    typeof item.model === 'string' &&
    item.model.length <= 96 &&
    !/[\0-\x1f]/.test(item.model)
  )
}
const problems = {
  path: 'Enter an absolute path or a path starting with ~/.',
  broad: 'Choose a session folder inside that location.',
  empty: 'No matching files here. Choose a session file or a folder that contains one.',
  duplicate: 'The scanner already includes that location.',
  missing: 'Couldn’t open this location. Check the path and the selected computer.',
  read: 'No dated sessions found. Check the agent and file format.',
}
export function validate(snapshot) {
  const bad = () => {
    throw Error('Invalid scan')
  }
  if (
    snapshot?.format !== format ||
    (snapshot.id !== null && !validId(snapshot.id)) ||
    !Array.isArray(snapshot.files) ||
    (snapshot.turnFiles != null && !Array.isArray(snapshot.turnFiles)) ||
    !Array.isArray(snapshot.unchanged) ||
    (snapshot.locations != null &&
      (!Array.isArray(snapshot.locations) ||
        !snapshot.locations.every(
          (l) => (validLocation(l) || validEntry(l)) && /^[a-f0-9]{24}$/.test(l.key),
        ))) ||
    !validNumber(snapshot.unreadable) ||
    !validNumber(snapshot.legacy) ||
    (snapshot.cascadeArchives != null && !validNumber(snapshot.cascadeArchives)) ||
    !validTime(Date.parse(snapshot.readAt))
  )
    bad()
  if (
    snapshot.activity !== null &&
    (!Array.isArray(snapshot.activity) ||
      !snapshot.activity.every(
        (a) =>
          Array.isArray(a) &&
          a.length === 3 &&
          validTime(a[0]) &&
          fingerprint(a[1]) &&
          fingerprint(a[2]),
      ))
  )
    bad()
  if (
    snapshot.actions != null &&
    (!Array.isArray(snapshot.actions) ||
      !snapshot.actions.every(
        (row) =>
          Array.isArray(row) &&
          row.length === 3 &&
          validTime(row[0]) &&
          fingerprint(row[1]) &&
          [0, 1, 2, 3].includes(row[2]),
      ))
  )
    bad()
  for (const f of [...snapshot.files, ...(snapshot.turnFiles || [])]) {
    if (
      !fingerprint(f.key) ||
      !knownProvider(f.provider) ||
      typeof f.source !== 'string' ||
      !/^[a-z0-9:-]{1,42}$/.test(f.source) ||
      (f.undated != null && !validNumber(f.undated)) ||
      (f.observations != null &&
        (!Array.isArray(f.observations) ||
          !f.observations.every(
            (o) =>
              Array.isArray(o) &&
              o.length === 3 &&
              validTime(o[0]) &&
              fingerprint(o[1]) &&
              typeof o[2] === 'string' &&
              o[2].length <= 180,
          ))) ||
      !Array.isArray(f.events) ||
      ![f.invalid, f.inconsistent, f.approximate].every(validNumber)
    )
      bad()
    for (const event of f.events) {
      if (
        !Array.isArray(event) ||
        event.length < 8 ||
        event.length > 10 ||
        !validTime(event[0]) ||
        !fingerprint(event[1]) ||
        !fingerprint(event[2]) ||
        typeof event[3] !== 'string' ||
        event[3].length > 180 ||
        !event.slice(4).every(validNumber)
      )
        bad()
    }
  }
  return snapshot
}
export function info(snap) {
  if (!snap) return null
  const counts = {
    id: snap.id,
    readAt: snap.readAt,
    files: snap.files.filter((f) => f.source !== 'editor:other' && f.source !== 'manual').length,
    unreadable: snap.unreadable,
    legacy: snap.legacy,
    cascadeArchives: snap.cascadeArchives ?? 0,
    hasT3: snap.activity !== null,
    compressed: 0,
    invalid: 0,
    inconsistent: 0,
    approximate: 0,
    unknownCache: 0,
    undated: 0,
    providers: {},
    locations: snap.locations || [],
  }
  for (const f of snap.files) {
    if (f.source === 'manual') continue
    for (const event of f.events) if (event[8]) counts.unknownCache++
    if (f.compressed) counts.compressed++
    counts.undated += f.undated ?? 0
    for (const k of ['invalid', 'inconsistent', 'approximate']) counts[k] += f[k]
    if (f.source !== 'editor:other')
      counts.providers[f.provider] = (counts.providers[f.provider] || 0) + 1
  }
  return counts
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
  // Local exports from the previous release predate per-reader source tags.
  // A live remote scan must always match the installed scanner.
  if (allowEarlier && snapshot?.format === 4 && Array.isArray(snapshot.files)) {
    snapshot.format = format
    for (const f of snapshot.files) f.source = f.provider
  }
  // External data cannot create read instructions on this computer.
  delete snapshot.locations
  delete snapshot.via
  return validate(snapshot)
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
async function addEntry(old, { provider, time, tokens, model }) {
  if (!old) throw new LocationError('Scan this computer first.')
  const key = uid(JSON.stringify(['entry', old.id, provider, time, model, tokens]))
  if (old.locations?.some((item) => item.key === key))
    throw new LocationError('You already added this session.')
  const entry = { key, mode: 'entry', provider, time, tokens, model }
  const identity = key.slice(0, 20)
  const file = {
    key: identity,
    location: key,
    provider,
    source: 'manual',
    events: [],
    invalid: 0,
    inconsistent: 0,
    approximate: 0,
  }
  const label = model.trim() || 'unknown'
  if (tokens) file.events.push([time, identity, identity, label, 0, 0, 0, 0, 0, tokens])
  else file.observations = [[time, identity, label]]
  const next = { ...old, files: [...old.files, file], locations: [...(old.locations || []), entry] }
  await save(next, true)
  return info(next)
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
    const source = await readFile(new URL('../dist/scanner.mjs', import.meta.url), 'utf8')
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
    const snap = await unpack(raw)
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
