import assert from 'node:assert/strict'
import { run } from './check.js'
import { compare } from '../src/core.js'
import base from '../examples/main.json' with { type: 'json' }
import next from '../examples/feature.json' with { type: 'json' }

await run(async ({ page, context, get, click, download, fit, scan }) => {
  const text = (id) => get(id).textContent()
  const select = (phase) => page.locator('[data-phase="' + phase + '"]').click()
  async function openOutputs() {
    await page.locator('#outputs summary').click()
    // The native details element queues a toggle event after the click.
    // Wait for the lazy list to render before reading its contents.
    await get('chunks').locator('h3').first().waitFor()
  }
  const data = (name, meta) => ({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(typeof meta === 'string' ? meta : JSON.stringify(meta)),
  })

  // Match actual downloaded files against the public API.
  assert.match(await text('movement'), /53\.6 kB moved to initial/)
  assert.match(await text('trace'), /import\(\) became static/)
  const alternate = page.locator('#trace details')
  await alternate.locator('summary').click()
  assert.match(await alternate.innerText(), /Base trail · lazy chunks · 20,522 B/)
  assert.equal(await alternate.locator('.async').innerText(), 'import()')
  await alternate.locator('summary').click()
  assert.match(await text('check'), /over 10\.0 kB/)
  await click('export')
  await scan()
  const json = await download('json')
  assert.equal(json.name, 'bundletrail.json')
  assert.deepEqual(
    JSON.parse(json.bytes.toString()),
    compare(base, next, { budgets: { growth: '10kB' } }),
  )
  await select('lazy')
  assert.equal(await text('revision'), 'Base build')
  await openOutputs()
  assert.match(await text('chunks'), /build\/highlight-/)
  await click('export')
  const md = await download('markdown')
  assert.equal(md.name, 'bundletrail.md')
  assert.match(md.bytes.toString(), /Lazy chunks contributors/)
  await select('total')
  await get('search').fill('typescript.js')
  assert.equal(await page.locator('#packages button').count(), 1)
  assert.match(await text('trace'), /typescript\.js/)
  await get('source').selectOption({ index: 0 })
  await get('search').fill('no such file')
  assert.match(await text('packages'), /No matching contributors/)
  await get('search').clear()
  await get('packages').getByText('Build overhead').click()
  assert.match(await text('trace'), /runtime code/)
  await click('swap')
  assert.equal(await text('before'), 'feature.json')
  assert.match(await text('movement'), /moved to lazy/)
  assert.match(await text('trace'), /Static import became import\(\)/)
  await click('swap')
  await get('entry').selectOption('examples/editor/main.ts')
  await click('budget')
  await scan()
  await get('limit-growth').fill('8%')
  await click('save')
  assert.match(await text('budget-error'), /nonnegative/)
  await get('limit-growth').fill('53693')
  await get('limit-total').fill('140kB')
  await click('save')
  assert.equal(await text('check'), 'All 2 budgets passed')
  await click('cli')
  await scan()
  const command = await text('command')
  assert.match(command, /--max-growth 53693 --max-total 140000 --entry=examples\/editor\/main\.ts/)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await click('copy')
  await page.getByText('Copied', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), command)
  await page.keyboard.press('Escape')
  await click('budget')
  await click('clear')
  await click('save')
  assert.equal(await text('check'), 'Set a byte budget')

  await fit(320)
  await click('load')
  await scan()
  await get('base-file').setInputFiles(data('bad.json', '{'))
  await get('next-file').setInputFiles(data('feature.json', next))
  await click('compare')
  await page.getByText(/needs valid JSON/).waitFor()
  // Real, user-selected metadata should work without external requests.
  const custom = 'example name (local).json'
  await get('base-file').setInputFiles(data(custom, base))
  await click('compare')
  await get('loader').waitFor({ state: 'hidden' })
  assert.equal(await text('before'), custom)
  assert.equal(await get('sample').isVisible(), false)
  await fit(320)
  await get('packages').getByText('marked', { exact: true }).click()
  assert.equal(await page.evaluate(() => document.activeElement.id), 'inspector')
  assert.match(await text('trace'), /marked\.esm\.js/)
  await click('back')
  assert.equal(
    await page.evaluate(() => document.activeElement.getAttribute('aria-pressed')),
    'true',
  )
  await click('cli')
  assert.match(await text('command'), /base.json next.json/)
  await page.keyboard.press('Escape')
  // Page a large base build twice. New files and the next button should
  // stay under Base, in the same order as the exported JSON.
  const many = structuredClone(base)
  const main = Object.values(many.outputs).find((o) => o.entryPoint === 'examples/editor/main.ts')
  for (let i = 0; i < 101; i++) {
    const path = 'build/chunk-' + String(i).padStart(3, '0') + '.js'
    many.outputs[path] = { bytes: 1, imports: [], inputs: {} }
    main.imports.push({ path, kind: 'import-statement' })
  }
  await click('load')
  await get('base-file').setInputFiles(data('many.json', many))
  await get('next-file').setInputFiles(data('next.json', next))
  await click('compare')
  await get('loader').waitFor({ state: 'hidden' })
  await openOutputs()
  const more = page.getByRole('button', { name: 'Show more Base files' })
  const files = get('chunks').locator('h3, .chunk code:first-child, button')
  const { before, after } = compare(many, next).phases.initial.outputs
  for (const count of [50, 100, before.length]) {
    if (count > 50) await more.click()
    assert.deepEqual(await files.allTextContents(), [
      'Base',
      ...before.slice(0, count).map((f) => f.path),
      ...(count < before.length ? ['Show more Base files'] : []),
      'Next',
      ...after.map((f) => f.path),
    ])
  }
  await click('load')
  await click('example')
  await get('sample').waitFor()
  assert.equal(await text('before'), 'main.json')
  await scan()
})
