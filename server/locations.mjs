import { readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { knownProvider, recordsOnly } from './catalog.js'

const home = homedir()
const database = /\.(?:vscdb|db|sqlite3?)$/i
const json = /\.(?:json|(?:jsonl|ndjson)(?:\.zstd?)?)$/i
const excluded = new Set([
  'node_modules',
  '.git',
  '.ssh',
  '.gnupg',
  '.agent-wrapped',
  'attachments',
  'tool-results',
])
const skipFiles = /^(?:auth|credentials|secrets?|settings|package(?:-lock)?|config|tsconfig)\.json$/i
const fileType = (name) =>
  !skipFiles.test(name) && (database.test(name) || json.test(name) || name.endsWith('.blob'))

export function validLocation(item) {
  return (
    !!item &&
    knownProvider(item.provider) &&
    typeof item.path === 'string' &&
    item.path.length > 0 &&
    item.path.length <= 4096 &&
    !/[\0-\x1f]/.test(item.path) &&
    (item.mode === 'records' || (item.mode === 'native' && !recordsOnly(item.provider)))
  )
}
function absolute(input) {
  return /^~(?:[\\/]|$)/.test(input) ? resolve(home, input.slice(2)) : input
}

// The chooser only lists folders and candidate filenames inside this account.
// A user can still type an exact path to a mounted drive or a linked computer.
export async function browse(input) {
  if (typeof input !== 'string' || input.length > 4096 || !/^~(?:\/|$)/.test(input)) throw Error()
  const root = await realpath(home)
  const directory = await realpath(absolute(input))
  const rel = relative(root, directory)
  const parts = rel ? rel.split(sep) : []
  if (isAbsolute(rel) || parts.some((part) => part === '..' || excluded.has(part))) throw Error()
  const children = await readdir(directory, { withFileTypes: true })
  const items = children
    .filter((d) => (d.isDirectory() ? !excluded.has(d.name) : d.isFile() && fileType(d.name)))
    .map((d) => ({ name: d.name, folder: d.isDirectory() }))
    .sort(
      (a, b) =>
        Number(b.folder) - Number(a.folder) ||
        a.name.localeCompare(b.name, undefined, { numeric: true }),
    )
  return { path: ['~', ...parts].join('/'), items }
}

const stores = {
  opencode: 'db:opencode',
  kilo: 'db:opencode',
  windsurf: 'db:windsurf',
  zed: 'db:zed',
  hermes: 'db:hermes',
  goose: 'db:goose',
  kiro: 'db:kiro',
}
function sourceFor({ provider, mode }, path) {
  const name = basename(path).toLowerCase()
  if (!fileType(name)) return
  if (mode === 'records') return json.test(name) ? 'records' : null
  if (database.test(name)) {
    if (provider === 'copilot') return name === 'data.db' ? 'copilot:desktop' : 'copilot:db'
    if (provider === 'cursor') return name.endsWith('.vscdb') ? 'db:cursor' : 'db:cursor-cli'
    if (provider === 'antigravity') return name.endsWith('.vscdb') ? 'editor:ag-index' : 'antigravity'
    return stores[provider]
  }
  if (provider === 'grokbot') return name.endsWith('.blob') ? 'editor:grokbot' : null
  if (!json.test(name)) return
  switch (provider) {
    case 'copilot':
      if (/(^|[\\/])otel([\\/]|$)/i.test(path)) return 'copilot:otel'
      return name.endsWith('.json') || /[\\/](?:emptyWindowChatSessions|chatSessions)[\\/]/i.test(path)
        ? 'editor:vscode'
        : 'copilot:cli'
    case 'vscode':
      return 'editor:vscode'
    case 'cursor':
      return name.includes('account-cache') ? 'editor:cursor-cache' : 'editor:cursor'
    case 'antigravity':
      return 'editor:ag-cli'
    case 'grok':
      return name === 'usage.json'
        ? 'grok:host'
        : name.includes('update')
          ? 'grok:updates'
          : 'grok:inference'
    case 'pi':
    case 'omp':
    case 'kimchi':
    case 'openclaw':
      return 'pi'
    case 'kilo':
      if (name === 'ui_messages.json') return 'editor:tasks'
      return 'opencode:legacy'
    case 'opencode':
      return 'opencode:legacy'
    case 'kimi':
      return /[\\/]\.kimi[\\/]/.test(path) ? 'kimi:legacy' : 'kimi:code'
    case 'droid':
      return name.endsWith('.settings.json') ? 'droid:settings' : 'droid:events'
    case 'cline':
      return name === 'ui_messages.json' ? 'editor:tasks' : 'editor:cline'
    case 'roo':
      return 'editor:tasks'
    case 'fx':
      return name === 'usage-v2.json' ? 'fx:snapshot' : 'fx:frames'
    case 'goose':
    case 'zed':
    case 'windsurf':
    case 'hermes':
      return
    default:
      return provider
  }
}

// Native inventory wins if two locations refer to the same file. Keep the
// chosen path on the host serving the UI, never in the scanner's output.
export async function includeLocations(entries, locations) {
  const status = {}
  if (!locations.length) return status
  // A home directory may itself be a link (notably /var on macOS).
  const canonicalHome = await realpath(home)
  const pathKey = (p) => {
    const rel = relative(home, p)
    const absolutePath =
      isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)
        ? resolve(p)
        : resolve(canonicalHome, rel)
    return process.platform === 'win32' ? absolutePath.toLowerCase() : absolutePath
  }
  const seen = new Set([...entries.keys()].map(pathKey))
  for (const item of locations) {
    if (!validLocation(item) || !/^[a-f0-9]{24}$/.test(item.key)) throw Error('Invalid location')
    const key = item.key
    const root = absolute(item.path)
    if (!isAbsolute(root) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(root))) {
      status[key] = 'path'
      continue
    }
    let added = 0,
      duplicate = false,
      failed = false
    const add = (path) => {
      const source = sourceFor(item, path)
      if (!source) return
      const id = pathKey(path)
      if (seen.has(id)) {
        duplicate = true
        return
      }
      seen.add(id)
      entries.set(path, { provider: item.provider, source, location: key })
      added++
    }
    async function walk(directory, depth) {
      let items
      try {
        items = await readdir(directory, { withFileTypes: true })
      } catch {
        failed = true
        return
      }
      for (const d of items) {
        if (d.isDirectory() && depth > 0 && !excluded.has(d.name))
          await walk(join(directory, d.name), depth - 1)
        else if (d.isFile()) add(join(directory, d.name))
      }
    }
    try {
      const path = await realpath(root)
      if (path === parse(path).root || pathKey(path) === pathKey(canonicalHome)) {
        status[key] = 'broad'
        continue
      }
      const kind = await stat(path)
      if (kind.isDirectory()) await walk(path, 16)
      else if (kind.isFile()) add(path)
    } catch {
      failed = true
    }
    status[key] = added ? 'read' : duplicate ? 'duplicate' : failed ? 'missing' : 'empty'
  }
  return status
}
