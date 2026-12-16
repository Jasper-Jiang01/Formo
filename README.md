<div align="center">

# Altera Studio

### 面向设计师的节点式 AI 灵感探索画布

**把「盲盒抽卡」变成可拆解、可混搭、可编辑、可沉淀的设计工作流。**

*A node-based AI creative exploration canvas for designers — decouple color, layout, texture & mood, mix directions across branches, accumulate reusable assets, and export editable designs.*

<br />

[![React 19](https://img.shields.io/badge/React-19-111110?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-111110?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite 8](https://img.shields.io/badge/Vite-8-111110?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Node >= 22.18](https://img.shields.io/badge/Node-%3E%3D22.18-111110?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Local-First](https://img.shields.io/badge/Storage-Local--First%20IndexedDB-111110?style=flat-square)](docs/06-设计资产库与云端存储架构.md)

<br />

[为什么做 Altera](#为什么做-altera) · [核心能力](#核心能力) · [快速开始](#快速开始) · [一分钟上手](#一分钟上手) · [模型与部署](#模型与部署) · [技术架构](#技术架构) · [文档导航](#文档导航)

<br />

![Altera Studio 画布预览：参考图、需求与多方向对比](docs/assets/altera-hero.png)

</div>

---

## 为什么做 Altera

传统对话框式 AI 生图更像**盲盒抽卡**：改一次色调就丢了构图，喜欢 A 稿的配色和 B 稿的版式却没法融合，生成的海报文字容易乱码，零散的灵感也难以沉淀复用。

**Altera Studio** 为品牌、平面与产品设计师打造了一套**极简黑白、作品优先**的节点式探索画布，让每一次发散都可控、可解释、可追溯：

- **维度解耦，借你想要的**：每张参考图可独立勾选「配色 / 构图 / 质感 / 情绪」，多张参考图各司其职、互不串扰。
- **所连即所得（Strict WYSIWYG）**：每个「探索」节点只读取真正连入且启用的上游输入，画布再大也不会产生隐式上下文污染。
- **跨稿混搭与分支迭代**：对方向 A 点「借配色」、对方向 B 点「留版式」，一键合成独立组合稿；任意方向支持单版重绘或拉出新分支继续发散。
- **双模式严格隔离**：**纯视觉模式**（图标 / 主视觉 / 质感探索）绝不强行叠加海报文字；**版式海报模式**严格锁定核心事实文案、自动校对 WCAG 4.5:1 对比度，并支持导出**分层可编辑 SVG**。
- **Local-First 与隐私优先**：画布、历史版本与跨项目资产库默认存储在浏览器本地 IndexedDB；导出配方与分享链接自动脱敏，绝不泄露原图、私密文案或 API Key。

---

## 核心能力

### 1. 精简节点体系（4 核心 + 2 辅助）

| 节点 | 角色定位 | 核心能力 |
| --- | --- | --- |
| **参考（Asset）** | 视觉灵感源 | 拖入或粘贴图片，指定「参考风格 / 作为主图 / Logo / 已有原稿」；逐图勾选配色、构图、材质、情绪四个借用维度，内置裁切、调色与 OKLab 取色 |
| **需求（Brief）** | 创意与事实约束 | 输入文字或附加 TXT / Markdown / PDF 文档，AI 辅助整理润色，一键锁定标题、时间地点、角标与按钮等必留事实 |
| **情绪板（Style）** | 多图风格容器 | 框选多张参考图归组为情绪板，支持折叠为紧凑缩略卡片、调节风格强度，整组连入探索时自动与单图去重 |
| **探索（Generate）** | 多方向发散引擎 | 一次对比 1–12 个创意方向，自定义画幅、骨架、探索维度与发散程度；支持单版换稿、跨稿混搭、图层点选微调与继续分支 |
| **配色（Palette）** | 独立色板资产 | 从参考图或生成方向提取 OKLab 主色，支持锁色换组、生成配色分支与 WCAG 对比度检查 |
| **编辑（Edit）** | 独立精修与出稿 | 跟随探索方向实时预览或固化为独立稿，支持局部文字/配色精修、精准修图（主体/背景/涂抹选区）与版本回看 |

### 2. 跨项目资产沉淀（资产库）

- **外部网站采集**：在左侧「资产库」直接粘贴图片直链或任意网页链接（内置 `/api/asset-fetch` 本机代理，自动规避 CORS 并提取网页 `og:image` / `twitter:image` 封面），或直接从其他浏览器标签页拖图入库。
- **AI 好图一键保存**：探索方向卡片、方向详情页与精修节点均提供一键「存资产库」，纯视觉原图无损直存、版式海报自动光栅化并去重。
- **跨项目复用**：独立存储于本机 IndexedDB，新建或切换项目随时可用；支持按来源（AI 生成 / 网页采集 / 参考）筛选、关键词/域名搜索、色板预览、标注备注与一键插入画布。

### 3. 大画布空间组织

- **任意节点打组（`⌘G` / `⇧⌘G`）**：框选画布上任意 ≥2 个节点一键打组，划分「方向一 / 第一轮探索 / 定稿区」；支持标题栏双击改名、整组平滑拖动、**折叠/展开**、以及**整组克隆（连带内部连线）**，纯空间组织不改变任何数据流。
- **高效画布手感**：从任意节点右侧端口拖线松手即可快捷创建兼容下游节点；内置多选对齐、智能吸附与完整 `⌘Z` / `⇧⌘Z` 撤销重做栈。

### 4. 导出、配方复用与只读分享

| 场景 | 输出形式 | 说明 |
| --- | --- | --- |
| **交付与评审** | 高清 PNG · 可编辑 SVG · 评审对比长图 | SVG 保留可编辑矢量图层与文字；评审长图自动并排展示多方向与设计理由 |
| **沉淀方法论** | `.altera.json` 脱敏配方 · 技法卡 · 色板 JSON | 仅保留节点骨架、色板数值与借用维度，**自动剥离原图、客户文案与密钥** |
| **对外互动演示** | 只读示例链接 + 思维轨迹 Fork | 一键生成 7 天只读分享页，访客可替换自己的文案免费试跑并下载，或一键 Fork 原作者的探索骨架 |

---

## 快速开始

> 环境要求：**Node.js 22.18.0 或更高版本**

```sh
git clone https://github.com/Jasper-Jiang01/Altera.git
cd Altera
npm ci
npm run dev
```

打开 [http://127.0.0.1:5179](http://127.0.0.1:5179/) 即可进入工作台。**无需配置任何 API Key**，内置「月球漫游」示例可直接体验多方向对比、OKLab 取色、跨稿混搭、资产沉淀与 SVG/PNG 导出。

> macOS 用户安装依赖后，也可直接双击仓库根目录的 `启动 AI 画布.command` 一键启动。

---

## 一分钟上手

1. **体验跨稿混搭**：在内置「月球漫游」示例的「探索」节点中，对方向 A 点 **借配色**、对方向 B 点 **留版式**，拖动对比滑杆或点击 **去色比较** 检查层级，确认生成独立组合稿。
2. **体验一键沉淀**：在任意好看的生成方向右上角点 **书签图标** 一键存入资产库；打开左侧 **资产库** 面板，也可以粘贴一张外部设计网站的链接直接采集进来，跨项目随时复用。
3. **体验画布打组**：框选任意多个节点按 `⌘G` 打组，拖住标题栏整体移动，或点击折叠图标收起整块区域。

<details>
<summary>常用快捷键与手势</summary>

| 操作 | 快捷键 / 手势 |
| --- | --- |
| 聚焦底部指令栏 | `⌘ /`（Windows：`Ctrl /`） |
| 节点打组 / 解散分组 | `⌘ G` / `⇧ ⌘ G` |
| 撤销 / 重做 | `⌘ Z` / `⇧ ⌘ Z` |
| 临时平移 / 切换平移工具 | 按住 `Space` / `H` |
| 选择工具 / 适应画布视野 | `V` / `F` |
| 快捷创建下游节点 | 从节点右侧端口拖线到空白处松手 |
| 删除选中节点或解散选中分组 | `Backspace` / `Delete` |

</details>

---

## 模型与部署

打开顶栏 **模型配置**，可随时切换运行模式：

| 模式 | 适用场景 | 说明 |
| --- | --- | --- |
| **仅本机** | 排版、取色、局部精修、混搭、导出 | 零 API 费用，完全在浏览器本机运行 |
| **智能选择** | 平台托管的视觉规划、读图与生图 | 支持主备自动故障转移与意图路由；发送原图前弹窗确认，上游改动仅标「待更新」防误烧 |
| **开发者（BYOK）** | 自带密钥或本机 Ollama / LM Studio | 兼容 OpenRouter、阿里云百炼、硅基流动、火山方舟、New API / LiteLLM 统一网关及任意 OpenAI 兼容端点 |

<details>
<summary>配置云端模型密钥、独立 API 服务与 Docker 部署</summary>

默认开发与预览服务已内嵌 `/api/v1` 与 `/api/asset-fetch`。如需启用平台模型路由，在项目根目录创建 `.env.local` 并填写至少一个供应商密钥（不要使用 `VITE_` 前缀，也不要提交到 Git）：

```dotenv
ALTERA_PLATFORM_ENABLED=1
OPENROUTER_API_KEY=
SILICONFLOW_API_KEY=
DASHSCOPE_API_KEY=
ARK_API_KEY=
```

如需将 API 服务独立进程运行：

```sh
# 终端一：启动独立 API 服务（默认 127.0.0.1:5180）
npm run start:api

# 终端二：前端画布将 /api/v1/ 转发至独立服务
ALTERA_USE_API_SERVICE=1 npm run dev
```

独立服务提供 `/healthz` 与 `/api/v1/`，分享与用量记录保存在 `runtime/altera-usage.sqlite`（部署时请持久化该目录）。不要将 Vite 开发服务或 `/api/ai-proxy` 直接暴露到公网。详细说明见 [模型接入指南](docs/05-AI模型接入.md) 与 [统一网关配置](docs/gateway-new-api.md)。

</details>

---

## 技术架构

- **前端栈**：Vite 8 · React 19 · TypeScript 5.9 · Tailwind CSS 4（Warm Sand 黑白设计体系）· `@xyflow/react` · Zustand 5 + Zundo · Radix UI · Motion
- **核心引擎**：`src/features/exploration/` 与 `src/core/` 保持纯 TypeScript 领域解耦，不强耦合 React / DOM
- **验证与基准**：

```sh
npm run typecheck && npm test && npm run build
node scripts/benchmark-canvas.mjs
```

<details>
<summary>代码目录结构</summary>

| 路径 | 职责 |
| --- | --- |
| [src/canvas](src/canvas)、[src/nodes](src/nodes) | 画布视口、连线渲染、节点与空间分组组件 |
| [src/components](src/components)、[src/share](src/share) | 资产库、侧栏、底栏指令、精修面板与独立访客分享页 |
| [src/store](src/store) | 画布状态、撤销重做、分组与资产动作、自动保存 |
| [src/core](src/core)、[src/features/exploration](src/features/exploration) | 排版与配色引擎、配方脱敏校验、AI 客户端与 IndexedDB 存储 |
| [server](server) | 平台模型路由、外部网页采集代理、用量统计与只读分享服务 |
| [tests](tests)、[scripts](scripts) | 300+ 项自动化单元测试、启动脚本与画布性能基准 |

</details>

---

## 文档导航

- **使用与规范** · [节点系统与配置规范](docs/07-节点系统与配置规范.md) · [画布状态与回归验证](docs/10-画布状态与回归验证.md) · [Agent 工程规范](AGENTS.md)
- **架构与部署** · [AI 模型接入](docs/05-AI模型接入.md) · [统一网关配置](docs/gateway-new-api.md) · [前端工程化架构](docs/08-V1前端工程化架构方案.md) · [设计资产库与存储架构](docs/06-设计资产库与云端存储架构.md) · [M1 技术架构](docs/04-M1技术架构与开发清单.md)
- **产品与商业** · [产品方案](docs/02-产品方案.md) · [功能与信息架构](docs/02-功能结构与信息架构-v1.1.md) · [产品打磨与增长](docs/09-产品打磨与用户增长方案.md) · [商业方案](docs/03-商业方案.md) · [项目推进节奏](docs/01-项目推进节奏.md)
