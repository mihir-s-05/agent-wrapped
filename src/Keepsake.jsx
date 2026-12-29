import React, { useState, useRef } from 'react'
import { Copy, Download, Moon, RotateCcw, Sun } from 'lucide-react'
import { RecapCard } from './RecapCard.jsx'
import { Dialog } from './Controls.jsx'
import { hosted } from './preferences.js'
import font from '@fontsource-variable/inter/files/inter-latin-standard-normal.woff2?url'

async function cardPng(svg) {
  await document.fonts.ready
  const copy = svg.cloneNode(true)
  const fontFile = await (await fetch(font)).blob()
  const typeface = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(fontFile)
  })
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = `@font-face{font-family:Inter;font-weight:100 900;src:url(${typeface}) format('woff2')}`
  copy.prepend(style)
  copy.setAttribute('width', '1440')
  copy.setAttribute('height', '1800')
  const data = new XMLSerializer().serializeToString(copy)
  const url = URL.createObjectURL(new Blob([data], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 1440
    canvas.height = 1800
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!png) throw Error('Could not create PNG')
    return png
  } finally {
    URL.revokeObjectURL(url)
  }
}
export function Keepsake({ data, s, replay }) {
  const ref = useRef(null)
  const [status, setStatus] = useState('')
  const [dark, setDark] = useState(false)
  const [preview, setPreview] = useState(false)
  const [pending, setPending] = useState(false)
  const canCopy =
    !!navigator.clipboard?.write &&
    typeof ClipboardItem !== 'undefined' &&
    (ClipboardItem.supports?.('image/png') ?? true)
  const year = data.year
  const exportCard = async (copy) => {
    if (pending) return
    setPending(true)
    setStatus(copy ? 'Copying…' : 'Saving…')
    try {
      if (copy) {
        // Safari needs the write call in the original click handler.
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': cardPng(ref.current) })])
      } else {
        const png = await cardPng(ref.current)
        const link = document.createElement('a')
        link.href = URL.createObjectURL(png)
        link.download = 'agent-wrapped-' + year + '.png'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 20000)
      }
      setStatus(copy ? 'Image copied' : 'Card saved')
    } catch {
      setStatus(copy ? 'Can’t copy here. Try Save card.' : 'Couldn’t save. Try again.')
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <div className="chapter-copy">
        <h2>
          That’s <br />
          your <em>{year}.</em>
        </h2>
        <p>
          {data.demo
            ? 'This demo uses sample sessions.'
            : hosted
              ? 'Your card leaves out file names.'
              : 'Your card leaves out machine names.'}
        </p>
        <div className="mode-toggle" role="group" aria-label="Card style">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              disabled={pending}
              aria-pressed={dark === value}
              onClick={() => {
                setDark(value)
                setStatus('')
              }}
            >
              {value ? <Moon /> : <Sun />}
              {value ? 'Dark' : 'Light'}
            </button>
          ))}
        </div>
        <div className="end-actions">
          <button
            className="primary"
            onClick={() => exportCard(false)}
            disabled={data.loading || pending}
          >
            <Download />
            Save card
          </button>
          {canCopy && (
            <button
              className="again"
              onClick={() => exportCard(true)}
              disabled={data.loading || pending}
            >
              <Copy />
              Copy image
            </button>
          )}
          <button className="again" onClick={replay}>
            <RotateCcw />
            Replay
          </button>
          <div className="card-status" role="status">
            {status}
          </div>
        </div>
      </div>
      <div className="visual">
        <button className="keepsake" aria-label="Enlarge recap card" onClick={() => setPreview(true)}>
          <RecapCard cardRef={ref} data={data} s={s} dark={dark} />
        </button>
      </div>
      {preview && (
        <Dialog title="Your card" className="card-preview" onClose={() => setPreview(false)}>
          <RecapCard data={data} s={s} dark={dark} />
        </Dialog>
      )}
    </>
  )
}
