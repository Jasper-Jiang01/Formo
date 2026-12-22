import assert from "node:assert/strict";
import { test } from "node:test";
import { source } from "./source.mjs";

Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null } });
const { useCanvasStore: store } = await import(source("store/canvasStore.ts"));
const { effectiveConfig } = await import(source("core/platform.ts"));
const { buildLocalDecomposition, syncDnaNodes } = await import(source("core/designDeconstruct.ts"));
const { buildMixGenerationSpec, collectMixCandidates } = await import(source("core/mixEngine.ts"));
const { collectExploreInputs, buildExploreDirections, explorationImagePrompt, styleTransferJob } =
  await import(source("store/explorationPipeline.ts"));
const { buildPosterHeroPrompt } = await import(source("core/imageTask.ts"));
const { DNA_DIMENSION_ORDER: dims } = await import(source("core/types.ts"));

const offer = { version: "1", provider: "Test", model: "test", units: 5, multiImage: { model: "test", provider: "Test" } };
const service = { catalog: { balanced: { edit: offer, generate: offer }, fast: {}, high: {} }, maxTask: 120, usage: { available: 120 } };
const cfg = effectiveConfig("smart", "balanced", {}, service);
const main = { id: 1, kind: "asset", role: "作为主图", image: "data:image/png;base64,AAAA" };
const gen = { id: 2, kind: "generate", mode: "visual", note: "设计一个杯子", directionCount: 1 };
const ref = { id: 3, kind: "asset", image: "PRIVATE_REFERENCE", analyzedColors: ["#123abc", "#234bcd", "#663399"] };
const decomposition = buildLocalDecomposition(ref);
decomposition.source = "vlm";
decomposition.palette.name = "MARKpalette";
decomposition.layout.summary = "MARKcomposition";
decomposition.texture = { lighting: "MARKlighting", material: "MARKmaterial", moodTags: ["MARKmood"] };
decomposition.typography = { style: "MARKtypography 宋体", hierarchy: "", tone: "" };
ref.decomposition = decomposition;
const sourceEdge = { from: 3, to: 4 };
const card = syncDnaNodes([ref, { id: 4, kind: "dna", name: "MARKpalette" }], [sourceEdge])[1];
const mix = { id: 2, kind: "mix" };
const wires = (...dimensions) => [sourceEdge, { from: 1, to: 2 }, ...dimensions.map(dimension => ({ from: 4, to: 2, dimension }))];
const markers = text => [...new Set(text.match(/MARK\w+/g))].sort();
const poster = { ...gen, mode: "poster", imageTask: "poster", note: "设计一张海报" };

test("六个分项单独接探索和混搭，检查最终平台请求、主图、重试及纯视觉字体拦截", async (t) => {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === "/api/v1/capabilities") return Response.json(service);
    sent.push(JSON.parse(init.body));
    return Response.json({ error: "mock stop" }, { status: 502 });
  });
  for (const dimension of dims) {
    const edges = wires(dimension);
    for (const target of [gen, mix]) {
      const nodes = [ref, card, main, target];
      sent.length = 0;
      store.setState({ nodes, edges, aiConfig: cfg, service });
      if (target === gen) await store.getState().runExplore(2, "start");
      else await store.getState().runMix(2);
      const label = target.kind + " " + dimension;
      if (dimension === "typography") {
        assert.equal(sent.length, 0, label);
        continue;
      }
      assert.equal(sent.length, 1, label);
      const body = sent[0].body;
      assert.equal(body.image, main.image, label);
      assert.doesNotMatch(JSON.stringify(body), /PRIVATE_REFERENCE/);
      const prompt = body.prompts[0];
      assert.deepEqual(markers(prompt), ["MARK" + dimension], label);
      if (dimension === "composition") assert.doesNotMatch(prompt, /Preserve framing|layout structure from the primary/);
      if (dimension === "palette") assert.match(prompt, /#123abc/);
      if (target !== gen) continue;
      const { data } = collectExploreInputs(nodes, edges, gen, new Set());
      const job = styleTransferJob({ ...data, gen, multiImageSupported: true });
      const expected = dimension === "palette" ? ref.analyzedColors : undefined;
      assert.deepEqual(data.swatchPalette?.colors, expected);
      assert.deepEqual(job.qualityOptions.targetPalette, expected);
      const retry = explorationImagePrompt(data, gen, job, 0, "glass", 2);
      assert.deepEqual(markers(retry), ["MARK" + dimension], label);
      assert.doesNotMatch(retry, /Diffused side lighting/);
    }
  }
});

test("海报规划接收六项，底图接收五项，字体作用于可编辑文字层", () => {
  const edges = wires(...dims).filter(e => e.from !== main.id);
  const { data } = collectExploreInputs([ref, card, poster], edges, poster, new Set());
  assert.deepEqual(markers(data.dnaInstruction), dims.map(d => "MARK" + d).sort());
  const prompt = buildPosterHeroPrompt({ ...data, variantIndex: 0, layout: "hero" });
  assert.deepEqual(markers(prompt), dims.filter(d => d !== "typography").map(d => "MARK" + d).sort());
  const { newDirs } = buildExploreDirections({
    nodeId: 2, gen: poster, inputs: data, aiConfig: { enabled: false }, requestedTarget: "auto",
    aiDirs: null, styles: [], generatedImages: [], sizes: [], reports: [], imageErrors: [], latencyMs: 0,
  });
  assert.equal(newDirs[0].artwork.fontPersonality, "editorial");
  const edit = { id: 1, kind: "edit", artwork: { ...newDirs[0].artwork, image: main.image, fontPersonality: "mono" } };
  const spec = buildMixGenerationSpec(collectMixCandidates([edit, card, mix], wires("typography"), 2));
  assert.equal(spec.fallbackArtwork.fontPersonality, "editorial");
  assert.deepEqual(markers(spec.prompt), ["MARKtypography"]);
});

test("空项不能空跑，暂停不参与，手填氛围覆盖原值，混搭只跟踪所连分项", () => {
  const blank = { ...card, decomposition: { ...decomposition, texture: { ...decomposition.texture, material: "" } } };
  const read = node => collectExploreInputs([ref, node, gen, main], wires("material"), gen, new Set());
  assert.match(read(blank).error, /材质.*暂无内容/);
  assert.equal(read({ ...blank, disabled: true }).data.dnaInstruction, "");
  const edited = syncDnaNodes([ref, { ...card, dnaOverrides: { mood: { summary: "雨后清晨" } } }], [sourceEdge])[1];
  const { data } = collectExploreInputs([ref, edited, gen, main], wires("mood"), gen, new Set());
  assert.deepEqual(data.uniqueMoodTags, ["雨后清晨"]);
  const spec = (node, ...features) => buildMixGenerationSpec(
    collectMixCandidates([{ ...main, decomposition }, node, mix], wires(...features), 2),
  );
  assert.equal(spec(card, "lighting").inputSignature, spec(edited, "lighting").inputSignature);
  assert.notEqual(spec(card, "mood").inputSignature, spec(edited, "mood").inputSignature);
  assert.deepEqual(markers(spec(card, ...dims).prompt), dims.filter(d => d !== "typography").map(d => "MARK" + d).sort());
});

test("商品矩阵用分项约束和签名，轴优先有提示，海报矩阵字体落到 SVG", async () => {
  const { collectUpstreamNodes, buildMatrixFixedBase } = await import(source("store/graphHelpers.ts"));
  const { createDefaultMatrix, compileMatrixCells } = await import(source("core/variationMatrix.ts"));
  const { buildMatrixCellPrompt } = await import(source("store/matrixActions.ts"));
  const { renderArtworkSvg } = await import(source("core/posterSvg.ts"));
  const read = (template, ...features) => {
    const matrix = createDefaultMatrix(template, "same");
    const upstream = collectUpstreamNodes([ref, main, card, gen], wires(...features), 2);
    const base = buildMatrixFixedBase({ ...gen, matrix }, upstream);
    const cell = compileMatrixCells(matrix, base.fixedBase)[0];
    return { ...base, cell };
  };
  const { fixedBase, cell } = read("product_scene", "lighting");
  const prompt = buildMatrixCellPrompt(cell, fixedBase, { executionMethod: "ai_product_swap" });
  assert.deepEqual(markers(prompt), ["MARKlighting"]);
  assert.notEqual(read("product_scene", "material").cell.backgroundSignature, cell.backgroundSignature);
  const palette = read("product_scene", "palette");
  assert.match(palette.dnaNotice, /配色/);
  assert.equal(palette.fixedBase.dnaInstruction, undefined);
  const sheet = read("poster_layout", "typography");
  assert.match(renderArtworkSvg(sheet.cell.previewArtwork), /data-font="editorial"/);
});
