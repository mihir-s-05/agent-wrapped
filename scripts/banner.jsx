import React from 'react'
import { Runner, Spark, ink, paper, blue, lime, red } from '../src/Mascot.jsx'

export const width = 1280
export const height = 420

function Title({ y, fill, children }) {
  return (
    <g
      transform={`translate(0 ${y})`}
      stroke={ink}
      strokeLinejoin="round"
      strokeWidth="7"
      paintOrder="stroke"
    >
      <text x="5" y="8" fill={ink}>
        {children}
      </text>
      <text fill={fill}>{children}</text>
    </g>
  )
}

export function Banner({ claude, chatgpt }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
    >
      <rect width={width} height={height} fill={blue} />
      <circle cx="1112" cy="224" r="356" fill={lime} stroke={ink} strokeWidth="5" />
      <g fill="none" stroke={ink} strokeWidth="2.3">
        {[291, 302, 313, 324, 335].map((r) => (
          <circle key={r} cx="1112" cy="224" r={r} />
        ))}
      </g>
      <g
        transform="translate(81 185) rotate(-5) skewX(-9)"
        fontFamily="Inter"
        fontWeight="900"
        fontSize="149"
        letterSpacing="-6"
      >
        <Title y={-6} fill={paper}>
          Agent
        </Title>
        <Title y={154} fill={lime}>
          Wrapped
        </Title>
      </g>
      <path
        transform="translate(0 5)"
        fill={paper}
        d="M190 396Q369 345 692 329Q701 329 699 336Q699 340 691 341Q477 357 190 396Z M343 398Q494 365 662 359Q672 363 662 367Q509 375 343 398Z"
      />
      <Spark x={67} y={66} s={0.78} fill={lime} />
      <Spark x={687} y={134} s={0.66} fill={paper} />
      <image href={claude} x="555" y="35" width="104" height="104" />
      <g transform="translate(760 -4) scale(.639)">
        <Runner />
      </g>
      <Spark x={852} y={223} s={0.56} />
      <image href={chatgpt} x="1124" y="7" width="150" height="150" />
      <Spark x={981} y={332} s={0.9} fill={red} />
    </svg>
  )
}
