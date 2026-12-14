import { test } from "node:test";
import assert from "node:assert/strict";
import { renderArtworkSvg, type ArtworkSpec } from "../src/core/posterSvg.ts";
import { DEFAULT_AI_CONFIG, isLocalBaseUrl, needsApiKey } from "../src/core/aiClient.ts";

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
