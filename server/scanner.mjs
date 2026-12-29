// Bundle this entry for SSH and offline exports. All readers use Node built-ins.
// Only usage metadata, task outcomes and opaque identifiers leave the scanner.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isMainThread } from 'node:worker_threads'
import { pipeline } from 'node:stream/promises'
import { constants, createZstdCompress, gzipSync } from 'node:zlib'
import { format } from './catalog.js'
import { state, inventory } from './inventory.mjs'
import { readFiles, startHistory } from './read-files.mjs'
import { readT3 } from './readers/t3.mjs'
export { codex, claude, codexTokens } from './readers/session.mjs'

export { format }
export async function scan({ expected, locations = [] } = {}, sink) {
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
  const database = join(state, 'statev2.sqlite')
  const history = startHistory(database)
  const { entries, unreadable, legacy, cascadeArchives, locationStatus } = await inventory(locations)
  if (locations.length) report.locationStatus = locationStatus
  report.cascadeArchives = cascadeArchives
  report.unreadable = unreadable
  report.legacy = legacy
  await readFiles(
    entries,
    report,
    async () => {
      const rows = await history
      if (rows) Object.assign(report, rows)
      else readT3(report, database)
    },
    sink,
  )
  return report
}

// The app ships this scanner to the device with each request. Stream its
// largest usage arrays as they finish, while the remaining files are read.
// Spans and handoffs still need the complete set of parent and child logs.
export async function sendScan(options, notify, output = process.stdout) {
  const stream = createZstdCompress({ params: { [constants.ZSTD_c_compressionLevel]: 1 } })
  const sending = pipeline(stream.setEncoding('base64'), output, { end: false })
  async function encode() {
    let index = 0
    stream.write('[')
    let last = 0
    const report = await scan(options, {
      progress(done, total) {
        if (!notify || total < 2) return
        const now = performance.now()
        if (done && done !== total && now - last < 300) return
        last = now
        notify(done, total)
      },
      onFile(file) {
        if (file.events.length < 32) return
        stream.write(JSON.stringify(file.events) + ',')
        file.events = index++
      },
    })
    stream.end(JSON.stringify(report) + ']')
  }
  try {
    await Promise.all([encode(), sending])
  } finally {
    stream.destroy()
  }
}

// Offline exports retain the original, self-contained .awr format.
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
