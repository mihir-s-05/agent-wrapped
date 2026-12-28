// Return only the most specific source for a request. Decisions are made over
// complete histories, before applying the viewer's calendar window.
const priorities = new Map([
  ['grok:inference', 3],
  ['grok:updates', 2],
  ['grok:host', 1],
  ['copilot:cli', 3],
  ['copilot:db', 2],
  ['copilot:otel', 1],
])
export function sourcesFor(snapshots) {
  const direct = new Set(),
    observed = new Set(),
    providers = new Set()
  const priority = new Map(),
    desktopCover = new Set(),
    copilotCalls = new Set(),
    droidLogs = new Set(),
    fxLogs = new Set()
  const copilot = []
  const files = new Map()
  for (const snap of snapshots) {
    files.set(snap, [...snap.files, ...(snap.turnFiles || [])])
    for (const file of snap.files) {
      for (const [, session] of file.observations || []) observed.add(session)
      for (const e of file.events) {
        const session = e[1]
        direct.add(session)
        if (file.source !== 'manual') providers.add(file.provider)
        if (file.provider === 'grok')
          priority.set(session, Math.max(priority.get(session) || 0, priorities.get(file.source) || 0))
        if (file.provider === 'copilot') {
          if (file.source !== 'copilot:desktop') desktopCover.add(session)
          const summary = file.source === 'copilot:cli' && file.approximate > 0
          if (!summary && priorities.has(file.source)) {
            copilot.push([file.source, e])
            copilotCalls.add(session)
          }
        }
        if (file.source === 'fx:frames') fxLogs.add(session)
        if (file.source === 'droid:events') droidLogs.add(session)
      }
    }
  }
  // Copilot assigns different IDs to its SQLite mirror and JSONL stream.
  // Pair by session, model, exact usage and near-identical clocks. Consume each
  // match once per source so repeated identical requests are still counted.
  const paired = new Set(),
    groups = new Map()
  copilot.sort(([a], [b]) => priorities.get(b) - priorities.get(a))
  for (const [source, e] of copilot) {
    const key = [e[1], ...e.slice(3)].join('/')
    let list = groups.get(key)
    if (!list) groups.set(key, (list = []))
    const match = list.find((item) => !item.sources.has(source) && Math.abs(item.time - e[0]) <= 2000)
    if (match) {
      match.sources.add(source)
      paired.add(e)
    } else list.push({ time: e[0], sources: new Set([source]) })
  }
  const canonical = new Map()
  function covered(file, session, token) {
    if (file.source === 't3:unlinked' && providers.has(file.provider)) return true
    if (file.source?.startsWith('t3:')) return direct.has(session) || (!token && observed.has(session))
    if (token && file.source === 'copilot:cli' && file.approximate > 0) return copilotCalls.has(session)
    if (file.source === 'copilot:desktop') return desktopCover.has(session)
    if (file.source === 'fx:snapshot') return fxLogs.has(session)
    if (file.source === 'droid:settings') return droidLogs.has(session)
    if (file.provider === 'grok') return priority.get(session) > priorities.get(file.source)
    return false
  }
  for (const group of files.values())
    for (const file of group)
      for (const e of file.events) {
        if (paired.has(e) || covered(file, e[1], true)) continue
        const old = canonical.get(e[2])
        if (
          !old ||
          e[0] < old[0] ||
          (e[0] === old[0] && (e[7] > old[7] || (e[7] === old[7] && e[1] < old[1])))
        )
          canonical.set(e[2], e)
      }
  return { files, canonical, covered }
}
