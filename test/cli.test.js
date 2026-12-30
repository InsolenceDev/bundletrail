import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const run = (...args) =>
  spawnSync(process.execPath, ['bin/bundletrail.js', ...args], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    encoding: 'utf8',
  })
const compare = (...args) => run('examples/main.json', 'examples/feature.json', ...args)
test('prints usage, comparisons and exit status for shell scripts', () => {
  assert.match(run('-h').stdout, /Usage: bundletrail/)
  const r = compare('--entry=examples/editor/main.ts', '--max-growth', '53693', '--limit', '1')
  assert.equal(r.status, 0)
  assert.match(r.stdout, /PASS Initial growth/)
  assert.match(r.stdout, /dynamic-import became import-statement/)
  assert.match(r.stdout, /3 more/)
})
test('produces complete JSON for downstream checks even on budget failure', () => {
  const r = compare('--format', 'json', '--max-initial', '200kB', '--max-growth', '10kB')
  assert.equal(r.status, 1)
  assert.equal(r.stderr, '')
  const report = JSON.parse(r.stdout)
  assert.equal(report.phases.initial.delta, 53693)
  assert.deepEqual(
    report.budgets.map((c) => c.passed),
    [false, true],
  )
})
test('formats a Markdown build summary scoped to lazy chunks', () => {
  const r = compare('--format', 'markdown', '--scope', 'lazy')
  assert.equal(r.status, 0)
  assert.match(r.stdout, /^### Bundletrail\n/)
  assert.match(r.stdout, /Lazy chunks contributors/)
  assert.match(r.stdout, /before: .* -> import\(\) examples\/editor\/highlight.ts/)
})
test('distinguishes bad input and invalid options from over-budget comparisons', () => {
  for (const r of [
    run(),
    run('package.json', 'package.json'),
    run('missing.json', 'examples/main.json'),
    compare('--oops'),
    compare('--scope', 'other'),
    compare('--limit', '0'),
    compare('--format', 'xml'),
    compare('--max-total', '12%'),
    compare('--max-growth', '1', '--max-growth=100000'),
    compare('--max-growth', '10kB', '--help'),
    compare('-h'),
    run('--help', '--format', 'json'),
    compare('--format', 'json', '--format', 'markdown'),
  ]) {
    assert.equal(r.status, 2)
    assert.equal(r.stdout, '')
    assert.match(r.stderr, /^bundletrail: /)
  }
})
