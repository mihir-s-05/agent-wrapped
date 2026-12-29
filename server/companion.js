import { gzip } from 'node:zlib'
import { promisify } from 'node:util'
import { website } from './assets.js'
import { calendar, recap } from './calendar.js'
import { clipSpans, yearWindow } from './work.js'
import { scanHost, safeError } from './collect.js'
import { matchRoute } from './discovery.js'
import { sourcesFor } from './reconcile.js'
import { format, validId } from './catalog.js'
import { validate, sessionProviders } from './snapshot.js'
import { summarize } from '../src/data.js'

const compress = promisify(gzip)

// The recipient is selected by the person running the companion, never by a
// URL, an opener, a referrer, or an incoming message from another site.
export function allowedOrigin(value = process.env.AW_SITE_URL || website) {
  const url = new URL(value)
  const loopback = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (
    url.username ||
    url.password ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback))
  )
    throw Error('Use an HTTPS website or a local development site.')
  return url.origin
}

// Here SSH aliases are only suggestions in the picker. The regular local
// app has a separate, stricter rule for automatic scans on launch.
export function deviceList({ environments, routes, links, tailscale }) {
  const sources = environments
    .filter((e) => !e.local)
    .map((e) => {
      if (e.expired || e.route) return e
      const key = matchRoute(e.label, routes)
      const route = routes.find((r) => r.key === key)
      return route ? { ...e, route: key, os: route.os } : e
    })
  return {
    sources,
    links,
    tailscale,
    routes: routes.map(({ match, name, ...rest }) => ({ ...rest, alias: name })),
  }
}

// Project out the small set of fields used to calculate a recap. Device IDs,
// paths, SSH routes, file fingerprints and local settings stay in the companion.
export function publicScan(scan, year, zone, allYears = false) {
  if (!Number.isInteger(year) || year < 2000 || year > 2099) throw Error('Invalid year')
  const stamp = calendar(zone)
  const window = yearWindow(year, stamp)
  const include = ([time]) => allYears || stamp(time).startsWith(year + '-')
  // Reconcile the full history before trimming. A higher priority native
  // report in December can supersede a delayed mirror logged in January.
  const resolution = allYears ? null : sourcesFor([scan])
  let next = 0
  const project = (list) =>
    list.flatMap((file) => {
      const events = file.events.filter(
        (e) => include(e) && (!resolution || resolution.canonical.get(e[2]) === e),
      )
      const observations = (file.observations || []).filter(
        (e) => include(e) && !resolution?.covered(file, e[1], false),
      )
      const spans = allYears ? file.spans : clipSpans(file.spans, window)
      const handoffs = file.handoffs?.filter(include)
      if (!events.length && !observations.length && !spans?.length && !handoffs?.length) return []
      return [
        {
          key: String(++next).padStart(20, '0'),
          provider: file.provider,
          source: file.source,
          events,
          observations,
          ...(spans?.length ? { spans } : {}),
          ...(handoffs?.length ? { handoffs } : {}),
          invalid: file.invalid,
          inconsistent: file.inconsistent,
          approximate: file.approximate,
          compressed: !!file.compressed,
        },
      ]
    })
  return validate({
    format,
    id: null,
    files: project(scan.files),
    turnFiles: project(scan.turnFiles || []),
    unchanged: [],
    readAt: new Date().toISOString(),
    unreadable: scan.unreadable,
    legacy: scan.legacy,
    cascadeArchives: scan.cascadeArchives,
    activity: scan.activity?.filter(include) ?? null,
    actions: scan.actions?.filter(include) ?? null,
  })
}

export async function prepareDevice(
  { local, id, route, os, year, zone, allYears },
  inventoryFor,
  onProgress,
) {
  if (!Number.isInteger(year) || year < 2000 || year > 2099) throw Error('Invalid year')
  calendar(zone)
  let target, expected
  if (local !== true) {
    const { environments, routes } = await inventoryFor()
    const peer = environments.find((e) => e.id === id && !e.expired && !e.local)
    const path = routes.find((r) => r.key === route)
    if (!path || (id != null ? !validId(id) || !peer : !path.tail))
      throw Error('Choose a linked device or a Tailscale host.')
    if (path.online === false) throw Error('This device is offline.')
    expected = peer?.id
    target = { ...path, os: ['windows', 'linux', 'darwin'].includes(os) ? os : path.os }
  } else if (id != null || route != null) throw Error('Unexpected device selection.')
  let scan
  try {
    scan = await scanHost(target, { expected }, onProgress)
    if (expected && scan.id !== expected) throw Error('Environment mismatch')
  } catch (e) {
    throw Error(safeError(e, !!target))
  }
  const clean = publicScan(scan, year, zone, allYears === true)
  const agents = sessionProviders(clean)
  if (!agents.length) {
    const summary = recap([scan], year, zone)
    if (summary.years.length)
      throw Error('No sessions in ' + year + '. Found activity in ' + summary.years.join(', ') + '.')
    throw Error(
      scan.unreadable
        ? 'Some logs could not be read. Check the file permissions.'
        : 'No dated sessions found. You can add logs by hand in the recap tab.',
    )
  }
  const { sessions, total } = summarize(recap([clean], year, zone).reports)
  const bytes = Buffer.from(JSON.stringify(clean))
  if (bytes.length > 384 * 1024 * 1024)
    throw Error('Scan one year at a time or use the local app for this history.')
  const raw = (await compress(bytes, { level: 2 })).toString('base64')
  if (raw.length > 128 * 1024 * 1024) throw Error('This scan is too large. Try the local app.')
  return { sessions, total, agents, unreadable: clean.unreadable, raw }
}
