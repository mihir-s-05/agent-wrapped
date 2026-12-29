import { zstdDecompressSync, Buffer } from '#reader-io'
// The editor databases here store summaries. No message content is exported.
import { goodTime, numericTime, parse, observe, saveUsage, columns, inputParts } from './common.mjs'

export function windsurf(db, file, available) {
  if (!available.has('ItemTable')) return
  const row = db.prepare("SELECT value FROM ItemTable WHERE key='windsurf.acp.metadataCache'").get()
  const cache = parse(row?.value)
  if (!cache?.sessions) return
  for (const [id, session] of Object.entries(cache.sessions)) {
    if (!session || typeof session !== 'object') continue
    const sid = session.sessionId ?? session.id ?? (!Array.isArray(cache.sessions) && id)
    if (!sid) continue
    const at = numericTime(
      session.createdAt ?? session.createdAtMs ?? session.created_at ?? session.startTime,
    )
    const model = session.modelId ?? session.model
    const stats = cache.turnStatsBySession?.[sid]
    const events = Array.isArray(stats) ? stats : Object.values(stats || {})
    if (goodTime(at) || !events.length) observe(file, at, sid, model)
    for (const t of events) {
      if (!t || typeof t !== 'object') continue
      const u = t.usage ?? t
      saveUsage(
        file,
        numericTime(t.completedAt ?? t.timestamp ?? t.timestampMs),
        sid,
        t.requestId ?? t.turnId,
        t.modelId ?? model,
        inputParts(u.inputTokens, u.outputTokens, u.cachedInputTokens, u.cacheCreationTokens),
      )
    }
  }
}

const parts = (u) => [
  u?.input_tokens ?? 0,
  u?.cache_read_input_tokens ?? 0,
  u?.cache_creation_input_tokens ?? 0,
  u?.output_tokens ?? 0,
]
const dbTime = (s) =>
  numericTime(
    typeof s === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)?$/.test(s)
      ? s.replace(' ', 'T') + 'Z'
      : s,
  )
export function zed(db, file, available) {
  if (!available.has('threads')) return
  const cols = columns(db, 'threads')
  const created = cols.has('created_at') ? 'created_at' : 'NULL AS created_at'
  const projection = db.prepare('SELECT id,data_type,data,updated_at,' + created + ' FROM threads')
  for (const row of projection.iterate()) {
    try {
      let content = Buffer.from(row.data)
      if (row.data_type === 'zstd')
        content = zstdDecompressSync(content, { maxOutputLength: 32 * 1024 * 1024 })
      else if (row.data_type !== 'json') continue
      const thread = JSON.parse(content.toString())
      if (thread.imported || !['zed.dev', 'openai-subscribed'].includes(thread.model?.provider)) continue
      const model = thread.model.model
      const time = dbTime(row.created_at ?? thread.created_at ?? row.updated_at)
      const totals = parts(thread.cumulative_token_usage)
      const perCall = Object.entries(thread.request_token_usage ?? {}).filter(([, u]) =>
        parts(u).some(Boolean),
      )
      // Subscribed usage is stored cumulatively and can overlap the request map.
      if (totals.some(Boolean) && (thread.model.provider === 'openai-subscribed' || !perCall.length)) {
        saveUsage(file, time, row.id, row.id, model, totals)
        file.approximate++
      } else
        for (const [id, usage] of perCall) {
          const exact = dbTime(usage.timestamp ?? usage.created_at)
          if (!goodTime(exact)) file.approximate++
          saveUsage(file, goodTime(exact) ? exact : time, row.id, row.id + '/' + id, model, parts(usage))
        }
    } catch {
      file.invalid++
    }
  }
}
