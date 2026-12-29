// Two isolated origins, disposable native session logs and local stand-ins
// for the three CLIs. No real linked devices, account or SSH key required.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, writeFile, access } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

const remoteTesting = process.platform !== 'win32'
const action = (page, name) => page.getByRole('button', { name, exact: true })
async function reserve() {
  const tmp = createServer().listen(0, '127.0.0.1')
  await once(tmp, 'listening')
  const port = tmp.address().port
  tmp.close()
  await once(tmp, 'close')
  return port
}
async function fakeNetwork(dir, raw) {
  const bin = join(dir, 'bin')
  await mkdir(bin)
  const cli = (name, script) =>
    writeFile(join(bin, name), '#!' + process.execPath + '\n' + script, { mode: 0o700 })
  const home = join(dir, 'second-device')
  const sshLog = join(dir, 'ssh.log')
  const t3 = join(home, '.t3')
  const sessions = join(home, '.copilot', 'session-state', 'example')
  await mkdir(join(t3, 'userdata'), { recursive: true })
  await mkdir(sessions, { recursive: true })
  await writeFile(join(t3, 'userdata', 'environment-id'), 'private-environment-6789')
  await writeFile(join(sessions, 'events.jsonl'), await readFile(join(raw, 'events.jsonl')))
  await writeFile(join(t3, 'userdata', 'statev2.sqlite'), await readFile(join(raw, 'statev2.sqlite')))
  await mkdir(join(dir, '.ssh'))
  await writeFile(
    join(dir, '.ssh', 'config'),
    'Host studio-shell\n  HostName 100.64.0.9\nHost other-route\n  HostName 127.0.0.9\n',
  )
  const links = [
    { label: 'Studio', environmentId: 'private-environment-6789' },
    { label: 'Offline PC', environmentId: 'pc-expired', expiresAt: '2001-01-01T00:00:00Z' },
    { label: 'Restricted', environmentId: 'unrouted-id-123' },
  ]
  const peers = {
    Peer: {
      studio: { HostName: 'Studio', OS: 'linux', TailscaleIPs: ['100.64.0.9'], Online: true },
      offline: { HostName: 'Unavailable', OS: 'macOS', TailscaleIPs: ['100.64.0.14'], Online: false },
      spare: { HostName: 'Extra', OS: 'windows', TailscaleIPs: ['100.64.0.99'], Online: true },
    },
  }
  await cli(
    't3',
    'console.log(process.argv.includes("list")?JSON.stringify(' + JSON.stringify(links) + '):"Laptop")',
  )
  await cli('tailscale', 'console.log(JSON.stringify(' + JSON.stringify(peers) + '))')
  await cli(
    'ssh',
    [
      "const fs=require('node:fs')",
      'const args=process.argv.slice(2)',
      "const host=args[args.indexOf('--')+1]",
      'fs.appendFileSync(' + JSON.stringify(sshLog) + ", host+'\\n')",
      "if(!args.includes('StrictHostKeyChecking=yes') || !args.includes('BatchMode=yes') || !args.includes('ForwardAgent=no')) process.exit(1)",
      "if(host==='100.64.0.99') { console.error('Permission denied'); process.exit(1) }",
      'const input=fs.readFileSync(0)',
      "const result=require('node:child_process').spawnSync(process.execPath,['--no-warnings','--input-type=module','-'],{input,env:{...process.env,HOME:" +
        JSON.stringify(home) +
        ',T3CODE_HOME:' +
        JSON.stringify(t3) +
        '}})',
      'process.stderr.write(result.stderr); process.stdout.write(result.stdout);process.exitCode=result.status',
    ].join('\n'),
  )
  return { bin, sshLog }
}
export async function testCompanion(browser, { url, zone, year, root, raw }) {
  const engine = browser.browserType().name()
  const run = await mkdtemp(join(root, 'connection-'))
  const { bin, sshLog } = await fakeNetwork(run, raw)
  await cp(join(root, '.claude'), join(run, '.claude'), { recursive: true })
  const port = await reserve()
  const origin = 'http://127.0.0.1:' + port
  const site = new URL(url).origin
  const env = {
    PORT: String(port),
    HOME: run,
    USERPROFILE: run,
    APPDATA: run,
    LOCALAPPDATA: run,
    PATH: bin,
    T3CODE_HOME: join(run, '.t3'),
    AW_TAILSCALE_BIN: join(bin, 'tailscale'),
    SystemRoot: process.env.SystemRoot,
    ProgramFiles: run,
    ...(new URL(JSON.parse(await readFile('package.json', 'utf8')).homepage).origin === site
      ? {}
      : { AW_SITE_URL: url }),
  }
  // Run outside the checkout. A script that still imports project files fails.
  const bundle = await readFile(resolve('site/companion.mjs'))
  assert.doesNotMatch(bundle.toString(), /\/Users\/|\/home\/[^/]+\/Documents\//)
  await writeFile(join(run, 'companion.mjs'), bundle)
  const server = spawn(process.execPath, ['companion.mjs'], {
    cwd: run,
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const context = await browser.newContext({
    viewport: { width: 1200, height: 825 },
    timezoneId: zone,
    reducedMotion: 'reduce',
  })
  const errors = [],
    scanned = [],
    requests = []
  context.on('page', (p) => {
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(9500)
  })
  const page = await context.newPage()
  let popup
  const shot = async (p, id) => {
    if (process.env.AW_TEST_SHOTS && !p.isClosed())
      await p.screenshot({
        path: join(process.env.AW_TEST_SHOTS, engine + '-device-' + id + '.png'),
        fullPage: true,
      })
  }
  const assertFits = async (p) => {
    const overflow = await p.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('dialog, .device-choice, .setup')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.tagName),
    )
    assert.deepEqual(overflow, [])
  }
  context.on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol !== 'data:' && u.protocol !== 'blob:')
      requests.push([r.method(), u.origin, u.pathname])
    if (u.origin === origin && u.pathname === '/api/device') scanned.push(r.postDataJSON())
  })
  const setup = async () => {
    await action(page, 'Find my agents').click()
    await page.locator('.setup-port summary').click()
    await page.getByLabel('Local port').fill(String(port))
    await page.locator('.setup-port summary').click()
  }
  async function open() {
    const opened = page.waitForEvent('popup')
    await action(page, 'Open companion').click()
    popup = await opened
    await action(popup, 'Scan this computer').waitFor()
    assert.equal(new URL(popup.url()).origin, origin)
    assert.equal(new URL(popup.url()).hash, '')
    await action(page, 'Return to companion').waitFor()
  }
  async function accept() {
    const closed = popup.waitForEvent('close')
    await action(popup, 'Send to recap').click()
    await closed
  }
  try {
    await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw Error('Companion failed to start')
      }),
    ])
    const cross = await fetch(origin + '/api/device', {
      method: 'POST',
      headers: { origin: site, 'content-type': 'application/json', 'x-agent-wrapped': '1' },
      body: '{}',
    })
    assert.equal(cross.status, 403)
    assert.equal(cross.headers.get('Access-Control-Allow-Origin'), null)
    const rootRequest = await fetch(origin + '/', { redirect: 'manual' })
    assert.equal(rootRequest.headers.get('location'), '/connect')
    const disabled = await fetch(origin + '/api/read', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', 'x-agent-wrapped': '1' },
      body: '{}',
    })
    assert.equal(disabled.status, 404)
    const view = await fetch(origin + '/connect')
    assert.ok(view.ok)
    assert.equal(view.headers.get('X-Frame-Options'), 'DENY')
    const orphan = await context.newPage()
    await orphan.goto(origin + '/connect')
    await orphan.getByRole('alert').waitFor()
    assert.equal(await orphan.getByRole('checkbox').count(), 0)
    await orphan.close()
    await page.goto(url, { waitUntil: 'networkidle' })
    await action(page, 'Make my recap').click()
    await action(page, 'Find my agents').waitFor()
    await shot(page, 'start')
    await assertFits(page)
    await setup()
    await page.locator('.setup .calendar-row').click()
    await page.locator('select').last().selectOption('UTC')
    await action(page, 'Apply calendar').click()
    await page.locator('.setup .calendar-row').filter({ hasText: 'UTC' }).click()
    await page.locator('select').last().selectOption(zone)
    await action(page, 'Apply calendar').click()
    await action(page, 'Open companion').waitFor()
    await shot(page, 'setup')
    await assertFits(page)
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Download companion.mjs' }).click(),
    ])
    assert.ok((await readFile(await file.path())).equals(bundle), 'Unexpected companion download')
    await open()
    await shot(popup, 'select')
    await assertFits(popup)
    assert.equal(scanned.length, 0)
    assert.equal(requests.filter(([, o, p]) => o === origin && p === '/api/devices').length, 0)
    // First scan stays local until reviewed. Decline it and verify the tab.
    const response = popup.waitForResponse(origin + '/api/device')
    await action(popup, 'Scan this computer').click()
    const body = await (await response).json()
    assert.equal(body.sessions, 2, body.error)
    const payload = gunzipSync(Buffer.from(body.raw, 'base64')).toString()
    assert.doesNotMatch(
      payload,
      /example\.jsonl|never show|private-environment|\.claude\/|studio-shell|locationStatus/,
    )
    assert.equal(JSON.parse(payload).id, null)
    await action(popup, 'Send to recap').waitFor()
    await shot(popup, 'review')
    await assertFits(popup)
    assert.equal(await page.locator('.source').count(), 0)
    await action(popup, 'Cancel').click()
    await page.getByRole('alert').waitFor()
    assert.equal(await page.locator('.source').count(), 0)
    await open()
    if (remoteTesting) {
      await action(popup, 'Find linked devices').click()
      await popup.getByText('Studio', { exact: true }).waitFor()
      const box = (name) => popup.getByRole('checkbox', { name })
      assert.ok(await box(/Offline PC/).isDisabled())
      assert.ok(await box(/Unavailable/).isDisabled())
      assert.ok(await box(/Restricted/).isDisabled())
      assert.ok(!(await box(/Studio/).isChecked()))
      await assert.rejects(access(sshLog))
      await action(popup, 'Select all linked').click()
      assert.ok(await box(/Studio/).isChecked())
      assert.ok(!(await box(/Extra/).isChecked()))
      await box(/Extra/).check()
      const wrongHost = popup.locator('.device-choice').filter({ hasText: 'Restricted' })
      await wrongHost.locator('summary').click()
      await wrongHost
        .getByRole('combobox', { name: 'SSH host for Restricted' })
        .selectOption({ label: 'other-route' })
      await wrongHost.locator('summary').click()
      await shot(popup, 'devices')
      await assertFits(popup)
      await action(popup, 'Scan 4 devices').click()
      await action(popup, 'Send to recap').waitFor()
      await popup.getByText(/SSH needs an authorized key/).waitFor()
      await popup.getByText(/does not match this T3 environment/).waitFor()
      await popup.getByText(/GitHub Copilot/).waitFor()
      await shot(popup, 'mixed')
      await assertFits(popup)
      const log = await readFile(sshLog, 'utf8')
      assert.deepEqual(log.trim().split('\n').sort(), ['100.64.0.99', 'other-route', 'studio-shell'])
      assert.equal(scanned.length, 5)
      assert.ok(scanned.every((s) => s.year === year && s.zone === zone && s.allYears === false))
    } else await action(popup, 'Scan this computer').click()
    await accept()
    await action(
      page,
      remoteTesting ? 'Play my recap · 4 sessions' : 'Play my recap · 2 sessions',
    ).waitFor()
    await shot(page, 'received')
    await assertFits(page)
    assert.doesNotMatch(
      await page.locator('body').innerText(),
      /Studio|studio-shell|private-environment|Restricted|100\.64\./,
    )
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0])
    // An independently selected copy of an existing log must not double count.
    await page
      .locator('input[aria-label="Session files"]')
      .setInputFiles([join(raw, 'claude.jsonl'), join(raw, 'rollout-test.jsonl.zst')])
    await action(
      page,
      remoteTesting ? 'Play my recap · 5 sessions' : 'Play my recap · 3 sessions',
    ).waitFor()
    await page.setViewportSize({ width: 375, height: 780 })
    await shot(page, 'phone')
    await assertFits(page)
    await setup()
    await shot(page, 'phone-setup')
    await assertFits(page)
    await open()
    await popup.setViewportSize({ width: 340, height: 720 })
    await popup.getByRole('checkbox', { name: 'Include other calendar years' }).check()
    await shot(popup, 'phone-select')
    await assertFits(popup)
    await action(popup, 'Scan this computer').click()
    await action(popup, 'Change selection').click()
    await action(popup, 'Scan this computer').click()
    assert.equal(scanned.at(-1).allYears, true)
    await accept()
    await action(page, 'Play my recap · 3 sessions').waitFor()
    assert.equal(await page.getByText(/Remote device/).count(), 0)
    await assert.rejects(access(join(run, '.agent-wrapped', 'sessions')))
    assert.deepEqual(errors, [])
    assert.ok(
      requests.every(
        ([method, o, p]) =>
          (o === site && method === 'GET' && !p.includes('/api/')) ||
          (o === origin && (method === 'GET' || p.startsWith('/api/'))),
      ),
    )
    console.log(
      'Passed',
      engine,
      'companion download, origin checks, review, cancel, session merge, rescan' +
        (remoteTesting ? ', T3 and Tailscale' : ''),
    )
  } catch (error) {
    console.error(errors, requests.slice(-8))
    for (const p of [page, popup]) {
      if (!p || p.isClosed()) continue
      console.error(
        (
          await p
            .locator('body')
            .innerText({ timeout: 1500 })
            .catch(() => '')
        ).slice(-970),
      )
      await shot(p, p === page ? 'failure' : 'popup-failure').catch(() => {})
    }
    throw error
  } finally {
    await context.close()
    if (server.exitCode === null && server.signalCode === null) {
      server.kill()
      await once(server, 'close')
    }
  }
}
