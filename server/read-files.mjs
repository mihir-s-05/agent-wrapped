import { stat } from 'node:fs/promises'
import { availableParallelism, totalmem } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { Worker, parentPort, workerData } from 'node:worker_threads'
import { format } from './catalog.js'
import { hash } from './readers/common.mjs'
import { readSession, linkCodexSpawns } from './readers/session.mjs'

const mb = 1024 * 1024
const reader = 'agent-wrapped-reader'

// Leave a core for T3 and the rest of the machine. Budget for compressed
// streams and JSON parsing, including in a container with a memory limit.
export function readerCount(
  files,
  bytes,
  cores = availableParallelism(),
  memory = Math.min(totalmem(), process.constrainedMemory() || Infinity),
) {
  const count = Math.min(
    6,
    files,
    cores - 1,
    Math.floor(memory / (1536 * mb)),
    Math.ceil(bytes / (192 * mb)),
  )
  return count >= 2 ? count : 0
}

async function describe(job) {
  const { path, provider, source, location } = job
  const s = await stat(path)
  job.key = hash(
    [format, provider, source, path, s.size, s.mtimeMs, s.ctimeMs, ...(location ? [location] : [])].join(
      '/',
    ),
  )
  // Start expensive archives first. This is only a scheduling estimate.
  job.weight = s.size * (/\.zstd?$/i.test(path) ? 4 : 1)
}

async function read(job) {
  try {
    const links = new Map()
    const files = await readSession(job.path, job, links)
    // Send both together to preserve shared span references during cloning.
    return { files, links }
  } catch {
    return null
  }
}

if (parentPort && workerData === reader) {
  parentPort.on('message', async (job) => {
    if (!job) return parentPort.close()
    parentPort.postMessage(await read(job))
  })
}

// Each worker handles one file at a time. If this runtime cannot start a
// worker, leave its unprocessed jobs for the in-process reader.
function startReader(queue, accept) {
  const worker = new Worker(new URL(import.meta.url), {
    workerData: reader,
    execArgv: [],
    resourceLimits: { maxYoungGenerationSizeMb: 8 },
  })
  return new Promise((resolve) => {
    let current
    function next() {
      current = queue.pop()
      worker.postMessage(current)
    }
    worker.on('message', (result) => {
      accept(current, result)
      next()
    })
    // A runtime error is followed by exit. Recover an unfinished file there
    // so the two notifications can never put the same file back twice.
    worker.once('error', () => {})
    worker.once('exit', () => {
      if (current) queue.push(current)
      resolve()
    })
    next()
  })
}

async function drain(queue, limit, run) {
  const take = async () => {
    while (queue.length) await run(queue.pop())
  }
  await Promise.all(Array.from({ length: Math.min(queue.length, limit) }, take))
}

export async function readFiles(entries, report, readHistory, chooseReaders = readerCount) {
  const jobs = [...entries].map(([path, meta], index) => ({ path, ...meta, index }))
  const results = new Array(jobs.length)
  const retry = []
  const queue = []
  let weight = 0
  await drain(jobs, 12, async (job) => {
    try {
      await describe(job)
      weight += job.weight
      queue.push(job)
    } catch {
      retry.push(job)
    }
  })
  const accept = (job, result) => {
    if (result) results[job.index] = result
    else retry.push(job)
  }
  const count = chooseReaders(queue.length, weight)
  const workers = []
  if (count) {
    queue.sort((a, b) => a.weight - b.weight)
    for (let i = 0; i < count; i++) {
      try {
        workers.push(startReader(queue, accept))
      } catch {
        break
      }
    }
  }
  // SQLite queries run synchronously on the main thread while workers
  // read the native logs. Small scans avoid worker startup altogether.
  readHistory()
  await Promise.all(workers)
  await drain(queue, 3, async (job) => accept(job, await read(job)))
  if (retry.length) {
    // A writer can briefly hold an exclusive lock, especially on Windows.
    await delay(350)
    await drain(retry, 3, async (job) => {
      try {
        await describe(job)
        results[job.index] = await read(job)
      } catch {
        // Count each failure only after both attempts.
      }
      if (!results[job.index]) report.unreadable++
    })
  }
  // Finish in discovery order so a slow reader can't change which copy
  // of a shared turn wins when linking a fork to its parent.
  const links = new Map()
  for (const result of results) {
    if (!result) continue
    report.files.push(...result.files)
    for (const [file, link] of result.links) links.set(file, link)
  }
  linkCodexSpawns(links)
}
