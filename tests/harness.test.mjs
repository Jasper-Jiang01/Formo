import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createAssistantMessageEventStream } from "@mariozechner/pi-ai";
import { runDesignHarness, candidateToPiModel } from "../server/harness/designAgent.ts";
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

test("Pi Harness: 多步工具循环（意图解析 → 配色 → 对比度 → 提交）且纯视觉模式剥离海报文字", async () => {
  const streamFn = scriptedStream([
    makeAssistantMessage([
      {
        type: "toolCall",
        id: "call_1",
        name: "analyze_design_intent",
        arguments: { briefText: "只改变图标颜色，背景不要动", hasReferenceImage: true },
      },
      {
        type: "toolCall",
        id: "call_2",
        name: "generate_palette_options",
        arguments: {
          baseColors: ["#7658F4", "#161615", "#E3D1FF"],
          lockedIndices: [1],
          prompt: "暖色系变化",
          count: 2,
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
  assert.equal(result.toolCalls, 4);
  assert.equal(result.stoppedByLimit, false);
  assert.ok(result.plan);
  assert.equal(result.plan.directions.length, 2);
  assert.equal(result.plan.directions[0].editTarget, "icon");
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
      name: "analyze_design_intent",
      arguments: { briefText: "一直反复分析", hasReferenceImage: false },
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
              name: "analyze_design_intent",
              arguments: { briefText: "按情绪板改版页面", hasReferenceImage: true },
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
