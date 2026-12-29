import { recap } from '../../server/calendar.js'
import { info, validEntry, withEntry } from '../../server/snapshot.js'
import { emptyScan, importFiles } from './imports.js'
import { uid, unpack } from '../scanFile.js'
import { demoScan } from './demo.js'

// Keep per-request metadata in the worker. Only aggregated reports, names of
// selected files and entries the visitor typed go back to the main thread.
const sources = new Map()
function update(changed = [], skipped = 0) {
  const items = [...sources.values()].map(({ scan, kind, name, scope }) => ({
    scope,
    id: scan.id,
    info: info(scan),
    label: kind,
    name,
    agents: [...new Set([...scan.files, ...(scan.turnFiles || [])].map((f) => f.provider))],
  }))
  return { items, changed, skipped }
}
async function handle(action, p, progress) {
  if (action === 'clear') {
    sources.clear()
    return update()
  }
  if (action === 'report') {
    const scans = p.ids.map((id) => sources.get(id)?.scan).filter(Boolean)
    return recap(scans, p.year, p.zone, p.focus)
  }
  if (action === 'remove') {
    const current = sources.get(p.id)
    if (p.id === 'manual' && p.key && current) {
      current.scan.locations = current.scan.locations.filter((item) => item.key !== p.key)
      current.scan.files = current.scan.files.filter((file) => file.location !== p.key)
      if (current.scan.files.length) return update()
    }
    sources.delete(p.id)
    return update()
  }
  if (action === 'demo') {
    if (sources.size) throw Error('Clear your files before opening the demo.')
    sources.set('sample', { scan: demoScan(p.year), kind: 'Demo', name: 'Sample sessions' })
    return update(['sample'])
  }
  if (action === 'entry') {
    if (!validEntry(p)) throw Error('Check the session date and token count.')
    const scan = withEntry(sources.get('manual')?.scan || emptyScan('manual'), p, uid)
    sources.delete('sample')
    sources.set('manual', { scan, kind: 'Manual sessions', name: 'Entered by hand' })
    return update(['manual'])
  }
  if (action === 'companion') {
    // Validate the full batch before replacing a previous scan. File imports
    // and sessions typed by hand remain independent of companion refreshes.
    const next = []
    let remote = 0
    try {
      if (!Array.isArray(p.scans) || !p.scans.length) throw Error()
      for (const item of p.scans) {
        if (typeof item.raw !== 'string' || typeof item.local !== 'boolean') throw Error()
        const scan = await unpack(new Blob([item.raw]))
        if (item.local && next.some((entry) => entry.scan.id === 'device-local')) throw Error()
        const name = item.local ? 'This computer' : 'Remote device ' + ++remote
        scan.id = item.local ? 'device-local' : 'device-' + remote
        next.push({ scan, kind: name, name, scope: p.scope })
        progress(next.length, p.scans.length)
      }
    } catch {
      throw Error('Couldn’t read the scan. Download the latest companion and try again.')
    }
    for (const id of sources.keys()) if (id === 'sample' || id.startsWith('device-')) sources.delete(id)
    for (const item of next) sources.set(item.scan.id, item)
    return update(next.map((item) => item.scan.id))
  }
  if (action === 'files') {
    const { scans, skipped } = await importFiles(p, progress)
    sources.delete('sample')
    const ids = []
    for (const item of scans) {
      if (!sources.has(item.scan.id)) {
        const base = item.kind
        const labels = new Set([...sources.values()].map((s) => s.kind))
        for (let n = 2; labels.has(item.kind); n++) item.kind = base + ' ' + n
      } else item.kind = sources.get(item.scan.id).kind
      sources.set(item.scan.id, item)
      ids.push(item.scan.id)
    }
    return update(ids, skipped)
  }
  throw Error('Unknown action.')
}
let queue = Promise.resolve()
self.onmessage = ({ data: { id, action, params } }) => {
  queue = queue.then(async () => {
    try {
      const progress = (done, total) => self.postMessage({ id, progress: { done, total } })
      const result = await handle(action, params, progress)
      self.postMessage({ id, result })
    } catch (error) {
      self.postMessage({ id, error: error.message || 'Couldn’t read these files.' })
    }
  })
}
