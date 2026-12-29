// Bundle this entry for SSH and offline exports. All readers use Node built-ins.
// Only usage metadata, task outcomes and opaque identifiers leave the scanner.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isMainThread } from 'node:worker_threads'
import { gzipSync } from 'node:zlib'
import { format } from './catalog.js'
import { state, inventory } from './inventory.mjs'
import { readFiles } from './read-files.mjs'
import { readT3 } from './readers/t3.mjs'
export { codex, claude, codexTokens } from './readers/session.mjs'

export { format }
export async function scan({ expected, locations = [] } = {}) {
  const id = await readFile(join(state, 'environment-id'), 'utf8')
    .then((s) => s.trim())
    .catch(() => null)
  if (expected !== undefined && expected !== id) throw Error('Environment mismatch')
  const report = {
    format,
    id,
    files: [],
    unchanged: [],
    activity: null,
    actions: null,
    readAt: new Date().toISOString(),
  }
  const { entries, unreadable, legacy, cascadeArchives, locationStatus } = await inventory(locations)
  if (locations.length) report.locationStatus = locationStatus
  report.cascadeArchives = cascadeArchives
  report.unreadable = unreadable
  report.legacy = legacy
  await readFiles(entries, report, () => readT3(report, join(state, 'statev2.sqlite')))
  return report
}
export async function printScan(options) {
  const snapshot = await scan(options)
  const data = gzipSync(JSON.stringify(snapshot), { level: 2 }).toString('base64') + '\n'
  if (process.argv.includes('--save')) {
    await writeFile('agent-wrapped.awr', data, { mode: 0o600, flag: 'wx' })
    console.log('Saved agent-wrapped.awr')
  } else process.stdout.write(data)
}
if (
  isMainThread &&
  process.argv[1] &&
  process.argv[1] !== '-' &&
  import.meta.url === pathToFileURL(process.argv[1]).href
)
  await printScan()
