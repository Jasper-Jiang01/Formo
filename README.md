<div align="center">

# Altera Studio

**面向设计师的节点式 AI 灵感探索画布**
*Node-based AI Design Exploration Canvas — Decouple references, compare distinct directions, remix & export editable designs.*

[![React 19](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite 8](https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Node >= 22.18](https://img.shields.io/badge/Node-%3E%3D22.18-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Local-First](https://img.shields.io/badge/Storage-Local--First%20IndexedDB-1fd8a4?style=flat-square)](docs/06-设计资产库与云端存储架构.md)

[为什么做 Altera](#-为什么做-altera) · [核心功能](#-核心功能) · [快速开始](#-快速开始) · [典型流程](#-典型使用流程) · [模型配置](#-模型接入与运行模式) · [文档导航](#-文档导航)

<br />

![Altera Studio 无限画布预览](docs/assets/altera-hero.png)

</div>

---

## 为什么做 Altera？

大多数 AI 设计工具要么是线性对话框（难对比、易丢上下文），要么是整图像素抽卡（字错改不了、进了 Figma 还得重画）。Altera 借鉴了 Flora 的无限画布手感，但专注于**真实的设计决策过程**——把零散参考拆成可控的设计维度，在画布上比较有实质差异的方向，再把真正有用的局部带进正式提案。

| 对比维度 | 传统对话式 AI 抽卡 | 通用媒体节点画布（文→图→视频） | **Altera Studio** |
| --- | --- | --- | --- |
| **参考图用法** | 整图喂给模型，难以控制借哪一点 | 偏黑盒绑定，难拆解设计语言 | **显式 4 维度开关**（配色 / 构图 / 质感 / 情绪），原图默认不强行入稿 |
| **产出物形态** | 不可编辑的位图，改字需重抽 | 死图/视频素材，进设计工具需重画 | **双模式隔离**：纯视觉/图标模式（零文字覆盖）+ 可编辑矢量海报（适配 Figma SVG） |
| **提案与取舍** | 线性刷屏，难向甲方解释差异 | 铺满画布，缺少设计理由与对比工具 | **并排去色对比 + 跨稿混搭（借 A 配色留 B 版式）+ 评审对比长图** |
| **隐私与起步** | 强绑云端账号与付费算力 | 空白画布上手重 | **Local-First 本地优先**，免配 Key 零成本即可体验完整本机引擎 |

---

## 核心功能

### 1. 精简 4+2 节点体系（所连即所得）
画布严格沿连线读取上游输入源，拒绝隐式越权改写：

| 分类 | 节点 | 核心能力 |
| --- | --- | --- |
| **核心节点** | **参考 (`asset`)** | 上传/粘贴单图，切换用途（只作参考 / 作为主图 / Logo / 已有原稿），勾选 4 维度借鉴开关，一键「AI 拆解」或「精准修图」 |
| **核心节点** | **需求 (`brief`)** | 一句话起步，提取并锁定必留事实（标题、时间地点、角标、按钮），切换创意切入点 |
| **核心节点** | **情绪板 (`style`)** | 容器型参考组，直接收纳 1–4 张参考图，去重归纳风格标签与借鉴强度 |
| **核心节点** | **探索 (`generate`)** | 内置画幅（`3:4` / `1:1` / `16:9` / `9:16`）与排版骨架，产出 1–4 个差异方向，支持单槽位换一版、子分支发散与结果一键转新参考 |
| **辅助节点** | **配色 (`palette`)** | 本机 OKLab 5 色阶提取与主色锁定，作为独立资产块跨分支复用 |
| **辅助节点** | **编辑 (`edit`)** | 默认跟随上游方向预览；改字换色保存后固定为独立稿，支持局部微调与版本树回溯 |
| **内置 / 通用** | **排版 & 导出** | 排版骨架内置于「探索」；顶栏支持导出 PNG / SVG / 色板 JSON / 评审对比长图 / `.altera.json` 配方 |

### 2. 精准修图与本机质检
- **显式作用域**：支持 **仅主体 / 仅背景 / 手涂选区 / 整图 / 抠图（背景转透明）** 以及 **保留原图 / 居中裁切 / AI 扩图**，彻底解决“想修图标颜色却改了背景”的意图歧义。
- **本机零成本精修**：内置智能选主体/选背景、补选与擦除画笔、亮度/对比度/饱和度/着色调节，滑杆实时对比后保存为新版本。
- **原图级 AI 修图 + 本机 OCR 质检**：接入多模态模型（如硅基流动 `Qwen/Qwen3-VL-32B-Instruct` + `Qwen/Qwen-Image-Edit-2509`）按原图与范围指令像素级修复；成图后在本机用中英文 OCR 词库自动检测疑似新增乱码文字与分辨率，不向第三方外发图片。

### 3. 比较、跨稿混搭与多格式交付
- **去色检验与并排对比**：一键去色验证构图与层级差异，避免“只换色冒充新方向”。
- **跨稿混搭（Remix）**：勾选方向 A「借配色」+ 方向 B「留版式」（支持跨不同分支），滑杆预览后生成带双来源追溯的组合稿。
- **多格式交付**：2× 高清 PNG、图层干净的可编辑 SVG（无缝粘进 Figma）、色板 JSON、评审对比长图，以及脱敏 `.altera.json` 配方（自动剥离原图与客户文案，支持导入复用）。

---

## 快速开始

### 环境要求
- **Node.js >= 22.18.0**（推荐 Node 22 LTS 或 Node 24）

### 一键启动
```sh
git clone https://github.com/Jasper-Jiang01/Altera.git
cd Altera
npm ci
npm run dev
```

打开 [http://127.0.0.1:5179/](http://127.0.0.1:5179/) 即可使用。**无需配置 API Key 即可完整体验示例画布、本机 OKLab 取色、本机调色/抠图、跨稿混搭与多格式导出。**

### 常用画布快捷键
| 快捷键 | 功能 |
| --- | --- |
| `⌘ + /`（Windows `Ctrl + /`） | 聚焦底部指令栏 |
| `Space`（按住） / `H` | 临时平移画布 / 切换平移工具 |
| `V` / `F` | 框选模式 / 适应画布全景 |
| `⌘ + Z` / `⇧ + ⌘ + Z` | 撤销 / 重做 |
| 从节点右侧端口拖线到空白处松手 | 弹出仅含兼容下游节点的快捷创建菜单 |

---

## 典型使用流程

1. **海报 / 视觉多方向探索**：输入一句需求 → 拖入 1–3 张参考图并逐张勾选借用维度 → 在「探索」卡比较 A/B/C 三个方向并去色检验 → 借 A 配色 + 留 B 版式生成组合稿 → 导出 PNG / Figma 友好 SVG 或评审对比长图。
2. **图片 / 图标精准修复（零文字覆盖）**：上传原图 → 点「精准修图」或在底栏输入修改指令 → 选择「仅主体 / 仅背景 / 手涂选区 / 抠图」→ 预览本机调整或调用云端修图模型 → 保存新版本并在版本树中继续分支迭代。

---

## 模型接入与运行模式

点击页面右上角 **「智能选择 / 模型」** 可随时切换三种模式：

- **智能选择（平台托管）**：按任务自动分配模型，提供「均衡 / 快速 / 高质量」档位；每次调用前展示模型、发送内容与试用点数，确认后再发送。
- **仅本机（零云端请求）**：完全离线运行，保留全部本机取色、排版、调色、抠图、混搭与导出能力。
- **开发者（BYOK / 本地模型）**：支持自带 OpenAI 兼容 API Key（内置硅基流动、通义千问 DashScope、OpenRouter、Gemini 预设）或连接本机 Ollama / LM Studio（免 Key）。推荐国产组合：`Qwen/Qwen3-VL-32B-Instruct` + `Qwen/Qwen-Image-Edit-2509`。

<details>
<summary><strong>展开查看：服务端环境变量配置、旧版原型启动与全部 npm 脚本</strong></summary>

#### 平台维护者环境变量（启用 `/api/v1` 智能选模）
在项目根目录 `.env` 或环境变量中配置后重启 Vite：
```sh
ALTERA_PLATFORM_ENABLED=1
SILICONFLOW_API_KEY=your_siliconflow_key   # 可选，支持 Qwen3-VL / Qwen-Image-Edit
DASHSCOPE_API_KEY=your_dashscope_key       # 可选，阿里云百炼 OpenAI 兼容接口
```

#### 全部 npm 脚本与提交前质量门禁
```sh
npm run typecheck && npm test && npm run build
```

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动 V1 开发服务器（默认 `http://127.0.0.1:5179`） |
| `npm run build` | 生产构建至 `dist/`（自动拆分 React / XYFlow / UI vendor 包） |
| `npm run preview` | 本地预览 `dist/` 构建产物（含同源 `/api/v1` 中间件） |
| `npm run typecheck` | 执行 `tsc --noEmit` 严格 TypeScript 类型检查 |
| `npm test` | 运行 `tests/` 下全部离线单元测试与回归测试 |
| `npm run eval:models` | 运行模型能力评测脚本（默认回放合成数据） |
| `npm run dev:legacy` | 启动旧版 `server.mjs` 零依赖原型（`http://127.0.0.1:5178`，与新版存储隔离） |

</details>

---

## 技术栈与项目结构

- **前端**：React 19 · TypeScript 5.9 · Vite 8（Rolldown 分包）· Tailwind CSS 4 · `@xyflow/react` v13 · Zustand 5 · Radix UI · Lucide React
- **本机视觉与质检**：纯前端 Canvas / OKLab 色彩量化 · `tesseract.js` 本机中英文 OCR
- **测试**：Node.js 原生 `node:test`

<details>
<summary><strong>展开查看：完整仓库目录结构</strong></summary>

```text
Altera/
├── index.html                        # Vite V1 入口
├── vite.config.ts                    # Vite + Tailwind 4 + 同源服务中间件 + 分包配置
├── AGENTS.md                         # AI Coding Agent 仓库规则入口
├── .agent/rules/altera-rules.md      # 架构不变量与开发约束规范
├── docs/                             # 产品方案、节点规范、增长方案、截图与回归验证文档
├── server/                           # 平台智能路由、预算风控、模型目录与本机视觉能力
├── src/
│   ├── App.tsx                       # 顶层壳层、ErrorBoundary、快捷键与懒加载弹窗
│   ├── canvas/                       # React Flow 无限画布视口与自定义贝塞尔连线
│   ├── components/                   # 顶栏、左栏、底栏、精准修图器、版本树与通用 UI 原语
│   ├── nodes/                        # 4 核心 + 2 辅助节点组件与统一外壳 NodeFrame
│   ├── store/                        # canvasStore、initialGraph、graphHelpers 模块化状态层
│   ├── core/                         # 框架无关纯 TS 核心（AI、导出、持久化、像素编辑、质检、配方）
│   └── features/exploration/         # 纯 TS 探索引擎（图协议、OKLab、WCAG 4.5:1 护栏、事务）
├── public-assets/                    # V1 静态资源
├── public/ & server.mjs              # 旧版零依赖原型（dev:legacy）
├── scripts/                          # 模型评测与启动脚本
└── tests/                            # 离线单元测试、平台测试与画质回归测试
```

</details>

---

## 数据安全与部署边界

- **本地优先**：画布节点、参考图与技法卡默认保存在当前站点 **IndexedDB**，清理浏览器数据前请先导出重要作品或配方；`.altera.json` 配方经白名单脱敏，不包含原图与客户文案。
- **密钥边界**：开发者模式下个人密钥默认仅存当前标签页 `sessionStorage`，勾选记住后以明文存在本机 `localStorage`，请仅在可信设备上使用。
- **静态部署提示**：单独部署 `dist/` 时需另行提供 `/api/v1` 服务；开发者代理 `/api/ai-proxy` 仅限本机回环使用，禁止直接暴露公网。

---

## 文档导航

<details>
<summary><strong>展开查看：全套 12 份设计与工程文档</strong></summary>

| 文档 | 内容说明 |
| --- | --- |
| [01-项目推进节奏.md](docs/01-项目推进节奏.md) | 阶段排期、验证目标与每周推进节奏 |
| [02-产品方案.md](docs/02-产品方案.md) | 产品定位、真实设计场景、控制权边界与验证计划 |
| [02-功能结构与信息架构-v1.1.md](docs/02-功能结构与信息架构-v1.1.md) | 页面入口、核心路径与状态流转设计 |
| [03-商业方案.md](docs/03-商业方案.md) | 中长期商业化分层、额度口径与成本测算参考 |
| [04-M1技术架构与开发清单.md](docs/04-M1技术架构与开发清单.md) | M1 服务端模型托管、接口约定与发布检查清单 |
| [05-AI模型接入.md](docs/05-AI模型接入.md) | 本地千问 / llama.cpp / Ollama 接入对照说明 |
| [06-设计资产库与云端存储架构.md](docs/06-设计资产库与云端存储架构.md) | IndexedDB → Serverless（Supabase + R2）两阶段存储架构 |
| [07-节点系统与配置规范.md](docs/07-节点系统与配置规范.md) | 4+2 节点规范、连线冲突优先级与迁移协议 |
| [08-V1前端工程化架构方案.md](docs/08-V1前端工程化架构方案.md) | V1 技术选型、工程分层与组件架构 |
| [09-产品打磨与用户增长方案.md](docs/09-产品打磨与用户增长方案.md) | 短期产品打磨重点、国产模型质量保障、Flora 对标与增长抓手 |
| [10-画布状态与回归验证.md](docs/10-画布状态与回归验证.md) | 智能选模、精准修图、OCR 质检与完整回归验证指南 |
| [AGENTS.md](AGENTS.md) | 仓库级 AI Agent 协作规则与架构硬约束 |

</details>
