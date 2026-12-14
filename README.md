<div align="center">

# Altera Studio

**面向设计师的节点式 AI 画布**

用一组参考图探索多个海报方向，借用一稿的配色，保留另一稿的版式，再把结果导出为可编辑的 SVG。

*Explore poster directions, mix layouts and colors, and export editable designs.*

[![React 19](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite 8](https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Node >= 22.18](https://img.shields.io/badge/Node-%3E%3D22.18-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Local-First](https://img.shields.io/badge/Storage-Local--First%20IndexedDB-1fd8a4?style=flat-square)](docs/06-设计资产库与云端存储架构.md)

[快速开始](#快速开始) · [试做一张海报](#试做一张海报) · [画布操作](#画布操作) · [分享与导出](#分享与导出) · [模型配置](#模型配置) · [开发与验证](#开发与验证) · [文档导航](#文档导航)

![Altera Studio 画布中的参考图、需求和多方向海报对比](docs/assets/altera-hero.png)

</div>

## 快速开始

安装 **Node.js 22.18.0 或更高版本**，在终端运行以下命令。

```sh
git clone https://github.com/Jasper-Jiang01/Altera.git
cd Altera
npm ci
npm run dev
```

打开 [http://127.0.0.1:5179](http://127.0.0.1:5179/)。首次打开会看到「月球漫游」示例。**无需 API Key** 即可比较方向、取色、改字、混搭和导出。macOS 用户安装依赖后也可双击仓库内的 `启动 AI 画布.command`。

## 试做一张海报

假设你喜欢方向 A 的夜空配色，也想保留方向 B 的信息层级。用示例画布就能试做一版。

1. 在「探索」卡上对方向 A 点 **借配色**，对方向 B 点 **留版式**。
2. 在「混搭预览」拖动滑杆，或点 **去色比较** 检查文字层级。点 **确认生成组合稿 D**，得到一份独立稿，A 和 B 保持原样。
3. 打开新稿的编辑面板，换上活动标题和时间。保存后可回看版本，再从顶栏导出 PNG 或 SVG。

想保留构图、只试不同色调，可以打开任一海报方向的详情，选择 **只改配色**。画布会在本机生成两个方向，并记住所选的底稿版本。之后即使父稿换版，分支仍可独立调整。

## 画布操作

探索卡只读取已连接且启用的输入。画布上有多组方案时，把参考图、需求或色板连到对应的探索卡，就能控制每组方案使用哪些素材。

| 节点 | 可以做什么 |
| --- | --- |
| 参考 | 拖入或粘贴图片，指定参考、主图、Logo 或已有原稿。分别选择借用配色、构图、材质或情绪 |
| 需求 | 输入文字或附加 TXT、Markdown、PDF 文档，确认并锁定标题、时间地点、角标和按钮文案 |
| 情绪板 | 框选多张参考图打组，调整借用强度。整组和单图同时接入时自动去重 |
| 探索 | 比较 1–4 个方向，选择画幅、版式和探索维度。可只换一个方向，或从具体版本继续分支 |
| 配色 | 从参考图或已有方向提取色板，锁定主色，跨分支复用 |
| 编辑 | 跟随某一方向预览，修改并保存为独立稿，回看历史版本 |

**修图或处理图标**时，选择「精准修图」，指定主体、背景、手涂选区或整图。可在本机调色、抠图，比较前后效果再保存。纯视觉模式不会叠加海报文字。模型修图可能改变选区附近的细节，保存前请检查预览。

**复用素材**时，将参考图或情绪板加入收藏。在「添加节点 → 本机收藏」里按名称、标签或借用备注搜索。插入画布的是独立副本，删除收藏不会删除已插入的稿件。

<details>
<summary>快捷键与连线操作</summary>

| 操作 | 快捷键或手势 |
| --- | --- |
| 聚焦底部指令栏 | `⌘ /` 或 `Ctrl /` |
| 临时平移 / 切换平移工具 | 按住空格 / `H` |
| 选择工具 / 适应画布 | `V` / `F` |
| 撤销 / 重做 | `⌘ Z` / `⇧ ⌘ Z`，Windows 可用 `Ctrl` 替代 `⌘` |
| 快速创建相连节点 | 从右侧端口拖线到空白处松开，选择兼容的下游节点 |

</details>

## 分享与导出

| 目的 | 选择 | 接收者能看到什么 |
| --- | --- | --- |
| 展示成稿 | PNG、可编辑 SVG、评审对比长图 | 实际画面与文案。SVG 可保留矢量文字和形状，位图仍以图片嵌入 |
| 复用方法 | `.altera.json` 配方、色板 JSON | 配方保留节点结构、连线与允许的参数，去除原图、客户文案和密钥。导出前请检查文件和配方名称 |
| 让别人试用版式 | 只读示例链接 | 版式、配色和参考维度。原图与原文替换为统一示例，项目名和备注不公开 |

单选一张有可编辑海报结果的探索卡或编辑卡，打开顶栏 **分享**，核对预览后生成链接。访客点击 **换成我的文案试一次**，可在本机免费生成副本并下载 PNG 或 SVG。使用智能排版需要另外确认访客额度。访客操作不会改写作者的画布。

- 持有链接的人都可查看。链接 **7 天后失效**，可在创建时的浏览器会话中撤销。清除 Cookie 会失去管理权限，撤销也无法收回已下载的副本。
- `127.0.0.1` 链接仅在本机可用。跨设备访问需要在同一站点提供静态页面和 `/api/v1/` 服务。仅上传 `dist/` 无法创建或读取分享链接。

## 模型配置

在顶栏打开 **模型配置**，按任务选择运行模式。

| 模式 | 适用场景 | 请求与费用 |
| --- | --- | --- |
| 仅本机 | 排版、取色、局部调整、混搭和导出 | 不调用模型。页面仍会向本站查询可用能力和额度，查询不上传画布内容 |
| 智能选择 | 使用平台提供的规划、读图、生图和编辑能力 | 按任务选择可用模型，确认发送内容和预估点数后执行 |
| 开发者 | 使用个人密钥或本机 OpenAI 兼容服务 | 由所选服务处理请求。远程模型可能按服务商规则计费 |

启用云端模型后，上游素材发生变化会将下游标为「待更新」，由你决定是否重新生成。涉及原图的模型任务会在确认后发送所需图片。成图检查可使用本机 OCR，结果用于提示疑似新增文字等问题。

<details>
<summary>配置平台模型和独立 API 服务</summary>

默认开发和预览服务已内嵌 `/api/v1`。如需平台模型，在项目根目录的 `.env.local` 中启用平台并填写至少一个服务商密钥，然后重启服务。

```dotenv
ALTERA_PLATFORM_ENABLED=1
SILICONFLOW_API_KEY=
DASHSCOPE_API_KEY=
```

密钥留在服务端，不要使用 `VITE_` 前缀或提交到 Git。开发者模式下，个人密钥默认保存在当前标签页，选择记住后会以明文写入本机 `localStorage`。

若需单独运行 API，在两个终端分别启动以下进程。

```sh
# 终端一，默认监听 127.0.0.1:5180
npm run start:api

# 终端二，画布将 /api/v1/ 转发给独立服务
ALTERA_USE_API_SERVICE=1 npm run dev
```

独立服务提供 `/healthz` 和 `/api/v1/`。分享与用量记录保存在 `runtime/altera-usage.sqlite`，部署时需持久保存此目录。不要将 Vite 开发服务或 `/api/ai-proxy` 直接暴露到公网。详见[模型接入与本地启动](docs/05-AI模型接入.md)。

</details>

## 保存与恢复

画布和收藏默认保存在当前站点的 IndexedDB。写入失败会尝试本机备用存储。连续编辑时合并写入，切到后台时会尝试保存最新修改。两处存储都失败时，请检查空间与浏览器权限，再点 **重试保存**。

清除浏览器数据、切换浏览器或更换端口后，原工作区可能无法访问。**重要作品请另行导出**。脱敏配方和只读链接都不含原图，无法用来恢复完整工作区。

## 开发与验证

前端使用 React 19、TypeScript、Vite 8、Tailwind CSS 4、React Flow 和 Zustand。画布入口是 [index.html](index.html)，访客入口是 [share.html](share.html)，两者共用海报渲染与导出逻辑。

```sh
npm run typecheck && npm test && npm run build
node scripts/benchmark-canvas.mjs
```

基准脚本统计生产入口和预加载 JS 的体积，并用合成数据测量 1,000 个节点的状态更新、1,200 个历史版本的打包和 2 MiB 图片转换。计时取预热后 9 次的中位数。请在同一台机器上比较结果，浏览器的拖动帧率需单独测量。

| 命令 | 用途 |
| --- | --- |
| `npm run preview` | 本地预览 `dist/` 的生产构建 |
| `npm run eval:models` | 默认使用合成数据离线评测 |
| `npm run dev:legacy` | 启动旧版原型，默认端口 5178，与新版工作区隔离 |
| `zsh scripts/launch-legacy-macos.zsh` | 在 macOS 启动旧原型和可选的本机千问服务 |

<details>
<summary>代码目录</summary>

| 路径 | 职责 |
| --- | --- |
| [src/canvas](src/canvas)、[src/nodes](src/nodes) | 视口、连线和节点交互 |
| [src/components](src/components)、[src/share](src/share) | 画布工具、编辑面板与独立访客页 |
| [src/store](src/store) | 画布操作、历史记录、输入选择和自动保存 |
| [src/core](src/core)、[src/features/exploration](src/features/exploration) | 排版、配色、配方校验、模型请求和本机存储 |
| [server](server) | 平台路由、用量、只读分享与本机视觉服务 |
| [tests](tests)、[scripts](scripts) | 回归测试、启动脚本和性能基准 |

</details>

## 文档导航

- **使用与验收** · [节点与连接规则](docs/07-节点系统与配置规范.md) · [画布状态与回归检查](docs/10-画布状态与回归验证.md)
- **开发与部署** · [模型接入](docs/05-AI模型接入.md) · [前端架构](docs/08-V1前端工程化架构方案.md) · [平台接口](docs/04-M1技术架构与开发清单.md) · [资产存储规划](docs/06-设计资产库与云端存储架构.md) · [贡献约定](AGENTS.md)
- **产品与设计** · [产品方案](docs/02-产品方案.md) · [信息架构](docs/02-功能结构与信息架构-v1.1.md) · [产品打磨](docs/09-产品打磨与用户增长方案.md) · [项目节奏](docs/01-项目推进节奏.md) · [商业方案](docs/03-商业方案.md)
