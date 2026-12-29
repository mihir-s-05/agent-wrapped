// Launch the built site with a disposable home, never the developer's own logs.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from 'node:path'
import { mkdtemp, rm, writeFile, mkdir, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:net'
import { chromium, webkit, firefox } from 'playwright'
import { harnesses } from '../server/catalog.js'
import { checkAddAgent, checkFirstRun } from './agent-flow.mjs'

const root = await mkdtemp(join(tmpdir(), 'aw-browser-'))
const socket = createServer()
socket.listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
socket.close()
await once(socket, 'close')
const url = 'http://127.0.0.1:' + port
let browser, server
try {
  const log = join(root, '.claude', 'projects', 'sample')
  await mkdir(log, { recursive: true })
  const timezoneId = 'America/Phoenix'
  const year = Number(
    new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: timezoneId }).format(new Date()),
  )
  const events = [year + '-01-01T01:00:00Z', year + '-05-03T22:00:00Z', year + '-05-04T22:00:00Z']
  await writeFile(
    join(log, 'file.jsonl'),
    events
      .map((timestamp, i) =>
        JSON.stringify({
          type: 'assistant',
          sessionId: 's1',
          timestamp,
          message: {
            id: 'msg' + i,
            model: 'claude-opus-5',
            usage: { input_tokens: 12, output_tokens: 3, cache_read_input_tokens: 85 },
          },
        }),
      )
      .join('\n'),
  )
  const cursor = join(root, '.cursor', 'projects', 'demo', 'agent-transcripts')
  const copilot = join(root, '.copilot', 'session-state', 'id')
  await mkdir(cursor, { recursive: true })
  await mkdir(copilot, { recursive: true })
  await writeFile(
    join(cursor, 'dated.jsonl'),
    JSON.stringify({ role: 'assistant', model: 'composer-2.5', timestamp: events[1] }),
  )
  await writeFile(
    join(copilot, 'events.jsonl'),
    JSON.stringify({
      type: 'session.usage_record',
      id: 'gh1',
      timestamp: events[1],
      data: { usage: { model: 'glm-5', inputTokens: 50, cacheReadTokens: 20, outputTokens: 2 } },
    }),
  )
  const env = {
    SystemRoot: process.env.SystemRoot,
    APPDATA: join(root, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(root, 'AppData', 'Local'),
    PORT: String(port),
    HOME: root,
    USERPROFILE: root,
    PATH: root,
    AW_TAILSCALE_BIN: join(root, 'tailscale'),
    T3CODE_HOME: join(root, '.t3'),
    CLAUDE_CONFIG_DIR: '',
    CODEX_HOME: '',
    XDG_DATA_HOME: root,
    ProgramFiles: root,
  }
  const editor =
    process.platform === 'darwin'
      ? join(root, 'Library', 'Application Support')
      : process.platform === 'win32'
        ? env.APPDATA
        : join(root, '.config')
  const chats = join(editor, 'Code', 'User', 'workspaceStorage', 'test', 'chatSessions')
  await mkdir(chats, { recursive: true })
  for (const month of ['04', '09']) {
    await writeFile(
      join(chats, month + '.json'),
      JSON.stringify({
        sessionId: 'old-' + month,
        creationDate: Date.UTC(year - 2, Number(month) - 1, 9, 15),
        providerId: 'copilot',
        requests: [{ responseId: 'old-message-' + month }],
      }),
    )
  }
  const remote = join(root, 'offline')
  const subdir = join(remote, '.codex', 'sessions')
  await mkdir(subdir, { recursive: true })
  await writeFile(
    join(subdir, 'log.jsonl'),
    JSON.stringify({
      type: 'token_usage_record',
      timestamp: events[1],
      payload: {
        response_id: 'r2',
        usage: { input_tokens: 145, output_tokens: 5, total_tokens: 150, cached_input_tokens: 200 },
      },
    }),
  )
  await promisify(execFile)(process.execPath, [join(process.cwd(), 'server', 'scanner.mjs'), '--save'], {
    cwd: remote,
    env: { ...env, HOME: remote, USERPROFILE: remote, T3CODE_HOME: join(remote, '.t3') },
  })
  server = spawn(process.execPath, ['server/index.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  await once(server.stdout, 'data')
  assert.equal((await fetch(url + '/api/sources')).status, 403)
  assert.equal(
    (
      await fetch(url + '/api/sources', {
        method: 'POST',
        headers: {
          origin: 'https://outside.example',
          'x-agent-wrapped': '1',
          'content-type': 'application/json',
        },
        body: '{}',
      })
    ).status,
    403,
  )
  const engine = { chromium, webkit, firefox }[process.env.AW_BROWSER || 'chromium']
  browser = await engine.launch()
  for (const [width, height] of [
    [1366, 768],
    [390, 844],
  ]) {
    const context = await browser.newContext({
      timezoneId,
      viewport: { width, height },
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    const errors = []
    context.on('request', (r) => {
      if (!/^https?:/.test(r.url())) return
      const u = new URL(r.url())
      if (u.origin !== url) errors.push('Unexpected request outside loopback')
      if (r.method() === 'POST') {
        if (!['/api/read', '/api/sources', '/api/browse'].includes(u.pathname))
          errors.push('Unexpected API request')
        if (r.postData()?.includes('studio-example')) errors.push('Sent a manual entry to the server')
      }
    })
    page.on('pageerror', (err) => errors.push(err.message))
    let expectedBadPath = false
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      // The picker test deliberately submits one nonexistent folder.
      if (expectedBadPath && m.location().url.endsWith('/api/read') && /400/.test(m.text())) {
        expectedBadPath = false
        return
      }
      errors.push(m.text())
    })
    page.setDefaultTimeout(6000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    await page.goto(url, { waitUntil: 'networkidle' })
    assert.equal(await page.locator('audio,video').count(), 0)
    await button('Make the computer jump').click()
    await button('Play my recap').click()
    await button('Pause recap').click()
    await button('Resume recap').click()
    await button('Pause recap').click()
    await button('See the breakdown').click()
    await page.locator('.receipt').getByText('252', { exact: true }).waitFor()
    await page.keyboard.press('ArrowRight')
    await page.locator('.record-label img').waitFor()
    assert.equal(await page.locator('.agent-name').textContent(), 'Claude Code')
    await page.locator('.pick-list button').filter({ hasText: 'GitHub Copilot' }).click()
    assert.equal(await page.locator('.agent-name').innerText(), 'GitHub Copilot')
    await button('Explore agents').click()
    await button('Details for GitHub Copilot').click()
    await page.getByText('52 tokens', { exact: true }).waitFor()
    await page.locator('.back-list').click()
    await page.locator('.agent-tabs button').last().click()
    assert.equal(await page.locator('.agent-row').count(), Object.keys(harnesses).length)
    await page.waitForFunction(() =>
      [...document.querySelectorAll('dialog img')].every((img) => img.complete && img.naturalWidth > 0),
    )
    const search = page.getByLabel('Find an agent or model')
    await search.fill('GLM 5')
    await button('Details for GitHub Copilot').waitFor()
    await search.fill('composer')
    await button('Details for Cursor').click()
    await button('View Cursor recap').click()
    await page.locator('main.app[aria-busy="false"]').waitFor()
    await button('Play my recap').click()
    await button('Pause recap').click()
    await page.getByText(/didn’t include token counts/).waitFor()
    await button('Models').click()
    await page.locator('.model-list').getByText('Composer 2.5').waitFor()
    for (const label of ['Streak', 'Activity', 'Hours', 'Machines', 'Keepsake']) {
      await button(label).click()
      assert.equal(await page.getByText(/undefined|NaN|Infinity/).count(), 0)
    }
    await page.locator('.agent-button').click()
    await button('Back to all agents').click()
    await page.locator('main.app[aria-busy="false"]').waitFor()
    await button('Streak').click()
    assert.match(await page.locator('.chapter-copy h2').innerText(), /2 days/)
    await button('Next month').click()
    assert.equal(await page.locator('.month-bar h3').innerText(), 'June')
    await button('Activity').click()
    await page.getByText('Tokens by weekday').waitFor()
    await button('Hours').click()
    await button('Later hour').click()
    await button('Machines').click()
    await page.getByRole('button', { name: 'Sessions', exact: true }).click()
    await page.locator('.env-button').click()
    assert.equal(await page.locator('.source').count(), 1)
    await page.getByLabel('Hide device names in the recap').check()
    await page.locator('.host').getByText('Device 1', { exact: true }).waitFor({ state: 'attached' })
    await button('Import').click()
    await page.locator('a[download]').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.footnote button').last().click()
    await page.locator('.field select').last().selectOption('UTC')
    await button('Apply calendar').click()
    await page.locator('main.app[aria-busy="false"]').waitFor()
    await page.locator('.progress').getByLabel('Tokens').click()
    await button('See the breakdown').click()
    await page.locator('.receipt').getByText('352', { exact: true }).waitFor()
    await page.locator('.env-button').click()
    await button('Import').click()
    await page.getByLabel('Import scan').setInputFiles(join(remote, 'agent-wrapped.awr'))
    await button('Done · 2 selected').click()
    await page.locator('.receipt').getByText('502', { exact: true }).waitFor()
    await page.locator('.receipt').getByText('145', { exact: true }).waitFor()
    await page.locator('.env-button').click()
    await page.locator('.source').last().locator('input').uncheck()
    await button('Done · 1 selected').click()
    await page.locator('.receipt').getByText('352', { exact: true }).waitFor()
    await button('Keepsake').click()
    const [download] = await Promise.all([page.waitForEvent('download'), button('Save card').click()])
    assert.equal(download.suggestedFilename(), 'agent-wrapped-' + year + '.png')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    assert.equal(await button('Resume recap').count(), 0)
    await button('Replay').click()
    await button('Next chapter').click()
    await page.locator('.record-label img').waitFor()
    await page.locator('.agent-button').click()
    await button('Close').click()
    await button('Pause recap').click()
    await button('Keepsake').click()
    await button('Start over').click()
    await button('Play my recap').waitFor()
    // Starting while the first scan is in progress must wait for the results.
    let release
    const gate = new Promise((done) => (release = done))
    await page.route('**/api/sources', async (route) => {
      await gate
      await route.continue()
    })
    await page.evaluate(() => {
      localStorage.setItem('aw-route-test-machine', JSON.stringify({ route: 'old-ssh-host' }))
      localStorage.setItem('aw-zone', JSON.stringify('UTC'))
      localStorage.setItem('unrelated', 'leave me alone')
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await button('Play my recap').click()
    await button('Cancel wait').waitFor()
    assert.equal(await page.locator('.chapter-copy').count(), 0)
    release()
    await button('Pause recap').click()
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), ['unrelated'])
    await page.evaluate(() => localStorage.removeItem('unrelated'))
    assert.match(await page.locator('.footnote button').last().innerText(), /America\/Phoenix/)
    await page.locator('.env-button').click()
    assert.equal(await page.locator('.source').count(), 1)
    assert.equal(await page.getByLabel('Hide device names in the recap').isChecked(), false)
    await page.keyboard.press('Escape')
    await page.locator('.footnote button').last().click()
    await page
      .locator('.field select')
      .first()
      .selectOption(String(year - 2))
    await button('Apply calendar').click()
    await page.locator('main.app[aria-busy="false"]').waitFor()
    await page.getByText(/didn’t include token counts/).waitFor()
    await button('Models').click()
    await page.locator('.chapter-copy').getByText('Apr 9').waitFor()
    assert.equal(await page.locator('.archive-disk image').getAttribute('href'), '/marks/vscode.png')
    await button('Last day').click()
    assert.equal(await page.locator('.chapter-copy h2').innerText(), 'Sep 9')
    await button('First day').click()
    assert.equal(await page.locator('.chapter-copy h2').innerText(), 'Apr 9')
    assert.equal(await page.locator('audio,video').count(), 0)
    expectedBadPath = true
    await checkAddAgent(page, root, year)
    await assert.rejects(access(join(root, '.agent-wrapped')), { code: 'ENOENT' })
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0])
    assert.deepEqual(errors, [])
    console.log(
      'Passed',
      engine.name(),
      width + '×' + height,
      'timed recap, manual additions, catalog, calendar, privacy, import and export',
    )
    await context.close()
  }
  const ended = once(server, 'close')
  server.kill()
  await ended
  const empty = join(root, 'empty')
  await mkdir(empty)
  const isolated = {
    PORT: String(port),
    SystemRoot: process.env.SystemRoot,
    HOME: empty,
    USERPROFILE: empty,
    PATH: empty,
    AW_TAILSCALE_BIN: join(empty, 'tailscale'),
    APPDATA: empty,
    LOCALAPPDATA: empty,
    T3CODE_HOME: join(empty, '.t3'),
    ProgramFiles: empty,
  }
  server = spawn(process.execPath, ['server/index.js'], {
    env: isolated,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await once(server.stdout, 'data')
  await checkFirstRun(browser, url)
  console.log('Passed', engine.name(), 'first launch without any installed tools or logs')
} finally {
  await browser?.close()
  if (server && server.exitCode === null) {
    server.kill()
    await once(server, 'close')
  }
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
