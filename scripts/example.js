import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'

// Build both revisions with the same entry and output paths. Only the
// editor's import of highlight.ts changes between these revisions.
for (const name of ['main', 'feature']) {
  const { metafile } = await build({
    entryPoints: ['examples/editor/main.ts'],
    outdir: 'build',
    bundle: true,
    format: 'esm',
    splitting: true,
    minify: true,
    metafile: true,
    write: false,
    plugins: [
      {
        name: 'editor-revision',
        setup(build) {
          build.onLoad({ filter: /render\.ts$/ }, async ({ path }) => {
            const source = (await readFile(path, 'utf8')).replaceAll('\r\n', '\n')
            const contents =
              name === 'main'
                ? source
                : "import { colorize } from './highlight'\n" +
                  source.replace("  const { colorize } = await import('./highlight')\n", '')
            return { contents, loader: 'ts' }
          })
        },
      },
    ],
  })
  await writeFile('examples/' + name + '.json', JSON.stringify(metafile, null, 2) + '\n')
}
