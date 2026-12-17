import "./source.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildBrandTechniqueFromDecomposition,
  buildDecompositionPromptDirectives,
  buildLocalDecomposition,
  mergeVlmDecomposition,
} from "../src/core/designDeconstruct.ts";
import { buildMixGenerationSpec, collectMixCandidates } from "../src/core/mixEngine.ts";
import { buildRecipeFile } from "../src/core/recipe.ts";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";

const SAMPLE_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("buildLocalDecomposition and mergeVlmDecomposition anchor OKLab colors and populate all 5 dimensions", () => {
  const local = buildLocalDecomposition({
    name: "vintage-poster.png",
    analyzedColors: ["#121420", "#2A355C", "#E06D3B", "#F2C6A0", "#FAF6F0"],
    analyzedLock: "#E06D3B",
    analyzedPaletteName: "暗调暖光",
    analyzedRatio: "3:4",
    analyzedLayouts: ["杂志分栏", "大图沉浸"],
    analyzedMoodTags: ["复古", "纸感", "高对比"],
  });

  assert.equal(local.source, "local");
  assert.deepEqual(local.palette.colors, ["#121420", "#2A355C", "#E06D3B", "#F2C6A0", "#FAF6F0"]);
  assert.equal(local.palette.lockColor, "#E06D3B");
  assert.equal(local.layout.skeleton, "杂志分栏");
  assert.equal(local.layout.ratio, "3:4");
  assert.match(local.typography.style, /衬线/);
  assert.match(local.texture.lighting, /高对比/);

  const merged = mergeVlmDecomposition(local, {
    paletteName: "琥珀胶片",
    layouts: ["票面分区"],
    moodTags: ["暖调", "胶片", "高级感"],
    focalPoint: "黄金分割偏左",
    whitespace: "高留白",
    layoutSummary: "3:4 票面分区，左图右文留白呼吸感强",
    subjectLabel: "琥珀色香水瓶",
    backgroundDesc: "米白磨砂石材台面",
    typographyStyle: "经典高对比衬线体",
    typographyHierarchy: "超大衬线主标 + 细体小注脚",
    lighting: "斜45度柔和自然窗光",
    material: "微磨砂玻璃与纸质颗粒",
  });

  assert.equal(merged.source, "vlm");
  // OKLab colors must remain anchored — never overwritten by VLM
  assert.deepEqual(merged.palette.colors, local.palette.colors);
  assert.equal(merged.palette.name, "琥珀胶片");
  assert.equal(merged.layout.skeleton, "票面分区");
  assert.equal(merged.layout.focalPoint, "黄金分割偏左");
  assert.equal(merged.subject.label, "琥珀色香水瓶");
  assert.equal(merged.typography.style, "经典高对比衬线体");
  assert.equal(merged.texture.lighting, "斜45度柔和自然窗光");
});

test("mixEngine injects active decomposition directives into prompt and inputSignature", () => {
  const decomp = mergeVlmDecomposition(
    buildLocalDecomposition({
      name: "editorial.png",
      analyzedColors: ["#111111", "#D9A441"],
      analyzedLock: "#D9A441",
      analyzedRatio: "3:4",
    }),
    {
      focalPoint: "居中主体",
      whitespace: "大片留白",
      lighting: "戏剧侧逆光",
      material: "细腻哑光纸感",
      typographyStyle: "杂志衬线体",
    },
  );

  const directives = buildDecompositionPromptDirectives(decomp, ["composition", "texture"], {
    isVisual: false,
  });
  assert.ok(directives.some((d) => d.includes("居中主体")));
  assert.ok(directives.some((d) => d.includes("戏剧侧逆光")));
  assert.ok(directives.some((d) => d.includes("杂志衬线体")));

  const nodes: CanvasNode[] = [
    {
      id: 1,
      kind: "asset",
      x: 0,
      y: 0,
      width: 260,
      name: "editorial.png",
      image: SAMPLE_PNG,
      role: "只作参考",
      dimensions: ["composition", "texture"],
      analyzedColors: ["#111111", "#D9A441"],
      analyzedLock: "#D9A441",
      decomposition: decomp,
    },
    { id: 2, kind: "mix", x: 400, y: 0, width: 360 },
  ];
  const edges: CanvasEdge[] = [{ from: 1, to: 2 }];
  const candidates = collectMixCandidates(nodes, edges, 2);
  const spec = buildMixGenerationSpec(candidates);
  assert.match(spec.prompt, /戏剧侧逆光/);
  assert.match(spec.prompt, /居中主体/);

  const tech = buildBrandTechniqueFromDecomposition(nodes[0]!, decomp);
  assert.equal(tech.badge, "设计解构");
  assert.ok(tech.styleDnaSummary?.includes("戏剧侧逆光"));
});

test("applyDeconstructIntent builds WYSIWYG graphs for all 4 flagship intents and recipes stay sanitized", async () => {
  const { useCanvasStore } = await import("../src/store/canvasStore.ts");
  const makeInitialAsset = (): CanvasNode => ({
    id: 10,
    kind: "asset",
    x: 100,
    y: 100,
    width: 280,
    name: "poster-ref.png",
    image: SAMPLE_PNG,
    role: "只作参考",
    analyzedColors: ["#181A24", "#3E4A78", "#E67E45", "#F5D7B7", "#FFF9F2"],
    analyzedLock: "#E67E45",
    analyzedPaletteName: "暖阳深蓝",
    analyzedRatio: "3:4",
    analyzedLayouts: ["票面分区"],
    analyzedMoodTags: ["高对比", "温暖", "纸感"],
  });

  // 1. borrow_layout
  useCanvasStore.setState({ nodes: [makeInitialAsset()], edges: [], techniques: [], selectedIds: [10] });
  await useCanvasStore.getState().applyDeconstructIntent(10, "borrow_layout");
  {
    const { nodes, edges } = useCanvasStore.getState();
    const asset = nodes.find((n) => n.id === 10)!;
    const gen = nodes.find((n) => n.kind === "generate")!;
    assert.ok(gen, "should spawn generate node");
    assert.equal(gen.mode, "poster");
    assert.deepEqual(asset.dimensions, ["composition"]);
    assert.ok(edges.some((e) => e.from === 10 && e.to === gen.id));
    assert.ok(asset.decomposition, "should attach decomposition to asset");

    // Recipe export must not leak private image or decomposition cutout
    const sanitized = buildRecipeFile("test-recipe", nodes, edges);
    assert.equal(JSON.stringify(sanitized).includes("data:image/png"), false);
    assert.equal(JSON.stringify(sanitized).includes("decomposition"), false);
  }

  // 2. swap_subject
  useCanvasStore.setState({ nodes: [makeInitialAsset()], edges: [], techniques: [], selectedIds: [10] });
  await useCanvasStore.getState().applyDeconstructIntent(10, "swap_subject");
  {
    const { nodes, edges } = useCanvasStore.getState();
    const productNode = nodes.find((n) => n.kind === "asset" && n.id !== 10)!;
    const mixNode = nodes.find((n) => n.kind === "mix")!;
    assert.ok(productNode, "should spawn empty product asset node");
    assert.equal(productNode.role, "作为主图");
    assert.ok(mixNode, "should spawn mix node");
    assert.ok(edges.some((e) => e.from === 10 && e.to === mixNode.id));
    assert.ok(edges.some((e) => e.from === productNode.id && e.to === mixNode.id));
  }

  // 3. keep_lighting_swap_bg
  useCanvasStore.setState({ nodes: [makeInitialAsset()], edges: [], techniques: [], selectedIds: [10] });
  await useCanvasStore.getState().applyDeconstructIntent(10, "keep_lighting_swap_bg");
  {
    const { nodes, edges } = useCanvasStore.getState();
    const asset = nodes.find((n) => n.id === 10)!;
    const mixNode = nodes.find((n) => n.kind === "mix")!;
    assert.equal(asset.role, "作为主图");
    assert.ok(mixNode);
    assert.ok(edges.some((e) => e.from === 10 && e.to === mixNode.id));
    assert.match(mixNode.note || "", /光影|背景/);
  }

  // 4. apply_to_brand
  useCanvasStore.setState({ nodes: [makeInitialAsset()], edges: [], techniques: [], selectedIds: [10] });
  await useCanvasStore.getState().applyDeconstructIntent(10, "apply_to_brand");
  {
    const { nodes, edges, techniques } = useCanvasStore.getState();
    assert.equal(techniques.length, 1);
    assert.equal(techniques[0]!.badge, "设计解构");
    const pal = nodes.find((n) => n.kind === "palette")!;
    const gen = nodes.find((n) => n.kind === "generate")!;
    assert.ok(pal && gen);
    assert.ok(edges.some((e) => e.from === 10 && e.to === pal.id));
    assert.ok(edges.some((e) => e.from === pal.id && e.to === gen.id));
    assert.ok(edges.some((e) => e.from === 10 && e.to === gen.id));
  }
});
