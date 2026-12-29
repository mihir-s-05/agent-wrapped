import { recap } from '../server/calendar.js'
import { info, validEntry, validate, withEntry } from '../server/snapshot.js'
import { api } from './api.js'
import { uid, unpack } from './scanFile.js'

// Each open tab has its own worker. Only aggregates and picker details are
// returned to the UI. Imports and manual sessions never go to the server.
const scans = new Map()
const scanning = new Set()
function remember(scan) {
  scans.set(scan.id, scan)
  return info(scan)
}

async function read({ id, route, os, add }, notify) {
  const key = id || 'peer:' + route
  if (scanning.has(key)) throw Error('Wait for this computer to finish scanning.')
  scanning.add(key)
  try {
    const old = scans.get(id)
    if (add?.mode === 'entry') {
      if (!validEntry(add)) throw Error('Check the session date and token count.')
      return remember(withEntry(old, add, uid))
    }
    const locations = (old?.locations || [])
      .filter((l) => l.mode !== 'entry')
      .map(({ provider, mode, path }) => ({ provider, mode, path }))
    // An SSH alias can point at a different computer. Never send a previous
    // host's paths to another one, even for a scan that checks the T3 ID.
    if (locations.length && old.via !== route)
      throw Error('Remove the added folders and files before switching SSH hosts.')
    const scan = validate(await api('read', { id, route, os, locations, add }, notify))
    if (id && scan.id !== id) throw Error('This SSH host now points to a different environment.')
    if (!id && scans.has(scan.id)) {
      // Direct Tailscale connections learn their ID on first contact. Recheck
      // it before letting a custom path go to a host that was already open.
      if (scans.get(scan.id).locations?.length) return read({ id: scan.id, route, os }, notify)
    }
    if (route) scan.via = route
    if (old?.locations?.length) {
      scan.locations.unshift(...old.locations.filter(validEntry))
      scan.files.push(...old.files.filter((f) => f.source === 'manual'))
    }
    return remember(scan)
  } finally {
    scanning.delete(key)
  }
}

async function handle(action, p, notify) {
  if (action === 'report') {
    const selected = p.ids.map((id) => scans.get(id))
    if (selected.some((s) => !s)) throw Error('Scan your devices again to build the recap.')
    return recap(selected, p.year, p.zone, p.focus)
  }
  if (action === 'import') {
    try {
      return remember(await unpack(p.file))
    } catch {
      throw Error('Choose an .awr file made by this version of the scanner.')
    }
  }
  if (action === 'read') return read(p, notify)
  if (action === 'forget') {
    const scan = scans.get(p.id)
    if (scanning.has(p.id)) throw Error('Wait for the scan to finish and try again.')
    if (!scan?.locations?.some((l) => l.key === p.locationKey)) throw Error('Location no longer listed.')
    scan.files = scan.files.filter((f) => f.location !== p.locationKey)
    scan.locations = scan.locations.filter((l) => l.key !== p.locationKey)
    return info(scan)
  }
  if (action === 'retain') {
    const keep = new Set(p.ids)
    for (const id of scans.keys()) if (!keep.has(id)) scans.delete(id)
    return
  }
  throw Error('Unknown action.')
}

self.onmessage = async ({ data: { id, action, params } }) => {
  try {
    const result = await handle(action, params, (progress) => self.postMessage({ id, progress }))
    self.postMessage({ id, result })
  } catch (error) {
    self.postMessage({ id, error: error.message || 'Couldn’t read these sessions.' })
  }
}
