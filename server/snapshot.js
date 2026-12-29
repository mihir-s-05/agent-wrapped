import { format, knownProvider, validId } from './catalog.js'
import { validLocation } from './formats.js'

const fingerprint = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{20}$/.test(s)
const validNumber = (n) => Number.isSafeInteger(n) && n >= 0
const validTime = (t) => validNumber(t) && t >= 946684800000 && t < 4102444800000
const model = (s) => typeof s === 'string' && s.length > 0 && s.length <= 180 && !/[\0-\x1f]/.test(s)
export class LocationError extends Error {}
export function validEntry(item) {
  return (
    item?.mode === 'entry' &&
    knownProvider(item.provider) &&
    validTime(item.time) &&
    (item.tokens === null || validNumber(item.tokens)) &&
    typeof item.model === 'string' &&
    item.model.length <= 96 &&
    !/[\0-\x1f]/.test(item.model)
  )
}
export function validate(snapshot) {
  const bad = () => {
    throw Error('Invalid scan')
  }
  if (
    snapshot?.format !== format ||
    (snapshot.id !== null && !validId(snapshot.id)) ||
    !Array.isArray(snapshot.files) ||
    (snapshot.turnFiles != null && !Array.isArray(snapshot.turnFiles)) ||
    !Array.isArray(snapshot.unchanged) ||
    (snapshot.locations != null &&
      (!Array.isArray(snapshot.locations) ||
        !snapshot.locations.every(
          (l) => (validLocation(l) || validEntry(l)) && /^[a-f0-9]{24}$/.test(l.key),
        ))) ||
    !validNumber(snapshot.unreadable) ||
    !validNumber(snapshot.legacy) ||
    (snapshot.cascadeArchives != null && !validNumber(snapshot.cascadeArchives)) ||
    !validTime(Date.parse(snapshot.readAt))
  )
    bad()
  if (
    snapshot.activity !== null &&
    (!Array.isArray(snapshot.activity) ||
      !snapshot.activity.every(
        (a) =>
          Array.isArray(a) &&
          a.length === 3 &&
          validTime(a[0]) &&
          fingerprint(a[1]) &&
          fingerprint(a[2]),
      ))
  )
    bad()
  if (
    snapshot.actions != null &&
    (!Array.isArray(snapshot.actions) ||
      !snapshot.actions.every(
        (row) =>
          Array.isArray(row) &&
          row.length === 3 &&
          validTime(row[0]) &&
          fingerprint(row[1]) &&
          [0, 1, 2, 3].includes(row[2]),
      ))
  )
    bad()
  for (const f of [...snapshot.files, ...(snapshot.turnFiles || [])]) {
    if (
      !fingerprint(f.key) ||
      !knownProvider(f.provider) ||
      typeof f.source !== 'string' ||
      !/^[a-z0-9:-]{1,42}$/.test(f.source) ||
      (f.spans != null &&
        (!Array.isArray(f.spans) ||
          !f.spans.every(
            (r) =>
              Array.isArray(r) &&
              (r.length === 4 || (r.length === 5 && r[4] === 1)) &&
              validTime(r[0]) &&
              validTime(r[1]) &&
              r[0] < r[1] &&
              fingerprint(r[2]) &&
              fingerprint(r[3]),
          ))) ||
      (f.handoffs != null &&
        (!Array.isArray(f.handoffs) ||
          !f.handoffs.every(
            (r) =>
              Array.isArray(r) &&
              (r.length === 4 || (r.length === 5 && [0, 1].includes(r[4]))) &&
              validTime(r[0]) &&
              fingerprint(r[1]) &&
              model(r[2]) &&
              model(r[3]),
          ))) ||
      (f.undated != null && !validNumber(f.undated)) ||
      (f.observations != null &&
        (!Array.isArray(f.observations) ||
          !f.observations.every(
            (o) =>
              Array.isArray(o) &&
              o.length === 3 &&
              validTime(o[0]) &&
              fingerprint(o[1]) &&
              typeof o[2] === 'string' &&
              o[2].length <= 180,
          ))) ||
      !Array.isArray(f.events) ||
      ![f.invalid, f.inconsistent, f.approximate].every(validNumber)
    )
      bad()
    for (const event of f.events) {
      if (
        !Array.isArray(event) ||
        event.length < 8 ||
        event.length > 10 ||
        !validTime(event[0]) ||
        !fingerprint(event[1]) ||
        !fingerprint(event[2]) ||
        typeof event[3] !== 'string' ||
        event[3].length > 180 ||
        !event.slice(4).every(validNumber)
      )
        bad()
    }
  }
  return snapshot
}
export function sessionProviders(scan) {
  const files = [...scan.files, ...(scan.turnFiles || [])]
  return [...new Set(files.filter((f) => f.source !== 't3:tasks').map((f) => f.provider))]
}
export function info(snap) {
  if (!snap) return null
  const counts = {
    id: snap.id,
    readAt: snap.readAt,
    files: snap.files.filter((f) => f.source !== 'editor:other' && f.source !== 'manual').length,
    unreadable: snap.unreadable,
    legacy: snap.legacy,
    cascadeArchives: snap.cascadeArchives ?? 0,
    hasT3: snap.activity !== null,
    compressed: 0,
    invalid: 0,
    inconsistent: 0,
    approximate: 0,
    unknownCache: 0,
    undated: 0,
    providers: {},
    locations: snap.locations || [],
  }
  for (const f of snap.files) {
    if (f.source === 'manual') continue
    for (const event of f.events) if (event[8]) counts.unknownCache++
    if (f.compressed) counts.compressed++
    counts.undated += f.undated ?? 0
    for (const k of ['invalid', 'inconsistent', 'approximate']) counts[k] += f[k]
    if (f.source !== 'editor:other')
      counts.providers[f.provider] = (counts.providers[f.provider] || 0) + 1
  }
  return counts
}
export function externalSnapshot(snapshot, allowEarlier) {
  // Local exports from the previous release predate per-reader source tags.
  // A live remote scan must always match the installed scanner.
  if (allowEarlier && snapshot?.format === 4 && Array.isArray(snapshot.files)) {
    snapshot.format = format
    for (const f of snapshot.files) f.source = f.provider
  }
  // External data cannot create read instructions on this computer.
  delete snapshot.locations
  delete snapshot.via
  return validate(snapshot)
}
export function withEntry(old, { provider, time, tokens, model }, uid) {
  if (!old) throw new LocationError('Scan this computer first.')
  const key = uid(JSON.stringify(['entry', old.id, provider, time, model, tokens]))
  if (old.locations?.some((item) => item.key === key))
    throw new LocationError('You already added this session.')
  const entry = { key, mode: 'entry', provider, time, tokens, model }
  const identity = key.slice(0, 20)
  const file = {
    key: identity,
    location: key,
    provider,
    source: 'manual',
    events: [],
    invalid: 0,
    inconsistent: 0,
    approximate: 0,
  }
  const label = model.trim() || 'unknown'
  if (tokens) file.events.push([time, identity, identity, label, 0, 0, 0, 0, 0, tokens])
  else file.observations = [[time, identity, label]]
  return { ...old, files: [...old.files, file], locations: [...(old.locations || []), entry] }
}
