// Bundle this entry for SSH and offline exports. All readers use Node built-ins.
// Only counts, model names, timestamps and opaque identifiers leave the scanner.
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { format } from './catalog.js'
import { state, inventory } from './inventory.mjs'
import {
  blankFile,
  hash,
  count,
  goodTime,
  numericTime,
  observe,
  record,
  logRecords,
  withDatabase,
} from './readers/common.mjs'
import { copilot } from './readers/copilot.mjs'
import { editors } from './readers/editors.mjs'
import { transcripts } from './readers/transcripts.mjs'
import { databases } from './readers/databases.mjs'
import { t3Turns } from './readers/t3.mjs'
import { records } from './readers/records.mjs'

export { format }
const zero = [0, 0, 0, 0]
export function codexTokens(u) {
  if (!u) return null
  const {
    input_tokens: input,
    output_tokens: out,
    cached_input_tokens: read = 0,
    cache_write_input_tokens: write = 0,
  } = u
  const parts = [input - read - write, read, write, out]
  if (!count(input) || !count(out)) return null
  if (parts.every(count)) return parts
  // Some older logs report a cached count greater than the entire input.
  // Preserve the independently verifiable total without guessing the split.
  if (count(u.total_tokens) && u.total_tokens === input + out) return [0, 0, 0, out, input]
  return null
}
const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => b[i] === v)
const plus = (a, b) =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0))
const delta = (a, b) => a.map((v, i) => v - (b[i] ?? 0))
export async function codex(records, file) {
  let session,
    model,
    previous,
    priorSignature,
    ledger = false,
    anchor = null,
    pending = []
  const emit = (t, p, id) =>
    record(file, t, session, id ? 'response/' + id : [session, t, p].join('/'), model, p)
  function flushSamples() {
    for (const [time, parts] of pending) {
      emit(time, parts)
      previous = plus(previous || zero, parts)
    }
    pending = []
  }
  for await (const obj of records) {
    const p = obj?.payload,
      t = numericTime(obj?.timestamp)
    if (!p) continue
    if (obj.type === 'session_meta' && !session) {
      session = p.id || p.session_id
      if (p.forked_from_id || p.source?.subagent?.thread_spawn?.parent_thread_id) anchor = t
    }
    if (obj.type === 'turn_context') {
      flushSamples()
      model = p.model || model
      ledger = false
    }
    const sample = obj.type === 'token_usage_record'
    if (!sample && !(obj.type === 'event_msg' && p.type === 'token_count' && p.info)) continue
    const total = codexTokens(p.info?.total_token_usage)
    const last = codexTokens(sample ? p.usage : p.info.last_token_usage)
    // A new fork may replay its parent's counters before its first request.
    if (anchor !== null && t - anchor < 1000) {
      anchor = t
      if (total) previous = total
      continue
    }
    anchor = null
    if (sample) {
      if (!last) {
        file.invalid++
        continue
      }
      if (!p.response_id) {
        pending.push([t, last])
        continue
      }
      flushSamples()
      ledger = true
      emit(t, last, p.response_id)
      previous = plus(previous || zero, last)
      continue
    }
    // Modern Codex writes both a request ledger and a rate-limit update.
    // Older logs have only cumulative counts and the last request.
    const before = previous
    if (total) previous = total
    if (ledger || same(before, total)) {
      pending = []
      continue
    }
    if (!last || (p.info.total_token_usage && !total)) {
      file.invalid++
      continue
    }
    const signature = last.join('/')
    if (!total && priorSignature === signature) continue
    priorSignature = signature
    if (!last.some(Boolean)) continue
    if (
      total &&
      before &&
      !same(last, total) &&
      last.length === 4 &&
      before.length === 4 &&
      total.length === 4
    ) {
      const growth = delta(total, before)
      if (!same(growth, last) && growth.every(count)) {
        // Some older clients batch requests between snapshots. Only use a
        // larger delta if we have the timestamped records to account for it.
        if (
          pending.length &&
          same(
            pending.reduce((a, [, v]) => plus(a, v), zero),
            growth,
          )
        ) {
          for (const [time, parts] of pending) emit(time, parts)
          pending = []
          continue
        }
        file.inconsistent++
      }
    }
    // Keep a request's timestamp even when its matching notice crossed midnight.
    const time = pending.length === 1 && same(pending[0][1], last) ? pending[0][0] : t
    pending = []
    if (!total) previous = plus(before || zero, last)
    emit(time, last)
  }
  flushSamples()
}
function claudeParts(u) {
  return [
    u.input_tokens ?? 0,
    u.cache_read_input_tokens ?? 0,
    u.cache_creation_input_tokens ?? 0,
    u.output_tokens ?? 0,
  ]
}
export async function claude(records, file) {
  const requests = new Map()
  for await (const r of records) {
    const m = r?.message,
      u = m?.usage
    if (r?.type !== 'assistant' || !u || m.model === '<synthetic>') continue
    const id =
      m.id || r.requestId
        ? [m.id, r.requestId].join(':')
        : r.uuid || [r.sessionId, r.timestamp, m.model].join('/')
    const t = numericTime(r.timestamp)
    // Streaming fragments repeat the same request. Keep its fullest snapshot.
    function track(key, model, usage) {
      const parts = claudeParts(usage)
      const old = requests.get(key)
      if (!old || old.parts[3] <= parts[3])
        requests.set(key, { time: old?.time ?? t, session: r.sessionId, model, parts })
    }
    track(id, m.model, u)
    if (Array.isArray(u.iterations))
      u.iterations.forEach((item, i) => {
        if (item.type === 'advisor_message' && item.model) track(id + '/advisor/' + i, item.model, item)
      })
  }
  for (const [id, r] of requests) record(file, r.time, r.session, id, r.model, r.parts)
}
// Read only the protobuf fields in Antigravity's generation metadata. Never
// query the user-facing step payload or the conversation text.
function fields(bytes) {
  const result = new Map()
  if (!bytes) return result
  let offset = 0
  function varint() {
    let value = 0
    for (let i = 0; i < 10 && offset < bytes.length; i++) {
      const b = bytes[offset++]
      value += (b & 127) * 2 ** (7 * i)
      if (b < 128) return value
    }
    throw Error('Invalid varint')
  }
  while (offset < bytes.length) {
    const tag = varint(),
      id = Math.floor(tag / 8),
      wire = tag % 8
    let v
    if (wire === 0) v = varint()
    else if (wire === 2) {
      const size = varint()
      if (size > bytes.length - offset) throw Error('Invalid length')
      v = bytes.subarray(offset, offset + size)
      offset += size
    } else if (wire === 1 || wire === 5) {
      offset += wire === 1 ? 8 : 4
      continue
    } else throw Error('Invalid metadata')
    if (!result.has(id)) result.set(id, [])
    result.get(id).push(v)
  }
  return result
}
const first = (map, id) => map.get(id)?.[0]
const num = (map, id) => (count(first(map, id)) ? first(map, id) : 0)
const sub = (map, id) => fields(first(map, id))
const text = (map, id) =>
  first(map, id) instanceof Uint8Array ? Buffer.from(first(map, id)).toString().trim() : ''
const timestamp = (map) => num(map, 1) * 1000 + Math.floor(num(map, 2) / 1e6)
// Only the trajectory ID, step count, creation time and last step time
// from the local editor index. A sync or "last opened" time is not activity.
function antigravityIndex(path, file) {
  withDatabase(path, (db) => {
    const rows = db.prepare(
      "SELECT value FROM ItemTable WHERE key IN ('unifiedStateSync.trajectorySummaries','antigravityUnifiedStateSync.trajectorySummaries')",
    )
    for (const { value } of rows.iterate()) {
      const index = fields(Buffer.from(value, 'base64'))
      for (const bytes of index.get(1) || []) {
        try {
          const entry = fields(bytes)
          const sid = text(entry, 1)
          const payload = fields(Buffer.from(text(sub(entry, 2), 1), 'base64'))
          if (!sid || !num(payload, 2)) continue
          const created = timestamp(sub(payload, 3)),
            lastStep = timestamp(sub(sub(payload, 15), 7))
          if (goodTime(created)) observe(file, created, sid)
          if (goodTime(lastStep) && lastStep > created) observe(file, lastStep, sid)
        } catch {
          file.invalid++
        }
      }
    }
  })
}
function antigravity(path, file) {
  const session = basename(path, '.db')
  withDatabase(path, (db) => {
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((r) => r.name),
    )
    const seen = new Map(),
      models = new Map()
    let origin
    if (tables.has('trajectory_metadata_blob')) {
      const row = db.prepare('SELECT data FROM trajectory_metadata_blob LIMIT 1').get()
      if (row) origin = timestamp(sub(fields(row.data), 2))
    }
    for (const [table, column] of [
      ['gen_metadata', 'data'],
      ['steps', 'metadata'],
    ]) {
      if (!tables.has(table)) continue
      const step = table === 'steps'
      for (const { idx, bytes } of db
        .prepare(`SELECT idx,${column} AS bytes FROM ${table} WHERE ${column} IS NOT NULL`)
        .iterate()) {
        try {
          const outer = fields(bytes)
          const meta = step ? outer : sub(outer, 1)
          const info = step ? sub(meta, 24) : meta
          const time = step
            ? timestamp(sub(meta, 8)) || timestamp(sub(meta, 1))
            : timestamp(sub(sub(meta, 9), 4))
          const names = [text(info, step ? 12 : 19), text(info, step ? 8 : 21)].map((s) =>
            s
              .toLowerCase()
              .replace(/\s*\(([^)]*)\)\s*$/, '-$1')
              .replace(/\s+/g, '-'),
          )
          const model =
            names.find((s) => /^(gemini-\d|claude-|gpt-)/.test(s)) ||
            names.find((s) => s && !s.startsWith('model_'))
          const usages = [
            first(meta, step ? 9 : 4),
            ...(meta.get(step ? 28 : 17) || []).map((b) => first(fields(b), 2)),
          ]
          const modelId = num(info, step ? 1 : 3)
          if (model && modelId) models.set(modelId, model)
          for (const [i, raw] of usages.entries()) {
            if (!raw) continue
            const u = fields(raw)
            const parts = [num(u, 2), num(u, 5), num(u, 4), Math.max(num(u, 3), num(u, 9) + num(u, 10))]
            if (!parts.some(Boolean)) continue
            const id = text(u, 11) || text(u, 12) || text(u, 7) || [session, idx, i, parts].join('/')
            const prev = seen.get(id)
            seen.set(id, {
              time: time || prev?.time,
              model: model || prev?.model,
              mid: num(u, 1) || modelId,
              parts,
            })
          }
        } catch {
          file.invalid++
        }
      }
    }
    for (const [id, r] of seen) {
      if (!r.time && origin) file.approximate++
      record(file, r.time || origin, session, id, r.model || models.get(r.mid), r.parts)
    }
  })
}

function actions() {
  const kinds = ['command_execution', 'file_change', 'web_search', 'subagent']
  return withDatabase(join(state, 'statev2.sqlite'), (db) => {
    const rows = db.prepare(`SELECT updated_at, thread_id, turn_item_id, type
      FROM orchestration_v2_projection_turn_items
      WHERE status='completed' AND type IN (?,?,?,?)`)
    return Array.from(rows.iterate(...kinds), (r) => [
      Date.parse(r.updated_at),
      hash(r.thread_id + '/' + r.turn_item_id),
      kinds.indexOf(r.type),
    ]).filter((r) => goodTime(r[0]))
  })
}
function activity() {
  return withDatabase(join(state, 'statev2.sqlite'), (db) => {
    const rows = db.prepare(`SELECT m.created_at, m.message_id, m.thread_id
      FROM orchestration_v2_projection_messages m
      JOIN orchestration_v2_projection_threads t ON t.thread_id=m.thread_id
      LEFT JOIN orchestration_v2_projection_runs r ON r.run_id=m.run_id
      WHERE m.role='user' AND json_extract(m.payload_json,'$.createdBy')='user'
      AND json_extract(m.payload_json,'$.scheduledTaskId') IS NULL
      AND (r.run_id IS NOT NULL OR (m.thread_id NOT LIKE 'import:%' AND m.thread_id NOT LIKE 'thread:import:%'))`)
    return Array.from(rows.iterate(), (r) => [
      Date.parse(r.created_at),
      hash(r.message_id),
      hash(r.thread_id),
    ]).filter((r) => goodTime(r[0]))
  })
}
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
        const file = blankFile(key, provider, source, /\.zst(d)?$/.test(path))
        if (location) file.location = location
        if (source === 'records') await records(path, file)
        else if (provider === 'claude') await claude(logRecords(path, file), file)
        else if (provider === 'codex') await codex(logRecords(path, file), file)
        else if (source === 'editor:ag-index') antigravityIndex(path, file)
        else if (source === 'editor:ag-cli') {
          for await (const row of logRecords(path, file))
            if (row.conversationId) observe(file, numericTime(row.timestamp), row.conversationId)
        } else if (provider === 'antigravity') antigravity(path, file)
        else if (source.startsWith('copilot')) await copilot(path, file)
        else if (source.startsWith('db:')) databases(path, file)
        else if (source.startsWith('editor:')) await editors(path, file)
        else await transcripts(path, file)

        if (file.extra) {
          if (location) file.extra.location = location
          if (file.extra.events.length || file.extra.observations?.length) report.files.push(file.extra)
          delete file.extra
        }
        report.files.push(file)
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
  try {
    report.activity = activity()
  } catch {
    /* T3 is optional for a direct scan */
  }
  try {
    report.actions = actions()
  } catch {
    /* Older T3 builds may lack tool history. */
  }
  try {
    report.turnFiles = t3Turns(join(state, 'statev2.sqlite'))
  } catch {
    /* T3 is optional and older versions do not have these projections. */
  }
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
