// Node back end for the session readers, bundled into the standalone scanner.
export { basename, dirname, join } from 'node:path'
export { Buffer } from 'node:buffer'
export { readFile, readdir } from 'node:fs/promises'
export { readFileSync } from 'node:fs'
export { zstdDecompressSync } from 'node:zlib'
import { createReadStream } from 'node:fs'
import { hash as digest } from 'node:crypto'
import { createZstdDecompress } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
export const hash = (value) => digest('sha256', value, 'base64url').slice(0, 20)

export async function* chunks(path) {
  const chunkSize = 512 * 1024
  const stream = createReadStream(path, { highWaterMark: chunkSize })
  const input = /\.zstd?$/i.test(path) ? stream.pipe(createZstdDecompress({ chunkSize })) : stream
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
