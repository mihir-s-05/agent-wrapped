import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { createZstdDecompress } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
const hash = (value) => createHash('sha256').update(value).digest('base64url').slice(0, 20)
const count = (n) => Number.isSafeInteger(n) && n >= 0
const nameOf = (s) => (typeof s === 'string' && s.trim() && s.length <= 180 ? s.trim() : 'unknown')
function numericTime(value) {
  const n = typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : value
  if (typeof n !== 'number') return typeof n === 'string' ? Date.parse(n) : NaN
  return Math.trunc(n < 1e11 ? n * 1000 : n >= 1e14 ? n / 1000 : n)
}
const goodTime = (t) => Number.isSafeInteger(t) && t >= 946684800000 && t < 4102444800000
function record(file, time, session, identity, model, parts) {
  if (!goodTime(time) || !parts?.every(count)) {
    file.invalid++
    return
  }
  if (!parts.some(Boolean)) return
  const prefix = file.provider + '/'
  const sid = hash(prefix + (session || file.key))
  file.events.push([time, sid, hash(prefix + identity), nameOf(model), ...parts])
}

// Skip non-usage lines while they are still bytes. Tool payloads can be many MB.
async function* logRecords(path, file) {
  const stream = createReadStream(path, { highWaterMark: 256 * 1024 })
  const input = /\.zst(d)?$/.test(path)
    ? stream.pipe(createZstdDecompress({ chunkSize: 256 * 1024 }))
    : stream
  const forward = (err) => input.destroy(err)
  if (input !== stream) stream.on('error', forward)
  let pending = [],
    size = 0
  function decode(buf) {
    if (!buf.length || (buf.length === 1 && buf[0] === 13)) return
    if (file.source !== 'records' && file.provider === 'codex') {
      const prefix = buf.subarray(0, 200)
      if (
        !prefix.includes('"session_meta"') &&
        !prefix.includes('"turn_context"') &&
        !prefix.includes('"token_usage_record"') &&
        !buf.includes('"token_count"')
      )
        return
    } else if (file.source !== 'records' && file.provider === 'claude' && !buf.includes('"usage"'))
      return
    try {
      return JSON.parse(buf.toString('utf8'))
    } catch {
      file.invalid++
    }
  }
  try {
    for await (const chunk of input) {
      let offset = 0,
        end
      while ((end = chunk.indexOf(10, offset)) !== -1) {
        let line = chunk.subarray(offset, end)
        if (size) {
          if (size <= 64 * 1024 * 1024) line = Buffer.concat([...pending, line])
          else {
            file.invalid++
            line = Buffer.alloc(0)
          }
          pending = []
          size = 0
        }
        const obj = decode(line)
        if (obj) yield obj
        offset = end + 1
      }
      if (offset < chunk.length) {
        size += chunk.length - offset
        if (size <= 64 * 1024 * 1024) pending.push(chunk.subarray(offset))
      }
    }
    if (size && size <= 64 * 1024 * 1024) {
      const obj = decode(Buffer.concat(pending))
      if (obj) yield obj
    }
  } finally {
    stream.destroy()
    input.destroy()
  }
}
function withDatabase(path, read) {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false })
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000; BEGIN')
    return read(db)
  } finally {
    db.close()
  }
}

export { hash, count, nameOf, numericTime, goodTime, record, logRecords, withDatabase }

export const parse = (value) => {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}
export function observe(file, time, session, model) {
  if (!goodTime(time)) {
    file.undated = (file.undated || 0) + 1
    return
  }
  const id = hash(file.provider + '/' + (session || file.key))
  ;(file.observations ??= []).push([time, id, nameOf(model)])
}
export function inputParts(input, output, read = 0, write = 0) {
  if (!count(input) || !count(output)) return null
  if (!count(read) || !count(write) || read + write > input) return [0, 0, 0, output, input]
  return [input - read - write, read, write, output]
}
export function saveUsage(file, time, session, identity, model, parts) {
  if (!goodTime(time)) {
    file.undated = (file.undated || 0) + 1
    return
  }
  if (!parts?.some(Boolean)) {
    observe(file, time, session, model)
    return
  }
  record(file, time, session, identity || [session, time, model, parts].join('/'), model, parts)
}
export function blankFile(key, provider, source, compressed = false) {
  return { key, provider, source, compressed, events: [], invalid: 0, inconsistent: 0, approximate: 0 }
}
export function tables(db) {
  return new Set(
    db
      .prepare("select name from sqlite_master where type='table'")
      .all()
      .map((r) => r.name),
  )
}
export function columns(db, name) {
  return new Set(
    db
      .prepare('SELECT name FROM pragma_table_info(?)')
      .all(name)
      .map((r) => r.name),
  )
}
