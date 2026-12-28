import { readFile } from 'node:fs/promises'
import { dirname, basename, join } from 'node:path'
import { count, goodTime, numericTime, parse, saveUsage, inputParts, logRecords } from './common.mjs'

const num = (...args) => args.find(count) ?? 0
function cacheParts(usage) {
  const u = usage
  const output = num(u.output_tokens, u.outputTokens, u.completion_tokens)
  const read = num(
    u.cache_read_input_tokens,
    u.cacheReadInputTokens,
    u.cacheReadTokens,
    u.cache_read_tokens,
    u.cacheTokens,
    u.prompt_cache_hit_tokens,
    u.cached_tokens,
    u.prompt_tokens_details?.cached_tokens,
  )
  const write = num(
    u.cache_creation_input_tokens,
    u.cacheCreationInputTokens,
    u.cacheWriteTokens,
    u.cache_write_tokens,
    u.cachedWriteTokens,
    u.prompt_cache_write_tokens,
  )
  const miss = u.cachedMissTokens ?? u.cacheMissTokens
  if (count(miss)) return [miss, read, write, output]
  const input = num(u.input_tokens, u.inputTokens, u.prompt_tokens)
  const total = u.total_tokens ?? u.totalTokens
  if (total === input + output || (u.prompt_tokens != null && total !== input + output + read + write))
    return inputParts(input, output, read, write)
  return [input, read, write, output]
}

export function buddy(file, r, ctx) {
  const m = r.message ?? r
  const d = r.providerData ?? m.providerData
  if ((m.role ?? r.role ?? r.type) !== 'assistant') return
  const u = m.usage ?? d?.usage ?? d?.rawUsage ?? r.usage ?? m.usageMetadata
  const at = numericTime(r.timestamp ?? m.timestamp)
  const sid = r.sessionId ?? r.session_id ?? ctx.id
  const model = m.model ?? d?.model ?? d?.requestModelId ?? r.model
  const id = d?.messageId ?? m.id ?? r.id ?? r.uuid ?? d?.traceId
  let parts = null
  if (u?.promptTokenCount != null) {
    const prompt = u.promptTokenCount,
      out = u.candidatesTokenCount ?? 0
    parts = inputParts(
      prompt,
      out + (u.totalTokenCount === prompt + out ? 0 : (u.thoughtsTokenCount ?? 0)),
      u.cachedContentTokenCount ?? 0,
    )
  } else if (u) parts = cacheParts(u)
  saveUsage(file, at, sid, id, model, parts)
}
export function augment(file, r, ctx) {
  const sid = r.sessionId ?? ctx.id
  for (const turn of r.chatHistory ?? []) {
    if (turn.completed === false || !turn.exchange) continue
    const e = turn.exchange
    const node = e.response_nodes?.findLast(
      (n) => n.token_usage && cacheParts(n.token_usage).some(Boolean),
    )
    const model = e.model_id ?? r.agentState?.modelId
    const at = numericTime(turn.finishedAt)
    if (!node && !turn.completed) continue
    const key = e.request_id ?? (turn.sequenceId != null ? sid + '/' + turn.sequenceId : null)
    saveUsage(file, at, sid, key, model, node ? cacheParts(node.token_usage) : null)
  }
}
export function junie(file, r, ctx) {
  const event = r.event?.agentEvent
  if (event?.kind !== 'LlmResponseMetadataEvent' || !Array.isArray(event.modelUsage)) return
  const at = numericTime(r.timestampMs)
  for (const [i, u] of event.modelUsage.entries()) {
    const parts = [
      num(u.inputTokens, u.input),
      num(u.cacheInputTokens, u.cacheReadInputTokens, u.cacheRead),
      num(u.cacheCreateTokens, u.cacheCreationInputTokens, u.cacheWrite),
      num(u.outputTokens, u.output) + num(u.reasoningTokens, u.reasoningOutputTokens, u.thinkingTokens),
    ]
    saveUsage(file, at, ctx.id, [ctx.id, r.id ?? at, u.model, i].join('/'), u.model, parts)
  }
}
export function devin(file, r, ctx) {
  if (r.kind !== 'node') return
  const m = r.node?.message
  if (m?.role !== 'assistant') return
  const meta = m.metadata,
    u = meta?.metrics
  const parts = u
    ? [num(u.input_tokens), num(u.cache_read_tokens), num(u.cache_creation_tokens), num(u.output_tokens)]
    : null
  saveUsage(
    file,
    numericTime(meta?.created_at ?? r.at),
    ctx.id,
    meta?.request_id ?? ctx.id + '/' + r.node.id,
    meta?.generation_model,
    parts,
  )
}
const counters = (s) => [
  s.input_tokens ?? 0,
  s.output_tokens ?? 0,
  s.cache_read_tokens ?? 0,
  s.cache_write_tokens ?? 0,
]
function difference(now, before) {
  const values = counters(now),
    previous = counters(before ?? {})
  return values.map((n, i) => Math.max(0, n - previous[i]))
}
export async function fx(path, file) {
  const sid = basename(dirname(path))
  if (path.endsWith('usage-v2.json')) {
    const r = JSON.parse(await readFile(path, 'utf8'))
    const meta = parse(await readFile(join(dirname(path), 'session.json'), 'utf8').catch(() => ''))
    const at = numericTime(meta?.created_at_ms ?? meta?.updated_at_ms)
    const total = r.snapshot
    if (!total) return
    for (const usage of total.models?.length ? total.models : [total]) {
      saveUsage(file, at, sid, [sid, usage.model].join('/'), usage.model, inputParts(...counters(usage)))
      if (goodTime(at)) file.approximate++
    }
    return
  }
  let index = -1,
    fork = 0,
    last,
    pending = []
  const flush = () => {
    for (const call of pending)
      saveUsage(file, call.time, sid, sid + '/' + call.seq, call.model, inputParts(...call.counts))
    pending = []
  }
  for await (const f of logRecords(path, file)) {
    if (f.v !== 1 || !count(f.seq) || f.seq <= index) continue
    index = f.seq
    if (f.kind === 'session_created') {
      fork = f.forked_from?.seq ?? 0
      continue
    }
    if (f.kind === 'item' && f.type === 'model_call' && f.data) {
      const d = f.data
      const match = pending.find(
        (c) => c.model == null && d.input_tokens === c.counts[0] && d.output_tokens === c.counts[1],
      )
      if (match) {
        match.model = d.served_model ?? d.routed_model ?? d.model
        if (goodTime(numericTime(d.at_ms))) match.time = numericTime(d.at_ms)
      }
      continue
    }
    const next =
      f.kind === 'snapshot' ? f.state?.usage : f.kind === 'set' && f.key === 'usage' ? f.value : null
    if (!next) continue
    const counts = difference(next, last)
    last = next
    if (f.seq > fork && counts.some(Boolean))
      pending.push({ time: numericTime(f.ts), seq: f.seq, counts })
  }
  flush()
}
