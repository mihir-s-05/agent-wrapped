// The worker belongs to one document. Terminating it drops the entire recap,
// including in-flight requests and files that were imported but deselected.
export function workerClient(create) {
  let worker
  let serial = 0
  const requests = new Map()
  function start() {
    if (worker) return
    worker = create()
    worker.onmessage = ({ data }) => {
      const request = requests.get(data.id)
      if (!request) return
      if (data.progress) return request.progress?.(data.progress)
      requests.delete(data.id)
      if (data.error) request.reject(Error(data.error))
      else request.resolve(data.result)
    }
    worker.onerror = () =>
      stop('The session reader stopped. Reload this page and try a smaller selection.')
  }
  function stop(message = 'The recap was cleared.') {
    worker?.terminate()
    worker = undefined
    for (const request of requests.values()) request.reject(Error(message))
    requests.clear()
  }
  function request(action, params, progress) {
    return new Promise((resolve, reject) => {
      start()
      const id = ++serial
      requests.set(id, { resolve, reject, progress })
      worker.postMessage({ id, action, params })
    })
  }
  return { start, request, stop }
}
