<div align="center">

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/formo-logo/Formo-white.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/formo-logo/Formo-ink.svg" />
  <img alt="Formo" src="docs/assets/formo-logo/Formo-ink.svg" height="44" />
</picture>

<h3>AI Brand Visual Lab</h3>

<p>
  <strong>Deconstruct references into 6-dimension Design DNA, explore pitch directions with controlled variables, and package winning brand visuals into reusable, forkable recipes.</strong>
</p>

<p>
  <strong>English</strong> · <a href="README.md">简体中文</a>
</p>

<br />

[![React 19](https://img.shields.io/badge/React-19-111110?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-111110?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite 8](https://img.shields.io/badge/Vite-8-111110?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS 4](https://img.shields.io/badge/Tailwind-4-111110?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Node >= 22.18](https://img.shields.io/badge/Node-%3E%3D22.18-111110?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Local-First](https://img.shields.io/badge/Storage-Local--First%20IndexedDB-111110?style=flat-square)](docs/06-设计资产库与云端存储架构.md)
[![License](https://img.shields.io/badge/License-AGPL--3.0%20%7C%20Commercial-111110?style=flat-square)](LICENSE)

<br />

[Why Formo](#why-formo) · [Core Capabilities](#core-capabilities) · [Quick Start](#quick-start) · [Self-Hosting (Docker)](#self-hosting-with-docker) · [Architecture](#architecture) · [License](#license)

<br />

![Formo Design-Native Node Canvas](docs/assets/formo-canvas.png)

</div>

---

## Why Formo

When brand and visual designers use AI, the hardest problem is never "generating one pretty image" — it is **uncontrollable direction, lost visual consistency, and starting over on every new product**. Real design work requires **keeping the palette from A, borrowing the lighting or composition from B, locking product geometry, and turning approved visual directions into repeatable systems**.

**Formo (Altera Studio)** is a **Design-Native AI Brand Visual Lab** built around two core principles:

- **Design-Native Primitives (Not Model Glue)**: Instead of exposing raw diffusion parameters, Formo's nodes speak designer language — **6-dimension Design DNA** (palette, composition, lighting, material, typography, mood), OKLab color assets, orthogonal variation matrices, and Three.js 3D studio lighting/camera control.
- **Strict WYSIWYG & Local-First Privacy**: Every node only reads explicitly connected upstream inputs. Workspaces, version trees, and asset libraries live in your browser's **IndexedDB** by default, keeping unreleased client assets private. Exported `.altera.json` recipes pass through a strict allow-list sanitizer — never leaking private copy, images, or API keys.

---

## Core Capabilities

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/formo-website.png" alt="Formo Landing & Interactive Gallery" />
      <br />
      <sub><strong>Landing & Interactive Gallery (/)</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/formo-workspace.png" alt="Formo Workspace & Design DNA" />
      <br />
      <sub><strong>Design Workspace (#/workspace)</strong> · Design DNA & Templates</sub>
    </td>
  </tr>
</table>

- **6-Dimension Design DNA Deconstruction**: Extract palette, composition, lighting, material, typography, and mood from any reference image, then drag individual dimension wires to transplant only what you want.
- **Interactive A + B = D Remix & Before/After Swipe**: Combine base subjects with borrowed palettes, lighting, or layouts — inspect changes with an in-card **Before/After swipe slider** and gene attribution chips.
- **Orthogonal Variation Matrix (`2×3` / `3×3`)**: Compare controlled visual variables side-by-side for client pitches; editing one row only marks affected cells stale to prevent accidental API spend.
- **3D Studio & Subject Protection**: Load GLB/OBJ models in Three.js to control camera angles and lighting, and lock product geometry while exploring materials and backdrops.
- **Editable SVG & High-Res PNG Export**: Export clean layered SVG files directly into Figma or Illustrator alongside high-res PNGs and sanitized `.altera.json` visual recipes.
- **BYOK & Multi-Provider Support**: Run 100% locally with zero API keys for offline exploration, connect local **Ollama / LM Studio**, or plug in **OpenRouter / OpenAI / Volcengine Ark / DashScope / New API**.

---

## Quick Start

> **Requirement**: Node.js `>= 22.18.0`

```bash
git clone https://github.com/Jasper-Jiang01/Formo.git
cd Formo
npm ci
npm run dev
```

Visit [http://127.0.0.1:5179/](http://127.0.0.1:5179/) to open Formo. **No API key is required** to explore built-in examples, OKLab palette extraction, Focus remix mode, and SVG/PNG export.

To enable cloud AI models locally, copy `.env.example` to `.env.local` and add your own provider key (BYOK).

---

## Self-Hosting with Docker

Formo ships with a multi-stage [Dockerfile](Dockerfile) and [docker-compose.yml](docker-compose.yml) that serves both the static client (with in-memory Brotli/Gzip caching) and the `/api/v1` router from a single container:

```bash
cp .env.example .env
# Add your provider key(s) in .env (e.g. OPENROUTER_API_KEY, ARK_API_KEY, or ALTERA_GATEWAY_URL)
docker compose up -d
```

Verify the deployment:

```bash
curl http://127.0.0.1:8787/healthz
curl http://127.0.0.1:8787/api/v1/capabilities
```

---

## Architecture

```mermaid
flowchart LR
  User["Browser Client"] --> Landing["/ Landing & Gallery"]
  User --> Studio["#/workspace · #/focus · #/project/:id"]
  Studio --> Core["Pure TS Domain Engine<br/>src/core + src/features/exploration"]
  Studio --> IDB["Local-First Storage<br/>IndexedDB + Media Deduplication"]
  Studio --> API["Node.js Server (server/start.ts)<br/>Brotli/Gzip Cache · /api/v1 · /healthz"]
  API --> Router["Multi-Tier AI Router<br/>Budget · OIDC Auth · SQLite Usage"]
  Router --> Providers["OpenRouter · OpenAI · Volcengine Ark<br/>DashScope · New API · Ollama"]
```

### Verification & Testing

```bash
npm run typecheck   # TypeScript strict check
npm run lint        # Biome static analysis
npm test            # 660+ Node unit tests
npm run build       # Production Vite bundle
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) for engineering invariants and contribution guidelines, and [SECURITY.md](SECURITY.md) for privacy and vulnerability reporting.

---

## License

Formo is available under a **User-Segmented Dual License** (see [LICENSE](LICENSE)):

- **Community Edition (AGPL-3.0)**: Free for individuals and organizations with **10 or fewer** total users under [GNU AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.txt). Any modified version hosted as a network service (SaaS) must disclose its complete source code under AGPL-3.0.
- **Commercial License**: Required for organizations with **more than 10 users**, closed-source commercial integration/white-labeling, or Enterprise features. Contact: **jwz727501@gmail.com**.
