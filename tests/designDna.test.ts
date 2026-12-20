import "./source.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDnaDimensionDirective,
  buildDecompositionPromptDirectives,
  restoreLocalAnalysis,
  syncDnaNodes,
  buildLocalDecomposition,
  extractSixDimensionDna,
  mergeVlmDecomposition,
  updateDnaTrait,
} from "../src/core/designDeconstruct.ts";
import { measureImageTone } from "../src/core/imageAnalyzer.ts";
import { buildMixGenerationSpec, collectMixCandidates } from "../src/core/mixEngine.ts";
import { buildRecipeFile } from "../src/core/recipe.ts";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";

const IMG_PRODUCT = "data:image/png;base64,PRODUCT_IMG_PAYLOAD_0001";
const IMG_ARCH = "data:image/png;base64,ARCH_LIGHTING_PAYLOAD_0002";
const IMG_MAG = "data:image/png;base64,MAG_COMPOSITION_PAYLOAD_0003";
const IMG_MOVIE = "data:image/png;base64,MOVIE_PALETTE_PAYLOAD_0004";
const IMG_PERFUME = "data:image/png;base64,PERFUME_MATERIAL_PAYLOAD_0005";

test("本机按有效像素面积统计色调，不让少量点缀色和透明像素决定全图", () => {
  const pixels = new Uint8ClampedArray(125 * 4);
  for (let i = 0; i < 125; i++) {
    const color = i < 99 ? [236, 236, 236, 255] : [255, 0, 0, i === 99 ? 255 : 0];
    pixels.set(color, i * 4);
  }
  const tone = measureImageTone(pixels);
  assert.equal(tone.paletteName, "灰阶为主");
  assert.deepEqual(tone.moodTags, ["明调", "低对比", "近灰阶"]);
  assert.equal(measureImageTone(new Uint8ClampedArray(40)).paletteName, "");
});

test("暖色、高对比和推荐版式不会凭空产生字体、材质、侧光或居中主体", () => {
  const local = buildLocalDecomposition({
    analyzedPaletteName: "炽热撞色",
    analyzedColors: ["#F9B424", "#F1CCCA", "#723F2F", "#C494B8"],
    analyzedSize: [1100, 550],
    analyzedFocus: "重心偏左",
    analyzedLayouts: ["大图沉浸"],
    analyzedMoodTags: ["中性平衡", "高对比光影", "暖色质感"],
  });
  assert.equal(local.layout.summary, "横幅 · 重心偏左");
  assert.equal(local.texture.lighting, "高对比");
  assert.equal(local.palette.name, "4 色取样");
  assert.deepEqual(buildLocalDecomposition({}).palette.colors, []);
  const partial = mergeVlmDecomposition(local, { lighting: "顶部柔光", material: "未知", typographyStyle: "无文字" });
  assert.equal(mergeVlmDecomposition(local, { typographyStyle: "无衬线" }).typography.style, "无衬线");
  assert.equal(mergeVlmDecomposition(local, { material: "N/A" }).texture.material, "");
  for (const d of [local, partial]) {
    for (const dim of ["typography", "material"] as const) {
      assert.equal(buildDnaDimensionDirective(d, dim), null);
      assert.equal(extractSixDimensionDna({ decomposition: d }).find((row) => row.id === dim)?.summary, "");
    }
    const prompt = buildDecompositionPromptDirectives(d).join(" ");
    assert.doesNotMatch(prompt, /衬线|颗粒|侧光|居中|大图沉浸|未识别|Typography/);
    if (d.source === "local") assert.match(prompt, /重心偏左/);
    else assert.doesNotMatch(prompt, /重心偏左|高对比|暖色质感/);
  }
  const old: CanvasNode = {
    kind: "asset", id: 9, x: 0, y: 0, width: 300,
    decomposition: {
      ...local,
      typography: { style: "杂志衬线体", hierarchy: "", tone: "编辑感与人文温度" },
      dnaTraits: { material: { summary: "粗纹帆布", locked: true } },
    },
  };
  const restored = restoreLocalAnalysis(old).decomposition!;
  assert.equal(restored.typography.style, "");
  assert.match(buildDnaDimensionDirective(restored, "material")!, /LOCKED.*粗纹帆布/);
  assert.equal(restoreLocalAnalysis({ ...old, decomposition: partial }).decomposition, partial);
});

test("风格拆解跟随上游手动修改，整卡与单项输出均尊重已连入的维度", async () => {
  const { collectExploreInputs } = await import("../src/store/explorationPipeline.ts");
  const base = buildLocalDecomposition({ analyzedColors: ["#ff0044"], analyzedRatio: "3:4" });
  const source: CanvasNode = {
    kind: "style", id: 1, x: 0, y: 0, width: 300,
    decomposition: updateDnaTrait(base, "lighting", { summary: "窗光" }),
  };
  const card: CanvasNode = { kind: "dna", id: 2, x: 300, y: 0, width: 300 };
  const edge: CanvasEdge = { from: 1, to: 2, dimension: "lighting" };
  const synced = syncDnaNodes([source, card], [edge])[1]!;
  const changed = updateDnaTrait(base, "lighting", { summary: "顶部柔光" });
  const updated = syncDnaNodes([{ ...source, decomposition: changed }, synced], [edge])[1]!;
  assert.equal(updated.decomposition?.dnaTraits?.lighting?.summary, "顶部柔光");
  assert.equal(buildDnaDimensionDirective(updated.decomposition!, "composition"), null);
  assert.equal(buildDnaDimensionDirective(updated.decomposition!, "palette"), null);
  const gen: CanvasNode = { kind: "generate", id: 3, x: 600, y: 0, width: 300, note: "玻璃杯" };
  const result = collectExploreInputs([updated, gen], [{ from: 2, to: 3 }], gen, new Set());
  assert.ok(result.ok);
  assert.match(result.data.instruction, /Lighting DNA.*顶部柔光/);
  assert.doesNotMatch(result.data.instruction, /Composition DNA|Palette DNA|窗光/);
});

test("extractSixDimensionDna extracts all 6 dimensions and preserves user edits and locks across VLM merge", () => {
  const baseNode: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 280,
    name: "neon-arch.png",
    image: IMG_ARCH,
    analyzedColors: ["#0E1B4D", "#22347A", "#E11D74", "#F472B6", "#F8FAFC"],
    analyzedLock: "#E11D74",
    analyzedPaletteName: "深蓝 / 玫红",
    analyzedRatio: "3:4",
    analyzedLayouts: ["大图沉浸"],
    analyzedMoodTags: ["未来", "冷峻", "霓虹"],
  };

  const entries = extractSixDimensionDna(baseNode);
  assert.equal(entries.length, 6);
  assert.deepEqual(
    entries.map((e) => e.id),
    ["palette", "composition", "lighting", "material", "typography", "mood"],
  );
  assert.equal(entries[0]!.summary, "深蓝 / 玫红");
  assert.deepEqual(entries[0]!.swatches, baseNode.analyzedColors);

  const localDecomp = buildLocalDecomposition(baseNode);
  const edited = updateDnaTrait(localDecomp, "lighting", {
    summary: "侧逆光 / 霓虹",
    locked: true,
  });
  const merged = mergeVlmDecomposition(edited, {
    lighting: "冷调轮廓光",
    material: "玻璃 / 金属",
  });

  const mergedEntries = extractSixDimensionDna({ ...baseNode, decomposition: merged });
  const lightingRow = mergedEntries.find((e) => e.id === "lighting")!;
  const materialRow = mergedEntries.find((e) => e.id === "material")!;
  assert.equal(lightingRow.summary, "侧逆光 / 霓虹", "user override should persist after VLM merge");
  assert.equal(lightingRow.locked, true, "lock state should persist after VLM merge");
  assert.equal(lightingRow.source, "user");
  assert.equal(materialRow.summary, "玻璃 / 金属");
  assert.equal(materialRow.source, "vlm");
});

test("multi-source 6-dimension Design DNA transplant isolates palette image, preserves subject, and enforces mode isolation", () => {
  const product: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 260,
    name: "my-product.png",
    image: IMG_PRODUCT,
    role: "作为主图",
    analyzedColors: ["#F4F4F5", "#D4D4D8", "#27272A"],
  };

  const archLighting: CanvasNode = {
    id: 2,
    kind: "asset",
    x: 0,
    y: 300,
    width: 260,
    name: "建筑摄影.png",
    image: IMG_ARCH,
    role: "只作参考",
    decomposition: updateDnaTrait(
      buildLocalDecomposition({ name: "建筑摄影.png", analyzedMoodTags: ["高对比"] }),
      "lighting",
      { summary: "侧逆光 / 霓虹", locked: true },
    ),
  };

  const magLayout: CanvasNode = {
    id: 3,
    kind: "asset",
    x: 0,
    y: 600,
    width: 260,
    name: "时尚杂志.png",
    image: IMG_MAG,
    role: "只作参考",
    analyzedLayouts: ["杂志分栏"],
    analyzedRatio: "3:4",
    decomposition: mergeVlmDecomposition(buildLocalDecomposition({ analyzedRatio: "3:4" }), {
      layouts: ["杂志分栏"],
      typographyStyle: "细衬线标题",
    }),
  };

  const moviePalette: CanvasNode = {
    id: 4,
    kind: "asset",
    x: 0,
    y: 900,
    width: 260,
    name: "电影海报.png",
    image: IMG_MOVIE,
    role: "只作参考",
    analyzedColors: ["#0E1B4D", "#22347A", "#E11D74", "#F472B6", "#F8FAFC"],
    analyzedLock: "#E11D74",
    analyzedPaletteName: "深蓝 / 玫红",
  };

  const perfumeMaterial: CanvasNode = {
    id: 5,
    kind: "asset",
    x: 0,
    y: 1200,
    width: 260,
    name: "香水广告.png",
    image: IMG_PERFUME,
    role: "只作参考",
    decomposition: updateDnaTrait(
      buildLocalDecomposition({ name: "香水广告.png" }),
      "material",
      { summary: "玻璃 / 金属" },
    ),
  };

  const mixNode: CanvasNode = { id: 10, kind: "mix", x: 500, y: 200, width: 360 };
  const nodes = [product, archLighting, magLayout, moviePalette, perfumeMaterial, mixNode];
  const edges: CanvasEdge[] = [
    { from: 1, to: 10 },
    { from: 2, to: 10, dimension: "lighting" },
    { from: 3, to: 10, dimension: "composition" },
    { from: 4, to: 10, dimension: "palette" },
    { from: 5, to: 10, dimension: "material" },
  ];

  const candidates = collectMixCandidates(nodes, edges, 10);
  const spec = buildMixGenerationSpec(candidates, undefined, undefined, {
    multiImageSupported: true,
    strategy: "visual_remix",
  });

  // Primary subject MUST remain the user's product image
  assert.equal(spec.sourceImage, IMG_PRODUCT);

  // Palette DNA must NOT leak the movie poster's original photo into styleImages; it drives color via OKLab hex + override
  assert.equal(
    spec.styleImages.some((s) => s.image === IMG_MOVIE),
    false,
    "palette DNA wire must not attach full-color original photo",
  );
  assert.match(spec.prompt, /HARD COLOR-GRADING OVERRIDE/);
  assert.match(spec.prompt, /#E11D74/);
  assert.ok(
    spec.styleImages.some((s) => s.image === IMG_ARCH && s.scope === "光影参考"),
    "lighting DNA wire should attach lighting reference with isolated scope",
  );
  assert.ok(
    spec.styleImages.some((s) => s.image === IMG_PERFUME && s.scope === "材质参考"),
    "material DNA wire should attach material reference with isolated scope",
  );

  // Prompt must include locked lighting, composition, palette, and material directives
  assert.match(spec.prompt, /\[LOCKED HARD CONSTRAINT\] Lighting DNA.*侧逆光 \/ 霓虹/);
  assert.match(spec.prompt, /Composition DNA.*杂志分栏/);
  assert.match(spec.prompt, /Palette DNA.*深蓝 \/ 玫红/);
  assert.match(spec.prompt, /Material DNA.*玻璃 \/ 金属/);
  assert.match(spec.reason, /移植「光影」/);
  assert.match(spec.reason, /移植「材质」/);

  // Typography DNA must be strictly suppressed in visual mode, allowed in poster mode
  const typoVisual = buildDnaDimensionDirective(magLayout.decomposition!, "typography", {
    isVisual: true,
  });
  const typoPoster = buildDnaDimensionDirective(magLayout.decomposition!, "typography", {
    isVisual: false,
  });
  assert.equal(typoVisual, null);
  assert.ok(typoPoster && typoPoster.includes("Typography DNA"));

  // Updating a DNA trait must change inputSignature so downstream AI nodes mark stale
  const updatedArch: CanvasNode = {
    ...archLighting,
    decomposition: updateDnaTrait(archLighting.decomposition!, "lighting", {
      summary: "柔和自然窗光",
    }),
  };
  const nextSpec = buildMixGenerationSpec(
    collectMixCandidates([product, updatedArch, magLayout, moviePalette, perfumeMaterial, mixNode], edges, 10),
    undefined,
    undefined,
    { multiImageSupported: true, strategy: "visual_remix" },
  );
  assert.notEqual(spec.inputSignature, nextSpec.inputSignature);
});

test("transplantDnaToAsset creates mix flow without mutating target asset and recipes keep dimension safely", async () => {
  const { useCanvasStore } = await import("../src/store/canvasStore.ts");
  const refA: CanvasNode = {
    id: 101,
    kind: "asset",
    x: 40,
    y: 40,
    width: 260,
    name: "arch.png",
    image: IMG_ARCH,
    role: "只作参考",
  };
  const productB: CanvasNode = {
    id: 102,
    kind: "asset",
    x: 40,
    y: 380,
    width: 260,
    name: "product.png",
    image: IMG_PRODUCT,
    role: "只作参考",
  };
  const refC: CanvasNode = {
    id: 103,
    kind: "asset",
    x: 40,
    y: 700,
    width: 260,
    name: "studio.png",
    image: IMG_PERFUME,
    role: "只作参考",
  };

  useCanvasStore.setState({ nodes: [refA, productB, refC], edges: [], selectedIds: [] });
  const mixId = useCanvasStore.getState().transplantDnaToAsset(101, 102, "lighting");
  assert.ok(mixId, "should spawn a downstream mix node");

  let state = useCanvasStore.getState();
  // Single responsibility: target asset B must not be silently mutated
  assert.equal(state.nodes.find((n) => n.id === 102)?.role, "只作参考");
  assert.ok(state.edges.some((e) => e.from === 102 && e.to === mixId && !e.dimension));
  assert.ok(state.edges.some((e) => e.from === 101 && e.to === mixId && e.dimension === "lighting"));

  // Last-connected-wins: transplanting lighting from C to the same mix replaces A's lighting wire
  const ok = useCanvasStore.getState().connectNodes(103, mixId!, "lighting");
  assert.equal(ok, true);
  state = useCanvasStore.getState();
  assert.equal(
    state.edges.some((e) => e.from === 101 && e.to === mixId && e.dimension === "lighting"),
    false,
  );
  assert.equal(
    state.edges.some((e) => e.from === 103 && e.to === mixId && e.dimension === "lighting"),
    true,
  );

  // Recipe export keeps edge.dimension while stripping all private image payloads
  const recipe = buildRecipeFile("dna-recipe", state.nodes, state.edges);
  assert.ok(recipe.edges.some((e) => e.from === 103 && e.to === mixId && e.dimension === "lighting"));
  assert.equal(JSON.stringify(recipe).includes("ARCH_LIGHTING_PAYLOAD"), false);
});

test("GenerateNode strictly honors typed DNA edges: palette wire never leaks original photo or hijacks main subject", async () => {
  const { collectExploreInputs } = await import("../src/store/explorationPipeline.ts");
  const productMain: CanvasNode = {
    id: 200,
    kind: "asset",
    x: 0,
    y: -300,
    width: 260,
    name: "my-product.png",
    image: IMG_PRODUCT,
    role: "作为主图",
  };
  const moviePalette: CanvasNode = {
    id: 201,
    kind: "asset",
    x: 0,
    y: 0,
    width: 260,
    name: "电影海报.png",
    image: IMG_MOVIE,
    // Even if marked as main elsewhere, a typed palette DNA wire must NOT hijack main subject or trigger dual-main conflict!
    role: "作为主图",
    analyzedColors: ["#0E1B4D", "#22347A", "#E11D74", "#F472B6", "#F8FAFC"],
    analyzedLock: "#E11D74",
    analyzedPaletteName: "深蓝 / 玫红",
  };
  const archLighting: CanvasNode = {
    id: 202,
    kind: "asset",
    x: 0,
    y: 300,
    width: 260,
    name: "建筑摄影.png",
    image: IMG_ARCH,
    role: "只作参考",
    decomposition: updateDnaTrait(
      buildLocalDecomposition({ name: "建筑摄影.png" }),
      "lighting",
      { summary: "侧逆光 / 霓虹", locked: true },
    ),
  };
  const genNode: CanvasNode = {
    id: 210,
    kind: "generate",
    x: 420,
    y: 100,
    width: 668,
    mode: "poster", // No brief & no note -> must still auto-resolve to visual mode!
  };
  const edges: CanvasEdge[] = [
    { from: 200, to: 210 },
    { from: 201, to: 210, dimension: "palette" },
    { from: 202, to: 210, dimension: "lighting" },
  ];

  const collected = collectExploreInputs(
    [productMain, moviePalette, archLighting, genNode],
    edges,
    genNode,
    new Set(),
  );
  assert.equal(collected.ok, true);
  if (!collected.ok) return;

  assert.equal(collected.data.isVisual, true, "no brief/note must resolve to visual mode (no fake poster text)");
  assert.equal(collected.data.img, IMG_PRODUCT, "primary subject must remain the untyped main product");
  assert.equal(
    collected.data.photos.some((p) => p.image === IMG_MOVIE),
    false,
    "palette-only DNA wire to generate must not attach full-color original photo",
  );
  assert.deepEqual(collected.data.baseColors, moviePalette.analyzedColors);
  assert.match(collected.data.instruction, /Palette DNA.*深蓝 \/ 玫红/);
  assert.match(collected.data.instruction, /\[LOCKED HARD CONSTRAINT\] Lighting DNA.*侧逆光 \/ 霓虹/);
});

test("Moodboard (style) 4-dimension Smart Analyze wires independently to GenerateNode without palette image leak", async () => {
  const { connection } = await import("../src/features/exploration/graph.ts");
  const { collectExploreInputs } = await import("../src/store/explorationPipeline.ts");

  const productMain: CanvasNode = {
    id: 300,
    kind: "asset",
    x: 0,
    y: 0,
    width: 260,
    name: "product.png",
    image: IMG_PRODUCT,
    role: "作为主图",
  };
  const moodDecomp = updateDnaTrait(
    mergeVlmDecomposition(
      buildLocalDecomposition({
        name: "moon-board",
        analyzedColors: ["#0E1028", "#2E2B6B", "#9A84F8", "#D9D4FF"],
        analyzedLock: "#9A84F8",
        analyzedPaletteName: "深空霓虹紫",
        analyzedLayouts: ["大图沉浸"],
        analyzedMoodTags: ["梦幻", "冷静"],
      }),
      {
        focalPoint: "居中对称满月",
        lighting: "冷调轮廓背光",
        material: "微颗粒星空质感",
        moodTags: ["梦幻", "冷静"],
      },
    ),
    "mood",
    { summary: "静谧 / 深空孤独感" },
  );
  const styleNode: CanvasNode = {
    id: 301,
    kind: "style",
    x: 0,
    y: 340,
    width: 300,
    name: "月球情绪板",
    images: [IMG_MOVIE],
    analyzedColors: ["#0E1028", "#2E2B6B", "#9A84F8", "#D9D4FF"],
    analyzedLock: "#9A84F8",
    analyzedPaletteName: "深空霓虹紫",
    tags: ["梦幻", "冷静"],
    decomposition: moodDecomp,
  };
  const genNode: CanvasNode = {
    id: 310,
    kind: "generate",
    x: 420,
    y: 120,
    width: 668,
    mode: "visual",
  };

  // Graph allows wiring multiple distinct dimensions from the same style node to one generate node
  const firstEdge: CanvasEdge = { from: 301, to: 310, dimension: "palette" };
  const secondCheck = connection(
    [productMain, styleNode, genNode],
    [{ from: 300, to: 310 }, firstEdge],
    301,
    310,
    "mood",
  );
  assert.equal("error" in secondCheck, false);
  assert.equal(secondCheck.replace, undefined);

  // Palette-only wire from style must NOT leak IMG_MOVIE into photos, while injecting OKLab colors + directive
  const paletteOnly = collectExploreInputs(
    [productMain, styleNode, genNode],
    [{ from: 300, to: 310 }, firstEdge],
    genNode,
    new Set(),
  );
  assert.equal(paletteOnly.ok, true);
  if (!paletteOnly.ok) return;
  assert.equal(
    paletteOnly.data.photos.some((p) => p.image === IMG_MOVIE),
    false,
    "style palette-only wire must not attach full-color moodboard photo",
  );
  assert.deepEqual(paletteOnly.data.baseColors, styleNode.analyzedColors);
  assert.match(paletteOnly.data.instruction, /Palette DNA.*深空霓虹紫/);

  // Adding mood + material wires injects user-edited mood and material directives
  const multiDim = collectExploreInputs(
    [productMain, styleNode, genNode],
    [
      { from: 300, to: 310 },
      { from: 301, to: 310, dimension: "material" },
      { from: 301, to: 310, dimension: "mood" },
    ],
    genNode,
    new Set(),
  );
  assert.equal(multiDim.ok, true);
  if (!multiDim.ok) return;
  assert.match(multiDim.data.instruction, /Material DNA.*微颗粒星空质感/);
  assert.match(multiDim.data.instruction, /Atmosphere & Mood DNA.*静谧 \/ 深空孤独感/);
});
