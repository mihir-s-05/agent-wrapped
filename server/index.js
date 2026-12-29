import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { asset, standalone, website } from './assets.js'
import { allowedOrigin, deviceList, prepareDevice } from './companion.js'
import { extname } from 'node:path'
import { knownProvider } from './catalog.js'
import { discover, validId } from './discovery.js'
import { recap } from './calendar.js'
import {
  cached,
  collect,
  safeError,
  info,
  importSnapshot,
  forgetLocation,
  LocationError,
} from './collect.js'
import { browse } from './locations.mjs'

const port = Number(process.env.PORT || 4317)
const dev = !standalone && process.argv.includes('--dev')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}
const vite = dev
  ? await (
      await import('vite')
    ).createServer({ server: { middlewareMode: true, hmr: false }, appType: 'spa' })
  : null
let inventory,
  expires = 0
function inventoryFor(refresh = false) {
  if (!inventory || refresh || expires < Date.now()) {
    inventory = discover()
    expires = Date.now() + 60000
  }
  return inventory
}
function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}
async function api(req, res) {
  if (
    req.method !== 'POST' ||
    req.headers['x-agent-wrapped'] !== '1' ||
    req.headers['content-type'] !== 'application/json'
  )
    return json(res, {}, 403)
  if (standalone && !['/api/companion', '/api/device', '/api/devices'].includes(req.url))
    return json(res, {}, 404)
  if (req.url === '/api/import') {
    let raw = ''
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 128 * 1024 * 1024) return json(res, { error: 'File exceeds 128 MB.' }, 413)
    }
    try {
      return json(res, await importSnapshot(raw.trim()))
    } catch {
      return json(res, { error: 'Choose an .awr file made by this version of the scanner.' }, 400)
    }
  }
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 12000) return json(res, {}, 413)
  }
  const params = JSON.parse(body)
  if (req.url === '/api/companion') return json(res, { origin: allowedOrigin() })
  if (req.url === '/api/devices') return json(res, deviceList(await inventoryFor(true)))
  if (req.url === '/api/device') {
    try {
      return json(res, await prepareDevice(params, inventoryFor))
    } catch (err) {
      return json(res, { error: err.message }, 400)
    }
  }
  const { year, zone, ids, id, route: key, os, refresh, focus, add, path, locationKey } = params
  if (req.url === '/api/browse') {
    try {
      return json(res, await browse(path))
    } catch {
      return json(res, { error: 'Can’t open that folder here. Paste its full path instead.' }, 400)
    }
  }
  if (req.url === '/api/forget') {
    try {
      return json(res, await forgetLocation(id, locationKey))
    } catch (error) {
      return json(
        res,
        { error: error instanceof LocationError ? error.message : 'Couldn’t remove that location.' },
        400,
      )
    }
  }
  if (req.url === '/api/recap') {
    if (!Array.isArray(ids) || ids.length > 100 || !ids.every((id) => typeof id === 'string'))
      return json(res, {}, 400)
    const snaps = await Promise.all([...new Set(ids)].map(cached))
    if (snaps.includes(null))
      return json(res, { error: 'A scan expired. Refresh your environments.' }, 400)
    if (focus != null && (typeof focus !== 'string' || !knownProvider(focus))) return json(res, {}, 400)
    const result = recap(snaps, year, zone, focus)
    return json(res, result)
  }
  const listing = req.url === '/api/sources'
  const { environments, routes, tailscale, links } = await inventoryFor(listing && refresh)
  if (listing) {
    const sources = await Promise.all(
      environments.map(async (e) => ({ ...e, info: info(await cached(e.id)) })),
    )
    return json(res, {
      sources,
      routes: routes.map(({ match, name, ...rest }) => ({ ...rest, alias: name })),
      tailscale,
      links,
    })
  }
  if (req.url !== '/api/read') return json(res, {}, 404)
  let env = environments.find((e) => e.id === id)
  const target = routes.find((r) => r.key === key)
  if (id != null && !validId(id)) return json(res, { error: 'Select an available environment.' }, 400)
  if (!env && id && target && (await cached(id))?.via === key) env = { id }
  if ((id && !env) || (!env?.local && !target) || (env?.local && key) || env?.expired)
    return json(res, { error: 'Select an available environment.' }, 400)
  const route = target && { ...target, os: ['windows', 'linux', 'darwin'].includes(os) ? os : target.os }
  try {
    const report = await collect({ env, route, add })
    return json(res, report)
  } catch (err) {
    if (err instanceof LocationError) return json(res, { error: err.message }, 400)
    return json(res, { error: safeError(err, !!route) }, 502)
  }
}
const server = createServer(async (req, res) => {
  try {
    const host = req.headers.host
    const crossSite =
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    if (
      !['127.0.0.1:' + port, 'localhost:' + port].includes(host) ||
      (crossSite && req.url.startsWith('/api/'))
    ) {
      return json(res, {}, 403)
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (req.url.startsWith('/api/')) return await api(req, res)
    if (req.url === '/scanner.mjs') {
      res.setHeader('Content-Disposition', 'attachment; filename="scanner.mjs"')
      res.setHeader('Content-Type', 'application/octet-stream')
      return res.end(await asset('scanner.mjs'))
    }
    res.setHeader('X-Frame-Options', 'DENY')
    if (vite) return vite.middlewares(req, res)
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    )
    const path = new URL(req.url, 'http://' + host).pathname
    if (standalone && (path === '/' || path === '/index.html')) {
      res.writeHead(302, { Location: '/connect', 'Cache-Control': 'no-store' })
      return res.end()
    }
    const file = path === '/' || path === '/connect' ? 'index.html' : path.slice(1)
    if (!/^(?:(?:assets|marks)\/)?[\w.-]+$/.test(file) || !mime[extname(file)]) return json(res, {}, 404)
    if (file === 'index.html') res.setHeader('Cache-Control', 'no-store')
    const content = await asset(file)
    res.writeHead(200, { 'Content-Type': mime[extname(file)], 'Content-Length': content.length })
    res.end(content)
  } catch (error) {
    if (!res.headersSent)
      json(res, { error: 'Couldn’t open that resource.' }, error.code === 'ENOENT' ? 404 : 400)
    else res.end()
  }
})
const address = 'http://127.0.0.1:' + port
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE')
    console.error(
      'Port ' +
        port +
        ' is busy. If Agent Wrapped is already running, open ' +
        address +
        '. Otherwise set PORT to another number.',
    )
  else console.error(err.message)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => {
  console.log('Agent Wrapped   ' + address)
  if (standalone) {
    console.log(
      'Return to ' +
        (process.env.AW_SITE_URL || website) +
        ' and click Open companion. Press Ctrl+C to stop.',
    )
    return
  }
  if (!process.argv.includes('--open')) return
  const [command, ...args] =
    process.platform === 'win32'
      ? ['rundll32.exe', 'url.dll,FileProtocolHandler', address]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', address]
  const child = spawn(command, args, { stdio: 'ignore', detached: true })
  child.on('error', () => console.log('Open ' + address + ' in a browser.'))
  child.unref()
})
