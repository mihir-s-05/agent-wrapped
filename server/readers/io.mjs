// Node back end for the session readers, bundled into the standalone scanner.
export { basename, dirname, join } from 'node:path'
export { Buffer } from 'node:buffer'
export { readFile, readdir } from 'node:fs/promises'
export { readFileSync } from 'node:fs'
export { zstdDecompressSync } from 'node:zlib'
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { createZstdDecompress } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
export const hash = (value) => createHash('sha256').update(value).digest('base64url').slice(0, 20)

export async function* chunks(path) {
  const stream = createReadStream(path, { highWaterMark: 256 * 1024 })
  const input = /\.zst(d)?$/.test(path)
    ? stream.pipe(createZstdDecompress({ chunkSize: 256 * 1024 }))
    : stream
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
