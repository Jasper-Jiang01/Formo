<div align="center">

# Altera Studio

### 从一张灵感，到一整套设计

**拆解你喜欢的设计，重组自己的创意，一键延展成完整的视觉系列。**

*From a single spark to a complete visual system — deconstruct any reference into 6-dimension Design DNA, explore in a 2×3/3×3 variation matrix or 3D product studio, extend into a live-synced 4-format series, and fine-tune on a WYSIWYG node canvas with editable SVG/PNG export.*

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

用 AI 做设计时，你很少会整张都满意——更常见的是**喜欢 A 的配色、B 的构图、C 的字体气质**。传统对话框生图只能整张重抽，喜欢的部分一起丢掉；生成的海报文字也容易乱码，最后还得回 Figma 重画一遍。

**Altera Studio** 把「挑选 — 组合 — 继续编辑 — 导出交付」做成核心机制，先用 **3 步聚焦模式**让你 90 秒拿到第一张组合稿 D，需要深度微调时再一键展开**节点画布**：

- **首页三大交互试玩入口**：零门槛直接体验「**拆解一张设计**（参考图一键分离配色/排版/主体/光影基因）」、「**生成一整套物料**（改一次标题四尺寸实时联动 + 单张锁定）」与「**搭建产品摄影棚**（交互式旋转 3D 机位与布光）」，并一键带入画布继续深化。
- **6 维设计基因与定向移植（Design DNA）**：将参考图拆解为**配色、构图、光影、材质、字体、氛围** 6 个可独立连线的基因维度，精准移植到混搭或探索节点，互不串扰。
- **变量矩阵与商品主体保护**：支持 2×3 / 3×3 正交变量矩阵并行对比（单行换色只标旧对应行）；商品棚拍与背景替换自动启用主体保护与蒙版精修，严守产品结构不变形。
- **90 秒聚焦混搭 + 渐进式节点画布（Strict WYSIWYG）**：既可用 3 步聚焦模式快速完成 A + B = D，也可随时展开完整节点画布；每个节点只读取真正连入且启用的上游，画布再大也不会串扰。
- **双模式严格隔离 & 整套系列延展**：**纯视觉模式**绝不强行叠加海报文字；**版式海报模式**逐字锁定核心事实文案、自动校准 WCAG 4.5:1 对比度，一键延展 3:4 / 16:9 / 1:1 / 9:16 四尺寸并导出**分层可编辑 SVG** 与高清 PNG。
- **Local-First 与隐私优先**：画布、历史版本与跨项目资产库默认存储在浏览器本地 IndexedDB；导出配方与分享链接自动脱敏，绝不泄露原图、私密文案或 API Key。

---

## 核心能力

### 1. 聚焦模式：3 步完成 A + B = D（新手与高频出稿首选）

| 步骤 | 做什么 | 核心体验 |
| --- | --- | --- |
| **1. 写需求** | 结构化填入主标题、次要信息、辅助信息与风格参考 | 无需写复杂 Prompt，支持 6 组色系预设或上传参考图自动取色，附一键示例 |
| **2. 选基因** | 对比 A / B / C 三个大卡片方向，点选基因来源 | 每张卡标明人话基因标签（配色 / 版式 / 字体气质），明确点选「借它的配色」与「留它的版式」 |
| **3. 拿 D 稿** | 对比验收、导出交付或进入画布继续精修 | 同屏提供 Before/After 对比滑杆、诚实的继承说明（保留了什么 / 改了什么 / 注意事项）、PNG/SVG 直出与一键「继续编辑」 |

> 移动端（390px 窄屏）优先引导在聚焦模式完成混搭与导出，复杂节点连线明确引导至桌面端，避免手机端操作拥挤。

### 2. 完整节点画布（4 核心 + 6 进阶，供深度精修）

| 节点 | 角色定位 | 核心能力 |
| --- | --- | --- |
| **参考（Asset）** | 视觉灵感源 | 拖入或粘贴图片，指定「参考风格 / 作为主图 / Logo / 已有原稿」；内置基因条快速拆解、自动调色、主体抠图、裁切与 OKLab 取色 |
| **需求（Brief）** | 创意与事实约束 | 输入文字或附加 TXT / Markdown / PDF 文档，AI 辅助整理润色，一键锁定标题、时间地点、角标与按钮等必留事实 |
| **情绪板（Style）** | 多图风格容器 | 框选多张参考图归组为情绪板，支持折叠为紧凑缩略卡片、调节风格强度，整组连入探索时自动与单图去重 |
| **探索（Generate）** | 多方向发散与矩阵引擎 | 一次对比 1–12 个创意方向或展开 2×3 / 3×3 正交变量矩阵；支持单版换稿、跨稿混搭、图层点选微调与继续分支 |
| **设计基因（DNA）** | 6 维基因拆解节点 | 从参考图或成稿分离配色、构图、光影、材质、字体、氛围 6 维基因，支持按维度独立拖线定向移植到混搭或探索节点 |
| **3D 白模（Model3D）** | 交互式产品棚拍机位 | 载入 GLB / OBJ 白模或在 Three.js 视口中实时调整机位角度、俯仰与布光，锁定产品结构驱动视觉生成 |
| **混搭（Mix）** | 多维度收敛节点 | 从多个上游方向、色板、参考图或 6 维基因连线组合出 D 稿（最多 7 路输入），支持本机即时排版预览与云端 AI 像素级融合 |
| **配色（Palette）** | 独立色板资产 | 从参考图或生成方向提取 OKLab 主色，支持锁色换组、生成配色分支与 WCAG 对比度检查 |
| **编辑（Edit）** | 独立精修与出稿 | 跟随探索方向实时预览或固化为独立稿，支持局部文字/配色精修、商品主体保护蒙版修图与版本回看 |
| **系列延展（Series）** | 多尺寸联动交付 | 从主定稿一键同步生成 3:4 主海报、16:9 横幅、1:1 方图与 9:16 竖版快拍，支持单张锁定与文案/色板全局联动 |

### 3. 跨项目资产沉淀（资产库）

- **外部网站采集**：在左侧「资产库」直接粘贴图片直链或任意网页链接（内置 `/api/asset-fetch` 本机代理，自动规避 CORS 并提取网页 `og:image` / `twitter:image` 封面），或直接从其他浏览器标签页拖图入库。
- **AI 好图一键保存**：探索方向卡片、方向详情页与精修节点均提供一键「存资产库」，纯视觉原图无损直存、版式海报自动光栅化并去重。
- **跨项目复用**：独立存储于本机 IndexedDB，新建或切换项目随时可用；支持按来源（AI 生成 / 网页采集 / 参考）筛选、关键词/域名搜索、色板预览、标注备注与一键插入画布。

### 4. 大画布空间组织

- **任意节点打组（`⌘G` / `⇧⌘G`）**：框选画布上任意 ≥2 个节点一键打组，划分「方向一 / 第一轮探索 / 定稿区」；支持标题栏双击改名、整组平滑拖动、**折叠/展开**、以及**整组克隆（连带内部连线）**，纯空间组织不改变任何数据流。
- **高效画布手感**：从任意节点右侧端口拖线松手即可快捷创建兼容下游节点；内置多选对齐、智能吸附与完整 `⌘Z` / `⇧⌘Z` 撤销重做栈。

### 5. 导出、配方复用与只读分享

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

---

## 一分钟上手

1. **体验首页三大交互入口**：打开首页直接切换 **「拆解一张设计」**、**「生成一整套物料」** 或 **「搭建产品摄影棚」**，实时修改标题、锁定单张尺寸或旋转产品机位，并一键带入画布继续创作。
2. **体验 3 步聚焦混搭**：点击 **「从我的需求开始」**，填入主标题生成 3 个方向，点选「借它的配色」+「留它的版式」生成组合稿 D，拖动对比滑杆查看差异并直接导出 PNG / SVG，或点击 **「继续编辑」** 展开完整画布。
3. **体验基因移植、资产沉淀与打组**：从参考图或基因节点按维度连线到混搭节点；在任意方向卡点 **书签图标** 存入资产库；框选任意多个节点按 `⌘G` 打组，拖住标题栏整体移动或折叠。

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
npm run lint && npm run eval:golden && npm run test:e2e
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
| [tests](tests)、[e2e](e2e)、[evals](evals) | 452 项单元测试、7 项 Playwright E2E 回归与 31 项 Golden Eval 基准 |

</details>

---

## 文档导航

- **使用与规范** · [设计基因与变量矩阵方案](docs/16-设计基因、变量矩阵与商品保护落地方案.md) · [可执行修复清单](docs/14-可执行修复清单.md) · [节点系统与配置规范](docs/07-节点系统与配置规范.md) · [画布状态与回归验证](docs/10-画布状态与回归验证.md) · [Agent 工程规范](AGENTS.md)
- **架构与部署** · [内测上线部署清单](docs/12-内测上线部署清单.md) · [AI 模型接入](docs/05-AI模型接入.md) · [统一网关配置](docs/gateway-new-api.md) · [前端工程化架构](docs/08-V1前端工程化架构方案.md) · [设计资产库与存储架构](docs/06-设计资产库与云端存储架构.md) · [M1 技术架构](docs/04-M1技术架构与开发清单.md)
