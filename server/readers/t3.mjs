import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { harnesses, knownProvider } from '../catalog.js'
import {
  blankFile,
  hash,
  inputParts,
  numericTime,
  observe,
  parse,
  record,
  withDatabase,
} from './common.mjs'

const aliases = {
  claudeagent: 'claude',
  claudeacp: 'claude',
  codexacp: 'codex',
  githubcopilot: 'copilot',
  githubcopilotcli: 'copilot',
  copilotcli: 'copilot',
  ampacp: 'amp',
  grokbuild: 'grok',
  piacp: 'pi',
  musecode: 'muse',
  kimicode: 'kimi',
  glmacpagent: 'glm',
  zai: 'glm',
  deepseekharness: 'deepseek',
  dsh: 'deepseek',
  opencodev2: 'opencode',
  qwencode: 'qwen',
  factorydroid: 'droid',
  mistralvibe: 'vibe',
  antigravityacp: 'antigravity',
  kilocode: 'kilo',
  roocode: 'roo',
  geminicli: 'gemini',
  ohmypi: 'omp',
}
const slug = (v) =>
  String(v ?? '')
    .replace(/_\d+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^acpregistry(?:custom)?/, '')
const clientIds = new Map(
  Object.entries(harnesses).flatMap(([id, [label]]) => [
    [slug(id), id],
    [slug(label), id],
  ]),
)
export function t3Provider(driver, instance, registryId) {
  for (const v of [driver, registryId, instance]) {
    const id = slug(v)
    if (!id || id === 'acp') continue
    if (Object.hasOwn(aliases, id)) return aliases[id]
    if (knownProvider(id)) return id
    if (clientIds.has(id)) return clientIds.get(id)
  }
  return 'acp'
}
// Keep these rows separate until cached files from the same machine have been
// reunited with the fresh scan. Only turnTokenUsage is billable request usage.
// The similarly named tokenUsage describes the current context window.
export function t3Turns(path) {
  // Display names and instance IDs can be customized. Prefer the registry
  // agent ID for a named ACP instance. No settings are retained in a scan.
  const instances = new Map()
  try {
    const config = JSON.parse(readFileSync(join(dirname(path), 'settings.json'), 'utf8'))
    for (const [id, entry] of Object.entries(config.providerInstances ?? {})) {
      if (entry?.driver === 'acpRegistry' && typeof entry.config?.agentId === 'string')
        instances.set(id, entry.config.agentId)
    }
  } catch {
    /* The history can also be read without its corresponding settings. */
  }
  return withDatabase(path, (db) => {
    const files = new Map()
    const rows = db.prepare(`SELECT p.provider_turn_id id, p.provider_thread_id thread,
    p.started_at started, p.completed_at ended,p.status, t.driver,t.provider_instance_id instance,
    json_extract(t.payload_json,'$.nativeThreadRef.nativeId') native,
    json_extract(p.payload_json,'$.model') model,
    json_extract(p.payload_json,'$.turnTokenUsage') usage
    FROM orchestration_v2_projection_provider_turns p
    JOIN orchestration_v2_projection_provider_threads t USING(provider_thread_id)
    WHERE p.status IN ('completed','interrupted','failed','cancelled')`)
    for (const r of rows.iterate()) {
      const provider = t3Provider(r.driver, r.instance, instances.get(r.instance))
      const sid = r.native || r.thread
      const source = r.native ? 't3:turns' : 't3:unlinked'
      const key = provider + '/' + source
      if (!files.has(key)) files.set(key, blankFile(hash(key), provider, source))
      const file = files.get(key)
      const u = parse(r.usage)
      const time = numericTime(r.ended || r.started)
      const model = r.model || u?.models?.[0]
      const parts =
        u && ['complete', 'partial'].includes(u.usageStatus)
          ? inputParts(
              u.inputTokens,
              u.outputTokens,
              u.cachedInputTokens ?? 0,
              u.cacheCreationTokens ?? 0,
            )
          : null
      if (parts?.some(Boolean)) record(file, time, sid, 't3/' + r.id, model, parts)
      else if (r.status === 'completed') observe(file, time, sid, model)
    }
    return [...files.values()].filter((f) => f.events.length || f.observations?.length)
  })
}
