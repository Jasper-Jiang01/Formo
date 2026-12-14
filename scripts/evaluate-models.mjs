// Synthetic briefs only. Offline by default, including when running under node --test.
import { source } from "../tests/source.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
// Never import browser credentials or read a developer's persistent Node storage.
for (const key of ["localStorage", "sessionStorage"])
  Object.defineProperty(globalThis, key, { configurable: true, value: { getItem: () => null } });
const { useCanvasStore: store } = await import(source("store/canvasStore.ts"));
const { posterGeometry, variants } = await import(source("features/exploration/posterLayouts.ts"));
const { measuredWidth } = await import(source("core/typography.ts"));
const { renderArtworkSvg, artworkDimensions } = await import(source("core/posterSvg.ts"));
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
  "城市儿童自然观察工作坊 · 亲子夜间探索特别活动",
  "秋日书展 BOOK FAIR & PRINT 2026",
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
// Check the emitted SVG, including the two-line title, instead of trusting
// the source strings. Node uses the deterministic non-DOM font width estimate.
function checkArtwork(art, facts) {
  const svg = renderArtworkSvg(art);
  const [width, height] = artworkDimensions(art);
  const geometry = posterGeometry(width, height, art.layout, art.layoutVariant, art.typography);
  const get = (tag, key) => tag.match(new RegExp(' ' + key + '="([^"]+)"'))?.[1];
  const bg = get(svg.match(/<rect data-layer="bg"[^>]+>/)[0], "fill");
  const text = (str) => str.replace(/<[^>]+>/g, "")
    .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'").replaceAll("&amp;", "&");
  for (const [key, fact] of Object.entries(facts)) {
    assert.equal(art[key], fact);
    const button = key === "cta" || key === "badge";
    const group = button ? svg.match(new RegExp('<g data-layer="' + key + '"[^>]*>([\\s\\S]*?)</g>'))?.[1] : svg;
    const rect = button ? group?.match(/<rect [^>]*>/)?.[0] : undefined;
    const match = group?.match(new RegExp('(<text ' + (button ? "" : 'data-layer="' + key + '"') + '[^>]*>)([\\s\\S]*?)</text>'));
    assert.ok(match && (!button || rect), "缺失文字层 " + key);
    const [, tag, content] = match;
    assert.equal(text(content), fact, "成稿丢失锁定字段 " + key);
    assert.ok(contrastRatio(get(tag, "fill"), rect ? get(rect, "fill") : bg) >= 4.5, key);
    const size = Number(get(tag, "font-size"));
    const weight = Number(get(tag, "font-weight"));
    const lines = [...content.matchAll(/(<tspan [^>]*>)(.*?)<\/tspan>/g)];
    if (!lines.length) lines.push([null, tag, content]);
    assert.ok(size > 0 && lines.length <= 2);
    for (const [, line, value] of lines) {
      const x = Number(get(line, "x")), y = Number(get(line, "y"));
      const length = measuredWidth(text(value), size, weight);
      // A tspan inherits the parent text anchor unless it supplies its own.
      const anchor = get(line, "text-anchor") ?? get(tag, "text-anchor") ?? "start";
      const left = x - (anchor === "middle" ? length / 2 : anchor === "end" ? length : 0);
      let minX = 0, right = width;
      if (rect) {
        minX = Number(get(rect, "x"));
        right = minX + Number(get(rect, "width"));
      } else if (art.layout === "split") {
        if (art.layoutVariant === "reverse") minX = geometry.splitX + geometry.splitW;
        else right = geometry.splitX;
      }
      const top = rect ? Number(get(rect, "y")) : 0;
      const bottom = rect ? top + Number(get(rect, "height")) : height - 108;
      assert.ok(left >= minX - 0.01 && left + length <= right + 0.01,
        "文字水平越界 " + key);
      assert.ok(y - size >= top && y <= bottom, "文字垂直越界 " + key);
    }
  }
}
if (!live) test("离线排版 · 各骨架、反向分栏与跨行文字锚点", () => {
  const facts = { title: tasks[6], sub: "12 月 19 日 · 城市广场", badge: "亲子", cta: "立即报名" };
  const base = initial.nodes.find((node) => node.id === 6).directions[0].artwork;
  for (const ratio of ["1:1", "3:4", "4:5", "9:16", "16:9"])
    for (const layout of ["hero", "split", "grid", "ticket"])
      for (const layoutVariant of variants)
        checkArtwork({ ...base, ...facts, layout, layoutVariant, ratio }, facts);
});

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
          badge: i === 6 ? "仅限亲子家庭报名" : "限定",
          cta: i === 7 ? "查看展位安排与入场须知" : "了解详情",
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
          ratio: ["3:4", "1:1", "9:16", "16:9"][i % 4],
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
          assert.equal(new Set(result.directions.map((d) => d.concept)).size, 3, "方向概念重复");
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
        posters +
        " · 已检查海报锁定项、排版边界和四层对比度",
    );
    if (!live) {
      assert.equal(faithful, variant ? 0 : 10);
      assert.equal(consistent, variant ? 10 : 30);
    }
  });
}
