import './style.css'
import sampleBase from '../examples/main.json'
import sampleNext from '../examples/feature.json'
import {
  analyze,
  budgetNames,
  checkBudgets,
  parseMetafile,
  parseBudget,
  phases,
  maxFileSize,
} from './core.js'
import { bytes, changePercent, renderReport } from './format.js'
import { distribution } from './chart.js'

const $ = (id) => document.getElementById(id)
const el = (tag, text, cls) => {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (cls) node.className = cls
  return node
}
const button = (label) => {
  const node = el('button', label)
  node.type = 'button'
  return node
}
const exact = (n) => n.toLocaleString('en-US') + ' B'
const sideLabel = { before: 'Base', after: 'Next' }
const fileName = (path) => path.split(/[\\/]/).pop() || path
const sample = [
  { name: 'main.json', meta: sampleBase },
  { name: 'feature.json', meta: sampleNext },
]
let builds,
  analysis,
  report,
  scope,
  selected,
  limits,
  show,
  customized = false
let contributions

function load(buildsToUse, entry, budgets) {
  const [base, next] = buildsToUse
  const result = analyze(base.meta, next.meta, { entry, budgets })
  builds = buildsToUse
  analysis = result
  report = result.report
  contributions = new Map()
  for (const phase of ['initial', 'lazy']) {
    for (const row of report.phases[phase].rows) {
      for (const file of row.files) {
        const record = contributions.get(file.path) ?? {}
        record[phase] = file
        contributions.set(file.path, record)
      }
    }
  }
  limits = budgets
  $('before').textContent = base.name
  $('after').textContent = next.name
  $('sample').hidden = !sample.includes(base)
  $('entry').replaceChildren(
    new Option('All entries', ''),
    ...report.commonEntries.map((path) => new Option(path, path)),
  )
  $('entry').value = entry ?? ''
  $('entry').title = entry || 'All entries'
  $('messages').textContent = report.warnings.join(' ')
  $('chart').innerHTML = distribution(report)
  const { toInitial, toLazy } = report.movement
  const matches = []
  if (toInitial) matches.push(bytes(toInitial) + ' moved to initial')
  if (toLazy) matches.push(bytes(toLazy) + ' moved to lazy')
  $('movement').textContent = matches.join(' • ') || 'No matched inputs moved between phases'
  $('movement').title =
    'Matched by input path. ' + exact(toInitial) + ' to initial and ' + exact(toLazy) + ' to lazy.'
  $('outputs').open = false
  drawBudgets()
  selectPhase('initial')
  $('status').textContent =
    base.name +
    ' compared with ' +
    next.name +
    '. Initial load ' +
    changePercent(report.phases.initial) +
    '.'
}
function numbers(target, values) {
  const labels = { before: 'Base ', after: 'Next ', delta: 'Change ' }
  for (const key of ['before', 'after', 'delta']) {
    const n = values[key]
    const label = el('span', bytes(n, key === 'delta'))
    if (key === 'delta' && n) label.className = n > 0 ? 'growth' : 'saving'
    label.title = exact(n)
    label.prepend(el('span', labels[key], 'sr'))
    target.append(label)
  }
}
for (const [key, label] of Object.entries(phases)) {
  const b = button()
  b.className = 'measure'
  b.dataset.phase = key
  b.addEventListener('click', () => selectPhase(key))
  $('phases').append(b)
}
function selectPhase(key) {
  scope = key
  for (const row of $('phases').children) {
    const phase = row.dataset.phase
    const values = report.phases[phase]
    row.setAttribute('aria-pressed', String(phase === key))
    row.replaceChildren(el('span', phases[phase]))
    row.title = changePercent(values)
    numbers(row, values)
  }
  $('scope').textContent = phases[scope]
  $('search').value = ''
  $('chunks').replaceChildren()
  if ($('outputs').open) drawOutputs()
  filter()
}

function drawOutputs() {
  const root = $('chunks')
  root.replaceChildren()
  for (const side of ['before', 'after']) {
    const group = el('div')
    const files = report.phases[scope].outputs[side]
    root.append(group)
    group.append(el('h3', sideLabel[side]))
    if (!files.length) group.append(el('p', 'No emitted files.'))
    const add = (start) => {
      const stop = Math.min(start + 50, files.length)
      for (const { path, bytes: size } of files.slice(start, stop)) {
        const node = el('div', undefined, 'chunk')
        node.append(el('code', path), el('code', exact(size)))
        group.append(node)
      }
      if (stop < files.length) {
        const more = button('Show more ' + sideLabel[side] + ' files')
        more.addEventListener('click', () => {
          more.remove()
          add(stop)
        })
        group.append(more)
      }
    }
    add(0)
  }
}
$('outputs').addEventListener('toggle', () => {
  if ($('outputs').open) drawOutputs()
})

function drawBudgets() {
  const checks = report.budgets
  const fails = checks.filter((c) => !c.passed)
  let label = 'Set a byte budget'
  if (checks.length === 1) {
    const { key, passed, limit, actual } = checks[0]
    const over = actual - limit
    label =
      budgetNames[key] +
      (passed ? ' within ' : ' over ') +
      bytes(limit) +
      (passed ? '' : ' by ' + bytes(over))
  } else if (checks.length)
    label = fails.length
      ? fails.length + ' of ' + checks.length + ' budgets exceeded'
      : 'All ' + checks.length + ' budgets passed'
  $('check').textContent = label
  $('check').className = fails.length ? 'growth' : checks.length ? 'saving' : ''
  $('budget').title = checks
    .map((c) => budgetNames[c.key] + '  ' + exact(c.actual) + ' / ' + exact(c.limit))
    .join('\n')
}
function drawTrace(row, chosen = 0) {
  const root = $('trace')
  const file = row?.files[chosen]
  root.replaceChildren()
  $('revision').textContent = ''
  if (!file) {
    root.append(
      el(
        'p',
        row
          ? 'Build overhead covers runtime code, wrappers and other bytes esbuild does not assign to specific inputs. See Emitted files for output sizes.'
          : 'Select a contributor to see how it enters this build.',
      ),
    )
    return
  }
  const side = file.delta < 0 ? 'before' : 'after'
  const trace = analysis.inspect(file.path, scope, side)
  $('revision').textContent = sideLabel[side] + ' build'
  const pick = el('select')
  pick.id = 'source'
  pick.setAttribute('aria-label', 'Trace a source file')
  pick.title = file.path
  row.files.forEach((source, i) => {
    const label =
      fileName(source.path) + '   ' + bytes(source.delta, true) + '   /   ' + source.path
    pick.add(new Option(label, String(i)))
  })
  pick.selectedIndex = chosen
  pick.addEventListener('change', () => {
    drawTrace(row, pick.selectedIndex)
    $('source').focus({ preventScroll: true })
  })
  root.append(pick)
  drawSteps(root, trace)
  const sizes = el('div', undefined, 'file-sizes')
  sizes.append(el('span', 'Base  ' + exact(file.before)), el('span', 'Next  ' + exact(file.after)))
  root.append(sizes)
  // A change in the current phase alone can hide a previous lazy import.
  // Show the same input's path in every phase it reached on the other side.
  const other = side === 'after' ? 'before' : 'after'
  for (const [phase, record] of Object.entries(contributions.get(file.path))) {
    if (!record[other]) continue
    const details = el('details')
    const label =
      sideLabel[other] + ' trail · ' + phases[phase].toLowerCase() + ' · ' + exact(record[other])
    details.append(el('summary', label))
    drawSteps(details, analysis.inspect(file.path, phase, other), false)
    root.append(details)
  }
}
function drawSteps(root, trace, highlight = true) {
  if (trace.truncated) root.append(el('p', 'Showing the final 64 steps.'))
  if (!trace.steps.length)
    root.append(el('p', 'The source graph has no path to this input. Check your bundler plugins.'))
  const list = el('ol')
  trace.steps.forEach(({ path, kind }, i) => {
    const change = trace.changes.find((c) => c.from === trace.steps[i - 1]?.path && c.to === path)
    const item = el('li')
    if (change && highlight) {
      const changeText =
        change.before === 'dynamic-import'
          ? 'import() became static'
          : 'Static import became import()'
      item.append(el('span', changeText, 'changed'))
    } else if (kind === 'dynamic-import') item.append(el('span', 'import()', 'async'))
    item.append(el('code', path))
    item.title = kind
    list.append(item)
  })
  root.append(list)
}
function filter() {
  show = 40
  selected = null
  drawRows()
}
function drawRows() {
  const query = $('search').value.trim().toLowerCase()
  const matches = report.phases[scope].rows.flatMap((row) => {
    if (!query || row.name.toLowerCase().includes(query)) return [{ row, index: 0 }]
    const index = row.files.findIndex((f) => f.path.toLowerCase().includes(query))
    return index === -1 ? [] : [{ row, index }]
  })
  const root = $('packages')
  root.replaceChildren()
  const max = Math.max(1, Math.abs(matches[0]?.row.delta ?? 0))
  if (!matches.some((m) => m.row === selected)) selected = matches[0]?.row
  $('more').hidden = matches.length <= show
  if (!matches.length) {
    root.append(
      el(
        'p',
        query
          ? 'No matching contributors. Clear your search to see all paths.'
          : 'Neither build has bytes in this phase.',
      ),
    )
    drawTrace()
    return
  }
  for (const { row, index } of matches.slice(0, show)) {
    const btn = button()
    btn.className = 'line'
    const name = el('span', row.name)
    const meter = el('i')
    meter.style.width = (100 * Math.abs(row.delta)) / max + '%'
    meter.className = row.delta > 0 ? 'up' : 'down'
    name.append(meter)
    btn.append(name)
    numbers(btn, row)
    btn.setAttribute('aria-pressed', String(row === selected))
    if (row === selected) drawTrace(row, index)
    btn.addEventListener('click', () => {
      selected = row
      for (const child of root.children) child.setAttribute('aria-pressed', String(child === btn))
      drawTrace(row, index)
      $('status').textContent = 'Showing import trail for ' + row.name
      if (matchMedia('(max-width: 850px)').matches) $('inspector').focus()
    })
    root.append(btn)
  }
}
$('back').onclick = () => $('packages').querySelector('[aria-pressed=true]')?.focus()
$('search').oninput = filter
$('more').onclick = () => {
  const prev = show
  show += 40
  drawRows()
  $('packages').children[prev]?.focus()
}
$('swap').onclick = () => load([...builds].reverse(), report.entry ?? undefined, limits)
$('entry').onchange = () => load(builds, $('entry').value || undefined, limits)

function error(id, message) {
  $(id).textContent = message
}
const useSample = () => load(sample, undefined, customized ? limits : { growth: '10kB' })
$('load').onclick = () => {
  error('upload-error', '')
  $('upload').reset()
  $('loader').showModal()
}
$('example').onclick = () => {
  useSample()
  $('loader').close()
}
for (const side of ['base', 'next']) {
  const drop = $(side + '-drop')
  drop.ondragover = (e) => {
    e.preventDefault()
    drop.classList.add('drag')
  }
  drop.ondragleave = () => drop.classList.remove('drag')
  drop.ondrop = (e) => {
    e.preventDefault()
    drop.classList.remove('drag')
    if (e.dataTransfer.files.length !== 1) {
      error('upload-error', 'Drop one file per build.')
      return
    }
    error('upload-error', '')
    $(side + '-file').files = e.dataTransfer.files
  }
}
async function read(side, label) {
  const file = $(side + '-file').files[0]
  if (!file || file.size > maxFileSize) throw new Error(label + ' needs a JSON file up to 32 MiB.')
  return { name: file.name, meta: parseMetafile(await file.text(), label) }
}
let pending = 0
$('loader').onclose = () => {
  pending++
  $('compare').disabled = false
  $('upload').reset()
}
$('upload').onsubmit = async (e) => {
  e.preventDefault()
  const id = ++pending
  $('compare').disabled = true
  try {
    const pair = await Promise.all([read('base', 'Base'), read('next', 'Next')])
    if (id !== pending || !$('loader').open) return
    load(pair, undefined, customized ? limits : {})
    $('loader').close()
  } catch (err) {
    if (id === pending) error('upload-error', err.message)
  } finally {
    if (id === pending) $('compare').disabled = false
  }
}
$('budget').onclick = () => {
  error('budget-error', '')
  $('fields').replaceChildren()
  for (const [key, name] of Object.entries(budgetNames)) {
    const field = el('label')
    const value = key === 'growth' ? report.phases.initial.delta : report.phases[key].after
    const input = el('input')
    input.name = key
    input.id = 'limit-' + key
    input.placeholder = 'No limit'
    input.value = limits[key] ?? ''
    field.append(el('span', name), el('code', exact(value)), input)
    $('fields').append(field)
  }
  $('limits').showModal()
}
$('clear').onclick = () => {
  for (const input of $('fields').querySelectorAll('input')) input.value = ''
}
$('apply').onsubmit = (e) => {
  e.preventDefault()
  const next = {}
  for (const [key, raw] of new FormData(e.target)) {
    if (!raw.trim()) continue
    try {
      parseBudget(raw)
      next[key] = raw.trim()
    } catch (err) {
      error('budget-error', err.message)
      $('limit-' + key).focus()
      return
    }
  }
  report.budgets = checkBudgets(report, next)
  limits = next
  customized = true
  drawBudgets()
  $('limits').close()
}
$('cli').onclick = () => {
  const args = ['node', 'bin/bundletrail.js']
  const demo = sample.includes(builds[0])
  args.push(...(demo ? builds.map((b) => 'examples/' + b.name) : ['base.json', 'next.json']))
  args.push('--scope', scope)
  for (const { key, limit } of report.budgets) args.push('--max-' + key, String(limit))
  let notes = demo
    ? 'The sample metafiles are included.'
    : 'Save your files as base.json and next.json in the repository root.'
  if (report.entry) {
    if (/^[A-Za-z0-9_./@-]+$/.test(report.entry)) args.push('--entry=' + report.entry)
    else
      notes +=
        ' Add --entry with the selected path quoted for your shell. This command covers all entries.'
  }
  $('instructions').textContent = notes
  $('command').textContent = args.join(' ')
  $('copy-result').textContent = ''
  $('setup').showModal()
}
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('command').textContent)
    $('copy-result').textContent = 'Copied'
  } catch {
    $('copy-result').textContent = 'Select and copy the command above.'
  }
}
$('export').onclick = () => $('reports').showModal()
for (const format of ['json', 'markdown'])
  $(format).onclick = () => {
    const text = renderReport(report, { format, scope, limit: 25 }) + '\n'
    const url = URL.createObjectURL(
      new Blob([text], { type: format === 'json' ? 'application/json' : 'text/markdown' }),
    )
    const a = el('a')
    a.href = url
    a.download = 'bundletrail.' + (format === 'json' ? 'json' : 'md')
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    $('reports').close()
  }
for (const close of document.querySelectorAll('[data-close]'))
  close.onclick = () => close.closest('dialog').close()
useSample()
