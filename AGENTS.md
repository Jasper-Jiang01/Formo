# AGENTS.md — Altera Studio

> This repository follows the `AGENTS.md` + `.agent/rules/` convention (inspired by `CherryHQ/cherry-studio`).
> Detailed project rules live in [`.agent/rules/altera-rules.md`](.agent/rules/altera-rules.md). Every AI coding agent operating in this repository must read and follow them.

## Quick Reference

- **Stack**: Vite 8 · React 19 · TypeScript 5.9 · Tailwind CSS 4 · Zustand 5 · `@xyflow/react` · Radix UI · Pure TS exploration engine (`src/features/exploration/`).
- **Mandatory Verification Before Finishing**:
  ```bash
  npm run typecheck && npm test && npm run build
  ```
- **Non-Negotiable Invariants**:
  1. **WYSIWYG Graph**: `generate` nodes ONLY read connected upstream nodes via `collectUpstreamNodes()`. Never fall back to unrelated canvas nodes (`nodes.find(...)`).
  2. **Single Responsibility**: Editing/uploading one node (e.g. `asset`) must NEVER silently mutate other independent nodes (`palette`, `style`).
  3. **Mode Isolation**: `visual` (icon/pure visual) mode MUST NEVER overlay poster title, subtitle, badge, or CTA text. `poster` mode MUST enforce `lockedFacts` and WCAG 4.5:1 contrast (`ensureContrast`).
  4. **Transparent AI Errors & Cost Safety**: Never silently swallow AI failures (`catch { return null }`). Compress images (`<=768px JPEG`) before VLM calls. When cloud AI is enabled, mark downstream `stale` on upstream edits instead of auto-firing paid API calls.
  5. **Privacy & Local-First**: Persist workspace in IndexedDB (`src/core/persistence.ts`). Sanitize `.altera.json` recipes via `template()` allow-list — never serialize private copy, images, or API keys.
  6. **Docs Alignment**: Keep `docs/` in sync with any node system or architecture changes.
