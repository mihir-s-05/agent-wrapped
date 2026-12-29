import { readFileSync, dirname, join } from '#reader-io'
import { harnesses, knownProvider } from '../catalog.js'
import {
  blankFile,
  columns,
  hash,
  goodTime,
  inputParts,
  numericTime,
  observe,
  parse,
  record,
  recordHandoff,
  recordSpan,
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
function t3Instances(path) {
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
  return instances
}
// Keep T3 rows separate so native session records take priority when
// combining computers. Only turnTokenUsage is billable request usage.
// The similarly named tokenUsage describes the current context window.
export function t3Turns(path, instances = t3Instances(path)) {
  return withDatabase(path, (db) => {
    const files = new Map()
    const hasThreads =
      columns(db, 'orchestration_v2_projection_threads').has('deleted_at') &&
      columns(db, 'orchestration_v2_projection_provider_turns').has('thread_id')
    const rows = db.prepare(`SELECT p.provider_turn_id id, p.provider_thread_id thread,
    p.started_at started, p.completed_at ended,p.status, t.driver,t.provider_instance_id instance,
    json_extract(t.payload_json,'$.nativeThreadRef.nativeId') native,
    json_extract(p.payload_json,'$.nativeTurnRef.nativeId') nativeTurn,
    ${hasThreads ? 'app.deleted_at' : 'NULL'} deleted,
    json_extract(p.payload_json,'$.model') model,
    json_extract(p.payload_json,'$.turnTokenUsage') usage
    FROM orchestration_v2_projection_provider_turns p
    JOIN orchestration_v2_projection_provider_threads t USING(provider_thread_id)
    ${hasThreads ? 'LEFT JOIN orchestration_v2_projection_threads app ON app.thread_id=p.thread_id' : ''}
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
      if (!r.deleted && !u?.localCommand)
        recordSpan(file, sid, r.nativeTurn || 't3/' + r.id, numericTime(r.started), numericTime(r.ended))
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
    return [...files.values()].filter(
      (f) => f.events.length || f.observations?.length || f.spans?.length,
    )
  })
}

// Only a linked task establishes a handoff. A change of model in a thread
// can be the user's choice, and a tool call can have no child model at all.
function delegations(path, instances) {
  return withDatabase(path, (db) => {
    const files = new Map()
    const runs = columns(db, 'orchestration_v2_projection_runs')
    const tasks = columns(db, 'orchestration_v2_projection_subagents')
    const childThreads =
      tasks.has('origin') &&
      tasks.has('driver') &&
      tasks.has('child_thread_id') &&
      columns(db, 'orchestration_v2_projection_threads').has('active_provider_thread_id') &&
      columns(db, 'orchestration_v2_projection_provider_threads').has('payload_json')
    const rows = db.prepare(`SELECT s.subagent_id id, s.completed_at ended, s.status, r.provider driver,
      ${runs.has('provider_instance_id') ? 'r.provider_instance_id' : 'NULL'} instance,
      ${childThreads ? "CASE WHEN s.origin='provider_native' AND s.driver='codex' THEN json_extract(p.payload_json,'$.nativeThreadRef.nativeId') END" : 'NULL'} spawn,
      json_extract(r.payload_json,'$.modelSelection.model') parent,
      COALESCE(NULLIF(json_extract(s.payload_json,'$.executedModel'),''),
        json_extract(s.payload_json,'$.model'), json_extract(s.payload_json,'$.modelSelection.model')) child
      FROM orchestration_v2_projection_subagents s
      JOIN orchestration_v2_projection_runs r ON r.run_id=s.run_id
      ${
        childThreads
          ? `LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id=s.child_thread_id
      LEFT JOIN orchestration_v2_projection_provider_threads p ON p.provider_thread_id=t.active_provider_thread_id`
          : ''
      }
      WHERE s.status IN ('completed','failed','cancelled','interrupted') AND s.completed_at IS NOT NULL`)
    for (const r of rows.iterate()) {
      const provider = t3Provider(r.driver, r.instance, instances.get(r.instance))
      if (!files.has(provider))
        files.set(provider, blankFile(hash('tasks/' + provider), provider, 't3:tasks'))
      const task = r.spawn && provider === 'codex' ? 'spawn/' + r.spawn : r.id
      recordHandoff(files.get(provider), numericTime(r.ended), task, r.parent, r.child, r.status)
    }
    return [...files.values()].filter((f) => f.handoffs?.length)
  })
}

function actions(path) {
  const kinds = ['command_execution', 'file_change', 'web_search', 'subagent']
  return withDatabase(path, (db) => {
    const rows = db.prepare(`SELECT updated_at, thread_id, turn_item_id, type
      FROM orchestration_v2_projection_turn_items
      WHERE status='completed' AND type IN (?,?,?,?)`)
    return Array.from(rows.iterate(...kinds), (r) => [
      Date.parse(r.updated_at),
      hash(r.thread_id + '/' + r.turn_item_id),
      kinds.indexOf(r.type),
    ]).filter((r) => goodTime(r[0]))
  })
}
function activity(path) {
  return withDatabase(path, (db) => {
    const rows = db.prepare(`SELECT m.created_at, m.message_id, m.thread_id
      FROM orchestration_v2_projection_messages m
      JOIN orchestration_v2_projection_threads t ON t.thread_id=m.thread_id
      LEFT JOIN orchestration_v2_projection_runs r ON r.run_id=m.run_id
      WHERE m.role='user' AND json_extract(m.payload_json,'$.createdBy')='user'
      AND json_extract(m.payload_json,'$.scheduledTaskId') IS NULL
      AND (r.run_id IS NOT NULL OR (m.thread_id NOT LIKE 'import:%' AND m.thread_id NOT LIKE 'thread:import:%'))`)
    return Array.from(rows.iterate(), (r) => [
      Date.parse(r.created_at),
      hash(r.message_id),
      hash(r.thread_id),
    ]).filter((r) => goodTime(r[0]))
  })
}
export function readT3(report, path) {
  const instances = t3Instances(path)
  try {
    report.activity = activity(path)
  } catch {
    /* T3 is optional for a direct scan */
  }
  try {
    report.actions = actions(path)
  } catch {
    /* Older T3 builds may lack tool history. */
  }
  try {
    report.turnFiles = t3Turns(path, instances)
  } catch {
    /* T3 is optional and older versions do not have these projections. */
  }
  try {
    const tasks = delegations(path, instances)
    if (tasks.length) (report.turnFiles ??= []).push(...tasks)
  } catch {
    /* Missing subagent history must not affect tokens or turn timing. */
  }
}
