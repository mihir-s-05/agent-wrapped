import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { DatabaseSync } from 'node:sqlite'
import { gzipSync, zstdCompressSync } from 'node:zlib'
import { unpack, info } from '../server/collect.js'
import { harnesses, knownProvider } from '../server/catalog.js'
import { t3Provider } from '../server/readers/t3.mjs'
import { recap } from '../server/calendar.js'
import { summarize, logoPath, modelLabel } from '../src/data.js'

const zone = 'America/Phoenix'
const iso = '2026-01-01T07:00:00.000Z'
const now = Date.parse(iso)
const shared = 'not part of the recap'
const lines = (...rows) => rows.map((x) => JSON.stringify(x)).join('\n')
const stats = (snapshot, year = 2026) => {
  const { reports, work } = recap([snapshot], year, zone)
  return summarize(reports, work)
}
const editor =
  process.platform === 'darwin'
    ? 'Library/Application Support'
    : process.platform === 'win32'
      ? 'AppData/Roaming'
      : '.config'
const pathToChat = editor + '/Code/User/workspaceStorage/w/chatSessions/'

async function home(t) {
  const dir = await mkdtemp(join(tmpdir(), 'aw-fixtures-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }))
  const path = async (name) => {
    const dest = join(dir, name)
    await mkdir(dirname(dest), { recursive: true })
    return dest
  }
  const save = async (name, doc) => {
    const data = typeof doc === 'string' ? doc : JSON.stringify(doc)
    await writeFile(await path(name), name.endsWith('.zst') ? zstdCompressSync(data) : data)
  }
  const database = async (name, init) => {
    const db = new DatabaseSync(await path(name))
    try {
      init(db)
    } finally {
      db.close()
    }
  }
  const scan = async () => {
    const env = {
      HOME: dir,
      USERPROFILE: dir,
      APPDATA: join(dir, 'AppData/Roaming'),
      LOCALAPPDATA: join(dir, 'AppData/Local'),
      SystemRoot: process.env.SystemRoot,
    }
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--no-warnings', resolve('server/scanner.mjs')],
      { cwd: dir, env },
    )
    const report = await unpack(stdout)
    assert.equal(report.unreadable, 0)
    assert.equal(info(report).invalid, 0)
    assert.ok(!JSON.stringify(report).includes(shared))
    assert.ok(!JSON.stringify(report).includes(dir))
    return report
  }
  return { save, database, scan }
}

test('Copilot CLI, its SQLite mirror, streaming usage and shutdown totals count a request once', async (t) => {
  const { save, database, scan } = await home(t)
  const usage = {
    model: 'gpt-5',
    inputTokens: 70,
    outputTokens: 20,
    cacheReadTokens: 45,
    cacheWriteTokens: 5,
  }
  const event = (type, id, data, dt = 0) => ({
    id,
    type,
    data,
    timestamp: new Date(now + dt).toISOString(),
  })
  await save(
    '.copilot/session-state/main/events.jsonl',
    lines(
      event('session.start', 'a', { sessionId: 'main' }),
      event('user.message', 'prompt', { content: shared }),
      event('assistant.usage', 'ephemeral', usage),
      event('session.usage_record', 'actual', { usage }),
      event('session.usage_record', 'second', { usage }, 500),
      event('session.shutdown', 'end', { modelMetrics: { 'gpt-5': { usage } } }),
    ),
  )
  await save(
    '.copilot/session-state/older/events.jsonl',
    lines(event('session.shutdown', 'end', { modelMetrics: { 'gpt-5': { usage } } }, -1)),
  )
  await database('.copilot/session-store.db', (db) => {
    db.exec(
      'CREATE TABLE assistant_usage_events(id, session_id, model,created_at,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens)',
    )
    for (const [id, ms] of [4, 510, 5000].entries())
      db.prepare('INSERT INTO assistant_usage_events VALUES(?,?,?,?,?,?,?,?)').run(
        id,
        'main',
        'gpt-5',
        now + ms,
        70,
        20,
        45,
        5,
      )
  })
  const report = await scan(),
    s = stats(report)
  assert.equal(s.sessions, 1)
  assert.equal(s.total, 270)
  assert.equal(s.parts.cachedInputTokens, 135)
  assert.equal(s.parts.cacheCreationTokens, 15)
  assert.equal(s.duplicates, 2)
  assert.deepEqual(s.coverage.copilot.breakdown, { 'Copilot CLI': 270 })
  assert.equal(stats(report, 2025).total, 90)
  assert.equal(info(report).approximate, 1)
})

test('VS Code replays replacements, trims retracted answers and separates third-party requests', async (t) => {
  const { save, scan } = await home(t)
  const req = { requestId: 'one', timestamp: now, modelId: 'copilot/gpt-5', message: shared }
  const foreign = {
    ...req,
    requestId: 'two',
    modelId: 'foundry/deepseek-v3',
    result: { metadata: { promptTokens: 30, outputTokens: 8 } },
  }
  await save(
    pathToChat + 'c.jsonl',
    lines(
      { kind: 0, v: { sessionId: 'c', requests: [req] } },
      { kind: 1, k: ['requests', 0, 'result'], v: { usage: { promptTokens: 50, completionTokens: 2 } } },
      {
        kind: 1,
        k: ['requests', 0, 'result', 'usage'],
        v: { promptTokens: 50, completionTokens: 5, cachedTokens: 43 },
      },
      { kind: 2, k: ['requests'], v: [{ ...foreign, requestId: 'retracted' }] },
      { kind: 2, k: ['requests'], i: 1, v: [foreign] },
      {
        kind: 2,
        k: ['requests'],
        v: [{ ...req, requestId: 'nodate', timestamp: null, responseId: 'old' }],
      },
      { kind: 1, k: ['requests', 0, '__proto__', 'hello'], v: true },
    ),
  )
  await save(pathToChat + 'imported.json', {
    sessionId: 'imported',
    isImported: true,
    requests: [foreign],
  })
  const report = await scan(),
    s = stats(report)
  assert.equal(info(report).files, 2)
  assert.equal(info(report).undated, 1)
  assert.equal(s.coverage.copilot.tokens, 55)
  assert.equal(s.parts.cachedInputTokens, 43)
  assert.equal(s.coverage.vscode.tokens, 38)
  assert.equal(s.total, 93)
  assert.equal(s.sessions, 2)
})

test('Editor metadata counts dated sessions across midnight without inventing tokens', async (t) => {
  const { save, scan, database } = await home(t)
  await database('.cursor/chats/work/chat/store.db', (db) => {
    db.exec('CREATE TABLE meta(value);CREATE TABLE blobs(data)')
    const meta = { agentId: 'agent', createdAt: now, lastUsedModel: { id: 'composer-2.5' } }
    db.prepare('INSERT INTO meta VALUES(?)').run(Buffer.from(JSON.stringify(meta)).toString('hex'))
    db.prepare('INSERT INTO blobs VALUES(?)').run(
      Buffer.from(JSON.stringify({ role: 'assistant', text: shared })),
    )
  })
  await save(
    '.cursor/projects/project/agent-transcripts/agent/agent.jsonl',
    lines({ role: 'assistant', message: { content: shared } }),
  )
  await save(editor + '/Grok Bot/sand-client-persistence/c.blob', {
    value: {
      conversationId: 'c',
      entries: [now - 1, now, now + 86400000].map((timestampMs) => ({
        kind: 'message',
        role: 'assistant',
        timestampMs,
        text: shared,
      })),
    },
  })
  await save('.local/state/glm-acp-agent/sessions/g.json', {
    sessionId: 'g',
    model: 'glm-5.1',
    updatedAt: iso,
    messages: [{ role: 'assistant', content: shared }],
  })
  const report = await scan(),
    s = stats(report)
  assert.equal(s.total, 0)
  assert.equal(s.sessions, 3)
  assert.equal(s.measured, 0)
  assert.equal(s.coverage.cursor.undated, 1)
  assert.deepEqual([...s.coverage.cursor.models], ['composer-2.5'])
  assert.equal(s.streak, 2)
  assert.equal(s.peak.value, 3)
  assert.equal(s.sessionHours[0], 3)
  assert.equal(stats(report, 2025).sessions, 1)
  assert.equal(s.sessionDays.get('2026-01-02'), 1)
  assert.equal(s.days.get('2026-01-01'), 0)
})

test('Pi family, DeepSeek and Kimi count only the authoritative generation or usage level', async (t) => {
  const { save, scan } = await home(t)
  const usage = { input: 5, output: 6, cacheRead: 7, cacheWrite: 2 }
  for (const [provider, root] of Object.entries({
    pi: '.pi/agent',
    omp: '.omp/agent',
    kimchi: '.config/kimchi/harness',
    openclaw: '.openclaw/agents/main',
  })) {
    await save(
      root + '/sessions/s.jsonl',
      lines(
        { type: 'session', id: 's' },
        { type: 'model_change', modelId: 'glm-5' },
        {
          type: 'message',
          id: 'msg',
          timestamp: iso,
          message: { role: 'assistant', usage, content: shared },
        },
        { type: 'compaction', id: 'compact', timestamp: iso, details: { usage } },
      ),
    )
  }
  const record = {
    type: 'assistant/message',
    seq: 3,
    time: iso,
    data: { usage, message: { id: 'ok', source: { model: 'deepseek-v3' } } },
  }
  await save(
    '.dsh/sessions/t/session.jsonl',
    lines({ ...record, data: { usage: { input: 100, output: 100 } } }),
  )
  await save(
    '.dsh/sessions/t/session.v2.jsonl.zst',
    lines({ type: 'session', id: 't', seedLength: 3 }, { ...record, seq: 2, data: { usage } }, record),
  )
  const turn = {
    type: 'usage.record',
    usageScope: 'turn',
    time: iso,
    id: 'turn',
    model: 'kimi-k2.5',
    usage: { inputOther: 3, inputCacheRead: 6, inputCacheCreation: 1, output: 10 },
  }
  await save(
    '.kimi-code/sessions/a/wire.jsonl',
    lines(turn, {
      type: 'context.append_loop_event',
      time: iso,
      event: { type: 'step.end', usage: turn.usage },
    }),
  )
  await save(
    '.kimi/sessions/b/wire.jsonl',
    lines({
      timestamp: now / 1000,
      message: {
        type: 'StatusUpdate',
        payload: {
          model: 'kimi-k2',
          message_id: 'x',
          token_usage: { input_other: 5, input_cache_read: 8, output: 7 },
        },
      },
    }),
  )
  const report = await scan(),
    s = stats(report)
  assert.equal(info(report).compressed, 1)
  for (const p of ['omp', 'pi', 'openclaw', 'kimchi', 'kimi']) assert.equal(s.coverage[p].tokens, 40, p)
  assert.equal(s.coverage.deepseek.tokens, 20)
  assert.equal(s.total, 220)
  assert.equal(s.sessions, 7)
})

test('OpenCode v1, v2 and legacy files share request IDs and preserve cache and reasoning splits', async (t) => {
  const { database, save, scan } = await home(t)
  const data = {
    role: 'assistant',
    id: 'a1',
    sessionID: 'main',
    modelID: 'zai/glm-5',
    time: { created: now, completed: now + 1500 },
    tokens: { input: 20, cache: { read: 40, write: 4 }, output: 10, reasoning: 6 },
  }
  const dir = '.local/share/opencode'
  await save(dir + '/storage/message/main/a1.json', data)
  await database(dir + '/opencode.db', (db) => {
    db.exec(
      'CREATE TABLE message(id,session_id,time_created,data); CREATE TABLE session_message(id,session_id,time_created,type,data)',
    )
    db.prepare("INSERT INTO message VALUES('a1','main',?,?)").run(now, JSON.stringify(data))
    db.prepare("INSERT INTO session_message VALUES('v2','other',?,'assistant',?)").run(
      now,
      JSON.stringify({
        time: { created: now, completed: now + 500 },
        tokens: data.tokens,
        model: { id: 'deepseek/deepseek-v3' },
      }),
    )
  })
  const s = stats(await scan())
  assert.equal(s.sessions, 2)
  assert.equal(s.total, 160)
  assert.equal(s.duplicates, 1)
  assert.equal(s.time.totalMs, 2000)
  assert.equal(s.time.peak.count, 2)
  assert.equal(s.parts.outputTokens, 32)
  assert.deepEqual(
    s.models.map((m) => modelLabel(m.name)),
    ['DeepSeek V3', 'GLM-5'],
  )
})

test('Grok prefers per-call inference logs to turn and host summaries, Muse timestamps and Amp ledgers keep their original day', async (t) => {
  const { save, scan } = await home(t)
  await save(
    '.grok/logs/unified.jsonl',
    lines({
      sid: 'g',
      ts: iso,
      msg: 'shell.turn.inference_done',
      ctx: {
        request_id: 'g1',
        effective_model: 'grok',
        prompt_tokens: 15,
        cached_prompt_tokens: 9,
        completion_tokens: 8,
      },
    }),
  )
  await save(
    '.grok/sessions/g/updates.jsonl',
    lines({
      params: {
        sessionId: 'g',
        _meta: { agentTimestampMs: now },
        update: { sessionUpdate: 'turn_completed', usage: { inputTokens: 15, outputTokens: 8 } },
      },
    }),
  )
  await save('.grok/agent-host/sessions/g/usage.json', {
    sessionId: 'g',
    turns: [
      {
        turnId: 'one',
        startedAt: iso,
        endedAt: now + 1300,
        usage: { inputTokens: 15, outputTokens: 8 },
      },
    ],
  })
  await save(
    '.local/share/muse/sessions/s/session.jsonl',
    lines({
      stream: { kind: 'session', id: 's' },
      recorded_at: now * 1000,
      payload: {
        source_run_record_id: 'q',
        event: {
          kind: 'model_completed',
          model: { model_id: 'glm-5' },
          usage: { input_tokens: 110, output_tokens: 7, cached_input_tokens: 70 },
        },
      },
    }),
  )
  await save('.local/share/amp/threads/one.json', {
    id: 'one',
    created: now - 10,
    usageLedger: {
      events: [
        { timestamp: now, id: 'q1', model: 'kimi-k2', tokens: { input: 12, cacheRead: 9, output: 11 } },
      ],
    },
    messages: [{ role: 'assistant', timestamp: now, usage: { input: 300 } }],
  })
  const s = stats(await scan())
  assert.equal(s.coverage.grok.tokens, 23)
  assert.equal(s.time.totalMs, 1300)
  assert.equal(s.coverage.muse.tokens, 117)
  assert.equal(s.coverage.amp.tokens, 32)
  assert.equal(s.duplicates, 2)
  assert.equal(s.days.size, 1)
  assert.equal(s.parts.cachedInputTokens, 88)
  assert.equal(s.total, 172)
})

test('T3 gives named ACP instances credit, ignores context size, and yields to native agent logs', async (t) => {
  const { save, database, scan } = await home(t)
  const settings = {
    providerInstances: {
      alias: {
        driver: 'acpRegistry',
        config: { agentId: 'github-copilot-cli', customArgument: shared },
      },
      second: { driver: 'acpRegistry', config: { agentId: 'gitlab-duo' } },
    },
  }
  await save('.t3/userdata/settings.json', settings)
  await save(
    '.copilot/session-state/native/events.jsonl',
    lines({
      type: 'session.usage_record',
      id: 'm',
      timestamp: iso,
      data: { usage: { model: 'gpt-5', inputTokens: 15, outputTokens: 5 } },
    }),
  )
  await database('.t3/userdata/statev2.sqlite', (db) => {
    db.exec(
      'CREATE TABLE orchestration_v2_projection_provider_threads(provider_thread_id,driver,provider_instance_id,payload_json);CREATE TABLE orchestration_v2_projection_provider_turns(provider_turn_id,provider_thread_id,started_at,completed_at,status,payload_json)',
    )
    for (const [id, inst, nativeId, metered] of [
      ['one', 'alias', 'native', true],
      ['two', 'second', 'remote', true],
      ['three', 'acpRegistry_glm_agent', 'g', false],
      ['four', 'unlisted', 'unspecified', false],
    ]) {
      db.prepare('INSERT INTO orchestration_v2_projection_provider_threads VALUES(?,?,?,?)').run(
        id,
        'acpRegistry',
        inst,
        JSON.stringify({ nativeThreadRef: { nativeId } }),
      )
      db.prepare('INSERT INTO orchestration_v2_projection_provider_turns VALUES(?,?,?,?,?,?)').run(
        id,
        id,
        iso,
        iso,
        'completed',
        JSON.stringify({
          tokenUsage: { inputTokens: 500000, outputTokens: 9000 },
          turnTokenUsage: metered
            ? { inputTokens: 69, cachedInputTokens: 10, outputTokens: 7, usageStatus: 'complete' }
            : undefined,
          model: 'glm-5',
        }),
      )
    }
  })
  const report = await scan()
  const s = stats(report)
  assert.equal(s.total, 96)
  assert.equal(s.sessions, 4)
  assert.equal(s.measured, 2)
  assert.equal(s.coverage.copilot.fallback, 0)
  assert.equal(s.coverage['gitlab-duo'].fallback, 76)
  assert.equal(s.coverage.glm.tokens, 0)
  assert.equal(s.coverage.acp.sessions, 1)
  assert.equal(s.duplicates, 1)
})

test('Identifiers distinguish the harness from its model and all product marks ship locally', async () => {
  for (const [id, agent] of Object.entries({
    githubCopilot: 'copilot',
    claudeAgent: 'claude',
    acpRegistry_muse_code: 'muse',
    acpRegistry_open_code_2: 'opencode',
    acpRegistry_grok_build: 'grok',
    acpRegistry_pi_acp: 'pi',
    acpRegistry_custom_amp_acp: 'amp',
    acpRegistry_glm_acp_agent: 'glm',
    acpRegistry_deepseek_harness: 'deepseek',
    acpRegistry_kimi_code: 'kimi',
    acpRegistry_github_copilot_cli: 'copilot',
    acpRegistry_gitlab_duo: 'gitlab-duo',
  }))
    assert.equal(t3Provider('acpRegistry', id), agent, id)
  assert.equal(t3Provider('opencode', 'glm'), 'opencode')
  assert.equal(t3Provider('acpRegistry', 'untitled'), 'acp')
  assert.equal(modelLabel('z-ai/glm-4.5'), 'GLM-4.5')
  assert.equal(modelLabel('moonshotai/kimi-k2.5'), 'Kimi K2.5')
  assert.equal(knownProvider('__proto__'), false)
  assert.equal(knownProvider(['copilot']), false)
  for (const id of Object.keys(harnesses)) {
    assert.ok((await stat('public' + logoPath(id))).size > 0, id)
    assert.equal(t3Provider('acpRegistry', 'alias', id), id, id)
  }
})

test('JetBrains, Augment, Qoder, CodeBuddy, Devin and fx report saved calls and exclude fork history', async (t) => {
  const { save, scan } = await home(t)
  const usage = {
    input_tokens: 45,
    output_tokens: 13,
    cache_read_input_tokens: 20,
    cache_creation_input_tokens: 2,
  }
  await save('.augment/sessions/a.json', {
    sessionId: 'one',
    chatHistory: [
      {
        finishedAt: iso,
        sequenceId: 't1',
        completed: true,
        exchange: {
          model_id: 'gpt-5',
          response_nodes: [{ token_usage: { ...usage, output_tokens: 5 } }, { token_usage: usage }],
        },
      },
    ],
  })
  await save(
    '.junie/sessions/j/events.jsonl',
    lines({
      timestampMs: now,
      event: {
        agentEvent: {
          kind: 'LlmResponseMetadataEvent',
          modelUsage: [
            {
              inputTokens: 45,
              outputTokens: 13,
              cacheInputTokens: 20,
              cacheCreateTokens: 2,
              model: 'opus',
            },
          ],
        },
      },
    }),
  )
  await save(
    '.local/share/devin/cli/sessions/d/log.jsonl',
    lines({
      kind: 'node',
      at: now,
      node: {
        id: 12,
        message: {
          role: 'assistant',
          metadata: {
            generation_model: 'gpt-5',
            metrics: {
              input_tokens: 45,
              output_tokens: 13,
              cache_read_tokens: 20,
              cache_creation_tokens: 2,
            },
          },
        },
      },
    }),
  )
  for (const key of ['.qoder', '.codebuddy'])
    await save(
      key + '/projects/demo/session.jsonl',
      lines({
        sessionId: 'one',
        type: 'assistant',
        timestamp: iso,
        message: { role: 'assistant', model: 'deepseek-v4', usage },
      }),
    )
  const frame = { v: 1, ts: now, kind: 'set', key: 'usage' }
  await save(
    '.fx/sessions/v2/x/log.jsonl',
    lines(
      { v: 1, seq: 1, kind: 'session_created', forked_from: { seq: 2 } },
      { ...frame, seq: 2, value: { input_tokens: 10, output_tokens: 2 } },
      {
        ...frame,
        seq: 3,
        value: { input_tokens: 77, output_tokens: 15, cache_read_tokens: 20, cache_write_tokens: 2 },
      },
      {
        v: 1,
        seq: 4,
        kind: 'item',
        type: 'model_call',
        data: { input_tokens: 67, output_tokens: 13, served_model: 'glm-5', at_ms: now },
      },
    ),
  )
  const s = stats(await scan())
  assert.equal(s.sessions, 6)
  assert.equal(s.total, 480)
  for (const p of ['fx', 'auggie', 'devin', 'junie', 'qoder', 'codebuddy-code']) {
    assert.equal(s.coverage[p].tokens, 80, p)
    assert.equal(s.coverage[p].models.size, 1)
  }
})

test('Zed zstd and JSON, Cursor inline usage and Cascade index timestamps remain separate', async (t) => {
  const { database, scan } = await home(t)
  await database('.local/share/zed/threads/threads.db', (db) => {
    db.exec('CREATE TABLE threads(id,created_at,updated_at,data_type,data)')
    const doc = {
      model: { provider: 'zed.dev', model: 'gpt-5' },
      request_token_usage: { r: { input_tokens: 45, output_tokens: 5 } },
      cumulative_token_usage: { input_tokens: 500 },
    }
    for (const [id, type, imported] of [
      ['one', 'json', false],
      ['two', 'zstd', false],
      ['copy', 'json', true],
    ]) {
      const text = Buffer.from(JSON.stringify({ ...doc, imported }))
      db.prepare('INSERT INTO threads VALUES(?,?,?,?,?)').run(
        id,
        iso,
        iso,
        type,
        type === 'json' ? text : zstdCompressSync(text),
      )
    }
  })
  await database(editor + '/Windsurf/User/globalStorage/state.vscdb', (db) => {
    db.exec('CREATE TABLE ItemTable(key,value)')
    db.prepare('INSERT INTO ItemTable VALUES(?,?)').run(
      'windsurf.acp.metadataCache',
      JSON.stringify({ sessions: { chat: { id: 'chat', createdAt: iso } } }),
    )
  })
  await database(editor + '/Cursor/User/globalStorage/state.vscdb', (db) => {
    db.exec('CREATE TABLE cursorDiskKV(key,value)')
    const bubble = {
      type: 2,
      createdAt: now,
      bubbleId: 'x',
      usage: { inputTokens: 18, outputTokens: 5, cachedInputTokens: 9 },
    }
    db.prepare('INSERT INTO cursorDiskKV VALUES(?,?)').run(
      'composerData:conv',
      JSON.stringify({ composerId: 'conv', createdAt: now, conversation: [bubble] }),
    )
    db.prepare('INSERT INTO cursorDiskKV VALUES(?,?)').run('bubbleId:conv:x', JSON.stringify(bubble))
  })
  const report = await scan(),
    s = stats(report)
  assert.equal(info(report).approximate, 2)
  assert.equal(s.sessions, 4)
  assert.equal(s.measured, 3)
  assert.equal(s.coverage.cursor.tokens, 23)
  assert.equal(s.coverage.zed.tokens, 100)
  assert.equal(s.coverage.windsurf.tokens, 0)
  assert.equal(s.total, 123)
})
test('Legacy exports import with source tags and still deduplicate against a live scan', async (t) => {
  const { save, scan } = await home(t)
  await save(
    '.claude/projects/a/s.jsonl',
    lines({
      sessionId: 's',
      timestamp: iso,
      type: 'assistant',
      message: { id: 'm', model: 'claude-opus-5', usage: { input_tokens: 8, output_tokens: 1 } },
    }),
  )
  const s = await scan()
  const old = { ...s, format: 4, files: s.files.map(({ source, ...rest }) => rest) }
  const raw = gzipSync(JSON.stringify(old)).toString('base64')
  await assert.rejects(unpack(raw))
  const imported = await unpack(raw, true)
  assert.equal(imported.files[0].source, 'claude')
  assert.equal(summarize(recap([s, { ...imported, id: 'import' }], 2026, zone).reports).total, 9)
})

test('A Copilot shutdown summary is a fallback when the call ledger is missing', async (t) => {
  const { save, database, scan } = await home(t)
  await save(
    '.copilot/session-state/run/events.jsonl',
    lines({
      type: 'session.shutdown',
      timestamp: iso,
      data: { modelMetrics: { 'gpt-5': { usage: { inputTokens: 110, outputTokens: 10 } } } },
    }),
  )
  await database('.copilot/session-store.db', (db) => {
    db.exec(
      'CREATE TABLE assistant_usage_events(id,session_id,model,created_at,input_tokens,output_tokens)',
    )
    for (const i of [0, 1])
      db.prepare("INSERT INTO assistant_usage_events VALUES(?, 'run', 'gpt-5', ?,55,5)").run(
        i,
        now + i * 60000,
      )
  })
  const s = stats(await scan())
  assert.equal(s.sessions, 1)
  assert.equal(s.total, 120)
  assert.equal(s.duplicates, 1)
})

test('Only dated Antigravity summaries count. Opening an old chat does not add an active day', async (t) => {
  const { save, database, scan } = await home(t)
  function varint(n) {
    const bytes = []
    while (n > 127) {
      bytes.push(128 | (n % 128))
      n = Math.floor(n / 128)
    }
    return Buffer.from([...bytes, n])
  }
  function field(id, v) {
    if (typeof v === 'number') return Buffer.concat([varint(id * 8), varint(v)])
    const b = Buffer.from(v)
    return Buffer.concat([varint(id * 8 + 2), varint(b.length), b])
  }
  const payload = Buffer.concat([
    field(1, shared),
    field(2, 3),
    field(3, field(1, now / 1000)),
    field(10, field(1, now / 1000 + 86400)),
  ])
  const v = field(
    1,
    Buffer.concat([field(1, 'session'), field(2, field(1, payload.toString('base64')))]),
  ).toString('base64')
  await database(editor + '/Antigravity/User/globalStorage/state.vscdb', (db) => {
    db.exec('CREATE TABLE ItemTable(key,value)')
    db.prepare("INSERT INTO ItemTable VALUES('antigravityUnifiedStateSync.trajectorySummaries',?)").run(
      v,
    )
  })
  await save(
    '.gemini/antigravity-cli/history.jsonl',
    lines({ conversationId: 'session', display: shared, timestamp: now }),
  )
  const s = stats(await scan())
  assert.equal(s.sessions, 1)
  assert.equal(s.days.size, 1)
  assert.equal(s.measured, 0)
})

test('CLI and editor readers use the reported ledgers, including cache reads and writes', async (t) => {
  const { save, database, scan } = await home(t)
  const editorTasks = editor + '/Code/User/globalStorage/'
  for (const [key, provider] of [
    ['saoudrizwan.claude-dev', 'cline'],
    ['rooveterinaryinc.roo-cline', 'roo'],
    ['kilocode.kilo-code', 'kilo'],
  ]) {
    await save(editorTasks + key + '/tasks/t/ui_messages.json', [
      {
        ts: now,
        type: 'say',
        say: 'api_req_started',
        text: JSON.stringify({
          tokensIn: provider === 'cline' ? 60 : 80,
          tokensOut: 20,
          cacheReads: 18,
          cacheWrites: 2,
          model: 'deepseek-v4',
        }),
      },
    ])
  }
  await save('.gemini/tmp/test/chats/g.json', {
    sessionId: 'g',
    messages: [
      {
        id: 'm',
        type: 'gemini',
        model: 'gemini-3',
        timestamp: iso,
        tokens: { input: 80, output: 17, thoughts: 3, cached: 30, total: 100 },
      },
    ],
  })
  await save(
    '.qwen/projects/work/chats/q.jsonl',
    lines({
      sessionId: 'q',
      type: 'assistant',
      model: 'qwen3',
      timestamp: iso,
      usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 20, totalTokenCount: 100 },
    }),
  )
  await save('.vibe/logs/session/a/meta.json', {
    session_id: 'a',
    start_time: iso,
    config: { active_model: 'devstral' },
    stats: { session_prompt_tokens: 80, session_completion_tokens: 20 },
  })
  await save(
    '.factory/sessions/test.jsonl',
    lines(
      { type: 'session_start', id: 'test' },
      {
        timestamp: iso,
        message: {
          role: 'assistant',
          model: 'gpt-5',
          usage: { input_tokens: 70, cache_read_input_tokens: 10, output_tokens: 20 },
        },
      },
    ),
  )
  await save('.factory/sessions/test.settings.json', {
    updatedAt: iso,
    model: 'gpt-5',
    tokenUsage: { inputTokens: 80, outputTokens: 20 },
  })
  await save(
    '.kiro/sessions/k/messages.jsonl',
    lines({
      id: 'k',
      timestamp: iso,
      metadata: {
        model_id: 'kiro',
        usage: { inputTokens: 40, cacheReadInputTokens: 40, outputTokens: 20 },
      },
    }),
  )
  await database('.hermes/state.db', (db) => {
    db.exec(
      'CREATE TABLE sessions(id,model,started_at,input_tokens,output_tokens);CREATE TABLE session_model_usage(session_id,first_seen,model,input_tokens,output_tokens,cache_read_tokens)',
    )
    db.prepare("INSERT INTO sessions VALUES('h','gpt-5',?,80,20)").run(now)
    db.prepare("INSERT INTO session_model_usage VALUES('h',?,'gpt-5',60,20,20)").run(now)
  })
  await database('.local/share/goose/sessions/sessions.db', (db) => {
    db.exec(
      'CREATE TABLE sessions(id,created_at,input_tokens,output_tokens);CREATE TABLE usage_ledger(id,session_id,created_timestamp,model,input_tokens,output_tokens)',
    )
    db.prepare("INSERT INTO sessions VALUES('g',?,10,10)").run(now)
    db.prepare("INSERT INTO usage_ledger VALUES(1,'g',?,'gpt-5',80,20)").run(now)
  })
  const report = await scan(),
    s = stats(report)
  for (const name of [
    'cline',
    'roo',
    'kilo',
    'gemini',
    'qwen',
    'vibe',
    'droid',
    'kiro',
    'hermes',
    'goose',
  ])
    assert.equal(s.coverage[name]?.tokens, 100, name)
  assert.equal(s.total, 1000)
  assert.equal(s.sessions, 10)
})

test('Old VS Code chats can supply session endpoints without assigning undated tokens to those dates', async (t) => {
  const { save, scan } = await home(t)
  await save(pathToChat + 'old.json', {
    creationDate: now - 1000,
    lastMessageDate: now,
    sessionId: 'old',
    providerId: 'copilot',
    requests: [
      {
        requestId: 'id',
        responseId: 'r',
        result: { usage: { promptTokens: 100, completionTokens: 99 } },
      },
    ],
  })
  const report = await scan()
  for (const y of [2025, 2026]) {
    const s = stats(report, y)
    assert.equal(s.coverage.copilot.sessions, 1)
    assert.equal(s.measured, 0)
    assert.equal(s.total, 0)
    assert.equal(s.days.size, 1)
  }
  assert.equal(info(report).undated, 1)
})
