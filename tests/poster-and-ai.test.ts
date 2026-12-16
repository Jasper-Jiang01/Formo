import { test } from "node:test";
import assert from "node:assert/strict";
import { renderArtworkSvg, type ArtworkSpec } from "../src/core/posterSvg.ts";
import { imageInstruction, inferScope, isPageStructureChangeRequest } from "../src/core/imageTask.ts";
import {
  adaptChatPayload,
  clearRejectedParamsCache,
  extractOpenRouterImage,
  isChatImageModel,
  supportsMultiImageModel,
} from "../src/core/ai/providerAdapters.ts";
import {
  AI_PRESETS,
  computeStyleSourceHash,
  DEFAULT_AI_CONFIG,
  extractDirectionsPayload,
  extractJsonObject,
  extractStyleDnaWithVlm,
  generateDirectionsWithAi,
  generateImageWithAi,
  isLocalBaseUrl,
  needsApiKey,
} from "../src/core/aiClient.ts";
import { meanPixelDelta } from "../src/core/imageQuality.ts";
import { buildCatalog, preferCandidateForIntent } from "../server/catalog.ts";

const baseSpec: ArtworkSpec = {
  mode: "poster",
  layout: "hero",
  ratio: "3:4",
  bg: "#12162E",
  fg: "#F5F7FF",
  accent: "#8B74FF",
  colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
  image: "data:image/png;base64,AAAA",
  title: "",
  sub: "",
  badge: "",
  cta: "",
  idea: "",
};

test("visual mode never overlays any text elements", () => {
  const svg = renderArtworkSvg({
    ...baseSpec,
    mode: "visual",
    title: "月球漫游",
    sub: "12月19日",
    badge: "NO. 07",
    cta: "立即报名",
    idea: "登月仪式感",
  });
  assert.equal(svg.includes("<text"), false);
  assert.equal(svg.includes("月球漫游"), false);
  assert.equal(svg.includes("立即报名"), false);
});

test("poster mode does not fabricate fallback text when fields are empty", () => {
  const svg = renderArtworkSvg(baseSpec);
  assert.equal(svg.includes("<text"), false);
  assert.equal(svg.includes("创意主视觉"), false);
  assert.equal(svg.includes("EDITION 07"), false);
  assert.equal(svg.includes("立即报名"), false);
  assert.equal(svg.includes("ALTERA STUDIO"), false);
});

test("AI config defaults to rememberKey=false and detects missing cloud API keys", () => {
  assert.equal(DEFAULT_AI_CONFIG.rememberKey, false);
  assert.equal(isLocalBaseUrl("http://127.0.0.1:11434/v1"), true);
  assert.equal(isLocalBaseUrl("http://localhost:11440/v1"), true);
  assert.equal(isLocalBaseUrl("https://api.siliconflow.cn/v1"), false);

  assert.equal(
    needsApiKey({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      baseUrl: "https://api.siliconflow.cn/v1",
      apiKey: "",
    }),
    true,
  );
  assert.equal(
    needsApiKey({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      baseUrl: "http://127.0.0.1:11434/v1",
      apiKey: "",
    }),
    false,
  );
  assert.equal(
    needsApiKey({
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      baseUrl: "https://api.siliconflow.cn/v1",
      apiKey: "sk-test",
    }),
    false,
  );
});

test("extractDirectionsPayload handles top-level arrays, trailing commas, newlines, stray braces, and think blocks", () => {
  // 1. Top-level array
  const fromArray = extractDirectionsPayload(
    '[{"concept":"紫雾轻奢","rationale":"整体换为柔和紫调","imagePrompt":"Recolor UI to soft lavender"}]',
  );
  assert.equal(fromArray?.directions.length, 1);

  // 2. Trailing commas + raw newline inside imagePrompt + stray braces in prose
  const messy = [
    "<think>分析参考图中的{商品卡片}结构...</think>",
    "好的，针对参考图的{列表页面}提供如下方案：",
    "```json",
    '{',
    '  "directions": [',
    '    {',
    '      "concept": "淡紫极简",',
    '      "rationale": "统一主色为淡紫，提升层次",',
    '      "imagePrompt": "Keep the mobile UI layout intact,',
    'shift the accent theme to soft lavender #A579F7",',
    '    },',
    '  ],',
    '}',
    "```",
    "如需调整{按钮颜色}可继续追问。",
  ].join("\n");
  const fromMessy = extractDirectionsPayload(messy);
  assert.equal(fromMessy?.directions.length, 1);
  assert.equal((fromMessy?.directions[0] as { concept: string }).concept, "淡紫极简");

  // 3. Alternative wrapper key
  const fromAlt = extractDirectionsPayload('{"schemes":[{"concept":"深紫暗夜","rationale":"深色底突出商品"}]}');
  assert.equal(fromAlt?.directions.length, 1);

  // 4. extractJsonObject skips stray non-JSON braces in prose
  const obj = extractJsonObject('参考{电商页}风格：{"paletteName":"紫雾轻奢","layouts":["模块网格"]}');
  assert.equal(obj?.paletteName, "紫雾轻奢");
});

test("generateDirectionsWithAi accepts null optional fields, sends sufficient max_tokens, and reports length truncation clearly", async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody: Record<string, unknown> | undefined;
  try {
    // 1. Valid response with null optional fields and array content
    globalThis.fetch = (async (_url, init) => {
      const parsed = JSON.parse(String(init?.body || "{}")) as { body?: Record<string, unknown> };
      capturedBody = parsed.body;
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: [
                {
                  type: "text",
                  text: JSON.stringify([
                    {
                      concept: "紫雾轻奢",
                      rationale: "替换暖橙主色为淡紫系",
                      target: "both",
                      visualTreatment: "clean",
                      imagePrompt: "Recolor the mobile UI accents to soft lavender while preserving layout",
                      badge: null,
                      accent: null,
                    },
                    {
                      concept: "深梅对比",
                      rationale: "用深梅紫增强卡片层级",
                      target: "both",
                      visualTreatment: "matte",
                      imagePrompt: "Apply deep plum #4C2A41 headers with lilac highlights",
                      badge: null,
                      accent: null,
                    },
                  ]),
                },
              ],
            },
          },
        ],
      });
    }) as typeof fetch;

    const ok = await generateDirectionsWithAi(
      {
        mode: "visual",
        briefTitle: "无字视觉探索",
        briefText: "页面风格替换，调整页面的颜色风格",
        idea: "",
        note: "禁止新增文字",
        moodTags: [],
        paletteName: "紫韵",
      },
      2,
      { ...DEFAULT_AI_CONFIG, enabled: true, apiKey: "sk-test" },
    );
    assert.equal(ok.error, undefined);
    assert.equal(ok.data?.length, 2);
    assert.ok(Number(capturedBody?.max_tokens) >= 1800);

    // 2. Truncated response reports truncation clearly
    globalThis.fetch = (async () =>
      Response.json({
        choices: [
          {
            finish_reason: "length",
            message: { content: '{"directions":[{"concept":"紫雾","imagePrompt":"incomplete' },
          },
        ],
      })) as typeof fetch;

    const truncated = await generateDirectionsWithAi(
      {
        mode: "visual",
        briefTitle: "无字视觉探索",
        briefText: "页面风格替换，调整页面的颜色风格",
        idea: "",
        note: "禁止新增文字",
        moodTags: [],
        paletteName: "紫韵",
      },
      3,
      { ...DEFAULT_AI_CONFIG, enabled: true, apiKey: "sk-test" },
    );
    assert.equal(truncated.data, null);
    assert.match(truncated.error || "", /截断/);

    // 3. Ark doubao-seed models automatically disable slow deep thinking for JSON planning
    globalThis.fetch = (async (_url, init) => {
      const parsed = JSON.parse(String(init?.body || "{}")) as { body?: Record<string, unknown> };
      capturedBody = parsed.body;
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                directions: [{ concept: "清新薄荷", rationale: "迁移情绪板薄荷绿", visualTreatment: "clean" }],
              }),
            },
          },
        ],
      });
    }) as typeof fetch;

    const arkPlan = await generateDirectionsWithAi(
      {
        mode: "visual",
        briefTitle: "无字视觉探索",
        briefText: "按照情绪版风格优化参考页面",
        idea: "",
        note: "",
        moodTags: [],
        paletteName: "薄荷绿",
      },
      1,
      {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        provider: "ark",
        baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
        apiKey: "ark-test",
        model: "doubao-seed-2-0-lite-260428",
      },
    );
    assert.equal(arkPlan.error, undefined);
    assert.deepEqual(capturedBody?.thinking, { type: "disabled" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Volcengine Ark Seedream 4.0 preset adapts developer image payload and decodes JPEG b64_json", async () => {
  const arkPreset = AI_PRESETS.find((p) => p.id === "ark");
  assert.ok(arkPreset);
  assert.equal(arkPreset.defaultImageModel, "doubao-seedream-4-0-250828");

  const originalFetch = globalThis.fetch;
  let capturedBody: Record<string, unknown> | undefined;
  try {
    globalThis.fetch = (async (_url, init) => {
      const parsed = JSON.parse(String(init?.body || "{}")) as { body?: Record<string, unknown> };
      capturedBody = parsed.body;
      return Response.json({
        data: [{ b64_json: "/9j/4AAQSkZJRgABAQAAAQABAAD/" }],
      });
    }) as typeof fetch;

    const result = await generateImageWithAi(
      "Soft lavender mobile e-commerce UI redesign",
      {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        provider: "ark",
        baseUrl: arkPreset.baseUrl,
        apiKey: "ark-test-key",
        model: arkPreset.defaultModel,
        imageModel: arkPreset.defaultImageModel,
      },
      undefined,
      undefined,
      { ratio: "3:4" },
    );

    assert.equal(result.error, undefined);
    assert.equal(result.data, "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/");
    assert.equal(capturedBody?.image_size, undefined);
    assert.equal(capturedBody?.negative_prompt, undefined);
    assert.equal(capturedBody?.size, "960x1280");
    assert.equal(capturedBody?.response_format, "b64_json");
    assert.equal(capturedBody?.watermark, false);

    // Multi-image moodboard style transfer for page redesign
    const pagePrompt = imageInstruction(
      "将我的参考图片按照情绪版的页面风格去改版",
      "both",
      true,
      0,
      {
        styleRefCount: 1,
        styleRefScopes: ["只作参考 · 配色 · 构图"],
        paletteName: "紫韵",
        paletteColors: ["#A579F7", "#E3D1FF", "#4C2A41"],
        moodTags: ["轻奢极简", "通透玻璃"],
        styleStrength: "强参考",
        multiImageSupported: true,
      },
    );
    assert.doesNotMatch(pagePrompt, /Do not add any text|No poster layout/);
    assert.match(pagePrompt, /Image 1 is the source to redesign/);
    assert.match(pagePrompt, /Image 2 is the moodboard style reference/);
    assert.match(pagePrompt, /#A579F7/);

    // Page structure change request should explicitly allow layout restructuring
    const structureReq = "参考情绪版的页面结构，修改参考页面的风格";
    assert.equal(isPageStructureChangeRequest(structureReq), true);
    assert.equal(inferScope("把页面结构改成情绪板的卡片布局"), "both");
    const structurePrompt = imageInstruction(structureReq, "both", true, 0, {
      styleRefCount: 1,
      styleRefScopes: ["只作参考 · 构图 · 配色"],
      multiImageSupported: true,
    });
    assert.match(structurePrompt, /Reorganize Image 1's page structure/);
    assert.match(structurePrompt, /Actively reorganize the page layout/);
    assert.doesNotMatch(structurePrompt, /Keep the core page layout hierarchy/);

    const styleResult = await generateImageWithAi(
      pagePrompt,
      {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        provider: "ark",
        baseUrl: arkPreset.baseUrl,
        apiKey: "ark-test-key",
        model: arkPreset.defaultModel,
        imageModel: "ep-20261215154040-rjrbt",
      },
      "data:image/png;base64,MAINIMG",
      undefined,
      {
        styleImages: [{ image: "data:image/png;base64,STYLEIMG", scope: "只作参考 · 构图" }],
      },
    );
    assert.equal(styleResult.error, undefined);
    assert.deepEqual(capturedBody?.image, [
      "data:image/png;base64,MAINIMG",
      "data:image/png;base64,STYLEIMG",
    ]);
    assert.equal(capturedBody?.sequential_image_generation, "disabled");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("jsonrepair fixes comments/single-quotes/None and providerAdapters handles Qwen3/Gemini + 400 self-healing", async () => {
  // 1. jsonrepair handles comments, single quotes, and Python None
  const dirty = `{
    // 方向列表
    'directions': [
      {'concept': '薄荷轻奢', 'rationale': '迁移红果推荐榜风格', 'badge': None, 'visualTreatment': 'clean'}
    ]
  }`;
  const repaired = extractDirectionsPayload(dirty);
  assert.equal(repaired?.directions.length, 1);
  assert.equal((repaired?.directions[0] as { concept: string }).concept, "薄荷轻奢");

  // 2. Thinking control per provider family
  assert.equal(
    adaptChatPayload("https://api.siliconflow.cn/v1", { model: "Qwen/Qwen3-VL-32B-Instruct" }).body
      .enable_thinking,
    false,
  );
  assert.equal(
    adaptChatPayload("https://generativelanguage.googleapis.com/v1beta/openai", {
      model: "gemini-2.5-flash",
    }).body.reasoning_effort,
    "low",
  );

  // 3. HTTP 400 self-healing strips injected optional vendor params and caches the downgrade
  clearRejectedParamsCache();
  const originalFetch = globalThis.fetch;
  const seenBodies: Record<string, unknown>[] = [];
  try {
    globalThis.fetch = (async (_url, init) => {
      const parsed = JSON.parse(String(init?.body || "{}")) as { body: Record<string, unknown> };
      seenBodies.push(parsed.body);
      if ("enable_thinking" in parsed.body) {
        return new Response(JSON.stringify({ error: "Unknown parameter: enable_thinking" }), {
          status: 400,
        });
      }
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                directions: [{ concept: "清新改版", rationale: "自动降级后成功", visualTreatment: "clean" }],
              }),
            },
          },
        ],
      });
    }) as typeof fetch;

    const cfg = {
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      provider: "siliconflow" as const,
      baseUrl: "https://api.siliconflow.cn/v1",
      apiKey: "sk-test",
      model: "Qwen/Qwen3-VL-32B-Instruct",
    };
    const input = {
      mode: "visual" as const,
      briefTitle: "无字视觉探索",
      briefText: "页面风格改版",
      idea: "",
      note: "",
      moodTags: [],
      paletteName: "薄荷绿",
    };

    const first = await generateDirectionsWithAi(input, 1, cfg);
    assert.equal(first.error, undefined);
    assert.equal(seenBodies.length, 2);
    assert.equal("enable_thinking" in seenBodies[0]!, true);
    assert.equal("enable_thinking" in seenBodies[1]!, false);

    // Second call skips enable_thinking directly from cache (only 1 request!)
    const second = await generateDirectionsWithAi(input, 1, cfg);
    assert.equal(second.error, undefined);
    assert.equal(seenBodies.length, 3);
    assert.equal("enable_thinking" in seenBodies[2]!, false);
  } finally {
    globalThis.fetch = originalFetch;
    clearRejectedParamsCache();
  }
});

test("Style DNA extraction, pixel delta check, and intent-aware edit routing work together", async () => {
  // 1. Style hash determinism & VLM extraction
  const h1 = computeStyleSourceHash(["data:image/jpeg;base64,/9j/AAA", "data:image/jpeg;base64,/9j/BBB"]);
  const h2 = computeStyleSourceHash(["data:image/jpeg;base64,/9j/AAA", "data:image/jpeg;base64,/9j/BBB"]);
  const h3 = computeStyleSourceHash(["data:image/jpeg;base64,/9j/CCC"]);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "Fresh mint-green top gradient with airy white cards and soft orange badges",
                headerStyle: "Mint green curved gradient",
                cardStyle: "Clean white 16px rounded cards",
                buttonStyle: "Soft pill CTA",
                spacing: "Generous vertical breathing room",
              }),
            },
          },
        ],
      })) as typeof fetch;

    const dna = await extractStyleDnaWithVlm(
      ["data:image/jpeg;base64,/9j/AA=="],
      { ...DEFAULT_AI_CONFIG, enabled: true, apiKey: "sk-test" },
    );
    assert.equal(dna.error, undefined);
    assert.match(dna.data?.summary || "", /mint-green/i);

    const promptWithDna = imageInstruction("按照情绪版改版页面", "both", true, 0, {
      styleRefCount: 1,
      styleDna: dna.data?.summary,
      multiImageSupported: true,
    });
    assert.match(promptWithDna, /Extracted moodboard visual DNA/);
    assert.match(promptWithDna, /do NOT copy moodboard text/);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 2. Local pixel delta check
  assert.equal(meanPixelDelta(new Uint8ClampedArray([10, 20, 30, 255]), new Uint8ClampedArray([10, 20, 30, 255])), 0);
  assert.ok(meanPixelDelta(new Uint8ClampedArray([0, 0, 0, 255]), new Uint8ClampedArray([255, 255, 255, 255])) > 0.7);

  // 3. Intent-aware routing: page_style -> Ark Seedream; icon_recolor -> SiliconFlow Qwen-Image-Edit
  const { catalog, plans } = buildCatalog({
    ALTERA_PLATFORM_ENABLED: "1",
    ARK_API_KEY: "ark-test",
    SILICONFLOW_API_KEY: "sf-test",
  });
  const editOffer = catalog.balanced.edit!;
  const editPlan = plans.get(editOffer.version)!;
  const pageRoute = preferCandidateForIntent(editPlan, "balanced", "page_style");
  const iconRoute = preferCandidateForIntent(editPlan, "balanced", "icon_recolor");
  assert.equal(pageRoute.primary.provider, "火山方舟");
  assert.equal(iconRoute.primary.provider, "硅基流动");
});

test("complete user intent taxonomy classifies add/remove/replace/retouch/camera/style/generate/poster accurately", async () => {
  const { classifyUserIntent, needsVisual } = await import("../src/core/imageTask.ts");
  const cases: Array<[string, string, string]> = [
    ["我想要在我的画面中增加一棵树", "edit", "visual_edit_add"],
    ["给人物手里拿一把伞，旁边加上小猫", "edit", "visual_edit_add"],
    ["把背景里的路人去掉", "edit", "visual_edit_remove"],
    ["把背景换成夜晚星空", "edit", "visual_edit_replace"],
    ["给画面打一点逆光柔光，整体更通透", "edit", "visual_edit_retouch"],
    ["镜头拉远变成全身构图", "edit", "visual_edit_camera"],
    ["转成吉卜力水彩风格", "style", "style_transfer"],
    ["画一只赛博朋克机械猫头像", "style", "style_transfer"],
    ["生成一张极简玻璃质感 App 图标", "visual", "visual_generate"],
    ["在海报上增加活动标题和报名按钮", "poster", "poster"],
    ["做一张不要任何文字的海报主视觉", "visual", "visual_generate"],
  ];
  for (const [text, expectedTask, expectedCategory] of cases) {
    const res = classifyUserIntent(text);
    assert.equal(res.task, expectedTask, `task mismatch for: ${text}`);
    assert.equal(res.category, expectedCategory, `category mismatch for: ${text}`);
    assert.equal(needsVisual(text), expectedTask !== "poster", `needsVisual mismatch for: ${text}`);
  }
});

test("Gemini chat-image models on gateways support multi-image refs and extract multi_mod_content", () => {
  assert.equal(isChatImageModel("https://aihubmix.com/v1", "gemini-3-pro-image"), true);
  assert.equal(isChatImageModel("https://aihubmix.com/v1", "gemini-3.1-flash-image"), true);
  assert.equal(isChatImageModel("https://aihubmix.com/v1", "gpt-image-1"), false);
  assert.equal(supportsMultiImageModel("https://aihubmix.com/v1", "gemini-3-pro-image"), true);
  const extracted = extractOpenRouterImage({
    choices: [
      {
        message: {
          role: "assistant",
          multi_mod_content: [
            { inline_data: { mime_type: "image/png", data: "iVBORw0KGgoAAAANSUhEUg==" } },
          ],
        },
      },
    ],
  });
  assert.deepEqual(extracted, { b64_json: "iVBORw0KGgoAAAANSUhEUg==" });
});
