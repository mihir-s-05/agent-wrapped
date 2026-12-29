import { basename, Buffer } from '#reader-io'
import {
  blankFile,
  count,
  goodTime,
  numericTime,
  observe,
  record,
  recordHandoff,
  recordSpan,
  logRecords,
  withDatabase,
} from './common.mjs'
import { copilot } from './copilot.mjs'
import { editors } from './editors.mjs'
import { transcripts } from './transcripts.mjs'
import { databases } from './databases.mjs'
import { records } from './records.mjs'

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
// This index lives only for the file batch being read. Never send the
// original thread IDs (or the model history used to resolve them) onward.
export function linkCodexSpawns(links) {
  const sessions = new Map(),
    owners = new Map()
  // A fork can contain its parent's turns, re-stamped at the time of the
  // fork. Keep the original copy of a shared Codex turn UUID.
  const ordered = [...links].sort(([, a], [, b]) => (a.spawned || 0) - (b.spawned || 0))
  for (const [file, { session, turns, spawned, ancestor }] of ordered) {
    if (!sessions.has(session)) sessions.set(session, new Map())
    const index = sessions.get(session)
    const copies = new Set()
    for (const turn of turns) {
      const owner = owners.get(turn.id)
      if (
        spawned &&
        owner &&
        owner !== session &&
        (owner === ancestor || /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(turn.id))
      ) {
        copies.add(turn.span)
        continue
      }
      owners.set(turn.id, session)
      index.set(turn.id, turn)
    }
    if (copies.size) file.spans = file.spans.filter((row) => !copies.has(row))
  }
  for (const [file, { parent, session, spawned }] of links) {
    if (!parent || !sessions.has(parent) || parent === session) continue
    const sending = [...sessions.get(parent).values()].filter(
      (t) => t.start <= spawned && spawned < t.end,
    )
    if (sending.length !== 1) continue
    const first = [...sessions.get(session).values()].sort((a, b) => a.start - b.start)[0]
    if (!first || first.start < spawned) continue
    recordHandoff(file, first.end, 'spawn/' + session, sending[0].model, first.model, first.status)
  }
}

// Restored histories sometimes stamp a whole batch at its write time.
// The payload dates are in seconds. Keep the more precise log timestamp
// only when it agrees, then use the measured duration if one is present.
function codexInterval(began, payload, loggedEnd, forkedAt) {
  const recordedStart = numericTime(payload.started_at ?? began?.started)
  const recordedEnd = numericTime(payload.completed_at)
  const precise = (recorded, logged) =>
    !goodTime(recorded) || (goodTime(logged) && Math.abs(recorded - logged) < 1000) ? logged : recorded
  let start = precise(recordedStart, began?.at)
  let end = precise(recordedEnd, loggedEnd)
  const duration = count(payload.duration_ms) && payload.duration_ms > 0 ? payload.duration_ms : 0
  if (forkedAt) {
    const second = Math.floor(forkedAt / 1000) * 1000
    if (recordedStart < second || recordedEnd < second) return
  }
  if (duration) {
    if (
      goodTime(recordedStart) &&
      !goodTime(recordedEnd) &&
      (!goodTime(end) || Math.abs(end - start - duration) >= 1000)
    )
      end = start + duration
    else start = end - duration
  }
  if (forkedAt && start < forkedAt) {
    // A second-resolution start can round down across the spawn instant.
    if (!goodTime(recordedStart) || start < forkedAt - 1000) return
    start = forkedAt
    if (duration) end = start + duration
  }
  if (goodTime(start) && goodTime(end) && start < end) return [start, end]
}

export async function codex(records, file, links) {
  const starts = new Map()
  const models = new Map(),
    turns = []
  let session,
    parent,
    ancestor,
    model,
    forkedAt,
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
      parent = p.source?.subagent?.thread_spawn?.parent_thread_id
      ancestor = p.forked_from_id || parent
      if (ancestor) {
        anchor = t
        const created = numericTime(p.timestamp)
        forkedAt = goodTime(created) ? created : t
      }
    }
    if (obj.type === 'event_msg' && p.type === 'task_started' && p.turn_id) {
      starts.set(p.turn_id, { at: t, started: p.started_at })
    }
    if (obj.type === 'event_msg' && ['task_complete', 'turn_aborted'].includes(p.type)) {
      const interval = codexInterval(starts.get(p.turn_id), p, t, forkedAt)
      starts.delete(p.turn_id)
      if (interval) {
        const [start, end] = interval
        recordSpan(file, session, p.turn_id, start, end)
        if (links && p.turn_id)
          turns.push({
            id: p.turn_id,
            start,
            end,
            span: file.spans.at(-1),
            model: models.get(p.turn_id),
            status: p.type === 'task_complete' && !p.error ? 'completed' : 'interrupted',
          })
      }
      models.delete(p.turn_id)
    }
    if (obj.type === 'turn_context') {
      flushSamples()
      if (links && p.turn_id && p.model) models.set(p.turn_id, p.model)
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
  if (links && session && turns.length)
    links.set(file, { session, parent, ancestor, spawned: forkedAt, turns })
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
    if (r?.type === 'system' && r.subtype === 'turn_duration' && count(r.durationMs)) {
      const end = numericTime(r.timestamp)
      recordSpan(file, r.sessionId, r.uuid, end - r.durationMs, end)
      continue
    }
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

export async function readSession(path, { key, provider, source, location, size }, links) {
  const file = blankFile(key, provider, source, /\.zstd?$/i.test(path))
  if (location) file.location = location
  if (source === 'records') await records(path, file)
  else if (provider === 'claude') await claude(logRecords(path, file, size), file)
  else if (provider === 'codex') await codex(logRecords(path, file, size), file, links)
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
    const { extra } = file
    delete file.extra
    if (location) extra.location = location
    if (extra.events.length || extra.observations?.length) return [extra, file]
  }
  return [file]
}
