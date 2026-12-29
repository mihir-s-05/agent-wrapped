// Only used by the local app and companion. Requests stay on loopback.
export async function api(path, params, onProgress) {
  const headers = { 'Content-Type': 'application/json', 'X-Agent-Wrapped': '1' }
  if (onProgress) headers.Accept = 'application/x-ndjson'
  const response = await fetch('/api/' + path, {
    method: 'POST',
    cache: 'no-store',
    headers,
    body: JSON.stringify(params),
  })
  const streaming = response.headers.get('content-type') === 'application/x-ndjson'
  const result = streaming ? await readUpdates(response, onProgress) : await response.json()
  if (!response.ok || (streaming && result.error))
    throw Error(result.error || 'Couldn’t reach the local scanner.')
  return result
}

// A count may span packets. The much larger final line holds the result.
async function readUpdates(response, notify) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let parts = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return JSON.parse(parts.join(''))
    const lines = value.split('\n')
    parts.push(lines[0])
    for (const line of lines.slice(1)) {
      notify(JSON.parse(parts.join('')))
      parts = [line]
    }
  }
}
