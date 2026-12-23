import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createAssistantMessageEventStream } from "@mariozechner/pi-ai";
import {
  runDesignHarness,
  candidateToPiModel,
  computeDynamicMaxTokens,
} from "../server/harness/designAgent.ts";
import { createAiServer } from "../server/http.ts";

const mockCandidate = {
  url: "https://openrouter.ai/api/v1",
  key: "or-test-key",
  model: "google/gemini-2.5-flash",
  provider: "OpenRouter",
  units: 1,
  jsonSchema: false,
};

function makeAssistantMessage(content, stopReason = "toolUse", errorMessage) {
  return {
    role: "assistant",
    content,
    api: "openai-completions",
    provider: "openrouter",
    model: mockCandidate.model,
    usage: {
      input: 10,
      output: 10,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 20,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason,
    ...(errorMessage ? { errorMessage } : {}),
    timestamp: Date.now(),
  };
}

function scriptedStream(responses) {
  let idx = 0;
  return () => {
    const stream = createAssistantMessageEventStream();
    const msg = responses[Math.min(idx++, responses.length - 1)];
    queueMicrotask(() => {
      if (msg.stopReason === "error") {
        stream.push({ type: "error", reason: "error", error: msg });
      } else {
        stream.push({ type: "done", reason: msg.stopReason, message: msg });
      }
      stream.end(msg);
    });
    return stream;
  };
}

test("Pi Harness: candidateToPiModel 正确识别 OpenRouter 与标识头", () => {
  const model = candidateToPiModel(mockCandidate);
  assert.equal(model.api, "openai-completions");
  assert.equal(model.provider, "openrouter");
  assert.equal(model.headers?.["X-Title"], "Altera Studio");
});

test("Pi Harness: 多步工具循环（预判意图注入 → 配色 4 组 → 对比度 → 提交）且纯视觉模式剥离海报文字", async () => {
  const seenContexts = [];
  const innerStream = scriptedStream([
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "call_2",
        name: "generate_palette_options",
        arguments: {
          baseColors: ["#7658F4", "#161615", "#E3D1FF"],
          lockedIndices: [1],
          prompt: "暖色系变化",
          count: 4,
        },
      },
      {
        type: "toolCall",
        id: "call_3",
        name: "verify_wcag_contrast",
        arguments: { foreground: "#888888", background: "#777777" },
      },
    ]),
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "call_4",
        name: "commit_design_plan",
        arguments: {
          summary: "保持深色中性背景，围绕图标主色提供 2 个高辨识度方案",
          directions: [
            {
              concept: "琥珀暖光",
              rationale: "仅替换图标主体为暖琥珀渐变，背景维持 #161615",
              layout: "hero",
              editTarget: "icon",
              palette: ["#161615", "#F59E0B", "#FEF3C7"],
              prompt: "keep dark neutral background, recolor icon to warm amber glass",
              title: "不该出现的海报标题",
              cta: "立即报名",
            },
            {
              concept: "青瓷冷光",
              rationale: "仅替换图标主体为青瓷渐变，突出科技感",
              layout: "hero",
              editTarget: "icon",
              palette: ["#161615", "#06B6D4", "#CFFAFE"],
              prompt: "keep dark neutral background, recolor icon to cyan glass",
            },
          ],
        },
      },
    ]),
  ]);
  const streamFn = (model, context, options) => {
    seenContexts.push(context);
    return innerStream(model, context, options);
  };

  const result = await runDesignHarness({
    candidate: mockCandidate,
    input: {
      mode: "visual",
      briefText: "只改变图标颜色，背景不要动",
      directionCount: 2,
      hasReferenceImage: true,
    },
    streamFn,
  });

  assert.equal(result.turns, 2);
  assert.equal(result.toolCalls, 3);
  assert.equal(result.stoppedByLimit, false);
  assert.ok(result.plan);
  assert.equal(result.plan.directions.length, 2);
  assert.equal(result.plan.directions[0].editTarget, "icon");
  // 预计算编辑范围已直接注入首轮用户输入，无需冗余 analyze_design_intent 工具
  const firstUserText = seenContexts[0]?.messages?.[0]?.content;
  assert.equal(typeof firstUserText, "string");
  assert.ok(firstUserText.includes("系统预判编辑范围: full"));
  // generate_palette_options 支持 count=4（不再被误截断到 3）
  const paletteResultMsg = seenContexts[1]?.messages?.find(
    (m) => m.role === "toolResult" && m.toolName === "generate_palette_options",
  );
  assert.ok(paletteResultMsg);
  const palettePayload = JSON.parse(paletteResultMsg.content[0].text);
  assert.equal(palettePayload.count, 4);
  // 模式隔离硬约束：visual 模式严禁残留 title / cta
  assert.equal(result.plan.directions[0].title, undefined);
  assert.equal(result.plan.directions[0].cta, undefined);
  assert.ok(result.trace.some((t) => t.type === "tool_end" && t.tool === "verify_wcag_contrast"));
});

test("Pi Harness: 达到 maxSteps 步数上限时主动停止以防失控消耗积分", async () => {
  const endlessToolCall = makeAssistantMessage([
    {
      type: "toolCall",
      id: "call_loop",
      name: "verify_wcag_contrast",
      arguments: { foreground: "#FFFFFF", background: "#111827" },
    },
  ]);

  const result = await runDesignHarness({
    candidate: mockCandidate,
    input: {
      mode: "poster",
      briefText: "帮我做海报",
      maxSteps: 2,
    },
    streamFn: scriptedStream([endlessToolCall, endlessToolCall, endlessToolCall]),
  });

  assert.equal(result.turns, 2);
  assert.equal(result.stoppedByLimit, true);
  assert.equal(result.plan, undefined);
  assert.ok(result.trace.some((t) => t.type === "stopped"));
});

test("Pi Harness: 上游模型报错时透明抛出错误，绝不静默吞错", async () => {
  const errorMsg = makeAssistantMessage([], "error", "Upstream 429 rate limited");
  await assert.rejects(
    () =>
      runDesignHarness({
        candidate: mockCandidate,
        input: { mode: "visual", briefText: "换色" },
        streamFn: scriptedStream([errorMsg]),
      }),
    /Upstream 429 rate limited/,
  );
});

test("POST /api/v1/agent/plan 端到端联调：按实际轮次结算积分，失败零扣点", async (t) => {
  const env = {
    ALTERA_PLATFORM_ENABLED: "1",
    ALTERA_DAILY_GUEST_UNITS: "15",
    OPENROUTER_API_KEY: "or-test-only",
  };
  let shouldFail = false;
  const agentStreamFn = (...args) => {
    if (shouldFail) {
      return scriptedStream([makeAssistantMessage([], "error", "模拟模型失败")])(...args);
    }
    return scriptedStream([
      makeAssistantMessage([
        {
          type: "toolCall",
          id: "c1",
          name: "commit_design_plan",
          arguments: {
            summary: "单轮提交 2 套海报方向",
            directions: [
              {
                concept: "沉浸主图",
                rationale: "大视觉聚焦",
                layout: "hero",
                editTarget: "full",
                palette: ["#111827", "#6366F1", "#F8FAFC"],
                prompt: "minimalist dark hero poster",
                title: "Altera 发布会",
              },
              {
                concept: "票面秩序",
                rationale: "信息分区清晰",
                layout: "ticket",
                editTarget: "full",
                palette: ["#F8FAFC", "#4F46E5", "#111827"],
                prompt: "clean editorial ticket poster",
                title: "Altera 发布会",
              },
            ],
          },
        },
      ]),
    ])(...args);
  };

  const server = createAiServer(env, { file: ":memory:", agentStreamFn });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = "http://127.0.0.1:" + server.address().port;

  const capRes = await fetch(origin + "/api/v1/capabilities", { headers: { origin } });
  const cookie = capRes.headers.get("set-cookie")?.split(";")[0] ?? "";
  const cap = await capRes.json();
  const version = cap.catalog.balanced.plan.version;
  const initialAvailable = cap.usage.available;

  // 成功：1 轮消耗 1 点
  const okRes = await fetch(origin + "/api/v1/agent/plan", {
    method: "POST",
    headers: { origin, cookie, "Content-Type": "application/json" },
    body: JSON.stringify({
      requestId: randomUUID(),
      version,
      quality: "balanced",
      input: { mode: "poster", briefText: "Altera 发布会海报", directionCount: 2, maxSteps: 3 },
    }),
  });
  assert.equal(okRes.status, 200);
  const okData = await okRes.json();
  assert.equal(okData.result.plan.directions.length, 2);
  assert.equal(okData.result.plan.directions[0].title, "Altera 发布会");
  assert.equal(okData.usage.available, initialAvailable - 1);

  // 失败：返回 502 且不扣点
  shouldFail = true;
  const failRes = await fetch(origin + "/api/v1/agent/plan", {
    method: "POST",
    headers: { origin, cookie, "Content-Type": "application/json" },
    body: JSON.stringify({
      requestId: randomUUID(),
      version,
      quality: "balanced",
      input: { mode: "poster", briefText: "触发失败", directionCount: 2 },
    }),
  });
  assert.equal(failRes.status, 502);
  const usageAfterFail = await (
    await fetch(origin + "/api/v1/usage", { headers: { origin, cookie } })
  ).json();
  assert.equal(usageAfterFail.available, initialAvailable - 1);
});

test("客户端 generateDirectionsWithAi 在均衡档无参考图时静默走 /api/v1/agent/plan", async (t) => {
  const { generateDirectionsWithAi } = await import("../src/core/aiClient.ts");
  const { effectiveConfig } = await import("../src/core/platform.ts");
  const env = {
    ALTERA_PLATFORM_ENABLED: "1",
    ALTERA_DAILY_GUEST_UNITS: "15",
    OPENROUTER_API_KEY: "or-test-only",
  };
  const agentStreamFn = scriptedStream([
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "c_silent",
        name: "commit_design_plan",
        arguments: {
          summary: "静默规划 2 个图标方向",
          directions: [
            {
              concept: "暖琥珀图标",
              rationale: "仅改图标主体色",
              layout: "hero",
              editTarget: "icon",
              palette: ["#161615", "#F59E0B"],
              prompt: "recolor icon to amber",
            },
            {
              concept: "极光青图标",
              rationale: "清透科技感",
              layout: "hero",
              editTarget: "icon",
              palette: ["#161615", "#06B6D4"],
              prompt: "recolor icon to cyan",
            },
          ],
        },
      },
    ]),
  ]);

  const server = createAiServer(env, { file: ":memory:", agentStreamFn });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const capRes = await fetch(origin + "/api/v1/capabilities", { headers: { origin } });
  const cookie = capRes.headers.get("set-cookie")?.split(";")[0] ?? "";
  const cap = await capRes.json();
  const cfg = effectiveConfig("smart", "balanced", {}, cap);

  const direct = globalThis.fetch;
  const calledPaths = [];
  t.mock.method(globalThis, "fetch", (path, init) => {
    calledPaths.push(String(path));
    return direct(origin + String(path), {
      ...init,
      headers: { ...init?.headers, origin, cookie },
    });
  });

  const outcome = await generateDirectionsWithAi(
    {
      mode: "visual",
      briefTitle: "无字视觉探索",
      briefText: "改变图标颜色",
      paletteName: "月夜紫",
      moodTags: [],
      references: [],
    },
    2,
    cfg,
  );
  assert.deepEqual(calledPaths, ["/api/v1/agent/plan"]);
  assert.equal(outcome.error, undefined);
  assert.equal(outcome.data?.length, 2);
  assert.equal(outcome.data?.[0].target, "subject");
  assert.equal(outcome.data?.[0].concept, "暖琥珀图标");
});

test("Pi Harness: 支持多模态参考图输入、Ark 关闭思考链与末轮收敛提醒", async () => {
  const arkCandidate = {
    url: "https://ark.cn-beijing.volces.com/api/v3",
    key: "ark-test",
    model: "doubao-seed-2-0-lite-260428",
    provider: "火山方舟",
    units: 1,
    jsonSchema: false,
  };
  const seenContexts = [];
  let seenOnPayload = null;
  let turn = 0;
  const streamFn = (_model, context, options) => {
    seenContexts.push(context);
    if (!seenOnPayload && options?.onPayload) {
      seenOnPayload = options.onPayload({ model: arkCandidate.model, messages: [] }, _model);
    }
    const stream = createAssistantMessageEventStream();
    const msg =
      turn++ === 0
        ? makeAssistantMessage([
            {
              type: "toolCall",
              id: "c_img_1",
              name: "generate_palette_options",
              arguments: {
                baseColors: ["#4ECDC4", "#FFFFFF", "#111827"],
                prompt: "薄荷清爽改版",
                count: 2,
              },
            },
          ])
        : makeAssistantMessage([
            {
              type: "toolCall",
              id: "c_img_2",
              name: "commit_design_plan",
              arguments: {
                summary: "末轮收敛提交 2 套页面改版方向",
                directions: [
                  {
                    concept: "薄荷清爽",
                    rationale: "迁移情绪板薄荷绿头图",
                    layout: "hero",
                    editTarget: "full",
                    palette: ["#4ECDC4", "#FFFFFF"],
                    prompt: "Redesign page with mint green header",
                  },
                  {
                    concept: "极简白卡",
                    rationale: "降低促销噪点提升留白",
                    layout: "grid",
                    editTarget: "full",
                    palette: ["#10B981", "#F8FAFC"],
                    prompt: "Minimalist white cards with soft teal accents",
                  },
                ],
              },
            },
          ]);
    queueMicrotask(() => {
      stream.push({ type: "done", reason: msg.stopReason, message: msg });
      stream.end(msg);
    });
    return stream;
  };

  const result = await runDesignHarness({
    candidate: arkCandidate,
    input: {
      mode: "visual",
      briefText: "按情绪板改版页面",
      directionCount: 2,
      maxSteps: 2,
      references: [
        { image: "data:image/jpeg;base64,/9j/AA==", scope: "作为主图 · 原页面" },
        { image: "data:image/png;base64,iVBORw0KGgo=", scope: "情绪板 · 风格参考" },
      ],
    },
    streamFn,
  });

  assert.equal(result.turns, 2);
  assert.equal(result.stoppedByLimit, false);
  assert.equal(result.plan?.directions.length, 2);
  assert.deepEqual(seenOnPayload?.thinking, { type: "disabled" });
  const firstUserContent = seenContexts[0]?.messages?.[0]?.content;
  assert.ok(Array.isArray(firstUserContent));
  assert.equal(firstUserContent.filter((b) => b.type === "image").length, 2);
  const lastTurnMessages = seenContexts[1]?.messages ?? [];
  assert.ok(
    lastTurnMessages.some(
      (m) => m.role === "user" && typeof m.content === "string" && m.content.includes("最终轮次提醒"),
    ),
  );
});

test("Pi Harness: 支持单版换版 (directionCount=1)、Design IR 显式色板锁定与 allowedLayouts 强约束", async () => {
  const result = await runDesignHarness({
    candidate: mockCandidate,
    input: {
      mode: "poster",
      briefText: "单独换一版，保持模块网格与品牌薄荷色板",
      directionCount: 1,
      allowedLayouts: ["grid"],
      paletteColors: ["#0F172A", "#10B981", "#ECFDF5"],
      paletteOverride: true,
      designIrSummary: "配色 · 薄荷品牌 覆盖 参考 · 主图（独立配色节点优先于参考图自动取色）",
      lockedFacts: ["春季新品发布"],
    },
    streamFn: scriptedStream([
      makeAssistantMessage([
        {
          type: "toolCall",
          id: "c_single_1",
          name: "commit_design_plan",
          arguments: {
            summary: "单版换版",
            directions: [
              {
                concept: "越界试探",
                rationale: "尝试漂移到未允许的 hero 版式与红色色板",
                layout: "hero",
                editTarget: "full",
                palette: ["#FF0000", "#000000"],
                prompt: "red hero poster",
                title: "春季新品发布",
              },
            ],
          },
        },
      ]),
    ]),
  });

  assert.equal(result.plan?.directions.length, 1);
  // allowedLayouts 强约束：hero 被强制收敛为 grid
  assert.equal(result.plan?.directions[0].layout, "grid");
  // Design IR 显式色板覆盖：漂移色板被锚定回锁定色板
  assert.deepEqual(result.plan?.directions[0].palette, ["#0F172A", "#10B981", "#ECFDF5"]);
});

test("客户端 generateDirectionsWithAi 带参考图时走 /api/v1/agent/plan (vision) 并向 Langfuse 上报 trace", async (t) => {
  const { generateDirectionsWithAi } = await import("../src/core/aiClient.ts");
  const { effectiveConfig } = await import("../src/core/platform.ts");
  const langfusePayloads = [];
  const env = {
    ALTERA_PLATFORM_ENABLED: "1",
    ALTERA_DAILY_GUEST_UNITS: "15",
    OPENROUTER_API_KEY: "or-test-only",
    LANGFUSE_PUBLIC_KEY: "pk-test",
    LANGFUSE_SECRET_KEY: "sk-test",
    LANGFUSE_BASE_URL: "https://langfuse.example.test",
  };
  const transport = async (url, init) => {
    if (String(url).includes("langfuse.example.test")) {
      langfusePayloads.push(JSON.parse(String(init?.body ?? "{}")));
      return new Response("{}", { status: 200 });
    }
    throw new Error("unexpected upstream transport call: " + url);
  };
  const agentStreamFn = scriptedStream([
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "c_mm_1",
        name: "commit_design_plan",
        arguments: {
          summary: "多模态参考图规划 2 个方向",
          directions: [
            {
              concept: "色卡换色",
              rationale: "遵循色卡参考图重绘氛围",
              layout: "grid",
              editTarget: "full",
              palette: ["#111827", "#10B981"],
              prompt: "apply mint palette from swatch card",
            },
            {
              concept: "极简留白",
              rationale: "增强主视觉呼吸感",
              layout: "grid",
              editTarget: "full",
              palette: ["#111827", "#10B981"],
              prompt: "minimalist composition with mint accent",
            },
          ],
        },
      },
    ]),
  ]);

  const server = createAiServer(env, { file: ":memory:", agentStreamFn, transport });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const capRes = await fetch(origin + "/api/v1/capabilities", { headers: { origin } });
  const cookie = capRes.headers.get("set-cookie")?.split(";")[0] ?? "";
  const cap = await capRes.json();
  const cfg = effectiveConfig("smart", "balanced", {}, cap);

  const direct = globalThis.fetch;
  const calledPaths = [];
  t.mock.method(globalThis, "fetch", (path, init) => {
    calledPaths.push(String(path));
    return direct(origin + String(path), {
      ...init,
      headers: { ...init?.headers, origin, cookie },
    });
  });

  const outcome = await generateDirectionsWithAi(
    {
      mode: "visual",
      briefTitle: "无字视觉探索",
      briefText: "按色卡调整画面氛围",
      paletteName: "薄荷品牌",
      paletteColors: ["#111827", "#10B981"],
      paletteOverride: true,
      allowedLayouts: ["grid"],
      moodTags: ["清新"],
      references: [{ image: "data:image/jpeg;base64,/9j/AA==", scope: "调色板色卡" }],
    },
    2,
    cfg,
  );
  assert.deepEqual(calledPaths, ["/api/v1/agent/plan"]);
  assert.equal(outcome.error, undefined);
  assert.equal(outcome.data?.length, 2);
  // 等待异步 Langfuse 上报完成
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(langfusePayloads.length, 1);
  const traceEvent = langfusePayloads[0].batch[0].body;
  assert.ok(traceEvent.tags.includes("multimodal"));
  assert.ok(traceEvent.tags.includes("palette_override"));
  assert.equal(traceEvent.output.toolCalls, 1);
  assert.ok(Array.isArray(traceEvent.output.trace) && traceEvent.output.trace.length >= 2);
});

test("Pi Harness: 动态 maxTokens 随方向数扩容，避免多方向 JSON 截断", async () => {
  assert.equal(computeDynamicMaxTokens(1), 2048);
  assert.equal(computeDynamicMaxTokens(3), 2250);
  assert.equal(computeDynamicMaxTokens(8), 5000);
  assert.equal(computeDynamicMaxTokens(12), 7200);

  let seenModelMaxTokens = 0;
  let seenOptionsMaxTokens = 0;
  const directions = Array.from({ length: 6 }, (_, i) => ({
    concept: `方向概念 ${i + 1}`,
    rationale: `差异化视觉方案 ${i + 1}`,
    layout: "hero",
    editTarget: "full",
    palette: ["#111827", "#F8FAFC"],
    prompt: `distinct visual direction ${i + 1}`,
  }));
  const innerStream = scriptedStream([
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "c_6dirs",
        name: "commit_design_plan",
        arguments: { summary: "6 方向发散", directions },
      },
    ]),
  ]);

  const result = await runDesignHarness({
    candidate: mockCandidate,
    input: { mode: "visual", briefText: "探索 6 个视觉方向", directionCount: 6 },
    streamFn: (model, context, options) => {
      seenModelMaxTokens = model.maxTokens;
      seenOptionsMaxTokens = options?.maxTokens ?? 0;
      return innerStream(model, context, options);
    },
  });

  assert.equal(result.plan?.directions.length, 6);
  assert.equal(seenModelMaxTokens, computeDynamicMaxTokens(6));
  assert.equal(seenOptionsMaxTokens, computeDynamicMaxTokens(6));
});

test("Pi Harness: commit_design_plan 校验闸门拦截数量/重复/锁定事实/对比度缺陷，并支持次轮自修复", async () => {
  const seenContexts = [];
  const innerStream = scriptedStream([
    // 第 1 轮：刻意提交不合规方案（重复概念、缺少锁定事实、低对比度）
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "c_bad_1",
        name: "commit_design_plan",
        arguments: {
          summary: "有缺陷的初稿",
          directions: [
            {
              concept: "极简白卡",
              rationale: "第一版",
              layout: "hero",
              editTarget: "full",
              palette: ["#777777", "#888888"],
              prompt: "low contrast poster",
              title: "随便写的标题",
            },
            {
              concept: "极简白卡",
              rationale: "重复概念",
              layout: "grid",
              editTarget: "full",
              palette: ["#111827", "#F8FAFC"],
              prompt: "duplicate concept poster",
              title: "Altera 2026 春季发布会",
            },
          ],
        },
      },
    ]),
    // 第 2 轮：根据报错自修复后重新提交
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "c_fixed_2",
        name: "commit_design_plan",
        arguments: {
          summary: "修复后的合规海报方案",
          directions: [
            {
              concept: "极简白卡",
              rationale: "高对比深色文字与留白结构",
              layout: "hero",
              editTarget: "full",
              palette: ["#F8FAFC", "#111827", "#4F46E5"],
              prompt: "high contrast white editorial poster",
              title: "Altera 2026 春季发布会",
            },
            {
              concept: "暗夜霓虹",
              rationale: "深底亮字突出科技感",
              layout: "grid",
              editTarget: "full",
              palette: ["#0F172A", "#F8FAFC", "#38BDF8"],
              prompt: "dark neon tech poster",
              title: "Altera 2026 春季发布会",
            },
          ],
        },
      },
    ]),
  ]);

  const result = await runDesignHarness({
    candidate: mockCandidate,
    input: {
      mode: "poster",
      briefText: "制作 Altera 2026 春季发布会海报",
      directionCount: 2,
      lockedFacts: ["Altera 2026 春季发布会"],
      maxSteps: 3,
    },
    streamFn: (model, context, options) => {
      seenContexts.push(context);
      return innerStream(model, context, options);
    },
  });

  assert.equal(result.turns, 2);
  assert.ok(result.plan);
  assert.equal(result.plan.directions.length, 2);
  // 第 1 轮校验失败记录在 trace 中，并把具体报错反馈给了第 2 轮
  assert.ok(result.trace.some((t) => t.type === "error" && t.tool === "commit_design_plan"));
  const errorToolResult = seenContexts[1]?.messages?.find(
    (m) => m.role === "toolResult" && m.toolName === "commit_design_plan" && m.isError,
  );
  assert.ok(errorToolResult);
  const errText = errorToolResult.content[0].text;
  assert.ok(errText.includes("重复的方向概念名"));
  assert.ok(errText.includes("缺少锁定事实文案"));
  assert.ok(errText.includes("色板对比度不足"));
});

test("POST /api/v1/agent/plan 未提交有效方案时零扣点，避免回退单发被双重计费", async (t) => {
  const env = {
    ALTERA_PLATFORM_ENABLED: "1",
    ALTERA_DAILY_GUEST_UNITS: "15",
    OPENROUTER_API_KEY: "or-test-only",
  };
  const agentStreamFn = scriptedStream([
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "c_uncommitted_1",
        name: "verify_wcag_contrast",
        arguments: { foreground: "#FFFFFF", background: "#111827" },
      },
    ]),
  ]);

  const server = createAiServer(env, { file: ":memory:", agentStreamFn });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = "http://127.0.0.1:" + server.address().port;

  const capRes = await fetch(origin + "/api/v1/capabilities", { headers: { origin } });
  const cookie = capRes.headers.get("set-cookie")?.split(";")[0] ?? "";
  const cap = await capRes.json();
  const version = cap.catalog.balanced.plan.version;
  const initialAvailable = cap.usage.available;

  const res = await fetch(origin + "/api/v1/agent/plan", {
    method: "POST",
    headers: { origin, cookie, "Content-Type": "application/json" },
    body: JSON.stringify({
      requestId: randomUUID(),
      version,
      quality: "balanced",
      input: { mode: "visual", briefText: "探索方向", directionCount: 2, maxSteps: 1 },
    }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.result.plan, undefined);
  assert.equal(data.result.stoppedByLimit, true);
  // 未产出有效方案，积分必须全额退还（0 扣点）
  assert.equal(data.usage.available, initialAvailable);
});

test("Pi Harness: 超过 timeoutMs 硬超时后主动中止并抛出透明错误", async () => {
  const hangingStreamFn = (_model, _context, options) => {
    const stream = createAssistantMessageEventStream();
    options?.signal?.addEventListener("abort", () => {
      const msg = makeAssistantMessage([], "aborted", "aborted by timeout");
      stream.push({ type: "error", reason: "aborted", error: msg });
      stream.end(msg);
    });
    return stream;
  };

  await assert.rejects(
    () =>
      runDesignHarness({
        candidate: mockCandidate,
        input: { mode: "visual", briefText: "测试超时" },
        timeoutMs: 40,
        streamFn: hangingStreamFn,
      }),
    /设计规划 Agent 响应超时/,
  );
});

test("Pi Harness: product_swap 策略保护无标商品、lockedColorIndices 硬校验、并注入解构与棚拍参数", async () => {
  const seenContexts = [];
  const innerStream = scriptedStream([
    // Turn 1: 故意违反 product_swap（editTarget: "icon" + 虚构标签）且遗漏锁定色 #6247EF
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "call_bad",
        name: "commit_design_plan",
        arguments: {
          summary: "违规尝试",
          directions: [
            {
              concept: "错误改瓶身",
              rationale: "试图重绘瓶身并加品牌标签",
              layout: "hero",
              editTarget: "icon",
              palette: ["#161615", "#FF7749"],
              prompt: "recolor the bottle to blue and add fictional brand label",
            },
          ],
        },
      },
    ]),
    // Turn 2: 按校验报错修正后重新提交
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "call_good",
        name: "commit_design_plan",
        arguments: {
          summary: "严格保护原琥珀无标精华瓶，仅重绘石材背景与接触阴影",
          directions: [
            {
              concept: "暖砂洞石棚拍",
              rationale: "保护产品像素与原色，仅重绘午后窗光与接触阴影",
              layout: "hero",
              editTarget: "background",
              palette: ["#161615", "#6247EF", "#F5EFE6"],
              prompt: "keep exact blank amber bottle untouched, redraw warm travertine backdrop and natural contact shadows",
            },
          ],
        },
      },
    ]),
  ]);
  const streamFn = (model, context, options) => {
    seenContexts.push(context);
    return innerStream(model, context, options);
  };

  const result = await runDesignHarness({
    candidate: mockCandidate,
    input: {
      mode: "visual",
      strategy: "product_swap",
      briefText: "保留前景产品主体，只换背景为暖砂洞石棚拍",
      directionCount: 1,
      paletteColors: ["#161615", "#6247EF", "#F5EFE6"],
      lockedColorIndices: [1],
      decompositionSummary: "杂志分栏 · 暖调自然光 · 极简石材",
      studioLocks: {
        cameraProjection: "45度商业俯拍",
        lighting: "午后暖阳窗光",
        materialPreset: "matte_clay",
      },
    },
    streamFn,
  });

  assert.equal(result.turns, 2);
  assert.ok(result.plan);
  assert.equal(result.plan.directions[0].editTarget, "background");
  assert.ok(result.plan.directions[0].palette.includes("#6247EF"));

  // 验证首轮上下文包含预判 background、策略、解构基因与棚拍参数
  const firstUserText = seenContexts[0]?.messages?.[0]?.content;
  assert.equal(typeof firstUserText, "string");
  assert.ok(firstUserText.includes("生成策略: product_swap"));
  assert.ok(firstUserText.includes("系统预判编辑范围: background"));
  assert.ok(firstUserText.includes("5 维设计解构基因: 杂志分栏"));
  assert.ok(firstUserText.includes("棚拍锁定参数: 机位=45度商业俯拍 · 布光=午后暖阳窗光 · 材质=matte_clay"));

  // 验证首轮违规确实被确定性闸门拦截并返回了锁色与商品替换错误
  const errorResultMsg = seenContexts[1]?.messages?.find(
    (m) => m.role === "toolResult" && m.toolName === "commit_design_plan",
  );
  assert.ok(errorResultMsg);
  const errText = errorResultMsg.content[0].text;
  assert.ok(errText.includes("遗漏了用户锁定的品牌色"));
  assert.ok(errText.includes("商品替换保护"));
});
