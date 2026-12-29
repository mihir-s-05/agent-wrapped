import React, { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileUp,
  FolderOpen,
  Globe2,
  Laptop,
  Layers,
  LoaderCircle,
  RefreshCw,
  X,
} from 'lucide-react'
import { logoPath, integer, providerName, scanStatus } from './data.js'
import { hosted, localZone, yearAt, outsideScan } from './preferences.js'

export function Wordmark({ onClick }) {
  return (
    <button onClick={onClick} aria-label="Agent Wrapped home" className="wordmark">
      <svg viewBox="0 0 55 50" fill="currentColor">
        <path d="M5 16 53 2 48 20 0 34ZM10 34 47 23 43 39 6 50Z" />
      </svg>
      <span>
        Agent
        <br />
        Wrapped
      </span>
    </button>
  )
}
export function EnvironmentButton({ open, data }) {
  const { sources, active, ready, loading } = data
  if (hosted)
    return (
      <button
        className={'pill env-button' + (data.demo ? ' exit-demo' : '')}
        onClick={open}
        aria-haspopup={data.demo ? undefined : 'dialog'}
      >
        {data.demo ? (
          <>
            <span>Exit demo</span>
            <X />
          </>
        ) : (
          <>
            {loading ? <LoaderCircle className="loading" /> : <FolderOpen />}
            <span>Files</span>
            <ChevronDown size={18} />
          </>
        )}
      </button>
    )
  const all = active.length === sources.length && sources.length > 0
  const label =
    all || !sources.length
      ? 'All environments'
      : active.length === 1 && data.hideNames
        ? '1 environment'
        : active.length === 1
          ? active[0].label
          : active.length + ' environments'
  const failed = active.some((s) => s.error) || (!loading && active.length !== ready.length)
  return (
    <button className="pill env-button" onClick={open} aria-label={label} aria-haspopup="dialog">
      {loading ? <LoaderCircle className="loading" /> : <Layers />}
      <span className="full-location">{label}</span>
      <span className="short-location">
        {active.length} {active.length === 1 ? 'device' : 'devices'}
      </span>
      {failed && <b className="alert-dot" title="Some environments couldn’t be read" />}
      <ChevronDown size={18} />
    </button>
  )
}
export function Dialog({ children, onClose, title, small = false, className = '', action }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={small ? 'small-dialog' : className}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-body">
        <div className="dialog-heading">
          <h2 id="dialog-title">{title}</h2>
          {action}
          <button className="icon small" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function CalendarSettings({ data, onClose }) {
  const [zone, setZone] = useState(data.zone)
  const [year, setYear] = useState(data.year)
  const zones = [...new Set([localZone, 'UTC', data.zone, ...Intl.supportedValuesOf('timeZone')])]
  const years = [...new Set([data.year, ...data.years, yearAt(zone), yearAt(zone) - 1])].sort(
    (a, b) => b - a,
  )
  return (
    <Dialog title="Your calendar" onClose={onClose} small>
      <label className="field">
        Year
        <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Time zone
        <select value={zone} onChange={(e) => setZone(e.target.value)}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replaceAll('_', ' ')}
              {z === localZone ? ' (device)' : ''}
            </option>
          ))}
        </select>
      </label>
      <p>
        January 1 through December 31, {year}. Each request counts on the day it happened in this time
        zone.
      </p>
      {hosted && outsideScan(data.active, year, zone) && (
        <p className="warning">
          Your device scan covers a different calendar. Use Files → Find my agents to scan again for the
          full year.
        </p>
      )}
      <button
        className="primary wide"
        onClick={() => {
          data.changeCalendar(year, zone)
          onClose()
        }}
      >
        Apply calendar
      </button>
    </Dialog>
  )
}
function Source({ s, data }) {
  const { info, loading, error, id, expired } = s
  const checked = data.selected.includes(id)
  const options = data.listing?.routes || []
  const [route, setRoute] = useState(s.route || options[0]?.key || '')
  const [os, setOs] = useState(s.os || options.find((r) => r.key === route)?.os || 'linux')
  function toggle() {
    data.setSelected((ids) => (checked ? ids.filter((v) => v !== id) : [...ids, id]))
    if (!checked && !info && !loading && (s.local || s.route)) data.read(s)
  }
  const skipped = info && info.invalid + info.unreadable + info.legacy > 0
  const manual = info?.locations?.filter((l) => l.mode === 'entry').length || 0
  const status = loading
    ? scanStatus(s.progress)
    : info
      ? integer(info.files) +
        (info.files === 1 ? ' file · ' : ' files · ') +
        (manual ? integer(manual) + ' manual · ' : '') +
        new Date(info.readAt).toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          timeZone: data.zone,
        })
      : expired
        ? 'Link expired'
        : s.local
          ? 'This device'
          : 'Choose an SSH host'
  return (
    <div className="source">
      <div className="source-line">
        <label>
          <input type="checkbox" checked={checked} disabled={expired && !info} onChange={toggle} />
          <span>
            <strong>{s.label}</strong>
            <small>
              {s.local ? 'This device · ' : ''}
              {status}
            </small>
          </span>
        </label>
        {!s.imported && !expired && (s.local || s.route) && (
          <button
            className="bare"
            title={'Rescan ' + s.label}
            aria-label={'Rescan ' + s.label}
            disabled={loading}
            onClick={() => data.read(s)}
          >
            <RefreshCw size={17} className={loading ? 'loading' : ''} />
          </button>
        )}
      </div>
      {error && (
        <p className="warning">
          {error}
          {info ? ' Showing this tab’s earlier results.' : ''}
        </p>
      )}
      <details open={(!info && !loading && !s.local && !s.route && !expired) || undefined}>
        <summary>
          {!info && !s.local
            ? 'Connection'
            : skipped
              ? 'Scan details · Some records skipped'
              : 'Scan details'}
        </summary>
        {info && (
          <div className="scan-info">
            <p>
              {Object.entries(info.providers)
                .map(([k, v]) => providerName(k) + ' ' + integer(v))
                .join(' · ') || 'No session files found.'}
            </p>
            {manual > 0 && (
              <p>
                You added {integer(manual)} {manual === 1 ? 'session' : 'sessions'} by hand.
              </p>
            )}
            {info.compressed > 0 && <p>Includes {integer(info.compressed)} compressed logs.</p>}
            {info.inconsistent > 0 && (
              <p>Used request counts for {info.inconsistent} mismatched running totals.</p>
            )}
            {info.unknownCache > 0 && (
              <p>
                Included {integer(info.unknownCache)} {info.unknownCache === 1 ? 'request' : 'requests'}{' '}
                with a verified total but no reliable cache split.
              </p>
            )}
            {info.invalid + info.unreadable + info.legacy > 0 && (
              <p>
                Skipped{' '}
                {[
                  info.invalid && info.invalid + ' invalid records',
                  info.unreadable && info.unreadable + ' unreadable files or directories',
                  info.legacy &&
                    info.legacy + ' legacy Antigravity files (.pb). Dated editor summaries still count',
                ]
                  .filter(Boolean)
                  .join(', ')}
                .
              </p>
            )}
            {info.cascadeArchives > 0 && (
              <p>
                Found {info.cascadeArchives} Windsurf archives. Only dated entries from the Cascade index
                count.
              </p>
            )}
            {info.approximate > 0 && (
              <p>{integer(info.approximate)} totals use a session or summary timestamp.</p>
            )}
            {info.undated > 0 && (
              <p>{integer(info.undated)} entries had no date and couldn’t be placed on the calendar.</p>
            )}
            {!info.hasT3 && <p>T3 message counts unavailable.</p>}
          </div>
        )}
        {!s.local &&
          !s.imported &&
          !expired &&
          (options.length ? (
            <div className="route-form">
              <select
                aria-label="SSH host"
                value={route}
                onChange={(e) => {
                  setRoute(e.target.value)
                  setOs(options.find((r) => r.key === e.target.value).os)
                }}
              >
                {options.map((r) => (
                  <option value={r.key} key={r.key}>
                    {r.alias}
                  </option>
                ))}
              </select>
              <select
                aria-label="Operating system"
                value={os === 'windows' ? 'windows' : 'linux'}
                onChange={(e) => setOs(e.target.value)}
              >
                <option value="linux">Mac / Linux</option>
                <option value="windows">Windows</option>
              </select>
              <button className="pill" disabled={loading} onClick={() => data.read({ ...s, route, os })}>
                Scan
              </button>
            </div>
          ) : (
            <p className="muted">Add a host to your SSH config or import a scan below.</p>
          ))}
      </details>
    </div>
  )
}
export function Sources({ onClose, data, go }) {
  const [tab, setTab] = useState('t3'),
    [error, setError] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const scanning = data.busy || !!data.routeBusy || data.sources.some((s) => s.loading)
  const connected = data.sources.filter((s) => !s.expired)
  const all = connected.length > 0 && connected.every((s) => data.selected.includes(s.id))
  const peers = data.listing?.routes.filter((r) => r.tail) || []
  async function connect(options) {
    setError('')
    try {
      await data.connect(options)
      setTab('t3')
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <Dialog title="Environments" onClose={onClose}>
      <div className="tabs">
        <button
          aria-pressed={tab === 't3'}
          onClick={() => {
            setTab('t3')
            setError('')
          }}
        >
          <img alt="" src={logoPath('acp')} />
          T3 Code
        </button>
        <button
          aria-pressed={tab === 'tail'}
          onClick={() => {
            setTab('tail')
            setError('')
          }}
        >
          <Globe2 />
          Tailscale
        </button>
        <button
          aria-pressed={tab === 'file'}
          onClick={() => {
            setTab('file')
            setError('')
          }}
        >
          <FileUp />
          Import
        </button>
      </div>
      {tab === 't3' && (
        <>
          <div className="control-row">
            <button
              className="text-btn"
              onClick={() => data.setSelected(all ? [] : connected.map((s) => s.id))}
            >
              {all ? 'Clear selection' : 'Select all'}
            </button>
            <button className="text-btn" onClick={() => data.discover(true)} disabled={scanning}>
              <RefreshCw size={14} />
              Refresh all
            </button>
          </div>
          {data.sources.map((s) => (
            <Source key={s.id} s={s} data={data} />
          ))}
          {!data.listing && !data.busy && !data.issue && (
            <p role="status">Recap cleared. Choose Refresh all to scan again.</p>
          )}
          {data.listing && !data.listing.links && (
            <p>T3 links unavailable. Open T3 Code or connect through Tailscale.</p>
          )}
          <p className="muted">
            Remote scans use SSH. Your messages stay on the machine where you wrote them.
          </p>
        </>
      )}
      {tab === 'tail' && (
        <>
          <p>
            Choose a computer on your tailnet. It needs Node.js 22.16+ and an SSH key your account
            already trusts.
          </p>
          {!peers.length && (
            <p className="muted">
              {data.listing?.tailscale
                ? 'No computers found on your tailnet.'
                : 'Open Tailscale and sign in, then refresh.'}
            </p>
          )}
          {peers.map((route) => {
            const source = data.sources.find((s) => s.route === route.key)
            const checked = source && data.selected.includes(source.id)
            return (
              <button
                key={route.key}
                className="peer"
                disabled={!!data.routeBusy || (!route.online && !source?.info)}
                onClick={() => {
                  if (source) {
                    data.setSelected((ids) =>
                      checked ? ids.filter((i) => i !== source.id) : [...ids, source.id],
                    )
                    if (!checked && !source.info && !source.loading) data.read(source)
                  } else connect({ route })
                }}
              >
                <Laptop />
                <span>
                  {route.label}
                  <small>
                    {route.online ? 'Online' : 'Offline'} · {route.os} · {route.alias}
                  </small>
                </span>
                {route.key === data.routeBusy ? (
                  <LoaderCircle className="loading" />
                ) : checked ? (
                  <Check />
                ) : (
                  <ChevronRight />
                )}
              </button>
            )
          })}
          <button className="text-btn" onClick={() => data.discover(true)} disabled={scanning}>
            <RefreshCw size={16} />
            Refresh devices
          </button>
        </>
      )}
      {tab === 'file' && (
        <>
          <p>For a computer without SSH, run the scanner there with Node.js 22.16 or newer.</p>
          <a className="text-btn" href="/scanner.mjs" download>
            <Download size={17} />
            Download scanner.mjs
          </a>
          <pre>node scanner.mjs --save</pre>
          <p>
            Bring the resulting .awr file back here. It contains usage metadata, including timestamps.
            Reloading the page clears your selection.
          </p>
          <input
            type="file"
            accept=".awr"
            aria-label="Import scan"
            disabled={!!data.routeBusy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) connect({ file })
              e.target.value = ''
            }}
          />
        </>
      )}
      {(data.issue || error) && (
        <p className="warning" role="alert">
          {error || data.issue}
        </p>
      )}
      {data.sources.length > 0 && (
        <div className="local-privacy">
          {confirmClear ? (
            <>
              <p className="muted">
                Clear scans, imports and manual entries from this tab? Your original files stay on their
                computers.
              </p>
              <div className="control-row">
                <button className="text-btn" onClick={() => setConfirmClear(false)}>
                  Keep recap
                </button>
                <button
                  className="text-btn"
                  disabled={scanning}
                  onClick={() => {
                    data.clear()
                    setError('')
                    setConfirmClear(false)
                    setTab('t3')
                  }}
                >
                  Clear now
                </button>
              </div>
            </>
          ) : (
            <div className="control-row">
              <p className="muted">Results stay in this tab.</p>
              <button className="text-btn" disabled={scanning} onClick={() => setConfirmClear(true)}>
                Clear recap
              </button>
            </div>
          )}
        </div>
      )}
      <label className="mask-label">
        <input
          type="checkbox"
          checked={data.hideNames}
          onChange={(e) => data.setHideNames(e.target.checked)}
        />
        Hide device names in the recap
      </label>
      <button className="calendar-row" onClick={go}>
        {data.year} · {data.zone.replaceAll('_', ' ')}
        <ChevronRight size={18} />
      </button>
      <button className="primary wide" disabled={!data.active.length} onClick={onClose}>
        Done · {data.active.length} selected
      </button>
    </Dialog>
  )
}
export function LocalApp() {
  return (
    <a className="text-btn" href="./Agent-Wrapped.zip" download>
      <Download size={16} />
      Download the local app (.zip)
    </a>
  )
}
export function About({ onClose }) {
  return (
    <Dialog title="About Agent Wrapped" onClose={onClose}>
      <p>
        This is an independent project. It isn’t affiliated with T3 Code, OpenAI, Anthropic or Google.
      </p>
      <div className="brand-row">
        <img src={logoPath('acp')} alt="T3 Code" />
        <img src={logoPath('codex')} alt="Codex" className="codex-logo" />
        <img src={logoPath('claude')} alt="Claude" />
        <img src={logoPath('antigravity')} alt="Antigravity" />
      </div>
      <p>
        The scanner reads active and archived sessions. A dated session counts toward your streak even if
        the app didn’t save token usage. The token total includes reported cache reads and writes.
      </p>
      <p>
        In a combined recap, T3 counts include your messages and completed tool actions. Scheduled
        prompts and agent replies don’t count as your messages. Token totals also include supported
        sessions outside T3.
      </p>
      <p>
        Two agents running together for 30 minutes add one agent-hour. We use turns with a recorded start
        and end. Turns over three hours can include long waits, so they count toward peak overlap but
        stay out of the hour totals.
      </p>
      <p>
        A handoff means one model assigned a task to a different model. Failed and cancelled tasks count
        as assignments. Your title comes from the activity in this recap.
      </p>
      {hosted ? (
        <>
          <p>
            Choose files or use the companion to scan this computer. It can also find linked T3 Code
            environments and Tailscale devices. Remote scans use SSH. Reload to clear this tab.
          </p>
          <LocalApp />
          <a className="text-btn" href="./credits.txt" target="_blank" rel="noreferrer">
            Credits and licenses
          </a>
        </>
      ) : (
        <p>
          Remote scans use SSH. This tab holds your results, added paths and manual entries in memory.
          Close it or choose Clear recap in Environments to discard them. Reloading starts a fresh scan.
        </p>
      )}
      <p className="muted">Logos belong to their respective owners. Codex is a product of OpenAI.</p>
    </Dialog>
  )
}
