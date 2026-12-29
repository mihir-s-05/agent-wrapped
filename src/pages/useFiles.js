import './pages.css'
import { useState } from 'react'

let worker
let serial = 0
const requests = new Map()
function startWorker() {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }) => {
    const request = requests.get(data.id)
    if (!request) return
    if (data.progress) return request.progress?.(data.progress)
    requests.delete(data.id)
    if (data.error) request.reject(Error(data.error))
    else request.resolve(data.result)
  }
  worker.onerror = () =>
    stopWorker('The file reader stopped. Reload this page and try a smaller selection.')
}
function stopWorker(message) {
  worker?.terminate()
  worker = undefined
  for (const request of requests.values()) request.reject(Error(message))
  requests.clear()
}
function request(action, params, progress) {
  return new Promise((resolve, reject) => {
    if (!worker) startWorker()
    const id = ++serial
    requests.set(id, { resolve, reject, progress })
    worker.postMessage({ id, action, params })
  })
}
startWorker()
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
