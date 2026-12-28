// Render the README artwork offline with the same mascot and font as the app.
import { readFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium } from 'playwright'
import { runnerImport } from 'vite'

const {
  module: { Banner, width, height },
} = await runnerImport('./scripts/banner.jsx')
const font = await readFile(
  new URL(import.meta.resolve('@fontsource-variable/inter/files/inter-latin-standard-normal.woff2')),
  'base64',
)
const icon = async (path) =>
  'data:image/svg+xml;base64,' + (await readFile(new URL(path, import.meta.url), 'base64'))
const marks = {
  claude: await icon('../public/marks/claude.svg'),
  chatgpt: await icon('./assets/openai-blossom.svg'),
}
const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1.5,
    offline: true,
  })
  await page.setContent(`<!doctype html><style>
    @font-face {font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,${font}) format('woff2')}
    body {margin:0}
    svg {display:block}
  </style>${renderToStaticMarkup(createElement(Banner, marks))}`)
  await page.evaluate(async () => {
    const fonts = await document.fonts.load('900 149px Inter')
    if (!fonts.length) throw Error('Missing banner font')
  })
  await page.screenshot({ path: 'docs/banner.png' })
} finally {
  await browser.close()
}
