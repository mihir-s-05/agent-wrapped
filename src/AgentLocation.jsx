import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { customProvider, recordsOnly } from '../server/catalog.js'
import { hosted } from './preferences.js'
import { FilePicker } from './pages/Files.jsx'
import { browse } from '#sources'
import { integer, logoPath, providerName, wallTimes } from './data.js'

// File contents stay with the scanner. The picker only sees names.
function FileBrowser({ onPick, onBack }) {
  const [directory, setDirectory] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [term, setTerm] = useState('')
  async function change(path) {
    setLoading(true)
    setError('')
    try {
      setDirectory(await browse(path))
      setTerm('')
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    change('~')
  }, [])
  const path = directory?.path || '~'
  const list = directory?.items.filter((d) => d.name.toLowerCase().includes(term.toLowerCase())) || []
  return (
    <>
      <button className="text-btn" onClick={onBack}>
        <ArrowLeft size={15} /> Back to location
      </button>
      <div className="folder-path">
        <button
          className="icon small"
          aria-label="Parent folder"
          disabled={loading || path === '~'}
          onClick={() => change(path.slice(0, path.lastIndexOf('/')))}
        >
          <ArrowUp />
        </button>
        <strong>{path === '~' ? 'Home' : path}</strong>
      </div>
      <label className="agent-search">
        <Search size={18} />
        <input
          type="search"
          autoComplete="off"
          aria-label="Filter files and folders"
          placeholder="Filter files and folders"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </label>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div className="folder-list" key={path}>
        {!loading &&
          list.map(({ name, folder }) => {
            const full = path + '/' + name
            return (
              <button
                className="file-row"
                key={name}
                onClick={() => (folder ? change(full) : onPick(full))}
              >
                {folder ? <Folder size={19} /> : <FileText size={19} />}
                <span>{name}</span>
                {folder && <ChevronRight size={16} />}
              </button>
            )
          })}
        {loading ? (
          <p>Reading folder…</p>
        ) : !list.length && !error ? (
          <p className="muted">No matching files or folders here.</p>
        ) : null}
      </div>
      <button className="primary wide" disabled={path === '~' || loading} onClick={() => onPick(path)}>
        <FolderOpen />
        Use this folder
      </button>
    </>
  )
}

function ExportHelp({ year }) {
  const example = {
    timestamp: year + '-05-20T12:00:00Z',
    sessionId: 'chat-1',
    model: 'example',
    inputTokens: 120,
    outputTokens: 40,
  }
  return (
    <details className="format-help">
      <summary>What should the file contain?</summary>
      <p>
        Use a JSON array or one JSON object per line. Include the time with its UTC offset and a session
        ID.
      </p>
      <pre>{JSON.stringify(example, null, 2)}</pre>
      <p>
        Model and counts are optional. If you only have a total, use <code>totalTokens</code>. Give
        repeated calls distinct <code>requestId</code> values.
      </p>
    </details>
  )
}

export function AgentLocation({ data, choices, initial, query, onBack, onSuccess }) {
  const [inputs, setInputs] = useState([])
  const devices = hosted
    ? [{ id: 'manual', info: {}, loading: data.busy }]
    : data.sources.filter((s) => !s.expired && !s.imported && (s.local || s.route))
  const [choice, setChoice] = useState(initial || (query ? 'other' : ''))
  const [custom, setCustom] = useState(query || '')
  const [picked, setPicked] = useState('')
  const source =
    devices.find((s) => s.id === picked) ||
    devices.find((s) => data.selected.includes(s.id)) ||
    devices[0]
  const [path, setPath] = useState('')
  const [browser, setBrowser] = useState(false)
  const [format, setFormat] = useState('native')
  const [busy, setBusy] = useState(false)
  const [byHand, setByHand] = useState(false)
  const [when, setWhen] = useState('')
  const [occurrence, setOccurrence] = useState(0)
  const [tokens, setTokens] = useState('')
  const [model, setModel] = useState('')
  const times = wallTimes(when, data.zone)
  const time = times[occurrence]
  const [error, setError] = useState('')
  const candidate = choice === 'other' ? customProvider(custom) : choice
  const provider = choices.find((n) => n.toLowerCase() === candidate?.toLowerCase()) || candidate
  const fixed = choice === 'other' || recordsOnly(choice)
  const mode = fixed ? 'records' : format
  const ready =
    provider &&
    source &&
    !source.loading &&
    !busy &&
    (byHand ? !!time && !!source.info : hosted ? inputs.length > 0 : path.trim().length > 0)
  async function add(e) {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError('')
    try {
      const add = byHand
        ? { provider, mode: 'entry', time, model: model.trim(), tokens: tokens ? Number(tokens) : null }
        : hosted
          ? { provider, mode, inputs }
          : { provider, mode, path: path.trim() }
      const info = await data.updateLocation(source, { add })
      onSuccess(provider, info.locations.at(-1))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  if (browser)
    return (
      <FileBrowser
        onBack={() => setBrowser(false)}
        onPick={(p) => {
          setPath(p)
          setError('')
          setBrowser(false)
        }}
      />
    )
  return (
    <>
      <button className="text-btn" onClick={onBack} disabled={busy}>
        <ArrowLeft size={15} /> Back
      </button>
      <form className="add-location" onSubmit={add} autoComplete="off">
        <fieldset disabled={busy} onChange={() => setError('')}>
          <label>
            Agent
            <span className="agent-choice">
              {provider && <img src={logoPath(provider)} alt="" />}
              <select
                aria-label="Agent"
                required
                value={choice}
                onChange={(e) => {
                  setChoice(e.target.value)
                  setFormat('native')
                }}
              >
                <option value="" disabled>
                  Choose an agent
                </option>
                <option value="other">Other agent…</option>
                {choices.map((name) => (
                  <option key={name} value={name}>
                    {providerName(name)}
                  </option>
                ))}
              </select>
            </span>
          </label>
          {choice === 'other' && (
            <label>
              Agent name
              <input
                type="text"
                autoComplete="off"
                placeholder="Name for your recap"
                value={custom}
                maxLength={32}
                required
                onChange={(e) => setCustom(e.target.value)}
              />
              {custom && !provider && (
                <small>Start with a letter or number and use up to 32 characters.</small>
              )}
            </label>
          )}
          {devices.length > 1 && (
            <label>
              Computer
              <select
                aria-label="Computer"
                value={source?.id || ''}
                onChange={(e) => {
                  setPicked(e.target.value)
                  setPath('')
                }}
              >
                {devices.map((s, i) => (
                  <option key={s.id} value={s.id}>
                    {s.local ? 'This computer' : data.hideNames ? 'Device ' + (i + 1) : s.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="tabs input-method" aria-label="How to add sessions">
            <button
              type="button"
              aria-pressed={!byHand}
              onClick={() => {
                setByHand(false)
                setError('')
              }}
            >
              <Folder size={16} />
              Session files
            </button>
            <button
              type="button"
              aria-pressed={byHand}
              onClick={() => {
                setByHand(true)
                setError('')
              }}
            >
              <Pencil size={16} />
              Enter by hand
            </button>
          </div>
          {byHand ? (
            <>
              <label>
                Session start · {data.zone.replaceAll('_', ' ')}
                <input
                  aria-label="Session start"
                  type="datetime-local"
                  required
                  min="2000-01-01T00:00"
                  max="2099-12-31T23:59"
                  value={when}
                  onChange={(e) => {
                    setWhen(e.target.value)
                    setOccurrence(0)
                  }}
                />
                {when && !times.length && (
                  <small className="warning">
                    That time doesn’t exist in this time zone. Check the clock change.
                  </small>
                )}
              </label>
              {times.length === 2 && (
                <label>
                  Which occurrence?
                  <select value={occurrence} onChange={(e) => setOccurrence(Number(e.target.value))}>
                    {times.map((t, i) => (
                      <option key={t} value={i}>
                        {i === 0 ? 'First' : 'Second'} ·{' '}
                        {new Date(t).toLocaleString('en-US', { timeZone: 'UTC', timeZoneName: 'short' })}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="entry-pair">
                <label>
                  Model (optional)
                  <input
                    type="text"
                    value={model}
                    autoComplete="off"
                    maxLength={96}
                    onChange={(e) => setModel(e.target.value)}
                  />
                </label>
                <label>
                  Tokens (optional)
                  <input
                    type="number"
                    min="1"
                    max={Number.MAX_SAFE_INTEGER}
                    inputMode="numeric"
                    step="1"
                    value={tokens}
                    onChange={(e) => setTokens(e.target.value)}
                  />
                </label>
              </div>
            </>
          ) : (
            <>
              {choice && !fixed && (
                <label>
                  File format
                  <select
                    aria-label="File format"
                    value={format}
                    onChange={(e) => setFormat(e.target.value)}
                  >
                    <option value="native">{providerName(choice)} session history</option>
                    <option value="records">Usage export (JSON or JSONL)</option>
                  </select>
                </label>
              )}
              {hosted ? (
                <>
                  <FilePicker busy={busy} onPick={setInputs} />
                  {inputs.length > 0 && (
                    <small>
                      {inputs.length === 1 ? inputs[0].name : integer(inputs.length) + ' files chosen'}
                    </small>
                  )}
                </>
              ) : (
                <div className="location-input">
                  <label htmlFor="session-path">Session file or folder</label>
                  <div>
                    <input
                      id="session-path"
                      type="text"
                      placeholder="~/path/to/sessions"
                      autoCapitalize="off"
                      autoCorrect="off"
                      autoComplete="off"
                      spellCheck="false"
                      value={path}
                      onChange={(e) => setPath(e.target.value)}
                      required
                    />
                    {source?.local && (
                      <button type="button" className="pill" onClick={() => setBrowser(true)}>
                        <FolderOpen size={16} />
                        Browse
                      </button>
                    )}
                  </div>
                  <small>
                    {source?.local
                      ? 'Browse your home folder or paste a full path.'
                      : 'Enter the path on the selected computer. The scanner reads it over SSH.'}
                  </small>
                </div>
              )}
              {mode === 'records' && <ExportHelp year={data.year} />}
            </>
          )}
        </fieldset>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        <p className="muted">
          {hosted && data.demo
            ? 'Adding your sessions ends the demo.'
            : byHand
              ? source?.info
                ? 'Reloading clears manual entries. Remove this entry if you import the same session’s log.'
                : 'Scan this computer in Environments first.'
              : hosted
                ? 'Files stay in this tab. Reloading clears your selection.'
                : 'This tab rechecks the location when you refresh a scan. Reloading forgets the path.'}
        </p>
        <button className="primary wide" disabled={!ready}>
          {busy || source?.loading ? (
            <>
              <LoaderCircle className="loading" />
              {byHand && !source?.loading ? 'Adding…' : 'Scanning…'}
            </>
          ) : (
            <>
              <Plus />
              {byHand ? 'Add session' : 'Scan and add'}
            </>
          )}
        </button>
      </form>
    </>
  )
}

export function SavedLocations({ data, provider, onRemoved }) {
  const [selected, select] = useState(null)
  const [error, setError] = useState('')
  const items = data.sources.flatMap((source) =>
    (source.info?.locations || []).filter((l) => l.provider === provider).map((l) => ({ ...l, source })),
  )
  if (!items.length) return null
  async function remove(item) {
    try {
      setError('')
      await data.updateLocation(item.source, { remove: item.key })
      select(null)
      onRemoved(item.mode, items.length === 1)
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <section className="saved-locations">
      <h4>Added by you</h4>
      {items.map((item) => {
        const id = item.source.id + '/' + item.key
        const manual = item.mode === 'entry'
        const date = manual
          ? new Date(item.time).toLocaleString('en-US', {
              timeZone: data.zone,
              dateStyle: 'medium',
              timeStyle: 'short',
            })
          : null
        return (
          <div key={id} className="saved-row">
            <span>
              <strong>{item.source.local ? 'This computer' : item.source.label}</strong>
              {manual ? (
                <>
                  <small>Manual session · {date}</small>
                  <small>
                    {[item.model, item.tokens ? integer(item.tokens) + ' tokens' : 'No token count']
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </>
              ) : (
                <>
                  <code>{item.path}</code>
                  <small>
                    {item.problem ||
                      integer(item.files) +
                        (item.files === 1 ? ' file' : ' files') +
                        ' with dated sessions'}
                  </small>
                </>
              )}
            </span>
            {selected === id ? (
              <div className="confirm-forget">
                <button className="text-btn" disabled={item.source.loading} onClick={() => remove(item)}>
                  Remove
                </button>
                <button className="text-btn" onClick={() => select(null)}>
                  Keep
                </button>
              </div>
            ) : (
              <button
                className="bare"
                disabled={item.source.loading}
                aria-label={manual ? 'Remove manual session ' + date : 'Remove location ' + item.path}
                title={manual ? 'Remove manual session' : 'Remove location'}
                onClick={() => select(id)}
              >
                <Trash2 size={18} />
              </button>
            )}
          </div>
        )
      })}
      {selected && (
        <p className="muted">This removes the item from your recap. Your files stay on the computer.</p>
      )}
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
