# Altera Studio — Agent Engineering Rules

> 参考 Cherry Studio (`CherryHQ/cherry-studio`) 仓库的 Agent 规范写法，结合 Altera 灵感探索画布的真实架构制定。所有 AI Agent 在本仓库内读取、修改代码或文档时，必须严格遵守以下规则。

---

## 1. Project Overview & Tech Stack

- **定位**：Formo（Altera Studio）是一款面向品牌与视觉设计师的 **AI 品牌视觉实验室**（Design-Native 节点画布，聚焦「提案前视觉方向探索定调 → 品牌风格迁移与系列化 → 可复现、可 Fork 的脱敏视觉配方沉淀」，详见 `docs/15-竞品差异化地图与定位.md`）。
- **前端工程**：Vite 8 + React 19 + TypeScript 5.9 + Tailwind CSS 4 (`@theme` Warm Sand Token) + Zustand 5 + `@xyflow/react` + Radix UI + Lucide React。
- **核心领域层**：`src/features/exploration/` 与 `src/core/` 保持纯 TypeScript，**严禁引入 React / DOM 强耦合到 `src/features/exploration/`**。
- **关键文档**：产品、节点与增长规范统一维护在 `docs/`（尤其是 `docs/07-节点系统与配置规范.md` 与 `docs/09-产品打磨与用户增长方案.md`）。

---

## 2. Standard Commands & Verification Gates

每次修改代码后，**必须**在交付前执行并通过以下全部检查，未通过不得宣称完成：

```bash
npm run typecheck   # tsc --noEmit 必须 0 报错
npm run lint        # biome lint 必须 0 error
npm test            # node --test tests/*.test.ts tests/*.test.mjs 必须全绿
npm run build       # vite build 生产构建必须成功
```

开发预览：`npm run dev`（默认 `http://127.0.0.1:5179`）。

---

## 3. Core Architecture Invariants (不可违反的硬约束)

### 3.1 所连即所得（Strict WYSIWYG Data Flow）
- **严禁跨链偷取数据**：`探索 (generate)` 节点在运行或单版重试时，**只能**通过 `collectUpstreamNodes()` 读取真正沿入边连接且未暂停的上游节点；**严禁**使用 `nodes.find((n) => n.kind === "brief" | "asset")` 从画布其他无关区域兜底偷取节点。
- **透明展示输入源**：`探索` 节点必须始终在界面上清晰列出当前连入的上游输入源。
- **混搭最新连入优先（Last-Connected Wins）**：`混搭 (mix)` 节点的维度绑定必须统一经由 `src/core/mixEngine.ts` 的 `mixPicksForNewSource()` / `resolveMixPicks()` 仲裁——连入新来源或编辑已连入色板时立即接管其对应维度（连入探索/编辑不覆盖已连入的 `palette` / `style`），断开时自动回退至最近连入的剩余来源；「换一组」严禁把显式连入的 `palette` / `style` 节点切回上游探索方向。

### 3.2 节点单一职责（Single Responsibility per Node）
- 画布采用 **4 核心 + 2 辅助** 精简体系：
  - 核心节点：`asset`（参考）、`brief`（需求）、`style`（容器型情绪板）、`generate`（探索）
  - 辅助节点：`palette`（可复用色板资产块）、`edit`（局部精修副本）
  - 兼容旧节点：`layout`（已内置进 `generate` 的画幅与骨架设置）、`export`（已升级为顶栏通用导出菜单）——仅保留兼容读取，禁止加回新建菜单。
- **禁止隐式越权修改**：修改或上传 `asset` 图片时，只更新该 `asset` 节点本身，**严禁偷偷覆盖画布上其他独立 `palette` 或 `style` 节点的数据**。

### 3.3 双模式严格隔离（`visual` 纯视觉/图标 vs. `poster` 版式海报）
- **`visual`（纯视觉 / 图标模式）**：
  - 用于图标修复、Logo 调色、纯主视觉探索；
  - **绝对禁止**在画面上强行叠加海报标题、副标题、`NO. 07` 角标或 `立即报名` 按钮。
- **`poster`（版式海报模式）**：
  - 仅在做活动卡/海报排版时叠加文字图层；
  - 必须严格执行 `brief.lockedFacts` 事实锁定（模型不得改写或遗漏已锁定的标题、时间地点、角标、按钮）；
  - 所有文字与背景、按钮色必须经过 `colorUtils.ts` 的 `ensureContrast(..., 4.5)` 满足 WCAG 4.5:1 对比度。

### 3.4 AI 模型调用与防呆规则
- **禁止静默吞错**：调用 VLM / LLM / 生图模型失败时，**严禁**静默 `catch { return null }` 假装成功，必须通过 `AiCallOutcome<T>` 将真实错误原因提示给用户，再明确告知降级行为。
- **读图前必须压缩**：发送给 VLM 的图片必须先压缩至 `<= 768px` JPEG，防止大体积 PNG 触发超时或 400 错误。
- **不信任模型随意输出的 Hex**：色板与强调色必须锚定在 OKLab 取色或色板资产块上，防止国产模型输出脏灰或低对比度色值。
- **云端防误烧**：纯本地模式下上游变化可自动防抖刷新下游；**开启真实云端模型时，上游连线/勾选变化只标 `待更新 (stale)`，由用户确认后再手动触发生成**，避免频繁误消耗 API。
- **显式换色禁止附带冲突全彩图**：当显式 `palette` 节点驱动生图或混搭换色且已有主画面时，必须从 `styleImages` 中剔除会强化原图色调的冗余全彩构图参考图，仅传递主画面与目标色卡；单图模型严禁在 Prompt 中残留悬空的 `Image 2` 引用。
- **旧图状态必须诚实标识**：凡是 `stale: true` 的 AI 生成节点，必须在预览角标与主按钮上明确标注「旧融合图 / 按新配置重新融合」，严禁让旧结果伪装成已应用最新上游改动的新图。

### 3.5 Local-First 持久化与隐私脱敏
- 画布状态与技法卡默认持久化至浏览器 **IndexedDB**（`src/core/persistence.ts`，自动降级 localStorage），确保刷新不丢稿。
- 导出 `.altera.json` 配方必须经 `graph.ts` 的 `template()` 正白名单脱敏，**严禁序列化用户私人文案、原图、文件名或 API Key**。

### 3.6 AI 工程防复发红线（Prompt / Schema / 节点全链路）
- **宽进严出 + Token 冗余**：LLM/VLM 输出必须区分「硬约束」（锁定文案、版式白名单、全非法枚举 → 严拦截退点）与「软描述字段」（`moodTags`、`material`、`lighting` 等 → 在 `normalizeModelOutput` 统一归一化数组/字符串/脏值，严禁单个非关键字段漂移拖垮整包）；凡新增中文字段必须同步扩容 `max_tokens`（留 ≥2 倍冗余，如 6 维拆解 ≥600 tokens）。
- **正则词边界铁律**：所有英文关键词正则一律加词边界 `\b...\b`（防 `UI` 误伤 `distinguishable`、`pose` 误伤 `compose`、`icon` 误伤 `silicon`），并在单测中维护反例回归断言。
- **新节点 / 新模式 6 步全链路检查**：接入新输入节点或模式时必须一次性走通 ① 图连接（`graph.ts` / `nodeRegistry.ts`）→ ② 输入收集（`explorationPipeline.ts` + `mixEngine.ts`）→ ③ 模式判定（`briefPacket.ts`）→ ④ 生图提示词（`imageTask.ts`）→ ⑤ 质检逻辑（`imageQuality.ts`）→ ⑥ 单槽重试（`explorationActions.ts`）。
- **校验失败可观测**：`validatedContent` 的 schema 失配原因必须写入 `server/metrics.ts`（`schema:<field>:<code...>`），便于追踪高频模型漂移。

---

## 4. UI / UX Design Conventions (FLORA Warm Sand Aesthetic)

- **视觉体系**：所有颜色与阴影必须复用 `src/styles/tokens.css` 的 CSS 变量（Warm Sand Dark `#090908` 画布 + `#191918` 扁平卡片 + 玻璃浮层），禁止散落硬编码亮色背景或高饱和刺眼渐变。
- **画布交互**：保持 `⌘+/` 聚焦底栏、`Space` 临时平移、`⌘Z` / `⇧⌘Z` 撤销重做、`F` 适应视野，以及从右侧端口拖线松手弹出兼容下游快捷菜单。
- **作品优先**：节点默认态只呈现核心画面与极简标签，控制栏收进选中态 `NodeToolbar` 或悬停浮层。

---

## 5. Operational Guardrails

- 修改节点类型、连线规则或核心架构时，必须同步检查并更新对应的 `docs/` 文档，保持代码与文档口径一致。
- 严禁将真实 API Key、供应商凭据、本地模型权重（`.gguf`）或测试用客户私有原图提交进 Git 仓库。
- 不要在未明确要求时引入重型依赖（如 CanvasKit WASM、后端数据库框架或完整绘图编辑器）。
