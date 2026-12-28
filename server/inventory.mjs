// Restrict discovery to session stores. Don't follow directory symlinks into projects.
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, resolve, basename, dirname } from 'node:path'
import { homedir } from 'node:os'
import { includeLocations } from './locations.mjs'
const home = homedir(),
  env = process.env
export const state = join(env.T3CODE_HOME || join(home, '.t3'), 'userdata')
const data = env.XDG_DATA_HOME || join(home, '.local', 'share')
const config = env.XDG_CONFIG_HOME || join(home, '.config')
const app =
  process.platform === 'win32'
    ? env.APPDATA || join(home, 'AppData', 'Roaming')
    : process.platform === 'darwin'
      ? join(home, 'Library', 'Application Support')
      : config
const local = process.platform === 'win32' ? env.LOCALAPPDATA || join(home, 'AppData', 'Local') : data
const ignores = new Set([
  '.git',
  'node_modules',
  'plugins',
  'artifacts',
  'file-history',
  'tool-results',
  'logs',
  'brain',
  'cache',
  'screenshots',
  'python-runtime',
  'antigravity-browser-profile',
  'sandbox',
  'skills',
  'extensions',
  'attachments',
  'checkpoints',
  'venv',
  '__pycache__',
])
const jsonl = (n) => /\.jsonl(\.zstd?)?$/i.test(n)
const chats = (n, dir) => basename(dir) === 'chats' && /\.jsonl?$/i.test(n)
const matches =
  (...names) =>
  (n) =>
    names.includes(n)
export async function inventory(locations = []) {
  const entries = new Map()
  let unreadable = 0,
    legacy = 0,
    cascadeArchives = 0
  async function list(p) {
    try {
      return await readdir(p, { withFileTypes: true })
    } catch (err) {
      if (!['ENOENT', 'ENOTDIR'].includes(err.code)) unreadable++
      return []
    }
  }
  function add(path, provider, source = provider) {
    if (path && existsSync(path)) entries.set(path, { provider, source })
  }
  async function walk(dir, provider, accept, source = provider, depth = 16) {
    if (!dir) return
    for (const item of await list(dir)) {
      const path = join(dir, item.name)
      if (item.isDirectory() && depth > 0 && !ignores.has(item.name))
        await walk(path, provider, accept, source, depth - 1)
      else if (item.isFile() && accept(item.name, dir)) entries.set(path, { provider, source })
    }
  }
  const folders = await list(home)
  function profiles(prefix, setting) {
    return new Set(
      [
        env[setting],
        join(home, '.' + prefix),
        ...folders
          .filter((d) => d.isDirectory() && new RegExp('^\\.' + prefix + '[-_.]').test(d.name))
          .map((d) => join(home, d.name)),
      ].filter(Boolean),
    )
  }
  for (const root of profiles('codex', 'CODEX_HOME'))
    for (const folder of ['sessions', 'archived_sessions'])
      await walk(join(root, folder), 'codex', jsonl)
  for (const root of profiles('claude', 'CLAUDE_CONFIG_DIR'))
    await walk(join(root, 'projects'), 'claude', jsonl)
  await walk(join(state, 'usage', 'codex-samples'), 'codex', jsonl, 't3-samples')
  for (const root of [join(home, '.gemini'), join(state, 'providers', 'antigravity')]) {
    await walk(
      root,
      'antigravity',
      (n, dir) => {
        if (basename(dir) !== 'conversations') return false
        if (n.endsWith('.pb')) legacy++
        return n.endsWith('.db')
      },
      'antigravity',
      8,
    )
  }
  add(join(home, '.gemini', 'antigravity-cli', 'history.jsonl'), 'antigravity', 'editor:ag-cli')
  for (const product of ['Antigravity', 'Antigravity - Insiders', 'Windsurf', 'Windsurf - Next']) {
    const root = join(app, product, 'User')
    const isGoogle = product.startsWith('Antigravity')
    const provider = isGoogle ? 'antigravity' : 'windsurf'
    const source = isGoogle ? 'editor:ag-index' : 'db:windsurf'
    add(join(root, 'globalStorage', 'state.vscdb'), provider, source)
    if (!isGoogle) {
      for (const workspace of await list(join(root, 'workspaceStorage')))
        if (workspace.isDirectory())
          add(join(root, 'workspaceStorage', workspace.name, 'state.vscdb'), provider, source)
    }
  }
  for (const folder of ['windsurf', 'windsurf-next']) {
    const logs = await list(join(home, '.codeium', folder, 'cascade'))
    cascadeArchives += logs.filter((e) => e.isFile() && e.name.endsWith('.pb')).length
  }
  for (const root of new Set(
    [join(home, '.gemini'), env.GEMINI_CLI_HOME && join(env.GEMINI_CLI_HOME, '.gemini')].filter(Boolean),
  ))
    await walk(join(root, 'tmp'), 'gemini', chats)
  for (const root of profiles('copilot', 'COPILOT_HOME')) {
    await walk(
      join(root, 'session-state'),
      'copilot',
      matches('events.jsonl', 'events.jsonl.zst'),
      'copilot:cli',
    )
    add(join(root, 'session-store.db'), 'copilot', 'copilot:db')
    add(join(root, 'data.db'), 'copilot', 'copilot:desktop')
    await walk(join(root, 'otel'), 'copilot', jsonl, 'copilot:otel')
  }
  add(env.COPILOT_OTEL_FILE_EXPORTER_PATH, 'copilot', 'copilot:otel')
  const editorRoots = new Set(
    ['Code', 'Code - Insiders', 'VSCodium', 'Cursor', 'Windsurf', 'Kiro', 'Antigravity'].map((n) =>
      join(app, n, 'User'),
    ),
  )
  for (const n of ['.vscode-server', '.vscode-server-insiders', '.cursor-server'])
    editorRoots.add(join(home, n, 'data', 'User'))
  for (const root of editorRoots) {
    if (!existsSync(root)) continue
    const globals = join(root, 'globalStorage')
    const w = join(root, 'workspaceStorage')
    const copilotChat = (p) => walk(p, 'copilot', (n) => /\.jsonl?$/.test(n), 'editor:vscode', 0)
    await copilotChat(join(globals, 'emptyWindowChatSessions'))
    await copilotChat(join(root, 'emptyWindowChatSessions'))
    for (const item of await list(w))
      if (item.isDirectory()) await copilotChat(join(w, item.name, 'chatSessions'))
    add(join(globals, 'github.copilot-chat', 'session-store.db'), 'copilot', 'copilot:db')
    for (const [dir, agent] of [
      ['saoudrizwan.claude-dev', 'cline'],
      ['rooveterinaryinc.roo-cline', 'roo'],
      ['kilocode.kilo-code', 'kilo'],
      ['Kilo-Org.kilocode', 'kilo'],
    ]) {
      await walk(join(globals, dir, 'tasks'), agent, matches('ui_messages.json'), 'editor:tasks', 3)
    }
    if (basename(dirname(root)) === 'Cursor') add(join(globals, 'state.vscdb'), 'cursor', 'db:cursor')
  }
  add(join(state, 'usage-cursor-account-cache-v2.json'), 'cursor', 'editor:cursor-cache')
  const cursor = env.CURSOR_CONFIG_DIR || join(home, '.cursor')
  await walk(join(cursor, 'chats'), 'cursor', matches('store.db'), 'db:cursor-cli')
  await walk(
    join(cursor, 'projects'),
    'cursor',
    (n, d) => d.split(/[\\/]/).includes('agent-transcripts') && jsonl(n),
    'editor:cursor',
  )
  for (const root of [app, local])
    await walk(
      join(root, 'Grok Bot', 'sand-client-persistence'),
      'grokbot',
      (n) => n.endsWith('.blob'),
      'editor:grokbot',
      3,
    )
  const grok = env.GROK_HOME || join(home, '.grok')
  await walk(join(grok, 'sessions'), 'grok', matches('updates.jsonl'), 'grok:updates')
  await walk(join(grok, 'agent-host', 'sessions'), 'grok', matches('usage.json'), 'grok:host')
  await walk(
    join(grok, 'logs'),
    'grok',
    (n) => /^unified(?:[.-][\d-]+)?\.jsonl(?:\.\d+)?$/.test(n),
    'grok:inference',
    0,
  )
  for (const root of new Set(
    [env.MUSE_HOME, join(data, 'muse'), join(home, '.muse'), join(app, 'Muse')].filter(Boolean),
  ))
    await walk(join(root, 'sessions'), 'muse', (n) => /^session\.jsonl(\.zst)?$/.test(n))
  for (const [name, folder, variable] of [
    ['pi', '.pi', 'PI_CODING_AGENT_DIR'],
    ['omp', '.omp', 'OMP_AGENT_DIR'],
  ]) {
    for (const root of new Set([env[variable], join(home, folder, 'agent')].filter(Boolean)))
      await walk(join(root, 'sessions'), name, jsonl, 'pi')
  }
  for (const root of [
    env.OPENCLAW_STATE_DIR,
    join(home, '.openclaw'),
    join(home, '.clawdbot'),
    join(home, '.moltbot'),
  ].filter(Boolean)) {
    await walk(
      join(root, 'agents'),
      'openclaw',
      (n, d) => basename(d) === 'sessions' && /\.jsonl(?:\.(?:deleted|reset)\..+)?$/.test(n),
      'pi',
    )
  }
  for (const root of new Set(
    [
      join(data, 'amp', 'threads'),
      join(home, '.amp', 'threads'),
      join(config, 'amp', 'threads'),
      join(config, 'tokscale', 'amp-cache', 'threads'),
      join(app, 'amp', 'threads'),
      env.AMP_DATA_HOME && join(env.AMP_DATA_HOME, 'threads'),
    ].filter(Boolean),
  ))
    await walk(root, 'amp', (n) => /\.jsonl?$/.test(n))
  for (const [base, key] of [
    [env.KIMI_SHARE_DIR || join(home, '.kimi'), 'kimi:legacy'],
    [env.KIMI_CODE_HOME || join(home, '.kimi-code'), 'kimi:code'],
  ])
    await walk(join(base, 'sessions'), 'kimi', matches('wire.jsonl'), key)
  await walk(
    env.ACP_GLM_SESSION_DIR ||
      join(env.XDG_STATE_HOME || join(home, '.local', 'state'), 'glm-acp-agent', 'sessions'),
    'glm',
    (n) => n.endsWith('.json'),
  )
  await walk(join(env.DSH_HOME || join(home, '.dsh'), 'sessions'), 'deepseek', (n) =>
    /^session(?:\.v\d+)?\.jsonl(?:\.zstd?)?$/.test(n),
  )
  for (const [provider, base] of [
    ['opencode', join(data, 'opencode')],
    ['kilo', join(data, 'kilo')],
  ]) {
    if (provider === 'opencode' && env.OPENCODE_DB && env.OPENCODE_DB !== ':memory:')
      add(resolve(base, env.OPENCODE_DB), provider, 'db:opencode')
    await walk(base, provider, (n) => /^(?:opencode|kilo)(?:[-.][\w-]+)?\.db$/.test(n), 'db:opencode', 0)
    await walk(join(base, 'storage', 'message'), provider, (n) => n.endsWith('.json'), 'opencode:legacy')
  }
  await walk(join(home, '.qwen', 'projects'), 'qwen', chats)
  await walk(
    join(env.FACTORY_HOME || join(home, '.factory'), 'sessions'),
    'droid',
    (n) => n.endsWith('.settings.json') || jsonl(n),
  )
  for (const [p, row] of entries)
    if (row.provider === 'droid')
      row.source = p.endsWith('.settings.json') ? 'droid:settings' : 'droid:events'
  await walk(
    env.CLINE_SESSION_DATA_DIR ||
      join(env.CLINE_DATA_DIR || join(env.CLINE_DIR || join(home, '.cline'), 'data'), 'sessions'),
    'cline',
    (n) => n === 'messages.json' || n.endsWith('.messages.json'),
    'editor:cline',
  )
  const kiro = env.KIRO_HOME || join(home, '.kiro')
  await walk(join(kiro, 'sessions'), 'kiro', (n, d) =>
    basename(d) === 'cli' ? /\.jsonl?$/.test(n) : n === 'messages.jsonl',
  )
  for (const root of new Set([app, local, data])) {
    add(join(root, 'kiro-cli', 'data.sqlite3'), 'kiro', 'db:kiro')
    for (const folder of ['goose', 'Block/goose'])
      add(join(root, folder, 'sessions', 'sessions.db'), 'goose', 'db:goose')
  }
  if (env.GOOSE_PATH_ROOT)
    add(join(env.GOOSE_PATH_ROOT, 'data', 'sessions', 'sessions.db'), 'goose', 'db:goose')
  const hermes = env.HERMES_HOME || join(home, '.hermes')
  add(join(hermes, 'state.db'), 'hermes', 'db:hermes')
  await walk(join(hermes, 'profiles'), 'hermes', matches('state.db'), 'db:hermes', 1)
  await walk(
    join(env.VIBE_HOME || join(home, '.vibe'), 'logs', 'session'),
    'vibe',
    (n) => n === 'meta.json' || /^session_.*\.json$/.test(n),
  )
  for (const dir of new Set([
    join(data, 'zed'),
    join(app, 'Zed'),
    ...(local === data ? [] : [join(local, 'Zed')]),
  ]))
    add(join(dir, 'threads', 'threads.db'), 'zed', 'db:zed')
  await walk(join(home, '.augment', 'sessions'), 'auggie', (n) => n.endsWith('.json'), 'auggie', 1)
  await walk(join(home, '.junie', 'sessions'), 'junie', matches('events.jsonl'))
  await walk(
    join(env.KIMCHI_CODING_AGENT_DIR || join(config, 'kimchi', 'harness'), 'sessions'),
    'kimchi',
    jsonl,
    'pi',
  )
  for (const base of [
    env.QODER_CONFIG_DIR || join(home, '.qoder'),
    env.QODERCN_CONFIG_DIR || join(home, '.qoder-cn'),
  ])
    await walk(join(base, 'projects'), 'qoder', jsonl)
  await walk(join(home, '.codebuddy', 'projects'), 'codebuddy-code', jsonl)
  for (const root of new Set([
    join(data, 'devin', 'cli'),
    join(app, 'devin', 'cli'),
    join(local, 'devin', 'cli'),
  ]))
    await walk(join(root, 'sessions'), 'devin', matches('log.jsonl'))
  await walk(join(home, '.fx', 'sessions'), 'fx', matches('log.jsonl', 'usage-v2.json'))
  for (const [p, row] of entries)
    if (row.provider === 'fx') row.source = p.endsWith('log.jsonl') ? 'fx:frames' : 'fx:snapshot'
  const locationStatus = await includeLocations(entries, locations)
  // DSH can retain previous generations of the same transcript after a migration.
  const highest = new Map()
  for (const [p, entry] of entries) {
    if (
      entry.provider !== 'deepseek' ||
      entry.source === 'records' ||
      !/^session(?:\.v\d+)?\.jsonl/.test(basename(p))
    )
      continue
    const v = Number(basename(p).match(/\.v(\d+)\./)?.[1] || 0),
      old = highest.get(dirname(p))
    if (old && v <= old.v) entries.delete(p)
    else {
      if (old) entries.delete(old.p)
      highest.set(dirname(p), { p, v })
    }
  }
  return { entries, unreadable, legacy, cascadeArchives, locationStatus }
}
