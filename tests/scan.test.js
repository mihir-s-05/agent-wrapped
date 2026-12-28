import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { DatabaseSync } from 'node:sqlite'
import { codex, claude, codexTokens } from '../server/scanner.mjs'
import { info, unpack, validate } from '../server/collect.js'
import { recap } from '../server/calendar.js'
import { summarize } from '../src/data.js'
import { sshAliases, routesFor, matchRoute } from '../server/discovery.js'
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
