import { basename, dirname, join, readFile, readdir } from '#reader-io'
import { fx, augment, devin, junie, buddy } from './additional.mjs'
import {
  goodTime,
  inputParts,
  logRecords,
  numericTime,
  observe,
  parse,
  recordSpan,
  saveUsage,
} from './common.mjs'
import { kiroHistory, openMessage } from './databases.mjs'

const stem = (p) => basename(p).replace(/(?:\.settings)?\.jsonl?(?:\..*)?$/i, '')
const netParts = (u) => [
  u.input ?? u.inputTokens ?? 0,
  u.cacheRead ?? u.cacheReadTokens ?? u.cacheReadInputTokens ?? 0,
  u.cacheWrite ?? u.cacheWriteTokens ?? u.cacheCreationTokens ?? u.cacheCreationInputTokens ?? 0,
  u.output ?? u.outputTokens ?? 0,
]
const grossParts = (u) =>
  inputParts(
    u.inputTokens ?? u.input_tokens,
    u.outputTokens ?? u.output_tokens,
    u.cachedReadTokens ??
      u.cacheReadTokens ??
      u.cached_input_tokens ??
      u.cache_read_tokens ??
      u.cached_tokens ??
      0,
    u.cachedWriteTokens ?? u.cacheWriteTokens ?? u.cache_write_tokens ?? 0,
  )
function pi(file, r, ctx) {
  if (r.type === 'session') {
    ctx.id = r.id || ctx.id
    return
  }
  if (r.type === 'model_change') {
    ctx.model = r.modelId || r.model
    return
  }
  const m = r.message
  if (!['compaction', 'branch_summary'].includes(r.type) && m?.role !== 'assistant') return
  const u = m?.usage ?? r.usage ?? r.details?.usage
  const model = m?.model ?? r.model ?? ctx.model
  const time = numericTime(r.timestamp ?? m?.timestamp)
  if (!u) {
    if (m) observe(file, time, ctx.id, model)
    return
  }
  const parts = netParts(u)
  // OpenClaw's OpenAI-compatible histories sometimes report gross input.
  if (u.totalTokens === parts[0] + parts[3] && parts[0] >= parts[1] + parts[2])
    parts[0] -= parts[1] + parts[2]
  const id = m?.responseId || r.responseId || (r.id ? ctx.id + '/' + r.id : null)
  saveUsage(file, time, ctx.id, id, model, parts)
}
function muse(file, r) {
  const e = r.payload?.event
  if (
    !['model_completed', 'automated_review_completed'].includes(e?.kind) ||
    !e.usage ||
    r.stream?.kind !== 'session'
  )
    return
  saveUsage(
    file,
    numericTime(r.recorded_at),
    r.stream.id,
    r.payload.source_run_record_id || r.id,
    e.model?.model_id || e.model,
    grossParts(e.usage),
  )
}
function dsh(file, r, ctx) {
  const d = r.data
  if (r.type === 'session') {
    ctx.id = r.id || ctx.id
    ctx.seed = r.seedLength || 0
    return
  }
  if (r.type === 'request/header') {
    ctx.model = d?.header?.config?.model
    return
  }
  if (
    !d ||
    r.seq < ctx.seed ||
    !['assistant/message', 'compaction/summary', 'assistant/error', 'assistant/aborted'].includes(r.type)
  )
    return
  const source = d.message?.source
  const model = source?.replayState?.response?.responseModel || source?.model || ctx.model
  const stream = d.stream || d.message?.stream
  const u =
    d.usage ??
    (Array.isArray(stream) &&
      stream.findLast((x) => x.type === 'chunk' && x.chunk?.type === 'usage')?.chunk?.usage)
  if (!u) return
  saveUsage(
    file,
    numericTime(r.time),
    ctx.id,
    [ctx.id, r.type, d.message?.id ?? d.compactionId ?? r.seq ?? r.time].join('/'),
    model,
    netParts(u),
  )
}
function kimi(file, r, ctx) {
  const m = r.message,
    p = m?.payload
  let usage, key, type
  if (m?.type === 'StatusUpdate' && p?.token_usage) {
    usage = p.token_usage
    key = p.message_id
    type = 'legacy'
  } else if (r.type === 'usage.record' && r.usageScope === 'turn') {
    usage = r.usage
    key = r.id
    type = 'turn'
  } else if (r.type === 'context.append_loop_event' && r.event?.type === 'step.end') {
    usage = r.event.usage
    key = r.event.messageId
    type = 'step'
  } else if (r.type === 'llm.request' || r.type === 'metadata') {
    ctx.model = r.model || ctx.model
    return
  }
  if (!usage) return
  const model = r.model || p?.model || ctx.model
  const at = numericTime(r.time ?? r.timestamp)
  const parts = [
    usage.inputOther ?? usage.input_other ?? 0,
    usage.inputCacheRead ?? usage.input_cache_read ?? 0,
    usage.inputCacheCreation ?? usage.input_cache_creation ?? 0,
    usage.output ?? 0,
  ]
  const id = [ctx.id, ctx.agent, key ?? at, r.turnStep ?? ''].join('/')
  const record = [at, ctx.id, id, model, parts]
  if (type === 'legacy') saveUsage(file, ...record)
  else (ctx[type] ??= []).push(record)
}
function gemini(file, r, ctx) {
  if (r.sessionId) ctx.id = r.sessionId
  for (const m of r.messages ?? [r]) {
    if (m.type !== 'gemini' && m.type !== 'assistant') continue
    const g = m.usageMetadata,
      u = m.tokens
    if (!g && !u) continue
    const input = g?.promptTokenCount ?? u?.input ?? 0,
      read = g?.cachedContentTokenCount ?? u?.cached ?? 0
    const out = g?.candidatesTokenCount ?? u?.output ?? 0,
      thought = g?.thoughtsTokenCount ?? u?.thoughts ?? 0
    const total = g?.totalTokenCount ?? u?.total
    const output = total === input + out ? out : out + thought
    const parts =
      total === input + read + output ? [input, read, 0, output] : inputParts(input, output, read)
    saveUsage(
      file,
      numericTime(m.timestamp ?? m.time),
      ctx.id,
      m.id ?? m.uuid ?? m.messageId,
      m.model,
      parts,
    )
  }
}
function amp(file, thread, ctx) {
  const id = thread.id ?? thread.threadId ?? ctx.id
  const ledger =
    thread.usageLedger?.events?.filter((r) => r?.tokens && netParts(r.tokens).some(Boolean)) || []
  // usageLedger includes the assistant requests also shown in messages.
  const rows = ledger.length
    ? ledger
    : (thread.messages ?? [thread]).filter((r) => r?.usage && r.role === 'assistant')
  for (const [index, r] of rows.entries()) {
    const u = r.tokens ?? r.usage
    const at = numericTime(r.timestamp ?? u.timestamp ?? r.created)
    const estimated = !goodTime(at)
    const when = estimated ? numericTime(thread.created ?? thread.createdAt) : at
    if (estimated && goodTime(when)) file.approximate++
    const key = r.id ?? r.messageId ?? r.toMessageId ?? index
    saveUsage(
      file,
      when,
      id,
      [id, r.operationType ?? '', key, r.timestamp ?? ''].join('/'),
      r.model ?? u.model,
      netParts(u),
    )
  }
}
function grokUsage(file, usage, time, sid, id, model) {
  const parts = grossParts(usage)
  const list = Object.entries(usage.modelUsage || {}).filter(([, v]) => v && grossParts(v))
  const sum = (p) => p.reduce((a, b) => a + b, 0)
  if (list.length && (!parts || list.reduce((a, [, u]) => a + sum(grossParts(u)), 0) === sum(parts))) {
    for (const [key, u] of list) saveUsage(file, time, sid, [sid, id, key].join('/'), key, grossParts(u))
  } else saveUsage(file, time, sid, [sid, id].join('/'), model || usage.modelId || usage.model, parts)
}
function grok(file, r, ctx) {
  if (file.source === 'grok:inference') {
    if (!r.sid || !r.ctx) return
    const c = r.ctx
    if (c.effective_model) ctx.models.set(r.sid, c.effective_model)
    if (r.msg !== 'shell.turn.inference_done') return
    const parts = inputParts(c.prompt_tokens, c.completion_tokens, c.cached_prompt_tokens ?? 0)
    if (parts)
      saveUsage(
        file,
        numericTime(r.ts),
        r.sid,
        c.request_id ?? [r.sid, r.ts, r.pid, c.loop_index].join('/'),
        c.effective_model ?? c.model ?? ctx.models.get(r.sid),
        parts,
      )
  } else if (file.source === 'grok:updates') {
    const p = r.params,
      upd = p?.update
    if (!upd) return
    if (upd._meta?.modelId) ctx.model = upd._meta.modelId
    const t = numericTime(p._meta?.agentTimestampMs ?? r.timestamp)
    if (upd.sessionUpdate === 'turn_completed')
      grokUsage(file, upd.usage ?? {}, t, p.sessionId ?? ctx.id, p._meta?.eventId ?? t, ctx.model)
  } else {
    const id = r.sessionId || ctx.id
    const turns = (r.turns || []).filter((t) => t?.endedAt || t?.startedAt)
    if (turns.length)
      for (const t of turns) {
        recordSpan(file, id, t.turnId ?? t.turnNumber, numericTime(t.startedAt), numericTime(t.endedAt))
        grokUsage(
          file,
          t.usage ?? t,
          numericTime(t.endedAt ?? t.startedAt),
          id,
          t.turnId ?? t.turnNumber ?? t.endedAt,
          t.modelId,
        )
      }
    else if (r.session) {
      grokUsage(
        file,
        r.session,
        numericTime(r.updatedAt ?? r.session.updatedAt),
        id,
        'snapshot',
        r.modelId,
      )
      file.approximate++
    }
  }
}
function droid(file, r, ctx) {
  if (r.type === 'session_start' || r.type === 'session') ctx.id = r.id ?? r.sessionId ?? ctx.id
  if (r.tokenUsage) {
    const time = numericTime(r.updatedAt ?? r.providerLockTimestamp ?? r.timestamp)
    saveUsage(
      file,
      time,
      ctx.id,
      'settings/' + ctx.id,
      r.effectiveFactoryRouterModel?.modelId ?? r.model,
      netParts(r.tokenUsage),
    )
    file.approximate++
  } else if (r.message?.role === 'assistant' || r.role === 'assistant') {
    const m = r.message || r,
      u = m.usage
    const parts =
      u?.input_tokens != null
        ? [
            u.input_tokens,
            u.cache_read_input_tokens ?? 0,
            u.cache_creation_input_tokens ?? 0,
            u.output_tokens ?? 0,
          ]
        : u
          ? netParts(u)
          : null
    saveUsage(
      file,
      numericTime(r.timestamp ?? m.timestamp),
      ctx.id,
      m.id ?? r.id,
      m.model ?? r.model,
      parts,
    )
  }
}
async function vibe(path, file, r, ctx) {
  const m = r.metadata ?? r,
    stats = m.stats
  const model = m.config?.active_model ?? m.active_model ?? m.model
  const sid = m.session_id || basename(dirname(path))
  if (stats) {
    const parts = inputParts(
      stats.session_prompt_tokens,
      stats.session_completion_tokens,
      stats.session_cached_tokens ?? 0,
      stats.session_cache_write_tokens ?? 0,
    )
    if (parts?.some(Boolean)) {
      saveUsage(file, numericTime(m.start_time), sid, sid, model, parts)
      file.approximate++
    }
    return
  }
  const journal = join(dirname(path), 'journal')
  const names = await readdir(journal).catch(() => [])
  for (const name of names.filter((n) => /^\d+\.jsonl$/.test(n))) {
    for await (const row of logRecords(join(journal, name), file)) {
      const res = row.payload?.result?.result
      if (!res?.usage) continue
      saveUsage(
        file,
        numericTime(row.timestamp ?? row.time ?? row.created_at),
        sid,
        row.id ?? row.sequence,
        res.model ?? model,
        grossParts(res.usage),
      )
    }
  }
}
export async function transcripts(path, file) {
  const { provider, source } = file
  if (provider === 'fx') return fx(path, file)
  const ctx = { id: stem(path), seed: 0, models: new Map() }
  if (['deepseek', 'grok', 'kimi', 'devin', 'junie'].includes(provider)) ctx.id = basename(dirname(path))
  if (source === 'kimi:code' && basename(dirname(dirname(path))) === 'agents') {
    ctx.agent = ctx.id
    ctx.id = basename(dirname(dirname(dirname(path))))
  }
  const rows = path.endsWith('.json')
    ? [JSON.parse(await readFile(path, 'utf8'))]
    : logRecords(path, file)
  for await (const r of rows) {
    if (!r || typeof r !== 'object') continue
    if (source === 'pi') pi(file, r, ctx)
    else if (source === 'opencode:legacy') openMessage(file, r)
    else if (provider === 'glm' && r.sessionId && Array.isArray(r.messages)) {
      const history = r.messages.filter((m) => m.role === 'assistant' && m.usage && m.timestamp)
      for (const m of history)
        saveUsage(
          file,
          numericTime(m.timestamp),
          r.sessionId,
          m.id,
          m.model ?? r.model,
          inputParts(
            m.usage.prompt_tokens,
            m.usage.completion_tokens,
            m.usage.prompt_tokens_details?.cached_tokens ?? 0,
          ),
        )
      if (!history.length && r.messages.some((m) => m.role === 'assistant'))
        observe(file, numericTime(r.updatedAt), r.sessionId, r.model)
    } else if (provider === 'auggie') augment(file, r, ctx)
    else if (provider === 'junie') junie(file, r, ctx)
    else if (provider === 'devin') devin(file, r, ctx)
    else if (provider === 'qoder' || provider === 'codebuddy-code') buddy(file, r, ctx)
    else if (provider === 'muse') muse(file, r)
    else if (provider === 'deepseek') dsh(file, r, ctx)
    else if (provider === 'kimi') kimi(file, r, ctx)
    else if (provider === 'gemini' || provider === 'qwen') gemini(file, r, ctx)
    else if (provider === 'amp') amp(file, r, ctx)
    else if (provider === 'grok') grok(file, r, ctx)
    else if (provider === 'droid') droid(file, r, ctx)
    else if (provider === 'kiro') kiroHistory(file, r, ctx.id)
    else if (provider === 'vibe') await vibe(path, file, r, ctx)
  }
  for (const record of ctx.turn ?? ctx.step ?? []) saveUsage(file, ...record)
}
