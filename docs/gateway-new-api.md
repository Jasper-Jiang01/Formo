# 统一模型网关接入指南（New API）

本文档说明如何用 **New API** 作为 Altera Studio 的统一模型网关，实现「**用户免费额度 → 付费订阅**」与「**多厂商主备自动熔断切换**」一步到位。

---

## 1. 架构分工（核心原则）

```text
用户浏览器
   │
   ▼
Altera 后端 (server/platform.ts + Supabase/SQLite)
   ├─ 负责：账号登录（微信/手机号/Google）、新用户免费额度、订阅套餐、档位门禁
   │
   ▼  （仅用 1 把内部总 Key + 固定模型别名）
New API 网关 (http://127.0.0.1:3000/v1)
   ├─ 负责：多厂商渠道路由、404/429 自动熔断切备用、后台可视化成本统计
   │
   ├── 火山方舟（豆包 / Seedream 4.0 & 5.0）  ← 免费档 / 均衡档主渠道
   ├── 硅基流动 / 阿里云百炼                   ← 国内兜底渠道
   └── OpenRouter / OpenAI / Gemini            ← 付费高质量档（Pro）
```

> **重要**：免费额度、注册赠送点数、付费订阅权限全部留在 Altera 自己的后端管理；New API 只作为内部模型路由与容灾网关。

---

## 2. 5 分钟快速启动

### 第一步：启动 New API 容器

```bash
docker compose -f deploy/new-api/docker-compose.yml up -d
```

打开浏览器访问 `http://127.0.0.1:3000`，首次进入按页面引导设置管理员账号密码。

### 第二步：在 New API 添加渠道并配置「虚拟模型别名」

在 New API 后台 **「渠道」→「添加渠道」** 中分别填入你的厂商 API Key（例如火山方舟、硅基流动、OpenRouter），并在每个渠道的 **「模型重定向（Model Mapping）」** 里把 Altera 的固定别名映射到真实模型 ID：

| Altera 虚拟模型别名 | 适用档位与任务 | 推荐映射（示例） |
| :--- | :--- | :--- |
| `altera-plan-fast` | 快速档 · 创意规划 | 火山方舟 `doubao-seed-2-0-lite-260428` / 百炼 `qwen-flash` |
| `altera-vision-fast` | 快速档 · 读图分析 | 火山方舟 `doubao-seed-2-0-lite-260428` / 百炼 `qwen3-vl-flash` |
| `altera-image-fast` | 快速档 · 从零生图 | 火山方舟 `doubao-seedream-4-0-20260415` |
| `altera-edit-fast` | 快速档 · 原图编辑 | 火山方舟 `doubao-seedream-4-0-20260415` |
| `altera-plan-balanced` | 均衡档 · 创意规划 | 火山方舟 `doubao-seed-2-0-lite-260428` / OpenRouter `google/gemini-2.5-flash` |
| `altera-vision-balanced` | 均衡档 · 读图分析 | 同上 |
| `altera-image-balanced` | 均衡档 · 从零生图 | 主：火山方舟 `doubao-seedream-4-0-20260415`；备：硅基流动 `Qwen/Qwen-Image` |
| `altera-edit-balanced` | 均衡档 · 原图编辑 | 主：火山方舟 `doubao-seedream-4-0-20260415`；备：硅基流动 `Qwen/Qwen-Image-Edit-2509` |
| `altera-plan-high` | 高质量档 (Pro) · 规划 | OpenRouter `openai/gpt-6.3-astra` / Gemini `gemini-2.5-pro` |
| `altera-image-high` | 高质量档 (Pro) · 生图 | 火山方舟 `doubao-seedream-5-0-pro-260628` / OpenRouter `openai/gpt-5-image` |
| `altera-edit-high` | 高质量档 (Pro) · 修图 | 同上 |

> **小技巧**：如果某个别名下挂了 2 个以上渠道，只需设置不同的「优先级（Priority）」：主渠道优先级设为 `10`，备用渠道设为 `5`。一旦主渠道报 `404`（模型下线）或 `429`（免费额度耗尽），New API 会自动重试并熔断主渠道，流量无缝切到备用渠道。

### 第三步：在 New API 生成一把内部令牌

在 New API 后台 **「令牌」→「添加令牌」**：
- 名称：`altera-backend`
- 设为「无限额度」（额度控制由 Altera 后端负责）
- 复制生成的 `sk-...` 密钥

### 第四步：在 Altera 的 `.env.local` 中启用网关模式

```dotenv
ALTERA_PLATFORM_ENABLED=1
ALTERA_GATEWAY_URL=http://127.0.0.1:3000/v1
ALTERA_GATEWAY_KEY=sk-你的NewAPI内部令牌
ALTERA_GATEWAY_NAME=Altera 网关

# 可选：如果前期还没配高质量档，可以先用 "-" 禁用某个槽位或统一指向同一别名
# ALTERA_GATEWAY_PLAN_HIGH=altera-plan-balanced
# ALTERA_GATEWAY_IMAGE_HIGH=altera-image-balanced
# ALTERA_GATEWAY_EDIT_HIGH=altera-edit-balanced

# 可选：同时保留 1 个直连 Key（例如 ARK_API_KEY），作为网关本身重启时的双保险备用
# ARK_API_KEY=...
```

### 第五步：一键体检验证

```bash
npm run doctor
```

看到所有网关模型返回 `✅ HTTP 200` 即接入完成。以后更换任何上游厂商或升级模型版本，**只需在 New API 后台修改映射，无需改代码或重启 Altera**。

---

## 3. 免费额度 → 收费上线推荐配置

1. **免费用户**：在 `.env.local` 设置 `ALTERA_DEFAULT_TIER=free`（仅开放 `fast` 和 `balanced` 档位）与 `ALTERA_DAILY_GUEST_UNITS=40`（每人每天免费体验点数）。
2. **付费升级**：用户购买 Pro 订阅后，后端开放 `high` 档位（映射至 Seedream 5.0 / FLUX / GPT Image），并在 New API 后台实时监控每张图的真实底价成本。
