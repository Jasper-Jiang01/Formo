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

test("Local analysis keeps measured features and VLM adds semantics without changing OKLab colors", () => {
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
  assert.equal(local.typography.style, "");
  assert.equal(local.texture.material, "");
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

test("mixEngine separates product_swap from visual_remix: protects blank bottle & original amber color during swap, keeps recolor override for visual remix", () => {
  const sceneRefNode: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 260,
    name: "大理石参考场景",
    role: "只作参考",
    dimensions: ["composition", "texture", "mood"],
    image: "data:image/png;base64,SCENE_REF_IMAGE",
    analyzedColors: ["#E5E8EC", "#B8C4D4", "#4A6FA5", "#243447", "#111827"],
    analyzedLock: "#4A6FA5",
  };
  const userProductNode: CanvasNode = {
    id: 2,
    kind: "asset",
    x: 0,
    y: 360,
    width: 260,
    name: "我的琥珀无标精华瓶",
    role: "作为主图",
    image: "data:image/png;base64,USER_AMBER_SERUM_BOTTLE",
    analyzedColors: ["#3A2112", "#8C5A3C", "#C98B56", "#E6D5C3", "#F8F3EC"],
    analyzedLock: "#8C5A3C",
  };
  const mixNode: CanvasNode = {
    id: 3,
    kind: "mix",
    x: 420,
    y: 120,
    width: 360,
    note: "保留参考图的构图骨架，将主体替换为用户上传的新产品主体",
  };
  const edges = [
    { from: 1, to: 3 },
    { from: 2, to: 3 },
  ];

  // 1. Product swap strategy: strictly protect product pixels, blank unbranded surface, and original amber color
  const swapCandidates = collectMixCandidates([sceneRefNode, userProductNode, mixNode], edges, 3);
  const swapSpec = buildMixGenerationSpec(swapCandidates, undefined, mixNode.note);

  assert.equal(swapSpec.strategy, "product_swap");
  assert.equal(swapSpec.sourceImage, "data:image/png;base64,USER_AMBER_SERUM_BOTTLE");
  assert.ok(
    swapSpec.styleImages.some(
      (ref) => ref.image === "data:image/png;base64,SCENE_REF_IMAGE" && ref.scope === "场景构图与布光参考",
    ),
    "scene reference should be passed as Image 2 for environment & lighting",
  );
  assert.match(swapSpec.prompt, /STRICT PRODUCT PRESERVATION/);
  assert.match(swapSpec.prompt, /100% BLANK and UNBRANDED/);
  assert.match(swapSpec.prompt, /NEVER invent, paint, or hallucinate any fictional brand label/);
  assert.match(swapSpec.prompt, /contact shadows/);
  assert.equal(
    swapSpec.prompt.includes("HARD COLOR-GRADING OVERRIDE"),
    false,
    "product_swap must NEVER emit HARD COLOR-GRADING OVERRIDE",
  );
  assert.equal(
    swapSpec.prompt.includes("eliminating all original conflicting warm/orange/amber/brown"),
    false,
    "product_swap must NEVER tell the model to eliminate original amber/brown product tones",
  );

  // 2. Visual remix strategy: explicit palette transfer without product-swap intent still allows full recolor
  const paletteNode: CanvasNode = {
    id: 4,
    kind: "palette",
    x: 0,
    y: 0,
    width: 240,
    name: "冰川蓝紫",
    colors: ["#0D1326", "#1F2E5C", "#6247EF", "#9EB4FF", "#F2F5FF"],
    lockColor: "#6247EF",
  };
  const remixMixNode: CanvasNode = {
    id: 5,
    kind: "mix",
    x: 420,
    y: 120,
    width: 360,
    note: "冰川蓝紫材质重绘",
  };
  const remixCandidates = collectMixCandidates(
    [userProductNode, paletteNode, remixMixNode],
    [
      { from: 2, to: 5 },
      { from: 4, to: 5 },
    ],
    5,
  );
  const remixSpec = buildMixGenerationSpec(remixCandidates, undefined, remixMixNode.note);
  assert.equal(remixSpec.strategy, "visual_remix");
  assert.match(remixSpec.prompt, /HARD COLOR-GRADING OVERRIDE/);
});

test("standalone dna node: extractDnaFromAsset creates independent reusable 6-dim DNA node and supports typed wire transplant to mix", async () => {
  const { useCanvasStore } = await import("../src/store/canvasStore.ts");
  const asset: CanvasNode = {
    id: 10,
    kind: "asset",
    x: 80,
    y: 100,
    width: 280,
    name: "194f818f1751a5abc5f3aa18524d9999.png",
    image: "data:image/png;base64,REF_IMG",
    analyzedColors: ["#79C9FA", "#FFD23F", "#F2EFE9", "#2D6CDF", "#D94E34"],
    analyzedLock: "#2D6CDF",
    analyzedPaletteName: "蓝橙亮彩撞色",
    analyzedLayouts: ["大图沉浸"],
    analyzedMoodTags: ["活力", "明亮"],
  };
  useCanvasStore.setState({ nodes: [asset], edges: [], techniques: [], selectedIds: [10] });
  useCanvasStore.getState().extractDnaFromAsset(10);

  const { nodes, edges } = useCanvasStore.getState();
  const dnaNode = nodes.find((n) => n.kind === "dna");
  assert.ok(dnaNode, "should spawn standalone dna node");
  assert.equal(dnaNode.name, "蓝橙亮彩撞色", "hash filename should fall back to friendly palette name");
  assert.equal(dnaNode.image, undefined, "standalone dna node should not duplicate private image bytes");
  assert.ok(dnaNode.decomposition, "dna node should carry 6-dim decomposition");
  assert.ok(edges.some((e) => e.from === 10 && e.to === dnaNode.id));

  // Mutate a single trait on the standalone dna node
  useCanvasStore.getState().updateAssetDnaTrait(dnaNode.id, "lighting", {
    summary: "明亮全域柔光",
    locked: true,
  });
  const updatedDna = useCanvasStore.getState().nodes.find((n) => n.id === dnaNode.id)!;
  assert.equal(updatedDna.decomposition?.dnaTraits?.lighting?.summary, "明亮全域柔光");
  assert.equal(updatedDna.decomposition?.dnaTraits?.lighting?.locked, true);

  // An edited source palette also replaces cached analysis, preserving local card edits.
  useCanvasStore.getState().updateAssetDnaTrait(10, "material", { summary: "磨砂" });
  useCanvasStore.getState().updateAssetPalette(10, ["#111111", "#eeeeee"], "#eeeeee");
  const refreshed = useCanvasStore.getState().nodes.find((n) => n.id === dnaNode.id)!;
  assert.deepEqual(refreshed.decomposition?.palette.colors, ["#111111", "#eeeeee"]);
  assert.equal(refreshed.decomposition?.palette.lockColor, "#eeeeee");
  assert.equal(refreshed.decomposition?.dnaTraits?.lighting?.locked, true);
  assert.equal(refreshed.decomposition?.dnaTraits?.material?.summary, "磨砂");

  // Even after original asset is deleted, standalone dna node can transplant lighting gene to a mix node
  const targetProduct: CanvasNode = {
    id: 20,
    kind: "asset",
    x: 0,
    y: 420,
    width: 260,
    name: "目标产品",
    role: "作为主图",
    image: "data:image/png;base64,TARGET_PRODUCT",
  };
  const mixNode: CanvasNode = {
    id: 21,
    kind: "mix",
    x: 520,
    y: 220,
    width: 360,
  };
  const mixEdges = [
    { from: 20, to: 21 },
    { from: updatedDna.id, to: 21, dimension: "lighting" as const },
  ];
  const candidates = collectMixCandidates([updatedDna, targetProduct, mixNode], mixEdges, 21);
  assert.ok(
    candidates.some((c) => c.kind === "dna" && c.edgeDimension === "lighting"),
    "collectMixCandidates should collect standalone dna node with typed edgeDimension",
  );
  const spec = buildMixGenerationSpec(candidates);
  assert.match(spec.prompt, /明亮全域柔光/);
});
