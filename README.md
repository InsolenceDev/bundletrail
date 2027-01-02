<p align="center">
  <img src="docs/hero.svg" alt="bundletrail — Trace esbuild imports and guard initial and lazy bundle budgets in CI" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/InsolenceDev/bundletrail/actions/workflows/pages.yml">
    <img src="https://github.com/InsolenceDev/bundletrail/actions/workflows/pages.yml/badge.svg" alt="CI status" />
  </a>
  <a href="https://insolencedev.github.io/bundletrail/">
    <img src="https://img.shields.io/badge/live%20demo-bundle%20inspector-4f46e5?style=flat-square" alt="Live Bundle Inspector" />
  </a>
  <a href="https://github.com/InsolenceDev/bundletrail/releases/tag/v1.0.0">
    <img src="https://img.shields.io/badge/release-v1.0.0-38bdf8?style=flat-square" alt="Release v1.0.0" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-34d399?style=flat-square" alt="MIT License" />
  </a>
</p>

[Open the demo](https://insolencedev.github.io/bundletrail/) · [Desktop preview](docs/preview.png) · [Mobile preview](docs/mobile.png) · [See the example builds](examples/) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [Test runs](https://github.com/InsolenceDev/bundletrail/actions/workflows/pages.yml)

**A smaller build can still ship more JavaScript at startup.** Bundletrail compares two [esbuild metafiles](https://esbuild.github.io/api/#metafile), traces the imports behind the change and enforces byte budgets in CI.

<p align="center">
  <a href="https://insolencedev.github.io/bundletrail/">
    <img src="docs/demo.gif" alt="Recorded Bundletrail browser walkthrough tracing static import bloat from highlight.js, comparing base lazy chunks, filtering contributors, configuring byte budgets, and generating CLI flags." width="900" />
  </a>
</p>

## Reproduce the regression

The included editor loads syntax highlighting on demand. Its [second revision](scripts/example.js) replaces one dynamic import in [render.ts](examples/editor/render.ts) with a static import.

| Emitted bytes | Base | Next | Change |
| --- | ---: | ---: | ---: |
| Initial load | 85,762 | 139,455 | **+53,693** |
| Lazy chunks | 53,710 | 0 | −53,710 |
| Combined | 139,472 | 139,455 | −17 |

The CLI and comparison library run with **Node.js 24+** and zero runtime dependencies.

```sh
git clone https://github.com/InsolenceDev/bundletrail.git
cd bundletrail
node bin/bundletrail.js examples/main.json examples/feature.json
```

The top contributor to the initial increase is `highlight.js` at **+53,528 B**. Its import trail starts at `main.ts` and passes through `render.ts`, where the import of `highlight.ts` became static. The remaining increase comes from app code, Marked and a small decrease in build overhead.

Try a growth limit. This example intentionally exits with code **1**.

```sh
node bin/bundletrail.js examples/main.json examples/feature.json --max-growth 10kB
```

## Compare your builds

1. Build each revision using the same esbuild version, flags, working directory structure and entry points. Save the two metafiles separately. Only the paths and byte counts in these files are needed for comparison.
2. In the [browser demo](https://insolencedev.github.io/bundletrail/), choose **Load builds**, select the base and candidate files, then choose **Compare**. Files stay in the tab. The limit is 32 MiB per file.
3. Choose **Initial load**, **Lazy chunks** or **Combined** to change the contributor ranking. Search for a package or path. Select a file in **Import trail** and expand the other build’s trail, when available, to compare the two paths.
4. Open **Budgets** to try limits. **CLI setup** generates a matching command. **Export** saves a Markdown summary or full JSON report.

For example, in a project with esbuild installed, run the following on the base revision. Use `next.json` for the second build.

```sh
npx esbuild src/main.ts --bundle --format=esm --splitting --minify --outdir=dist --metafile=base.json
```

From the Bundletrail checkout, point the CLI at those files.

```sh
node bin/bundletrail.js ../app/base.json ../app/next.json \
  --entry src/main.ts --max-growth 8KiB --max-initial 180kB \
  --max-lazy 350kB --max-total 450kB --format markdown
```

| Option | Meaning |
| --- | --- |
| `--entry PATH` | Exact source `entryPoint` present in both builds. Defaults to the union of inferred roots within each build. |
| `--scope initial\|lazy\|total` | Rank contributors in this phase. Defaults to `initial`. All budgets are still checked. |
| `--limit N` | Show the first N changed contributors in text or Markdown. Defaults to 10. |
| `--format text\|markdown\|json` | JSON includes all phases, files, warnings, output sizes and budget results. |
| `--max-growth N` | Largest permitted increase in initial bytes. Use 0 for no growth. |
| `--max-initial N`, `--max-lazy N`, `--max-total N` | Absolute limits for the candidate’s initial, lazy and combined bytes. |

Limits are inclusive. Use bytes, decimal `kB` and `MB`, or binary `KiB` and `MiB`. Fractions smaller than one byte round down. Exit code **0** means all configured checks passed, **1** means a budget was exceeded and **2** means an input or option was invalid. Supply each option only once. The CLI rejects repeated limits so one flag cannot silently override another.

## Add a CI check

When the Bundletrail checkout lives in `tools/bundletrail` and a previous step produced both files, this GitHub Actions step writes the comparison to the job summary and preserves the exit code.

```yaml
- name: Check initial bundle growth
  shell: bash
  run: |
    node tools/bundletrail/bin/bundletrail.js base.json next.json \
      --max-growth 8KiB --max-initial 180kB \
      --format markdown >> "$GITHUB_STEP_SUMMARY"
```

Metafiles and exported reports can reveal local paths and private package names. Check them before posting to shared logs or artifacts.

## Use the library

```js
import { readFile } from 'node:fs/promises'
import { analyze, parseMetafile } from './src/core.js'

const load = async (file) => parseMetafile(await readFile(file, 'utf8'), file)
const { report, inspect } = analyze(
  await load('examples/main.json'),
  await load('examples/feature.json'),
  { budgets: { growth: '10kB' } },
)
console.log(report.phases.initial.delta) // 53693
console.log(inspect('examples/editor/highlight.ts', 'initial', 'after').changes)
```

## How to read the numbers

- **Initial load** follows static output imports and linked CSS from selected roots. **Lazy chunks** count the remaining outputs reachable through dynamic imports. A shared output counts once per build. An inlined dynamic import contributes to initial bytes.
- **Combined** covers reachable code and linked CSS. External imports, separate source maps, file-loader assets and CSS URL assets are excluded. These are raw emitted bytes. Compression, caching, preload behavior and actual timing depend on deployment.
- **Moved bytes** match identical input paths that shrank in one phase and grew in the other. The smaller absolute change determines the match. Renames and versioned install paths can affect attribution.
- **Contributors** use `bytesInOutput`. Package names come from the nearest `node_modules` segment, so multiple versions can share one row. Other inputs appear under app code. Unassigned emitted bytes count as build overhead.
- **Trails** use the source graph and show one shortest path, preferring the selected phase. They can include tree-shaken edges. Trails longer than 64 steps show the final 64. A trail identifies a path to investigate, without proving that it was the only cause.
- **Roots** are inferred because esbuild can label dynamic chunks as entry points. If a top-level entry is also dynamically imported, use `--entry` to measure it separately. Review warnings when entry sets change or dynamic cycles make roots ambiguous.

## Develop

```sh
npm ci --ignore-scripts
npm run example       # regenerate the real esbuild fixtures
npm test              # graph, accounting, budget, format and CLI tests
npm run build         # static site in dist/
npm run test:browser  # installed Chrome, or Edge on Windows
npm run dev           # http://127.0.0.1:4319
```

Set `BROWSER_CHANNEL=chrome` to use Chrome on Windows. Run `npm run test:browser -- --preview` to refresh the desktop and [mobile](docs/mobile.png) screenshots. The browser suite checks downloads against the library, scans for accessibility issues with axe and exercises twelve viewport widths.

## Credits and license

Bundletrail is an independent [MIT-licensed](LICENSE) tool by [Insolence](https://github.com/InsolenceDev). It builds on [Evan Wallace’s esbuild](https://github.com/evanw/esbuild) and its [metafile format](https://esbuild.github.io/api/#metafile). The two-build comparison, byte movement, source trails, budget checks and interface are implemented here.

The editor example uses [Preact](https://github.com/preactjs/preact), [Marked](https://github.com/markedjs/marked) and [Highlight.js](https://github.com/highlightjs/highlight.js). The demo includes their build metadata only. The interface self-hosts [Manrope](https://github.com/googlefonts/manrope) and [IBM Plex Mono](https://github.com/IBM/plex) via [Fontsource](https://fontsource.org/). The build includes the MIT and SIL Open Font License notices in [licenses.txt](https://insolencedev.github.io/bundletrail/licenses.txt).
