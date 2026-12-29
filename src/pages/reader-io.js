// Only the files passed to this worker exist in its file system. The native
// readers see the same byte chunks and request identifiers on both platforms.
import { Buffer } from 'buffer'
import { sha256 } from '@noble/hashes/sha2.js'
import { Decompress } from 'fzstd'
import initSqlJs from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url'
import { dirname, basename, join } from 'path-browserify'

export { dirname, basename, join, Buffer }
const digest = (s) => Buffer.from(sha256(new TextEncoder().encode(s)))
export const uid = (s) => digest(s).toString('hex', 0, 12)
export const hash = (s) => digest(s).toString('base64', 0, 15).replaceAll('+', '-').replaceAll('/', '_')

export const files = new Map()
const mb = 1024 * 1024

function selected(path) {
  const file = files.get(path)
  if (!file) throw Error('File not selected.')
  return file
}
export function readFileSync(path) {
  const file = selected(path)
  if (file.size > 4 * mb) throw Error()
  return new FileReaderSync().readAsText(file)
}
export async function readFile(path) {
  const file = selected(path)
  if (file.size > 128 * mb) throw Error()
  return file.text()
}
export async function readdir(path) {
  return [...files.keys()].filter((key) => dirname(key) === path).map((key) => basename(key))
}
export async function* chunks(path) {
  const reader = selected(path).stream().getReader()
  const pending = []
  let length = 0
  const zstd =
    /\.zstd?$/i.test(path) &&
    new Decompress((bytes) => {
      length += bytes.length
      if (length > 1024 * mb) throw Error('Archive too large.')
      pending.push(Buffer.from(bytes))
    })
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (zstd) {
        zstd.push(value || new Uint8Array(), done)
        yield* pending
        pending.length = 0
      } else if (value) yield Buffer.from(value.buffer, value.byteOffset, value.length)
      if (done) break
    }
  } finally {
    await reader.cancel()
  }
}
export function zstdDecompressSync(bytes, { maxOutputLength }) {
  const output = []
  let length = 0
  new Decompress((part) => {
    length += part.length
    if (length > maxOutputLength) throw Error()
    output.push(Buffer.from(part))
  }).push(new Uint8Array(bytes), true)
  return Buffer.concat(output)
}

// Load the same assets for everyone, before the visitor picks a file.
const sqlite = initSqlJs({ locateFile: () => wasm }).catch(() => null)
let database
export async function openDatabase(path) {
  const file = selected(path)
  if (file.size > 256 * mb) throw Error('Database too large.')
  const SQL = await sqlite
  if (!SQL) throw Error('SQLite couldn’t load.')
  database = new SQL.Database(new Uint8Array(await file.arrayBuffer()))
  database.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN')
}
export function closeDatabase() {
  database?.close()
  database = null
}
// Only fixed queries from the packaged readers run here. Free statements even
// if a reader takes the first result or stops at an older schema.
export function withDatabase(path, read) {
  if (!database || !files.has(path)) throw Error('No database open.')
  return read({
    prepare(sql) {
      function* iterate(...values) {
        const stmt = database.prepare(sql)
        try {
          stmt.bind(values)
          while (stmt.step()) yield stmt.getAsObject()
        } finally {
          stmt.free()
        }
      }
      return {
        iterate,
        all: (...values) => Array.from(iterate(...values)),
        get(...values) {
          for (const row of iterate(...values)) return row
        },
      }
    },
  })
}
