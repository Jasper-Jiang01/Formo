<div align="center">

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/formo-logo/Formo-white.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/formo-logo/Formo-ink.svg" />
  <img alt="Formo" src="docs/assets/formo-logo/Formo-ink.svg" height="48" />
</picture>

<h3>Your Design-Native AI Brand Visual Lab</h3>

<p>
  <strong>Deconstruct references into 6-dimension Design DNA, remix with controlled variables, and ship editable layers to Figma.</strong>
</p>

<p>
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

<br />

[![GitHub Stars](https://img.shields.io/github/stars/Jasper-Jiang01/Formo?style=flat-square&color=111110&labelColor=262624)](https://github.com/Jasper-Jiang01/Formo/stargazers)
[![License](https://img.shields.io/badge/License-AGPL--3.0%20%7C%20Commercial-111110?style=flat-square)](LICENSE)
[![Local-First](https://img.shields.io/badge/Storage-Local--First%20IndexedDB-111110?style=flat-square)](SECURITY.md)
[![Node >= 22.18](https://img.shields.io/badge/Node-%3E%3D22.18-111110?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)

<p>
  <a href="https://formo-gamma.vercel.app/"><strong>🌐 Live Demo</strong></a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#self-hosting-with-docker">Docker Self-Host</a> ·
  <a href="https://github.com/Jasper-Jiang01/Formo/discussions">Discussions</a> ·
  <a href="#license">License</a>
</p>

<p>
  <sub>❤️ Like Formo? Give it a <a href="https://github.com/Jasper-Jiang01/Formo">Star on GitHub</a> to support the project!</sub>
</p>

<br />

![Formo Live Demo — Design-Native Node Canvas & Interactive Before/After Swipe Remix](docs/assets/formo-demo.gif)

</div>

---

## Why Formo

When brand and visual designers use AI, the problem is rarely "generating one pretty image" — it is **uncontrollable direction, lost visual consistency, and starting over on every new product**.

Most AI tools are either one-shot slot machines or engineering-heavy model graphs. **Formo** is built from the ground up in **designer language**: keep the product geometry from B, borrow only the palette and lighting from A, compare controlled pitch directions side-by-side, and take clean editable layers straight into Figma.

---

## Key Features

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/formo-website.png" alt="Formo Landing & Interactive Gallery" />
      <br />
      <sub><strong>Interactive Gallery & Remix Showcase</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/formo-workspace.png" alt="Formo Workspace & Design DNA" />
      <br />
      <sub><strong>Design Workspace</strong> · Design DNA & Templates</sub>
    </td>
  </tr>
</table>

### 🧬 6-Dimension Design DNA
- Automatically deconstruct any reference image into **Palette (OKLab)**, **Composition**, **Lighting**, **Material**, **Typography**, and **Mood**.
- Drag individual dimension wires downstream to transplant only what you want—zero cross-contamination between unrelated dimensions.

### 🎛️ Controlled `A + B = D` Remix & Before/After Swipe
- Combine base subjects with borrowed palettes, lighting, or layouts on a **strict WYSIWYG node canvas**.
- Inspect every remix with an in-card **Before/After swipe slider** and gene attribution chips so you always know what was kept and what was borrowed.

### 📐 Orthogonal Variation Matrix & 3D Studio
- Explore `2×3` / `3×3` orthogonal variable matrices for client pitches; editing one variable only marks affected cells stale to prevent accidental API spend.
- Built-in **Three.js 3D Studio** (`GLB` / `OBJ`) for camera angle and lighting control, plus subject protection masks to keep commercial product geometry intact.

### 🔒 Local-First Privacy & Figma-Ready Delivery
- Workspaces, version trees, and asset libraries live in your browser's **IndexedDB** by default—unreleased client assets stay on your machine.
- Export high-res PNGs, **layered editable SVGs** (compatible with Figma & Illustrator), and allow-list sanitized `.altera.json` recipes (zero private images, copy, or API keys).

---

## Quick Start

> **Requirement**: Node.js `>= 22.18.0`

```bash
git clone https://github.com/Jasper-Jiang01/Formo.git
cd Formo
npm ci
npm run dev
```

Open [http://127.0.0.1:5179/](http://127.0.0.1:5179/) in your browser. **No API key is required** to explore built-in templates, OKLab color extraction, Focus remix mode, and SVG/PNG export.

To enable cloud AI models locally, copy `.env.example` to `.env.local` and add your own provider key (BYOK).

---

## Self-Hosting with Docker

Run the full client and `/api/v1` router from a single container (default port `8787`, persistent `/data` volume):

```bash
cp .env.example .env
# Add your provider key(s) in .env (e.g. OPENROUTER_API_KEY, ARK_API_KEY, or ALTERA_GATEWAY_URL)
docker compose up -d
```

---

## Supported Models & Providers

Formo works in three modes—switch anytime in **Model Settings**:

- **Local-Only (Zero API Cost)**: Layout exploration, OKLab color extraction, local remix preview, and editable SVG/PNG export.
- **BYOK / Local Models**: Connect local **Ollama / LM Studio** or any OpenAI-compatible endpoint.
- **Cloud & Gateway**: **OpenRouter**, **OpenAI**, **Google Gemini**, **Volcengine Ark (Doubao / Seedream)**, **Alibaba DashScope**, and unified gateways (**New API / LiteLLM / One API**).

---

<details>
<summary><strong>Architecture, Shortcuts & Developer Reference</strong></summary>

### System Architecture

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

### Canvas Shortcuts

| Action | Shortcut / Gesture |
| --- | --- |
| Focus command bar | `⌘ /` (`Ctrl /`) |
| Group / Ungroup nodes | `⌘ G` / `⇧ ⌘ G` |
| Undo / Redo | `⌘ Z` / `⇧ ⌘ Z` |
| Pan canvas / Select tool / Fit view | Hold `Space` (`H`) / `V` / `F` |
| Quick-create compatible downstream node | Drag from right port and drop on empty canvas |

### Verification & Testing

```bash
npm run typecheck   # TypeScript strict check
npm run lint        # Biome static analysis
npm test            # 668 Node unit tests
npm run build       # Production Vite bundle
```

For full engineering invariants and architecture docs, see [AGENTS.md](AGENTS.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [docs/05-AI模型接入.md](docs/05-AI模型接入.md).

</details>

---

## Community & Contributing

- **Ideas, Feedback & Recipes**: Join [GitHub Discussions](https://github.com/Jasper-Jiang01/Formo/discussions)
- **Bug Reports & PRs**: Read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md)

[![Star History Chart](https://api.star-history.com/svg?repos=Jasper-Jiang01/Formo&type=Date)](https://star-history.com/#Jasper-Jiang01/Formo&Date)

---

## License

Formo uses a **User-Segmented Dual License** (see [LICENSE](LICENSE)):

- **Community Edition (AGPL-3.0)**: Free for individuals and organizations with **10 or fewer** total users under [GNU AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.txt). Any modified version hosted as a network service (SaaS) must disclose its complete source code under AGPL-3.0.
- **Commercial License**: Required for organizations with **more than 10 users**, closed-source commercial integration/white-labeling, or Enterprise features. Contact: **jwz727501@gmail.com**.
