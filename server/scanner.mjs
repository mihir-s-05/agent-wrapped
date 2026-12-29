// Bundle this entry for SSH and offline exports. All readers use Node built-ins.
// Only counts, model names, timestamps and opaque identifiers leave the scanner.
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { format } from './catalog.js'
import { state, inventory } from './inventory.mjs'
import { hash } from './readers/common.mjs'
import { readSession } from './readers/session.mjs'
import { readT3 } from './readers/t3.mjs'
export { codex, claude, codexTokens } from './readers/session.mjs'

export { format }
export async function scan({ known = [], expected, locations = [] } = {}) {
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
  const reuse = new Set(known)
  const retry = []
  async function worker(queue, firstPass) {
    while (queue.length) {
      const [path, { provider, source, location }] = queue.pop()
      try {
        const s = await stat(path)
        const key = hash(
          [
            format,
            provider,
            source,
            path,
            s.size,
            s.mtimeMs,
            s.ctimeMs,
            ...(location ? [location] : []),
          ].join('/'),
        )
        if (
          !/\.(db|vscdb|sqlite3?)$/.test(path) &&
          source !== 'editor:vscode' &&
          provider !== 'vibe' &&
          provider !== 'fx' &&
          reuse.has(key)
        ) {
          report.unchanged.push(key)
          continue
        }
        report.files.push(...(await readSession(path, { key, provider, source, location })))
      } catch {
        // A writer can briefly hold an exclusive lock, especially on Windows.
        // Retry only failed paths, keeping successfully read sessions intact.
        if (firstPass) retry.push([path, { provider, source, location }])
        else report.unreadable++
      }
    }
  }
  const queue = [...entries]
  await Promise.all(Array.from({ length: 3 }, () => worker(queue, true)))
  if (retry.length) {
    await new Promise((resolve) => setTimeout(resolve, 350))
    await Promise.all(Array.from({ length: 3 }, () => worker(retry, false)))
  }
  readT3(report, join(state, 'statev2.sqlite'))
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
  process.argv[1] &&
  process.argv[1] !== '-' &&
  import.meta.url === pathToFileURL(process.argv[1]).href
)
  await printScan()
