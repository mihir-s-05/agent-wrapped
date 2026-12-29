import React, { useState, useEffect, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  LoaderCircle,
  ShieldCheck,
} from 'lucide-react'
import { logoPath } from '../data.js'
import { openCompanion } from '../companion/channel.js'
import { Dialog, CalendarSettings } from '../Controls.jsx'

export function ScanButton({ open, busy, compact }) {
  return (
    <button
      type="button"
      className={'scan-agents' + (compact ? ' compact' : '')}
      aria-label="Find my agents"
      aria-describedby={compact ? undefined : 'scan-details'}
      onClick={open}
      disabled={busy}
    >
      <span className="scan-label">
        Find my agents <ArrowRight size={21} />
      </span>
      {!compact && (
        <span className="scan-copy" id="scan-details">
          Scan this computer, or use{' '}
          <b>
            <img alt="" src={logoPath('acp')} /> T3 Code
          </b>{' '}
          to find all your linked devices.
        </span>
      )}
      <span className="scan-marks" aria-hidden="true">
        {['claude', 'cursor', 'copilot'].map((name) => (
          <span key={name}>
            <img src={logoPath(name)} alt="" />
          </span>
        ))}
      </span>
    </button>
  )
}
const command = 'node companion.mjs'
export function Connect({ data, back, onClose }) {
  const [error, setError] = useState('')
  const [calendar, setCalendar] = useState(false)
  const [copied, setCopied] = useState(false)
  const [port, setPort] = useState('4317')
  const [stage, setStage] = useState('')
  const current = useRef(null)
  const replacing = data.sources.some((s) => s.id.startsWith('device-'))
  useEffect(() => () => current.current?.cancel(), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
    } catch {
      setError('Select the command and copy it to your terminal.')
    }
  }
  function failed(message) {
    setError(message)
    setStage('')
    current.current = null
  }
  function connect() {
    if (current.current) return current.current.focus()
    setError('')
    try {
      current.current = openCompanion({
        port: Number(port),
        year: data.year,
        zone: data.zone,
        onConnected: () => setStage('select'),
        onError: failed,
        async onScans(scans, scope) {
          setStage('reading')
          await data.receiveScans(scans, scope)
          current.current = null
          data.setFocus(null)
          back()
        },
      })
      setStage('waiting')
    } catch (err) {
      failed(err.message)
    }
  }
  if (calendar) return <CalendarSettings data={data} onClose={() => setCalendar(false)} />
  return (
    <Dialog className="files-dialog" title="Find my agents" onClose={onClose}>
      <div className="setup">
        <p>
          The companion finds local sessions from Claude Code, Codex, Copilot, Cursor and other supported
          agents. No account needed.
        </p>
        <p className="t3-tip">
          <img src={logoPath('acp')} alt="" />
          <span>
            <b>Use T3 Code?</b> Find all your linked devices and choose which to scan over SSH. Tailscale
            works too.
          </span>
        </p>
        <button className="calendar-row" disabled={!!stage} onClick={() => setCalendar(true)}>
          {data.year} · {data.zone.replaceAll('_', ' ')}
          <ArrowRight size={16} />
        </button>
        {stage === 'select' || stage === 'reading' ? (
          <>
            <p className="setup-status" role="status">
              {stage === 'reading'
                ? 'Adding your sessions…'
                : 'Choose your devices in the companion window. Review the results there, then click Send to recap.'}
            </p>
          </>
        ) : (
          <>
            <ol>
              <li>
                <a className="text-btn" href="./companion.mjs" download="companion.mjs">
                  <Download size={17} /> Download companion.mjs
                </a>
                <span>
                  For macOS, Windows and Linux with{' '}
                  <a href="https://nodejs.org/en/download" target="_blank" rel="noreferrer">
                    Node.js
                  </a>{' '}
                  22.16 or newer.
                </span>
              </li>
              <li>
                Run this in a terminal from the download folder.
                <button
                  className="command-copy"
                  onClick={copy}
                  aria-label={copied ? 'Copied' : 'Copy command'}
                >
                  <code>{command}</code>
                  {copied ? <Check size={17} /> : <Copy size={17} />}
                </button>
              </li>
            </ol>
            <p className="setup-helper">
              If the companion or the latest local app is already running, skip these steps.
            </p>
            <details className="setup-port">
              <summary>
                Port {port}
                <ChevronDown size={14} />
              </summary>
              <label>
                Local port{' '}
                <input
                  aria-label="Local port"
                  type="number"
                  min="1024"
                  max="65535"
                  disabled={!!stage}
                  onChange={(e) => setPort(e.target.value)}
                  value={port}
                />
              </label>
            </details>
          </>
        )}
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        {replacing && (
          <p className="setup-helper">
            A new scan replaces the previous device scans. Files and manual entries stay in your recap.
          </p>
        )}
        <button
          className="primary wide"
          disabled={stage === 'waiting' || stage === 'reading'}
          onClick={connect}
        >
          {stage === 'waiting' ? (
            <>
              Connecting…
              <LoaderCircle className="loading" />
            </>
          ) : stage === 'reading' ? (
            <>
              Reading…
              <LoaderCircle className="loading" />
            </>
          ) : stage === 'select' ? (
            <>
              Return to companion
              <ExternalLink size={19} />
            </>
          ) : (
            <>
              Open companion
              <ArrowRight size={20} />
            </>
          )}
        </button>
        <p className="setup-helper privacy-line">
          <ShieldCheck size={17} />
          Review the results before sending them to this tab. Press Ctrl+C in the terminal to stop the
          companion.
        </p>
        <button className="text-btn" onClick={back} disabled={stage === 'reading'}>
          <ArrowLeft size={16} />
          Back to files
        </button>
      </div>
    </Dialog>
  )
}
