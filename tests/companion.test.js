import assert from 'node:assert/strict'
import test from 'node:test'
import { allowedOrigin, deviceList, prepareDevice, publicScan } from '../server/companion.js'
import { recap } from '../server/calendar.js'
import { format } from '../server/catalog.js'
import { routesFor } from '../server/discovery.js'
import { receiveConnection } from '../src/companion/channel.js'
import { summarize } from '../src/data.js'

const stamp = Date.parse('2026-01-01T07:00:00Z')
const next = Date.parse('2027-01-01T07:00:00Z')
const session = 's'.repeat(20)
const identity = (n) => String(n).padStart(20, 'a')
const zone = 'America/Phoenix'
const event = (time, n, model = 'glm-5') => [time, session, identity(n), model, 10, 75, 0, 5]
const file = (source, events) => ({
  key: 'z'.repeat(20),
  provider: 'glm',
  source,
  events,
  invalid: 0,
  inconsistent: 0,
  approximate: 0,
  location: 'private-location',
  path: '/private-path',
})
const fixture = () => ({
  id: 'private-machine',
  format,
  via: 'private-ssh',
  locations: [{ path: '/private-path' }],
  extra: 'private-data',
  unchanged: ['private-cache-key'],
  unreadable: 0,
  legacy: 0,
  files: [
    {
      ...file('glm', [
        event(stamp - 1, 1, 'private-old'),
        event(stamp, 2),
        event(next - 1, 3),
        event(next, 4, 'private-new'),
      ]),
      observations: [
        [stamp - 1, session, 'private-model'],
        [stamp, session, 'glm-5'],
      ],
    },
  ],
  activity: [
    [stamp - 1, identity(30), session],
    [stamp, identity(31), session],
  ],
  actions: [
    [next - 1, identity(12), 0],
    [next, identity(13), 3],
  ],
  turnFiles: [{ ...file('t3:glm', [event(stamp, 40)]), observations: [[stamp, session, 'glm-5']] }],
})

test('a website scan exposes only approved fields inside the selected calendar year', () => {
  const data = fixture()
  const clean = publicScan(data, 2026, zone)
  assert.equal(clean.id, null)
  assert.deepEqual(clean.unchanged, [])
  assert.doesNotMatch(JSON.stringify(clean), /private-|z{20}/)
  assert.deepEqual(
    clean.files[0].events.map((e) => e[0]),
    [stamp, next - 1],
  )
  assert.deepEqual(clean.files[0].observations, [[stamp, session, 'glm-5']])
  assert.deepEqual(clean.turnFiles, [])
  assert.deepEqual(clean.activity, [[stamp, identity(31), session]])
  assert.deepEqual(clean.actions, [[next - 1, identity(12), 0]])
  const stats = summarize(recap([clean], 2026, zone).reports)
  assert.equal(stats.total, 180)
  assert.equal(stats.sessions, 1)
  assert.equal(data.files[0].events.length, 4)
  assert.throws(() => publicScan(data, 1999, zone))
  assert.throws(() => publicScan(data, 2026, 'Invalid/Zone'))
})

test('including all years keeps the complete calendar and removes machine data', () => {
  const data = fixture()
  const all = publicScan(data, 2026, zone, true)
  assert.doesNotMatch(
    JSON.stringify(all),
    /private-machine|private-ssh|private-path|private-location|private-data/,
  )
  assert.deepEqual(recap([all], 2026, zone).years, [2027, 2026, 2025])
  for (const y of [2025, 2026, 2027]) {
    assert.equal(
      summarize(recap([all], y, zone).reports).total,
      summarize(recap([data], y, zone).reports).total,
    )
  }
})

test('the year boundary does not turn a repeated record or a T3 fallback into new usage', () => {
  const data = fixture()
  data.files = [file('glm', [event(stamp - 1, 1), event(stamp, 1)])]
  const clean = publicScan(data, 2026, zone)
  assert.equal(clean.files.length, 0)
  assert.equal(clean.turnFiles.length, 0)
})

test('the local process pins a single trusted website origin', () => {
  assert.equal(allowedOrigin('https://example.test:443/some-project/'), 'https://example.test')
  assert.equal(allowedOrigin('http://127.0.0.1:6654/root/'), 'http://127.0.0.1:6654')
  for (const value of [
    '*',
    'null',
    'http://example.test',
    'http://localhost.example.test',
    'https://a:b@fake.test',
    'file:///tmp/page.html',
    'data:text/html,hello',
  ])
    assert.throws(() => allowedOrigin(value))
})

test('only unambiguous SSH aliases are suggested for linked devices', () => {
  const env = { id: 'test-machine', label: 'Work Station', route: null }
  const make = (aliases) =>
    deviceList({
      environments: [
        { local: true, id: 'local-machine' },
        env,
        { ...env, expired: true, id: 'expired-link' },
      ],
      routes: routesFor(null, aliases),
    })
  const { sources, routes } = make([{ name: 'work-station' }])
  assert.equal(sources.length, 2)
  assert.equal(sources[0].route, routes[0].key)
  assert.equal(routes[0].alias, 'work-station')
  assert.equal(env.route, null)
  assert.equal(sources[1].route, null)
  assert.equal(make([{ name: 'work-station' }, { name: 'workstation' }]).sources[0].route, null)
})

test('rejects ambiguous or stale selections before starting a scanner', async () => {
  const inventory = async () => ({
    environments: [
      { id: 'expired-link', expired: true },
      { id: 'local-machine', local: true },
    ],
    routes: [
      { key: 'private', tail: false },
      { key: 'offline', tail: true, online: false },
    ],
  })
  for (const values of [
    { local: true, route: 'private' },
    { id: 'expired-link', route: 'private' },
    { id: 'local-machine', route: 'private' },
    { route: 'private' },
    { route: 'offline' },
    { route: 'user-supplied-host' },
  ])
    await assert.rejects(
      prepareDevice({ year: 2026, zone, ...values }, inventory),
      /Choose a linked device|offline|Unexpected device/,
    )
})

test('the companion pairs once with the initiating window, pinned origin and matching key', (t) => {
  const key = crypto.randomUUID()
  const origin = 'https://recap.example'
  const requests = [],
    connections = [],
    acks = []
  const opener = { postMessage: (data, target) => requests.push([data, target]) }
  const view = new EventTarget()
  Object.assign(view, { opener, top: view })
  globalThis.window = view
  globalThis.location = { hash: '#' + key, pathname: '/connect' }
  globalThis.history = { replaceState: () => (location.hash = '') }
  let stop
  t.after(() => {
    stop?.()
    delete globalThis.window
    delete globalThis.location
    delete globalThis.history
  })
  stop = receiveConnection(origin, (details) => connections.push(details), assert.fail)
  assert.deepEqual(requests, [[{ type: 'agent-wrapped:ready:1', key }, origin]])
  assert.equal(location.hash, '')
  const port = { postMessage: (m) => acks.push(m), close() {} }
  const data = { type: 'agent-wrapped:connect:1', key, zone, year: 2026 }
  function offer(fields) {
    view.dispatchEvent(
      Object.assign(new Event('message'), { origin, source: opener, data, ports: [port], ...fields }),
    )
  }
  offer({ origin: 'https://elsewhere.example' })
  offer({ source: {} })
  offer({ data: { ...data, key: crypto.randomUUID() } })
  offer({ data: { ...data, zone: 'Not a zone' } })
  offer({ ports: [] })
  assert.deepEqual(connections, [])
  offer({})
  offer({})
  assert.deepEqual(connections, [{ channel: port, origin, zone, year: 2026 }])
  assert.deepEqual(acks, [{ type: 'connected' }])
})
