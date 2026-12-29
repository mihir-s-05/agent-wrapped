// Keep the smoke test dependency-free so it can run on a clean computer.
export async function checkPortable(files) {
  const { spawn, execFile } = await import('node:child_process')
  const { Worker } = await import('node:worker_threads')
  const { pathToFileURL } = await import('node:url')
  const { once } = await import('node:events')
  const { promisify } = await import('node:util')
  const { join, dirname } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const { mkdtemp, rm, mkdir, writeFile, readFile, access, readdir } = await import('node:fs/promises')
  const { createServer } = await import('node:net')
  const assert = (await import('node:assert/strict')).default
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-test-'))
  const folder = join(dir, 'Agent Wrapped')
  let server, tab
  try {
    for (const [name, bytes] of files) {
      assert.match(name, /^Agent Wrapped\/[a-zA-Z0-9@_. /-]+$/)
      assert.ok(!name.includes('..'))
      const path = join(dir, name)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, Buffer.from(bytes, 'base64'))
    }
    const listen = createServer()
    listen.listen(0, '127.0.0.1')
    await once(listen, 'listening')
    const port = listen.address().port
    listen.close()
    await once(listen, 'close')
    const hostname = 'http://127.0.0.1:' + port
    const env = {
      HOME: dir,
      USERPROFILE: dir,
      APPDATA: dir,
      LOCALAPPDATA: dir,
      T3CODE_HOME: join(dir, '.t3'),
      PATH: dir,
      AW_TAILSCALE_BIN: join(dir, 'tailscale'),
      PORT: String(port),
      SystemRoot: process.env.SystemRoot,
      ProgramFiles: dir,
    }
    const local = join(dir, '.copilot', 'session-state', 'test')
    await mkdir(local, { recursive: true })
    const event = {
      type: 'session.usage_record',
      id: 'example',
      timestamp: '2026-01-01T06:59:59Z',
      data: { usage: { inputTokens: 214, cacheReadTokens: 200, outputTokens: 19, model: 'glm-5' } },
    }
    await writeFile(join(local, 'events.jsonl'), JSON.stringify(event))
    const opts = { env, cwd: folder, windowsHide: true }
    // Exercise the ZIP's actual browser worker in an isolated thread. A new
    // thread represents a different tab, even when the server stays up.
    const assets = join(folder, 'dist', 'assets')
    const worker = (await readdir(assets)).find((name) => /^localWorker-[-\w]+\.js$/.test(name))
    assert.ok(worker, 'Missing local recap worker in the portable app')
    const shim = join(dir, 'browser.mjs')
    await writeFile(
      shim,
      [
        "import { parentPort, workerData } from 'node:worker_threads'",
        'const http = globalThis.fetch',
        'globalThis.fetch = (path,init) => http(new URL(path,workerData.host),init)',
        'globalThis.self = {postMessage(data){parentPort.postMessage(data)}}',
        'await import(workerData.url)',
        "parentPort.on('message',data=>self.onmessage({data}))",
      ].join('\n'),
    )
    const newTab = () =>
      new Worker(shim, { workerData: { host: hostname, url: pathToFileURL(join(assets, worker)).href } })
    async function startServer() {
      server = spawn(process.execPath, ['server/index.js'], {
        ...opts,
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      const stopped = once(server, 'exit').then(() => {
        throw Error('The packaged server exited during startup.')
      })
      await Promise.race([once(server.stdout, 'data'), stopped])
    }
    await startServer()
    const updates = []
    const post = async (route, body = {}) => {
      if (['read', 'import', 'recap', 'forget'].includes(route)) {
        const params = route === 'import' ? { file: new Blob([body]) } : body
        updates.length = 0
        tab.postMessage({ id: 1, action: route === 'recap' ? 'report' : route, params })
        for (;;) {
          const [packet] = await once(tab, 'message')
          if (packet.error) throw Error(packet.error)
          if (!packet.progress) return packet.result
          updates.push(packet.progress)
        }
      }
      const res = await fetch(hostname + '/api/' + route, {
        method: 'POST',
        headers: { 'x-agent-wrapped': '1', 'content-type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      })
      assert.equal(res.headers.get('cache-control'), 'no-store')
      const data = await res.json()
      assert.equal(res.status, 200, data.error)
      return data
    }
    tab = newTab()
    const initial = await fetch(hostname)
    assert.equal(initial.headers.get('cache-control'), 'no-store')
    const page = await initial.text()
    assert.ok(page.includes('Agent Wrapped'))
    for (const href of page.matchAll(/(?:src|href)="(\/[^"]+)"/g))
      assert.ok((await fetch(hostname + href[1])).ok)
    // Test the extracted release, including links that also appear in the repository.
    for (const [name] of files) {
      assert.doesNotMatch(name, /\/(?:node_modules|exports|\.git|\.agent-wrapped)\//i)
      assert.doesNotMatch(
        name,
        /\.(?:mp3|wav|m4a|mp4|ogg|webm|awr|db|vscdb|sqlite3?|gz|zst|jsonl|log)$/i,
      )
      if (!name.endsWith('.md')) continue
      const doc = await readFile(join(dir, name), 'utf8')
      for (const [, link] of doc.matchAll(/\]\(([^)]+)\)/g)) {
        if (/^https?:|^#/.test(link)) continue
        const [target] = link.split('#')
        await readFile(join(dir, dirname(name), target))
      }
    }
    const pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'))
    assert.equal((await post('companion')).origin, new URL(pkg.homepage).origin)
    assert.equal(await (await fetch(hostname + '/connect')).text(), page)
    const device = await post('device', { local: true, year: 2026, zone: 'UTC' })
    assert.equal(device.sessions, 1)
    assert.deepEqual(device.agents, ['copilot'])
    const listing = await post('sources')
    assert.equal(listing.sources.find((s) => s.local).info, undefined)
    const { id } = listing.sources.find((source) => source.local)
    const info = await post('read', { id })
    // A bad SSH selection must never fall back to reading the local machine.
    await assert.rejects(post('read', { id, route: 'unknown' }), /available environment/)
    for (const path of ['recap', 'forget', 'import']) {
      const response = await fetch(hostname + '/api/' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-agent-wrapped': '1' },
        body: JSON.stringify({ ids: [id] }),
      })
      assert.equal(response.status, 404)
    }
    assert.equal((await post('sources')).sources[0].info, undefined)
    await assert.rejects(access(join(dir, '.agent-wrapped')), { code: 'ENOENT' })
    assert.equal(info.unreadable, 0)
    assert.equal(info.providers.copilot, 1)
    await assert.rejects(
      post('read', {
        id,
        add: { mode: 'native', provider: 'copilot', path: '~/.copilot/session-state' },
      }),
      /already includes/,
    )
    await assert.rejects(
      post('read', { id, add: { mode: 'native', provider: 'copilot', path: '~' } }),
      /inside that location/,
    )
    await assert.rejects(post('browse', { path: '~/..' }), /open that folder/)
    const again = await post('read', { id })
    assert.equal(again.files, info.files)
    const req = { ids: [id], year: 2025, zone: 'America/Phoenix', focus: 'copilot' }
    const prior = await post('recap', req)
    assert.equal(prior.focused[0].rows[0].tokens, 233)
    assert.equal(prior.focused[0].rows[0].day, '2025-12-31')
    const thisYear = await post('recap', { ...req, year: 2026 })
    assert.equal(thisYear.reports[0].sessions, 0)
    const utc = await post('recap', { ...req, year: 2026, zone: 'UTC' })
    assert.equal(utc.reports[0].rows[0].day, '2026-01-01')
    const nativeLog = join(local, 'events.jsonl')
    await writeFile(nativeLog, '')
    await post('read', { id })
    assert.equal((await post('recap', req)).reports[0].sessions, 0)
    await writeFile(nativeLog, JSON.stringify(event))
    await post('read', { id })
    assert.equal((await post('recap', req)).reports[0].sessions, 1)
    const scanner = await (await fetch(hostname + '/scanner.mjs')).text()
    await writeFile(join(folder, 'standalone.mjs'), scanner)
    await promisify(execFile)(process.execPath, ['standalone.mjs', '--save'], opts)
    const item = await post('import', await readFile(join(folder, 'agent-wrapped.awr'), 'utf8'))
    const combined = await post('recap', { ...req, ids: [id, item.id] })
    assert.equal(
      combined.reports.reduce((sum, r) => sum + r.sessions, 0),
      1,
    )
    assert.equal(
      combined.reports.flatMap((r) => r.rows).reduce((sum, r) => sum + r.tokens, 0),
      233,
    )
    const archive = join(dir, 'My sessions')
    await mkdir(archive)
    const doc = join(archive, 'example.jsonl')
    const item1 = {
      sessionId: 'external',
      timestamp: event.timestamp,
      requestId: 'a',
      startedAt: '2026-01-01T06:59:47Z',
      completedAt: event.timestamp,
      parentModel: 'planner',
      inputTokens: 91,
      outputTokens: 35,
      model: 'example',
      text: 'never in reports',
    }
    const item2 = {
      ...item1,
      requestId: 'b',
      inputTokens: undefined,
      outputTokens: undefined,
      totalTokens: 112,
    }
    await writeFile(doc, [item1, item2, item2].map((r) => JSON.stringify(r)).join('\n'))
    const picker = await post('browse', { path: '~/My sessions' })
    assert.deepEqual(picker.items, [{ name: 'example.jsonl', folder: false }])
    const add = { provider: 'custom:Workshop', path: '~/My sessions', mode: 'records' }
    const withAgent = await post('read', { id, add })
    assert.deepEqual(updates[0], { done: 0, total: 2 })
    assert.deepEqual(updates.at(-1), { done: 2, total: 2 })
    assert.equal(withAgent.locations.length, 1)
    assert.equal(withAgent.locations[0].files, 1)
    await assert.rejects(post('read', { id, route: 'different-host' }), /switching SSH hosts/)
    const forAgent = { ...req, focus: add.provider }
    const result = await post('recap', forAgent)
    assert.doesNotMatch(JSON.stringify(result), /never in reports|My sessions|example\.jsonl/)
    assert.equal(result.focused[0].sessions, 1)
    assert.equal(result.focused[0].rows[0].tokens, 238)
    assert.equal(result.focused[0].rows[0].unclassifiedTokens, 112)
    assert.equal(result.focusedWork.time.totalMs, 12000)
    assert.equal(result.focusedWork.time.peak.count, 1)
    assert.equal(result.focusedWork.handoffs.total, 2)
    await assert.rejects(post('read', { id, add: { ...add, path: doc } }), /already includes/)
    await assert.rejects(post('read', { id, add: { ...add, path: '~/missing' } }), /open this location/)
    const fresh = await post('read', { id })
    assert.equal(fresh.locations[0].files, 1)
    assert.equal((await post('recap', forAgent)).focused[0].sessions, 1)
    await post('forget', { id, locationKey: withAgent.locations[0].key })
    assert.equal((await post('recap', forAgent)).focused[0].sessions, 0)
    assert.ok((await readFile(doc, 'utf8')).includes('never in reports'))
    const fromPath = await post('read', { id, add: { provider: 'copilot', path: doc, mode: 'records' } })
    assert.equal(fromPath.locations[0].files, 1)
    assert.equal((await post('recap', req)).reports[0].sessions, 2)
    await post('forget', { id, locationKey: fromPath.locations[0].key })
    await writeFile(doc, JSON.stringify({ ...event, id: 'native-extra' }))
    const native = await post('read', { id, add: { provider: 'copilot', path: doc, mode: 'native' } })
    assert.equal((await post('recap', req)).reports[0].sessions, 2)
    await post('forget', { id, locationKey: native.locations[0].key })
    assert.equal((await post('recap', req)).reports[0].sessions, 1)
    const entry = {
      provider: add.provider,
      mode: 'entry',
      time: Date.parse(event.timestamp),
      model: 'manual-model',
      tokens: 184,
    }
    const byHand = await post('read', { id, add: entry })
    assert.equal(byHand.files, info.files)
    assert.equal(byHand.locations.length, 1)
    assert.equal(byHand.locations[0].mode, 'entry')
    await assert.rejects(post('read', { id, add: entry }), /already added/)
    // Manual sessions stay available for a fresh read in this tab only.
    await post('read', { id })
    const manual = await post('recap', forAgent)
    assert.equal(manual.focused[0].sessions, 1)
    assert.equal(manual.focused[0].rows[0].tokens, 184)
    assert.equal(manual.focused[0].rows[0].unclassifiedTokens, 184)
    const noCount = await post('read', {
      id,
      add: { ...entry, time: entry.time - 3600000, tokens: null },
    })
    assert.equal((await post('recap', forAgent)).focused[0].sessions, 2)
    for (const l of noCount.locations) await post('forget', { id, locationKey: l.key })
    assert.equal((await post('recap', forAgent)).focused[0].sessions, 0)
    await post('read', { id, add: entry })
    await tab.terminate()
    tab = newTab()
    await assert.rejects(post('recap', req), /Scan your devices again/)
    const clean = await post('read', { id })
    assert.deepEqual(clean.locations, [])
    assert.equal((await post('recap', forAgent)).focused[0].sessions, 0)
    await assert.rejects(access(join(dir, '.agent-wrapped')), { code: 'ENOENT' })
    // A valid cache from an earlier release must be ignored and left alone.
    const { createHash } = await import('node:crypto')
    const { gzipSync } = await import('node:zlib')
    const legacy = join(dir, '.agent-wrapped', 'sessions')
    await mkdir(legacy, { recursive: true })
    const filename =
      createHash('sha256')
        .update('5/' + id)
        .digest('hex')
        .slice(0, 24) + '.gz'
    const fixture = gzipSync(
      JSON.stringify({
        format: 5,
        id,
        files: [],
        unchanged: [],
        activity: null,
        locations: [{ ...entry, key: 'a'.repeat(24) }],
        readAt: new Date().toISOString(),
        unreadable: 0,
        legacy: 0,
      }),
    )
    await writeFile(join(legacy, filename), fixture)
    const closed = once(server, 'close')
    server.kill()
    await closed
    await startServer()
    assert.equal((await post('sources')).sources[0].info, undefined)
    const last = await post('read', { id })
    assert.deepEqual(last.locations, [])
    assert.equal(last.providers.copilot, 1)
    assert.deepEqual(await readdir(legacy), [filename])
    assert.deepEqual(await readFile(join(legacy, filename)), fixture)
    return [
      process.platform,
      process.version,
      'passed',
      'stateless scans, tab isolation, time zones, import, custom agents, timing, handoffs, deduplication and removal',
    ].join(' ')
  } finally {
    await tab?.terminate()
    if (server && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'close')
      server.kill()
      await closed
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 4 })
  }
}
export async function portableFiles() {
  const { unzipSync } = await import('fflate')
  const { readFile } = await import('node:fs/promises')
  const zipped = await readFile('release/Agent-Wrapped.zip')
  return Object.entries(unzipSync(zipped)).map(([name, bytes]) => [
    name,
    Buffer.from(bytes).toString('base64'),
  ])
}
if (
  process.argv[1] &&
  (await import('node:url')).pathToFileURL(process.argv[1]).href === import.meta.url
) {
  console.log(await checkPortable(await portableFiles()))
}
