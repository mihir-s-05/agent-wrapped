import './companion/companion.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import { workerClient } from './workerClient.js'

const reader = workerClient(
  () => new Worker(new URL('./localWorker.js', import.meta.url), { type: 'module' }),
)
export const browse = (path) => api('browse', { path })
export const getReport = (params) => reader.request('report', params)

// Retire only the two preferences written by older local builds. Never
// read their values or clear unrelated storage on the same origin.
function removeOldPreferences() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key === 'aw-zone' || /^aw-route-[a-zA-Z0-9_-]{6,100}$/.test(key)) localStorage.removeItem(key)
    }
  } catch {
    // The app also works when browser storage is disabled.
  }
}

export function useSources() {
  const [listing, setListing] = useState(null)
  const [sources, setSources] = useState([])
  const [selected, setSelected] = useState([])
  const [issue, setIssue] = useState('')
  const [busy, setBusy] = useState(true)
  const [routeBusy, setRouteBusy] = useState('')
  const started = useRef(false)
  const current = useRef([])
  useEffect(() => {
    current.current = sources
  }, [sources])
  const mergeSource = useCallback(
    (id, patch) => setSources((arr) => arr.map((s) => (s.id === id ? { ...s, ...patch } : s))),
    [],
  )
  const read = useCallback(
    async (source) => {
      const { id, route, os } = source
      mergeSource(id, { loading: true, error: '', progress: null })
      try {
        const info = await reader.request('read', { id, route, os }, (progress) =>
          mergeSource(id, { progress }),
        )
        if (info.id !== id)
          throw Error(
            'This SSH host now points to a different environment. Select it again in Tailscale.',
          )
        mergeSource(id, { info, route, os, loading: false, error: '' })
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
        const data = await api('sources', {})
        if (!started.current) return
        const previous = current.current
        const items = data.sources.map((s) => {
          const prior = previous.find((item) => item.id === s.id)
          if (!s.local && !s.expired && prior?.route && data.routes.some((r) => r.key === prior.route))
            return { ...s, route: prior.route, os: prior.os }
          return s
        })
        const extras = previous.filter((s) => s.extra && !items.some((x) => x.id === s.id))
        const next = [...items, ...extras]
        const live = next.filter((s) => !s.expired && (s.local || s.route))
        await reader.request('retain', { ids: next.filter((s) => !s.expired).map((s) => s.id) })
        setListing(data)
        setSources(next)
        if (!refresh || !previous.length) setSelected(live.map((s) => s.id))
        else setSelected((ids) => ids.filter((id) => next.some((s) => !s.expired && s.id === id)))
        for (const s of live) read(s)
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
      removeOldPreferences()
      discover()
    }
    return () => {
      started.current = false
      reader.stop()
    }
  }, [discover])
  function clear() {
    reader.stop()
    current.current = []
    setListing(null)
    setSources([])
    setSelected([])
    setIssue('')
  }
  const connect = async ({ route, file }) => {
    setRouteBusy(route?.key || 'import')
    try {
      const info = file
        ? await reader.request('import', { file })
        : await reader.request('read', { route: route.key, os: route.os })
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
    mergeSource(id, { loading: true, progress: null })
    try {
      const info = remove
        ? await reader.request('forget', { id, locationKey: remove })
        : await reader.request('read', { id, route, os, add }, (progress) =>
            mergeSource(id, { progress }),
          )
      if (info.id !== id) throw Error('Choose the SSH host for this computer in Environments.')
      mergeSource(id, { info, loading: false, ...(add ? { error: '' } : {}) })
      if (add) setSelected((ids) => (ids.includes(id) ? ids : [...ids, id]))
      return info
    } catch (e) {
      mergeSource(id, { loading: false })
      throw e
    }
  }

  return {
    listing,
    clear,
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
    setIssue,
    busy,
  }
}
