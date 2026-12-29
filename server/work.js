import { modelLabel } from '../src/data.js'

// T3's workday uses this limit because a suspended turn may sit open for
// hours. Keep the original duration classification through a year-only scan.
const maxTurnMs = 3 * 3600000

// The first UTC instant on or after a local date. Search by minutes, just
// like calendar(). This also handles skipped midnights and 23/25-hour days.
function midnight(day, stamp) {
  const center = Date.parse(day + 'T00:00Z') / 60000
  let lo = center - 24 * 60,
    hi = center + 24 * 60
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (stamp(mid * 60000).slice(0, 10) < day) lo = mid
    else hi = mid
  }
  return hi * 60000
}
export function yearWindow(year, stamp) {
  return [midnight(year + '-01-01', stamp), midnight(year + 1 + '-01-01', stamp)]
}
export function clipSpans(spans, [from, until]) {
  const clipped = []
  for (const [a, b, session, id, long] of spans || []) {
    if (a >= until || b <= from) continue
    const row = [Math.max(a, from), Math.min(b, until), session, id]
    if (long || b - a > maxTurnMs) row.push(1)
    clipped.push(row)
  }
  return clipped
}

function handoffPairs(tasks) {
  const pairs = new Map()
  let total = 0
  for (const [, , parent, child, completed] of tasks.values()) {
    const from = modelLabel(parent),
      to = modelLabel(child)
    if (
      !from ||
      !to ||
      [from, to].some((model) => /^unknown$/i.test(model)) ||
      from.toLowerCase() === to.toLowerCase()
    )
      continue
    const key = (from + '\n' + to).toLowerCase()
    if (!pairs.has(key)) pairs.set(key, { from, to, count: 0 })
    const pair = pairs.get(key)
    pair.count++
    if (completed != null) {
      pair.reported = (pair.reported ?? 0) + 1
      pair.completed = (pair.completed ?? 0) + completed
    }
    total++
  }
  return {
    total,
    pairs: [...pairs.values()].sort(
      (a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
    ),
  }
}

// An agent here is a running session. A stream of individual requests and
// the T3 turn wrapping them can describe the same work. Union those intervals
// inside a session, then count simultaneous sessions across all machines.
function mergeSpans(turns) {
  const spans = []
  for (const span of turns.sort(
    (a, b) => a.session.localeCompare(b.session) || a.start - b.start || b.end - a.end,
  )) {
    const last = spans.at(-1)
    if (last?.session === span.session && last.end > span.start) last.end = Math.max(last.end, span.end)
    else spans.push({ ...span })
  }
  return spans
}

function concurrency(spans, stamp) {
  const changes = []
  for (const { start, end } of spans) changes.push([start, 1], [end, -1])
  // Half-open intervals: a turn that ends exactly when another begins
  // doesn't briefly count as a second agent.
  changes.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let active = 0,
    count = 0,
    at
  for (const [time, change] of changes) {
    active += change
    if (active > count) {
      count = active
      at = time
    }
  }
  const lanes = spans
    .filter((s) => s.start <= at && s.end > at)
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .map(({ start, end, file }) => ({ start: start - at, end: end - at, provider: file.provider }))
  return { at: stamp(at), count, lanes }
}

function splitDays(spans, stamp) {
  const days = new Map(),
    boundaries = new Map(),
    sessions = new Set(),
    visits = new Map()
  let totalMs = 0,
    wallMs = 0,
    until = 0
  for (const { start, end, session, file } of spans.sort((a, b) => a.start - b.start)) {
    sessions.add(session)
    totalMs += end - start
    wallMs += Math.max(0, end - Math.max(until, start))
    until = Math.max(until, end)
    const finalDay = stamp(end - 1).slice(0, 10)
    for (let t = start; t < end;) {
      const day = stamp(t).slice(0, 10)
      if (day !== finalDay && !boundaries.has(day)) {
        const next = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10)
        boundaries.set(day, midnight(next, stamp))
      }
      const stop = day === finalDay ? end : boundaries.get(day)
      if (!days.has(day)) days.set(day, { day, ms: 0, sessions: new Set() })
      const item = days.get(day)
      item.ms += stop - t
      if (!item.sessions.has(session)) {
        item.sessions.add(session)
        if (!visits.has(file)) visits.set(file, [])
        visits.get(file).push([t, session])
      }
      t = stop
    }
  }
  const ranked = [...days.values()]
    .map(({ day, ms, sessions }) => ({ day, ms, sessions: sessions.size }))
    .sort((a, b) => b.ms - a.ms || a.day.localeCompare(b.day))
  return { visits, time: { totalMs, wallMs, sessions: sessions.size, days: ranked } }
}

export function agentWork(files, year, stamp) {
  const window = yearWindow(year, stamp)
  const turns = new Map(),
    tasks = new Map()
  for (const group of files.values()) {
    const timed = new Set(
      group
        .filter(
          (f) =>
            !f.source?.startsWith('t3:') && f.spans?.some(([a, b]) => a < window[1] && b > window[0]),
        )
        .map((f) => f.provider),
    )
    for (const file of group) {
      for (const row of file.handoffs || []) {
        const [at, id] = row
        if (at >= window[0] && at < window[1] && (!tasks.has(id) || file.source === 't3:tasks'))
          tasks.set(id, row)
      }
      if (file.source === 't3:unlinked' && timed.has(file.provider)) continue
      for (const [start, end, session, id, long] of clipSpans(file.spans, window)) {
        const prev = turns.get(id)
        const native = !file.source?.startsWith('t3:')
        if (
          !prev ||
          (native && !prev.native) ||
          (native === prev.native && (start < prev.start || (start === prev.start && end > prev.end)))
        )
          turns.set(id, { start, end, session, file, native, long })
      }
    }
  }
  const handoffs = handoffPairs(tasks)
  if (!turns.size) return { visits: new Map(), work: { time: null, handoffs } }
  const all = [...turns.values()]
  const measured = all.filter((t) => !t.long)
  const spans = mergeSpans(measured)
  const { visits, time } = splitDays(spans, stamp)
  // A suspended turn is still evidence of a session. Count its start once
  // without inventing activity on every intervening day.
  for (const { long, file, start, session } of all) {
    if (!long) continue
    if (!visits.has(file)) visits.set(file, [])
    visits.get(file).push([start, session])
  }
  time.excluded = all.length - measured.length
  time.peak = concurrency(time.excluded ? mergeSpans(all) : spans, stamp)
  return { visits, work: { time, handoffs } }
}
