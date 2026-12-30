#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFile, stat } from 'node:fs/promises'
import { compare, maxFileSize, parseMetafile, phases, budgetNames } from '../src/core.js'
import { renderReport } from '../src/format.js'

const usage = [
  'Usage: bundletrail BASE.json NEXT.json [options]',
  '',
  'Compare two esbuild metafiles. All sizes are emitted bytes.',
  '  --entry PATH       Compare one source entryPoint shared by both builds',
  '  --scope NAME       Contributor list: initial (default), lazy, total',
  '  --limit N          Number of changed contributors to display (default 10)',
  '  --format NAME      text (default), markdown, json (all data)',
  '  --max-growth N     Maximum increase in initial bytes',
  '  --max-initial N    Maximum initial bytes in the candidate',
  '  --max-lazy N       Maximum combined lazy bytes in the candidate',
  '  --max-total N      Maximum initial + lazy bytes in the candidate',
  '  -h, --help         Show this help',
  '',
  'Limits accept B, kB, MB, KiB, MiB, or a plain byte count.',
  'Exit: 0 within limits, 1 over budget, 2 invalid input or options.',
].join('\n')

async function load(path, label) {
  const info = await stat(path)
  if (!info.isFile() || info.size > maxFileSize)
    throw new Error(label + ' must be a JSON file up to 32 MiB.')
  return parseMetafile(await readFile(path, 'utf8'), label)
}

async function main() {
  const { values, positionals, tokens } = parseArgs({
    allowPositionals: true,
    tokens: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      entry: { type: 'string' },
      scope: { type: 'string', default: 'initial' },
      limit: { type: 'string', default: '10' },
      format: { type: 'string', default: 'text' },
      ...Object.fromEntries(
        Object.keys(budgetNames).map((key) => ['max-' + key, { type: 'string' }]),
      ),
    },
  })
  const flags = tokens.filter((token) => token.kind === 'option').map((token) => token.name)
  if (new Set(flags).size !== flags.length) throw new Error('Supply each option only once.')
  if (values.help) {
    if (tokens.length !== 1) throw new Error('Use --help on its own, without comparison options.')
    console.log(usage)
    return
  }
  if (positionals.length !== 2)
    throw new Error('Pass BASE.json and NEXT.json. Use --help for usage.')
  if (!Object.hasOwn(phases, values.scope))
    throw new Error('Choose initial, lazy or total for --scope.')
  if (!['text', 'json', 'markdown'].includes(values.format))
    throw new Error('Choose text, json or markdown for --format.')
  if (!/^[1-9]\d*$/.test(values.limit) || !Number.isSafeInteger(Number(values.limit)))
    throw new Error('--limit must be a positive integer.')
  const budgets = {}
  for (const key of Object.keys(budgetNames)) {
    const raw = values['max-' + key]
    if (raw !== undefined) budgets[key] = raw
  }
  const [before, after] = await Promise.all([
    load(positionals[0], 'Baseline'),
    load(positionals[1], 'Candidate'),
  ])
  const report = compare(before, after, { entry: values.entry, budgets })
  console.log(renderReport(report, { ...values, limit: Number(values.limit) }))
  if (report.budgets.some((check) => !check.passed)) process.exitCode = 1
}
main().catch((error) => {
  console.error(
    'bundletrail: ' +
      error.message.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, '?'),
  )
  process.exitCode = 2
})
