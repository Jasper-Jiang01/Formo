# Security Policy

## Supported Versions

Security fixes are applied to the latest release on the `main` branch.

## Privacy & Local-First Architecture

Formo is designed to protect commercial design assets:

- Workspaces, version history, and asset libraries are stored locally in the browser (`IndexedDB`) by default.
- Exported `.altera.json` recipes pass through a strict allow-list sanitizer (`template()` in `src/features/exploration/graph.ts`) and never include private images, client copy, filenames, or API keys.
- Self-hosted deployments keep all model credentials on your own server or in user-provided BYOK settings.

## Reporting a Vulnerability

If you discover a security vulnerability (such as SSRF in `/api/asset-fetch`, authentication bypass, credential leakage, or XSS in SVG export), please **do not** open a public GitHub issue.

Instead, report it privately via **GitHub Security Advisories** ("Report a vulnerability" in the repository's Security tab) or by emailing **jwz727501@gmail.com** with:

- A clear description of the issue and affected files/endpoints
- Minimal reproduction steps or proof-of-concept
- Potential impact assessment

We will acknowledge receipt within 48 hours and coordinate a fix before public disclosure.
