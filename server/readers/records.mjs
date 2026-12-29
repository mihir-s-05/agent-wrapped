import { readFile, basename } from '#reader-io'
// A small interchange format for tools without a native reader. Read named
// metadata fields only. Never try to find usage inside a message or tool output.
import {
  count,
  goodTime,
  inputParts,
  logRecords,
  numericTime,
  recordHandoff,
  recordSpan,
  saveUsage,
} from './common.mjs'

function parts(u) {
  if (!u || typeof u !== 'object') return null
  const input = u.input_tokens ?? u.inputTokens ?? u.prompt_tokens ?? u.input
  const output = u.output_tokens ?? u.outputTokens ?? u.completion_tokens ?? u.output
  const read =
    u.cached_input_tokens ??
    u.cachedInputTokens ??
    u.input_tokens_details?.cached_tokens ??
    u.prompt_tokens_details?.cached_tokens ??
    u.cache_read_input_tokens ??
    0
  const write = u.cache_creation_input_tokens ?? u.cacheCreationTokens ?? 0
  if (count(input) && count(output)) {
    // Anthropic reports cache reads and writes separately from new input.
    if (
      (u.cache_read_input_tokens != null || u.cache_creation_input_tokens != null) &&
      count(read) &&
      count(write)
    )
      return [input, read, write, output]
    return inputParts(input, output, read, write)
  }
  const total = u.total_tokens ?? u.totalTokens ?? u.tokens
  if (count(total)) return [0, 0, 0, 0, 0, total]
  return null
}

export async function records(path, file) {
  const rows = /\.json$/i.test(path)
    ? [JSON.parse(await readFile(path, 'utf8'))]
    : logRecords(path, file)
  const fallback = basename(path).replace(/\.(jsonl?|ndjson)(\.zstd?)?$/i, '')
  for await (const record of rows) {
    const entries = Array.isArray(record)
      ? record
      : Array.isArray(record?.records)
        ? record.records
        : [record]
    for (const row of entries) {
      if (!row || typeof row !== 'object') continue
      const session = row.sessionId ?? row.session_id ?? row.conversation_id
      const start = numericTime(row.startedAt ?? row.started_at)
      const end = numericTime(row.completedAt ?? row.completed_at ?? row.endedAt)
      const time = numericTime(
        row.timestamp ?? row.created_at ?? row.createdAt ?? row.created ?? row.time ?? end,
      )
      const usage = parts(row.usage ?? row)
      // Session-only entries need an explicit identity. A random JSON file
      // with a timestamp alone is not evidence of agent activity.
      if (!usage && !session) continue
      if (!goodTime(time)) {
        file.undated = (file.undated ?? 0) + 1
        continue
      }
      const request = row.requestId ?? row.request_id ?? row.response_id ?? row.id
      const model = row.model ?? row.modelId
      recordSpan(file, session || fallback, request, start, end)
      if (row.parentModel && request)
        recordHandoff(file, goodTime(end) ? end : time, request, row.parentModel, model)
      saveUsage(file, time, session || fallback, request, model, usage)
    }
  }
}
