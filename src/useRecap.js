import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { summarize } from './data.js'

export const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export const yearAt = (zone) =>
  Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: zone }).format(new Date()))
const safeRead = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
const save = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* Private browsing */
  }
}
async function api(path, params) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Agent-Wrapped': '1' },
    body: params instanceof File ? params : JSON.stringify(params),
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Couldn’t reach the local scanner.')
  return result
}
export const browse = (path) => api('browse', { path })
export function useRecap() {
  const [zone, setZone] = useState(() => {
    const value = safeRead('aw-zone', localZone)
    try {
      yearAt(value)
      return value
    } catch {
      return localZone
    }
  })
  const [year, setYear] = useState(() => yearAt(zone))
  const [listing, setListing] = useState(null)
  const [sources, setSources] = useState([])
  const [selected, setSelected] = useState([])
  const [issue, setIssue] = useState('')
  const [busy, setBusy] = useState(true)
  const [result, setResult] = useState({ reports: [], years: [] })
  const [focus, setFocus] = useState(null)
  const [hideNames, setHideNames] = useState(false)
  const [routeBusy, setRouteBusy] = useState('')
  const started = useRef(false)
  const extraSources = useRef([])
  useEffect(() => {
    extraSources.current = sources.filter((s) => s.extra)
  }, [sources])
  const mergeSource = useCallback(
    (id, patch) => setSources((arr) => arr.map((s) => (s.id === id ? { ...s, ...patch } : s))),
    [],
  )
  const read = useCallback(
    async (source) => {
      const { id, route, os } = source
      mergeSource(id, { loading: true, error: '' })
      try {
        const info = await api('read', { id, route, os })
        if (info.id !== id)
          throw Error(
            'This SSH host now points to a different environment. Select it again in Tailscale.',
          )
        mergeSource(id, { info, route, os, loading: false, error: '' })
        if (route) save('aw-route-' + id, { route, os })
      } catch (err) {
        mergeSource(id, { error: err.message, loading: false })
      }
    },
    [mergeSource],
  )
  const discover = useCallback(
    async (refresh = false) => {
      setBusy(true)
      setIssue('')
      try {
        const data = await api('sources', { refresh })
        const items = data.sources.map((s) => {
          const saved = safeRead('aw-route-' + s.id, null)
          if (!s.local && !s.expired && saved && data.routes.some((r) => r.key === saved.route))
            Object.assign(s, saved)
          return s
        })
        setListing(data)
        setSources((old) => [
          ...items,
          ...old.filter((s) => s.extra && !items.some((x) => x.id === s.id)),
        ])
        if (!refresh)
          setSelected(items.filter((s) => !s.expired && (s.local || s.route || s.info)).map((s) => s.id))
        else {
          const extras = extraSources.current.filter((s) => !items.some((x) => x.id === s.id))
          setSelected((ids) => ids.filter((id) => [...items, ...extras].some((s) => s.id === id)))
          for (const s of extras) if (!s.imported && s.route) read(s)
        }
        for (const s of items)
          if (
            !s.expired &&
            (s.local || s.route) &&
            (refresh || !s.info || Date.now() - Date.parse(s.info.readAt) > 15 * 60 * 1000)
          )
            read(s)
      } catch (e) {
        setIssue(e.message)
      } finally {
        setBusy(false)
      }
    },
    [read],
  )
  useEffect(() => {
    if (!started.current) {
      started.current = true
      discover()
    }
  }, [discover])
  const connect = async ({ route, file }) => {
    setRouteBusy(route?.key || 'import')
    try {
      const info = file
        ? await api('import', file)
        : await api('read', { route: route.key, os: route.os })
      const id = info.id
      const item = {
        info,
        id,
        label: route?.label || file?.name.replace(/\.awr$/i, '') || 'Imported scan',
        extra: true,
        route: route?.key,
        os: route?.os,
        imported: !!file,
      }
      setSources((prev) =>
        prev.some((s) => s.id === id)
          ? prev.map((s) =>
              s.id === id
                ? { ...s, info, route: item.route ?? s.route, error: '', os: item.os ?? s.os }
                : s,
            )
          : [...prev, item],
      )
      setSelected((ids) => [...new Set([...ids, id])])
    } finally {
      setRouteBusy('')
    }
  }
  const active = sources.filter((s) => selected.includes(s.id))
  const ready = active.filter((s) => s.info)
  async function updateLocation(source, { add, remove }) {
    const { id, route, os } = source
    mergeSource(id, { loading: true })
    try {
      const info = remove
        ? await api('forget', { id, locationKey: remove })
        : await api('read', { id, route, os, add })
      if (info.id !== id) throw Error('Choose the SSH host for this computer in Environments.')
      mergeSource(id, { info, loading: false, ...(add ? { error: '' } : {}) })
      if (add) setSelected((ids) => (ids.includes(id) ? ids : [...ids, id]))
      return info
    } catch (e) {
      mergeSource(id, { loading: false })
      throw e
    }
  }
  const revision = JSON.stringify([
    year,
    zone,
    focus,
    ready.map((s) => [s.id, s.info.readAt, s.label, s.info.locations?.map((l) => l.key)]),
  ])
  const [loaded, setLoaded] = useState('')
  useEffect(() => {
    let stale = false
    const [year, zone, focus, entries] = JSON.parse(revision)
    if (!entries.length) {
      setLoaded(revision)
      setResult({ years: [], reports: [] })
      return
    }
    api('recap', { year, zone, focus, ids: entries.map(([id]) => id) })
      .then((data) => {
        if (stale) return
        const labels = new Map(entries.map(([id, , label]) => [id, label]))
        const label = (r) => ({ ...r, label: labels.get(r.id) })
        setResult({ ...data, reports: data.reports.map(label), focused: data.focused?.map(label) })
        setIssue('')
      })
      .catch((e) => {
        if (!stale) {
          setIssue(e.message)
          setResult({ reports: [], years: [] })
        }
      })
      .finally(() => {
        if (!stale) setLoaded(revision)
      })
    return () => {
      stale = true
    }
  }, [revision])
  const allStats = useMemo(() => summarize(result.reports), [result])
  const stats = useMemo(
    () => (result.focused ? summarize(result.focused) : allStats),
    [result, allStats],
  )
  const loading = busy || loaded !== revision || active.some((s) => s.loading && !s.info)
  function changeCalendar(y, z) {
    setYear(y)
    setZone(z)
    save('aw-zone', z)
  }
  return {
    stats,
    allStats,
    hideNames,
    setHideNames,
    focus,
    setFocus,
    zone,
    year,
    years: result.years,
    agentYears: result.agentYears || {},
    changeCalendar,
    loading,
    listing,
    sources,
    selected,
    setSelected,
    active,
    ready,
    read,
    discover,
    connect,
    updateLocation,
    routeBusy,
    issue,
    busy,
  }
}
