import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { source } from "./source.mjs";

const { parseCommandToolDecision, fallbackCommandDecision } = await import(
  source("core/commandRouter.ts")
);
const { createPlatform } = await import(new URL("../server/platform.ts", import.meta.url));

test("parseCommandToolDecision parses clean, fenced, think-wrapped, and repaired JSON decisions", () => {
  const clean = parseCommandToolDecision(
    '{"tool":"generate_visual","prompt":"一棵3D渲染风格的树","reply":"正在为你准备3D树视觉方案"}',
  );
  assert.deepEqual(clean, {
    tool: "generate_visual",
    prompt: "一棵3D渲染风格的树",
    reply: "正在为你准备3D树视觉方案",
  });

  const fenced = parseCommandToolDecision(
    '<think>用户打错字了，一课->一棵</think>\n```json\n{"tool": "chat_reply", "reply": "你好！请告诉我想要什么画面。"}\n```',
  );
  assert.equal(fenced?.tool, "chat_reply");

  const repaired = parseCommandToolDecision("{tool: 'extract_palette', reply: '提取色板',}");
  assert.equal(repaired?.tool, "extract_palette");

  const invalid = parseCommandToolDecision('{"tool":"unknown_tool"}');
  assert.equal(invalid, null);
});

test("fallbackCommandDecision handles greetings, palette, moodboard, 3D visual, and poster cleanly", () => {
  const greet = fallbackCommandDecision("你好", {
    scopeKind: "none",
    hasSelectedImage: false,
    selectedCount: 0,
  });
  assert.equal(greet.tool, "chat_reply");

  const tree = fallbackCommandDecision("我想要参考一课3D的树", {
    scopeKind: "none",
    hasSelectedImage: false,
    selectedCount: 0,
  });
  assert.equal(tree.tool, "generate_visual");

  const poster = fallbackCommandDecision("做一张周末市集活动海报", {
    scopeKind: "none",
    hasSelectedImage: false,
    selectedCount: 0,
  });
  assert.equal(poster.tool, "design_poster");

  const pal = fallbackCommandDecision("帮我提取色板", {
    scopeKind: "asset",
    hasSelectedImage: true,
    selectedCount: 1,
  });
  assert.equal(pal.tool, "extract_palette");

  const assets = { scopeKind: "assets", hasSelectedImage: true, selectedCount: 2 };
  for (const command of ["创建参考组", "建情绪板", "创建情绪版"]) {
    assert.equal(fallbackCommandDecision(command, assets).tool, "create_moodboard");
  }
  assert.notEqual(fallbackCommandDecision("参考这两张图的配色", assets).tool, "create_moodboard");
});

test("POST /api/v1/command-route returns LLM tool decision and prevents edit_image without selected image", async () => {
  let mockContent = '{"tool":"generate_visual","prompt":"一棵3D渲染风格的树","reply":"准备生成3D树"}';
  const handler = createPlatform(
    {
      ALTERA_PLATFORM_ENABLED: "1",
      OPENROUTER_API_KEY: "sk-test-placeholder",
    },
    {
      file: ":memory:",
      transport: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: mockContent } }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    },
  );

  // Establish guest session cookie first
  const callApi = (method, url, body = "", cookie = "") =>
    new Promise((resolve) => {
      const req = Readable.from(body ? [Buffer.from(body)] : []);
      req.method = method;
      req.url = url;
      req.headers = {
        host: "127.0.0.1:5179",
        origin: "http://127.0.0.1:5179",
        ...(body ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
      };
      let statusCode = 200;
      let raw = "";
      let setCookie = "";
      const res = {
        destroyed: false,
        setHeader(k, v) {
          if (String(k).toLowerCase() === "set-cookie") setCookie = String(v);
        },
        once() {},
        set statusCode(c) {
          statusCode = c;
        },
        get statusCode() {
          return statusCode;
        },
        end(chunk) {
          if (chunk) raw += String(chunk);
          resolve({ statusCode, json: raw ? JSON.parse(raw) : null, setCookie });
        },
      };
      void handler(req, res);
    });

  const cap = await callApi("GET", "/capabilities");
  const guestCookie = cap.setCookie.split(";")[0];

  // 1. Visual 3D tree
  const res1 = await callApi(
    "POST",
    "/command-route",
    JSON.stringify({
      text: "我想要参考一课3D的树",
      context: { scopeKind: "none", hasSelectedImage: false, selectedCount: 0 },
    }),
    guestCookie,
  );
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.json.decision.tool, "generate_visual");
  assert.equal(res1.json.decision.prompt, "一棵3D渲染风格的树");

  // 2. Safety guard: LLM suggests edit_image when hasSelectedImage=false -> downgraded to generate_visual
  mockContent = '{"tool":"edit_image","prompt":"改成蓝天白云","scope":"background"}';
  const res2 = await callApi(
    "POST",
    "/command-route",
    JSON.stringify({
      text: "改成蓝天白云",
      context: { scopeKind: "none", hasSelectedImage: false, selectedCount: 0 },
    }),
    guestCookie,
  );
  assert.equal(res2.statusCode, 200);
  assert.equal(res2.json.decision.tool, "generate_visual");
});
