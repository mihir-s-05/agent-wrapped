import { sourcesFor } from './reconcile.js'
import { agentWork } from './work.js'
import { tokenKeys } from '../src/data.js'

// Calendar dates, year boundaries and wall-clock hours all use one IANA zone.
// Memoize by UTC minute so half/quarter-hour offsets and DST remain exact.
export function calendar(zone) {
  if (typeof zone !== 'string' || !zone || zone.length > 100) throw Error('Invalid time zone')
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const times = new Map()
  return (msec) => {
    const minute = Math.floor(msec / 60000)
    let stamp = times.get(minute)
    if (stamp === undefined) {
      stamp = formatter.format(msec)
      times.set(minute, stamp)
    }
    return stamp
  }
}
const blank = () => Array(24).fill(0)
export function recap(snaps, year, zone, focus) {
  const result = report(snaps, year, zone)
  if (focus) {
    // Machine-wide T3 message and tool counts cannot be credited to one
    // harness. Single-agent recaps instead use the dated session records.
    const only = (file) => file.provider === focus
    const scoped = snaps.map((s) => ({
      id: s.id,
      files: s.files.filter(only),
      turnFiles: s.turnFiles?.filter(only),
    }))
    const focused = report(scoped, year, zone)
    result.focused = focused.reports
    result.focusedWork = focused.work
  }
  return result
}
function report(snapshots, year, zone) {
  if (!Number.isInteger(year) || year < 2000 || year > 2099) throw Error('Invalid year')
  const stamp = calendar(zone)
  const threads = new Set(),
    messages = new Set(),
    sessions = new Set(),
    years = new Set(),
    agentYears = new Map()
  function remember(provider, y) {
    years.add(y)
    if (!agentYears.has(provider)) agentYears.set(provider, new Set())
    agentYears.get(provider).add(y)
  }
  const { canonical, files, covered } = sourcesFor(snapshots)
  const { visits, work } = agentWork(files, year, stamp)
  const metered = new Set(),
    firstSeen = new Map()
  for (const [time, session] of canonical.values()) {
    if (Number(stamp(time).slice(0, 4)) === year) {
      metered.add(session)
      firstSeen.set(session, Math.min(time, firstSeen.get(session) ?? Infinity))
    }
  }
  for (const group of files.values())
    for (const file of group)
      for (const [time, session] of file.observations || []) {
        if (!covered(file, session, false) && Number(stamp(time).slice(0, 4)) === year)
          firstSeen.set(session, Math.min(time, firstSeen.get(session) ?? Infinity))
      }
  const dailySessions = new Set()
  for (const rows of visits.values())
    for (const [time, session] of rows)
      firstSeen.set(session, Math.min(time, firstSeen.get(session) ?? Infinity))
  const actions = new Set()
  const reports = []
  for (const snap of snapshots) {
    const grouped = new Map()
    const stats = {
      id: snap.id,
      rows: [],
      duplicates: 0,
      sessions: 0,
      tokenHours: blank(),
      sessionHours: blank(),
      activityDays: {},
      modelMonths: {},
      agents: {},

      activity: null,
    }

    function visit(agent, session, local, model, source) {
      const day = local.slice(0, 10)
      const key = day + session
      if (!dailySessions.has(key)) {
        dailySessions.add(key)
        stats.activityDays[day] = (stats.activityDays[day] || 0) + 1
      }
      if (!sessions.has(session)) {
        sessions.add(session)
        stats.sessions++
        stats.sessionHours[Number(stamp(firstSeen.get(session)).slice(11, 13))]++
        agent.sessions++
        if (metered.has(session)) agent.measured++
      }
      if (model !== 'unknown') agent.models.add(model)
      agent.sources.add(source)
    }
    for (const file of files.get(snap)) {
      if (file.source === 't3:tasks') continue
      const agent = (stats.agents[file.provider] ??= {
        sessions: 0,
        measured: 0,
        files: 0,
        tokens: 0,
        models: new Set(),
        sources: new Set(),
        breakdown: {},
        fallback: 0,
        undated: 0,
      })
      if (!file.source?.startsWith('t3:') && file.source !== 'editor:other') agent.files++
      agent.undated += file.undated ?? 0

      for (const [start, end] of file.spans || []) {
        remember(file.provider, Number(stamp(start).slice(0, 4)))
        remember(file.provider, Number(stamp(end - 1).slice(0, 4)))
      }
      for (const [time, session] of visits.get(file) || [])
        visit(agent, session, stamp(time), 'unknown', file.source)

      for (const event of file.events) {
        const [time, session, id, model] = event
        const primary = canonical.get(id)
        const local = stamp(primary?.[0] ?? time)
        const y = Number(local.slice(0, 4))
        remember(file.provider, y)
        if (y !== year) continue
        if (event !== primary) {
          stats.duplicates++
          continue
        }
        visit(agent, session, local, model, file.source)
        const day = local.slice(0, 10)
        const key = day + '|' + file.provider + '|' + model
        let row = grouped.get(key)
        if (!row) {
          row = {
            day,
            provider: file.provider,
            model,
            tokens: 0,
            ...Object.fromEntries(tokenKeys.map((k) => [k, 0])),
          }
          grouped.set(key, row)
        }
        let tokens = 0
        for (let i = 0; i < tokenKeys.length; i++) {
          const amount = event[i + 4] ?? 0
          row[tokenKeys[i]] += amount
          tokens += amount
        }
        row.tokens += tokens
        agent.tokens += tokens
        const channel =
          file.provider === 'copilot'
            ? {
                'editor:vscode': 'VS Code',
                'copilot:cli': 'Copilot CLI',
                'copilot:db': 'Copilot CLI',
                'copilot:desktop': 'Copilot Desktop',
                'copilot:otel': 'Copilot telemetry',
              }[file.source]
            : null
        if (channel) agent.breakdown[channel] = (agent.breakdown[channel] || 0) + tokens
        if (file.source?.startsWith('t3:')) agent.fallback += tokens
        stats.tokenHours[Number(local.slice(11, 13))] += tokens
      }
      for (const [time, session, model] of file.observations || []) {
        if (covered(file, session, false)) continue
        const local = stamp(time)
        const y = Number(local.slice(0, 4))
        remember(file.provider, y)
        if (y === year) {
          visit(agent, session, local, model, file.source)
          if (model !== 'unknown') (stats.modelMonths[local.slice(0, 7)] ??= new Set()).add(model)
        }
      }
    }
    for (const agent of Object.values(stats.agents)) {
      agent.models = [...agent.models]
      agent.sources = [...agent.sources]
    }
    for (const [month, names] of Object.entries(stats.modelMonths)) stats.modelMonths[month] = [...names]
    stats.rows = Array.from(grouped.values())
    if (snap.activity) {
      const activity = { threads: 0, hours: blank() }
      for (const [time, id, thread] of snap.activity) {
        const local = stamp(time)
        if (Number(local.slice(0, 4)) !== year || messages.has(id)) continue
        messages.add(id)
        if (!threads.has(thread)) {
          threads.add(thread)
          activity.threads++
        }
        activity.hours[Number(local.slice(11, 13))]++
      }
      stats.activity = activity
    }
    if (snap.actions) {
      const counts = Array.from({ length: 4 }, () => ({}))
      for (const [time, id, type] of snap.actions) {
        const day = stamp(time).slice(0, 10)
        if (!day.startsWith(year + '-') || actions.has(id)) continue
        actions.add(id)
        const dates = counts[type]
        dates[day] = (dates[day] || 0) + 1
      }
      stats.actions = counts
    }
    reports.push(stats)
  }
  const newestFirst = (set) => Array.from(set).sort((a, b) => b - a)
  return {
    reports,
    work,
    years: newestFirst(years),
    agentYears: Object.fromEntries(
      Array.from(agentYears, ([name, dates]) => [name, newestFirst(dates)]),
    ),
  }
}
