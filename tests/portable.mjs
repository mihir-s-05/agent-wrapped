// Keep the smoke test dependency-free so it can run on a clean computer.
export async function checkPortable(files) {
  const { spawn, execFile } = await import('node:child_process')
  const { once } = await import('node:events')
  const { promisify } = await import('node:util')
  const { join, dirname } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const { mkdtemp, rm, mkdir, writeFile, readFile } = await import('node:fs/promises')
  const { createServer } = await import('node:net')
  const assert = (await import('node:assert/strict')).default
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-test-'))
  const folder = join(dir, 'Agent Wrapped')
  let server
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
    const post = async (route, body = {}) => {
      const res = await fetch(hostname + '/api/' + route, {
        method: 'POST',
        headers: { 'x-agent-wrapped': '1', 'content-type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      })
      const data = await res.json()
      assert.equal(res.status, 200, data.error)
      return data
    }
    const page = await (await fetch(hostname)).text()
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
    assert.equal(listing.sources.find((s) => s.local).info, null)
    const { id } = listing.sources.find((source) => source.local)
    const info = await post('read', { id })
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
    assert.equal(withAgent.locations.length, 1)
    assert.equal(withAgent.locations[0].files, 1)
    const forAgent = { ...req, focus: add.provider }
    const result = await post('recap', forAgent)
    assert.doesNotMatch(JSON.stringify(result), /never in reports|My sessions|example\.jsonl/)
    assert.equal(result.focused[0].sessions, 1)
    assert.equal(result.focused[0].rows[0].tokens, 238)
    assert.equal(result.focused[0].rows[0].unclassifiedTokens, 112)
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
    const closed = once(server, 'close')
    server.kill()
    await closed
    await startServer()
    const restored = (await post('sources')).sources.find((s) => s.local).info
    assert.equal(restored.locations[0].key, byHand.locations[0].key)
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
    return [
      process.platform,
      process.version,
      'passed',
      'scan, cache, time zones, import, manual files, custom agents, deduplication and removal',
    ].join(' ')
  } finally {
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
