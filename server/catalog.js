// These names describe where a session ran. Its model can be from a different vendor.
export const format = 5
export const validId = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{6,100}$/.test(s)
// Additional identities in T3 Code’s Agent Client Protocol registry. For
// clients without a native log reader, T3 turns are the only source.
export const registry = {
  autohand: 'Autohand Code',
  bob: 'Bob',
  'cortex-code': 'Cortex Code',
  'corust-agent': 'Corust Agent',
  'crow-cli': 'crow-cli',
  deepagents: 'DeepAgents',
  dimcode: 'DimCode',
  dirac: 'Dirac',
  'fast-agent': 'fast-agent',
  'gitlab-duo': 'GitLab Duo',
  harn: 'Harn',
  'minimax-code': 'MiniMax Code',
  'minion-code': 'Minion Code',
  nova: 'Nova',
  poolside: 'Poolside',
  sigit: 'siGit Code',
  stakpak: 'Stakpak',
  vtcode: 'VT Code',
}
const fromTurns = Object.fromEntries(
  Object.entries(registry).map(([id, label]) => [
    id,
    [label, 'Completed turns and recorded usage from T3 Code', 'svg'],
  ]),
)
export const harnesses = {
  copilot: ['GitHub Copilot', 'CLI events and SQLite, VS Code and Insiders chat history', 'svg'],
  cursor: ['Cursor', 'CLI chat databases, IDE conversations and dated transcripts', 'svg'],
  grokbot: ['Grok Bot', 'Dated messages in the desktop app’s local history', 'png'],
  grok: ['Grok Build', 'Inference logs, updates and agent-host usage', 'svg'],
  muse: ['Muse Code', 'Session event logs, including automated reviews', 'svg'],
  pi: ['Pi', 'Coding agent sessions and compactions', 'svg'],
  omp: ['Oh My Pi', 'Agent sessions and subagents', 'svg'],
  amp: ['Amp', 'Local thread files and saved thread exports', 'svg'],
  opencode: ['OpenCode', 'SQLite and legacy assistant message files', 'png'],
  deepseek: ['DeepSeek Harness', 'DSH sessions, including versioned Zstandard archives', 'ico'],
  kimi: ['Kimi Code', 'Kimi CLI and Kimi Code wire logs', 'png'],
  glm: ['GLM Agent', 'Persisted GLM Agent sessions and T3 Code turns', 'svg'],
  codex: ['Codex', 'Active and archived sessions and T3 response samples', 'svg'],
  claude: ['Claude Code', 'Projects, alternate profiles, subagents and advisor calls', 'svg'],
  gemini: ['Gemini CLI', 'Chat logs in the Gemini temporary directory', 'png'],
  antigravity: ['Antigravity', 'CLI history, IDE summaries and conversation databases', 'svg'],
  kiro: ['Kiro', 'CLI and IDE sessions with reported usage', 'svg'],
  qwen: ['Qwen Code', 'Project chat logs', 'svg'],
  droid: ['Factory Droid', 'Local session logs and settings', 'svg'],
  openclaw: ['OpenClaw', 'Agent sessions, including legacy Clawdbot logs', 'svg'],
  hermes: ['Hermes', 'Model and session totals from the local database', 'png'],
  kilo: ['Kilo Code', 'CLI databases and VS Code task history', 'svg'],
  cline: ['Cline', 'VS Code task history and CLI sessions', 'svg'],
  roo: ['Roo Code', 'VS Code task history', 'png'],
  goose: ['Goose', 'Session database and usage ledger', 'svg'],
  vibe: ['Mistral Vibe', 'Session statistics and dated model calls', 'svg'],
  vscode: ['VS Code', 'Chat requests routed to other model providers', 'png'],
  auggie: ['Auggie CLI', 'Augment CLI exchanges and their final usage records', 'svg'],
  junie: ['Junie', 'JetBrains Junie response metadata', 'svg'],
  kimchi: ['Kimchi', 'Kimchi harness sessions and compactions', 'svg'],
  devin: ['Devin', 'Devin CLI session logs and T3 Code turns', 'svg'],
  qoder: ['Qoder CLI', 'Qoder and Qoder CN project logs', 'svg'],
  'codebuddy-code': ['Codebuddy Code', 'CodeBuddy Code project logs', 'svg'],
  fx: ['fx', 'Model calls, usage snapshots and T3 Code turns', 'svg'],
  zed: ['Zed Agent', 'Built-in agent threads in the local Zed database', 'png'],
  windsurf: ['Windsurf', 'Dated sessions in the Cascade metadata index', 'svg'],
  ...fromTurns,
  acp: ['Other ACP agents', 'Additional agent clients with completed turns in T3 Code', 'png'],
}
// Custom names are data, never filenames, CSS selectors or executable names.
const nameForm = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._+'()-]{0,31}$/u
export function customProvider(name) {
  const clean = typeof name === 'string' ? name.normalize('NFC').trim().replace(/ +/g, ' ') : ''
  if (!nameForm.test(clean)) return null
  const lower = clean.toLowerCase()
  return (
    Object.keys(harnesses).find((id) => id === lower || harnesses[id][0].toLowerCase() === lower) ||
    'custom:' + clean
  )
}
export const isCustom = (id) =>
  typeof id === 'string' && id.startsWith('custom:') && customProvider(id.slice(7)) === id
export const knownProvider = (id) =>
  typeof id === 'string' && (Object.hasOwn(harnesses, id) || isCustom(id))
export const t3Only = (id) => Object.hasOwn(registry, id) || id === 'acp'
export const recordsOnly = (id) => t3Only(id) || isCustom(id)
