import React from 'react'
import { ink, blue, lime, red, paper, Spark, Asterisk, Burst, Computer } from './Mascot.jsx'
import { logoPath, providerName } from './data.js'
import { isCustom } from '../server/catalog.js'

function Coin({ x, y, angle = 0, size = 1, color = '#ffda3d', depth = 0.42, face = false }) {
  return (
    <g
      transform={`translate(${x} ${y}) rotate(${angle}) scale(${size})`}
      stroke={ink}
      strokeWidth="5"
      strokeLinejoin="round"
    >
      <path fill={ink} d={`M-140 0v28A140 ${140 * depth} 0 0 0 140 28V0Z`} />
      <g stroke={color} strokeWidth="6">
        {Array.from({ length: 30 }, (_, i) => {
          const a = ((i + 1) * Math.PI) / 31
          const px = 139 * Math.cos(a),
            py = 140 * depth * Math.sin(a)
          return <path key={i} d={`M${px} ${py}v25`} />
        })}
      </g>
      <ellipse rx="140" ry={140 * depth} fill={color} />
      <ellipse rx="121" ry={121 * depth} fill="none" strokeWidth="3" />
      <g transform={`scale(1 ${depth})`} strokeWidth="13" strokeLinecap="square" fill="none">
        {face ? (
          <path d="M-34-48v22M34-48v22M-57 14v15h16v16h17v10h48V45h17V29h16V14" />
        ) : (
          <path d="M-37-29L-71 0l34 29M37-29L71 0 37 29M16-55L-16 55" />
        )}
      </g>
    </g>
  )
}
export function Coins() {
  return (
    <svg aria-hidden="true" viewBox="0 0 640 590" className="poster coins">
      <ellipse cx="325" cy="536" rx="283" ry="25" fill={ink} />
      <g transform="rotate(-5 276 490)">
        {Array.from({ length: 6 }, (_, i) => (
          <g className="drop" style={{ '--i': i }} key={i}>
            <Coin
              x={246 + [5, -11, 12, 2, 16, 0][i]}
              y={466 - 37 * i}
              size={1.18}
              color={i === 3 ? lime : '#ffda3d'}
            />
          </g>
        ))}
      </g>
      <g className="float">
        <Coin x={204} y={141} size={1.13} angle={-22} depth={0.66} color={lime} face />
      </g>
      <g className="float late">
        <Coin x={509} y={204} size={0.8} angle={56} depth={0.44} color={red} />
      </g>
      <g className="drop" style={{ '--i': 6 }}>
        <Coin x={454} y={424} size={0.97} depth={0.91} angle={27} />
      </g>
      <g stroke={paper} strokeWidth="5" fill="none" strokeLinecap="round">
        <path d="M97 229l-32-37M74 242l-23-22M430 246l24 37M453 244l20 23" />
      </g>
      <Spark x={64} y={318} s={1.2} fill={paper} />
      <Spark x={582} y={325} fill={paper} />
      <Spark x={297} y={231} s={0.8} fill={paper} />
      <Spark x={77} y={82} s={0.7} fill={paper} />
      <g className="spin">
        <Asterisk x={385} y={80} fill="#ff785a" />
      </g>
    </svg>
  )
}
export function Logo({ name }) {
  if (logoPath(name))
    return (
      <img
        className={'logo logo-' + (isCustom(name) ? 'custom' : name)}
        src={logoPath(name)}
        alt={providerName(name)}
      />
    )
  return <span>{providerName(name)}</span>
}
export function Record({ agent, rank }) {
  return (
    <div className="record poster">
      <svg viewBox="0 0 640 610" aria-hidden="true">
        <defs>
          <clipPath id="disc">
            <circle r="257" cx="313" cy="310" />
          </clipPath>
        </defs>
        <circle r="270" cx="313" cy="310" fill={ink} />
        <g clipPath="url(#disc)">
          <g className="vinyl-spin">
            <path d="M313 310L0 130L156 0ZM313 310L640 485L476 620Z" fill="#2d2c2b" />
            <path d="M313 310L54 61L77 51ZM313 310L592 555L554 569Z" fill="#474746" />
            <circle r="266" cx="313" cy="310" fill="none" stroke="#3d3b37" strokeWidth="4" />
          </g>
          {Array.from({ length: 24 }, (_, i) => (
            <circle
              key={i}
              r={132 + 5 * i}
              cx="313"
              cy="310"
              fill="none"
              stroke={i % 5 ? '#858581' : ink}
              strokeWidth={i % 5 ? 0.65 : 3}
            />
          ))}
        </g>
        <circle r="132" cx="313" cy="310" stroke={red} strokeWidth="13" fill={paper} />
        <g transform="translate(528 109) rotate(15)">
          <g className="spin">
            <Burst points={18} radius={96} fill={blue} />
          </g>
          <text
            textAnchor="middle"
            y="21"
            fontWeight="900"
            fontSize="70"
            letterSpacing="-4"
            fill={paper}
          >
            #{rank}
          </text>
        </g>
        <Spark x={79} y={92} s={1.1} />
        <Spark x={63} y={515} s={0.8} />
        <g className="spin">
          <Asterisk x={544} y={532} s={1.32} />
        </g>
      </svg>
      <div className="record-label" key={agent}>
        <Logo name={agent} />
      </div>
    </div>
  )
}
export const hourLabel = (h) => (h % 12 || 12) + (h % 24 < 12 ? ' AM' : ' PM')
export function Dial({ values, hour, onHour }) {
  const max = Math.max(...values)
  return (
    <div className="poster dial">
      <svg viewBox="0 0 640 610" aria-hidden="true">
        <Spark x={68} y={148} s={1.2} fill={paper} />
        <Spark x={546} y={510} s={0.87} fill={paper} />
        <Spark x={609} y={408} s={0.5} fill={paper} />
        <Spark x={439} y={75} s={0.66} fill={paper} />
        <g className="spin">
          <Asterisk x={126} y={493} s={0.94} />
        </g>
        <circle cx="320" cy="304" r="205" fill={blue} stroke={paper} strokeWidth="3" />
        {values.map((v, i) => (
          <g key={i} transform={`rotate(${i * 15} 320 304)`}>
            <path
              d={`M320 174V${160 - (100 * v) / max}`}
              strokeWidth="25"
              strokeLinecap="round"
              stroke={i === hour ? red : v === max ? lime : paper}
              className="spoke"
              style={{ '--i': i }}
            />
          </g>
        ))}
        {[0, 6, 12, 18].map((h, i) => (
          <text
            key={i}
            x={[320, 585, 320, 55][i]}
            y={[31, 313, 594, 313][i]}
            fill={paper}
            fontFamily="monospace"
            fontWeight="bold"
            fontSize="24"
            textAnchor="middle"
          >
            {hourLabel(h)}
          </text>
        ))}
        <circle cx="320" cy="304" r="110" fill={lime} stroke={ink} strokeWidth="5" />
        <g transform={`rotate(${hour * 15} 320 304)`}>
          <path d="M320 179l-13 26h26Z" fill={ink} />
        </g>
        <g
          transform={`translate(320 304) rotate(${hour < 7 || hour >= 18 ? -9 : 8})`}
          stroke={ink}
          strokeWidth="10"
          fill="none"
        >
          {hour < 7 || hour >= 18 ? (
            <path d="M-55-26q16 28 32 0m46 0q16 28 32 0" />
          ) : (
            <path d="M-32-46v32M32-46v32" className="eyes" />
          )}
          <path d="M-59 15q59 89 118 0" />
        </g>
      </svg>
      <div
        className="dial-hit"
        aria-label="Activity by hour"
        role="slider"
        tabIndex="0"
        aria-valuemin="0"
        aria-valuemax="23"
        aria-valuenow={hour}
        aria-valuetext={hourLabel(hour)}
        onKeyDown={(e) => {
          if (['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'].includes(e.key)) {
            e.preventDefault()
            e.stopPropagation()
            onHour((hour + (['ArrowLeft', 'ArrowDown'].includes(e.key) ? 23 : 1)) % 24)
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          selectHour(e, onHour)
        }}
        onPointerMove={(e) => {
          if (e.buttons) selectHour(e, onHour)
        }}
      />
    </div>
  )
}
function selectHour(e, change) {
  const r = e.currentTarget.getBoundingClientRect()
  const angle = Math.atan2(e.clientX - r.x - r.width / 2, r.y + r.height / 2 - e.clientY)
  change((Math.round((angle * 12) / Math.PI) + 24) % 24)
}
export function ComputerStack({ number }) {
  return (
    <svg viewBox="0 0 650 600" className="poster stack" aria-hidden="true">
      <ellipse cx="344" cy="556" rx="255" ry="23" fill={ink} />
      <g transform="translate(242 238) skewX(-8) scale(.96)">
        <g className="drop" style={{ '--i': 0 }}>
          <Computer />
        </g>
      </g>
      {number > 1 && (
        <g transform="translate(206 126) rotate(-11) scale(.78)">
          <g className="drop" style={{ '--i': 1 }}>
            <Computer expression="wow" />
          </g>
        </g>
      )}
      {number > 2 && (
        <g transform="translate(134 257) rotate(14) scale(.7)">
          <g className="drop" style={{ '--i': 2 }}>
            <Computer />
          </g>
        </g>
      )}
      <Spark x={76} y={249} />
      <Spark x={557} y={464} s={1.2} />
      <Spark x={596} y={211} s={0.55} />
      <g className="spin">
        <Asterisk x={124} y={134} s={1.3} />
      </g>
      <g transform="translate(512 137) rotate(14)">
        <Burst radius={95} points={14} />
        <text x="0" y="23" textAnchor="middle" fontWeight="900" fontSize="72" letterSpacing="-6">
          ×{number}
        </text>
      </g>
    </svg>
  )
}

// The session-only recap has no token stack to draw.
export function Conversation() {
  return (
    <svg viewBox="0 0 640 590" aria-hidden="true" className="poster">
      <ellipse cx="330" cy="540" fill={ink} rx="219" ry="19" />
      <g stroke={ink} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <g transform="rotate(-9 267 202)">
          <g className="drop" style={{ '--i': 0 }}>
            <path
              d="M116 79H421Q475 79 475 133V264Q475 307 421 307H224L133 369V307H116Q61 307 61 253V133Q61 79 116 79"
              fill={ink}
              transform="translate(9 12)"
            />
            <path
              d="M116 79H421Q475 79 475 133V264Q475 307 421 307H224L133 369V307H116Q61 307 61 253V133Q61 79 116 79"
              fill={paper}
            />
            <path d="M124 173 154 197 124 223M180 225H232" fill="none" strokeWidth="15" />
            <path d="M276 218V168" stroke={red} strokeWidth="17" className="prompt-caret" />
          </g>
        </g>
        <g transform="rotate(8 399 370)">
          <g className="drop" style={{ '--i': 2 }}>
            <path
              d="M263 241H530Q581 241 581 292V405Q581 454 532 454H523V515L432 454H263Q212 454 212 403V292Q212 241 263 241"
              fill={ink}
              transform="translate(10 10)"
            />
            <path
              d="M263 241H530Q581 241 581 292V405Q581 454 532 454H523V515L432 454H263Q212 454 212 403V292Q212 241 263 241"
              fill={lime}
            />
            {[0, 1, 2].map((i) => (
              <circle
                key={i}
                cx={320 + 76 * i}
                cy="346"
                r="19"
                fill={ink}
                className="typing"
                style={{ '--i': i }}
              />
            ))}
          </g>
        </g>
        <path d="M143 417L116 447M170 433L151 478" stroke={paper} fill="none" />
      </g>
      <Spark x={69} y={69} fill={paper} />
      <Spark x={551} y={77} fill={paper} s={0.62} />
      <Spark x={607} y={215} fill={paper} s={0.85} />
      <g className="spin">
        <Asterisk x={522} y={166} s={1.28} fill="#ff785a" />
      </g>
    </svg>
  )
}

export function ArchiveDisk({ year, date, mark }) {
  return (
    <svg viewBox="0 0 640 590" aria-hidden="true" className="poster archive-disk">
      <ellipse cx="322" cy="548" fill={ink} rx="248" ry="18" />
      <g className="float">
        <g
          transform="rotate(-10 320 294)"
          stroke={ink}
          strokeWidth="6"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          <path
            d="M127 63H486L556 130V494Q556 518 532 518H127Q103 518 103 494V87Q103 63 127 63"
            fill={ink}
          />
          <path
            d="M113 46H475L542 113V477Q542 501 518 501H113Q89 501 89 477V70Q89 46 113 46"
            fill={blue}
          />
          <path
            d="M104 262V78Q104 61 119 61H134M104 290V305"
            fill="none"
            stroke={paper}
            strokeWidth="4"
          />
          <path d="M156 46H454V207Q454 224 438 224H171Q156 224 156 207Z" fill="#102b91" />
          <g className="shutter">
            <path d="M200 46H454V207Q454 224 438 224H217Q200 224 200 207Z" fill="#c4d1db" />
            <path
              d="M219 121 289 53H321L206 169V137ZM209 193 346 53H365L218 212H209Z"
              stroke="none"
              fill={paper}
            />
            <rect x="362" y="70" width="59" height="129" fill={ink} rx="5" />
          </g>
          <rect x="113" y="435" width="23" height="29" fill={ink} rx="4" />
          <rect x="497" y="435" width="23" height="29" fill={ink} rx="4" />
          <path d="M155 501V278Q155 261 172 261H460Q477 261 477 278V501Z" fill={paper} />
          <path d="M159 445H473V497H159Z" fill={red} stroke="none" />
          <path d="M176 343H456 M176 412H456" opacity=".45" strokeWidth="3" />
          <g stroke="none" fill={ink} key={date}>
            <text x="186" y="329" fontSize="61" fontWeight="900" letterSpacing="-2">
              {year}
            </text>
            <text x="185" y="402" fontSize="52" fontWeight="780" letterSpacing="-1">
              {date}
            </text>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <rect key={i} x={181 + 13 * i} y="456" width={i % 3 === 0 ? 8 : 4} height="30" />
            ))}
          </g>
          {mark && (
            <g transform="translate(430 310) rotate(24)">
              <circle r="68" fill={ink} cy={6} />
              <circle r="68" fill={paper} />
              <image href={logoPath(mark)} width="86" height="86" x="-43" y="-43" />
            </g>
          )}
        </g>
      </g>
      <Spark x={86} y={83} fill={paper} s={1.55} />
      <Spark x={44} y={221} s={0.8} />
      <Spark x={573} y={478} s={0.94} fill={paper} />
      <g className="spin">
        <Asterisk x={552} y={90} s={1.2} />
      </g>
    </svg>
  )
}
