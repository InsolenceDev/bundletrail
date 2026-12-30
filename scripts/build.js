import { build } from 'esbuild'
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
for (const file of ['index.html', 'mark.svg']) await copyFile('src/' + file, 'dist/' + file)
await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  loader: { '.woff2': 'file' },
  outdir: 'dist',
})
const files = [
  'LICENSE',
  'node_modules/@fontsource-variable/manrope/LICENSE',
  'node_modules/@fontsource/ibm-plex-mono/LICENSE',
  'node_modules/esbuild/LICENSE.md',
]
const texts = await Promise.all(
  files.map(async (path) => path + '\n\n' + (await readFile(path, 'utf8'))),
)
await writeFile('dist/licenses.txt', texts.join('\n\n-----\n\n'))
