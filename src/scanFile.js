import { Buffer } from 'buffer'
import { sha256 } from '@noble/hashes/sha2.js'
import { externalSnapshot } from '../server/snapshot.js'

export const digest = (s) => Buffer.from(sha256(new TextEncoder().encode(s)))
export const uid = (s) => digest(s).toString('hex', 0, 12)

export async function unpack(file) {
  if (file.size > 128 * 1024 * 1024) throw Error()
  const raw = (await file.text()).trim()
  const binary = Buffer.from(raw, 'base64')
  const reader = new Blob([binary]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  let length = 0
  const parts = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 384 * 1024 * 1024) throw Error()
      parts.push(value)
    }
  } finally {
    await reader.cancel()
  }
  const snap = externalSnapshot(JSON.parse(await new Blob(parts).text()), true)
  if (snap.unchanged.length) throw Error()
  snap.id = 'import-' + uid(raw)
  return snap
}
