import { readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { fileType, excluded, sourceFor, validLocation } from './formats.js'
export { validLocation } from './formats.js'

const home = homedir()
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
