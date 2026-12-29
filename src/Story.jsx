import React, { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Terminal,
  FilePenLine,
  Search,
  Bot,
} from 'lucide-react'
import { logoPath, integer, compact, percent, dateLabel, modelLabel, providerName } from './data.js'
import { hosted } from './preferences.js'
import { Agents } from './Agents.jsx'
import { ArchiveDisk, Conversation, Coins, Dial, hourLabel, ComputerStack } from './Illustrations.jsx'
import { Concurrency, Handoffs, AgentHours, Personality } from './WorkStory.jsx'
import { Keepsake } from './Keepsake.jsx'
const monthName = (iso) =>
  new Date(iso + '-01T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
function count(n, word) {
  return integer(n) + ' ' + word + (n === 1 ? '' : 's')
}
function Counter({ value }) {
  const [current, setCurrent] = useState(() =>
    matchMedia('(prefers-reduced-motion: reduce)').matches ? value : 0,
  )
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setCurrent(value)
      return
    }
    const start = performance.now()
    let id
    const step = (now) => {
      const f = Math.min(1, (now - start) / 950)
      setCurrent(Math.round(value * (1 - (1 - f) ** 4)))
      if (f < 1) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [value])
  return (
    <span aria-label={integer(value)}>
      <span aria-hidden="true">{compact(current)}</span>
    </span>
  )
}
function Tokens({ s, pause, open }) {
  const [detail, show] = useState(false)
  if (!s.total)
    return (
      <>
        <div className="chapter-copy">
          <h2>
            <em>
              <Counter value={s.sessions} />
            </em>
            <br />
            {s.sessions === 1 ? 'session' : 'sessions'}
          </h2>
          <p>
            {s.days.size === 1 ? 'One active day.' : integer(s.days.size) + ' active days.'}{' '}
            {s.sessions === 1
              ? 'This log didn’t include token counts.'
              : 'These logs didn’t include token counts.'}
          </p>
          <button
            className="pill"
            onClick={() => {
              pause()
              open('agents')
            }}
          >
            Explore agents <ArrowUpRight />
          </button>
        </div>
        <div className="visual">
          <Conversation />
        </div>
      </>
    )
  const parts = [
    ['New input', s.parts.uncachedInputTokens],
    ['Cached input', s.parts.cachedInputTokens],
    ['Cache writes', s.parts.cacheCreationTokens],
    ...(s.parts.unsplitInputTokens ? [['Input (cache unknown)', s.parts.unsplitInputTokens]] : []),
    ['Output', s.parts.outputTokens],
    ...(s.parts.unclassifiedTokens ? [['No input/output split', s.parts.unclassifiedTokens]] : []),
  ]
  return (
    <>
      <div className="chapter-copy">
        <h2>
          <em>
            <Counter value={s.total} />
          </em>
          <br />
          tokens
        </h2>
        <p>
          {s.measured < s.sessions
            ? integer(s.measured) + ' of ' + count(s.sessions, 'session') + ' recorded tokens. '
            : count(s.sessions, 'session') + '. '}
          {s.parts.cachedInputTokens
            ? percent(s.parts.cachedInputTokens, s.total) + ' of those tokens came from cached input.'
            : s.parts.unsplitInputTokens
              ? 'Some requests didn’t split out cached input.'
              : ''}
        </p>
        <button
          className="pill"
          onClick={() => {
            pause()
            show(!detail)
          }}
        >
          {detail ? (
            <>
              <ArrowLeft />
              Back to the stack
            </>
          ) : (
            <>
              See the breakdown <ArrowUpRight />
            </>
          )}
        </button>
      </div>
      <div className="visual">
        {detail ? (
          <div className="receipt">
            <h3>Token count</h3>
            {parts.map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{integer(value)}</strong>
              </div>
            ))}
            <div>
              <b>Total</b>
              <b>{integer(s.total)}</b>
            </div>
            <small>{integer(s.duplicates)} duplicate records excluded.</small>
          </div>
        ) : (
          <Coins />
        )}
      </div>
    </>
  )
}
function SessionArchive({ s, pause, data, open }) {
  const [last, setLast] = useState(false)
  const days = [...s.days.keys()].sort()
  const agent = s.agents.length === 1 ? s.agents[0] : null
  const inCode =
    agent?.name === 'copilot' && agent.sources.size === 1 && agent.sources.has('editor:vscode')
  const date = dateLabel(days.at(last ? -1 : 0))
  const day = days.length === 1 ? 'only' : last ? 'last' : 'first'
  const label = agent ? providerName(agent.name) : 'your agents'
  const source = inCode
    ? 'VS Code saved your ' + day + ' Copilot chat of ' + data.year + '.'
    : 'Your ' + day + ' recorded day with ' + label + ' that year.'
  return (
    <>
      <div className="chapter-copy">
        <h2>{date}</h2>
        <p>
          {source}{' '}
          {s.sessions === 1 ? 'The log doesn’t name the model.' : 'The logs don’t name the models.'}
        </p>
        {days.length > 1 ? (
          <button
            className="pill"
            onClick={() => {
              pause()
              setLast(!last)
            }}
          >
            {last ? (
              <>
                <ArrowLeft />
                First day
              </>
            ) : (
              <>
                Last day
                <ArrowUpRight />
              </>
            )}
          </button>
        ) : (
          <button
            className="pill"
            onClick={() => {
              pause()
              open('calendar')
            }}
          >
            Change year <ArrowUpRight />
          </button>
        )}
      </div>
      <div className="visual">
        <ArchiveDisk date={date} year={data.year} mark={inCode ? 'vscode' : agent?.name} />
      </div>
    </>
  )
}

function Models({ s, pause, data: recap, open }) {
  const [period, set] = useState('all'),
    [expanded, expand] = useState(false)
  const data = s.byMonth.find((m) => m.month === period)
  const entries = data?.models || s.models
  const list = entries.filter((m) => m.name !== 'unknown')
  const top = list.length ? modelLabel(list[0].name) : null
  if (!s.models.some((m) => m.name !== 'unknown'))
    return <SessionArchive s={s} data={recap} pause={pause} open={open} />
  return (
    <>
      <div className="chapter-copy">
        <h2>
          {top ? (
            <>
              <em>{list.length}</em> {list.length === 1 ? 'model' : 'models'}
            </>
          ) : (
            'Model unknown'
          )}
        </h2>
        <p>
          {top
            ? !list[0].value
              ? 'These sessions saved model names without token counts.'
              : top +
                ' handled the most tokens ' +
                (data ? 'in ' + monthName(period) : 'this year') +
                '.'
            : 'These sessions didn’t record a model name.'}
        </p>
        {s.byMonth.length > 0 && (
          <label className="pill period">
            {data ? monthName(period) : 'Full year'} <ChevronDown />
            <select
              aria-label="Model ranking period"
              value={data ? period : 'all'}
              onChange={(e) => {
                pause()
                set(e.target.value)
                expand(false)
              }}
            >
              <option value="all">Full year</option>
              {s.byMonth.map((m) => (
                <option value={m.month} key={m.month}>
                  {monthName(m.month)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="visual model-side">
        {!list.length && (
          <div className="model-blank">
            <ComputerStack number={s.agents.length} />
          </div>
        )}
        <ol className={'model-list scrollable ' + (expanded ? 'expanded' : '')} key={period + expanded}>
          {list.slice(0, expanded ? list.length : 5).map((entry, i) => (
            <li
              key={entry.name}
              style={{
                '--i': Math.min(i, 6),
                '--width': entry.value ? (100 * entry.value) / list[0].value + '%' : '0%',
              }}
              title={entry.value ? entry.name + ' · ' + integer(entry.value) + ' tokens' : entry.name}
            >
              <span className="rank">{entry.value ? String(i + 1).padStart(2, '0') : '—'}</span>
              <span>{modelLabel(entry.name)}</span>
              {entry.value > 0 ? (
                <b>{compact(entry.value)}</b>
              ) : s.total > 0 ? (
                <small className="model-no-count">No count</small>
              ) : null}
            </li>
          ))}
        </ol>
        {expanded && entries.length > list.length && (
          <small>
            {compact(entries.find((m) => m.name === 'unknown').value)} tokens had no model name.
          </small>
        )}
        {list.length > 5 && (
          <button
            className="more"
            onClick={() => {
              pause()
              expand(!expanded)
            }}
          >
            {expanded ? 'Show top five' : 'See all ' + list.length + ' models'}
          </button>
        )}
      </div>
    </>
  )
}
function Streak({ s, pause, data }) {
  const [selection, set] = useState(null)
  const selected = selection?.startsWith(String(data.year)) ? selection : s.peak.name
  const dayValue = s.total ? s.days : s.sessionDays
  const dayLabel = (iso, abbr = false) => {
    const n = s.days.get(iso)
    if (n) return (abbr ? compact(n) : integer(n)) + ' tokens'
    return s.sessionDays.get(iso) ? count(s.sessionDays.get(iso), 'session') : 'No activity'
  }
  const month = selected.slice(0, 7),
    day = Number(selected.slice(-2))
  const first = new Date(month + '-01T12:00:00Z')
  const index = first.getUTCMonth()
  const days = new Date(Date.UTC(data.year, index + 1, 0)).getUTCDate()
  const choose = (iso) => {
    pause()
    set(iso)
  }
  function changeMonth(dir) {
    const next = new Date(Date.UTC(data.year, index + dir, 1)).toISOString().slice(0, 7)
    const best = [...dayValue].filter(([k]) => k.startsWith(next)).sort((a, b) => b[1] - a[1])[0]
    choose(best?.[0] || next + '-01')
  }
  return (
    <>
      <div className="chapter-copy">
        <h2>
          {s.streak === 1 ? (
            <>
              {s.days.size} active
              <br />
              {s.days.size === 1 ? 'day' : 'days'}
            </>
          ) : (
            <>
              {s.streak} days
              <br />
              in a row
            </>
          )}
        </h2>
        <p>
          {s.streak === 1 ? (
            s.days.size === 1 ? (
              'You had ' + count(s.sessions, 'session') + ' on ' + dateLabel(s.peak.name) + '.'
            ) : (
              <>
                Your busiest was {dateLabel(s.peak.name)}, with {dayLabel(s.peak.name)}.
              </>
            )
          ) : (
            <>
              Your longest streak ran from {dateLabel(s.start)} to {dateLabel(s.end)}. You used agents on{' '}
              {count(s.days.size, 'day')} this year.
            </>
          )}
        </p>
        <button className="pill" onClick={() => choose(s.peak.name)}>
          {s.days.size === 1 ? 'Jump to' : 'Busiest day ·'} {dateLabel(s.peak.name)}
        </button>
      </div>
      <div className="visual">
        <div className="calendar">
          <div className="rings">
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} />
            ))}
          </div>
          <div className="month-bar">
            <button aria-label="Previous month" disabled={!index} onClick={() => changeMonth(-1)}>
              <ChevronLeft />
            </button>
            <h3>{monthName(month)}</h3>
            <button aria-label="Next month" disabled={index === 11} onClick={() => changeMonth(1)}>
              <ChevronRight />
            </button>
          </div>
          <div className="month-grid" key={month}>
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((v, i) => (
              <span key={i}>{v}</span>
            ))}
            {Array.from({ length: days }, (_, i) => {
              const iso = month + '-' + String(i + 1).padStart(2, '0'),
                n = dayValue.get(iso) || 0
              return (
                <button
                  key={iso}
                  className={s.days.has(iso) ? 'worked' : ''}
                  aria-pressed={i === day - 1}
                  aria-label={dateLabel(iso) + ', ' + dayLabel(iso)}
                  onClick={() => choose(iso)}
                  style={{
                    gridColumn: i ? undefined : first.getUTCDay() + 1,
                    '--pct': 14 + 70 * Math.sqrt(n / s.peak.value) + '%',
                    '--i': i,
                  }}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
          <div className="date-total">
            <b>{dateLabel(selected)}</b>
            <span>{dayLabel(selected, true)}</span>
          </div>
        </div>
      </div>
    </>
  )
}
function Work({ s, pause }) {
  const [idx, set] = useState(0)
  const labels = ['Commands', 'File edits', 'Web searches', 'Subagent tasks']
  const icons = [Terminal, FilePenLine, Search, Bot]
  const hasTools = s.tools.some((t) => t.total)
  const week = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(
    (label, i) => {
      const days = [...(s.total ? s.days : s.sessionDays)].filter(
        ([day]) => new Date(day).getUTCDay() === i,
      )
      return { label, total: days.reduce((sum, [, n]) => sum + n, 0), days: days.length }
    },
  )
  const leader = week.reduce((a, b) => (a.total > b.total ? a : b))
  const selected = s.tools[idx]
  const detail = selected.peak
  return (
    <>
      <div className="chapter-copy">
        {hasTools && s.prompts ? (
          <>
            <h2>
              <em>{integer(s.prompts)}</em>
              <br />
              messages
            </h2>
            <p>
              {s.threads === 1
                ? 'You sent them all in one T3 thread.'
                : 'You sent them across ' + count(s.threads, 'thread') + ' in T3 Code.'}
            </p>
          </>
        ) : hasTools ? (
          <>
            <h2>
              <em>{integer(s.tools.reduce((sum, t) => sum + t.total, 0))}</em>
              <br />
              actions
            </h2>
            <p>Your agents completed these tasks in T3 Code.</p>
          </>
        ) : (
          <>
            <h2 className="fit">
              {leader.label}
              {leader.days === 1 ? '' : 's'}
            </h2>
            <p>
              {s.total
                ? 'Your agents used ' +
                  compact(leader.total) +
                  ' tokens over ' +
                  count(leader.days, leader.label) +
                  '.'
                : s.days.size === 1
                  ? (s.sessions === 1
                      ? 'Your only session fell on a '
                      : 'All ' + count(s.sessions, 'session') + ' fell on a ') +
                    leader.label +
                    '.'
                  : 'You used agents on ' + count(leader.days, leader.label) + ' this year.'}
            </p>
          </>
        )}
      </div>
      <div className="visual">
        <div className="terminal">
          <div className="win-header">
            {hasTools ? (
              <>
                <img src={logoPath('acp')} alt="" />
                T3 Code
              </>
            ) : s.total ? (
              'Tokens by weekday'
            ) : (
              'Active sessions by weekday'
            )}
            <div>
              <i />
              <i />
              <i />
            </div>
          </div>
          {hasTools ? (
            <>
              <div className="term-rows">
                {s.tools.map((t, i) => {
                  const Icon = icons[i]
                  return (
                    <button
                      key={i}
                      aria-pressed={i === idx}
                      onClick={() => {
                        pause()
                        set(i)
                      }}
                    >
                      <Icon />
                      {labels[i]}
                      <strong>{integer(t.total)}</strong>
                    </button>
                  )
                })}
              </div>
              <p className="peak-line" key={idx}>
                {detail
                  ? 'Peak on ' + dateLabel(detail.name) + ' · ' + integer(detail.value)
                  : 'No completed actions'}
                <i />
              </p>
            </>
          ) : (
            <div className="term-rows week">
              {week.map((w) => (
                <div key={w.label} className={w === leader ? 'winner' : ''}>
                  {w.label}
                  <strong>{compact(w.total)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
function Hours({ s, pause, data }) {
  const [selection, choose] = useState(null)
  const [tokens, set] = useState(!s.prompts)
  const isTokens = tokens || !s.prompts
  const values = isTokens ? (s.total ? s.tokenHours : s.sessionHours) : s.hours
  const peak = values.indexOf(Math.max(...values))
  const hour = selection ?? peak
  const change = (h) => {
    pause()
    choose(h)
  }
  const city = data.zone.split('/').at(-1).replaceAll('_', ' ')
  return (
    <>
      <div className="chapter-copy">
        <div className="mode-toggle">
          {!!s.prompts && (
            <button
              aria-pressed={!isTokens}
              onClick={() => {
                set(false)
                change(null)
              }}
            >
              <img src={logoPath('acp')} alt="" />
              T3 messages
            </button>
          )}
          <button
            aria-pressed={isTokens}
            onClick={() => {
              set(true)
              change(null)
            }}
          >
            {s.total ? 'All tokens' : 'First activity'}
          </button>
        </div>
        <h2>
          <em>{hourLabel(hour)}</em>
        </h2>
        <p>
          {isTokens
            ? s.total
              ? 'Your agents used ' + compact(values[hour]) + ' tokens'
              : count(values[hour], 'session') + (values[hour] === 1 ? ' was' : ' were') + ' first seen'
            : 'You sent ' +
              integer(values[hour]) +
              ' of your ' +
              integer(s.prompts) +
              ' T3 messages'}{' '}
          between {hourLabel(hour).replace(' ', '\u00a0')} and{' '}
          {hourLabel(hour + 1).replace(' ', '\u00a0')} ({city}).
        </p>
        {!isTokens && s.withActivity < s.hosts.length && (
          <small>
            Message data from {s.withActivity} of {s.hosts.length} {hosted ? 'sources' : 'environments'}.
          </small>
        )}
        <div className="hour-controls">
          <button className="icon" onClick={() => change((hour + 23) % 24)} aria-label="Earlier hour">
            <ChevronLeft />
          </button>
          <button onClick={() => change(null)}>
            {hour === peak ? 'Your busiest hour' : 'Back to ' + hourLabel(peak)}
          </button>
          <button className="icon" onClick={() => change((hour + 1) % 24)} aria-label="Later hour">
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="visual">
        <Dial values={values} hour={hour} onHour={change} />
      </div>
    </>
  )
}
function Machines({ s, pause, data }) {
  const [bySessions, set] = useState(false)
  const sessions = !s.total || bySessions
  const total = sessions ? s.sessions : s.total
  const hosts = s.hosts.filter((h) => h.sessions || h.value)
  const list = sessions ? [...hosts].sort((a, b) => b.sessions - a.sessions) : hosts
  return (
    <>
      <div className="chapter-copy">
        <h2 className="fit">{count(list.length, hosted ? 'source' : 'machine')}</h2>
        <div className="mode-toggle">
          <button
            disabled={!s.total}
            aria-pressed={!sessions}
            onClick={() => {
              pause()
              set(false)
            }}
          >
            Tokens
          </button>
          <button
            aria-pressed={sessions}
            onClick={() => {
              pause()
              set(true)
            }}
          >
            Sessions
          </button>
        </div>
        <div className="host-list scrollable">
          {list.map((h) => {
            const v = sessions ? h.sessions : h.value
            return (
              <div key={h.id + sessions} className="host">
                <div>
                  <span>{data.hideNames ? 'Device ' + (s.hosts.indexOf(h) + 1) : h.name}</span>
                  <b>{sessions ? integer(v) : compact(v)}</b>
                </div>
                <div className="meter">
                  <i style={{ width: (v * 100) / total + '%' }} />
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="visual">
        <ComputerStack number={hosts.length} />
      </div>
    </>
  )
}
const chapters = [
  ['Cover', 'cream', null],
  ['Tokens', 'cobalt', Tokens],
  ['Agents', 'lime', Agents],
  ['Models', 'lilac', Models],
  ['Streak', 'coral', Streak],
  ['Activity', 'sun', Work],
  ['Hours', 'night', Hours],
  [hosted ? 'Sources' : 'Machines', 'sky', Machines],
  ['Concurrency', 'mint', Concurrency, (s) => s.time?.peak.count > 1],
  ['Agent-hours', 'sun', AgentHours, (s) => s.time?.totalMs > 0],
  ['Handoffs', 'orchid', Handoffs, (s) => s.handoffs.total > 0],
  ['Personality', 'cobalt', Personality],
  ['Keepsake', 'cream', Keepsake],
].map(([name, theme, Component, available]) => ({ name, theme, Component, available }))
export const chaptersFor = (stats) => chapters.filter((c) => !c.available || c.available(stats))
export function Story({ chapter, index, data, ...props }) {
  const { Component, name } = chapter
  return (
    <section className={'stage chapter chapter-' + index + ' chapter-' + name.toLowerCase()}>
      <Component s={data.stats} data={data} {...props} />
    </section>
  )
}
