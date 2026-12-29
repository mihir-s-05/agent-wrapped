import React, { useState, useRef, useLayoutEffect } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Search,
  Check,
  Layers,
  ArrowUpRight,
  RotateCcw,
  Plus,
  FolderPlus,
} from 'lucide-react'
import { hosted } from './preferences.js'
import { harnesses, isCustom, t3Only } from '../server/catalog.js'
import { compact, integer, modelLabel, providerName, logoPath } from './data.js'
import { Record } from './Illustrations.jsx'
import { Dialog } from './Controls.jsx'
import { AgentLocation, SavedLocations } from './AgentLocation.jsx'

function quantity(n, word) {
  return integer(n) + ' ' + (n === 1 ? word : word === 'entry' ? 'entries' : word + 's')
}
// Keep names like "StudioWorkbench" readable on narrow screens.
function AgentName({ label }) {
  return label.split(/(?<=\p{Ll})(?=\p{Lu})/u).map((word, i) => (
    <React.Fragment key={i}>
      {i > 0 && <wbr />}
      {word}
    </React.Fragment>
  ))
}
export function AgentMark({ name }) {
  return (
    <span className={'mini-mark mark-' + (isCustom(name) ? 'custom' : name)} aria-hidden="true">
      <img src={logoPath(name)} alt="" />
    </span>
  )
}
export function AgentButton({ data, open }) {
  const { focus, allStats: s } = data
  const count = s.agents.length
  const label = focus ? providerName(focus) : count ? quantity(count, 'agent') : 'Agents'
  const order = s.agents.map((a) => a.name)
  // A group of different logo silhouettes is easier to read at this size.
  const marks = focus
    ? [focus]
    : [...new Set([...['codex', 'claude', 'copilot'].filter((n) => order.includes(n)), ...order])].slice(
        0,
        3,
      )
  return (
    <button
      className={'pill agent-button' + (focus ? ' filtered' : '')}
      aria-label={focus ? 'Agents · ' + label : label}
      aria-haspopup="dialog"
      onClick={open}
    >
      {marks.length ? (
        <span className="mark-stack">
          {marks.map((n) => (
            <AgentMark name={n} key={n} />
          ))}
        </span>
      ) : (
        <Layers className="agents-empty" />
      )}
      <span className="agent-label">{label}</span>
      <ChevronDown />
    </button>
  )
}
const catalog = Object.keys(harnesses).sort(
  (a, b) => Number(t3Only(a)) - Number(t3Only(b)) || providerName(a).localeCompare(providerName(b)),
)
export function AgentLibrary({ data, choose, onClose, startAdding }) {
  const s = data.allStats
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState(s.agents.length ? 'mine' : 'all')
  const [picked, setPicked] = useState(null)
  const [adding, setAdding] = useState(startAdding)
  const [notice, setNotice] = useState('')
  const custom = [
    ...new Set(
      [
        ...Object.keys(s.coverage),
        ...data.sources.flatMap((source) => source.info?.locations?.map((l) => l.provider) || []),
      ].filter(isCustom),
    ),
  ]
  const all = [...custom, ...catalog]
  const used = s.agents.map((a) => a.name)
  const normalize = (text) => text.toLowerCase().replace(/[ ._/-]/g, '')
  const term = normalize(query.trim())
  const list = term
    ? all.filter((name) =>
        [name, providerName(name), ...(s.coverage[name]?.models ?? [])].some((candidate) =>
          normalize(candidate).includes(term),
        ),
      )
    : tab === 'all'
      ? all
      : used
  const selected = picked ? s.coverage[picked] : null
  const active = Boolean(selected?.sessions || selected?.tokens)
  const years = data.agentYears[picked] || []
  const label = picked ? providerName(picked) : ''
  const initial = picked || (term && list.length === 1 ? list[0] : null)
  if (adding)
    return (
      <Dialog
        title={picked && active ? 'Add sessions' : 'Add agent'}
        onClose={onClose}
        className="agent-dialog"
      >
        <AgentLocation
          data={data}
          choices={initial && !all.includes(initial) ? [initial, ...all] : all}
          initial={initial}
          query={!initial && term && !list.length ? query.trim() : ''}
          onBack={() => setAdding(false)}
          onSuccess={(provider, item) => {
            if (hosted) data.setFocus(null)
            setPicked(provider)
            setQuery('')
            setTab('mine')
            setNotice(
              item.mode === 'entry'
                ? 'Added one manual session.'
                : 'Added ' + quantity(item.files, 'file') + ' with dated sessions.',
            )
            setAdding(false)
          }}
        />
      </Dialog>
    )
  return (
    <Dialog
      key={picked || 'list'}
      title={picked ? 'Agent details' : 'Agents'}
      onClose={onClose}
      className="agent-dialog"
      action={
        !picked && (
          <button className="pill add-agent" onClick={() => setAdding(true)}>
            <Plus size={16} />
            Add agent
          </button>
        )
      }
    >
      {!picked ? (
        <>
          <label className="agent-search">
            <Search size={18} />
            <input
              type="search"
              aria-label="Find an agent or model"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find an agent or model"
            />
          </label>
          {!term && (
            <div className="agent-tabs">
              <button aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>
                Your year <small>{used.length}</small>
              </button>
              <button aria-pressed={tab === 'all'} onClick={() => setTab('all')}>
                Supported <small>{all.length}</small>
              </button>
            </div>
          )}
          {data.focus && (
            <button className="show-every" onClick={() => choose(null)}>
              <RotateCcw size={16} /> Back to all agents
            </button>
          )}
          <div className="agent-rows" key={tab + term}>
            {list.map((n, i) => {
              const agent = s.coverage[n]
              const inUse = agent?.sessions || agent?.tokens
              return (
                <button
                  className="agent-row"
                  onClick={() => setPicked(n)}
                  key={n}
                  style={{ '--i': Math.min(5, i) }}
                  aria-label={'Details for ' + providerName(n)}
                >
                  <AgentMark name={n} />
                  <span className="row-info">
                    <strong>
                      {providerName(n)}
                      {data.focus === n && <Check size={15} />}
                    </strong>
                    <small>
                      {inUse
                        ? quantity(agent.sessions, 'session')
                        : data.loading
                          ? 'Scanning…'
                          : data.agentYears[n]?.length
                            ? 'Active in ' + data.agentYears[n].join(', ')
                            : t3Only(n)
                              ? 'T3 Code only'
                              : 'No sessions in ' + data.year}
                    </small>
                  </span>
                  {inUse ? (
                    <b>{agent.tokens ? compact(agent.tokens) + ' tokens' : 'Sessions only'}</b>
                  ) : null}
                  <ChevronRight size={18} />
                </button>
              )
            })}
            {!list.length && (
              <p className="muted">
                {term ? (
                  <>
                    No matches.{' '}
                    <button className="text-btn" onClick={() => setAdding(true)}>
                      Add “{query.trim()}”
                    </button>
                  </>
                ) : data.loading ? (
                  hosted ? (
                    'Reading files…'
                  ) : (
                    'Checking your computers…'
                  )
                ) : (
                  'No dated sessions in this selection.'
                )}
              </p>
            )}
          </div>
          <p className="muted">
            {data.year} · {data.zone.replaceAll('_', ' ')}. Each session counts once. Some apps don’t
            save token totals.
          </p>
        </>
      ) : (
        <>
          <button
            className="text-btn back-list"
            onClick={() => {
              setPicked(null)
              setNotice('')
            }}
          >
            ‹ Back to agents
          </button>
          <div className="agent-hero">
            <AgentMark name={picked} />
            <h3>
              <AgentName label={label} />
            </h3>
          </div>
          {notice && (
            <div className="location-note" role="status">
              <Check size={17} /> {notice}
            </div>
          )}
          <div className="agent-numbers">
            <div>
              <small>Sessions in {data.year}</small>
              <b>{integer(selected?.sessions ?? 0)}</b>
            </div>
            <div>
              <small>Recorded tokens</small>
              <b>{selected?.tokens ? integer(selected.tokens) : '—'}</b>
            </div>
          </div>
          {data.loading ? (
            <p>Checking sessions…</p>
          ) : active ? (
            <p>
              {!selected.tokens
                ? 'No token counts were saved. The dated sessions still count toward active days and streaks.'
                : selected.sessions > selected.measured
                  ? integer(selected.measured) +
                    ' of ' +
                    quantity(selected.sessions, 'session') +
                    ' recorded token usage.'
                  : 'Each session recorded token usage.'}
            </p>
          ) : (
            <>
              <p>
                {hosted ? 'These files' : 'The selected computers'} have no dated sessions for {label} in{' '}
                {data.year}.
              </p>
              {years.length > 0 && (
                <div className="year-options">
                  {years.map((y) => (
                    <button className="pill" key={y} onClick={() => data.changeCalendar(y, data.zone)}>
                      Show {y}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {!active && (
            <button className="primary wide" onClick={() => setAdding(true)}>
              <FolderPlus />
              Add sessions
            </button>
          )}
          {active ? (
            <div className="agent-machines">
              {selected.hosts.map((host, i) => (
                <div key={i}>
                  <span>
                    {data.hideNames
                      ? 'Device ' + (s.hosts.findIndex((h) => h.id === host.id) + 1)
                      : host.label}
                  </span>
                  <b>{quantity(host.sessions, 'session')}</b>
                </div>
              ))}
            </div>
          ) : null}
          {selected && Object.keys(selected.breakdown).length > 0 && (
            <div className="agent-machines">
              {Object.entries(selected.breakdown).map(([label, n]) => (
                <div key={label}>
                  <span>{label}</span>
                  <b>{integer(n)} tokens</b>
                </div>
              ))}
            </div>
          )}
          {selected?.models.size > 0 && (
            <details className="agent-models">
              <summary>{quantity(selected.models.size, 'model')} recorded</summary>
              <div>
                {[...selected.models].sort().map((m) => (
                  <span key={m}>{modelLabel(m)}</span>
                ))}
              </div>
            </details>
          )}
          <p className="muted">
            {t3Only(picked) && <strong>Automatic scans use T3 Code. </strong>}
            {isCustom(picked) ? 'Custom agent · Files and manual entries' : harnesses[picked][1]}.{' '}
            {!!selected?.fallback &&
              integer(selected.fallback) + ' tokens came from T3 turns missing from the session logs.'}
          </p>
          {selected?.undated > 0 && (
            <p className="muted">
              Across all years, {quantity(selected.undated, 'entry')} had no individual timestamp. The
              calendar uses saved dates only.
            </p>
          )}
          <SavedLocations
            data={data}
            provider={picked}
            onRemoved={(type, last) => {
              if (last && isCustom(picked) && data.focus === picked) data.setFocus(null)
              setNotice(
                type === 'entry'
                  ? 'Manual session removed.'
                  : 'Location removed. Your files are unchanged.',
              )
            }}
          />
          {active && (
            <button className="text-btn" onClick={() => setAdding(true)}>
              <FolderPlus size={16} />
              Add sessions
            </button>
          )}
          {active ? (
            <button
              className="primary wide"
              onClick={() => choose(data.focus === picked ? null : picked)}
            >
              {data.focus === picked ? (
                'Back to all agents'
              ) : (
                <span>
                  View <AgentName label={label} /> recap
                </span>
              )}
              <ArrowUpRight />
            </button>
          ) : null}
        </>
      )}
    </Dialog>
  )
}

export function Agents({ s, pause, open }) {
  const [bySessions, setMode] = useState(!s.total)
  const sessions = bySessions || !s.total
  const list = [...s.agents].sort((a, b) =>
    sessions
      ? b.sessions - a.sessions || b.tokens - a.tokens
      : b.tokens - a.tokens || b.sessions - a.sessions,
  )
  const [selected, pick] = useState(null)
  const active = Math.max(
    0,
    list.findIndex((a) => a.name === selected),
  )
  const item = list[active]
  const target = useRef()
  useLayoutEffect(() => {
    const el = target.current
    if (!el) return
    const parent = el.parentElement
    const b = el.getBoundingClientRect(),
      p = parent.getBoundingClientRect()
    if (b.bottom > p.bottom) parent.scrollTop += b.bottom - p.bottom + 3
    else if (b.top < p.top) parent.scrollTop += b.top - p.top - 3
    if (b.right > p.right) parent.scrollLeft += b.right - p.right + 3
    else if (b.left < p.left) parent.scrollLeft += b.left - p.left - 3
  }, [active, sessions])
  const name = providerName(item.name)
  function select(n) {
    pause()
    pick(n)
  }
  function change(flag) {
    pause()
    setMode(flag)
    pick(null)
  }
  return (
    <>
      <div className="chapter-copy agent-copy">
        <h2 className={'fit agent-name' + (name.length > 10 ? ' narrow' : '')}>
          <AgentName label={name} />
        </h2>
        <p>
          {item.tokens
            ? quantity(item.sessions, 'session') + ' · ' + compact(item.tokens) + ' recorded tokens'
            : quantity(item.sessions, 'session') + ' · No recorded token count'}
        </p>
        <div className="agent-controls">
          {s.total > 0 && (
            <div className="mode-toggle">
              <button aria-pressed={!sessions} onClick={() => change(false)}>
                Tokens
              </button>
              <button aria-pressed={sessions} onClick={() => change(true)}>
                Sessions
              </button>
            </div>
          )}
          <button
            className="open-library"
            onClick={() => {
              pause()
              open('agents')
            }}
          >
            Explore agents <ArrowUpRight size={16} />
          </button>
        </div>
        <div className="pick-list scrollable" key={String(sessions)}>
          {list.map((a, i) => (
            <button
              key={a.name}
              ref={i === active ? target : null}
              onClick={() => select(a.name)}
              aria-pressed={i === active}
            >
              <span className="rank">{String(i + 1).padStart(2, '0')}</span>
              <AgentMark name={a.name} />
              <span className="app-name">{providerName(a.name)}</span>
              <span title={a.tokens ? integer(a.tokens) + ' tokens' : 'No recorded tokens'}>
                {sessions ? integer(a.sessions) : a.tokens ? compact(a.tokens) : '—'}
              </span>
            </button>
          ))}
        </div>
      </div>
      <button
        className="visual record-button"
        aria-label="Show next agent"
        onClick={() => select(list[(active + 1) % list.length].name)}
      >
        <Record agent={item.name} rank={active + 1} />
      </button>
    </>
  )
}
