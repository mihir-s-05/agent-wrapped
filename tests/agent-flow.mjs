import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, writeFile, readFile } from 'node:fs/promises'

export async function checkAddAgent(page, root, year) {
  const width = page.viewportSize().width
  const shot = async (label) => {
    const size = await page.locator('dialog').evaluate((d) => [d.clientWidth, d.scrollWidth])
    assert.ok(size[1] <= size[0] + 1, label + ' dialog overflow ' + size)
    if (process.env.AW_TEST_SHOTS) {
      await page
        .locator('dialog img')
        .evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())))
      await page.screenshot({ path: join(process.env.AW_TEST_SHOTS, width + '-' + label + '.png') })
    }
  }
  const temp = join(root, 'Session backups')
  await mkdir(temp, { recursive: true })
  const path = join(temp, 'pi.jsonl')
  const entry = JSON.stringify({
    id: 'extra',
    type: 'message',
    timestamp: year + '-05-10T12:00:00Z',
    message: { role: 'assistant', model: 'workshop-2', usage: { input: 78, output: 39 } },
  })
  await writeFile(path, entry)
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const field = (name) => page.getByLabel(name, { exact: true })
  const update = async (click) => {
    await click()
    await page.locator('main.app[aria-busy="false"]').waitFor()
  }
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.agent-button').click()
  await shot('agents')
  await page.locator('.agent-tabs button').last().click()
  await btn('Details for Pi').click()
  await shot('missing')
  await btn('Add sessions').click()
  assert.equal(await field('Agent').inputValue(), 'pi')
  await field('Session file or folder').fill('~/missing')
  await btn('Scan and add').click()
  assert.match(await page.getByRole('alert').innerText(), /open this location/)
  await shot('bad-path')
  await btn('Browse').click()
  await btn('Session backups').click()
  await btn('pi.jsonl').waitFor()
  await shot('folder')
  await btn('Use this folder').click()
  assert.equal(await field('Session file or folder').inputValue(), '~/Session backups')
  await shot('ready')
  await update(() => btn('Scan and add').click())
  await btn('View Pi recap').waitFor()
  await shot('saved')
  await update(() => btn('View Pi recap').click())
  await btn('Play my recap').click()
  await btn('See the breakdown').click()
  await page.locator('.receipt').getByText('117', { exact: true }).waitFor()
  await page.locator('.agent-button').click()
  await update(() => btn('Back to all agents').click())
  await page.locator('.agent-button').click()
  await btn('Details for Pi').click()
  await btn('Remove location ~/Session backups').click()
  await update(() => btn('Remove').click())
  assert.equal(await readFile(path, 'utf8'), entry)
  await page.locator('.back-list').click()
  await field('Find an agent or model').fill('Studio Bot')
  await btn('Add “Studio Bot”').click()
  await btn('Enter by hand').click()
  await field('Session start').fill(year + '-04-23T09:34')
  await field('Model (optional)').fill('studio-example')
  await field('Tokens (optional)').fill('12340')
  await shot('by-hand')
  await update(() => btn('Add session').click())
  await btn('View Studio Bot recap').waitFor()
  await shot('new-agent')
  const other = await page.context().newPage()
  try {
    await other.goto(page.url(), { waitUntil: 'networkidle' })
    await other.locator('main.app[aria-busy="false"]').waitFor()
    await other.locator('.agent-button').click()
    assert.equal(await other.getByRole('button', { name: 'Details for Studio Bot' }).count(), 0)
  } finally {
    await other.close()
  }
  await update(() => btn('View Studio Bot recap').click())
  await btn('Play my recap').click()
  await btn('See the breakdown').click()
  await page.locator('.receipt').getByText('No input/output split').waitFor()
  await page.keyboard.press('ArrowRight')
  await page.locator('.record-label img').waitFor()
  assert.equal(await page.locator('.agent-name').innerText(), 'Studio Bot')
  await page.locator('.agent-button').click()
  await update(() => btn('Back to all agents').click())
  await page.locator('.agent-button').click()
  await btn('Details for Studio Bot').click()
  await page.getByRole('button', { name: /Remove manual session/ }).click()
  await update(() => btn('Remove').click())
  await btn('Close').click()
  await page.locator('.agent-button').click()
  await btn('Add agent').click()
  await field('Agent').selectOption('other')
  await page.getByPlaceholder('Name for your recap').fill('Tiny Code')
  await writeFile(
    join(temp, 'prior.json'),
    JSON.stringify([{ timestamp: year - 1 + '-08-10T23:50Z', sessionId: 'old', totalTokens: 123 }]),
  )
  await btn('Browse').click()
  await btn('Session backups').click()
  await btn('prior.json').click()
  await update(() => btn('Scan and add').click())
  await btn('Show ' + (year - 1)).waitFor()
  await shot('prior')
  await update(() => btn('Show ' + (year - 1)).click())
  await btn('View Tiny Code recap').waitFor()
  await btn('Remove location ~/Session backups/prior.json').click()
  await update(() => btn('Remove').click())
  await btn('Close').click()
}

export async function checkFirstRun(browser, url) {
  const zone = 'Asia/Kathmandu'
  const year = Number(
    new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: zone }).format(new Date()),
  )
  const page = await browser.newPage({
    timezoneId: zone,
    viewport: { width: 360, height: 720 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(7000)
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const name = 'StudioWorkbenchOffline'
  try {
    await page.goto(url, { waitUntil: 'networkidle' })
    await btn('Add an agent').click()
    await page.getByLabel('Agent', { exact: true }).selectOption('other')
    await page.getByPlaceholder('Name for your recap').fill(name)
    await btn('Enter by hand').click()
    await page.getByLabel('Session start').fill(year + '-01-01T00:01')
    await btn('Add session').click()
    await btn('View ' + name + ' recap').click()
    await btn('Play my recap').click()
    await page.getByText(/One active day/).waitFor()
    await page.locator('nav').getByRole('button', { name: 'Agents', exact: true }).click()
    await page.locator('.agent-name').waitFor()
    assert.equal(await page.locator('.agent-name').innerText(), name)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360)
    if (process.env.AW_TEST_SHOTS)
      await page.screenshot({ path: join(process.env.AW_TEST_SHOTS, 'first-manual.png') })
    await btn('Keepsake').click()
    await page.getByText('Unavailable', { exact: true }).waitFor()
    await page.locator('.agent-button').click()
    await btn('Details for ' + name).click()
    await page.getByRole('button', { name: /Remove manual session/ }).click()
    await btn('Remove').click()
    await page.getByText('Manual session removed.').waitFor()
    await btn('Add sessions').click()
    assert.equal(await page.getByLabel('Agent', { exact: true }).inputValue(), 'custom:' + name)
    await btn('Close').click()
    await btn('Add an agent').waitFor()
    async function temporaryEntry() {
      await btn('Add an agent').click()
      await page.getByLabel('Agent', { exact: true }).selectOption('other')
      await page.getByPlaceholder('Name for your recap').fill('One tab')
      await btn('Enter by hand').click()
      await page.getByLabel('Session start').fill(year + '-04-05T01:30')
      await btn('Add session').click()
      await btn('View One tab recap').waitFor()
      await btn('Close').click()
    }
    await temporaryEntry()
    await page.locator('.env-button').click()
    await btn('Clear recap').click()
    await btn('Keep recap').click()
    await page.getByText(/1 manual/).waitFor()
    await btn('Clear recap').click()
    if (process.env.AW_TEST_SHOTS)
      await page.screenshot({ path: join(process.env.AW_TEST_SHOTS, 'clear-recap.png') })
    await btn('Clear now').click()
    await page.getByText(/Recap cleared/).waitFor()
    assert.equal(await page.locator('.source').count(), 0)
    await btn('Refresh all').click()
    await page.locator('main.app[aria-busy="false"]').waitFor()
    await btn('Done · 1 selected').click()
    await btn('Add an agent').waitFor()
    await temporaryEntry()
    await page.reload({ waitUntil: 'networkidle' })
    await btn('Add an agent').waitFor()
    await temporaryEntry()
    await page.goto('about:blank')
    await page.goBack({ waitUntil: 'commit' })
    await btn('Add an agent').waitFor()
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0])
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
