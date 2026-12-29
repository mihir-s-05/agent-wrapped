export const hosted = import.meta.env.MODE === 'pages'
export const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export const yearAt = (zone) =>
  Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: zone }).format(new Date()))
export const safeRead = (key, fallback) => {
  if (hosted) return fallback
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
export const save = (k, v) => {
  if (hosted) return
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* Private browsing */
  }
}

export const outsideScan = (sources, year, zone) =>
  sources.some(({ scope }) => scope && (scope.year !== year || scope.zone !== zone))
