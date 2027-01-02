# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| `1.x` | Yes |

## Security model

- **Local-only analysis**: Both the zero-runtime-dependency CLI and the static browser app analyze esbuild metafiles locally without making outbound network requests.
- **Bounded parsing & graph traversal**: Metafiles are capped at 32 MiB with strict JSON validation, cycle-safe output/source graph traversal, bounded 64-step import trails, and safe rendering of untrusted paths in text, Markdown, and browser HTML.
- **Path disclosure awareness**: esbuild metafiles and exported reports may include repository file paths and internal package names. Review outputs before sharing them publicly.

## Reporting a vulnerability

If you discover a security vulnerability in `bundletrail` (for example, metafile parser denial of service, XSS in the browser inspector, or Markdown injection via crafted module paths), please report it privately via GitHub Security Advisories on the `InsolenceDev/bundletrail` repository rather than opening a public issue.

Please include:

- Affected `bundletrail` version and Node.js / browser / OS environment
- Minimal reproduction steps or synthetic esbuild metafile JSON
- Expected vs. observed behavior

We aim to acknowledge reports within 72 hours and publish a fix promptly once verified.
