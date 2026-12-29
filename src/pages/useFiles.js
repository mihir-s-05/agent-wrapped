import './pages.css'
import { useState } from 'react'

import { workerClient } from '../workerClient.js'

const { start, request } = workerClient(
  () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
)
start()
export const getReport = (params) => request('report', params)
export const browse = undefined
export function useSources() {
  const [sources, setSources] = useState([])
  const [selected, setSelected] = useState([])
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [progress, setProgress] = useState(null)
  const [notice, setNotice] = useState('')
  const active = sources.filter((s) => selected.includes(s.id))
  const demo = sources.some((s) => s.id === 'sample')

  async function change(action, params) {
    setIssue('')
    setNotice('')
    setBusy(true)
    try {
      const { items, changed, skipped } = await request(action, params, setProgress)
      setSources(items)
      setSelected((old) =>
        items.filter((s) => changed.includes(s.id) || old.includes(s.id)).map((s) => s.id),
      )
      if (skipped)
        setNotice(
          skipped.toLocaleString() +
            (skipped === 1 ? ' file had' : ' files had') +
            ' no readable sessions. You can pick an agent under Add agent.',
        )
      return items.find((s) => s.id === changed.at(-1))?.info
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }
  function clear() {
    request('clear').catch((err) => setIssue(err.message))
    setSources([])
    setSelected([])
    setIssue('')
    setNotice('')
    setBusy(false)
  }
  return {
    active,
    ready: active,
    sources,
    selected,
    setSelected,
    busy,
    issue,
    setIssue,
    demo,
    progress,
    notice,
    clear,
    tryDemo: (year) => change('demo', { year }),
    receiveScans: (scans, scope) => change('companion', { scans, scope }),
    openFiles: (inputs) => change('files', { inputs }),
    removeSource: (id) => change('remove', { id }),
    updateLocation: (source, { add, remove }) =>
      remove
        ? change('remove', { id: source.id, key: remove })
        : change(add.mode === 'entry' ? 'entry' : 'files', add),
  }
}
