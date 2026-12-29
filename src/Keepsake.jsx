import React, { useState, useRef } from 'react'
import { Download, RotateCcw } from 'lucide-react'
import { Runner, ink, blue, paper, lime, Burst } from './Mascot.jsx'
import { hosted } from './preferences.js'
import { compact, integer, modelLabel, providerName } from './data.js'
import font from '@fontsource-variable/inter/files/inter-latin-standard-normal.woff2?url'

async function saveCard(svg, year) {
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
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, 1440, 1800)
    ctx.drawImage(img, 0, 0)
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(png)
    link.download = 'agent-wrapped-' + year + '.png'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 20000)
  } finally {
    URL.revokeObjectURL(url)
  }
}
export function Keepsake({ data, s, replay }) {
  const ref = useRef(null)
  const [status, setStatus] = useState('')
  const headline = s.total || s.sessions
  const model =
    s.models.find((m) => m.name !== 'unknown' && m.value)?.name ||
    (!s.total && s.agents[0].models.size === 1 && [...s.agents[0].models][0])
  const labels = [
    [data.focus ? 'Agent' : 'Top agent', providerName(s.agents[0].name)],
    [s.total ? 'Top model' : 'Model', model ? modelLabel(model) : 'Unreported'],
    s.total ? ['Sessions', integer(s.sessions)] : ['Recorded tokens', 'Unavailable'],
    ['Active days', integer(s.days.size)],
    ['Longest streak', s.streak + ' ' + (s.streak === 1 ? 'day' : 'days')],
  ]
  const year = data.year
  const download = async () => {
    setStatus('Saving…')
    try {
      await saveCard(ref.current, year)
      setStatus('Saved')
    } catch {
      setStatus('Couldn’t save. Try again.')
    }
    setTimeout(() => setStatus(''), 2500)
  }
  return (
    <>
      <div className="chapter-copy">
        <h2>
          That’s
          <br />
          your <em>{year}.</em>
        </h2>
        <p>
          {data.demo
            ? 'This demo uses sample sessions.'
            : hosted
              ? 'Your card leaves out file names.'
              : 'Your card leaves out machine names.'}
        </p>
        <div className="end-actions">
          <button className="primary" onClick={download} disabled={data.loading || status === 'Saving…'}>
            <Download />
            {status || 'Save card'}
          </button>
          <button className="again" onClick={replay}>
            <RotateCcw />
            Replay
          </button>
        </div>
      </div>
      <div className="visual">
        <div className="keepsake">
          <svg
            viewBox="0 0 480 600"
            ref={ref}
            xmlns="http://www.w3.org/2000/svg"
            fontFamily="Inter, Arial, sans-serif"
            fill={ink}
            role="img"
            aria-label={year + ' recap card'}
          >
            <rect width="480" height="600" fill={paper} />
            <path d="M0 0H480V67H0Z" fill={blue} />
            <path d="M27 25L61 16L58 29L23 38ZM30 38L57 31L55 44L26 51Z" fill={paper} />
            <text x="72" y="43" fontWeight="840" fontSize="27" letterSpacing="-.36" fill={paper}>
              Agent Wrapped
            </text>
            <text
              x="451"
              y="43"
              fontWeight="840"
              fontSize="27"
              letterSpacing="-.4"
              textAnchor="end"
              fill={paper}
            >
              {year}
            </text>
            <g transform="translate(21 185)">
              <text
                fontWeight="910"
                fontSize={compact(headline).length > 6 ? 54 : 65}
                letterSpacing="-1.6"
              >
                {compact(headline)}
              </text>
              <text y="57" fontWeight="900" fontSize="63" letterSpacing="-1.6">
                {s.total ? 'tokens' : s.sessions === 1 ? 'session' : 'sessions'}
              </text>
            </g>
            <g transform="translate(390 132) rotate(-12)">
              <Burst radius={57} points={13} fill={lime} strokeWidth={2.5} />
            </g>
            <g transform="translate(242 91) scale(.329)">
              <Runner />
            </g>
            {labels.map(([name, v], i) => (
              <g key={name} transform={`translate(25 ${310 + i * 49})`}>
                <path d="M0 0H430" stroke={ink} strokeWidth="1.5" />
                <text y="32" fontWeight="600" fontSize="20" letterSpacing="-.6">
                  {name}
                </text>
                <text
                  x="430"
                  y="32"
                  textAnchor="end"
                  fontWeight="810"
                  fontSize={Math.min(23, 475 / v.length)}
                  letterSpacing="-.6"
                >
                  {v}
                </text>
              </g>
            ))}
            <path d="M0 558H480" stroke={ink} strokeWidth="2" />
            <text x="25" y="585" fontWeight="580" fontSize="13">
              {data.demo ? 'Unofficial recap · Demo' : 'Unofficial recap'}
            </text>
            <text x="455" y="585" textAnchor="end" fontWeight="580" fontSize="13">
              {data.zone.replaceAll('_', ' ')}
            </text>
          </svg>
        </div>
      </div>
    </>
  )
}
