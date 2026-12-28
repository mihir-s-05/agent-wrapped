import { readFile } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import {
  blankFile,
  count,
  goodTime,
  hash,
  inputParts,
  logRecords,
  numericTime,
  observe,
  parse,
  saveUsage,
} from './common.mjs'

const stem = (p) => basename(p).replace(/\.jsonl?$/i, '')
const modelName = (m) => (typeof m === 'string' ? m.replace(/^copilot\//i, '') : m?.id)
const usageFromResult = (r) => {
  const a = r?.usage,
    b = r?.metadata
  if (count(a?.promptTokens) && count(a?.completionTokens)) return a
  if (count(b?.promptTokens) && count(b?.outputTokens)) return b
  return null
}
function request(r) {
  if (!r || typeof r !== 'object') return {}
  return {
    requestId: r.requestId,
    responseId: r.responseId,
    timestamp: r.timestamp,
    modelId: r.modelId,
    agent: r.agent?.id,
    providerRequestId: r.providerRequestId,
    promptTokens: r.promptTokens,
    completionTokens: r.completionTokens,
    result: usageFromResult(r.result),
    resolved: r.result?.metadata?.resolvedModel,
    hasError: !!r.result?.errorDetails,
    answered: !!(r.responseId || r.result || r.response?.length),
    canceled: r.isCanceled,
  }
}
// VS Code's JSONL is a mutation log. Replay just the usage-bearing fields,
// including array truncation and replacements, never arbitrary object paths.
export async function vscode(records, file, session) {
  let requests = [],
    imported = false,
    createdAt,
    lastAt,
    provider
  for await (const row of records) {
    const { kind, k, v } = row
    if (kind === 0 || kind === undefined) {
      const state = kind === 0 ? v : row
      if (!state || !Array.isArray(state.requests)) continue
      session = state.sessionId || session
      imported = state.isImported
      provider = state.providerId
      createdAt = numericTime(state.creationDate)
      lastAt = numericTime(state.lastMessageDate)
      requests = state.requests.map(request)
      continue
    }
    if (k?.length === 1 && k[0] === 'lastMessageDate') lastAt = numericTime(v)
    if (k?.length === 1 && k[0] === 'creationDate') createdAt = numericTime(v)
    if (k?.[0] !== 'requests') continue
    if (k.length === 1) {
      if (kind === 2 && Number.isSafeInteger(row.i) && row.i >= 0)
        requests.length = Math.min(requests.length, row.i)
      if (kind !== 2) requests = []
      if (Array.isArray(v)) for (const r of v) requests.push(request(r))
      continue
    }
    const index = k[1]
    if (!Number.isSafeInteger(index) || index < 0 || index >= requests.length) continue
    if (k.length === 2) {
      requests[index] = request(v)
      continue
    }
    const r = requests[index],
      field = k[2]
    if (field === 'result') {
      if (k.length === 3) {
        r.result = usageFromResult(v)
        r.resolved = v?.metadata?.resolvedModel
        r.hasError = !!v?.errorDetails
        r.answered = !!v
      } else if (k[3] === 'usage' || k[3] === 'metadata') {
        if (k.length === 4) {
          r.result = usageFromResult({ [k[3]]: v }) ?? r.result
          r.resolved = v?.resolvedModel || r.resolved
        } else if (['promptTokens', 'completionTokens', 'outputTokens', 'cachedTokens'].includes(k[4]))
          (r.result ??= {})[k[4]] = v
      }
    } else if (
      k.length === 3 &&
      [
        'timestamp',
        'modelId',
        'requestId',
        'responseId',
        'providerRequestId',
        'promptTokens',
        'completionTokens',
      ].includes(field)
    )
      r[field] = v
    else if (field === 'response' && v?.length) r.answered = true
  }
  if (imported) return
  const missing = new Map()
  for (const [i, r] of requests.entries()) {
    const u = r.result,
      model = modelName(r.resolved) || modelName(r.modelId)
    const p = r.modelId || provider || ''
    const thirdParty = typeof p === 'string' && p.includes('/') && !/^copilot\//i.test(p)
    const out = thirdParty
      ? (file.extra ??= blankFile(hash('vscode/' + file.key), 'vscode', 'editor:other'))
      : file
    const time = numericTime(r.timestamp)
    const input = u?.promptTokens ?? r.promptTokens,
      output = u?.completionTokens ?? u?.outputTokens ?? r.completionTokens
    const parts = inputParts(input, output, u?.cachedTokens ?? u?.cachedInputTokens ?? 0)
    if (!parts && (r.canceled || r.hasError || !r.answered)) continue
    const id = r.providerRequestId || r.requestId || r.responseId || [session, time, i].join('/')
    if (!goodTime(time)) missing.set(out, model === 'auto' ? null : model)
    saveUsage(out, time, session, 'vscode/' + id, model === 'auto' ? null : model, parts)
  }
  // Older VS Code stores date the whole chat but omit the per-request time.
  // Keep only actual session endpoints. Do not place usage on an inferred day.
  for (const [out, model] of missing) {
    if (out.events.length || out.observations?.length) continue
    if (goodTime(createdAt)) observe(out, createdAt, session, model)
    if (goodTime(lastAt) && (!goodTime(createdAt) || lastAt > createdAt))
      observe(out, lastAt, session, model)
  }
}

function standard(u) {
  if (!u) return null
  return inputParts(
    u.inputTokens ?? u.input_tokens ?? u.prompt_tokens,
    u.outputTokens ?? u.output_tokens ?? u.completion_tokens,
    u.cachedInputTokens ?? u.cache_read_tokens ?? u.cached_tokens ?? 0,
    u.cacheWriteTokens ?? u.cache_write_tokens ?? 0,
  )
}
export async function editors(path, file) {
  const source = file.source
  if (source === 'editor:vscode')
    return vscode(
      path.endsWith('.jsonl') ? logRecords(path, file) : [JSON.parse(await readFile(path, 'utf8'))],
      file,
      stem(path),
    )
  if (source === 'editor:cursor') {
    // A transcript can lack both usage and timestamps. Its CLI metadata is
    // handled separately. Never infer a day from the filesystem mtime.
    for await (const row of logRecords(path, file)) {
      if (row.role !== 'assistant') continue
      const time = numericTime(
        row.timestamp ?? row.timestampMs ?? row.createdAt ?? row.message?.timestamp,
      )
      saveUsage(
        file,
        time,
        row.sessionId ?? stem(path),
        row.id ?? row.message?.id,
        row.model || row.message?.model,
        standard(row.usage || row.message?.usage),
      )
    }
    return
  }
  const doc = JSON.parse(await readFile(path, 'utf8'))
  if (source === 'editor:cursor-cache') {
    if (doc?.version !== 2 || !Array.isArray(doc.strings)) return
    for (const account of Object.values(doc.accounts || {}))
      for (const r of account.records || []) {
        if (!Array.isArray(r)) continue
        const [at, m, s, a, b, c, d, , id] = r
        saveUsage(file, at, doc.strings[s], id, doc.strings[m], [a, b, c, d])
      }
    return
  }
  if (source === 'editor:grokbot') {
    const rows = doc.value?.entries
    if (!Array.isArray(rows)) return
    // A persisted chat has one blob per conversation. Blob keys are hashed
    // before export. Never interpret strings in chat content as usage data.
    const session = doc.value.conversationId ?? doc.value.threadId ?? basename(path)
    for (const row of rows) {
      const time = numericTime(row.timestampMs)
      if (row.kind === 'message' && row.role === 'user') observe(file, time, session)
      if (row.kind !== 'message' && row.kind !== 'send-message' && row.kind !== 'event') continue
      const u = row.usage || row.message?.usage
      if (row.role !== 'assistant' && !u) continue
      saveUsage(file, time, session, row.id, row.model ?? row.message?.model ?? u?.model, standard(u))
    }
    return
  }
  if (source === 'editor:tasks') {
    if (!Array.isArray(doc)) return
    const sid = basename(dirname(path))
    for (const row of doc) {
      if (row?.type !== 'say' || row.say !== 'api_req_started') continue
      const d = parse(row.text)
      if (!d) continue
      const a = d.tokensIn,
        b = d.tokensOut,
        read = d.cacheReads ?? 0,
        write = d.cacheWrites ?? 0
      const parts =
        file.provider === 'cline' || a < read + write
          ? [a, read, write, b]
          : inputParts(a, b, read, write)
      saveUsage(
        file,
        numericTime(row.ts),
        sid,
        row.id,
        d.modelId || d.model,
        count(a) && count(b) ? parts : null,
      )
    }
    return
  }
  if (source === 'editor:cline') {
    for (const row of doc.messages || []) {
      if (!row?.metrics) continue
      const time = numericTime(row.ts)
      if (!goodTime(time)) {
        file.undated = (file.undated || 0) + 1
        continue
      }
      const m = row.metrics
      saveUsage(
        file,
        time,
        doc.sessionId ?? stem(path),
        row.id,
        row.modelInfo?.id,
        inputParts(m.inputTokens, m.outputTokens, m.cacheReadTokens, m.cacheWriteTokens),
      )
    }
  }
}
