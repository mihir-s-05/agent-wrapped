// Only used by the local app and companion. Requests stay on loopback.
export async function api(path, params) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Agent-Wrapped': '1' },
    body: JSON.stringify(params),
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Couldn’t reach the local scanner.')
  return result
}
