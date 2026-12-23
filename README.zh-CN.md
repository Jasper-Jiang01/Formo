<div align="center">

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/formo-logo/Formo-white.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/formo-logo/Formo-ink.svg" />
  <img alt="Formo" src="docs/assets/formo-logo/Formo-ink.svg" height="48" />
</picture>

<h3>面向品牌与视觉设计师的 AI 视觉实验室</h3>

<p>
  <strong>拆解参考图 6 维设计基因，控制变量探索提案方向，无缝导出分层可编辑 SVG 进入 Figma。</strong>
</p>

<p>
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<br />

[![GitHub Stars](https://img.shields.io/github/stars/Jasper-Jiang01/Formo?style=flat-square&color=111110&labelColor=262624)](https://github.com/Jasper-Jiang01/Formo/stargazers)
[![License](https://img.shields.io/badge/License-AGPL--3.0%20%7C%20Commercial-111110?style=flat-square)](LICENSE)
[![Local-First](https://img.shields.io/badge/Storage-Local--First%20IndexedDB-111110?style=flat-square)](SECURITY.md)
[![Node >= 22.18](https://img.shields.io/badge/Node-%3E%3D22.18-111110?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)

<p>
  <a href="https://formo-gamma.vercel.app/"><strong>🌐 在线预览</strong></a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#docker-一键自部署">Docker 自部署</a> ·
  <a href="https://github.com/Jasper-Jiang01/Formo/discussions">社区讨论</a> ·
  <a href="#开源协议">开源协议</a>
</p>

<p>
  <sub>❤️ 喜欢 Formo？欢迎点一个 <a href="https://github.com/Jasper-Jiang01/Formo">GitHub Star</a> 支持我们！</sub>
</p>

<br />

![Formo 实机演示：工作台进入画布、三方向探索与混搭卡原图滑块对比](docs/assets/formo-demo.gif)

</div>

---

## 为什么做 Formo

用 AI 做品牌与视觉提案时，专业设计师最痛的从来不是“画不出一张好看的图”，而是**方向不可控、风格留不住、换个产品就得重新抽卡**。

市面上大多数 AI 工具要么是黑盒抽卡机，要么是面向工程师的底层模型连线图。**Formo** 从底层用**设计师的原生语言**构建：保留 B 的产品主体、只借 A 的配色与光影、并行对比控制变量的提案方向，定调后直接导出分层 SVG 进 Figma 继续精修。

---

## 核心特性

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/formo-website.png" alt="Formo 品牌官网与作品画廊" />
      <br />
      <sub><strong>作品画廊与跨稿混搭演示</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/formo-workspace.png" alt="Formo 设计工作台与 Design DNA" />
      <br />
      <sub><strong>设计工作台</strong> · 基因拆解与场景模板</sub>
    </td>
  </tr>
</table>

### 🧬 6 维设计基因拆解（Design DNA）
- 自动将参考图拆解为 **配色（OKLab）、构图、光影、材质、字体、氛围** 6 个独立维度。
- 支持按单个维度拖线定向移植到下游节点，做到“只借光影不借构图、只借配色不染主体”，彻底告别风格串扰。

### 🎛️ 可控 `A + B = D` 混搭 & 滑块对比
- 严格**所连即所得（WYSIWYG）**的节点画布，组合底图主体与参考基因生成新稿。
- 混搭结果卡片内置 **Before / After 滑动对比** 与来源基因徽章，一眼看清“保留了什么、借用了什么”。

### 📐 正交变量矩阵 & 3D 棚拍控制
- 支持 `2×3` / `3×3` 正交变量矩阵并行对比提案方向；修改单行参数仅标记受影响单元格为待更新，杜绝误烧云端额度。
- 内置 **Three.js 3D 白模棚拍**（支持 `GLB` / `OBJ` 实时调机位与布光）及商品主体保护蒙版，锁定商业产品结构探索质感与光影。

### 🔒 本地优先隐私保护 & Figma 无缝交付
- 画布、版本树与跨项目资产库默认存储在浏览器 **IndexedDB**，商业客户的未发布素材绝不外泄。
- 支持导出高清 PNG、**分层可编辑 SVG**（兼容 Figma / Illustrator），以及经白名单脱敏的 `.altera.json` 可复用视觉配方（不含原图、私密文案或 API Key）。

---

## 快速开始

> **环境要求**：Node.js `>= 22.18.0`

```bash
git clone https://github.com/Jasper-Jiang01/Formo.git
cd Formo
npm ci
npm run dev
```

启动后访问 [http://127.0.0.1:5179/](http://127.0.0.1:5179/) 即可使用。**无需配置任何 API Key**，即可离线体验内置商业模板、OKLab 取色、聚焦混搭与 SVG/PNG 导出。

如需在本地开启云端 AI 生图与视觉分析，复制 `.env.example` 为 `.env.local` 并填入自有模型密钥（BYOK）即可。

---

## Docker 一键自部署

单容器同时托管前端静态资源与 `/api/v1` 服务（默认监听 `8787` 端口，数据持久化在 `/data` 卷）：

```bash
cp .env.example .env
# 在 .env 中按需填入模型密钥（如 ARK_API_KEY、OPENROUTER_API_KEY 或 ALTERA_GATEWAY_URL）
docker compose up -d
```

---

## 支持的模型与运行模式

在工作台右上角 **模型配置** 中可随时切换：

- **仅本机（零 API 费用）**：排版探索、OKLab 取色、本机混搭预览与可编辑 SVG/PNG 导出。
- **开发者（BYOK / 本地模型）**：支持填写自有密钥或连接本机 **Ollama / LM Studio**，兼容任意 OpenAI 协议端点。
- **云端模型与统一网关**：支持 **火山方舟（豆包 / Seedream）**、**通义千问（DashScope）**、**OpenRouter**、**OpenAI**、**Google Gemini**，以及 **New API / LiteLLM / One API** 统一网关。

---

<details>
<summary><strong>系统架构、常用快捷键与开发者参考</strong></summary>

### 系统架构

```mermaid
flowchart LR
  User["Browser Client"] --> Landing["/ 官网与作品画廊"]
  User --> Studio["#/workspace · #/focus · #/project/:id"]
  Studio --> Core["Pure TS 领域引擎<br/>src/core + src/features/exploration"]
  Studio --> IDB["Local-First 本地存储<br/>IndexedDB + 媒体去重"]
  Studio --> API["Node.js 服务 (server/start.ts)<br/>Brotli/Gzip 缓存 · /api/v1 · /healthz"]
  API --> Router["多档 AI 路由<br/>预算熔断 · OIDC 鉴权 · SQLite 账本"]
  Router --> Providers["火山方舟 · OpenRouter · OpenAI<br/>DashScope · New API · Ollama"]
```

### 常用画布快捷键

| 操作 | 快捷键 / 手势 |
| --- | --- |
| 聚焦底部指令栏 | `⌘ /`（Windows：`Ctrl /`） |
| 节点打组 / 解散分组 | `⌘ G` / `⇧ ⌘ G` |
| 撤销 / 重做 | `⌘ Z` / `⇧ ⌘ Z` |
| 临时平移 / 选择工具 / 适应视野 | 按住 `Space`（`H`）/ `V` / `F` |
| 快捷创建兼容下游节点 | 从节点右侧端口拖线到空白处松手 |

### 验证与测试命令

```bash
npm run typecheck   # TypeScript 严格类型检查
npm run lint        # Biome 静态检查
npm test            # 668 项 Node 原生单元测试
npm run build       # Vite 生产构建
```

更多工程不变量与详细配置，请参考 [AGENTS.md](AGENTS.md)、[CONTRIBUTING.md](CONTRIBUTING.md) 与 [AI 模型接入指南](docs/05-AI模型接入.md)。

</details>

---

## 社区与贡献

- **建议、反馈与配方交流**：欢迎前往 [GitHub Discussions](https://github.com/Jasper-Jiang01/Formo/discussions)
- **Bug 反馈与 PR 贡献**：请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [SECURITY.md](SECURITY.md)

[![Star History Chart](https://api.star-history.com/svg?repos=Jasper-Jiang01/Formo&type=Date)](https://star-history.com/#Jasper-Jiang01/Formo&Date)

---

## 开源协议

Formo 采用 **用户分层双协议（参考 Cherry Studio 模式）**，详见 [LICENSE](LICENSE)：

- **社区开源版（AGPL-3.0）**：个人用户及 **10 人及以下** 的小团队可免费按 [GNU AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.txt) 使用、修改与自部署；若修改后对外提供网络服务（SaaS），须同样以 AGPL-3.0 开源全部修改代码。
- **商业与企业授权（Commercial License）**：超过 10 人的组织、需要闭源二次开发/白标托管，或需要企业级权限与共享品牌资产库时，须获取商业授权。商务与授权联系：**jwz727501@gmail.com**。
