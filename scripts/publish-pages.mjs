// Publish only the built artifacts. Keep this branch independent of main and
// push normally so a concurrent update can never be overwritten.
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const remote = git('.', 'remote', 'get-url', '--push', 'origin')
const revision = git('.', 'rev-parse', '--short', 'HEAD')
const branch = 'gh-pages'
const files = [
  'index.html',
  'mark.svg',
  'credits.txt',
  '.nojekyll',
  'scanner.mjs',
  'companion.mjs',
  'Agent-Wrapped.zip',
]
const assets = await readdir('site/assets', { withFileTypes: true })
for (const asset of assets) {
  if (!asset.isFile() || !/^(?:index|worker|sql-wasm-browser)-[-\w]+\.(?:css|js|wasm)$/.test(asset.name))
    throw Error('Unexpected site asset: ' + asset.name)
  files.push('assets/' + asset.name)
}
const dir = await mkdtemp(join(tmpdir(), 'agent-wrapped-pages-'))
try {
  await mkdir(join(dir, 'assets'))
  for (const name of files) await copyFile(join('site', name), join(dir, name))
  git(dir, 'init', '--quiet', '--initial-branch=' + branch)
  git(dir, 'remote', 'add', 'origin', remote)
  const exists = git(dir, 'ls-remote', '--heads', 'origin', 'refs/heads/' + branch)
  if (exists) {
    git(dir, 'fetch', '--quiet', '--depth=1', 'origin', branch)
    git(dir, 'update-ref', 'refs/heads/' + branch, 'FETCH_HEAD')
  }
  git(dir, 'add', '-f', '--', ...files)
  if (exists && git(dir, 'write-tree') === git(dir, 'rev-parse', 'HEAD^{tree}')) {
    console.log('The published files already match this build.')
  } else {
    git(dir, 'commit', '-m', 'Publish Agent Wrapped from ' + revision)
    git(dir, 'push', 'origin', 'HEAD:refs/heads/' + branch)
    console.log('Published ' + git(dir, 'rev-parse', 'HEAD') + ' to ' + branch)
  }
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 })
}
