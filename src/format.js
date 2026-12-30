import { budgetNames, phases } from './core.js'

export function bytes(size, signed = false) {
  const n = Math.abs(size)
  const sign = size < 0 ? '-' : signed && n ? '+' : ''
  const [unit, scale] = n >= 1e6 ? ['MB', 1e6] : n >= 1e3 ? ['kB', 1e3] : ['B', 1]
  return sign + (n / scale).toFixed(scale === 1 ? 0 : 1) + ' ' + unit
}

export function changePercent({ before, after, delta }) {
  if (!before) return after ? 'New' : 'No change'
  if (!delta) return 'No change'
  const percent = (Math.abs(delta) / before) * 100
  const amount = percent < 0.1 ? '<0.1%' : percent.toFixed(1) + '%'
  return amount + (delta > 0 ? ' larger' : ' smaller')
}

// Keep terminal control characters, filenames containing newlines, and Markdown
// fence delimiters out of human-readable reports. JSON retains literal paths.
const clean = (value) =>
  value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, '?')
const signed = (n) => (n > 0 ? '+' : '') + n
const line = ({ before, after, delta }) => before + ' -> ' + after + ' B (' + signed(delta) + ' B)'

export function renderReport(report, { format = 'text', scope = 'initial', limit = 10 } = {}) {
  if (format === 'json') return JSON.stringify(report, null, 2)
  const lines = ['Bundletrail  /  ' + (report.entry ? clean(report.entry) : 'All entries'), '']
  for (const warning of report.warnings) lines.push('Note: ' + clean(warning))
  for (const [key, label] of Object.entries(phases))
    lines.push(label.padEnd(14) + line(report.phases[key]))
  const { toInitial, toLazy } = report.movement
  if (toInitial) lines.push('Matched lazy to initial: ' + toInitial + ' B')
  if (toLazy) lines.push('Matched initial to lazy: ' + toLazy + ' B')
  for (const check of report.budgets)
    lines.push(
      (check.passed ? 'PASS ' : 'FAIL ') +
        budgetNames[check.key] +
        '  ' +
        check.actual +
        ' B / ' +
        check.limit +
        ' B',
    )
  lines.push('', phases[scope] + ' contributors, by absolute change')
  const rows = report.phases[scope].rows.filter((row) => row.delta)
  if (!rows.length) lines.push('  No net changes per package.')
  for (const row of rows.slice(0, limit)) {
    lines.push('  ' + clean(row.name) + '  ' + line(row))
    if (!row.trace) continue
    const { steps, truncated, side } = row.trace
    const path = steps
      .map(
        ({ path, kind }, index) =>
          (index ? (kind === 'dynamic-import' ? ' -> import() ' : ' -> ') : '') + clean(path),
      )
      .join('')
    lines.push(
      '    ' + side + ': ' + (truncated ? '... -> ' : '') + (path || 'Source path unavailable'),
    )
    for (const change of row.trace.changes)
      lines.push(
        '    ' +
          clean(change.from) +
          ' -> ' +
          clean(change.to) +
          ': ' +
          clean(change.before) +
          ' became ' +
          clean(change.after),
      )
  }
  if (rows.length > limit)
    lines.push('  ' + (rows.length - limit) + ' more. Use --format json to inspect every file.')
  const text = lines.join('\n')
  if (format === 'markdown') {
    // An indented code block also keeps untrusted labels out of Markdown links.
    return (
      '### Bundletrail\n\n' +
      text
        .split('\n')
        .map((s) => '    ' + s)
        .join('\n')
    )
  }
  return text
}
