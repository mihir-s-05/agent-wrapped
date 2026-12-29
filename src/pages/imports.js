import { format } from '../../server/catalog.js'
import { excluded, fileType, sourceFor } from '../../server/formats.js'
import { externalSnapshot, validate } from '../../server/snapshot.js'
import { readSession } from '../../server/readers/session.mjs'
import { readT3 } from '../../server/readers/t3.mjs'
import { Buffer, closeDatabase, files, hash, openDatabase, uid, chunks } from './reader-io.js'

export function emptyScan(id) {
  return {
    id,
    format,
    files: [],
    unchanged: [],
    locations: [],
    activity: null,
    actions: null,
    unreadable: 0,
    legacy: 0,
    readAt: new Date().toISOString(),
  }
}

export async function unpack(file) {
  if (file.size > 128 * 1024 * 1024) throw Error()
  const raw = (await file.text()).trim()
  const binary = Buffer.from(raw, 'base64')
  const reader = new Blob([binary]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  let length = 0
  const parts = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 384 * 1024 * 1024) throw Error()
      parts.push(value)
    }
  } finally {
    await reader.cancel()
  }
  const snap = externalSnapshot(JSON.parse(await new Blob(parts).text()), true)
  if (snap.unchanged.length) throw Error()
  snap.id = 'import-' + uid(raw)
  return snap
}

// Use recognisable filenames and top-level record fields. Never search text
// inside prompts or tool results for an agent name or token counts.
const roots = {
  '.pi': 'pi',
  '.omp': 'omp',
  '.openclaw': 'openclaw',
  '.clawdbot': 'openclaw',
  '.muse': 'muse',
  '.grok': 'grok',
  '.dsh': 'deepseek',
  '.factory': 'droid',
  '.kiro': 'kiro',
  '.kimi': 'kimi',
  '.kimi-code': 'kimi',
  '.qwen': 'qwen',
  '.hermes': 'hermes',
  '.vibe': 'vibe',
  '.junie': 'junie',
  '.amp': 'amp',
  '.augment': 'auggie',
  '.cline': 'cline',
  'glm-acp-agent': 'glm',
  chatsessions: 'copilot',
  emptywindowchatsessions: 'copilot',
  opencode: 'opencode',
  windsurf: 'windsurf',
  antigravity: 'antigravity',
}
// Pretty-printed JSON exports are common. Keep identification bounded for
// large logs and defer the full parse to the selected reader.
async function samples(path) {
  let prefix = ''
  const decoder = new TextDecoder()
  for await (const chunk of chunks(path)) {
    prefix += decoder.decode(chunk, { stream: true })
    if (prefix.length >= 256 * 1024) break
    if (!path.endsWith('.json') && prefix.split('\n', 13).length > 12) break
  }
  if (path.endsWith('.json')) {
    try {
      return [JSON.parse(prefix)]
    } catch {
      return []
    }
  }
  return prefix.split('\n', 12).map((line) => {
    try {
      return JSON.parse(line)
    } catch {
      return null
    }
  })
}
async function detect(path) {
  const parts = path.toLowerCase().split('/')
  const name = parts.pop()
  if (name === 'statev2.sqlite') return 't3'
  if (name.startsWith('rollout-') || parts.includes('codex-samples')) return 'codex'
  if (name === 'session-store.db') return 'copilot'
  if (parts.includes('agent-transcripts')) return 'cursor'
  if (/^opencode([-.][\w-]+)?\.db$/.test(name)) return 'opencode'
  if (/^kilo([-.][\w-]+)?\.db$/.test(name)) return 'kilo'
  if (name === 'threads.db') return 'zed'
  if (parts.includes('conversations') && name.endsWith('.db')) return 'antigravity'
  for (const dir of parts) {
    if (Object.hasOwn(roots, dir)) return roots[dir]
    if (/^\.codex($|[_.-])/.test(dir)) return 'codex'
    if (/^\.claude($|[_.-])/.test(dir)) return 'claude'
    if (/^\.copilot($|[_.-])/.test(dir)) return 'copilot'
    if (dir === '.cursor' || dir === 'cursor') return 'cursor'
  }
  if (parts.includes('chats') && name.startsWith('session-')) return 'gemini'
  if (name === 'wire.jsonl') return 'kimi'
  if (name.endsWith('.blob')) return 'grokbot'
  if (!/\.(jsonl?|ndjson)(\.zstd?)?$/.test(name)) return
  for (const r of await samples(path)) {
    if (!r) continue
    if (
      ['session_meta', 'turn_context', 'token_usage_record'].includes(r.type) ||
      (r.type === 'event_msg' && r.payload?.type === 'token_count')
    )
      return 'codex'
    if ((r.type === 'assistant' && r.message?.usage) || (r.sessionId && (r.uuid || r.type === 'user')))
      return 'claude'
    if (/^(session\.(start|usage_record|shutdown)|assistant\.usage)$/.test(r.type)) return 'copilot'
    if (r.stream?.kind === 'session' && r.recorded_at) return 'muse'
    if (r.usageLedger?.events) return 'amp'
    if (r.type === 'session' && r.id && r.version) return 'pi'
    if (r.type === 'message' && r.message?.role === 'assistant' && r.message?.usage) return 'pi'
    if (r.sessionId && r.messages?.some?.((m) => m?.type === 'gemini')) return 'gemini'
    if (r.sessionId && Array.isArray(r.messages) && r.model?.startsWith?.('glm')) return 'glm'
    const sample = Array.isArray(r) ? r[0] : (r.records?.[0] ?? r)
    const usage = sample?.usage ?? sample
    if (
      (sample?.timestamp || sample?.created_at || sample?.time) &&
      (usage.totalTokens != null ||
        usage.total_tokens != null ||
        usage.inputTokens != null ||
        usage.input_tokens != null)
    )
      return 'records'
  }
  if (name === 'events.jsonl' && parts.includes('session-state')) return 'copilot'
}
const hasDates = (f) => f.events.length || f.observations?.length
const hasActivity = (snap) => snap.files.some(hasDates) || snap.turnFiles?.some(hasDates)
const database = /\.(db|vscdb|sqlite3?)$/i

export async function importFiles({ inputs, provider, mode = 'native' }, progress) {
  const scans = []
  let skipped = 0,
    invalidScan = false,
    tooLarge = false
  const summary = emptyScan(null)
  const paths = []
  for (const input of inputs) {
    const rel = input.webkitRelativePath || input.name
    if (rel.split('/').some((name) => excluded.has(name))) continue
    if (!fileType(input.name) && !/\.awr$/i.test(input.name)) continue
    let path = '/' + rel
    // Two different project folders can contain files with the same name.
    if (files.has(path)) path = '/' + paths.length + path
    files.set(path, input)
    paths.push(path)
  }
  const keys = []
  try {
    for (const [i, path] of paths.entries()) {
      const input = files.get(path)
      if (i % 20 === 0 || i === paths.length - 1) progress(i + 1, paths.length)
      try {
        if (/\.awr$/i.test(path)) {
          if (provider) {
            skipped++
            continue
          }
          const scan = await unpack(input)
          if (!hasActivity(scan)) {
            skipped++
            continue
          }
          scans.push({ scan, kind: 'Scan', name: input.name })
          continue
        }
        const detected = provider || (await detect(path))
        if (!detected) {
          skipped++
          continue
        }
        if (database.test(path)) {
          if (input.size > 256 * 1024 * 1024) {
            tooLarge = true
            skipped++
            continue
          }
          await openDatabase(path)
        }
        const key = hash([path, input.size, input.lastModified, detected, mode].join('/'))
        if (detected === 't3') {
          const scan = emptyScan('t3-' + key)
          readT3(scan, path)
          if (hasActivity(scan) || scan.activity?.length || scan.actions?.length)
            scans.push({ scan, kind: 'T3 Code', name: input.name })
          else skipped++
          continue
        }
        const agent = detected === 'records' ? 'custom:Usage export' : detected
        const source = sourceFor(
          { provider: agent, mode: detected === 'records' ? 'records' : mode },
          path,
        )
        if (!source) {
          skipped++
          continue
        }
        const result = (await readSession(path, { key, provider: agent, source })).filter(hasDates)
        if (!result.length) {
          skipped++
          continue
        }
        summary.files.push(...result)
        keys.push(key)
      } catch {
        skipped++
        if (/\.awr$/i.test(path)) invalidScan = true
      } finally {
        closeDatabase()
      }
    }
  } finally {
    files.clear()
  }
  if (summary.files.length) {
    const key = uid(keys.sort().join('.'))
    summary.id = 'logs-' + key
    const name =
      inputs.length === 1
        ? inputs[0].name
        : keys.length + (keys.length === 1 ? ' session file' : ' session files')
    if (provider) summary.locations.push({ key, provider, mode, path: name, files: keys.length })
    scans.push({ scan: validate(summary), kind: 'Session files', name })
  }
  if (!scans.length) {
    if (invalidScan) throw Error('Choose a complete .awr file made by the Agent Wrapped scanner.')
    if (tooLarge)
      throw Error('This database exceeds 256 MB. Use the local scanner and open its .awr file here.')
    throw Error(
      'No dated sessions found. Choose the agent and file format under Add agent, or open a saved .awr scan.',
    )
  }
  return { scans, skipped }
}
