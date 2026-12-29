import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, mkdir, readFile, writeFile } from 'node:fs/promises'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { DatabaseSync } from 'node:sqlite'
import { codex, claude, codexTokens } from '../server/scanner.mjs'
import { readerCount, readFiles } from '../server/read-files.mjs'
import { info, receiveScan, unpack, validate } from '../server/collect.js'
import { recap } from '../server/calendar.js'
import { summarize } from '../src/data.js'
import { run, sshAliases, routesFor, matchRoute } from '../server/discovery.js'
const stamp = '2026-10-12T23:30:11Z'
const usage = {
  input_tokens: 100,
  output_tokens: 20,
  cached_input_tokens: 40,
  cache_write_input_tokens: 5,
  reasoning_output_tokens: 10,
}
const meta = { type: 'session_meta', payload: { id: 's1' } }
const context = { type: 'turn_context', payload: { model: 'gpt-5.5' } }
const ledger = { type: 'token_usage_record', timestamp: stamp, payload: { response_id: 'resp1', usage } }
const notice = {
  type: 'event_msg',
  timestamp: stamp,
  payload: { type: 'token_count', info: { last_token_usage: usage, total_token_usage: usage } },
}
const file = (provider) => ({ provider, events: [], invalid: 0, inconsistent: 0 })

test('worker count fits the history, CPU and memory budget', () => {
  const gb = 1024 ** 3
  assert.equal(readerCount(1, 4 * gb, 16, 32 * gb), 0)
  assert.equal(readerCount(30, 1024, 16, 32 * gb), 0)
  assert.equal(readerCount(30, 4 * gb, 2, 32 * gb), 0)
  assert.equal(readerCount(30, 4 * gb, 16, 2 * gb), 0)
  assert.equal(readerCount(30, 4 * gb, 16, 4 * gb), 2)
  assert.equal(readerCount(30, 4 * gb, 5, 32 * gb), 4)
  assert.equal(readerCount(3000, 40 * gb, 32, 64 * gb), 6)
})

test('parallel and in-process scans agree on forks, split lines and compressed logs', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-readers-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const start = Date.parse(stamp)
  const turn = (turn_id, model, from, to) => [
    { type: 'event_msg', timestamp: start + from, payload: { type: 'task_started', turn_id } },
    { type: 'turn_context', payload: { turn_id, model } },
    { type: 'event_msg', timestamp: start + to, payload: { type: 'task_complete', turn_id } },
  ]
  const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\r\n')
  const parent = join(dir, 'parent.jsonl')
  const child = join(dir, 'child.jsonl.ZST')
  const body = {
    timestamp: stamp,
    type: 'response_item',
    payload: { type: 'token_count', content: 'private-' + 'a'.repeat(2 * 1024 * 1024) },
  }
  // The real token marker is beyond both the header and the first chunk.
  const split = { ...notice, payload: { padding: '界'.repeat(200000), ...notice.payload } }
  const completed = {
    timestamp: stamp,
    ordinal: 12,
    type: 'event_msg',
    payload: { type: 'item_completed', item: body.payload },
  }
  await writeFile(
    parent,
    jsonl([meta, body, completed, ...turn('private-turn', 'alpha', 0, 5000), split, body]),
  )
  await writeFile(
    child,
    zstdCompressSync(
      Buffer.from(
        jsonl([
          {
            type: 'session_meta',
            timestamp: start + 1000,
            payload: {
              id: 'private-child',
              source: { subagent: { thread_spawn: { parent_thread_id: 's1' } } },
            },
          },
          ...turn('private-turn', 'alpha', 1000, 1100),
          ...turn('private-next', 'beta', 1500, 3000),
        ]),
      ),
    ),
  )
  const spec = { provider: 'codex', source: 'codex' }
  const entries = new Map([
    [child, spec],
    [parent, spec],
  ])
  async function run(count) {
    const report = { files: [], unreadable: 0 }
    await readFiles(entries, report, () => {}, { chooseReaders: () => count })
    return report
  }
  const processed = new Set()
  const watch = (worker) => worker.on('message', () => processed.add(worker))
  process.on('worker', watch)
  t.after(() => process.off('worker', watch))
  const scan = await run(2)
  assert.equal(processed.size, 2)
  assert.deepEqual(scan, await run(0))
  assert.equal(scan.unreadable, 0)
  const [fork, original] = scan.files
  assert.equal(fork.compressed, true)
  assert.equal(fork.spans.length, 1)
  assert.deepEqual(fork.handoffs[0].slice(2), ['alpha', 'beta', 1])
  assert.equal(original.events.length, 1)
  assert.deepEqual(original.events[0].slice(3), ['alpha', 55, 40, 5, 20])
  assert.equal(original.invalid, 0)
  assert.doesNotMatch(JSON.stringify(scan), /private-|\.jsonl/)
})

test('a small archive that expands beyond the worker buffer falls back to streaming', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-archive-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const large = join(dir, 'large.jsonl.zst')
  const small = join(dir, 'small.jsonl.zst')
  const item = {
    timestamp: stamp,
    ordinal: 1,
    type: 'response_item',
    payload: { content: 'a'.repeat(17 * 1024 * 1024) },
  }
  await writeFile(large, zstdCompressSync(JSON.stringify(item) + '\n' + JSON.stringify(ledger)))
  await writeFile(small, zstdCompressSync(JSON.stringify(ledger)))
  const spec = { provider: 'codex', source: 'codex' }
  const report = { files: [], unreadable: 0 }
  await readFiles(
    new Map([
      [large, spec],
      [small, spec],
    ]),
    report,
    () => {},
    { chooseReaders: () => 2 },
  )
  assert.equal(report.unreadable, 0)
  assert.deepEqual(
    report.files.map((f) => [f.events.length, f.invalid]),
    [
      [1, 0],
      [1, 0],
    ],
  )
})

test('workers can exit mid-read without losing or duplicating files', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-fallback-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const entries = new Map()
  for (const name of ['a', 'b', 'c']) {
    const path = join(dir, name + '.jsonl')
    await writeFile(path, JSON.stringify(ledger))
    entries.set(path, { provider: 'codex', source: 'codex' })
  }
  const stop = (worker) => worker.terminate()
  process.on('worker', stop)
  t.after(() => process.off('worker', stop))
  const report = { files: [], unreadable: 0 }
  await readFiles(entries, report, () => {}, { chooseReaders: () => 2 })
  assert.equal(report.unreadable, 0)
  assert.equal(report.files.length, 3)
  assert.equal(new Set(report.files.map((f) => f.key)).size, 3)
  assert.equal(report.files.flatMap((f) => f.events).length, 3)
})

test('a retry picks up a newly readable file and counts permanent failures once', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-retry-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const delayed = join(dir, 'delayed.jsonl')
  const broken = join(dir, 'broken.jsonl.zst')
  await writeFile(broken, 'bad archive')
  const entries = new Map([
    [delayed, { provider: 'codex', source: 'records' }],
    [broken, { provider: 'codex', source: 'codex' }],
  ])
  const report = { files: [], unreadable: 0 }
  const counts = []
  await readFiles(
    entries,
    report,
    () => {
      writeFileSync(delayed, JSON.stringify({ type: 'response_item', timestamp: stamp, usage }))
    },
    { progress: (done, total) => counts.push([done, total]) },
  )
  assert.deepEqual(counts, [
    [0, 2],
    [1, 2],
    [2, 2],
  ])
  assert.equal(report.unreadable, 1)
  assert.equal(report.files.length, 1)
  assert.equal(report.files[0].events.length, 1)
})

test('live scan restores streamed and inline files exactly like an offline export', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-live-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = join(dir, '.codex', 'sessions')
  await mkdir(root, { recursive: true })
  for (const n of [2, 50, 80]) {
    const lines = [
      meta,
      context,
      ...Array.from({ length: n }, (_, i) => ({
        timestamp: stamp,
        ordinal: i,
        type: ledger.type,
        payload: { usage, response_id: 'private-' + n + '-' + i },
      })),
    ]
    await writeFile(join(root, n + '.jsonl'), lines.map((row) => JSON.stringify(row)).join('\n'))
  }
  const env = {
    HOME: dir,
    USERPROFILE: dir,
    APPDATA: dir,
    LOCALAPPDATA: dir,
    SystemRoot: process.env.SystemRoot,
  }
  const entry = resolve('server/scanner.mjs')
  const launch = async (...args) =>
    (await promisify(execFile)(process.execPath, ['--no-warnings', ...args], { cwd: dir, env })).stdout
  const offline = await unpack(await launch(entry))
  const raw = await launch(
    '--input-type=module',
    '--eval',
    'import {sendScan} from ' + JSON.stringify(pathToFileURL(entry).href) + ';await sendScan({})',
  )
  const live = await receiveScan(raw)
  assert.deepEqual({ ...live, readAt: offline.readAt }, offline)
  assert.equal(live.files.flatMap((f) => f.events).length, 132)
  assert.doesNotMatch(JSON.stringify(live), /private-|\.jsonl/)

  const parts = JSON.parse(zstdDecompressSync(Buffer.from(raw, 'base64')))
  assert.equal(parts.length, 3)
  const packet = (value) => zstdCompressSync(JSON.stringify(value)).toString('base64')
  const report = parts.at(-1)
  const refs = report.files.filter((f) => Number.isInteger(f.events))
  assert.equal(refs.length, 2)
  await assert.rejects(receiveScan(packet([parts[0], report])), /Invalid scan/)
  await assert.rejects(receiveScan(packet([parts[0], parts[1], [], report])), /Invalid scan/)
  refs[0].events = refs[1].events
  await assert.rejects(receiveScan(packet(parts)), /Invalid scan/)
})

test('progress accepts only file counts across split stderr lines and retains SSH errors', async () => {
  const updates = []
  const onProgress = (p) => updates.push(p)
  const script = [
    "process.stderr.write('private-path\\nAW 2')",
    "setTimeout(()=>process.stderr.write('1 99\\r\\nAW 100 99\\nAW 22 99\\n'),20)",
    "process.stdout.write('scan')",
  ].join(';')
  assert.equal(await run(process.execPath, ['-e', script], { onProgress }), 'scan')
  assert.deepEqual(updates, [
    { done: 21, total: 99 },
    { done: 22, total: 99 },
  ])
  await assert.rejects(
    run(process.execPath, ['-e', "process.stderr.write('Permission denied');process.exitCode=1"], {
      onProgress,
    }),
    /Permission denied/,
  )
})

test('Codex subtracts cached reads and writes from input without adding reasoning twice', async () => {
  assert.deepEqual(codexTokens(usage), [55, 40, 5, 20])
  assert.equal(codexTokens({ ...usage, cached_input_tokens: 200 }), null)
  const f = file('codex')
  await codex([meta, context, ledger, notice, notice], f)
  assert.equal(f.events.length, 1)
  assert.deepEqual(f.events[0].slice(3), ['gpt-5.5', 55, 40, 5, 20])
})
test('counts verified totals even if an older Codex cache split is impossible', async () => {
  const badCache = {
    input_tokens: 26542,
    cached_input_tokens: 94080,
    output_tokens: 350,
    total_tokens: 26892,
  }
  assert.equal(codexTokens({ ...badCache, total_tokens: 450 }), null)
  const f = file('codex')
  const broken = {
    ...notice,
    payload: {
      type: 'token_count',
      info: {
        last_token_usage: badCache,
        total_token_usage: { input_tokens: 120000, cached_input_tokens: 100000, output_tokens: 510 },
      },
    },
  }
  await codex([meta, context, broken, broken], f)
  assert.equal(f.invalid, 0)
  assert.equal(f.events.length, 1)
  const snap = { id: 'device', files: [f] }
  assert.equal(info(snap).unknownCache, 1)
  const result = summarize(recap([snap], 2026, 'UTC').reports)
  assert.equal(result.total, 26892)
  assert.equal(result.tokenHours[23], 26892)
  assert.deepEqual(result.parts, {
    cachedInputTokens: 0,
    cacheCreationTokens: 0,
    uncachedInputTokens: 0,
    outputTokens: 350,
    unsplitInputTokens: 26542,
    unclassifiedTokens: 0,
  })
})
test('samples without response IDs survive end of file and keep their time across midnight', async () => {
  const sample = { ...ledger, timestamp: '2026-01-01T06:59:59Z', payload: { usage } }
  const next = { ...notice, timestamp: '2026-01-01T07:00:01Z' }
  for (const tail of [[], [next, next], [{ ...context, payload: { model: 'other' } }]]) {
    const f = file('codex')
    await codex([meta, context, sample, ...tail], f)
    assert.equal(f.events.length, 1)
    assert.equal(f.events[0][3], 'gpt-5.5')
    const snap = { id: 'device', files: [f] }
    assert.equal(summarize(recap([snap], 2025, 'America/Phoenix').reports).total, 120)
    assert.equal(summarize(recap([snap], 2026, 'America/Phoenix').reports).total, 0)
  }
})
test('older Codex counters and replayed forks do not multiply totals', async () => {
  const f = file('codex')
  await codex([meta, context, notice, notice], f)
  assert.equal(f.events.length, 1)
  const fork = file('codex')
  const next = {
    ...notice,
    timestamp: '2026-10-12T23:35:01Z',
    payload: {
      ...notice.payload,
      info: {
        ...notice.payload.info,
        total_token_usage: {
          input_tokens: 200,
          cached_input_tokens: 80,
          cache_write_input_tokens: 10,
          output_tokens: 40,
        },
      },
    },
  }
  await codex(
    [
      { ...meta, timestamp: stamp, payload: { id: 'fork', forked_from_id: 'parent' } },
      context,
      notice,
      next,
    ],
    fork,
  )
  assert.equal(fork.events.length, 1)
  assert.equal(fork.events[0][0], Date.parse(next.timestamp))
})
test('Claude streaming and synthetic entries yield a single complete usage record', async () => {
  const f = file('claude')
  const assistant = (out, model = 'claude-opus-5') => ({
    type: 'assistant',
    requestId: 'q',
    sessionId: 's',
    timestamp: stamp,
    message: {
      id: 'm',
      model,
      usage: {
        input_tokens: 5,
        output_tokens: out,
        cache_read_input_tokens: 8,
        cache_creation_input_tokens: 9,
      },
    },
  })
  await claude([assistant(1), assistant(10), assistant(7), assistant(55, '<synthetic>')], f)
  assert.equal(f.events.length, 1)
  assert.deepEqual(f.events[0].slice(3), ['claude-opus-5', 5, 8, 9, 10])
})
test('Tailscale pairs Windows and WSL by exact alias and port, ignoring wildcard hosts', () => {
  const aliases = sshAliases(
    'Host laptop\n HostName 100.64.0.4\nHost wsl cedar-wsl\n  HostName 100.64.0.5\n  Port 2222\nHost *\n User user\nHost -oProxyCommand=bad\n',
  )
  const host = (HostName, ip) => ({ HostName, OS: 'windows', TailscaleIPs: [ip], Online: true })
  const routes = routesFor(
    { Peer: { a: host('Maple', '100.64.0.4'), b: host('Cedar', '100.64.0.5') } },
    aliases,
  )
  assert.equal(routes.length, 3)
  assert.equal(routes.find((r) => r.key === matchRoute('Cedar WSL', routes)).os, 'linux')
  assert.equal(routes.find((r) => r.key === matchRoute('Maple', routes)).name, 'laptop')
  assert.equal(matchRoute('Map', routes), null)
})
test('standalone scan reads archives and second profiles, excludes prompt text, and enforces T3 authorship', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wrapped-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const t3 = join(root, '.t3', 'userdata')
  const codexDir = join(root, '.codex', 'archived_sessions')
  const claudeDir = join(root, '.claude_local', 'projects', 'private-project')
  for (const dir of [t3, codexDir, claudeDir]) await mkdir(dir, { recursive: true })
  await writeFile(join(t3, 'environment-id'), 'test-machine')
  const db = new DatabaseSync(join(t3, 'statev2.sqlite'))
  db.exec(`CREATE TABLE orchestration_v2_projection_messages (created_at, message_id, thread_id, role, run_id, payload_json);
    CREATE TABLE orchestration_v2_projection_threads (thread_id);
    CREATE TABLE orchestration_v2_projection_runs (run_id);
    CREATE TABLE orchestration_v2_projection_turn_items (updated_at,thread_id,turn_item_id,type,status);
    INSERT INTO orchestration_v2_projection_threads VALUES ('hush');
    INSERT INTO orchestration_v2_projection_turn_items VALUES ('${stamp}','hush','task','web_search','completed'), ('${stamp}','hush','task2','web_search','failed');`)
  for (const [i, p] of [
    { createdBy: 'user' },
    { createdBy: 'agent' },
    { createdBy: 'user', scheduledTaskId: 'timer' },
  ].entries()) {
    db.prepare('INSERT INTO orchestration_v2_projection_messages VALUES (?,?,?,?,?,?)').run(
      stamp,
      String(i),
      'hush',
      'user',
      null,
      JSON.stringify({ ...p, text: 'private-message' }),
    )
  }
  db.close()
  await writeFile(
    join(codexDir, 'log.jsonl.zst'),
    zstdCompressSync(
      Buffer.from([meta, context, ledger, notice].map((r) => JSON.stringify(r)).join('\n')),
    ),
  )
  await writeFile(
    join(claudeDir, 'a.jsonl'),
    JSON.stringify({
      type: 'assistant',
      timestamp: stamp,
      message: {
        id: 'secret',
        model: 'claude-haiku',
        content: 'private-message',
        usage: { input_tokens: 1, output_tokens: 2 },
      },
    }),
  )
  const env = {
    SystemRoot: process.env.SystemRoot,
    APPDATA: join(root, 'roaming'),
    LOCALAPPDATA: join(root, 'local'),
    HOME: root,
    USERPROFILE: root,
    T3CODE_HOME: join(root, '.t3'),
    CODEX_HOME: '',
    CLAUDE_CONFIG_DIR: '',
    XDG_DATA_HOME: join(root, 'data'),
  }
  const scanner = resolve('server/scanner.mjs')
  await promisify(execFile)(process.execPath, [scanner, '--save'], { env, cwd: root })
  const snap = await unpack(await readFile(join(root, 'agent-wrapped.awr'), 'utf8'))
  assert.equal(snap.id, 'test-machine')
  assert.equal(snap.files.length, 2)
  assert.equal(snap.files.flatMap((f) => f.events).length, 2)
  assert.equal(snap.activity.length, 1)
  assert.equal(snap.actions.length, 1)
  assert.doesNotMatch(JSON.stringify(snap), /private-|secret|hush|\.jsonl/)
  assert.throws(() => validate({ ...snap, files: [{ provider: 'bogus' }] }))
})
