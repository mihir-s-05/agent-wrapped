import test from 'node:test'
import assert from 'node:assert/strict'
import { recap, calendar } from '../server/calendar.js'
import { summarize, modelLabel, wallTimes } from '../src/data.js'
function event(time, id, session = 's') {
  return [Date.parse(time), session, id, 'gpt-5.6-sol', 10, 50, 20, 5]
}
function report(id, ...events) {
  return { id, files: [{ provider: 'codex', events }] }
}
function summary(sources, zone = 'America/Phoenix', year = 2026) {
  return summarize(recap(sources, year, zone).reports)
}

test('uses local Jan 1 inclusive to next Jan 1 exclusive, including sessions that span years', () => {
  const source = report(
    'mac',
    event('2026-01-01T06:59:59.999Z', 'a'),
    event('2026-01-01T07:00Z', 'b'),
    event('2027-01-01T06:59:59.999Z', 'c'),
    event('2027-01-01T07:00Z', 'd'),
  )
  const s = summary([source])
  assert.equal(s.sessions, 1)
  assert.equal(s.total, 170)
  assert.deepEqual([...s.days.keys()], ['2026-01-01', '2026-12-31'])
  assert.equal(s.tokenHours[23], 85)
  assert.equal(s.tokenHours[0], 85)
  assert.equal(summary([source], 'UTC').days.size, 1)
  assert.deepEqual(recap([source], 2026, 'America/Phoenix').years, [2027, 2026, 2025])
})
test('local daylight saving gaps and repeated hours, and quarter-hour offsets', () => {
  const ny = calendar('America/New_York')
  assert.equal(ny(Date.parse('2026-03-08T06:59:00Z')), '2026-03-08 01:59')
  assert.equal(ny(Date.parse('2026-03-08T07:00:00Z')), '2026-03-08 03:00')
  for (const hour of ['05', '06'])
    assert.equal(ny(Date.parse('2026-11-01T' + hour + ':12:00Z')), '2026-11-01 01:12')
  const ktm = calendar('Asia/Kathmandu')
  assert.equal(ktm(Date.parse('2025-12-31T18:15:00Z')), '2026-01-01 00:00')
  assert.throws(() => calendar('Unknown/Zone'))
  assert.throws(() => recap([], 2026.1, 'UTC'))
})
test('manually entered wall times handle skipped minutes, repeated minutes and fractional offsets', () => {
  assert.deepEqual(wallTimes('2026-03-08T02:15', 'America/New_York'), [])
  assert.deepEqual(wallTimes('2026-11-01T01:10', 'America/New_York'), [
    Date.parse('2026-11-01T05:10Z'),
    Date.parse('2026-11-01T06:10Z'),
  ])
  assert.deepEqual(wallTimes('2026-01-01T00:00', 'Asia/Kathmandu'), [Date.parse('2025-12-31T18:15Z')])
  assert.deepEqual(wallTimes('', 'UTC'), [])
})
test('copied requests, threads, messages, and tool items count once', () => {
  const t = '2026-04-11T02:10Z'
  const a = report('a', event(t, 'shared'))
  const b = report('b', event(t, 'shared'), event(t, 'another'))
  a.activity = b.activity = [[Date.parse(t), 'msg', 'thread']]
  a.actions = b.actions = [[Date.parse(t), 'action', 1]]
  const r = summary([a, b])
  assert.equal(r.total, 170)
  assert.equal(r.prompts, 1)
  assert.equal(r.threads, 1)
  assert.equal(r.hours[19], 1)
  assert.equal(r.tools[1].total, 1)
  assert.equal(r.tools[1].peak.name, '2026-04-10')
  assert.equal(r.sessions, 1)
  assert.equal(r.duplicates, 1)
  assert.equal(
    r.hosts.reduce((sum, h) => sum + h.value, 0),
    r.total,
  )
})
test('a duplicate timestamped in the new year does not replace an earlier request', () => {
  const a = report('a', event('2026-01-01T07:01Z', 'id'))
  const b = report('b', event('2026-01-01T06:59Z', 'id'))
  assert.equal(summary([a, b]).total, 0)
  assert.equal(summary([b, a], 'America/Phoenix', 2025).total, 85)
})
test('streak spans leap day and spring clock change, starting dates sort chronologically', () => {
  const dates = [
    '2024-03-02',
    '2024-02-29',
    '2024-03-01',
    '2024-02-28',
    '2024-03-09',
    '2024-03-10',
    '2024-03-11',
    '2024-03-12',
    '2024-03-13',
  ]
  const s = summary(
    [report('a', ...dates.map((d) => event(d + 'T18:00Z', d)))],
    'America/New_York',
    2024,
  )
  assert.deepEqual([s.streak, s.start, s.end], [5, '2024-03-09', '2024-03-13'])
  assert.equal(s.days.size, 9)
  assert.equal(s.byMonth[0].models[0].value, 170)
  assert.equal(modelLabel('claude-opus-4-5-20251101'), 'Claude Opus 4.5')
  assert.equal(modelLabel('gpt-5.6-sol'), 'GPT-5.6 Sol')
  assert.equal(summary([]).total, 0)
})
