import { basename, dirname, Buffer } from '#reader-io'
import { windsurf, zed } from './desktop.mjs'
import {
  columns,
  inputParts,
  numericTime,
  observe,
  parse,
  recordSpan,
  saveUsage,
  tables,
  withDatabase,
} from './common.mjs'

// Optional fields are projected by name. Neither the server nor the browser
// receives the database rows, message bodies or values in account tables.
function select(db, table, keys) {
  const available = columns(db, table)
  return db
    .prepare(
      'SELECT ' +
        keys.map((k) => (available.has(k) ? '"' + k + '"' : 'NULL AS "' + k + '"')).join(',') +
        ' FROM "' +
        table +
        '"',
    )
    .iterate()
}
export function openMessage(file, m) {
  const u = m.tokens
  if (m.role !== 'assistant') return
  const model = m.modelID ?? m.model?.id ?? m.modelId ?? (typeof m.model === 'string' ? m.model : null)
  const session = m.sessionID ?? m.session_id ?? m.sessionId
  recordSpan(
    file,
    session,
    m.id,
    numericTime(m.time?.created ?? m.time_created),
    numericTime(m.time?.completed ?? m.end),
  )
  if (!u) return
  saveUsage(
    file,
    numericTime(m.time?.created ?? m.time_created ?? m.time?.completed),
    session,
    m.id,
    model,
    [u.input ?? 0, u.cache?.read ?? 0, u.cache?.write ?? 0, (u.output ?? 0) + (u.reasoning ?? 0)],
  )
}
function opencode(db, file, available) {
  for (const name of ['session_message', 'message']) {
    if (!available.has(name)) continue
    const cols = columns(db, name)
    if (!cols.has('data')) continue
    const kind = cols.has('type') ? 'type' : "json_extract(data,'$.role')"
    const time = cols.has('time_created') ? 'time_created' : 'NULL'
    const rows = db.prepare(`SELECT id, session_id,${time} as time_created,
   COALESCE(json_extract(data,'$.modelID'),json_extract(data,'$.model.id'),json_extract(data,'$.modelId')) AS model,
   json_extract(data,'$.time.created') AS start,json_extract(data,'$.time.completed') AS end,
   json_extract(data,'$.tokens') AS usage
   FROM ${name} WHERE json_valid(data) AND ${kind}='assistant'`)
    for (const r of rows.iterate()) {
      const at = numericTime(r.start ?? r.time_created)
      if (!r.usage) {
        observe(file, at, r.session_id, r.model)
        recordSpan(file, r.session_id, r.id, at, numericTime(r.end))
        continue
      }
      openMessage(file, {
        ...r,
        role: 'assistant',
        modelID: r.model,
        time_created: at,
        tokens: parse(r.usage),
      })
    }
  }
}
function cursorCli(db, file, path, available) {
  if (!available.has('meta')) return
  const row = db.prepare('SELECT value FROM meta LIMIT 1').get()
  if (!row) return
  const raw = typeof row.value === 'string' ? row.value : Buffer.from(row.value).toString()
  const m = parse(raw) ?? parse(Buffer.from(raw, 'hex').toString())
  if (!m || !available.has('blobs')) return
  const hasMessages = db
    .prepare(
      `SELECT 1 FROM blobs WHERE
  CASE WHEN json_valid(CAST(data AS TEXT)) THEN json_extract(CAST(data AS TEXT),'$.role') IN ('user','assistant') ELSE 0 END LIMIT 1`,
    )
    .get()
  if (!hasMessages) return
  const sid = m.agentId || basename(dirname(path)),
    model = m.lastUsedModel?.id || m.lastUsedModel
  observe(file, numericTime(m.createdAt), sid, model)
}
function cursorIde(db, file, available) {
  if (!available.has('cursorDiskKV')) return
  const models = new Map()
  for (const { key, value } of db
    .prepare("SELECT key,value FROM cursorDiskKV WHERE key LIKE 'composerData:%'")
    .iterate()) {
    const d = parse(value)
    if (!d) continue
    const sid = d.composerId || key.split(':')[1]
    const model = d.modelConfig?.modelName || d.modelName
    models.set(sid, model)
    if (!d.fullConversationHeadersOnly?.length && !d.conversation?.length) continue
    observe(file, numericTime(d.createdAt), sid, model)
    for (const m of d.conversation ?? []) cursorBubble(m, sid, model, file)
  }
  for (const { key, value } of db
    .prepare("SELECT key,value FROM cursorDiskKV WHERE key LIKE 'bubbleId:%'")
    .iterate()) {
    const sid = key.split(':')[1],
      m = parse(value)
    if (m) cursorBubble(m, sid, models.get(sid), file)
  }
}
function cursorBubble(m, sid, fallbackModel, file) {
  if (![1, 2, 'user', 'assistant'].includes(m.type ?? m.role)) return
  const at = numericTime(m.createdAt || m.timestamp)
  if (!at) return
  const model = m.modelInfo?.modelName || m.modelName || fallbackModel
  const u = m.usageData || m.usage
  const parts = inputParts(
    u?.inputTokens ?? u?.input_tokens,
    u?.outputTokens ?? u?.output_tokens,
    u?.cachedInputTokens ?? 0,
    u?.cacheWriteTokens ?? 0,
  )
  saveUsage(file, at, sid, m.bubbleId || m.id, model, parts)
}
function goose(db, file, available) {
  const seen = new Set()
  if (available.has('usage_ledger')) {
    for (const r of select(db, 'usage_ledger', [
      'id',
      'session_id',
      'created_timestamp',
      'model',
      'input_tokens',
      'output_tokens',
      'cost_source',
    ])) {
      if (!r.created_timestamp || !r.session_id || !(r.input_tokens || r.output_tokens)) continue
      seen.add(r.session_id)
      saveUsage(
        file,
        numericTime(r.created_timestamp),
        r.session_id,
        r.id == null ? null : r.session_id + '/' + r.id,
        r.model,
        [r.input_tokens ?? 0, 0, 0, r.output_tokens ?? 0],
      )
    }
  }
  if (!available.has('sessions')) return
  for (const r of select(db, 'sessions', [
    'id',
    'created_at',
    'model_config_json',
    'input_tokens',
    'output_tokens',
    'accumulated_input_tokens',
    'accumulated_output_tokens',
  ])) {
    if (seen.has(r.id)) continue
    const model = parse(r.model_config_json)?.model_name
    const parts = [
      r.accumulated_input_tokens || r.input_tokens || 0,
      0,
      0,
      r.accumulated_output_tokens || r.output_tokens || 0,
    ]
    if (!parts.some(Boolean)) continue
    saveUsage(file, numericTime(r.created_at), r.id, r.id, model, parts)
    file.approximate++
  }
}
function hermes(db, file, available) {
  if (!available.has('sessions')) return
  const fields = ['model', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens']
  const sessions = new Map()
  for (const row of select(db, 'sessions', ['id', 'started_at', 'message_count', ...fields]))
    sessions.set(row.id, row)
  const seen = new Set()
  function append(r, sid, at, key) {
    const parts = [
      r.input_tokens ?? 0,
      r.cache_read_tokens ?? 0,
      r.cache_write_tokens ?? 0,
      r.output_tokens ?? 0,
    ]
    if (!parts.some(Boolean)) return
    seen.add(sid)
    saveUsage(file, numericTime(at), sid, key, r.model, parts)
    file.approximate++
  }
  if (available.has('session_model_usage')) {
    for (const r of select(db, 'session_model_usage', [
      'session_id',
      'first_seen',
      'provider',
      ...fields,
    ]))
      append(
        r,
        r.session_id,
        r.first_seen ?? sessions.get(r.session_id)?.started_at,
        [r.session_id, r.provider, r.model].join('/'),
      )
  }
  for (const [id, row] of sessions) if (!seen.has(id)) append(row, id, row.started_at, id)
}
export function kiroHistory(file, data, session) {
  for (const row of data?.history || data?.messages || [data]) {
    const m = row?.request_metadata || row?.metadata || row
    const u = m?.token_usage || m?.usage || m
    if (!u) continue
    const parts = [
      u.input_tokens ?? u.uncached_input_tokens ?? u.inputTokenCount ?? u.inputTokens ?? 0,
      u.cache_read_input_tokens ?? u.cacheReadInputTokens ?? 0,
      u.cache_write_input_tokens ?? u.cache_creation_input_tokens ?? u.cacheWriteInputTokens ?? 0,
      u.output_tokens ?? u.outputTokens ?? 0,
    ]
    if (!parts.some(Boolean)) continue
    const time = numericTime(
      m.request_start_timestamp_ms ?? row.timestamp ?? m.timestamp ?? row.createdAt,
    )
    saveUsage(
      file,
      time,
      data.conversation_id || data.sessionId || session,
      m.request_id ?? row.id,
      m.model_id ?? m.model ?? row.modelId ?? data.model,
      parts,
    )
  }
}
export function databases(path, file) {
  return withDatabase(path, (db) => {
    const available = tables(db)
    switch (file.source) {
      case 'db:windsurf':
        return windsurf(db, file, available)
      case 'db:zed':
        return zed(db, file, available)
      case 'db:opencode':
        return opencode(db, file, available)
      case 'db:cursor-cli':
        return cursorCli(db, file, path, available)
      case 'db:cursor':
        return cursorIde(db, file, available)
      case 'db:hermes':
        return hermes(db, file, available)
      case 'db:goose':
        return goose(db, file, available)
      case 'db:kiro':
        if (available.has('conversations_v2'))
          for (const row of db.prepare('SELECT conversation_id,value FROM conversations_v2').iterate()) {
            const data = parse(row.value)
            if (data) kiroHistory(file, data, row.conversation_id)
          }
        break
    }
  })
}
