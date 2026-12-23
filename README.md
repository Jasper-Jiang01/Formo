<div align="center">

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/formo-logo/Formo-white.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/formo-logo/Formo-ink.svg" />
  <img alt="Formo" src="docs/assets/formo-logo/Formo-ink.svg" height="44" />
</picture>

<h3>AI 品牌视觉实验室</h3>

<p>
  <strong>拆解参考图设计基因，控制变量探索提案方向，将定调后的品牌视觉沉淀为可复用配方。</strong>
</p>

<p>
  <em>An AI Brand Visual Lab (Formo / Altera Studio) — deconstruct references into 6-dimension Design DNA, explore pitch directions with orthogonal variable matrices and a Design-Native WYSIWYG node canvas, transfer brand styles across series, and package reusable, forkable visual recipes (.altera.json).</em>
</p>

<p>
  <strong>简体中文</strong> · <a href="README_EN.md">English</a>
</p>

<br />

[![React 19](https://img.shields.io/badge/React-19-111110?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-111110?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite 8](https://img.shields.io/badge/Vite-8-111110?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS 4](https://img.shields.io/badge/Tailwind-4-111110?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Node >= 22.18](https://img.shields.io/badge/Node-%3E%3D22.18-111110?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Tests](https://img.shields.io/badge/Unit%20Tests-463%20passing-12a57d?style=flat-square)](#测试与质量保障)
[![Local-First](https://img.shields.io/badge/Storage-Local--First%20IndexedDB-111110?style=flat-square)](docs/06-设计资产库与云端存储架构.md)
[![License](https://img.shields.io/badge/License-AGPL--3.0%20%7C%20Commercial-111110?style=flat-square)](LICENSE)

<br />

[产品理念](#产品理念) · [核心能力](#核心能力) · [快速开始](#快速开始) · [系统架构](#系统架构) · [模型与生产部署](#模型与生产部署) · [测试与质量保障](#测试与质量保障) · [文档导航](#文档导航)

<br />

![Formo 节点画布预览：需求、主图、参考、配色、三方向探索与精修联动](docs/assets/formo-canvas.png)

</div>

---

## 产品理念

用 AI 做品牌与视觉设计时，专业设计师最痛的从来不是“画不出一张好看的图”，而是**方向不可控、风格留不住、换个产品就得重新抽卡**——更真实的诉求是**保留 A 的配色、借用 B 的构图、锁定商品结构、把客户拍板的视觉方法沉淀下来反复复用**。

**Formo（Altera Studio）** 定位为面向品牌与视觉设计师的 **AI 品牌视觉实验室**，聚焦「**提案探索定调（A）→ 风格迁移与系列化（C）→ 配方沉淀与 Fork**」的完整工作流：

- **Design-Native 原生设计节点画布**：节点不是底层模型参数，而是设计师真正思考的维度——**6 维设计基因（配色、构图、光影、材质、字体、氛围）**、色板资产、正交变量矩阵与 3D 白模机位，严格所连即所得、维度解耦互不串扰。
- **控制变量探索提案方向**：支持 `2×3` / `3×3` 正交变量矩阵并行对比（单行换色只标旧对应行）与 `A + B = D` 跨稿混搭，让每一套提案方向都讲得清变量差异；亦提供快速聚焦入口，60 秒体验可控混搭后一键展开完整画布。
- **3D 产品棚拍与风格系列延展**：内置 Three.js 3D 白模机位控制与商品主体保护蒙版，锁定产品结构探索光影与材质；并支持将定调后的品牌视觉稳定迁移到不同主题、载体与画幅，导出高清 PNG 与**分层可编辑 SVG** 无缝衔接 Figma / Illustrator。
- **画布内置 AI 助手（`@` / `/` / `#`）**：在画布内通过 `@节点` 引用上下文、`/` 调用技能、`#` 套用视觉技法卡，直接驱动构图拆解、参考图分析与多方向探索。
- **视觉配方沉淀与 Local-First 隐私保护**：画布、版本树与跨项目资产库默认保存在浏览器 IndexedDB，严守商业客户素材隐私；一键导出经正白名单脱敏的 `.altera.json` 视觉配方与只读 Fork 链接，绝不泄露原图、私密文案或 API Key，让好方法真正可复现、可分享。

---

## 核心能力

### 1. 渐进式双工作流：官网 → 工作台 → 聚焦模式 / 节点画布

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/formo-website.png" alt="Formo 品牌官网与作品画廊" />
      <br />
      <sub><strong>品牌官网（/）</strong> · 作品画廊与跨稿混搭交互演示</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/formo-workspace.png" alt="Formo 设计工作台与 Design DNA" />
      <br />
      <sub><strong>设计工作台（#/workspace）</strong> · 基因拆解、场景模板与项目管理</sub>
    </td>
  </tr>
</table>

| 入口 | 路由 | 定位与适用场景 |
| --- | --- | --- |
| **品牌官网** | `/` | 作品轮播、跨稿混搭交互演示、示例画布入口与 FAQ（入口 JS 拆包至 6.3 KB） |
| **设计工作台** | `#/workspace` | 项目管理、三大交互试玩入口（拆解设计 / 生成套图 / 3D 棚拍）与模板快速启动 |
| **聚焦混搭模式** | `#/focus` · `#/demo` | 3 步极速完成「写需求 → 选基因 → 拿 D 稿」，移动端窄屏优先引导 |
| **完整节点画布** | `#/project/:id` | 10 类专业设计节点、任意打组（`⌘G`）、版本树回看与高精度局部编辑 |
| **只读分享与 Fork** | `/share` · `#/fork/:id` | 7 天脱敏只读演示页，访客可换字试跑或一键 Fork 探索骨架 |

### 2. 10 类专业画布节点（Strict WYSIWYG）

| 节点 | 类型 | 核心能力 |
| --- | --- | --- |
| **主图（Asset）** | 核心输入 | 拖入/粘贴图片，声明「参考风格 / 主图 / Logo / 原稿」；内置基因拆解、抠图、裁切与 OKLab 取色 |
| **需求（Brief）** | 核心输入 | 输入自然语言或附加 TXT / Markdown / PDF 文档，AI 润色并逐字锁定标题、时间地点、CTA 等必留事实 |
| **参考（Style）** | 风格聚合 | 归组多张参考图并进行风格特征分析（`MoodboardAnalyzePanel`），调节风格权重并自动去重 |
| **探索（Generate）** | 发散引擎 | 一次对比 1–12 个方向或展开 `2×3` / `3×3` 正交变量矩阵，支持单版重绘、去色比较与继续分支 |
| **设计基因（DNA）** | 基因拆解 | 分离配色、构图、光影、材质、字体、氛围 6 维基因，支持按维度独立拖线定向移植 |
| **3D 白模（Model3D）** | 空间控制 | 载入 GLB / OBJ 白模，在 Three.js 视口实时旋转机位与布光，锁定商品结构驱动生图 |
| **混搭（Mix）** | 多维收敛 | 最多支持 7 路输入融合出新稿 D，提供本机即时排版预览与云端 AI 像素级融合 |
| **配色（Palette）** | 色板资产 | 提取 OKLab 主色、锁色换组、生成配色分支与 WCAG 对比度审计 |
| **编辑（Edit）** | 精修交付 | 跟随探索方向或固化独立稿，支持局部文字/配色精修、商品保护蒙版绘制与版本树回看 |
| **系列延展（Series）** | 套图同步 | 从主定稿同步生成 3:4 / 16:9 / 1:1 / 9:16 四尺寸，支持单张锁定与文案/配色实时联动 |

### 3. 资产库、导出与协作

- **跨项目资产库**：支持粘贴图片直链或网页 URL（内置 `/api/asset-fetch` 自动提取 `og:image`）、浏览器跨标签页拖图、AI 好图一键入库去重，跨项目随时复用。
- **多格式交付**：高清 PNG、**可编辑矢量图层 SVG**（兼容 Figma / Illustrator）、多方向评审对比长图，以及自动脱敏的 `.altera.json` 可复用配方。
- **统一账号认证**：内置 Authing OIDC（手机号验证码 / 邮箱 / 微信 / QQ）与纯 JS HTTP-safe PKCE 校验，同时支持免登录离线本机模式。

---

## 快速开始

> **环境要求**：Node.js `>= 22.18.0`（使用 Node 内置 `node:sqlite` 与原生 TypeScript 运行能力）

```bash
# 1. 克隆仓库
git clone https://github.com/Jasper-Jiang01/Formo.git
cd Formo

# 2. 安装依赖
npm ci

# 3. 启动本地开发服务（前端 + 内置 API 中间件）
npm run dev
```

启动后访问 [http://127.0.0.1:5179/](http://127.0.0.1:5179/) 即可进入官网，点击 **「进入工作台」** 开始创作。**无需配置任何 API Key**，即可离线体验内置「月球漫游」示例、OKLab 取色、聚焦混搭、资产库与 SVG/PNG 导出。

<details>
<summary>常用画布快捷键与手势</summary>

| 操作 | 快捷键 / 手势 |
| --- | --- |
| 聚焦底部指令栏 | `⌘ /`（Windows：`Ctrl /`） |
| 节点打组 / 解散分组 | `⌘ G` / `⇧ ⌘ G` |
| 撤销 / 重做 | `⌘ Z` / `⇧ ⌘ Z` |
| 临时平移 / 切换平移工具 | 按住 `Space` / `H` |
| 选择工具 / 适应画布视野 | `V` / `F` |
| 快捷创建兼容下游节点 | 从节点右侧端口拖线到空白处松手 |
| 删除选中节点或分组 | `Backspace` / `Delete` |

</details>

---

## 系统架构

```mermaid
flowchart LR
  User["Browser Client"] --> Landing["/ Official Website<br/>(6.3 KB entry chunk)"]
  User --> Studio["#/workspace · #/focus · #/project/:id<br/>(Lazy StudioApp + CanvasWorkspace)"]
  Studio --> Core["Pure TS Domain Engine<br/>src/core + src/features/exploration"]
  Studio --> IDB["Local-First Storage<br/>IndexedDB + Media Deduplication"]
  Studio --> API["Node.js Server (server/start.ts)<br/>Brotli/Gzip Cache · /api/v1 · /healthz"]
  API --> Router["3-Tier AI Router (server/platform.ts)<br/>Budget · OIDC Auth · SQLite Usage"]
  Router --> Ark["Volcengine Ark<br/>Doubao 2.0 / Seedream 4.0 & 5.0 Pro"]
  Router --> GW["OpenAI-Compatible Gateway<br/>AiHubMix / OpenRouter / DashScope / Ollama"]
```

### 核心工程不变量（Engineering Invariants）

所有贡献者与 AI Coding Agent 均须遵守（详见 [AGENTS.md](AGENTS.md)）：

1. **Strict WYSIWYG Graph**：`generate` / `mix` 等节点只能读取显式连线且启用的上游节点（`collectUpstreamNodes()`），严禁隐式回退查找无关画布节点。
2. **Single Responsibility**：编辑单个节点（如上传参考图）绝不静默篡改其他独立节点（如色板或参考节点）。
3. **Mode Isolation**：`visual` 纯视觉模式绝不叠加海报文案；`poster` 版式模式必须校验 `lockedFacts` 与 WCAG 4.5:1 对比度。
4. **Cost Safety & Transparent Errors**：严禁静默吞掉 AI 错误；VLM 读图前自动压缩（`≤768px JPEG`）；开启云端 AI 时，上游编辑仅将下游标记为 `stale`，避免误烧付费额度。
5. **Privacy & Local-First**：工作区默认持久化于本机 IndexedDB；`.altera.json` 配方与分享快照严格经白名单脱敏。

<details>
<summary>核心目录结构</summary>

| 目录 | 职责 |
| --- | --- |
| `src/website/` | 品牌官网落地页、作品轮播与混搭交互演示 |
| `src/canvas/` · `src/nodes/` | React Flow 画布视口（懒加载 `WorkspaceShell`）、10 类节点与空间分组 |
| `src/components/` · `src/share/` | 工作台首页、聚焦模式、AI 助手面板、精修编辑器、登录页与只读分享页 |
| `src/store/` | Zustand 5 + Zundo 画布状态、撤销重做与自动保存 |
| `src/core/` · `src/features/exploration/` | 纯 TypeScript 排版/配色/混搭/系列引擎、设计基因与 IndexedDB 持久化 |
| `server/` | 生产静态托管（内存 Brotli/Gzip 缓存）、多档 AI 路由、OIDC 鉴权、SQLite 额度账本与对话代理 |
| `tests/` · `e2e/` · `evals/` | 463 项单元测试、8 套 Playwright E2E 回归与 Golden Eval 评测集 |

</details>

---

## 模型与生产部署

### 1. 运行模式

在工作台右上角 **模型配置** 中可随时切换：

- **仅本机**：排版、OKLab 取色、局部精修、混搭预览与 SVG/PNG 导出，零 API 费用。
- [积分、充值与补账部署说明](docs/12-内测上线部署清单.md#积分与充值)
- **平台云端（3 档路由）**：支持 `fast` / `balanced` / `high` 三档自动路由与主备故障转移，含每日积分预算保护与无限额度白名单。
- **开发者（BYOK / 本机模型）**：支持填写自有密钥或连接本机 Ollama / LM Studio，兼容任意 OpenAI 协议端点。

### 2. 环境变量参考

在本地开发时创建 `.env.local`（生产部署使用 `--env-file .env.production`，**切勿提交到 Git**）：

```dotenv
# 基础服务
ALTERA_PLATFORM_ENABLED=1
ALTERA_SERVE_DIST=1
ALTERA_USAGE_DB=/data/altera-usage.sqlite

# 额度与权限
ALTERA_AUTH_REQUIRED=0
ALTERA_DAILY_GUEST_UNITS=0
ALTERA_WELCOME_CREDITS=15
ALTERA_DAILY_PLATFORM_UNITS=600
ALTERA_MAX_TASK_UNITS=120
ALTERA_UNLIMITED_USERS=            # 逗号分隔的用户 ID 或手机号

# 火山方舟（国内直连推荐）
ARK_API_KEY=
ALTERA_ARK_PLAN=doubao-seed-2-0-lite-260428
ALTERA_ARK_VISION=doubao-seed-2-0-lite-260428
ALTERA_ARK_GENERATE=doubao-seedream-4-0-20260415
ALTERA_ARK_EDIT=doubao-seedream-4-0-20260415
ALTERA_ARK_GENERATE_HIGH=doubao-seedream-5-0-pro-260628
ALTERA_ARK_EDIT_HIGH=doubao-seedream-5-0-pro-260628

# 可选：统一网关（AiHubMix / OpenRouter / New API）
# ALTERA_GATEWAY_URL=
# ALTERA_GATEWAY_KEY=

# 可选：Authing OIDC 登录（构建前端时同步作为 --build-arg 传入）
VITE_AUTHING_ISSUER=
VITE_AUTHING_CLIENT_ID=
```

### 3. Docker 一键生产部署

项目内置 [docker-compose.yml](docker-compose.yml) 与多阶段 [Dockerfile](Dockerfile)，一条命令即可启动私有化自部署（默认监听 `8787` 端口，数据持久化在 `/data`）：

```bash
cp .env.example .env
docker compose up -d
```

如需手动构建镜像并传入 Authing OIDC 参数：

```bash
# 1. 构建镜像（若启用 Authing 登录，请传入 VITE_AUTHING_* 构建参数）
docker build \
  --build-arg VITE_AUTHING_ISSUER="https://<your-tenant>.authing.cn/oidc" \
  --build-arg VITE_AUTHING_CLIENT_ID="<your-client-id>" \
  -t altera-studio:latest .

# 2. 启动容器（持久化 /data 目录以保留用量账本与分享数据）
docker run -d \
  --name altera-studio \
  --restart unless-stopped \
  -p 8787:8787 \
  -v $(pwd)/data:/data \
  --env-file .env.production \
  altera-studio:latest

# 3. 健康与模型状态检查
curl http://127.0.0.1:8787/healthz
curl http://127.0.0.1:8787/api/v1/capabilities
```

> 更多部署细节与排查指南请参考 [内测上线部署清单](docs/12-内测上线部署清单.md) 与 [AI 模型接入指南](docs/05-AI模型接入.md)。

---

## 测试与质量保障

| 命令 | 说明 |
| --- | --- |
| `npm run typecheck` | TypeScript 严格模式全量类型检查（`tsc --noEmit`） |
| `npm test` | 运行全部 **463 项** Node 原生单元测试（`tests/*.test.ts` & `.mjs`） |
| `npm run build` | Vite 8 生产构建与多入口拆包校验（`index` / `website` / `share`） |
| `npm run lint` | Biome 静态代码检查（`src` / `server` / `e2e`） |
| `npm run test:e2e` | 运行 **8 套** Playwright 端到端回归测试 |
| `npm run eval:golden` | 运行 Golden Eval 设计语义与排版质量基准 |
| `npm run doctor` | 检查本机环境与模型接口配置健康度 |

提交改动前请确保核心验证全部通过：

```bash
npm run typecheck && npm test && npm run build
```

---

## 文档导航

- **工程与节点规范**：[AGENTS.md](AGENTS.md) · [节点系统与配置规范](docs/07-节点系统与配置规范.md) · [设计基因与变量矩阵方案](docs/16-设计基因、变量矩阵与商品保护落地方案.md) · [画布状态与回归验证](docs/10-画布状态与回归验证.md)
- **架构与存储设计**：[前端工程化架构](docs/08-V1前端工程化架构方案.md) · [设计资产库与存储架构](docs/06-设计资产库与云端存储架构.md) · [M1 技术架构](docs/04-M1技术架构与开发清单.md)
- **部署与运维手册**：[AI 模型接入](docs/05-AI模型接入.md) · [统一网关配置](docs/gateway-new-api.md) · [贡献指南](CONTRIBUTING.md) · [安全策略](SECURITY.md)

---

## 开源协议（Dual License）

Formo 采用 **用户分层双协议（参考 Cherry Studio 模式）**，详见 [LICENSE](LICENSE)：

- **社区开源版（AGPL-3.0）**：个人用户及 **10 人及以下** 的小团队可免费按 [GNU AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.txt) 使用、修改与自部署；若修改后对外提供网络服务（SaaS），须同样以 AGPL-3.0 开源全部修改代码。
- **商业与企业授权（Commercial License）**：超过 10 人的组织、需要闭源二次开发/白标托管，或需要企业级权限与共享品牌资产库时，须获取商业授权。商务与授权联系：`jwz727501@gmail.com`。
