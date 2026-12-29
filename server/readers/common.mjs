import { hash, chunks, withDatabase, Buffer } from '#reader-io'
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

// Use the same opaque session identity as the token ledger. An interval
// needs a measured start and finish, never two neighboring messages.
export function recordSpan(file, session, turn, start, end) {
  if (!goodTime(start) || !goodTime(end) || start >= end) return
  const sid = hash(file.provider + '/' + (session || file.key))
  const key = hash(sid + '/' + (turn ?? [start, end].join('/')))
  ;(file.spans ??= []).push([start, end, sid, key])
}
export function recordHandoff(file, time, task, parent, child, status) {
  const from = nameOf(parent)
  const to = nameOf(child)
  if (
    !goodTime(time) ||
    !task ||
    from === 'unknown' ||
    to === 'unknown' ||
    from === to ||
    /[\0-\x1f]/.test(from + to)
  )
    return
  const row = [time, hash(file.provider + '/task/' + task), from, to]
  if (status != null) row.push(status === 'completed' ? 1 : 0)
  ;(file.handoffs ??= []).push(row)
}

// Only skip a known outer record. Recent Codex logs add an ordinal and
// include tool output inside item_completed as well as response_item.
const codexBody =
  /^\{(?:"timestamp":"[\dT:.Z+-]+",)?(?:"ordinal":\d+,)?"type":"(?:response_item|compacted|event_msg","payload":\{"type":"(?:item_completed|item_started|exec_command_end|agent_message|user_message|agent_reasoning|mcp_tool_call_end|patch_apply_end))"/
const codexMetadata =
  /"(?:session_meta|turn_context|token_usage_record|task_started|task_complete|turn_aborted|token_count)"/
const tokenCount = Buffer.from('"token_count"')
const usage = Buffer.from('"usage"')
const turnDuration = Buffer.from('"turn_duration"')

// Skip non-usage lines while they are still bytes. Tool payloads can be many MB.
async function* logRecords(path, file, sizeHint) {
  const codex = file.source !== 'records' && file.provider === 'codex'
  const claude = file.source !== 'records' && file.provider === 'claude'
  let pending = [],
    size = 0,
    skip = false
  function decode(buf) {
    if (!buf.length || (buf.length === 1 && buf[0] === 13)) return
    if (codex) {
      const head = buf.toString('latin1', 0, 200)
      if (codexBody.test(head) || (!codexMetadata.test(head) && !buf.includes(tokenCount))) return
    } else if (claude && !buf.includes(usage) && !buf.subarray(0, 250).includes(turnDuration)) return
    try {
      return JSON.parse(buf.toString('utf8'))
    } catch {
      file.invalid++
    }
  }
  for await (const chunk of chunks(path, sizeHint)) {
    let offset = 0,
      end
    if (skip) {
      end = chunk.indexOf(10)
      if (end < 0) continue
      offset = end + 1
      skip = false
    }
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
      if (!size && codex && codexBody.test(chunk.toString('latin1', offset, offset + 200))) {
        skip = true
        continue
      }
      size += chunk.length - offset
      if (size <= 64 * 1024 * 1024) pending.push(chunk.subarray(offset))
    }
  }
  if (size && size <= 64 * 1024 * 1024) {
    const obj = decode(Buffer.concat(pending))
    if (obj) yield obj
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
