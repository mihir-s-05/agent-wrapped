export const hosted = import.meta.env.MODE === 'pages'
export const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export const yearAt = (zone) =>
  Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: zone }).format(new Date()))

export const outsideScan = (sources, year, zone) =>
  sources.some(({ scope }) => scope && (scope.year !== year || scope.zone !== zone))
