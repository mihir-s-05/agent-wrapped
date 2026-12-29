import { basename, dirname } from '#reader-io'
import {
  columns,
  count,
  inputParts,
  logRecords,
  numericTime,
  observe,
  recordSpan,
  saveUsage,
  tables,
  withDatabase,
} from './common.mjs'

const metrics = (u) =>
  inputParts(
    u.inputTokens ?? u.input_tokens,
    u.outputTokens ?? u.output_tokens,
    u.cacheReadTokens ?? u.cache_read_tokens,
    u.cacheWriteTokens ?? u.cache_write_tokens,
  )

// Prefer the persistent per-call ledger. Events, ephemeral stream captures and
// shutdown summaries are different views of the same work.
export async function copilotEvents(records, file, session) {
  let model, lastSummary
  const starts = new Map()
  const calls = [],
    live = [],
    messages = []
  for await (const row of records) {
    const d = row.data || {},
      at = numericTime(row.timestamp)
    switch (row.type) {
      case 'session.start':
        session = d.sessionId || session
        model = d.model || d.selectedModel
        break
      case 'session.model_change':
        model = d.newModel || model
        break
      case 'session.auto_mode_resolved':
        model = d.chosenModel || model
        break
      case 'user.message':
        messages.push([at, model])
        break
      case 'assistant.turn_start':
        if (d.turnId != null) starts.set(d.turnId, at)
        break
      case 'assistant.turn_end':
        recordSpan(file, session, d.turnId, starts.get(d.turnId), at)
        starts.delete(d.turnId)
        break
      case 'session.usage_record':
      case 'assistant.usage': {
        const u = d.usage || d
        if (!u) break
        const sid = u.accounting?.sourceSessionId || session
        const key = u.accounting?.usageId || d.apiCallId || row.id
        const event = [at, sid, key, u.model || model, metrics(u)]
        if (row.type === 'session.usage_record') calls.push(event)
        else live.push(event)
        break
      }
      case 'session.shutdown':
        if (d.modelMetrics) lastSummary = { at, models: d.modelMetrics }
        break
    }
  }
  for (const [at, m] of messages) observe(file, at, session, m === 'auto' ? null : m)
  for (const event of calls.length ? calls : live) saveUsage(file, ...event)
  if (!calls.length && !live.length && lastSummary) {
    for (const [name, row] of Object.entries(lastSummary.models)) {
      const parts = metrics(row.usage || row)
      if (!parts?.some(Boolean)) continue
      saveUsage(file, lastSummary.at, session, session + '/shutdown/' + name, name, parts)
      file.approximate++
    }
  }
}
function cliDatabase(db, file) {
  const cols = columns(db, 'assistant_usage_events')
  const field = (k) => (cols.has(k) ? k : 'NULL AS ' + k)
  const projection = [
    'id',
    'event_id',
    'model',
    'copilot_usage_model',
    'cache_read_tokens',
    'cache_write_tokens',
  ]
    .map(field)
    .join(',')
  for (const row of db
    .prepare(
      'SELECT session_id,created_at,input_tokens,output_tokens,' +
        projection +
        ' FROM assistant_usage_events',
    )
    .iterate()) {
    const at = numericTime(row.created_at)
    const id = row.event_id || row.id
    saveUsage(
      file,
      at,
      row.session_id,
      id != null ? row.session_id + '/db/' + id : null,
      row.model || row.copilot_usage_model,
      metrics(row),
    )
  }
}
function span(file, row) {
  const raw = row.attributes || row.Attributes
  if (!raw) return
  const attrs = Array.isArray(raw)
    ? Object.fromEntries(
        raw.map(({ key, value }) => [
          key,
          value?.stringValue ?? value?.intValue ?? value?.doubleValue ?? value,
        ]),
      )
    : raw
  const get = (name) => attrs['gen_ai.' + name]
  if (
    get('operation.name') !== 'chat' &&
    attrs['event.name'] !== 'gen_ai.client.inference.operation.details'
  )
    return
  const num = (name, alt) => Number(get('usage.' + name) ?? get('usage.' + alt) ?? 0)
  const input = num('input_tokens'),
    output = num('output_tokens')
  const sid = get('conversation.id') || attrs['session.id'] || row.traceId || row.trace_id
  const id =
    get('response.id') || attrs['github.copilot.service_request_id'] || row.spanId || row.span_id
  const ns = row.endTimeUnixNano || row.timeUnixNano || row.startTimeUnixNano
  const time = ns
    ? Math.trunc(Number(ns) / 1e6)
    : numericTime(row.timestamp || row.endTime || row.startTime)
  const start = row.startTimeUnixNano
    ? Math.trunc(Number(row.startTimeUnixNano) / 1e6)
    : numericTime(row.startTime)
  const end = row.endTimeUnixNano
    ? Math.trunc(Number(row.endTimeUnixNano) / 1e6)
    : numericTime(row.endTime)
  recordSpan(file, sid, id, start, end)
  if (!count(input) || !count(output) || (!input && !output)) return
  saveUsage(
    file,
    time,
    sid,
    id,
    get('response.model') || get('request.model'),
    inputParts(
      input,
      output,
      num('cache_read.input_tokens', 'cache_read_input_tokens'),
      num('cache_write.input_tokens', 'cache_creation.input_tokens'),
    ),
  )
}
export async function copilot(path, file) {
  if (file.source === 'copilot:cli')
    return copilotEvents(logRecords(path, file), file, basename(dirname(path)))
  if (file.source === 'copilot:otel') {
    for await (const r of logRecords(path, file)) {
      if (r.resourceSpans)
        for (const res of r.resourceSpans)
          for (const group of res.scopeSpans || []) for (const s of group.spans || []) span(file, s)
      else span(file, r)
    }
    return
  }
  withDatabase(path, (db) => {
    const available = tables(db)
    if (available.has('assistant_usage_events')) cliDatabase(db, file)
    else if (file.source === 'copilot:desktop') desktop(db, file, available)
  })
}
function desktop(db, file, available) {
  if (!available.has('sessions')) return
  const fields = columns(db, 'sessions')
  if (!fields.has('total_input_tokens') || !fields.has('total_output_tokens')) return
  const cached = fields.has('total_cached_tokens') ? 'total_cached_tokens' : 'NULL'
  for (const row of db
    .prepare(
      'SELECT id,model,created_at,total_input_tokens,total_output_tokens,' +
        cached +
        ' AS cached FROM sessions',
    )
    .iterate()) {
    const parts = inputParts(row.total_input_tokens, row.total_output_tokens, row.cached ?? 0)
    if (!parts?.some(Boolean)) continue
    saveUsage(file, numericTime(row.created_at), row.id, 'desktop/' + row.id, row.model, parts)
    file.approximate++
  }
}
