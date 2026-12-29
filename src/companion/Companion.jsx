import React, { useState, useEffect } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  Laptop,
  LoaderCircle,
  Monitor,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react'
import { Wordmark } from '../Controls.jsx'
import { api } from '../api.js'
import { integer, logoPath, providerName, scanStatus } from '../data.js'
import { receiveConnection } from './channel.js'

const local = { key: 'here', local: true, label: 'This computer' }
function Device({ item, checked, toggle, configure, routes }) {
  return (
    <div className={'device-choice' + (item.blocked ? ' unavailable' : '')}>
      <label>
        <input type="checkbox" disabled={!!item.blocked} checked={checked} onChange={toggle} />
        {item.local ? <Laptop /> : item.id ? <img src={logoPath('acp')} alt="T3 Code" /> : <Monitor />}
        <span>
          <strong>{item.label}</strong>
          <small>
            {item.blocked ||
              (item.local
                ? 'All supported agents'
                : item.id
                  ? 'T3 Code · ' + item.alias
                  : 'Tailscale · ' + item.alias)}
          </small>
        </span>
      </label>
      {!item.local && !item.expired && (item.id || !item.blocked) && routes.length > 0 && (
        <details>
          <summary>
            SSH settings <ChevronDown size={14} />
          </summary>
          <div>
            {item.id && (
              <select
                aria-label={'SSH host for ' + item.label}
                value={item.route || ''}
                onChange={(e) => configure(e.target.value)}
              >
                <option value="">Choose host</option>
                {routes.map((route) => (
                  <option key={route.key} value={route.key} disabled={route.online === false}>
                    {route.alias}
                    {route.online === false ? ' (offline)' : ''}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label={'Operating system for ' + item.label}
              value={item.os === 'windows' ? 'windows' : 'linux'}
              onChange={(e) => configure(item.route, e.target.value)}
            >
              <option value="linux">Mac / Linux</option>
              <option value="windows">Windows</option>
            </select>
          </div>
        </details>
      )}
    </div>
  )
}

function Results({ items, results, year }) {
  let device = 0
  return (
    <div className="device-results" aria-live="polite">
      {items.map((item) => {
        const result = results[item.key]
        return (
          <div key={item.key} className="device-choice">
            {result?.error ? <X /> : result?.raw ? <Check /> : <LoaderCircle className="loading" />}
            <span>
              <strong>{item.label}</strong>
              {!result || result.progress ? (
                <small>{scanStatus(result?.progress)}</small>
              ) : result.error ? (
                <small className="device-error">{result.error}</small>
              ) : (
                <>
                  <small>
                    {result.sessions
                      ? year +
                        ' · ' +
                        integer(result.sessions) +
                        (result.sessions === 1 ? ' session' : ' sessions') +
                        ' · ' +
                        (result.total ? integer(result.total) + ' tokens' : 'No token counts')
                      : 'Sessions in other years'}
                  </small>
                  <small>{result.agents.map(providerName).join(' · ')}</small>
                  {!item.local && <small>Shown as Remote device {++device} in your recap</small>}
                  {result.unreadable > 0 && (
                    <small className="device-error">
                      Couldn’t read {integer(result.unreadable)} files.
                    </small>
                  )}
                </>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}
function Picker({ connection }) {
  const { origin, year, zone, channel } = connection
  const [listing, setListing] = useState(null)
  const [selection, select] = useState(['here'])
  const [config, configure] = useState({})
  const [stage, setStage] = useState('pick')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [allYears, setAllYears] = useState(false)
  const [results, setResults] = useState({})
  const routes = listing?.routes || []
  const linked = (listing?.sources || []).map((s) => ({ ...s, key: 't3-' + s.id }))
  const assigned = new Set(linked.filter((s) => !s.expired).map((s) => config[s.key]?.route ?? s.route))
  const peers = routes
    .filter((r) => r.tail && !assigned.has(r.key))
    .map((r) => ({
      key: 'tail-' + r.key,
      label: r.label,
      route: r.key,
      os: r.os,
    }))
  const remote = [...linked, ...peers].map((s) => {
    const chosen = { ...s, ...config[s.key] }
    const route = routes.find((r) => r.key === chosen.route)
    const blocked = s.expired
      ? 'T3 link expired'
      : !route
        ? routes.length
          ? 'Choose an SSH host below'
          : 'No SSH route. Add an SSH alias or use an offline scan.'
        : route.online === false
          ? 'Offline'
          : null
    return { ...chosen, alias: route?.alias, blocked }
  })
  const available = [local, ...remote.filter((d) => !d.blocked)]
  const chosen = available.filter((d) => selection.includes(d.key))
  const ready = chosen.filter((d) => results[d.key]?.raw)
  const toggle = (key) =>
    select((old) => (old.includes(key) ? old.filter((k) => k !== key) : [...old, key]))
  function group(items, title, kind) {
    if (!items.length) return null
    const keys = items.filter((d) => !d.blocked).map((d) => d.key)
    const all = keys.every((k) => selection.includes(k))
    return (
      <section aria-label={title} className="device-group">
        <div className="link-heading">
          <b>
            {title} · {items.length}
          </b>
          {keys.length > 0 && (
            <button
              className="text-btn"
              disabled={busy}
              onClick={() =>
                select((old) =>
                  all ? old.filter((k) => !keys.includes(k)) : [...new Set([...old, ...keys])],
                )
              }
            >
              {all ? 'Deselect' : 'Select all'} {kind}
            </button>
          )}
        </div>
        {items.map((item) => (
          <Device
            key={item.key}
            item={item}
            routes={routes}
            checked={selection.includes(item.key) && !item.blocked}
            toggle={() => toggle(item.key)}
            configure={(route, os) => {
              const path = routes.find((r) => r.key === route)
              configure((old) => ({ ...old, [item.key]: { route, os: os || path?.os } }))
              if (path && path.online !== false) select((old) => [...new Set([...old, item.key])])
            }}
          />
        ))}
      </section>
    )
  }
  async function find() {
    setBusy(true)
    setError('')
    try {
      const devices = await api('devices', { refresh: true })
      setListing(devices)
      configure({})
      select((old) => old.filter((k) => k === 'here'))
    } catch {
      setError('Couldn’t list your devices. You can still scan this computer.')
    } finally {
      setBusy(false)
    }
  }
  async function scan() {
    setStage('scan')
    setResults({})
    setError('')
    const queue = [...chosen]
    async function one() {
      while (queue.length) {
        const item = queue.shift()
        let result
        try {
          const { local, id, route, os } = item
          result = await api('device', { local, id, route, os, year, zone, allYears }, (progress) =>
            setResults((old) => ({ ...old, [item.key]: { progress } })),
          )
        } catch (err) {
          result = { error: err.message }
        }
        setResults((old) => ({ ...old, [item.key]: result }))
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, one))
    setStage('review')
  }
  function send() {
    if (stage !== 'review' || !ready.length) return
    setStage('sending')
    channel.onmessage = ({ data }) => {
      if (data?.type !== 'received') return
      setStage('done')
      window.close()
    }
    channel.postMessage({
      type: 'scans',
      allYears,
      scans: ready.map((item) => ({
        local: !!item.local,
        raw: results[item.key].raw,
      })),
    })
  }
  if (stage === 'done') return <p>Ready. Return to the recap tab to play.</p>
  return (
    <>
      <h1>
        {stage === 'pick'
          ? 'Scan your agents'
          : stage === 'scan'
            ? 'Reading sessions…'
            : 'Review your scan'}
      </h1>
      <p className="device-dates">
        {year} · {zone.replaceAll('_', ' ')}
      </p>
      {stage === 'pick' ? (
        <>
          <Device
            item={local}
            checked={selection.includes(local.key)}
            toggle={() => toggle(local.key)}
          />
          <section className="linked-devices">
            <div className="link-heading">
              <h2>More devices</h2>
              {listing && (
                <button className="text-btn" disabled={busy} onClick={find}>
                  <RefreshCw size={15} /> Refresh
                </button>
              )}
            </div>
            <p>
              T3 Code lists your linked computers. You can also pick Tailscale devices. Each remote scan
              needs SSH access and Node.js 22.16 or newer.
            </p>
            {!listing && (
              <button className="pill discover-devices" disabled={busy} onClick={find}>
                {busy ? <LoaderCircle className="loading" /> : <img src={logoPath('acp')} alt="" />}
                {busy ? 'Finding devices…' : 'Find linked devices'}
              </button>
            )}
            {listing && remote.length === 0 && (
              <p role="status">No other computers found. Check your T3 Code links or start Tailscale.</p>
            )}
            {group(
              remote.filter((d) => d.id),
              'T3 Code',
              'linked',
            )}
            {group(
              remote.filter((d) => !d.id),
              'Tailscale',
              'Tailscale',
            )}
          </section>
          {remote.some((r) => r.blocked) && (
            <div className="offline-option">
              <p>
                Can’t connect? Run <code>node scanner.mjs --save</code> on that machine, then choose the
                .awr file in the recap tab.
              </p>
              <a className="text-btn" href="/scanner.mjs" download>
                <Download size={16} /> Download scanner.mjs
              </a>
            </div>
          )}
          <label className="all-years">
            <input type="checkbox" checked={allYears} onChange={(e) => setAllYears(e.target.checked)} />
            Include other calendar years
          </label>
          <p className="companion-private">
            <ShieldCheck />
            Review what the scanner found before sending anything to your recap tab.
          </p>
          {error && (
            <p role="alert" className="device-error">
              {error}
            </p>
          )}
          <div className="scan-bar">
            <button
              className="primary companion-action"
              disabled={busy || !chosen.length}
              onClick={scan}
            >
              {chosen.length === 1 && chosen[0].local
                ? 'Scan this computer'
                : chosen.length
                  ? 'Scan ' + chosen.length + (chosen.length === 1 ? ' device' : ' devices')
                  : 'Select a device'}{' '}
              <ArrowRight />
            </button>
          </div>
        </>
      ) : (
        <>
          <Results items={chosen} results={results} year={year} />
          {stage !== 'scan' && (
            <>
              {ready.length > 0 && (
                <div className="handoff-notice">
                  <p>
                    Send {allYears ? 'all years' : year + ' usage'} from {ready.length}{' '}
                    {ready.length === 1 ? 'device' : 'devices'} to the recap tab at <b>{origin}</b>?
                  </p>
                  <p>
                    Includes activity times, counts, agent and model names, task outcomes and hashed IDs.
                    Messages, paths and device names stay here.
                  </p>
                  {ready.length < chosen.length && (
                    <p className="device-error">Only successful scans will be included.</p>
                  )}
                </div>
              )}
              {ready.length > 0 && (
                <button
                  className="primary companion-action"
                  disabled={stage === 'sending'}
                  onClick={send}
                >
                  {stage === 'sending' ? 'Sending…' : 'Send to recap'}
                  <ArrowRight />
                </button>
              )}
              <button
                className="text-btn"
                disabled={stage === 'sending'}
                onClick={() => {
                  setResults({})
                  setStage('pick')
                }}
              >
                Change selection
              </button>
            </>
          )}
        </>
      )}
    </>
  )
}

export function Companion() {
  const [connection, setConnection] = useState(null)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    let cleanup,
      gone = false
    api('companion', {})
      .then(({ origin }) => {
        if (!gone) cleanup = receiveConnection(origin, setConnection, setFailure)
      })
      .catch(() => setFailure('Couldn’t verify the website. Restart the companion.'))
    return () => {
      gone = true
      cleanup?.()
    }
  }, [])
  function cancel() {
    connection?.channel.postMessage({ type: 'cancel' })
    window.close()
  }
  return (
    <main className="companion-window">
      <header>
        <Wordmark onClick={cancel} />
        <button className="text-btn" onClick={cancel}>
          <X size={16} /> Cancel
        </button>
      </header>
      {failure ? (
        <p role="alert">{failure}</p>
      ) : connection ? (
        <Picker connection={connection} />
      ) : (
        <p role="status">Checking the recap tab…</p>
      )}
      <footer>Unofficial · Independent of T3 Code and the agent providers</footer>
    </main>
  )
}
