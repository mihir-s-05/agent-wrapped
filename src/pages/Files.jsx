import React, { useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  Download,
  FilePlus2,
  FolderOpen,
  Laptop,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { outsideScan } from '../preferences.js'
import { Connect, ScanButton } from './Connect.jsx'
import { Dialog, LocalApp } from '../Controls.jsx'
import { integer, providerName } from '../data.js'

export function FilePicker({ onPick, busy, scans = false }) {
  const picker = useRef(null)
  const folder = useRef(null)
  function open(event) {
    const inputs = Array.from(event.target.files)
    event.target.value = ''
    if (inputs.length) onPick(inputs)
  }
  return (
    <div className="file-picker">
      <input
        hidden
        ref={picker}
        type="file"
        aria-label="Session files"
        multiple
        accept={
          '.json,.jsonl,.ndjson,.zst,.zstd,.db,.sqlite,.sqlite3,.vscdb,.blob' + (scans ? ',.awr' : '')
        }
        onChange={open}
      />
      <input
        hidden
        ref={folder}
        type="file"
        aria-label="Session folder"
        webkitdirectory=""
        multiple
        onChange={open}
      />
      <button type="button" className="primary" disabled={busy} onClick={() => picker.current.click()}>
        <FilePlus2 /> Choose files
      </button>
      <button type="button" className="pill" disabled={busy} onClick={() => folder.current.click()}>
        <FolderOpen size={18} /> Open folder
      </button>
    </div>
  )
}
function Help() {
  return (
    <div className="file-help">
      <details>
        <summary>
          <FolderOpen /> Where are my sessions?
        </summary>
        <p>
          Choose a session folder inside your home folder. On macOS, press ⌘⇧. to show hidden folders. On
          Windows or Linux, turn on hidden files in the file picker.
        </p>
        <dl>
          <dt>Codex</dt>
          <dd>.codex/sessions</dd>
          <dt>Claude Code</dt>
          <dd>.claude/projects</dd>
          <dt>Copilot CLI</dt>
          <dd>.copilot/session-state</dd>
          <dt>T3 Code</dt>
          <dd>.t3/userdata/statev2.sqlite</dd>
        </dl>
        <p>
          Open archived folders separately. For live databases, use the scanner below so recent writes
          are included.
        </p>
      </details>
      <details>
        <summary>
          <Download /> Scan a computer offline
        </summary>
        <p>
          Run this scanner on each computer with Node.js 22.16 or newer. It checks agent logs and T3 Code
          together.
        </p>
        <a className="text-btn" href="./scanner.mjs" download>
          <Download size={16} />
          Download scanner.mjs
        </a>
        <pre>node scanner.mjs --save</pre>
        <p>
          Open the resulting <code>agent-wrapped.awr</code> file here. It contains usage counts, model
          names, timestamps, task outcomes and hashed IDs. Keep it private.
        </p>
      </details>
      <details>
        <summary>
          <Laptop /> Run the full app locally
        </summary>
        <p>
          Use the local app for automatic discovery and SSH. Install Node.js 22.16 or newer, extract the
          ZIP and launch it on macOS, Windows or Linux.
        </p>
        <LocalApp />
      </details>
    </div>
  )
}

export function FileSources({ data, onClose, go, add, start }) {
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const shifted = outsideScan(data.active, data.year, data.zone)
  const hasSources = data.sources.length > 0
  const otherYear = Boolean(data.years.length && !data.stats.sessions && !data.loading)
  const noHistory = data.active.length > 0 && !data.loading && !data.stats.sessions && !data.years.length
  async function change(fn) {
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e.message)
    }
  }
  function pick(inputs) {
    if (!data.busy && inputs.length)
      change(async () => {
        await data.openFiles(inputs)
        data.setFocus(null)
      })
  }
  if (connecting) return <Connect data={data} back={() => setConnecting(false)} onClose={onClose} />
  return (
    <Dialog
      title={hasSources ? 'Your files' : 'Make your recap'}
      onClose={onClose}
      className="files-dialog"
    >
      <p className="file-privacy">
        <ShieldCheck size={22} /> Your data stays in this tab until you reload.
      </p>
      <ScanButton
        busy={data.busy}
        compact={hasSources}
        open={() => {
          setError('')
          setConnecting(true)
        }}
      />
      {!hasSources && <div className="files-or">or add logs yourself</div>}
      {shifted && (
        <p className="warning" role="status">
          Your calendar changed. Scan again to include the full year in this time zone.
        </p>
      )}
      <div
        className={'drop-files' + (over ? ' drag-over' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          pick(Array.from(e.dataTransfer.files))
        }}
      >
        {data.busy ? (
          <div className="reading" role="status">
            <LoaderCircle className="loading" />
            {data.progress
              ? 'Reading ' + integer(data.progress.done) + ' of ' + integer(data.progress.total) + '…'
              : 'Reading sessions…'}
          </div>
        ) : (
          <>
            <FilePicker onPick={pick} scans />
            <p className="muted">Or drop session logs, databases or .awr scans here.</p>
          </>
        )}
      </div>
      {(error || data.issue) && (
        <p role="alert" className="warning">
          {error || data.issue}
        </p>
      )}
      {data.notice && (
        <p className="muted" role="status">
          {data.notice}
        </p>
      )}
      <div className="files-toolbar">
        <button className="text-btn" disabled={data.busy} onClick={add}>
          <Plus size={17} />
          Add agent
        </button>
        {hasSources && (
          <button
            className="text-btn"
            disabled={data.busy}
            onClick={() => {
              setError('')
              data.clear()
              data.setFocus(null)
            }}
          >
            Clear all
          </button>
        )}
      </div>
      {data.sources.map((source) => {
        const info = source.info
        const selected = data.selected.includes(source.id)
        const names = source.agents.map(providerName)
        if (info.hasT3) names.unshift('T3 Code')
        return (
          <div className="source source-line" key={source.id}>
            <label>
              <input
                type="checkbox"
                disabled={data.busy}
                checked={selected}
                onChange={() => {
                  data.setFocus(null)
                  data.setSelected((ids) =>
                    selected ? ids.filter((x) => x !== source.id) : [...ids, source.id],
                  )
                }}
              />
              <span>
                {source.name}
                <small>
                  {source.scope &&
                    source.scope.year + ' · ' + source.scope.zone.replaceAll('_', ' ') + ' · '}
                  {source.id.startsWith('import-') &&
                    source.label +
                      ' · ' +
                      new Date(info.readAt).toLocaleString('en-US', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: data.zone,
                      }) +
                      ' · '}
                  {[...new Set(names)].join(' · ') || source.label}
                </small>
                {!!(info.unreadable || info.invalid) && (
                  <small>
                    {integer(info.unreadable)} unreadable files · {integer(info.invalid)} invalid records
                  </small>
                )}
              </span>
            </label>
            <button
              className="bare"
              disabled={data.busy}
              aria-label={'Remove ' + source.name}
              onClick={() =>
                change(async () => {
                  await data.removeSource(source.id)
                  data.setFocus(null)
                })
              }
            >
              <Trash2 size={18} />
            </button>
          </div>
        )
      })}
      {hasSources && (
        <>
          <button className="calendar-row" onClick={go}>
            {data.year} · {data.zone.replaceAll('_', ' ')}
            <ChevronRight size={18} />
          </button>
          {noHistory && (
            <p className="muted">Add a session log or a scan with dated sessions to play your recap.</p>
          )}
          {otherYear && (
            <p className="muted">
              No sessions in {data.year}. Available years include {data.years.slice(0, 3).join(', ')}.
            </p>
          )}
          <button
            className="primary wide"
            disabled={data.loading || !data.active.length || (!otherYear && !data.stats.sessions)}
            onClick={otherYear ? go : start}
          >
            {data.loading ? (
              <LoaderCircle className="loading" />
            ) : otherYear ? (
              'Choose a year'
            ) : data.stats.sessions ? (
              <>
                Play my recap · {integer(data.stats.sessions)}{' '}
                {data.stats.sessions === 1 ? 'session' : 'sessions'}
              </>
            ) : noHistory ? (
              'Waiting for sessions'
            ) : (
              'Select a source'
            )}
            {!data.loading && <ArrowRight />}
          </button>
        </>
      )}
      <Help />
    </Dialog>
  )
}
