import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import base from '../examples/main.json' with { type: 'json' }
import next from '../examples/feature.json' with { type: 'json' }
import {
  analyze,
  compare,
  checkBudgets,
  parseBudget,
  parseMetafile,
  packageName,
} from '../src/core.js'
import { renderReport } from '../src/format.js'

const edge = (path, kind = 'import-statement') => ({ path, kind })
const lazy = (path) => edge(path, 'dynamic-import')
function fixture() {
  return {
    inputs: {
      'app.ts': { bytes: 15, imports: [edge('shared.ts'), lazy('opt.ts')] },
      'shared.ts': { bytes: 25, imports: [] },
      'opt.ts': { bytes: 35, imports: [edge('shared.ts')] },
      'admin.ts': { bytes: 45, imports: [edge('shared.ts')] },
    },
    outputs: {
      'app.js': {
        bytes: 10,
        imports: [edge('chunk.js'), lazy('opt.js')],
        entryPoint: 'app.ts',
        inputs: { 'app.ts': { bytesInOutput: 9 } },
      },
      'chunk.js': { bytes: 20, imports: [], inputs: { 'shared.ts': { bytesInOutput: 20 } } },
      'opt.js': {
        bytes: 30,
        imports: [edge('chunk.js')],
        entryPoint: 'opt.ts',
        inputs: { 'opt.ts': { bytesInOutput: 30 } },
      },
      'admin.js': {
        bytes: 40,
        imports: [edge('chunk.js')],
        entryPoint: 'admin.ts',
        inputs: { 'admin.ts': { bytesInOutput: 39 } },
      },
    },
  }
}
test('detects a slower first load even when total output shrinks', () => {
  const result = compare(base, next)
  const { initial, lazy, total } = result.phases
  assert.equal(initial.delta, 53693)
  assert.equal(lazy.delta, -53710)
  assert.equal(total.delta, -17)
  assert.equal(initial.rows[0].name, 'highlight.js')
  assert.equal(initial.rows[0].delta, 53528)
  assert.deepEqual(result.movement, { toInitial: 53631, toLazy: 0 })
  assert.deepEqual(initial.rows[0].trace.changes, [
    {
      from: 'examples/editor/render.ts',
      to: 'examples/editor/highlight.ts',
      before: 'dynamic-import',
      after: 'import-statement',
    },
  ])
  assert.deepEqual(lazy.rows[0].trace.changes, initial.rows[0].trace.changes)
  assert.equal(lazy.rows[0].trace.side, 'before')
  for (const phase of [initial, lazy, total]) {
    for (const k of ['before', 'after', 'delta']) {
      assert.equal(
        phase.rows.reduce((sum, row) => sum + row[k], 0),
        phase[k],
      )
    }
  }
})
test('attributes an import() restored between revisions in reverse', () => {
  const result = compare(next, base)
  assert.deepEqual(result.movement, { toInitial: 0, toLazy: 53631 })
  assert.equal(result.phases.lazy.rows[0].trace.changes[0].after, 'dynamic-import')
  assert.equal(result.phases.initial.rows[0].trace.changes[0].before, 'import-statement')
})
test('does not report a transition when an edge was already both static and dynamic', () => {
  const both = structuredClone(base)
  both.inputs['examples/editor/render.ts'].imports.push(edge('examples/editor/highlight.ts'))
  const file = 'node_modules/highlight.js/lib/core.js'
  const analysis = analyze(both, next)
  assert.deepEqual(analysis.inspect(file, 'initial').changes, [])
  assert.equal(analysis.inspect(file, 'lazy', 'before').changes.length, 1)
})
test('deduplicates shared chunks and scopes a single source entry', () => {
  const x = fixture()
  const all = compare(x, x)
  assert.deepEqual(all.roots.after, ['admin.ts', 'app.ts'])
  assert.equal(all.phases.initial.after, 70)
  assert.equal(all.phases.lazy.after, 30)
  assert.equal(all.phases.total.after, 100)
  const page = compare(x, x, { entry: 'app.ts' })
  assert.equal(page.phases.initial.after, 30)
  assert.equal(page.phases.lazy.after, 30)
  const opt = compare(x, x, { entry: 'opt.ts' })
  assert.equal(opt.phases.initial.after, 50)
  assert.equal(opt.phases.lazy.after, 0)
  assert.throws(() => compare(x, x, { entry: 'app.js' }), /no output for entry/)
})
test('uses emitted chunks for inline dynamic imports, with source evidence retained', async () => {
  const { metafile } = await build({
    entryPoints: ['examples/editor/main.ts'],
    bundle: true,
    metafile: true,
    write: false,
    minify: true,
    splitting: false,
    format: 'esm',
  })
  const { report, inspect } = analyze(metafile, metafile)
  assert.equal(report.phases.lazy.after, 0)
  assert.ok(report.phases.initial.rows.find((r) => r.name === 'highlight.js').after > 0)
  assert.equal(
    inspect('examples/editor/highlight.ts', 'initial').steps.at(-1).kind,
    'dynamic-import',
  )
})
test('includes linked CSS once, excludes external imports, sourcemaps and file assets', async () => {
  const { metafile } = await build({
    stdin: {
      contents:
        "import './theme.css'; import logo from './logo.png'; import 'external'; console.log(logo)",
    },
    outdir: 'static',
    bundle: true,
    write: false,
    metafile: true,
    sourcemap: true,
    format: 'esm',
    plugins: [
      {
        name: 'sample',
        setup(builder) {
          builder.onResolve({ filter: /^external$/ }, ({ path }) => ({ path, external: true }))
          builder.onResolve({ filter: /\.(css|png)$/ }, ({ path }) => ({ path, namespace: 'fake' }))
          builder.onLoad({ filter: /\.png$/ }, () => ({ contents: 'fake', loader: 'file' }))
          builder.onLoad({ filter: /\.css$/ }, () => ({
            contents: 'main{background:url(./logo.png)}',
            loader: 'css',
          }))
        },
      },
    ],
  })
  const { phases } = compare(metafile, metafile)
  assert.deepEqual(
    phases.initial.outputs.after.map((o) => o.path),
    ['static/stdin.css', 'static/stdin.js'],
  )
  assert.equal(
    phases.initial.after,
    metafile.outputs['static/stdin.css'].bytes + metafile.outputs['static/stdin.js'].bytes,
  )
})
test('handles output cycles and traces source cycles without counting twice', () => {
  const x = fixture()
  x.outputs['chunk.js'].imports.push(edge('app.js'))
  x.inputs['shared.ts'].imports.push(edge('app.ts'))
  const { report, inspect } = analyze(x, x, { entry: 'app.ts' })
  assert.equal(report.phases.total.after, 60)
  assert.deepEqual(
    inspect('shared.ts', 'lazy').steps.map((s) => s.path),
    ['app.ts', 'opt.ts', 'shared.ts'],
  )
  assert.deepEqual(
    inspect('shared.ts', 'initial').steps.map((s) => s.path),
    ['app.ts', 'shared.ts'],
  )
})
test('flags ambiguous roots for a dynamic cycle and changed entry sets', () => {
  const x = fixture()
  const y = fixture()
  y.outputs['opt.js'].imports.push(lazy('app.js'))
  const report = compare(x, y)
  assert.match(report.warnings.join(' '), /ambiguous dynamic roots/)
  assert.match(report.warnings.join(' '), /Entry points differ/)
  assert.equal(report.phases.total.after, 100)
})
test('reports duplicate source contributions and preserves unassigned output bytes', () => {
  const x = fixture()
  x.outputs['app.js'].inputs['shared.ts'] = { bytesInOutput: 1 }
  const initial = compare(x, x).phases.initial
  assert.equal(initial.rows.find((r) => r.kind === 'overhead').after, 1)
  assert.equal(
    initial.rows.find((r) => r.kind === 'app').files.find((f) => f.path === 'shared.ts').after,
    21,
  )
})
test('groups scoped, nested, pnpm and Windows paths by the nearest package', () => {
  assert.equal(packageName('node_modules/one/node_modules/@scope/two/main.js'), '@scope/two')
  assert.equal(packageName('node_modules/.pnpm/one@1/node_modules/one/file.js'), 'one')
  assert.equal(packageName('app\\node_modules\\@scope\\pkg\\mod.js'), '@scope/pkg')
  assert.equal(packageName('app/src/file.ts'), null)
})
test('bounds import trails and preserves the leaf on unusually deep graphs', () => {
  const x = fixture()
  for (let i = 0; i < 2500; i++) {
    x.inputs['x' + i] = { bytes: 1, imports: [edge(i === 2499 ? 'shared.ts' : 'x' + (i + 1))] }
  }
  x.inputs['app.ts'].imports = [edge('x0')]
  const { steps, truncated } = analyze(x, x, { entry: 'app.ts' }).inspect('shared.ts', 'initial')
  assert.equal(steps.length, 64)
  assert.equal(steps.at(-1).path, 'shared.ts')
  assert.ok(truncated)
})
test('parses byte budgets exactly and rejects malformed limits', () => {
  for (const [raw, n] of [
    ['1.001kB', 1001],
    ['3.5 KiB', 3584],
    ['1.20 MB', 1200000],
    ['2MiB', 2097152],
    ['0.9B', 0],
    [0, 0],
    ['1', 1],
  ]) {
    assert.equal(parseBudget(raw), n)
  }
  for (const value of [true, null, NaN, 'x', '8 kbps', '100%', '2e3', -1, '9007199254740992', '']) {
    assert.throws(() => parseBudget(value), /nonnegative/)
  }
})
test('checks inclusive and simultaneous limits including a negative change', () => {
  const result = compare(base, next, {
    budgets: { growth: 53693, total: 139454, lazy: 0, initial: '139.455kB' },
  })
  assert.deepEqual(
    result.budgets.map((c) => c.passed),
    [true, false, true, true],
  )
  assert.equal(checkBudgets(compare(next, base), { growth: 0 })[0].passed, true)
  assert.throws(() => checkBudgets(result, { unknown: 1 }), /Unknown budget/)
})
test('handles a BOM and rejects broken, partial or impossible metadata', () => {
  assert.deepEqual(parseMetafile('\uFEFF{}'), {})
  assert.throws(() => parseMetafile('{', 'Next'), /Next needs valid JSON/)
  for (const mutate of [
    (x) => delete x.inputs,
    (x) => (x.outputs['chunk.js'].bytes = -1),
    (x) => (x.outputs['chunk.js'].bytes = Number.MAX_SAFE_INTEGER),
    (x) => (x.inputs['app.ts'].imports = [null]),
    (x) => delete x.outputs['opt.js'],
    (x) => (x.outputs['chunk.js'].inputs['shared.ts'].bytesInOutput = 21),
    (x) => (x.outputs['app.js'].entryPoint = 'unknown.ts'),
    (x) => (x.outputs['app.js'].cssBundle = 'missing.css'),
    (x) => (x.outputs = {}),
  ]) {
    const broken = fixture()
    mutate(broken)
    assert.throws(() => compare(base, broken), /Candidate/)
  }
})
test('renders metadata as inert paths in text and indented Markdown, with literal JSON', () => {
  const report = compare(base, next)
  report.entry = 'path\n# title\u001b[0m'
  const markdown = renderReport(report, { format: 'markdown' })
  assert.ok(
    markdown
      .split('\n')
      .slice(2)
      .every((line) => line.startsWith('    ')),
  )
  assert.doesNotMatch(renderReport(report), /\u001b|\n# title/)
  assert.deepEqual(JSON.parse(renderReport(report, { format: 'json' })), report)
})
