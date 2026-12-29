import React, { useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Clock3, Layers, ZoomIn, ZoomOut } from 'lucide-react'
import { compact, integer, dateLabel, providerName } from './data.js'
import { AgentMark } from './Agents.jsx'
import { clock, duration, personality } from './work.js'
import { ink, paper, blue, lime, red, Burst, Spark, Computer } from './Mascot.jsx'
import './work.css'

function Pager({ name, index, items, label, select, pause }) {
  const total = items.length
  if (total <= 1) return null
  return (
    <div className="hour-controls">
      <button
        className="icon"
        aria-label={'Previous ' + name}
        onClick={() => select((index + total - 1) % total)}
      >
        <ChevronLeft />
      </button>
      <label className="turn-picker">
        {index + 1} / {total} <ChevronDown />
        <select
          aria-label={'Choose ' + name}
          onFocus={pause}
          value={index}
          onChange={(e) => select(Number(e.target.value))}
        >
          {items.map((item, i) => (
            <option key={i} value={i}>
              {i + 1}. {label(item)}
            </option>
          ))}
        </select>
      </label>
      <button className="icon" aria-label={'Next ' + name} onClick={() => select((index + 1) % total)}>
        <ChevronRight />
      </button>
    </div>
  )
}
const sessionCount = (n) => integer(n) + (n === 1 ? ' session' : ' sessions')

export function Concurrency({ s, pause }) {
  const { peak } = s.time
  const [item, set] = useState(0)
  const [zoomed, zoom] = useState(null)
  const index = item % peak.count
  const page = Math.floor(index / 8) * 8
  const lanes = peak.lanes.slice(page, page + 8)
  const selected = peak.lanes[index]
  // Center the view on the peak. Keep short turns legible even when one
  // long-running session spans almost the entire chart.
  const ranges = peak.lanes.map((l) => Math.max(-l.start, l.end)).sort((a, b) => a - b)
  const full = ranges.at(-1)
  const close = Math.min(full / 2, ranges[Math.floor((ranges.length - 1) / 2)] * 1.5)
  const focused = zoomed ?? close < full / 3
  const extent = focused ? close : full
  const toggle = () => {
    pause()
    zoom(!focused)
  }
  const choose = (i) => {
    pause()
    set(i)
  }
  return (
    <>
      <div className="chapter-copy">
        <h2 className="fit">
          <em>{integer(peak.count)}</em> agents
          <br />
          at once
        </h2>
        <p>
          All open at {clock(peak.at)} on {dateLabel(peak.at.slice(0, 10))}. Pick a bar to see how long
          that session ran.
        </p>
        <Pager
          name="session"
          index={index}
          items={peak.lanes}
          label={(l) => providerName(l.provider) + ' · ' + duration(l.end - l.start)}
          select={choose}
          pause={pause}
        />
      </div>
      <div className="visual">
        <div className="parallel">
          <div className="job-title">
            <Layers />
            At the peak <b>{clock(peak.at)}</b>
            <button
              className="zoom-time"
              aria-label={focused ? 'Show full turns' : 'Zoom in on peak'}
              onClick={toggle}
            >
              {focused ? <ZoomOut /> : <ZoomIn />}
            </button>
          </div>
          <div className="lane-scale">
            <span>−{duration(extent)}</span>
            <span>Peak</span>
            <span>+{duration(extent)}</span>
          </div>
          <div className="lanes" key={page}>
            {lanes.map(({ start, end, provider }, i) => (
              <button
                key={i}
                aria-pressed={page + i === index}
                aria-label={
                  'Session ' +
                  (page + i + 1) +
                  ', ' +
                  providerName(provider) +
                  ', ' +
                  duration(end - start)
                }
                onClick={() => choose(page + i)}
                style={{ '--i': i }}
              >
                <AgentMark name={provider} />
                <span className="lane-track">
                  <i
                    style={{
                      left: Math.max(0, 50 + (start / extent) * 50) + '%',
                      right: Math.max(0, 50 - (end / extent) * 50) + '%',
                      borderRadius:
                        (start < -extent ? '0' : '1em') +
                        ' ' +
                        (end > extent ? '0 0' : '1em 1em') +
                        ' ' +
                        (start < -extent ? '0' : '1em'),
                    }}
                  />
                </span>
              </button>
            ))}
          </div>
          <div className="lane-detail">
            <span>
              {String(index + 1).padStart(2, '0')} · {providerName(selected.provider)}
            </span>
            <strong>{duration(selected.end - selected.start)}</strong>
          </div>
        </div>
      </div>
    </>
  )
}

function amount(ms) {
  if (ms < 1000) return ['<1', 'second']
  const [unit, label] =
    ms >= 36e5 ? [36e5, 'agent-hour'] : ms >= 60000 ? [60000, 'minute'] : [1000, 'second']
  const n = Math.round((ms / unit) * 10) / 10
  return [n.toLocaleString('en-US'), label + (n === 1 ? '' : 's')]
}
export function AgentHours({ s, pause }) {
  const { time } = s
  const [selection, set] = useState('')
  const year = selection === 'year'
  const selected = time.days.find((d) => d.day === selection) || time.days[0]
  const offset = Math.floor(time.days.indexOf(selected) / 5) * 5
  const days = time.days.slice(offset, offset + 5)
  const choose = (day) => {
    pause()
    set(day)
  }
  const [value, unit] = amount(year ? time.totalMs : selected.ms)
  const coverage =
    time.sessions === s.sessions
      ? sessionCount(s.sessions)
      : integer(time.sessions) + ' of ' + sessionCount(s.sessions)
  return (
    <>
      <div className="chapter-copy">
        <div className="mode-toggle">
          <button aria-pressed={!year} onClick={() => choose('')}>
            {!year && selected !== time.days[0] ? dateLabel(selected.day) : 'Busiest day'}
          </button>
          <button aria-pressed={year} onClick={() => choose('year')}>
            Full year
          </button>
        </div>
        <h2 className="fit">
          <em>{value}</em>
          <br />
          {unit}
        </h2>
        <p>
          {year
            ? `With overlaps counted once, your agents ran for ${duration(time.wallMs)} across ${coverage}.`
            : `On ${dateLabel(selected.day)}, ${sessionCount(selected.sessions)} logged ${duration(selected.ms)}. ` +
              (selected.ms > 86400000
                ? 'Parallel sessions can add up to more than a day.'
                : 'Each session contributes its own time.')}
        </p>
        {time.excluded > 0 && (
          <small>
            Left out {integer(time.excluded)} {time.excluded === 1 ? 'turn' : 'turns'} over 3 hours.
          </small>
        )}
      </div>
      <div className="visual">
        <div className="timesheet">
          <div className="sheet-title">
            <Clock3 /> {time.days.length > 1 ? 'Longest days' : 'Time logged'}
            {time.days.length > 5 && (
              <label>
                {offset + 1}–{offset + days.length}
                <ChevronDown />
                <select
                  aria-label="Days by agent time"
                  onFocus={pause}
                  value={selected.day}
                  onChange={(e) => choose(e.target.value)}
                >
                  {time.days.map(({ day, ms }, i) => (
                    <option key={day} value={day}>
                      {i + 1}. {dateLabel(day)} · {duration(ms)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {days.map(({ day, ms }, i) => (
            <button
              key={day}
              onClick={() => choose(day)}
              aria-pressed={!year && day === selected.day}
              style={{ '--i': i, '--width': (ms / time.days[0].ms) * 100 + '%' }}
            >
              <span>{dateLabel(day)}</span>
              <span className="sheet-meter">
                <i />
              </span>
              <strong>{duration(ms)}</strong>
            </button>
          ))}
          <div className="sheet-footer">
            <span>Year total</span>
            <b>{duration(time.totalMs)}</b>
          </div>
        </div>
      </div>
    </>
  )
}

const cableColors = [blue, red, '#00895b', '#8642bc', '#b24800']
const shortModel = (name) => (name.length > 30 ? name.slice(0, 29) + '…' : name)
function ports(pairs, dir) {
  const names = [...new Set(pairs.map((p) => p[dir]))]
  return new Map(
    names.map((name, i) => [
      name,
      202 + (i - (names.length - 1) / 2) * Math.min(112, 314 / Math.max(1, names.length - 1)),
    ]),
  )
}
function Port({ name, x, y, active, direction, choose }) {
  const words = name.split(' ')
  let split = words.length
  if (name.length > 12 && words.length > 1)
    split = words.reduce(
      (best, _, i) =>
        i &&
        Math.abs(words.slice(0, i).join(' ').length - name.length / 2) <
          Math.abs(words.slice(0, best).join(' ').length - name.length / 2)
          ? i
          : best,
      words.length,
    )
  const lines = [words.slice(0, split).join(' '), words.slice(split).join(' ')].filter(Boolean)
  return (
    <g
      transform={'translate(' + x + ' ' + y + ')'}
      className="model-port"
      role="button"
      tabIndex={0}
      aria-pressed={active}
      aria-label={(direction === 'from' ? 'Tasks from ' : 'Tasks to ') + name}
      onClick={choose}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          choose()
        }
      }}
    >
      <rect x="-95" y="-31" width="190" height="62" rx="14" fill={ink} transform="translate(3 4)" />
      <rect
        x="-95"
        y="-31"
        width="190"
        height="62"
        rx="14"
        fill={active ? lime : paper}
        stroke={ink}
        strokeWidth="3.5"
      />
      <title>{name}</title>
      {lines.map((line, i) => (
        <text
          key={i}
          textAnchor="middle"
          fontSize={Math.min(23, 290 / Math.min(21, line.length))}
          y={8 + i * 23 - (lines.length - 1) * 12}
          fontWeight="790"
          fill={ink}
        >
          {line.length > 20 ? line.slice(0, 19) + '…' : line}
        </text>
      ))}
    </g>
  )
}

function PatchBay({ pairs, selected, select }) {
  const from = ports(pairs, 'from'),
    to = ports(pairs, 'to')
  // Draw the selected route last so it's still clear at every crossing.
  const routes = pairs
    .map((p, i) => ({ p, i }))
    .sort((a, b) => Number(a.i === selected) - Number(b.i === selected))
  // When a model has several cables, repeated taps cycle through them.
  function byModel(direction, name) {
    for (let step = 1; step <= pairs.length; step++) {
      const index = (selected + step) % pairs.length
      if (pairs[index][direction] === name) return select(index)
    }
  }
  return (
    <svg className="patchbay" viewBox="0 -33 620 455" role="group" aria-label="Model handoff map">
      <g fill={ink} fontWeight="780" fontSize="21" textAnchor="middle">
        <text x="102" y={Math.min(...from.values()) - 49}>
          Sent by
        </text>
        <text x="514" y={Math.min(...to.values()) - 49}>
          Assigned to
        </text>
      </g>
      {routes.map(({ p, i }) => {
        const a = from.get(p.from),
          b = to.get(p.to)
        const d = 'M190 ' + a + ' C305 ' + a + ' 312 ' + b + ' 420 ' + b
        const on = i === selected
        const width = 9 + 11 * Math.sqrt(p.count / pairs[0].count)
        return (
          <g key={i} onClick={() => select(i)} className="cable" aria-hidden="true">
            <path d={d} stroke={ink} strokeWidth={width + 6} />
            <path d={d} stroke={cableColors[i]} strokeWidth={width} />
            {on && (
              <path className="pulse" stroke={paper} strokeWidth="4" strokeDasharray="7 15" d={d} />
            )}
            <path d={d} stroke="transparent" strokeWidth="32" />
          </g>
        )
      })}
      {[...from].map(([name, y]) => (
        <Port
          key={'s' + name}
          name={name}
          x={102}
          y={y}
          active={name === pairs[selected].from}
          direction="from"
          choose={() => byModel('from', name)}
        />
      ))}
      {[...to].map(([name, y]) => (
        <Port
          key={'t' + name}
          name={name}
          x={514}
          y={y}
          active={name === pairs[selected].to}
          direction="to"
          choose={() => byModel('to', name)}
        />
      ))}
      {routes.map(({ p, i }) => {
        const y = (from.get(p.from) + to.get(p.to)) / 2
        return (
          i === selected && (
            <g key={i} transform={'translate(305 ' + y + ')'}>
              <rect x="-43" y="-22" width="86" height="44" rx="22" fill={ink} />
              <text
                y="8"
                x="-10"
                fontWeight="840"
                fontSize={p.count >= 1000 ? 16 : 23}
                fill={paper}
                textAnchor="middle"
              >
                {p.count > 9999 ? compact(p.count) : integer(p.count)}
              </text>
              <path
                d="M12 0H30M22 -8L30 0L22 8"
                stroke={lime}
                fill="none"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          )
        )
      })}
    </svg>
  )
}

export function Handoffs({ s, pause }) {
  const { total, pairs } = s.handoffs
  const [item, set] = useState(0)
  const index = item % pairs.length
  const pair = pairs[index]
  const page = Math.floor(index / 5) * 5
  const choose = (i) => {
    pause()
    set(i)
  }
  return (
    <>
      <div className="chapter-copy">
        <h2 className="fit">
          <em>{integer(total)}</em>
          <br />
          {total === 1 ? 'handoff' : 'handoffs'}
        </h2>
        <p>
          <b title={pair.from}>{shortModel(pair.from)}</b> sent {integer(pair.count)}{' '}
          {pair.count === 1 ? 'task' : 'tasks'} to <b title={pair.to}>{shortModel(pair.to)}</b>.
        </p>
        {pair.reported > 0 && (
          <small>
            {integer(pair.completed)} of {integer(pair.reported)} completed
            {pair.reported === pair.count ? '.' : ' with a known outcome.'}
          </small>
        )}
        <Pager
          name="model pair"
          index={index}
          items={pairs}
          label={(p) => p.from + ' to ' + p.to + ' · ' + integer(p.count)}
          select={choose}
          pause={pause}
        />
      </div>
      <div className="visual">
        <PatchBay
          pairs={pairs.slice(page, page + 5)}
          selected={index - page}
          select={(i) => choose(page + i)}
        />
      </div>
    </>
  )
}

function Insignia({ style }) {
  return (
    <svg viewBox="0 0 560 520" className="insignia" aria-hidden="true">
      <g stroke={ink} strokeLinejoin="round" strokeWidth="6">
        <path d="M174 301L85 467L163 449L194 511L288 345L365 509L402 446L472 465L378 297Z" fill={red} />
        <path
          d="M188 331L127 436M228 369L176 458M373 344L422 432M335 376L380 456"
          stroke={paper}
          strokeWidth="8"
        />
        <Burst x={288} y={239} points={21} radius={219} inner={0.91} fill={ink} />
        <Burst x={280} y={229} points={21} radius={219} inner={0.91} fill={lime} strokeWidth={5} />
        <circle cx="280" cy="229" r="173" fill={paper} strokeWidth={4} />
        <circle cx="280" cy="229" r="185" fill="none" strokeWidth={4} strokeDasharray="6 12" />
        <circle cx="280" cy="229" r="150" fill={style === 'moon' ? ink : '#a4dcff'} strokeWidth={3} />
      </g>
      <g className="badge-face">
        <g transform="translate(176 142) rotate(6) skewX(-8) scale(.65)">
          <Computer />
          {style === 'flight' && (
            <g stroke={ink} strokeWidth="10" strokeLinejoin="round">
              <path d="M-9 142C-25 -71 247 -75 268 128" fill="none" strokeWidth="26" />
              <path d="M-9 142C-25 -71 247 -75 268 128" fill="none" stroke={red} strokeWidth="11" />
              {[-29, 243].map((x) => (
                <rect key={x} x={x} y="89" width="51" height="105" rx="22" fill={red} />
              ))}
              <path d="M269 170Q268 243 179 228" fill="none" strokeWidth="13" />
              <rect x="140" y="211" width="59" height="30" rx="13" fill={lime} />
            </g>
          )}
          {style === 'crown' && (
            <g transform="translate(29 -64) rotate(-9)" stroke={ink} strokeWidth="7">
              <path fill="#ffce47" d="M0 0L62 41L95 -32L131 40L193 -3L177 85H18Z" />
              <circle cx="98" cy="49" r="13" fill={red} />
            </g>
          )}
          {style === 'moon' && (
            <g transform="translate(0 -85)" stroke={ink} strokeWidth="7">
              <path d="M0 107Q139 -67 309 12Q203 0 223 107Z" fill="#c4a9ff" />
              <rect y="80" width="247" height="47" rx="20" fill={paper} />
              <circle cx="316" cy="17" r="27" fill={paper} />
            </g>
          )}
          {style === 'sun' && (
            <g stroke={ink} strokeWidth="7">
              <path d="M35 8C40 -145 257 -126 272 8Z" fill={red} />
              <path d="M272 8Q122 30 -35 33L35 -1Z" fill="#ffce47" />
            </g>
          )}
        </g>
      </g>
      <g className="badge-sparks">
        <Spark x={67} y={63} s={1.65} fill={paper} />
        <Spark x={511} y={137} s={1.45} fill={lime} />
        <Spark x={501} y={366} s={1.85} fill={paper} />
        <Spark x={41} y={294} s={1.2} fill={lime} />
      </g>
    </svg>
  )
}
export function Personality({ s, pause }) {
  const title = personality(s)
  const [plays, replay] = useState(0)
  return (
    <>
      <div className="chapter-copy">
        <h2 className="fit">
          {title.first}
          <br />
          <em>{title.second}</em>
        </h2>
        <p>{title.reason}</p>
      </div>
      <div className="visual">
        <button
          className="badge"
          aria-label="Replay badge animation"
          onClick={() => {
            pause()
            replay((n) => n + 1)
          }}
        >
          <Insignia key={plays} style={title.style} />
        </button>
      </div>
    </>
  )
}
