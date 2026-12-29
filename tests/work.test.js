import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { recap } from '../server/calendar.js'
import { publicScan } from '../server/companion.js'
import { format } from '../server/catalog.js'
import { sessionProviders, validate } from '../server/snapshot.js'
import { blankFile, hash, recordSpan, recordHandoff } from '../server/readers/common.mjs'
import { codex, linkCodexSpawns, readSession } from '../server/readers/session.mjs'
import { readT3 } from '../server/readers/t3.mjs'
import { summarize } from '../src/data.js'
import { clock, duration, personality } from '../src/work.js'

const hour = 3600000
const start = Date.parse('2026-01-01T00:00Z')
const file = (provider = 'codex', source = provider) => blankFile(hash(source), provider, source)
const snapshot = (id, ...files) => ({
  format,
  id,
  files,
  activity: null,
  readAt: new Date().toISOString(),
  unreadable: 0,
  legacy: 0,
  unchanged: [],
})
const summary = (scans, zone = 'UTC', focus) => {
  const r = recap(scans, 2026, zone, focus)
  return focus ? summarize(r.focused, r.focusedWork) : summarize(r.reports, r.work)
}
const add = (f, sid, from, to, tid) => recordSpan(f, sid, tid, start + from * hour, start + to * hour)

test('peak measures actual overlaps across computers and merges mirrors without double counting', () => {
  const a = file(),
    b = file('claude'),
    c = file('codex', 't3:turns')
  add(a, 'one', 0, 2, 'first')
  add(a, 'one', 1, 3, 'another')
  add(a, 'one', 4, 5, 'last')
  add(b, 'two', 2, 4)
  add(b, 'three', 4, 5)
  add(c, 'one', 0, 2.1, 'first')
  add(c, 'one', 0.5, 1.1, 'nested')
  const first = snapshot('source1', a)
  const second = { ...snapshot('source2', b), turnFiles: [c] }
  const scans = [first, second, { ...structuredClone(first), id: 'source3' }]
  const s = summary(scans)
  assert.equal(s.sessions, 3)
  assert.equal(s.time.sessions, 3)
  assert.equal(s.time.totalMs, 7 * hour)
  assert.equal(s.time.wallMs, 5 * hour)
  assert.equal(s.time.peak.count, 2)
  assert.equal(s.time.peak.at, '2026-01-01 02:00')
  assert.deepEqual(
    s.time.peak.lanes.map((l) => l.provider),
    ['codex', 'claude'],
  )
  assert.deepEqual(s.time, summary(scans.reverse()).time)
  assert.equal(summary(scans, 'UTC', 'codex').time.peak.count, 1)
  assert.equal(summary(scans, 'UTC', 'claude').time.totalMs, 3 * hour)
  assert.doesNotMatch(JSON.stringify(s.time), new RegExp(hash('codex/one')))
})

test('local New Year clips intervals in both the worker and the one-year companion payload', () => {
  const f = file()
  const year = 365 * 24
  add(f, 'old', 3, 5)
  add(f, 'first', 4, 6)
  add(f, 'last', year + 4, year + 6)
  add(f, 'new', year + 5, year + 6)
  recordHandoff(f, start + 4 * hour, 'a', 'private-old', 'other')
  recordHandoff(f, start + 5 * hour, 'b', 'alpha', 'beta')
  recordHandoff(f, start + (year + 5) * hour, 'c', 'private-new', 'other')
  const scan = validate(snapshot('source1', f))
  const zone = 'America/New_York'
  const clean = publicScan(scan, 2026, zone)
  const stats = summary([scan], zone)
  assert.deepEqual(stats.time.days, [
    { day: '2026-01-01', ms: hour, sessions: 1 },
    { day: '2026-12-31', ms: hour, sessions: 1 },
  ])
  assert.deepEqual(
    clean.files[0].spans.map((r) => r.slice(0, 2)),
    [
      [start + 5 * hour, start + 6 * hour],
      [start + (year + 4) * hour, start + (year + 5) * hour],
    ],
  )
  assert.doesNotMatch(JSON.stringify(clean), /private-/)
  assert.equal(stats.handoffs.total, 1)
  assert.deepEqual(summary([clean], zone).time, stats.time)
  assert.equal(publicScan(scan, 2026, zone, true).files[0].spans.length, 4)
  assert.equal(summary([scan], 'UTC').time.totalMs, 4 * hour)
})

test('day totals split at the correct local midnight even when clocks skip or repeat an hour', () => {
  const f = file()
  for (const [a, b] of [
    ['2026-03-08T04:30Z', '2026-03-09T04:30Z'],
    ['2026-11-01T03:30Z', '2026-11-02T05:30Z'],
  ]) {
    for (let at = Date.parse(a); at < Date.parse(b); at += 2 * hour)
      recordSpan(f, 'same', at, at, Math.min(at + 2 * hour, Date.parse(b)))
  }
  const { time } = summary([snapshot('source1', f)], 'America/New_York')
  assert.equal(time.totalMs, 50 * hour)
  assert.deepEqual(
    time.days.slice(0, 2).map((d) => [d.day, d.ms / hour]),
    [
      ['2026-11-01', 25],
      ['2026-03-08', 23],
    ],
  )
  assert.equal(
    time.days.reduce((n, d) => n + d.ms, 0),
    time.totalMs,
  )
  const other = file()
  add(other, 'one', 17.75, 19)
  assert.deepEqual(
    summary([snapshot('source2', other)], 'Asia/Kathmandu').time.days.map((d) => d.ms / hour),
    [0.75, 0.5],
  )
})

test('long turns keep their recorded overlap but never inflate agent-hours, even after clipping', () => {
  const f = file()
  add(f, 'old', -4, 1)
  add(f, 'normal', 0, 3)
  const scan = snapshot('source1', f)
  const { time } = summary([scan])
  assert.equal(time.peak.count, 2)
  assert.equal(time.totalMs, 3 * hour)
  assert.equal(time.excluded, 1)
  assert.deepEqual(summary([publicScan(scan, 2026, 'UTC')]).time, time)
})

test('handoffs require two distinct named models, deduplicate tasks and follow the sending agent', () => {
  const f = file('claude'),
    b = file('codex')
  recordHandoff(f, start, '1', 'claude-opus-4-6', 'gpt-5')
  recordHandoff(f, start, '2', 'anthropic/claude-opus-4-6', 'gpt-5')
  recordHandoff(f, start, '3', 'claude-opus-4-6', 'anthropic/claude-opus-4-6')
  recordHandoff(f, start, '4', 'gpt-5', 'gpt-5')
  recordHandoff(f, start, '5', undefined, 'gpt-5')
  recordHandoff(b, start, '6', 'gpt-5', 'claude-opus-4-6')
  const scans = [snapshot('source1', f, b), snapshot('source2', structuredClone(f))]
  const s = summary(scans)
  assert.equal(s.handoffs.total, 3)
  assert.deepEqual(s.handoffs.pairs[0], { from: 'Claude Opus 4.6', to: 'GPT-5', count: 2 })
  assert.equal(summary(scans, 'UTC', 'codex').handoffs.total, 1)
  assert.equal(s.time, null)
  assert.deepEqual(summary([]).handoffs, { total: 0, pairs: [] })
})

test('malformed spans and tasks are rejected while older files remain usable', () => {
  const scan = snapshot('source1', file())
  validate(scan)
  for (const fields of [
    { spans: [[start, start, hash('s'), hash('t')]] },
    { spans: [[start, start + 1, 'private-id', hash('t')]] },
    { spans: [[start, start + 1, hash('s'), hash('t'), 'extra']] },
    { handoffs: [[start, 'plain', 'src', 'dst']] },
    { handoffs: [[start, hash('s'), 'bad\nmodel', 'dst']] },
    { handoffs: [[start, hash('s'), 'src', 'x'.repeat(181)]] },
  ])
    assert.throws(() => validate(snapshot('source1', { ...file(), ...fields })), /Invalid scan/)
})

test('timing in another year does not suppress independent T3 work in the recap year', () => {
  const native = file(),
    t3 = file('codex', 't3:unlinked')
  add(native, 'a', -3, -2)
  add(t3, 'b', 0, 1)
  const scan = { ...snapshot('source1', native), turnFiles: [t3] }
  assert.equal(summary([scan]).time.totalMs, hour)
  assert.deepEqual(summary([scan]).time, summary([publicScan(scan, 2026, 'UTC')]).time)
  add(native, 'a', 0, 0.5)
  assert.equal(summary([scan]).time.totalMs, hour / 2)
})

test('titles use the selected activity, with a stable priority and a reason', () => {
  const a = file()
  for (let i = 0; i < 4; i++) add(a, 'one', i * 24, i * 24 + 1)
  const s = summary([snapshot('source1', a)])
  assert.equal(personality(s).second, 'Owl')
  s.sessionHours[0] = 0
  s.sessionHours[5] = 1
  assert.equal(personality(s).second, 'Bird')
  s.streak = 30
  assert.equal(personality(s).second, 'Runner')
  s.handoffs = { total: 10, pairs: [{}] }
  assert.equal(personality(s).second, 'Captain')
  s.time.peak.count = 8
  assert.equal(personality(s).second, 'Controller')
  assert.match(personality(s).reason, /8 agents/)
  assert.equal(clock('2026-01-01 00:09'), '12:09 AM')
  assert.equal(clock('2026-01-01 12:09'), '12:09 PM')
  assert.equal(duration(50 * hour + 53 * 60000), '50h 53m')
})

test('Codex links only a named spawn to its one active parent and deduplicates a T3 mirror', async (t) => {
  const links = new Map(),
    files = []
  async function read(id, model, at, ms, parent) {
    const f = file()
    const turn_id = 'private-turn-' + id
    const source = parent && { subagent: { thread_spawn: { parent_thread_id: parent } } }
    await codex(
      [
        { type: 'session_meta', timestamp: at, payload: { id, source } },
        { type: 'event_msg', timestamp: at, payload: { type: 'task_started', turn_id } },
        { type: 'turn_context', timestamp: at, payload: { turn_id, model } },
        { type: 'event_msg', timestamp: at + ms, payload: { type: 'task_complete', turn_id } },
      ],
      f,
      links,
    )
    files.push(f)
  }
  await read('private-child', 'beta', start + 1000, 2000, 'private-parent')
  await read('private-parent', 'alpha', start, 5000)
  await read('private-same', 'alpha', start + 2500, 500, 'private-parent')
  await read('private-late', 'gamma', start + 5000, 1000, 'private-parent')
  await read('private-missing', 'gamma', start + 500, 1000, 'private-other')
  linkCodexSpawns(links)
  const scan = snapshot('source1', ...files)
  const native = summary([scan]).handoffs
  assert.equal(native.total, 1)
  assert.deepEqual(native.pairs[0], { from: 'Alpha', to: 'Beta', count: 1, reported: 1, completed: 1 })
  const dir = await mkdtemp(join(tmpdir(), 'aw-spawn-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const path = join(dir, 'statev2.sqlite'),
    db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE orchestration_v2_projection_runs(run_id,provider,provider_instance_id,payload_json);
    CREATE TABLE orchestration_v2_projection_subagents(subagent_id,run_id,status,completed_at,payload_json,driver,origin,child_thread_id);
    CREATE TABLE orchestration_v2_projection_threads(thread_id,active_provider_thread_id);
    CREATE TABLE orchestration_v2_projection_provider_threads(provider_thread_id,payload_json);
    INSERT INTO orchestration_v2_projection_runs VALUES ('run','codex','c','{"modelSelection":{"model":"alpha"}}');
    INSERT INTO orchestration_v2_projection_subagents VALUES ('private-id','run','completed',${start + 3000},'{"model":"beta"}','codex','provider_native','t');
    INSERT INTO orchestration_v2_projection_threads VALUES ('t','pt');
    INSERT INTO orchestration_v2_projection_provider_threads VALUES ('pt','{"nativeThreadRef":{"nativeId":"private-child"}}');
  `)
  db.close()
  readT3(scan, path)
  validate(scan)
  assert.equal(scan.turnFiles[0].handoffs.length, 1)
  assert.deepEqual(sessionProviders({ ...scan, files: [] }), [])
  assert.deepEqual(summary([scan]).handoffs, native)
  assert.doesNotMatch(JSON.stringify(scan), /private-/)
})

test('a restored Codex fork uses original timing and discards its copied history', async () => {
  const links = new Map(),
    child = file(),
    parent = file()
  const event = (time, type, id, fields = {}) => ({
    type: 'event_msg',
    timestamp: time,
    payload: { type, turn_id: id, ...fields },
  })
  const context = (id, model) => ({ type: 'turn_context', payload: { turn_id: id, model } })
  await codex(
    [
      { type: 'session_meta', timestamp: start, payload: { id: 'root' } },
      event(start, 'task_started', 'previous'),
      event(start + 1000, 'task_complete', 'previous'),
      event(start + 2000, 'task_started', 'outgoing'),
      context('outgoing', 'first'),
      event(start + 30000, 'task_complete', 'outgoing'),
    ],
    parent,
    links,
  )
  const copiedAt = start + 6000
  await codex(
    [
      {
        type: 'session_meta',
        timestamp: copiedAt,
        payload: {
          timestamp: start + 5500,
          id: 'child',
          source: { subagent: { thread_spawn: { parent_thread_id: 'root' } } },
        },
      },
      event(copiedAt, 'task_started', 'previous'),
      event(copiedAt + 1, 'task_complete', 'previous'),
      event(copiedAt + 2, 'task_started', 'other', { started_at: start / 1000 }),
      event(copiedAt + 3, 'task_complete', 'other', {
        completed_at: start / 1000 + 1,
        duration_ms: 1000,
      }),
      event(copiedAt + 4, 'task_started', 'incoming', { started_at: start / 1000 + 18 }),
      context('incoming', 'second'),
      event(copiedAt + 4, 'task_complete', 'incoming', {
        completed_at: start / 1000 + 22,
        duration_ms: 4000,
      }),
    ],
    child,
    links,
  )
  linkCodexSpawns(links)
  assert.deepEqual(
    child.spans.map((r) => r.slice(0, 2)),
    [[start + 18000, start + 22000]],
  )
  const s = summary([snapshot('source1', parent, child)])
  assert.equal(s.time.peak.count, 2)
  assert.equal(s.time.totalMs, 33000)
  assert.equal(s.handoffs.total, 1)
})

test('native timing comes only from measured turns and explicit model relationships', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'aw-spans-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  async function read(provider, source, ...rows) {
    const path = join(dir, provider + '.jsonl')
    await writeFile(path, rows.map((r) => JSON.stringify(r)).join('\n'))
    const [f] = await readSession(path, { key: hash(provider), provider, source })
    validate(snapshot('source1', f))
    assert.doesNotMatch(JSON.stringify(f), /secret|session-name/)
    return f
  }
  const session = 'session-name'
  const codex = await read(
    'codex',
    'codex',
    { type: 'session_meta', timestamp: start, payload: { id: session } },
    { type: 'event_msg', timestamp: start, payload: { type: 'task_started', turn_id: 'a' } },
    {
      type: 'event_msg',
      timestamp: start + 1000,
      payload: { type: 'task_complete', turn_id: 'a', last_agent_message: 'secret' },
    },
    {
      type: 'event_msg',
      timestamp: start + 2000,
      payload: { type: 'task_complete', turn_id: 'b', duration_ms: 500 },
    },
    {
      type: 'event_msg',
      timestamp: start + 3000,
      payload: { type: 'task_started', turn_id: 'unfinished' },
    },
    {
      type: 'event_msg',
      timestamp: start + hour,
      payload: { type: 'turn_aborted', turn_id: 'different' },
    },
  )
  assert.deepEqual(
    codex.spans.map(([a, b]) => b - a),
    [1000, 500],
  )
  const claude = await read(
    'claude',
    'claude',
    {
      type: 'system',
      subtype: 'turn_duration',
      sessionId: session,
      timestamp: start + 5000,
      uuid: 'a',
      durationMs: 1500,
    },
    { type: 'user', timestamp: start + hour, message: 'secret' },
  )
  assert.equal(claude.spans[0][0], start + 3500)
  const cli = await read(
    'copilot',
    'copilot:cli',
    { type: 'assistant.turn_start', timestamp: start, data: { turnId: 'a' } },
    { type: 'assistant.turn_end', timestamp: start + 2000, data: { turnId: 'a' } },
  )
  assert.equal(cli.spans[0][1] - cli.spans[0][0], 2000)
  const trace = await read('copilot', 'copilot:otel', {
    timestamp: start,
    startTime: start,
    endTime: start + 1730,
    spanId: 'private-call',
    attributes: { 'gen_ai.operation.name': 'chat', 'gen_ai.conversation.id': session },
  })
  assert.equal(trace.spans[0][1] - trace.spans[0][0], 1730)
  assert.equal(trace.events.length, 0)
  const generic = await read(
    'custom:Extra',
    'records',
    {
      sessionId: session,
      requestId: 'a',
      startedAt: start,
      completedAt: start + 2000,
      parentModel: 'first',
      model: 'second',
      totalTokens: 60,
    },
    { sessionId: session, timestamp: start + 60000, model: 'another', totalTokens: 100 },
  )
  const s = summary([snapshot('source1', generic)])
  assert.equal(s.total, 160)
  assert.equal(s.handoffs.total, 1)
  assert.equal(s.time.totalMs, 2000)
})

test('T3 reads actual parent and child models without exposing text or counting a mirrored Codex turn twice', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'aw-t3-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const path = join(dir, 'statev2.sqlite')
  const db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE orchestration_v2_projection_provider_threads(provider_thread_id,driver,provider_instance_id,payload_json);
    CREATE TABLE orchestration_v2_projection_provider_turns(provider_turn_id,provider_thread_id,started_at,completed_at,status,payload_json);
    INSERT INTO orchestration_v2_projection_provider_threads VALUES ('t','codex','i','{"nativeThreadRef":{"nativeId":"private-name"}}');
    INSERT INTO orchestration_v2_projection_provider_turns VALUES ('one','t',${start},${start + 6000},'completed','{"nativeTurnRef":{"nativeId":"private-key"}}');
    CREATE TABLE orchestration_v2_projection_runs(run_id,provider,payload_json);
    CREATE TABLE orchestration_v2_projection_subagents(subagent_id,run_id,status,completed_at,payload_json);
    INSERT INTO orchestration_v2_projection_runs VALUES ('run','codex','{"modelSelection":{"model":"gpt-5"}}');
    INSERT INTO orchestration_v2_projection_subagents VALUES
      ('private-task','run','completed',${start},'{"model":"fallback","executedModel":"claude-opus-4-6","prompt":"private-prompt"}'),
      ('bad','run','failed',${start},'{"model":"beta"}'),
      ('missing','run','completed',${start},'{"result":"private-result"}'),
      ('same','run','completed',${start},'{"model":"gpt-5"}');
  `)
  db.close()
  const direct = file()
  recordSpan(direct, 'private-name', 'private-key', start, start + 5000)
  const snap = snapshot('source1', direct)
  readT3(snap, path)
  validate(snap)
  assert.doesNotMatch(JSON.stringify(snap), /private-|fallback/)
  const s = summary([snap])
  assert.deepEqual(s.handoffs.pairs, [
    { from: 'GPT-5', to: 'Beta', count: 1, reported: 1, completed: 0 },
    { from: 'GPT-5', to: 'Claude Opus 4.6', count: 1, reported: 1, completed: 1 },
  ])
  assert.equal(s.time.totalMs, 5000)
  assert.equal(s.time.peak.count, 1)
  assert.equal(s.sessions, 1)
})
