import React from 'react'
import { Runner, ink, blue, paper, lime, Burst, Spark } from './Mascot.jsx'
import { compact, dateLabel, integer, modelLabel, providerName } from './data.js'
import { hourLabel } from './Illustrations.jsx'
import { busiest, duration, personality } from './work.js'

const number = (n) => (n > 99999 ? compact(n) : integer(n))

function Field({ x, y, label, value, width }) {
  const letters = Array.from(value)
  const limit = width > 180 ? 23 : 15
  const text = letters.length > limit ? letters.slice(0, limit - 1).join('') + '…' : value
  const ems = Array.from(text).reduce(
    (sum, c) => sum + (/[WM@%…]|[^\x00-\x7f]/.test(c) ? 1.06 : /[A-Z]/.test(c) ? 0.77 : 0.64),
    0,
  )
  return (
    <g transform={'translate(' + x + ' ' + y + ')'}>
      <text fontSize="15.5" fontWeight="575" opacity=".8">
        {label}
      </text>
      <text y="29" fontSize={Math.min(25, width / ems)} fontWeight="820" letterSpacing="-.6">
        {text}
      </text>
    </g>
  )
}

function Months({ s, fg, accent }) {
  const months = Array(12).fill(0)
  for (const [day, value] of s.days) months[Number(day.slice(5, 7)) - 1] += s.total ? value : 1
  const max = Math.max(...months)
  return (
    <g transform="translate(22 465)">
      <text fontWeight="740" fontSize="15.5">
        {s.total ? 'Monthly tokens' : 'Active days by month'}
      </text>
      <text x="436" fontWeight="660" fontSize="15.5" textAnchor="end">
        {s.prompts ? 'Peak T3 hour' : s.total ? 'Peak token hour' : 'Peak start hour'} ·{' '}
        {hourLabel(busiest(s).hour)}
      </text>
      {months.map((n, i) => {
        const h = n ? Math.max(5, (54 * n) / max) : 2
        return (
          <g key={i} transform={'translate(' + i * 36.84 + ' 66)'}>
            <rect
              y={-h}
              width="30"
              height={h}
              fill={max === n ? accent : fg}
              opacity={n ? 1 : 0.22}
              rx={Math.min(4, h / 2)}
            />
            <text x="15" y="19" textAnchor="middle" fontSize="14" fontWeight="685">
              {'JFMAMJJASOND'[i]}
            </text>
          </g>
        )
      })}
    </g>
  )
}

// Everything inside the SVG also goes into the exported PNG. Keep it
// independent of app styles, device labels, file names and external images.
export function RecapCard({ s, data, dark, cardRef }) {
  const { year, zone, demo } = data
  const background = dark ? '#15152b' : paper
  const fg = dark ? paper : ink
  const accent = dark ? lime : blue
  const title = personality(s)
  const model =
    s.models.find((m) => m.name !== 'unknown' && m.value)?.name ||
    (!s.total &&
      s.models.filter((m) => m.name !== 'unknown').length === 1 &&
      s.models.find((m) => m.name !== 'unknown')?.name)
  const value = compact(s.total || s.sessions)
  const unit = s.total ? 'tokens' : s.sessions === 1 ? 'session' : 'sessions'
  const facts = [
    s.total ? ['Sessions', number(s.sessions)] : ['Recorded tokens', 'Unavailable'],
    ['Active days', integer(s.days.size)],
    ['Best streak', s.streak + (s.streak === 1 ? ' day' : ' days')],
    s.time?.totalMs ? ['Agent time', duration(s.time.totalMs)] : ['Busiest day', dateLabel(s.peak.name)],
    s.time
      ? ['Peak overlap', number(s.time.peak.count) + (s.time.peak.count === 1 ? ' agent' : ' agents')]
      : s.prompts
        ? ['T3 messages', number(s.prompts)]
        : ['Agents', integer(s.agents.length)],
    s.handoffs.total
      ? ['Handoffs', number(s.handoffs.total)]
      : s.time?.totalMs
        ? ['Longest day', duration(s.time.days[0].ms)]
        : ['Models', integer(s.models.filter((m) => m.name !== 'unknown').length)],
  ]
  return (
    <svg
      viewBox="0 0 480 600"
      ref={cardRef}
      xmlns="http://www.w3.org/2000/svg"
      fontFamily="Inter, Arial, sans-serif"
      fill={fg}
      role="img"
      aria-label={year + ' recap card'}
    >
      <rect width="480" height="600" fill={background} />
      <g fill={accent}>
        <path d="M23 22L52 15L50 25L20 32ZM26 32L49 27L48 36L23 41Z" />
        <text x="61" y="37" fontWeight="865" fontSize="23" letterSpacing="-.6">
          Agent Wrapped
        </text>
        <text x="458" y="37" fontWeight="875" fontSize="23" letterSpacing="-.4" textAnchor="end">
          {year}
        </text>
      </g>
      <g fontSize="48" fontWeight="900" letterSpacing="-1.1" wordSpacing="2">
        <text x="20" y="99">
          {title.first}
        </text>
        <text x="20" y="144">
          {title.second}
        </text>
      </g>
      <Burst x={363} y={100} radius={65} points={15} fill={dark ? '#a584ff' : lime} strokeWidth={2} />
      <Spark x={273} y={58} s={0.57} fill={accent} />
      <Spark x={434} y={143} s={0.48} fill={accent} />
      <g transform="translate(273 18) scale(.249)">
        <Runner />
      </g>
      <rect x="0" y="177" width="480" height="68" fill={accent} />
      <text
        x="21"
        y="228"
        fontSize={Math.min(51, 715 / (value.length + unit.length + 1))}
        fontWeight="880"
        letterSpacing="-1.3"
        fill={background}
      >
        {value} {unit}
      </text>
      <Field
        x={22}
        y={270}
        width={188}
        label={data.focus ? 'Agent' : 'Top agent'}
        value={providerName(s.agents[0].name)}
      />
      <Field
        x={226}
        y={270}
        width={232}
        label={s.total ? 'Top model' : 'Model'}
        value={model ? modelLabel(model) : 'Unreported'}
      />
      <path
        d="M22 313H458M22 377H458M22 442H458M22 565H458"
        stroke={fg}
        strokeOpacity=".36"
        strokeWidth="1.5"
      />
      {facts.map(([label, v], i) => (
        <Field
          key={i}
          x={22 + (i % 3) * 150}
          y={335 + Math.floor(i / 3) * 65}
          label={label}
          value={v}
          width={136}
        />
      ))}
      <Months s={s} fg={fg} accent={accent} />
      <text x="22" y="587" fontWeight="610" fontSize="13">
        {demo ? 'Unofficial recap · Demo' : 'Unofficial recap'}
      </text>
      <text x="458" y="587" textAnchor="end" fontWeight="610" fontSize="13">
        {zone.replaceAll('_', ' ')}
      </text>
    </svg>
  )
}
