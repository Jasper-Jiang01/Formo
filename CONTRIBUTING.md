# Contributing to Formo (Altera Studio)

Thank you for your interest in contributing to **Formo**! Whether you are fixing a bug, adding a model adapter, improving canvas interactions, or sharing a sanitized visual recipe, we welcome your help.

## Development Setup

Requirements: **Node.js >= 22.18.0**

```bash
git clone https://github.com/Jasper-Jiang01/Formo.git
cd Formo
npm ci
npm run dev
```

Open `http://127.0.0.1:5179/` in your browser. No API key is required for local-first exploration, OKLab color extraction, focus remix, or SVG/PNG export.

To enable cloud AI models locally, copy `.env.example` to `.env.local` and configure your own provider key (BYOK) or local Ollama endpoint. **Never commit `.env.local` or real API keys.**

## Engineering Invariants

Before submitting a Pull Request, please review [AGENTS.md](AGENTS.md) and ensure your changes preserve Formo's core invariants:

1. **Strict WYSIWYG Graph**: Downstream nodes (`generate`, `mix`, etc.) only read explicitly connected, enabled upstream nodes via `collectUpstreamNodes()`.
2. **Single Responsibility**: Editing one node must never silently mutate independent sibling nodes.
3. **Mode Isolation**: `visual` mode must never overlay poster text/CTA; `poster` mode must preserve `lockedFacts` and WCAG 4.5:1 contrast.
4. **Transparent AI Errors & Cost Safety**: Never swallow AI failures silently; mark downstream `stale` on upstream edits when cloud AI is enabled.
5. **Local-First & Privacy**: `.altera.json` recipes and share snapshots must pass strict allow-list sanitization (no private images, copy, or keys).

## Verification Checklist

Every PR must pass all checks before merge:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Pull Request Guidelines

- Keep PRs focused on a single bug fix or feature.
- Add or update unit tests in `tests/` for core domain changes (`src/core/` or `src/features/exploration/`).
- Include before/after screenshots or a short screen recording for UI/canvas changes.
- Update relevant documentation under `docs/` if node types, shortcuts, or configuration change.
