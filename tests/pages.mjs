// Exercise the production Pages artifact under a project path. After loading
// it, cut the network before opening any of the disposable session fixtures.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { zstdCompressSync } from 'node:zlib'
import { chromium, webkit, firefox } from 'playwright'
import { testCompanion } from './companion.mjs'

const root = await mkdtemp(join(tmpdir(), 'aw-pages-'))
const mounted = '/some-project/'
const types = {
  '.html': 'text/html',
  '.mjs': 'application/javascript',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
}
const requests = []
const assets = (await readdir('site/assets')).map((name) => 'assets/' + name)
const server = createServer(async (req, res) => {
  requests.push([req.method, req.url])
  const name = req.url.slice(mounted.length) || 'index.html'
  if (
    !req.url.startsWith(mounted) ||
    !['index.html', 'mark.svg', 'companion.mjs', ...assets].includes(name)
  ) {
    res.writeHead(404).end()
    return
  }
  res.setHeader('content-type', types[extname(name)])
  res.end(await readFile(join('site', name)))
})
const zone = 'America/Phoenix'
const year = Number(
  new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: zone }).format(new Date()),
)
const stamp = year + '-05-12T23:12:00Z'
const raw = join(root, 'logs')
const lines = (...events) => events.map((r) => JSON.stringify(r)).join('\n')
const claude = (id, timestamp = stamp) => ({
  timestamp,
  type: 'assistant',
  sessionId: id,
  message: {
    id,
    model: 'claude-opus-4-6',
    content: 'never show this prompt',
    usage: { input_tokens: 10, cache_read_input_tokens: 89, output_tokens: 1 },
  },
})
async function fixtures() {
  await mkdir(raw)
  await writeFile(
    join(raw, 'claude.jsonl'),
    lines(claude('one'), claude('two', year + '-01-01T01:00:00Z')),
  )
  await writeFile(
    join(raw, 'rollout-test.jsonl.zst'),
    zstdCompressSync(
      Buffer.from(
        lines(
          { type: 'session_meta', timestamp: stamp, payload: { id: 'sx' } },
          { type: 'turn_context', timestamp: stamp, payload: { model: 'gpt-5.3-codex' } },
          {
            type: 'event_msg',
            timestamp: stamp,
            payload: { type: 'task_complete', turn_id: 'a', duration_ms: 60000 },
          },
          {
            type: 'token_usage_record',
            timestamp: stamp,
            payload: { usage: { input_tokens: 23, output_tokens: 4, cached_input_tokens: 8 } },
          },
        ),
      ),
    ),
  )
  await writeFile(
    join(raw, 'events.jsonl'),
    lines({
      type: 'session.usage_record',
      timestamp: stamp,
      id: 'gh1',
      data: { usage: { model: 'glm-5', inputTokens: 50, outputTokens: 2 } },
    }),
  )
  await writeFile(join(raw, 'credentials.json'), JSON.stringify(claude('ignore')))
  const db = new DatabaseSync(join(raw, 'statev2.sqlite'))
  db.exec(
    'CREATE TABLE orchestration_v2_projection_provider_threads(provider_thread_id,driver,provider_instance_id,payload_json);CREATE TABLE orchestration_v2_projection_provider_turns(provider_turn_id,provider_thread_id,started_at,completed_at,status,payload_json)',
  )
  db.prepare('INSERT INTO orchestration_v2_projection_provider_threads VALUES(?,?,?,?)').run(
    'p',
    'acpRegistry',
    'acpRegistry_glm_agent',
    JSON.stringify({ nativeThreadRef: { nativeId: 'session' } }),
  )
  db.prepare('INSERT INTO orchestration_v2_projection_provider_turns VALUES(?,?,?,?,?,?)').run(
    't',
    'p',
    new Date(Date.parse(stamp) - 90000).toISOString(),
    stamp,
    'completed',
    JSON.stringify({
      tokenUsage: { inputTokens: 100000 },
      turnTokenUsage: {
        inputTokens: 69,
        cachedInputTokens: 10,
        outputTokens: 7,
        usageStatus: 'complete',
      },
      model: 'glm-5',
    }),
  )
  db.exec(`
    CREATE TABLE orchestration_v2_projection_runs (run_id, provider, payload_json);
    CREATE TABLE orchestration_v2_projection_subagents (subagent_id, run_id, completed_at, status, payload_json);
    INSERT INTO orchestration_v2_projection_runs VALUES ('run','glm','{"modelSelection":{"model":"glm-5"}}');
    INSERT INTO orchestration_v2_projection_subagents VALUES ('child','run','${stamp}','completed','{"model":"gpt-5","result":"never show this prompt"}');
  `)
  db.close()
  const home = join(root, '.claude', 'projects', 'example')
  await mkdir(home, { recursive: true })
  // Reuse one request from the browser files to check cross-reader deduplication.
  await writeFile(join(home, 'example.jsonl'), lines(claude('one'), claude('three')))
  const env = {
    SystemRoot: process.env.SystemRoot,
    HOME: root,
    USERPROFILE: root,
    APPDATA: join(root, 'roaming'),
    LOCALAPPDATA: join(root, 'local'),
    T3CODE_HOME: join(root, '.t3'),
  }
  await promisify(execFile)(process.execPath, [resolve('site/scanner.mjs'), '--save'], {
    cwd: root,
    env,
  })
}
async function test(browser, url, width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    timezoneId: zone,
    reducedMotion: 'reduce',
  })
  const engine = browser.browserType().name()
  const errors = []
  const fetched = []
  page.setDefaultTimeout(6000)
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 400))
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.context().on('request', (r) => {
    if (!r.url().startsWith('data:') && !r.url().startsWith('blob:'))
      fetched.push(r.method() + ' ' + r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const input = (label) => page.locator('input[aria-label="' + label + '"]')
  const shot = async (name) => {
    if (process.env.AW_TEST_SHOTS)
      await page.screenshot({
        path: join(process.env.AW_TEST_SHOTS, engine + '-' + width + '-' + name + '.png'),
      })
    const sizes = await page
      .locator('dialog[open],html')
      .evaluateAll((nodes) => nodes.map((el) => [el.clientWidth, el.scrollWidth]))
    for (const [visible, full] of sizes)
      assert.ok(full <= visible + 1, name + ' overflows by ' + (full - visible))
  }
  try {
    await page.goto(url, { waitUntil: 'networkidle' })
    assert.equal(await page.title(), 'Agent Wrapped')
    assert.equal(await page.locator('vite-error-overlay').count(), 0)
    await button('Make my recap').waitFor()
    await shot('cover')
    assert.deepEqual(errors, [])
    for (const req of fetched) assert.ok(req.startsWith('GET ' + url), req)
    const initial = fetched.length
    await page.context().setOffline(true)
    await button('Play demo').click()
    await button('Pause recap').click()
    await button('Concurrency').click()
    const before = await page.locator('.lane-detail').innerText()
    await button('Next session').click()
    assert.notEqual(await page.locator('.lane-detail').innerText(), before)
    await page.locator('.lanes button').last().click()
    assert.equal(await page.locator('.lanes button').last().getAttribute('aria-pressed'), 'true')
    const zoom = page.locator('.zoom-time')
    const original = await zoom.getAttribute('aria-label')
    await zoom.click()
    assert.notEqual(await zoom.getAttribute('aria-label'), original)
    await zoom.click()
    await page.getByLabel('Choose session', { exact: true }).selectOption({ index: 9 })
    assert.match(await page.locator('.lane-detail').innerText(), /^10 /)
    await page.getByLabel('Choose session', { exact: true }).selectOption({ index: 0 })
    await shot('concurrency')
    await button('Agent-hours').click()
    await button('Full year').click()
    await page
      .locator('.chapter-copy')
      .getByText(/overlaps counted once/)
      .waitFor()
    await page.getByLabel('Days by agent time').selectOption({ index: 6 })
    assert.equal(await page.locator('.timesheet button').nth(1).getAttribute('aria-pressed'), 'true')
    await shot('time')
    await button('Handoffs').click()
    const pair = await page.locator('.chapter-copy p').innerText()
    await button('Next model pair').click()
    assert.notEqual(await page.locator('.chapter-copy p').innerText(), pair)
    await page.getByLabel('Choose model pair', { exact: true }).selectOption({ index: 0 })
    assert.equal(await page.locator('.chapter-copy p').innerText(), pair)
    const target = page.getByRole('button', { name: /^Tasks to / }).nth(1)
    await target.click()
    assert.equal(await target.getAttribute('aria-pressed'), 'true')
    const topPair = page.getByRole('button', { name: /^Tasks to / }).first()
    await topPair.focus()
    await page.keyboard.press('Space')
    assert.equal(await page.locator('.chapter-copy p').innerText(), pair)
    assert.equal(await button('Resume recap').count(), 1)
    await shot('handoffs')
    await button('Personality').click()
    const badge = await page.locator('.chapter-copy h2').innerText()
    await button('Replay badge animation').click()
    await shot('personality')
    await button('Keepsake').click()
    assert.equal(await page.locator('.counter').innerText(), '13 / 13')
    const card = page.locator('.keepsake')
    for (const field of [
      ...badge.split('\n'),
      'Peak overlap',
      'Handoffs',
      'Agent time',
      'Monthly tokens',
    ])
      assert.ok((await card.textContent()).includes(field), field)
    await button('Dark').click()
    await button('Enlarge recap card').click()
    await page.getByRole('dialog').waitFor()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Escape')
    assert.equal(await button('Dark').getAttribute('aria-pressed'), 'true')
    await shot('dark')
    const [demoPNG] = await Promise.all([page.waitForEvent('download'), button('Save card').click()])
    const png = await readFile(await demoPNG.path())
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1440, 1800])
    // Never touch the tester's system clipboard.
    if (await button('Copy image').count()) {
      await page.evaluate(() => {
        Object.defineProperty(navigator.clipboard, 'write', {
          value: async ([item]) => {
            const blob = await item.getType('image/png')
            if (blob.type !== 'image/png' || blob.size < 20000) throw Error('Bad PNG')
          },
        })
      })
      await button('Copy image').click()
      await page.getByText('Image copied', { exact: true }).waitFor()
    }
    await button('Exit demo').click()
    await button('Make my recap').click()
    await shot('picker')
    await input('Session files').setInputFiles({
      name: 'bad.awr',
      mimeType: 'text/plain',
      buffer: Buffer.from('broken'),
    })
    await page
      .getByRole('alert')
      .getByText(/complete .awr/i)
      .waitFor()
    await input('Session folder').setInputFiles(raw)
    await button('Play my recap · 4 sessions').waitFor()
    await shot('selected')
    await input('Session files').setInputFiles(join(root, 'agent-wrapped.awr'))
    await button('Play my recap · 5 sessions').waitFor()
    await page.locator('.source input').last().uncheck()
    await button('Play my recap · 4 sessions').waitFor()
    await page.locator('.source input').last().check()
    await button('Play my recap · 5 sessions').click()
    await button('Pause recap').click()
    await button('See the breakdown').click()
    await page.locator('.receipt').getByText('355', { exact: true }).waitFor()
    await page.locator('.footnote button').last().click()
    await page.locator('.field select').last().selectOption('UTC')
    await button('Apply calendar').click()
    await page.locator('.receipt').getByText('455', { exact: true }).waitFor()
    await button('Concurrency').click()
    assert.equal(await page.locator('.lanes button').count(), 2)
    await button('Handoffs').click()
    assert.match(await page.locator('.chapter-copy p').innerText(), /GLM-5 sent 1 task to GPT-5/)
    await button('Agent-hours').click()
    assert.match(await page.locator('.chapter-copy p').innerText(), /2m 30s/)
    await button('Keepsake').click()
    const [download] = await Promise.all([page.waitForEvent('download'), button('Save card').click()])
    assert.equal(download.suggestedFilename(), 'agent-wrapped-' + year + '.png')
    assert.ok((await readFile(await download.path())).length > 20000)
    assert.doesNotMatch(
      await page.locator('body').innerText(),
      /never show this prompt|NaN|undefined|Infinity/,
    )
    await button('Files').click()
    await button('Clear all').click()
    await button('Add agent').click()
    await page.getByLabel('Agent', { exact: true }).selectOption('other')
    await page.getByLabel('Agent name').fill('Studio Bot')
    await button('Enter by hand').click()
    await page.getByLabel('Session start').fill(year + '-04-23T09:34')
    await page.getByLabel('Tokens (optional)').fill('12340')
    await button('Add session').click()
    await button('View Studio Bot recap').waitFor()
    await button('Close').click()
    await button('Files').click()
    await button('Add agent').click()
    await page.getByLabel('Agent', { exact: true }).selectOption('pi')
    await page.getByLabel('File format').selectOption('records')
    await input('Session files').setInputFiles({
      name: 'usage.json',
      mimeType: 'application/json',
      buffer: Buffer.from(lines([{ timestamp: stamp, sessionId: 'new', totalTokens: 92 }])),
    })
    await button('Scan and add').click()
    await button('View Pi recap').waitFor()
    await button('Close').click()
    await button('Play my recap').click()
    for (const name of ['Agent-hours', 'Handoffs', 'Concurrency'])
      assert.equal(await button(name).count(), 0)
    await button('See the breakdown').click()
    await page.locator('.receipt').getByText('12,432', { exact: true }).last().waitFor()
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0])
    assert.equal(await page.locator('audio,video').count(), 0)
    assert.deepEqual(fetched.slice(initial), [])
    assert.deepEqual(errors, [])
    await page.context().setOffline(false)
    await page.reload({ waitUntil: 'networkidle' })
    await button('Play demo').waitFor()
    assert.equal(await page.locator('.mark-stack').count(), 0)
    console.log(
      'Passed',
      engine,
      width + '×' + height,
      'offline recap, native files, SQLite, .awr, timezone, manual entry, agent work, badge and PNG',
    )
  } catch (e) {
    console.error(errors, fetched.slice(-9), (await page.locator('body').innerText()).slice(-840))
    await shot('failure')
    throw e
  } finally {
    await page.context().close()
  }
}
try {
  await fixtures()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = process.env.AW_PAGES_URL || 'http://127.0.0.1:' + server.address().port + mounted
  for (const id of (process.env.AW_BROWSER || 'chromium').split(',')) {
    const browser = await { chromium, webkit, firefox }[id].launch()
    try {
      await testCompanion(browser, { url, zone, year, root, raw })
      for (const [w, h] of [
        [1366, 768],
        [390, 844],
      ])
        await test(browser, url, w, h)
    } finally {
      await browser.close()
    }
  }
  for (const [method, path] of requests) {
    assert.equal(method, 'GET')
    assert.ok(path.startsWith(mounted) && !path.includes('?') && !path.includes('/api/'), path)
  }
} finally {
  server.close()
  await rm(root, { force: true, recursive: true })
}
