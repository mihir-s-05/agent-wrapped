import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { validId } from './catalog.js'

export const windows = process.platform === 'win32'
export const base = process.env.T3CODE_HOME || join(homedir(), '.t3')
export const dir = join(base, 'userdata')
export const uid = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24)
export { validId } from './catalog.js'
export function run(
  file,
  args,
  { input = '', timeout = 45000, limit = 24 * 1024 * 1024, onProgress } = {},
) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, timeout })
    const chunks = []
    let length = 0,
      stderr = ''
    child.stdout.on('data', (b) => {
      length += b.length
      if (length <= limit) chunks.push(b)
      else child.kill()
    })
    let partial = ''
    child.stderr.on('data', (b) => {
      if (!onProgress) {
        if (stderr.length < 2000) stderr += b.toString().slice(0, 2000)
        return
      }
      // SSH may split a line between packets. Only forward file counts.
      const lines = (partial + b.toString()).split(/\r?\n/)
      partial = lines.pop().slice(0, 2000)
      for (const line of lines) {
        const count = /^AW (\d{1,9}) (\d{1,9})$/.exec(line)
        if (count && +count[1] <= +count[2]) onProgress({ done: +count[1], total: +count[2] })
        else if (stderr.length < 2000) stderr += line.slice(0, 2000) + '\n'
      }
    })
    child.stdin.on('error', () => {})
    child.on('error', reject)
    child.on('close', (code, signal) => {
      if (code === 0 && length <= limit)
        resolve(
          Buffer.concat(chunks)
            .toString()
            .replace(/^\uFEFF/, '')
            .trim(),
        )
      else reject(Error(signal ? 'Timed out' : stderr + partial || 'Command unavailable'))
    })
    child.stdin.end(input)
  })
}
export function t3(args, timeout) {
  const cli = join(base, 'bin', windows ? 't3.cmd' : 't3')
  if (windows) {
    // T3 discovery uses fixed commands with no browser input.
    const file = existsSync(cli) ? cli : 't3'
    return run('cmd.exe', ['/d', '/c', file, ...args], { timeout })
  }
  const alt = join(homedir(), '.local', 'bin', 't3')
  return run(existsSync(cli) ? cli : existsSync(alt) ? alt : 't3', args, { timeout })
}
const safeHost = (s) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,252}$/.test(s)
export function sshAliases(file) {
  let names = []
  const result = []
  for (const line of file.split(/\r?\n/)) {
    const [field, ...args] = line
      .trim()
      .replace(/\s*#.*$/, '')
      .replace(/^(\w+)\s*=\s*/, '$1 ')
      .split(/\s+/)
    const key = field.toLowerCase()
    if (key === 'host' || key === 'match') {
      names = key === 'host' ? args.filter(safeHost).map((name) => ({ name })) : []
      result.push(...names)
    } else if (key === 'hostname' || key === 'port') {
      for (const item of names) item[key] = args[0]
    }
  }
  return result
}
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')
export function routesFor(status, aliases) {
  const routes = []
  const known = new Set()
  function add(name, os, label, tail, online, match) {
    if (!safeHost(name) || known.has(name)) return
    known.add(name)
    routes.push({ key: uid(name), name, os, label, tail, online, match })
  }
  for (const peer of Object.values(status?.Peer || {})) {
    if (!['windows', 'macOS', 'linux', 'darwin', 'freebsd'].includes(peer.OS)) continue
    const addr = peer.TailscaleIPs?.find((s) => /^100\.\d+\.\d+\.\d+$/.test(s))
    if (!addr) continue
    const dns = peer.DNSName?.split('.')[0] || peer.HostName
    const matching = aliases.filter((a) =>
      [addr, dns, peer.DNSName?.replace(/\.$/, '')].includes(a.hostname || a.name),
    )
    const normal = matching.filter((a) => !a.port || a.port === '22')
    const key = normal[0]?.name || addr
    add(key, peer.OS, peer.HostName, true, peer.Online, [
      peer.HostName,
      dns,
      ...normal.map((x) => x.name),
    ])
    normal.forEach((a) => known.add(a.name))
    const ports = new Set()
    for (const alias of matching.filter((a) => a.port && a.port !== '22')) {
      if (ports.has(alias.port)) continue
      const options = matching.filter((a) => a.port === alias.port).map((a) => a.name)
      const isWSL = options.some((x) => /wsl/i.test(x))
      add(
        alias.name,
        isWSL ? 'linux' : peer.OS,
        isWSL ? peer.HostName + ' WSL' : alias.name,
        true,
        peer.Online,
        options,
      )
      options.forEach((n) => known.add(n))
      ports.add(alias.port)
    }
  }
  for (const a of aliases)
    add(a.name, /windows/i.test(a.name) ? 'windows' : 'linux', a.name, false, undefined, [a.name])
  return routes
}
export function matchRoute(label, routes) {
  const matches = routes.filter((r) => r.match.some((n) => slug(n) && slug(n) === slug(label)))
  return matches.length === 1 ? matches[0].key : null
}
async function peers() {
  const exe =
    process.env.AW_TAILSCALE_BIN ||
    [
      '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
      join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'),
    ].find(existsSync) ||
    'tailscale'
  return JSON.parse(await run(exe, ['status', '--json'], { timeout: 5000 }))
}
async function links() {
  try {
    return JSON.parse(await t3(['environment', 'list', '--json'], 8500))
  } catch {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(dir, 'statev2.sqlite'), { readOnly: true })
    try {
      return db
        .prepare(
          'SELECT environment_id AS environmentId,label,expires_at AS expiresAt FROM peer_environment_links',
        )
        .all()
    } finally {
      db.close()
    }
  }
}
export async function localId() {
  const id = await readFile(join(dir, 'environment-id'), 'utf8')
    .then((s) => s.trim())
    .catch(() => null)
  return validId(id) ? id : 'local-host'
}
export async function discover() {
  const [id, label, linked, status, config] = await Promise.all([
    localId(),
    t3(['environment', 'name'], 6000)
      .then((n) => n.replace(/ \(the machine name\)$/, ''))
      .catch(() => hostname()),
    links().catch(() => null),
    peers().catch(() => null),
    readFile(join(homedir(), '.ssh', 'config'), 'utf8').catch(() => ''),
  ])
  const routes = routesFor(status, sshAliases(config))
  const environments = [{ id, label, local: true, os: process.platform }]
  for (const { environmentId, label, expiresAt } of linked || []) {
    if (
      !validId(environmentId) ||
      typeof label !== 'string' ||
      environments.some((e) => e.id === environmentId)
    )
      continue
    const expired = Date.parse(expiresAt) < Date.now()
    // Automatic SSH is limited to a matching linked machine on the local tailnet.
    const route = expired
      ? null
      : matchRoute(
          label,
          routes.filter((r) => r.tail),
        )
    environments.push({
      id: environmentId,
      label,
      route,
      expired,
      os: routes.find((r) => r.key === route)?.os,
    })
  }
  return { environments, routes, tailscale: !!status, links: !!linked }
}
