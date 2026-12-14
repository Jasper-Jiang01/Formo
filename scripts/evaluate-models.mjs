// Synthetic briefs only. Offline by default, including when running under node --test.
import { source } from "../tests/source.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
// Never import browser credentials or read a developer's persistent Node storage.
for (const key of ["localStorage", "sessionStorage"])
  Object.defineProperty(globalThis, key, { configurable: true, value: { getItem: () => null } });
const { useCanvasStore: store } = await import(source("store/canvasStore.ts"));
const { renderArtworkSvg } = await import(source("core/posterSvg.ts"));
const { AI_PRESETS, generateDirectionsWithAi } = await import(source("core/aiClient.ts"));
const { contrastRatio } = await import(source("features/exploration/colorUtils.ts"));
const initial = store.getInitialState();
const live = process.argv.includes("--live") && !process.env.NODE_TEST_CONTEXT;
const tasks = [
  "月球漫游",
  "夏日音乐节",
  "巷口咖啡馆",
  "滨江夜跑",
  "独立出版周末市集",
  "海边电影放映会",
  "城市儿童自然观察工作坊",
  "秋日书展 BOOK FAIR",
  "声音艺术双年展",
  "冬季新茶品鉴",
  "天气图标改色",
  "播客封面纯图",
];
const providers = live ? ["siliconflow", "dashscope"] : ["标准 JSON", "围栏 JSON 和重复建议"];
const network = globalThis.fetch;
function replay(variant, facts, visual) {
  const layouts = variant ? ["split", "split", "unknown"] : ["split", "hero", "ticket"];
  const directions = layouts.map((layout, i) => ({
    concept: ["日光", "暮色", "清晨"][i],
    rationale: "建议" + i,
    ...(visual
      ? { visualTreatment: ["clean", "glass", "matte"][i], target: "both", imagePrompt: "No text" }
      : { layout, ...facts }),
    ...(variant ? { title: "错误标题" } : {}),
  }));
  const json = JSON.stringify({ directions });
  const content = variant ? "```json\n" + json + "\n```" : json;
  return Response.json({ choices: [{ message: { content } }] });
}
function checkArtwork(art, facts) {
  const svg = renderArtworkSvg(art);
  for (const [key, text] of Object.entries(facts)) assert.equal(art[key], text);
  const fill = (key) =>
    svg.match(new RegExp('data-layer="' + key + '"[^>]*fill="(#[a-fA-F0-9]{6})"'))?.[1];
  for (const layer of ["title", "sub"])
    assert.ok(fill(layer) && contrastRatio(fill(layer), fill("bg")) >= 4.5, layer);
}
for (const [variant, id] of providers.entries()) {
  test((live ? "在线规划 · " : "离线回放 · ") + id, async (t) => {
    const preset = AI_PRESETS.find((p) => p.id === id);
    if (live) assert.ok(preset);
    let accepted = 0,
      consistent = 0,
      posters = 0,
      faithful = 0;
    t.after(() => {
      globalThis.fetch = network;
      store.setState(initial, true);
    });
    for (const [i, title] of tasks.entries()) {
      await t.test(title, async () => {
        const visual = i >= 10;
        const facts = {
          title,
          sub: "12 月 " + (i + 1) + " 日 · 城市广场",
          badge: "限定",
          cta: "了解详情",
        };
        let raw,
          requests = 0;
        globalThis.fetch = async (path, options) => {
          const { endpointPath, apiKey, body, baseUrl } = JSON.parse(options.body);
          assert.equal(++requests, 1);
          assert.equal(path, "/api/ai-proxy");
          assert.equal(endpointPath, "/chat/completions");
          assert.equal(apiKey, "");
          assert.equal(typeof body.messages[1].content, "string");
          assert.equal(baseUrl, preset?.baseUrl ?? "https://offline.invalid/v1");
          const response = live
            ? await network("http://127.0.0.1:5179/api/ai-proxy", { ...options, redirect: "error" })
            : replay(variant, facts, visual);
          const text = (await response.clone().json()).choices?.[0]?.message?.content;
          if (text) {
            try {
              raw = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)).directions;
            } catch {
              raw = null;
            }
          }
          return response;
        };
        const brief = {
          ...initial.nodes.find((n) => n.id === 1),
          title,
          text: visual ? "纯图，不加文字" : "设计活动海报",
          lockedFacts: visual ? undefined : facts,
          idea: title,
        };
        const gen = {
          ...initial.nodes.find((n) => n.id === 6),
          mode: visual ? "visual" : "poster",
          layouts: undefined,
          directions: [],
          directionCount: 3,
          note: "",
        };
        store.setState(
          {
            ...initial,
            nodes: [brief, gen],
            edges: [{ from: 1, to: 6 }],
            aiConfig: {
              ...initial.aiConfig,
              enabled: true,
              apiKey: "",
              imageModel: "",
              baseUrl: preset?.baseUrl ?? "https://offline.invalid/v1",
              model: preset?.defaultModel ?? id,
              provider: preset?.id ?? "custom",
            },
          },
          true,
        );
        if (visual) {
          // This benchmark only authorizes planning. Never treat an absent image model as a successful render.
          const plan = await generateDirectionsWithAi(
            {
              mode: "visual",
              briefTitle: title,
              briefText: brief.text,
              idea: title,
              note: "",
              moodTags: [],
              paletteName: "自然",
            },
            3,
            store.getState().aiConfig,
          );
          assert.equal(requests, 1);
          assert.equal(raw?.length, 3);
          assert.equal(plan.data?.length, 3);
          for (const d of plan.data) assert.ok(d.imagePrompt?.trim(), "缺少图片指令");
          accepted++;
          return;
        }
        await store.getState().runExplore(6);
        const result = store.getState().nodes.find((n) => n.id === 6);
        assert.equal(requests, 1);
        assert.equal(result.lastRunMeta?.engine, "ai", "规划未成功，请检查服务或返回格式");
        assert.equal(raw?.length, 3);
        assert.equal(result.directions.length, 3);
        accepted++;
        if (!visual) {
          assert.equal(new Set(result.directions.map((d) => d.artwork.layout)).size, 3);
          if (raw.every((d) => Object.entries(facts).every(([k, v]) => d[k] === v))) faithful++;
          for (const [j, d] of result.directions.entries()) {
            posters++;
            if (d.artwork.layout === raw[j].layout) consistent++;
            else if (raw[j].rationale) assert.notEqual(d.rationale, raw[j].rationale);
          }
        }
        for (const d of result.directions) checkArtwork(d.artwork, facts);
      });
    }
    t.diagnostic(
      id +
        " · 规划 " +
        accepted +
        "/" +
        tasks.length +
        " · 原始事实完整 " +
        faithful +
        "/10 · 版式建议与成稿一致 " +
        consistent +
        "/" +
        posters,
    );
    if (!live) {
      assert.equal(faithful, variant ? 0 : 10);
      assert.equal(consistent, variant ? 10 : 30);
    }
  });
}
