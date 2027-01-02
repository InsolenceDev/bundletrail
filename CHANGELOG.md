# Changelog

All notable changes to **bundletrail** are documented in this file.

## [Unreleased]

### Added
- Animated dark-card hero banner (`docs/hero.svg`) visualizing initial-vs-lazy bundle shift and static import-trail detection with `prefers-reduced-motion` support.
- Recorded interactive browser comparison walkthrough (`docs/demo.gif`) and Open Graph social preview card (`docs/social-preview.png`).
- `SECURITY.md`, `CHANGELOG.md`, and SHA-pinned GitHub Release workflow (`.github/workflows/release.yml`) producing verified release archives and `SHA256SUMS.txt`.

### Changed
- Upgraded `README.md` with status badges, hero visual, and animated demo walkthrough while preserving all CLI, library, accounting, and credit documentation.

## [1.0.0]

### Added
- Zero-runtime-dependency CLI (`bin/bundletrail.js`) and comparison library (`src/core.js`) for comparing esbuild metafiles, tracing shortest source import trails, attributing moved bytes, and enforcing inclusive byte budgets (`--max-growth`, `--max-initial`, `--max-lazy`, `--max-total`).
- Offline browser comparison UI (`dist/`) with load-distribution flow chart, phase switching (`initial`, `lazy`, `total`), contributor search, side-by-side trail inspection, interactive budget configuration, and CLI/Markdown/JSON export.
- Unit and CLI test suite (`npm test`), Playwright + axe-core browser checks across 12 viewport widths (`npm run test:browser`), and GitHub Pages CI workflow.
- Hardened CLI flag validation rejecting mixed `--help` and budget flags, and deterministic waiting for lazy chunk list toggles in Chrome.
