import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";

test("1.1 buildIsolatedDemoFocusState returns an isolated 3-direction demo copy", async () => {
  const { buildIsolatedDemoFocusState } = await import("../src/core/focusMode.ts");
  const demo = buildIsolatedDemoFocusState({ colorId: "sunset", layoutId: "ticket" });
  assert.equal(demo.isDemo, true);
  assert.equal(demo.directions.length, 3);
  assert.deepEqual(
    demo.directions.map((d) => d.id),
    ["A", "B", "C"],
  );
  for (const dir of demo.directions) {
    assert.ok(dir.genes.paletteName.length > 0);
    assert.ok(dir.genes.layoutName.length > 0);
    assert.ok(dir.genes.typographyMood.length > 0);
    assert.notEqual(
      dir.genes.paletteName,
      dir.genes.layoutName,
      "Palette gene name must never duplicate layout gene name",
    );
  }
});

test("P0 billing quote matches server maxSteps=3 when agentPlan is enabled on balanced/high", async () => {
  const { canvasRequest } = await import("../src/store/explorationPipeline.ts");
  const baseCfg = {
    enabled: true,
    provider: "custom" as const,
    apiKey: "",
    rememberKey: false,
    baseUrl: "Formo 平台",
    model: "test-plan",
    imageModel: "",
    platform: {
      quality: "balanced" as const,
      agentPlan: true,
      maxTask: 120,
      routes: {
        plan: { model: "test-plan", provider: "测试", units: 2, version: "v1" },
      },
    },
  };
  const balancedReq = canvasRequest(baseCfg, [], false);
  assert.equal(balancedReq.cost, 6, "agentPlan on balanced must quote 2 * 3 = 6 units");

  const fastReq = canvasRequest(
    {
      ...baseCfg,
      platform: { ...baseCfg.platform, quality: "fast" as const },
    },
    [],
    false,
  );
  assert.equal(fastReq.cost, 2, "fast quality without agentPlan quotes single step = 2 units");
});

test("1.2-1.3 generateFocusDirections preserves exact user copy and generates 3 distinct directions", async () => {
  const { generateFocusDirections } = await import("../src/core/focusMode.ts");
  const dirs = generateFocusDirections({
    title: "夏日柠檬气泡水 · 第二杯半价",
    sub: "限时 7 天 · 全城门店通用",
    aux: "立即抢购",
    stylePresetId: "fresh",
  });
  assert.equal(dirs.length, 3);
  const layouts = new Set(dirs.map((d) => d.artwork.layout));
  assert.equal(layouts.size, 3, "3 directions should have 3 distinct layouts");
  for (const dir of dirs) {
    assert.equal(dir.artwork.title, "夏日柠檬气泡水 · 第二杯半价");
    assert.equal(dir.artwork.sub, "限时 7 天 · 全城门店通用");
    assert.equal(dir.artwork.cta, "立即抢购");
    assert.ok(dir.genes.paletteName);
    assert.ok(dir.genes.layoutName);
    assert.ok(dir.genes.typographyMood);
  }
});

test("1.4-1.5 composeFocusResult inherits A palette + B layout and materializes non-overlapping canvas graph", async () => {
  const {
    composeFocusResult,
    generateFocusDirections,
    materializeFocusGraph,
  } = await import("../src/core/focusMode.ts");

  const input = {
    title: "秋日手冲咖啡品鉴会",
    sub: "10.20 周日 14:00 · 静安寺店",
    aux: "免费预约",
    stylePresetId: "sunset",
  };
  const dirs = generateFocusDirections(input);
  const result = composeFocusResult(dirs, "A", "B");

  assert.equal(result.artwork.layout, dirs[1]!.artwork.layout, "D must keep B layout");
  assert.equal(result.artwork.bg, dirs[0]!.artwork.bg, "D must borrow A background color");
  assert.equal(result.artwork.title, input.title, "D must preserve verbatim title");
  assert.ok(result.inheritance.kept.length >= 2);
  assert.ok(result.inheritance.changed.length >= 1);
  assert.ok(result.inheritance.uncertain.length >= 1);

  const graph = materializeFocusGraph(input, dirs, result);
  assert.equal(graph.nodes.length, 3);
  assert.equal(graph.edges.length, 2);
  assert.equal(graph.mixNodeId, 3);
  const mix = graph.nodes.find((n) => n.id === 3);
  assert.equal(mix?.kind, "mix");
  assert.equal(mix?.artwork?.title, input.title);
});

test("P0 regression: title-only input never fabricates fake promo copy and series cta+badge sync together", async () => {
  const { generateFocusDirections } = await import("../src/core/focusMode.ts");
  const { generateSeriesFromArtwork, syncSeriesItems } = await import("../src/core/seriesEngine.ts");

  const dirs = generateFocusDirections({
    title: "山海摄影展",
    sub: "",
    aux: "",
    stylePresetId: "auto",
  });
  for (const dir of dirs) {
    assert.equal(dir.artwork.title, "山海摄影展");
    assert.equal(dir.artwork.sub, "");
    assert.equal(dir.artwork.badge, "");
    assert.equal(dir.artwork.cta, "");
    assert.doesNotMatch(
      `${dir.artwork.sub} ${dir.artwork.badge} ${dir.artwork.cta}`,
      /限时|买一送一|立即抢购/,
    );
  }

  const series = generateSeriesFromArtwork(dirs[0]!.artwork);
  assert.equal(series.length, 4);
  const synced = syncSeriesItems(series, { cta: "免费观展", badge: "免费观展" });
  for (const item of synced) {
    assert.equal(item.artwork.cta, "免费观展");
    assert.equal(item.artwork.badge, "免费观展");
  }
});
