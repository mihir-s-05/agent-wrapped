// Node back end for the session readers, bundled into the standalone scanner.
export { basename, dirname, join } from 'node:path'
export { Buffer } from 'node:buffer'
export { readFile, readdir } from 'node:fs/promises'
export { readFileSync } from 'node:fs'
export { zstdDecompressSync }
import { closeSync, createReadStream, openSync, readSync } from 'node:fs'
import { isMainThread } from 'node:worker_threads'
import { hash as digest } from 'node:crypto'
import { createZstdDecompress, zstdDecompressSync } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
export const hash = (value) => digest('sha256', value, 'base64url').slice(0, 20)

// A small session needs one bounded read in its worker. The extra byte
// catches growth since discovery. Changed and large files use the stream.
function smallLog(path, size, compressed) {
  const bytes = Buffer.allocUnsafe(size + 1)
  const fd = openSync(path, 'r')
  try {
    if (readSync(fd, bytes) !== size) return
  } finally {
    closeSync(fd)
  }
  const data = bytes.subarray(0, size)
  if (!compressed) return data
  try {
    return zstdDecompressSync(data, { chunkSize: 256 * 1024, maxOutputLength: 16 * 1024 * 1024 })
  } catch (err) {
    if (err.code !== 'ERR_BUFFER_TOO_LARGE') throw err
  }
}

export async function* chunks(path, size) {
  const compressed = /\.zstd?$/i.test(path)
  if (!isMainThread && size <= 2 * 1024 * 1024) {
    const data = smallLog(path, size, compressed)
    if (data) {
      yield data
      return
    }
  }
  const chunkSize = 512 * 1024
  const stream = createReadStream(path, { highWaterMark: chunkSize })
  const input = compressed ? stream.pipe(createZstdDecompress({ chunkSize })) : stream
  const forward = (err) => input.destroy(err)
  if (input !== stream) stream.on('error', forward)
  try {
    yield* input
  } finally {
    stream.destroy()
    input.destroy()
  }
}
export function withDatabase(path, read) {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false })
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000; BEGIN')
    return read(db)
  } finally {
    db.close()
  }
}
