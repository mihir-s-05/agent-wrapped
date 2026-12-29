import React, { useState, useEffect, useRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw, Info, ShieldCheck } from 'lucide-react'
import './theme.css'
import './slides.css'
import './agents.css'
import { AgentButton, AgentLibrary } from './Agents.jsx'
import { providerName, scanStatus } from './data.js'
import { hosted } from './preferences.js'
import { FileSources } from './pages/Files.jsx'
import { Companion } from './companion/Companion.jsx'
import { useRecap } from './useRecap.js'
import { Wordmark, EnvironmentButton, CalendarSettings, Sources, About } from './Controls.jsx'
import { Mascot } from './Mascot.jsx'
import { Story, chaptersFor } from './Story.jsx'

const chapterMs = 10_000

function Cover({ data, start, open }) {
  const [requested, setRequested] = useState(false)
  const welcome = hosted && !data.sources.length
  const noUsage = !data.stats.sessions
  const unavailable = data.active.some((s) => !s.info)
  const canPlay = !noUsage && !unavailable && !data.issue
  const waiting = requested && data.loading
  const pending = data.active.filter((s) => s.loading && !s.info)
  const otherYears = noUsage && data.years.length && !unavailable && data.ready.length && !data.issue
  const empty = noUsage && !otherYears && !data.issue && !unavailable && data.ready.length
  const fallback = data.focus && noUsage ? 'agents' : otherYears ? 'calendar' : empty ? 'add' : 'sources'
  const label =
    data.focus && noUsage
      ? 'Choose agents'
      : otherYears
        ? 'Choose a year'
        : empty
          ? 'Add an agent'
          : hosted
            ? 'Choose files'
            : 'Choose sources'
  function launch() {
    if (data.loading) {
      setRequested(!requested)
    } else if (canPlay) start()
    else open(fallback)
  }
  useEffect(() => {
    if (!requested || data.loading) return
    setRequested(false)
    if (canPlay) start()
    else open(fallback)
  }, [requested, data.loading, canPlay])
  function demo() {
    setRequested(true)
    data.setFocus(null)
    data.tryDemo(data.year).catch((err) => {
      setRequested(false)
      data.setIssue(err.message)
    })
  }
  return (
    <section className="cover stage">
      <div className="cover-copy">
        <h1>
          Your year
          <br />
          in{' '}
          <span>
            agents.
            <svg viewBox="0 0 400 62" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <filter id="chalk" x="-10%" y="-30%" width="120%" height="160%">
                  <feTurbulence type="fractalNoise" baseFrequency=".47" numOctaves="3" result="n" />
                  <feDisplacementMap
                    in="SourceGraphic"
                    in2="n"
                    scale="6"
                    xChannelSelector="R"
                    yChannelSelector="G"
                  />
                </filter>
              </defs>
              <g filter="url(#chalk)" stroke="var(--blue)" fill="none" strokeLinecap="round">
                <path className="draw" d="M10 41Q154 7 389 11M41 56Q159 29 352 29" strokeWidth="10" />
                <path className="draw" d="M6 44Q160 11 391 12M42 57Q197 27 362 30" strokeWidth="3" />
              </g>
            </svg>
          </span>
        </h1>
        {welcome ? (
          <div className="cover-actions">
            <button className="primary play" onClick={() => open('sources')}>
              Make my recap <ArrowRight />
            </button>
            <button className="demo-link" disabled={data.busy} onClick={demo}>
              <Play fill="currentColor" />
              {data.busy ? 'Loading…' : 'Play demo'}
            </button>
            <p className="cover-status">
              <ShieldCheck />
              {data.issue || 'Your files stay on this device.'}
            </p>
          </div>
        ) : (
          <button className="primary play" onClick={launch}>
            {waiting ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
            {waiting ? 'Cancel wait' : !data.loading && !canPlay ? label : 'Play my recap'}
          </button>
        )}
        {waiting && !hosted && (
          <button
            className="status-link"
            onClick={() => {
              setRequested(false)
              open('sources')
            }}
          >
            {!data.listing
              ? 'Finding your computers…'
              : data.ready.length === data.active.length
                ? 'Adding up your year…'
                : pending.length === 1 && pending[0].progress
                  ? scanStatus(pending[0].progress)
                  : `Reading sessions · ${data.ready.length} of ${data.active.length} ready`}
          </button>
        )}
        {!welcome && !data.loading && !canPlay && (
          <p className="cover-status">
            {data.issue ||
              (data.focus && noUsage
                ? 'No ' + providerName(data.focus) + ' sessions in this selection.'
                : '') ||
              (!data.active.length
                ? hosted
                  ? 'Choose session files to include.'
                  : 'Select a computer to get started.'
                : unavailable
                  ? 'Some computers haven’t returned a scan.'
                  : otherYears
                    ? 'No sessions found for ' + data.year + '.'
                    : 'No sessions found. Choose a log or add a session by hand.')}
          </p>
        )}
      </div>
      <Mascot year={data.year} onYear={() => open('calendar')} />
    </section>
  )
}
function Footer({ chapters, index, playing, setPlaying, move, open, data }) {
  const lastChapter = chapters.length - 1
  return (
    <footer>
      <div className="transport">
        <span className="counter">
          {String(index + 1).padStart(2, '0')} / {String(chapters.length).padStart(2, '0')}
        </span>
        <nav className="progress" aria-label="Recap chapters">
          {chapters.map(({ name }, i) => (
            <button
              key={name}
              title={name}
              aria-label={name}
              aria-current={index === i ? 'step' : undefined}
              onClick={() => move(i)}
              className={`${i <= index ? 'filled' : ''} ${i === index && index > 0 && index < lastChapter ? 'timed' : ''}`}
            >
              <span>
                <i style={{ animationPlayState: playing ? 'running' : 'paused' }} />
              </span>
            </button>
          ))}
        </nav>
        <div className="arrows">
          {index > 0 && index < lastChapter && (
            <button
              className="icon"
              aria-label={playing ? 'Pause recap' : 'Resume recap'}
              onClick={() => setPlaying(!playing)}
            >
              {playing ? (
                <Pause size={21} fill="currentColor" />
              ) : (
                <Play size={21} fill="currentColor" />
              )}
            </button>
          )}
          <button className="icon" aria-label="Previous chapter" onClick={() => move(index - 1)}>
            <ArrowLeft />
          </button>
          <button
            className="icon"
            aria-label={index === lastChapter ? 'Start over' : 'Next chapter'}
            onClick={() => move(index + 1)}
          >
            {index === lastChapter ? <RotateCcw /> : <ArrowRight />}
          </button>
        </div>
      </div>
      <div className="footnote">
        <button onClick={() => open('about')}>
          <Info size={13} />
          Unofficial
          <span className="long-note"> · Not affiliated with T3 Code or the model providers</span>
        </button>
        <button onClick={() => open('calendar')}>
          {data.year} · {data.zone.replaceAll('_', ' ')}
        </button>
      </div>
    </footer>
  )
}

function App() {
  const data = useRecap()
  const chapters = chaptersFor(data.stats)
  const lastChapter = chapters.length - 1
  // Optional chapters come and go when the source selection changes.
  const [current, setCurrent] = useState('Cover')
  const index = Math.max(
    0,
    chapters.findIndex((c) => c.name === current),
  )
  const [playing, setPlaying] = useState(false)
  const [modal, open] = useState(null)
  const [hidden, setHidden] = useState(document.hidden)
  const startTouch = useRef()
  const remaining = useRef(chapterMs)
  const active = playing && !modal && !hidden && !data.loading
  const move = useCallback(
    (to, auto = playing) => {
      const next = (to + chapters.length) % chapters.length
      if (
        next > 0 &&
        (data.loading || !data.stats.sessions || data.active.length !== data.ready.length)
      ) {
        open(
          data.focus && !data.stats.sessions
            ? 'agents'
            : !data.loading && data.active.length && data.ready.length === data.active.length
              ? 'calendar'
              : 'sources',
        )
        return
      }
      setCurrent(chapters[next].name)
      setPlaying(auto && next > 0 && next < lastChapter)
    },
    [data, playing, chapters, lastChapter],
  )
  useEffect(() => {
    function update() {
      setHidden(document.hidden)
    }
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  useEffect(() => {
    remaining.current = chapterMs
  }, [index])
  useEffect(() => {
    if (!active) return
    const start = performance.now()
    const id = setTimeout(() => move(index + 1, true), remaining.current)
    return () => {
      clearTimeout(id)
      remaining.current = Math.max(0, remaining.current - (performance.now() - start))
    }
  }, [active, index])
  useEffect(() => {
    const key = (e) => {
      if (
        modal ||
        e.target.closest?.('dialog') ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)
      )
        return
      if (e.key === 'ArrowRight') move(index + 1)
      else if (e.key === 'ArrowLeft') move(index - 1)
      else if (e.key === 'Home') move(0)
      else if (e.key === 'End') move(chapters.length - 1)
      else if (e.code === 'Space' && !e.target.closest('button,a,summary')) {
        e.preventDefault()
        if (index === 0 || index === lastChapter) move(1, true)
        else setPlaying(!playing)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  useEffect(() => {
    if (!data.loading && (!data.stats.sessions || !index) && current !== 'Cover') move(0)
  }, [data.loading, data.stats.sessions, index, current])
  const stage = data.stats.sessions ? index : 0
  return (
    <main
      className={'app ' + chapters[stage].theme}
      aria-busy={data.loading}
      style={{ '--duration': chapterMs + 'ms' }}
      onTouchStart={(e) => {
        startTouch.current =
          modal || e.target.closest('dialog,input,select,button,a,.scrollable,.dial-hit,.patchbay')
            ? null
            : e.touches[0]
      }}
      onTouchEnd={(e) => {
        const p = startTouch.current,
          q = e.changedTouches[0]
        if (!p || modal) return
        const dx = q.clientX - p.clientX
        if (Math.abs(dx) > 55 && Math.abs(dx) > 1.5 * Math.abs(q.clientY - p.clientY))
          move(index + (dx < 0 ? 1 : -1))
        startTouch.current = null
      }}
    >
      <div className="shell">
        <header>
          <Wordmark onClick={() => move(0)} />
          <div className="header-actions">
            <AgentButton data={data} open={() => open('agents')} />
            <EnvironmentButton
              data={data}
              open={() => {
                if (hosted && data.demo) {
                  data.clear()
                  data.setFocus(null)
                  move(0)
                } else open('sources')
              }}
            />
          </div>
        </header>
        <div className="viewport" key={chapters[stage].name + (data.focus ?? 'all')} aria-live="polite">
          {stage === 0 ? (
            <Cover data={data} open={open} start={() => move(1, true)} />
          ) : (
            <Story
              chapter={chapters[stage]}
              index={stage}
              data={data}
              open={open}
              pause={() => setPlaying(false)}
              replay={() => move(1, true)}
            />
          )}
        </div>
        <Footer
          chapters={chapters}
          index={stage}
          playing={active}
          setPlaying={setPlaying}
          move={move}
          open={open}
          data={data}
        />
      </div>
      {(modal === 'agents' || modal === 'add') && (
        <AgentLibrary
          data={data}
          startAdding={modal === 'add'}
          onClose={() => open(null)}
          choose={(name) => {
            setPlaying(false)
            data.setFocus(name)
            setCurrent('Cover')
            open(null)
          }}
        />
      )}
      {modal === 'sources' &&
        (hosted ? (
          <FileSources
            data={data}
            onClose={() => open(null)}
            go={() => open('calendar')}
            add={() => open('add')}
            start={() => {
              open(null)
              move(1, true)
            }}
          />
        ) : (
          <Sources data={data} onClose={() => open(null)} go={() => open('calendar')} />
        ))}
      {modal === 'calendar' && <CalendarSettings data={data} onClose={() => open(null)} />}
      {modal === 'about' && <About onClose={() => open(null)} />}
    </main>
  )
}
const root = createRoot(document.getElementById('root'))
root.render(!hosted && location.pathname === '/connect' ? <Companion /> : <App />)

if (!hosted) {
  // Drop the UI and its worker even when the browser keeps a page alive for
  // back/forward navigation. Going back starts a new document and scan.
  window.addEventListener('pagehide', () => root.unmount(), { once: true })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload()
  })
}
