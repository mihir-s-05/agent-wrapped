import { useEffect, useMemo, useState } from 'react'
import { summarize } from './data.js'
import { safeRead, save, localZone, yearAt } from './preferences.js'
import { getReport, useSources } from '#sources'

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
  const [result, setResult] = useState({ reports: [], years: [] })
  const [focus, setFocus] = useState(null)
  const [hideNames, setHideNames] = useState(false)

  const devices = useSources()
  const { active, ready, busy, setIssue } = devices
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
    getReport({ year, zone, focus, ids: entries.map(([id]) => id) })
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
    ...devices,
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
  }
}
