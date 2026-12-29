import { knownProvider, recordsOnly } from './catalog.js'

const database = /\.(?:vscdb|db|sqlite3?)$/i
const json = /\.(?:json|(?:jsonl|ndjson)(?:\.zstd?)?)$/i
export const excluded = new Set([
  'node_modules',
  '.git',
  '.ssh',
  '.gnupg',
  '.agent-wrapped',
  'attachments',
  'tool-results',
])
const skipFiles = /^(?:auth|credentials|secrets?|settings|package(?:-lock)?|config|tsconfig)\.json$/i
export const fileType = (name) =>
  !skipFiles.test(name) && (database.test(name) || json.test(name) || name.endsWith('.blob'))

export function validLocation(item) {
  return (
    !!item &&
    knownProvider(item.provider) &&
    typeof item.path === 'string' &&
    item.path.length > 0 &&
    item.path.length <= 4096 &&
    !/[\0-\x1f]/.test(item.path) &&
    (item.mode === 'records' || (item.mode === 'native' && !recordsOnly(item.provider)))
  )
}
const stores = {
  opencode: 'db:opencode',
  kilo: 'db:opencode',
  windsurf: 'db:windsurf',
  zed: 'db:zed',
  hermes: 'db:hermes',
  goose: 'db:goose',
  kiro: 'db:kiro',
}
export function sourceFor({ provider, mode }, path) {
  const name = path.split(/[\\/]/).at(-1).toLowerCase()
  if (!fileType(name)) return
  if (mode === 'records') return json.test(name) ? 'records' : null
  if (database.test(name)) {
    if (provider === 'copilot') return name === 'data.db' ? 'copilot:desktop' : 'copilot:db'
    if (provider === 'cursor') return name.endsWith('.vscdb') ? 'db:cursor' : 'db:cursor-cli'
    if (provider === 'antigravity') return name.endsWith('.vscdb') ? 'editor:ag-index' : 'antigravity'
    return stores[provider]
  }
  if (provider === 'grokbot') return name.endsWith('.blob') ? 'editor:grokbot' : null
  if (!json.test(name)) return
  switch (provider) {
    case 'copilot':
      if (/(^|[\\/])otel([\\/]|$)/i.test(path)) return 'copilot:otel'
      return name.endsWith('.json') || /[\\/](?:emptyWindowChatSessions|chatSessions)[\\/]/i.test(path)
        ? 'editor:vscode'
        : 'copilot:cli'
    case 'vscode':
      return 'editor:vscode'
    case 'cursor':
      return name.includes('account-cache') ? 'editor:cursor-cache' : 'editor:cursor'
    case 'antigravity':
      return 'editor:ag-cli'
    case 'grok':
      return name === 'usage.json'
        ? 'grok:host'
        : name.includes('update')
          ? 'grok:updates'
          : 'grok:inference'
    case 'pi':
    case 'omp':
    case 'kimchi':
    case 'openclaw':
      return 'pi'
    case 'kilo':
      if (name === 'ui_messages.json') return 'editor:tasks'
      return 'opencode:legacy'
    case 'opencode':
      return 'opencode:legacy'
    case 'kimi':
      return /[\\/]\.kimi[\\/]/.test(path) ? 'kimi:legacy' : 'kimi:code'
    case 'droid':
      return name.endsWith('.settings.json') ? 'droid:settings' : 'droid:events'
    case 'cline':
      return name === 'ui_messages.json' ? 'editor:tasks' : 'editor:cline'
    case 'roo':
      return 'editor:tasks'
    case 'fx':
      return name === 'usage-v2.json' ? 'fx:snapshot' : 'fx:frames'
    case 'goose':
    case 'zed':
    case 'windsurf':
    case 'hermes':
      return
    default:
      return provider
  }
}
