// The emitted-output graph measures bytes. The source graph explains imports.
// Keep them separate: dynamic imports can be inlined when splitting is off.
const dictionary = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const integer = (value) => Number.isSafeInteger(value) && value >= 0
const nonEmpty = (value) => typeof value === 'string' && value.length > 0
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const isCode = (edge) => !edge.external && edge.kind !== 'file-loader' && edge.kind !== 'url-token'
const isDynamic = (edge) => edge.kind === 'dynamic-import'
const delta = (before, after) => ({ before, after, delta: after - before })
const byImpact = (a, b) =>
  Math.abs(b.delta) - Math.abs(a.delta) ||
  b.after - a.after ||
  byName(a.path ?? a.name, b.path ?? b.name)

export const phases = { initial: 'Initial load', lazy: 'Lazy chunks', total: 'Combined' }
export const budgetNames = {
  growth: 'Initial growth',
  initial: 'Initial load',
  lazy: 'Lazy chunks',
  total: 'Combined',
}
export const maxFileSize = 32 * 1024 * 1024

export function parseBudget(raw) {
  if (integer(raw)) return raw
  if (typeof raw === 'string') {
    const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|kib|mib)?$/i.exec(raw.trim())
    if (match) {
      const [, n, unit = 'b'] = match
      const multiplier = { b: 1, kb: 1000, mb: 1000000, kib: 1024, mib: 1048576 }[
        unit.toLowerCase()
      ]
      // Decimal limits are inclusive. Drop any fraction smaller than a byte.
      const places = n.split('.')[1]?.length ?? 0
      if (n.length < 64) {
        const value = Number(
          (BigInt(n.replace('.', '')) * BigInt(multiplier)) / 10n ** BigInt(places),
        )
        if (integer(value)) return value
      }
    }
  }
  throw new Error('Use a nonnegative byte limit, for example 8192, 12.5kB or 8KiB.')
}

export function checkBudgets(report, budgets = {}) {
  if (!dictionary(budgets)) throw new Error('Expected a set of budget limits.')
  return Object.entries(budgets).map(([key, raw]) => {
    if (!Object.hasOwn(budgetNames, key)) throw new Error('Unknown budget ' + key)
    const limit = parseBudget(raw)
    const actual = key === 'growth' ? report.phases.initial.delta : report.phases[key].after
    return { key, limit, actual, passed: actual <= limit }
  })
}

export function parseMetafile(text, label = 'Build') {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error(label + ' needs valid JSON. Generate it with esbuild --metafile=meta.json.')
  }
}

function validate(meta, label) {
  const fail = (message) => {
    throw new Error(label + ' ' + message)
  }
  if (!dictionary(meta) || !dictionary(meta.inputs) || !dictionary(meta.outputs))
    fail('needs an esbuild metafile with inputs and outputs.')
  let total = 0
  for (const side of ['inputs', 'outputs']) {
    for (const [path, node] of Object.entries(meta[side])) {
      if (!path || !dictionary(node) || !integer(node.bytes) || !Array.isArray(node.imports))
        fail('has invalid bytes or imports in ' + path + '.')
      for (const edge of node.imports) {
        if (
          !dictionary(edge) ||
          !nonEmpty(edge.path) ||
          !nonEmpty(edge.kind) ||
          (edge.external !== undefined && typeof edge.external !== 'boolean')
        )
          fail('has an invalid import in ' + path + '.')
        if (side === 'outputs' && isCode(edge) && !Object.hasOwn(meta.outputs, edge.path))
          fail('refers to missing output ' + edge.path + '. Use the full metafile.')
      }
      if (side !== 'outputs') continue
      total += node.bytes
      if (!integer(total)) fail('exceeds the safe byte range.')
      if (
        node.entryPoint !== undefined &&
        (!nonEmpty(node.entryPoint) || !Object.hasOwn(meta.inputs, node.entryPoint))
      )
        fail('has an unknown entry point in ' + path + '.')
      if (
        node.cssBundle !== undefined &&
        (!nonEmpty(node.cssBundle) || !Object.hasOwn(meta.outputs, node.cssBundle))
      )
        fail('has a missing CSS bundle in ' + path + '.')
      if (!dictionary(node.inputs)) fail('needs output inputs in ' + path + '.')
      let accounted = 0
      for (const [input, part] of Object.entries(node.inputs)) {
        if (!Object.hasOwn(meta.inputs, input) || !dictionary(part) || !integer(part.bytesInOutput))
          fail('has an invalid input contribution for ' + input + '.')
        accounted += part.bytesInOutput
      }
      if (accounted > node.bytes) fail('attributes more than the emitted bytes in ' + path + '.')
    }
  }
  if (!Object.values(meta.outputs).some((out) => out.entryPoint))
    fail('has no entry points. Supply a complete esbuild metafile.')
}

export function packageName(path) {
  const parts = path.replaceAll('\\', '/').split('/')
  const index = parts.lastIndexOf('node_modules')
  if (index === -1) return null
  const name = parts[index + 1]
  if (!name || name.startsWith('.')) return null
  if (name.startsWith('@')) return parts[index + 2] ? name + '/' + parts[index + 2] : null
  return name
}

function walk(outputs, roots, includeDynamic) {
  const visited = new Set(roots)
  // Set iteration visits new members, so shared chunks and cycles cost one visit.
  for (const path of visited) {
    const out = outputs[path]
    if (out.cssBundle) visited.add(out.cssBundle)
    for (const edge of out.imports) {
      if (isCode(edge) && (includeDynamic || !isDynamic(edge))) visited.add(edge.path)
    }
  }
  return visited
}

function plan(meta, label, entry) {
  validate(meta, label)
  const { outputs } = meta
  const entries = Object.keys(outputs)
    .filter((path) => outputs[path].entryPoint)
    .sort()
  const dynamic = new Set()
  for (const output of Object.values(outputs)) {
    for (const edge of output.imports) if (isCode(edge) && isDynamic(edge)) dynamic.add(edge.path)
  }
  // esbuild calls dynamic chunks entry points too. Infer top-level entries
  // from the output graph. A selected source entry always overrides inference.
  const roots = entries.filter((path) =>
    entry === undefined ? !dynamic.has(path) : outputs[path].entryPoint === entry,
  )
  if (entry !== undefined && !roots.length)
    throw new Error(label + ' has no output for entry ' + entry + '. Use an exact entryPoint path.')
  let total = walk(outputs, roots, true)
  const warnings = []
  if (entry === undefined) {
    const orphans = entries.filter((path) => !total.has(path))
    if (orphans.length) {
      roots.push(...orphans)
      warnings.push(
        label +
          ' has ambiguous dynamic roots. Counting each unreachable entry as initial. Select a single entry for a narrower result.',
      )
      total = walk(outputs, roots, true)
    }
  }
  const initial = walk(outputs, roots, false)
  const lazy = new Set([...total].filter((path) => !initial.has(path)))
  return {
    meta,
    warnings,
    edgeIndex: new Map(),
    roots: [...new Set(roots.map((path) => outputs[path].entryPoint))].sort(),
    entries: [...new Set(entries.map((path) => outputs[path].entryPoint))].sort(),
    sets: { initial, lazy, total },
  }
}

// Two breadth-first trees share one queue. A module can have both a static
// path and one crossing an import() boundary, even in a cyclic source graph.
function importTree(build) {
  const { inputs } = build.meta
  const seen = [new Map(), new Map()]
  const queue = []
  function visit(path, kind, previous, dynamic) {
    if (!Object.hasOwn(inputs, path) || seen[dynamic].has(path)) return
    const node = { path, kind, previous, dynamic }
    seen[dynamic].set(path, node)
    queue.push(node)
  }
  for (const root of build.roots) visit(root, 'entry', null, 0)
  for (const node of queue) {
    for (const edge of inputs[node.path].imports) {
      if (isCode(edge)) visit(edge.path, edge.kind, node, Number(node.dynamic || isDynamic(edge)))
    }
  }
  return (path, phase) => {
    const preferred = phase === 'lazy' ? 1 : 0
    let current = seen[preferred].get(path) ?? seen[1 - preferred].get(path)
    const steps = []
    // Bound path expansion when a long chain reaches many separate packages.
    while (current && steps.length < 64) {
      steps.push({ path: current.path, kind: current.kind })
      current = current.previous
    }
    return { steps: steps.reverse(), truncated: Boolean(current) }
  }
}

function measure(build, phase) {
  const outputs = []
  const files = new Map()
  let bytes = 0,
    assigned = 0
  for (const path of [...build.sets[phase]].sort()) {
    const output = build.meta.outputs[path]
    bytes += output.bytes
    outputs.push({ path, bytes: output.bytes })
    for (const [source, { bytesInOutput: size }] of Object.entries(output.inputs)) {
      if (!size) continue
      assigned += size
      files.set(source, (files.get(source) ?? 0) + size)
    }
  }
  return { outputs, files, bytes, overhead: bytes - assigned }
}

// A barrel file may import thousands of modules, and many traces can share
// that prefix. Index each source's outgoing edges once per comparison.
function previousKind(build, parent, step) {
  const { inputs } = build.meta
  if (!Object.hasOwn(inputs, parent)) return
  let edges = build.edgeIndex.get(parent)
  if (!edges) {
    edges = new Map()
    for (const edge of inputs[parent].imports) {
      if (!isCode(edge)) continue
      const kinds = edges.get(edge.path) ?? {}
      const category = isDynamic(edge) ? 'lazy' : 'initial'
      kinds[category] ??= edge.kind
      edges.set(edge.path, kinds)
    }
    build.edgeIndex.set(parent, edges)
  }
  const kinds = edges.get(step.path)
  if (!kinds || kinds[isDynamic(step) ? 'lazy' : 'initial']) return
  return kinds.initial ?? kinds.lazy
}

// The same import can change kind between revisions. Only annotate a change
// when the same pair of files was connected by a different edge previously.
function describe(build, other, side, path, phase) {
  const { steps, truncated } = build.trace(path, phase)
  const changes = []
  for (let i = 1; i < steps.length; i++) {
    const parent = steps[i - 1].path
    const step = steps[i]
    const previous = previousKind(other, parent, step)
    if (!previous) continue
    const kinds = [previous, step.kind]
    if (side === 'before') kinds.reverse()
    changes.push({ from: parent, to: step.path, before: kinds[0], after: kinds[1] })
  }
  return { side, steps, truncated, changes }
}

function comparePhase(before, after, phase) {
  const base = measure(before, phase)
  const next = measure(after, phase)
  const groups = new Map()
  for (const path of new Set([...base.files.keys(), ...next.files.keys()])) {
    const name = packageName(path)
    if (!groups.has(name))
      groups.set(name, {
        name: name ?? 'App code',
        kind: name ? 'package' : 'app',
        before: 0,
        after: 0,
        files: [],
      })
    const group = groups.get(name)
    const file = { path, ...delta(base.files.get(path) ?? 0, next.files.get(path) ?? 0) }
    group.files.push(file)
    group.before += file.before
    group.after += file.after
  }
  const rows = [...groups.values()]
  for (const row of rows) {
    row.delta = row.after - row.before
    row.files.sort(byImpact)
    const top = row.files[0]
    const side = top.delta < 0 ? 'before' : 'after'
    const build = side === 'before' ? before : after
    const other = side === 'before' ? after : before
    row.trace = describe(build, other, side, top.path, phase)
  }
  if (base.overhead || next.overhead)
    rows.push({
      name: 'Build overhead',
      kind: 'overhead',
      files: [],
      trace: null,
      ...delta(base.overhead, next.overhead),
    })
  return {
    ...delta(base.bytes, next.bytes),
    outputs: { before: base.outputs, after: next.outputs },
    rows: rows.sort(byImpact),
  }
}

// Attribute transfers only where the *same input path* lost bytes from
// one phase and gained bytes in the other. Keep size changes separate.
function movement({ initial, lazy }) {
  const deltas = new Map()
  for (const row of initial.rows) for (const file of row.files) deltas.set(file.path, file.delta)
  let toInitial = 0,
    toLazy = 0
  for (const row of lazy.rows)
    for (const file of row.files) {
      const n = deltas.get(file.path) ?? 0
      if (n > 0 && file.delta < 0) toInitial += Math.min(n, -file.delta)
      if (n < 0 && file.delta > 0) toLazy += Math.min(-n, file.delta)
    }
  return { toInitial, toLazy }
}

export function analyze(beforeMeta, afterMeta, { entry, budgets } = {}) {
  const before = plan(beforeMeta, 'Baseline', entry)
  const after = plan(afterMeta, 'Candidate', entry)
  before.trace = importTree(before)
  after.trace = importTree(after)
  const warnings = [...before.warnings, ...after.warnings]
  if (JSON.stringify(before.roots) !== JSON.stringify(after.roots))
    warnings.push('Entry points differ across builds. Changes may include added or removed pages.')
  const shared = new Set(after.entries)
  const report = {
    version: 1,
    entry: entry ?? null,
    roots: { before: before.roots, after: after.roots },
    commonEntries: before.entries.filter((path) => shared.has(path)),
    warnings,
    phases: Object.fromEntries(
      Object.keys(phases).map((key) => [key, comparePhase(before, after, key)]),
    ),
  }
  report.movement = movement(report.phases)
  report.budgets = checkBudgets(report, budgets)
  const inspect = (path, phase, side = 'after') =>
    side === 'before'
      ? describe(before, after, side, path, phase)
      : describe(after, before, side, path, phase)
  return { report, inspect }
}

export function compare(beforeMeta, afterMeta, options) {
  return analyze(beforeMeta, afterMeta, options).report
}
