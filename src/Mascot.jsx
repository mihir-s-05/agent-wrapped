import React, { useState } from 'react'
export const ink = '#0b0b0a',
  paper = '#fffaf0',
  blue = '#2148ff',
  lime = '#dcfa14',
  red = '#ff543e'
export function Burst({
  x = 0,
  y = 0,
  radius = 100,
  points = 16,
  inner = 0.76,
  fill = lime,
  stroke = ink,
  strokeWidth = 4,
}) {
  const coords = Array.from({ length: points * 2 }, (_, i) => {
    const a = (Math.PI * i) / points,
      r = i % 2 ? radius * inner : radius
    return [x + Math.cos(a) * r, y + Math.sin(a) * r].join(',')
  }).join(' ')
  return (
    <polygon
      points={coords}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinejoin="miter"
    />
  )
}
export function Spark({ x, y, s = 1, fill = ink }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      fill={fill}
      stroke="none"
      d="M0 -25C3 -7 6 -4 24 0C6 3 4 7 0 25C-4 7 -7 4 -24 0C-7 -4 -3 -7 0 -25Z"
    />
  )
}
export function Asterisk({ x, y, s = 1, fill = red }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s}) rotate(10)`} fill={fill} stroke="none">
      {[0, 60, 120].map((a) => (
        <path key={a} transform={`rotate(${a})`} d="M-7-35H7L5 35H-8Z" />
      ))}
    </g>
  )
}
function LeftGlove() {
  return (
    <g className="left-glove" fill={paper} strokeWidth="5">
      <path d="M111 201Q95 211 109 226C120 241 149 240 165 228Q180 217 169 203Z" />
      <path d="M167 220C151 233 124 224 111 209C87 184 101 156 124 144Q143 127 164 128C183 122 204 145 198 160Q218 173 202 194C193 207 181 213 167 220Z" />
      <path
        d="M119 178C121 183 126 186 132 188M127 186C126 202 151 209 159 193Q168 179 141 158M160 188Q167 191 174 184M162 144Q179 150 180 163M198 160Q182 154 171 172Q162 187 181 189Q189 190 194 184"
        strokeWidth="4"
        fill="none"
      />
      <path d="M107 200Q112 208 121 211" fill="none" strokeWidth="3" />
    </g>
  )
}
function RightGlove() {
  return (
    <g className="right-glove" fill={paper} strokeWidth="5">
      <path d="M570 313C561 320 558 340 580 344L618 327Q630 309 612 301Q600 295 570 313Z" />
      <path d="M618 316Q639 318 650 346C657 364 651 390 638 393Q630 414 610 410C598 427 577 419 573 404Q552 401 551 383Q527 366 560 342L579 330Z" />
      <path
        d="M585 341Q606 336 615 320M575 343Q561 352 554 362Q548 370 559 380M551 383Q554 371 566 374Q575 376 578 387M596 355l7 14M608 348l8 15M619 342l8 13"
        fill="none"
        strokeWidth="4"
      />
      <path d="M577 336Q588 338 597 333" strokeWidth="3" />
    </g>
  )
}
function BackShoe() {
  return (
    <g className="back-shoe" strokeWidth="5" fill={paper}>
      <path d="M480 461Q475 436 499 431Q512 412 540 426Q559 414 571 434C583 454 568 475 583 502C599 535 609 558 598 579C587 601 546 604 529 593Q507 583 507 549C506 531 492 508 483 494Z" />
      <path
        d="M541 425C575 438 552 474 573 514C594 556 602 594 549 597M546 428Q527 438 527 454M520 426Q511 434 510 450M566 447Q572 467 565 486"
        fill="none"
        strokeWidth="3.5"
      />
      <path d="M483 446Q483 432 499 436Q521 440 521 472Q521 496 494 506Q476 511 472 492Z" />
      <path d="M478 450Q503 443 507 466Q510 491 486 495L470 489Z" fill={ink} />
      <path d="M510 508Q533 501 556 472L564 497Q545 514 519 525Z" fill={ink} />
      <path d="M508 544C522 531 546 522 566 531Q588 548 577 573Q557 593 528 581Q508 573 508 544Z" />
      <path
        d="M517 553Q530 533 558 537M525 564l1 1M540 553l1 1M538 566l1 1M550 562l1 1M561 559l1 1"
        fill="none"
        strokeWidth="2.8"
      />
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={496 + 4 * i}
          y={493 + 11 * i}
          width={39 + 2 * i}
          height="10"
          rx="5"
          strokeWidth="3.4"
          transform={`rotate(-22 ${512 + i * 4} ${500 + i * 11})`}
        />
      ))}
      <path
        d="M541 478q-2-18 8-26M568 531Q546 525 526 537"
        fill="none"
        strokeWidth="2.8"
        strokeDasharray="3 6"
      />
    </g>
  )
}
function FrontShoe() {
  return (
    <g className="front-shoe" strokeWidth="5" fill={paper}>
      <path d="M182 445C208 402 249 430 245 459C244 471 237 480 226 491Q239 536 204 565L64 475C74 424 122 412 166 449Z" />
      <path
        d="M198 439Q200 420 176 407C158 397 144 406 149 419C154 431 184 432 192 449L199 459L207 449Q198 431 179 424Q156 416 160 413Q171 407 187 424Z"
        strokeWidth="3.5"
      />
      <path d="M221 423Q244 428 245 458Q239 492 219 490Q225 452 197 443Q198 430 221 423Z" />
      <path d="M191 453Q216 433 227 480Q227 515 206 527L172 464Z" fill={ink} />
      <path d="M192 473L209 458L215 469L202 488M200 500L220 482L218 495L205 514" stroke="none" />
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={146 + i * 13}
          y={441 + i * 4}
          width="11"
          height={32 + 2 * i}
          rx="6"
          strokeWidth="3.6"
          transform={`rotate(-34 ${150 + 13 * i} ${453 + i * 4})`}
        />
      ))}
      <path d="M49 459Q78 392 140 429Q161 442 175 479L84 477Z" />
      <path
        d="M74 443Q102 404 143 442M103 436h1M111 448h1M122 439h1M130 450h1M140 444h1M144 456h1"
        fill="none"
        strokeWidth="2.4"
      />
      <path d="M45 456C74 421 152 449 196 506C238 561 199 618 158 606Q118 597 75 553Q18 494 45 456Z" />
      <path
        d="M41 463C73 425 143 459 185 511C225 559 195 620 153 605C119 593 98 577 71 547C43 516 24 483 41 463Z"
        strokeWidth="3.2"
      />
      <path
        d="M48 470C65 447 114 459 155 497Q219 555 175 591Q155 604 111 570Q27 501 48 470Z"
        strokeWidth="4"
      />
      <clipPath id="sole">
        <path d="M49 470C65 447 114 459 155 497Q219 555 175 591Q155 604 111 570Q27 501 49 470Z" />
      </clipPath>
      <g clipPath="url(#sole)" fill="none" strokeWidth="4">
        <g transform="rotate(40 118 522)">
          {Array.from({ length: 14 }, (_, i) => (
            <path
              key={i}
              transform={`translate(${15 + i * 15} 476)`}
              d="M0 -8l10 18-10 18 10 18-10 18 10 18-10 18"
            />
          ))}
        </g>
      </g>
    </g>
  )
}
export function Computer({ expression = 'smile' }) {
  return (
    <g stroke={ink} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
      <path fill={ink} d="M17 265L37 315Q40 324 55 325L258 331Q289 330 303 316L340 278Z" />
      <path d="M24 273V310Q24 317 36 317H263L341 290V258Z" fill="#1236c9" />
      <path
        d="M252 0Q269 0 279 9L343 74Q352 82 352 95V264Q352 277 336 284L274 307Q259 311 252 303L214 265Z"
        fill="#1739e7"
      />
      <path d="M280 15L274 299" strokeWidth="2.5" />
      <path d="M257 11L330 84Q337 92 337 98V278" fill="none" strokeWidth="2" stroke="#4267ff" />
      <rect x="0" y="0" width="266" height="290" rx="22" fill={blue} />
      <path d="M11 85V27Q11 11 27 11H196" fill="none" stroke="#5072ff" strokeWidth="3" />
      <rect x="21" y="27" width="224" height="174" rx="12" fill="#122fbc" strokeWidth="4" />
      <path d="M25 31L42 51L230 53L242 32Q240 27 227 27H38Z" fill={ink} strokeWidth="3" />
      <path d="M24 197L45 180H221L242 197Z" fill="#4c68ff" strokeWidth="3" />
      <path
        d="M40 53Q44 42 54 41Q133 33 220 42Q234 44 235 57Q240 113 234 172Q233 186 220 187Q127 193 52 186Q39 184 38 170Q32 112 40 53Z"
        fill={ink}
        stroke={paper}
        strokeWidth="3.6"
      />
      <g fill={paper} stroke="none">
        <g className="eyes">
          <path d="M88 75h15v6h4v22h-4v7H88v-7h-4V81h4ZM159 75h15v6h4v22h-4v7h-15v-7h-4V81h4Z" />
        </g>
        {expression === 'smile' ? (
          <path d="M76 126h15v13H76zm15 13h15v12H91zm15 12h51v12h-51zm51-12h15v12h-15zm15-13h15v13h-15Z" />
        ) : (
          <path d="M110 129h43v12h-43zm0 12h12v14h-12zm31 0h12v14h-12zm-31 14h43v12h-43Z" />
        )}
      </g>
      <rect x="115" y="240" width="118" height="8" rx="2" stroke="none" fill={ink} />
      <path d="M204 237H234V251H204Z" fill="#0e2ebd" strokeWidth="4" />
      <circle cx="40" cy="244" r="5" fill={lime} strokeWidth="3" />
      {Array.from({ length: 7 }, (_, i) => (
        <path key={i} d={`M292 ${191 + 12 * i}l43 -16`} fill="none" strokeWidth="5" />
      ))}
    </g>
  )
}
export function Runner({ surprised = false }) {
  return (
    <g stroke={ink} strokeLinejoin="round" strokeLinecap="round" fill="none">
      <ellipse
        className="shadow"
        cx="327"
        cy="601"
        rx="263"
        ry="15"
        fill={ink}
        transform="rotate(-2 327 601)"
      />
      <g className="runner">
        <g className="back-leg">
          <path d="M375 376Q395 505 493 471" strokeWidth="45" />
          <BackShoe />
        </g>
        <g className="left-arm">
          <path d="M232 294Q110 304 138 206" strokeWidth="38" />
          <LeftGlove />
        </g>
        <g className="case">
          <g transform="translate(245 66) rotate(8) skewX(-7) scale(.956 .98)">
            <Computer expression={surprised ? 'wow' : 'smile'} />
          </g>
          <g className="right-arm">
            <path d="M470 261Q557 201 590 316" strokeWidth="35" />
            <RightGlove />
          </g>
        </g>
        <g className="front-leg">
          <path d="M313 382Q272 372 218 448" strokeWidth="45" />
          <FrontShoe />
        </g>
      </g>
      <g className="speed" fill={ink} stroke="none">
        <path d="M611 463Q620 455 704 431Q711 431 707 435ZM607 477Q629 466 688 458Q696 458 688 462ZM605 490L666 481Q671 482 665 485Z" />
      </g>
    </g>
  )
}
export function Mascot({ year, onYear }) {
  const [jump, setJump] = useState(false)
  return (
    <div className="art">
      <button className="year" onClick={onYear} aria-label={'Choose recap year, ' + year}>
        <svg viewBox="0 0 264 230">
          <g transform="translate(132 115) scale(1 .855) rotate(-5)">
            <Burst radius={124} inner={0.77} points={16} strokeWidth={4} />
          </g>
          <text
            x="132"
            y="139"
            textAnchor="middle"
            fill={ink}
            fontWeight="950"
            fontSize="69"
            letterSpacing="-4.5"
          >
            {year}
          </text>
        </svg>
      </button>
      <svg
        className={'mascot' + (jump ? ' boing' : '')}
        viewBox="0 0 720 640"
        role="img"
        aria-label="A grinning blue computer in running shoes"
        onAnimationEnd={(e) => {
          if (e.animationName === 'jump') setJump(false)
        }}
      >
        <Spark x={198} y={57} s={0.83} />
        <Spark x={117} y={358} s={0.66} />
        <Spark x={641} y={543} s={0.78} />
        <g className="spin">
          <Asterisk x={335} y={518} s={1.03} />
        </g>
        <Runner surprised={jump} />
      </svg>
      <button
        aria-label="Make the computer jump"
        className="jump-trigger"
        onClick={() => {
          if (jump) return
          setJump(true)
          setTimeout(() => setJump(false), 850)
        }}
      />
    </div>
  )
}
