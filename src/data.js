import { harnesses, isCustom } from '../server/catalog.js'
// Match t3 usage tokens. Reasoning is already included in output.
export const tokenKeys = [
  'uncachedInputTokens',
  'cachedInputTokens',
  'cacheCreationTokens',
  'outputTokens',
  'unsplitInputTokens',
  'unclassifiedTokens',
]
export const totalOf = (totals) => tokenKeys.reduce((n, key) => n + totals[key], 0)
export const compact = (n) =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n)
export const integer = (n) => n.toLocaleString('en-US')
export function scanStatus(progress) {
  if (!progress) return 'Reading sessions…'
  const { done, total } = progress
  if (done === total) return 'Adding up sessions…'
  return integer(done) + ' of ' + integer(total) + ' files'
}
export const percent = (n, total) =>
  n > 0 && n / total < 0.001 ? '<0.1%' : (total ? +((100 * n) / total).toFixed(1) : 0) + '%'
export const dateLabel = (iso) =>
  new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })

// A wall-clock minute can have zero, one or two real instants around daylight
// saving changes. Work in the user's selected zone, independent of the host.
export function wallTimes(value, zone) {
  if (!/^\d{4}-\d{2}-\d{2}T\d\d:\d\d$/.test(value)) return []
  const target = Date.parse(value + 'Z')
  if (!Number.isFinite(target)) return []
  const fmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const local = (t) => fmt.format(t).replace(' ', 'T')
  const offsets = [-86400000, 0, 86400000].map((delta) => {
    const at = target + delta
    return Date.parse(local(at) + 'Z') - at
  })
  return [...new Set(offsets)]
    .map((n) => target - n)
    .filter((t) => local(t) === value)
    .sort((a, b) => a - b)
}
export const providerName = (name) => (isCustom(name) ? name.slice(7) : (harnesses[name]?.[0] ?? name))
// The hosted build embeds every mark so requests never identify the agents in a recap.
const marks = typeof __AW_MARKS__ === 'undefined' ? null : __AW_MARKS__
export const logoPath = (name) =>
  marks
    ? (marks[name] ?? (isCustom(name) ? marks.custom : null))
    : isCustom(name)
      ? '/custom.svg'
      : name === 'acp'
        ? '/marks/t3.png'
        : harnesses[name]
          ? '/marks/' + name + '.' + harnesses[name][2]
          : null
export function modelLabel(slug) {
  return slug
    .replace(/^(deepseek|kimi-code|moonshotai|zai|z-ai|opencode|copilot|openai|anthropic|google)\//i, '')
    .replace(/-20\d{6}$/, '')
    .replace(/^claude-([a-z]+)-(\d+)-(\d+)/i, 'claude-$1-$2.$3')
    .split('-')
    .map((w) => (w.toLowerCase() === 'gpt' ? 'GPT' : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/^GPT (\d)/, 'GPT-$1')
    .replace(/^Deepseek\b/i, 'DeepSeek')
    .replace(/^Glm (\d)/i, 'GLM-$1')
    .replace(/^(Kimi|DeepSeek) ([vk])(?=\d)/i, (_, brand, letter) => brand + ' ' + letter.toUpperCase())
}
function rank(map) {
  return Array.from(map, ([name, value]) => ({ name, value })).sort(
    (a, b) => b.value - a.value || a.name.localeCompare(b.name),
  )
}
function add(map, k, v) {
  map.set(k, (map.get(k) ?? 0) + v)
}
export function summarize(reports, work) {
  const days = new Map(),
    models = new Map(),
    providers = new Map(),
    months = new Map()
  let prompts = 0,
    threads = 0,
    withActivity = 0
  let sessions = 0,
    duplicates = 0
  const hours = Array(24).fill(0),
    tokenHours = Array(24).fill(0)
  const parts = Object.fromEntries(tokenKeys.map((k) => [k, 0]))
  const hosts = [],
    actions = Array.from({ length: 4 }, () => new Map())
  const coverage = {},
    sessionDays = new Map(),
    sessionHours = Array(24).fill(0)
  const seen = new Set()
  for (const report of reports) {
    if (seen.has(report.id)) continue
    seen.add(report.id)
    sessions += report.sessions
    duplicates += report.duplicates
    report.tokenHours.forEach((v, i) => (tokenHours[i] += v))
    for (const [day, n] of Object.entries(report.activityDays ?? {})) {
      add(sessionDays, day, n)
      if (!days.has(day)) days.set(day, 0)
    }
    report.sessionHours?.forEach((n, i) => (sessionHours[i] += n))
    for (const [agent, m] of Object.entries(report.agents ?? {})) {
      const c = (coverage[agent] ??= {
        name: agent,
        sessions: 0,
        measured: 0,
        tokens: 0,
        files: 0,
        fallback: 0,
        undated: 0,
        models: new Set(),
        sources: new Set(),
        hosts: [],
        breakdown: {},
      })
      for (const k of ['sessions', 'measured', 'tokens', 'files', 'fallback', 'undated'])
        c[k] += m[k] || 0
      for (const v of m.models) c.models.add(v)
      for (const v of m.sources) c.sources.add(v)
      for (const [title, n] of Object.entries(m.breakdown ?? {}))
        c.breakdown[title] = (c.breakdown[title] || 0) + n
      if (m.sessions || m.tokens)
        c.hosts.push({ id: report.id, label: report.label, sessions: m.sessions, tokens: m.tokens })
    }
    let tokens = 0
    for (const r of report.rows) {
      tokens += r.tokens
      add(days, r.day, r.tokens)
      add(models, r.model, r.tokens)
      add(providers, r.provider, r.tokens)
      const month = r.day.slice(0, 7)
      if (!months.has(month)) months.set(month, new Map())
      add(months.get(month), r.model, r.tokens)
      for (const k of tokenKeys) parts[k] += r[k] ?? 0
    }
    for (const [month, names] of Object.entries(report.modelMonths || {})) {
      if (!months.has(month)) months.set(month, new Map())
      for (const name of names) {
        if (!models.has(name)) models.set(name, null)
        if (!months.get(month).has(name)) months.get(month).set(name, null)
      }
    }
    if (report.activity) {
      withActivity++
      threads += report.activity.threads
      report.activity.hours.forEach((n, i) => {
        hours[i] += n
        prompts += n
      })
    }
    report.actions?.forEach((dates, i) => {
      for (const [day, n] of Object.entries(dates)) add(actions[i], day, n)
    })
    hosts.push({ name: report.label, value: tokens, id: report.id, sessions: report.sessions })
  }
  let run = 0,
    prev = -Infinity,
    streak = 0,
    end,
    start
  for (const iso of [...days.keys()].sort()) {
    const time = Date.parse(iso)
    run = time - prev === 86400000 ? run + 1 : 1
    if (run > streak) {
      streak = run
      end = iso
      start = new Date(time - (run - 1) * 86400000).toISOString().slice(0, 10)
    }
    prev = time
  }
  const agents = Object.values(coverage)
    .filter((a) => a.sessions || a.tokens)
    .sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions || a.name.localeCompare(b.name))
  const measured = agents.reduce((n, a) => n + a.measured, 0)
  const tools = actions.map((dates) => ({
    total: [...dates.values()].reduce((a, b) => a + b, 0),
    peak: rank(dates)[0],
  }))
  return {
    time: work?.time ?? null,
    handoffs: work?.handoffs ?? { total: 0, pairs: [] },
    tools,
    agents,
    measured,
    coverage,
    sessionDays,
    sessionHours,
    total: totalOf(parts),
    parts,
    days,
    streak,
    start,
    end,
    peak: rank(totalOf(parts) ? days : sessionDays)[0],
    models: rank(models),
    providers: rank(providers),
    byMonth: [...months.keys()].sort().map((month) => ({ month, models: rank(months.get(month)) })),
    hosts: hosts.sort((a, b) => b.value - a.value),
    prompts,
    threads,
    hours,
    withActivity,
    tokenHours,
    sessions,
    duplicates,
  }
}
