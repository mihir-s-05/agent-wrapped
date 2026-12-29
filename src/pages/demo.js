import { emptyScan } from './imports.js'
import { blankFile, hash } from '../../server/readers/common.mjs'

// A repeatable fictional year. It goes through the same calendar, deduplication
// and summary functions as an imported scan and never joins real data.
export function demoScan(year) {
  const scan = emptyScan('sample')
  scan.activity = []
  scan.actions = []
  const agents = [
    ['codex', 'gpt-5.3-codex'],
    ['claude', 'claude-opus-4-6'],
    ['copilot', 'gpt-5.2'],
    ['cursor', 'composer-1'],
    ['gemini', 'gemini-3-pro'],
    ['opencode', 'deepseek-v3'],
  ]
  scan.files = agents.map(([id]) => blankFile(hash(id), id, id))
  let seed = 17
  const pick = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * n)
  }
  for (let day = 2; day < 365; day++) {
    if (pick(10) < 3 && (day < 114 || day > 132)) continue
    const count = 1 + pick(4)
    for (let i = 0; i < count; i++) {
      const index = [0, 0, 0, 0, 1, 1, 1, 2, 3, 4, 5][pick(11)]
      const file = scan.files[index]
      const key = hash([day, i].join('/'))
      const start = Date.UTC(year, 0, day, (pick(9) + pick(11) + 6) % 23, pick(60))
      const turns = 1 + pick(10)
      for (let t = 0; t < turns; t++) {
        const time = start + t * 92000
        const id = hash(key + '/' + t)
        file.events.push([
          time,
          key,
          id,
          agents[index][1],
          pick(5000),
          pick(30000),
          pick(900),
          500 + pick(3600),
        ])
        if (index < 3) {
          scan.activity.push([time, id, key])
          scan.actions.push([time, id, [0, 0, 0, 0, 1, 1, 2, 3][pick(8)]])
        }
      }
    }
  }
  return scan
}
