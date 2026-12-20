import { test } from "node:test";
import assert from "node:assert/strict";
import "./source.mjs";
import {
  connection,
  downstream,
  inputLimit,
  inputs,
  type Kind,
} from "../src/features/exploration/graph.ts";
import { compatibleDownstream } from "../src/core/graph.ts";
import { buildGeneRecipe } from "../src/core/references.ts";
import { compileDesignIR } from "../src/core/designIr.ts";
import {
  buildMixGenerationSpec,
  collectMixCandidates,
  syncMixNodes,
} from "../src/core/mixEngine.ts";
import { canFollowEdit, syncEditInputs } from "../src/core/editInputs.ts";
import type { ArtworkSpec, CanvasEdge, CanvasNode, DirectionItem } from "../src/core/types.ts";

const { collectUpstreamNodes, inputConflict, sourceImage } = await import(
  "../src/store/graphHelpers.ts"
);
const { collectExploreInputs, styleTransferJob } = await import(
  "../src/store/explorationPipeline.ts"
);
const { useCanvasStore } = await import("../src/store/canvasStore.ts");

const ALL_KINDS = Object.keys(inputs) as Kind[];

function makeArtwork(overrides: Partial<ArtworkSpec> = {}): ArtworkSpec {
  return {
    mode: "poster",
    layout: "hero",
    ratio: "3:4",
    bg: "#12162E",
    fg: "#F5F7FF",
    accent: "#6247EF",
    colors: ["#12162E", "#24306B", "#6247EF", "#EEF0FF"],
    title: "默认标题",
    sub: "默认副标题",
    badge: "NO.01",
    cta: "立即查看",
    ...overrides,
  };
}

function makeDirection(
  id: string,
  label: string,
  concept: string,
  artworkOverrides: Partial<ArtworkSpec> = {},
): DirectionItem {
  return {
    id,
    label,
    concept,
    rationale: `${concept} 方案`,
    version: 1,
    artwork: makeArtwork(artworkOverrides),
  };
}

function makeNode(id: number, kind: Kind, overrides: Partial<CanvasNode> = {}): CanvasNode {
  return {
    id,
    kind,
    x: id * 120,
    y: 100,
    width: 300,
    ...overrides,
  };
}

// ============================================================================
// 1. Connection Matrix & Topology Rules
// ============================================================================

test("Node connection matrix enforces exact allowed/forbidden edges and compatibleDownstream", () => {
  for (const fromKind of ALL_KINDS) {
    for (const toKind of ALL_KINDS) {
      const nodes = [
        { id: 1, kind: fromKind },
        { id: 2, kind: toKind },
      ];
      const res = connection(nodes, [], 1, 2);
      const shouldAllow = inputs[toKind].includes(fromKind);
      if (shouldAllow) {
        assert.equal(
          res.error,
          undefined,
          `Expected ${fromKind} -> ${toKind} to be allowed, got error: ${res.error}`,
        );
        assert.equal(res.replace, undefined);
      } else {
        assert.ok(
          res.error,
          `Expected ${fromKind} -> ${toKind} to be rejected, but it succeeded`,
        );
      }
      // Self-loop must always fail
      const selfRes = connection([{ id: 1, kind: fromKind }], [], 1, 1);
      assert.ok(selfRes.error, `Self-loop ${fromKind} -> ${fromKind} must be rejected`);
    }
  }

  for (const from of ALL_KINDS) {
    const expected = ALL_KINDS.filter((to) => to !== "layout" && to !== "export" && inputs[to].includes(from));
    assert.deepEqual(compatibleDownstream(from).sort(), expected.sort(), from);
  }
  assert.deepEqual(compatibleDownstream("brief"), ["generate"]);
  assert.deepEqual(compatibleDownstream("style").sort(), ["dna", "generate", "mix", "palette"]);
  assert.ok(compatibleDownstream("mix").includes("generate"));
  assert.ok(compatibleDownstream("material").includes("mockup"));
  assert.ok(compatibleDownstream("generate").includes("dna"));
});

test("multiplicity limits and replacement rules across heterogeneous inputs", () => {
  // 1) style: one media input, no indirect brief
  const styleNodes = [
    { id: 1, kind: "asset" as const },
    { id: 2, kind: "asset" as const },
    { id: 3, kind: "edit" as const },
    { id: 4, kind: "edit" as const },
    { id: 5, kind: "asset" as const },
    { id: 6, kind: "brief" as const },
    { id: 7, kind: "brief" as const },
    { id: 10, kind: "style" as const },
  ];
  const styleEdges: CanvasEdge[] = [{ from: 1, to: 10 }];
  assert.equal(inputLimit("asset", "style"), 1);
  assert.equal(inputLimit("edit", "style"), 1);
  assert.equal(inputLimit("brief", "style"), 1);
  // 2nd media (asset) replaces the single moodboard image
  assert.deepEqual(connection(styleNodes, styleEdges, 5, 10).replace, { from: 1, to: 10 });
  assert.match(connection(styleNodes, styleEdges, 6, 10).error!, /分别连接/);

  // 2) mix: 4-slot total cap across heterogeneous kinds
  const mixNodes = [
    { id: 1, kind: "generate" as const },
    { id: 2, kind: "palette" as const },
    { id: 3, kind: "asset" as const },
    { id: 4, kind: "style" as const },
    { id: 5, kind: "edit" as const },
    { id: 20, kind: "mix" as const },
  ];
  const mixEdges: CanvasEdge[] = [
    { from: 1, to: 20 },
    { from: 2, to: 20 },
    { from: 3, to: 20 },
    { from: 4, to: 20 },
  ];
  assert.equal(inputLimit("edit", "mix"), 4);
  assert.equal(connection(mixNodes, mixEdges, 5, 20).error, "混搭最多连接 4 个上游来源");

  // 3) generate: unlimited assets, 1 per other kind (coexist across kinds, replace within same kind)
  const genNodes = [
    { id: 1, kind: "asset" as const },
    { id: 2, kind: "asset" as const },
    { id: 3, kind: "asset" as const },
    { id: 4, kind: "brief" as const },
    { id: 5, kind: "palette" as const },
    { id: 6, kind: "style" as const },
    { id: 7, kind: "layout" as const },
    { id: 8, kind: "edit" as const },
    { id: 9, kind: "palette" as const },
    { id: 30, kind: "generate" as const },
  ];
  const genEdges: CanvasEdge[] = [
    { from: 1, to: 30 },
    { from: 2, to: 30 },
    { from: 4, to: 30 },
    { from: 5, to: 30 },
    { from: 6, to: 30 },
    { from: 7, to: 30 },
  ];
  assert.deepEqual(connection(genNodes, genEdges, 3, 30), { replace: undefined });
  assert.deepEqual(connection(genNodes, genEdges, 8, 30), { replace: undefined });
  assert.deepEqual(connection(genNodes, genEdges, 9, 30).replace, { from: 5, to: 30 });

  // 4) edit: singleBase across asset/generate/mix
  const editNodes = [
    { id: 1, kind: "asset" as const },
    { id: 2, kind: "generate" as const },
    { id: 3, kind: "mix" as const },
    { id: 40, kind: "edit" as const },
  ];
  assert.deepEqual(
    connection(editNodes, [{ from: 1, to: 40 }], 2, 40).replace,
    { from: 1, to: 40 },
  );
  assert.deepEqual(
    connection(editNodes, [{ from: 2, to: 40 }], 3, 40).replace,
    { from: 2, to: 40 },
  );
});

test("multi-hop cycle detection rejects indirect loops while allowing valid chains", () => {
  const nodes = [
    { id: 1, kind: "generate" as const },
    { id: 2, kind: "edit" as const },
    { id: 3, kind: "mix" as const },
    { id: 4, kind: "edit" as const },
    { id: 5, kind: "style" as const },
    { id: 6, kind: "generate" as const },
  ];
  const edges: CanvasEdge[] = [
    { from: 1, to: 2 }, // generate(1) -> edit(2)
    { from: 1, to: 3 }, // generate(1) -> mix(3)
    { from: 3, to: 4 }, // mix(3) -> edit(4)
    { from: 2, to: 5 }, // edit(2) -> style(5)
  ];

  // Cycles back to generate(1) MUST be rejected
  assert.equal(connection(nodes, edges, 2, 1).error, "无法接回上游");
  assert.equal(connection(nodes, edges, 4, 1).error, "无法接回上游");
  assert.equal(connection(nodes, edges, 5, 1).error, "无法接回上游");

  // Forwarding to a NEW generate(6) MUST be allowed
  assert.deepEqual(connection(nodes, edges, 2, 6), { replace: undefined });
  assert.deepEqual(connection(nodes, edges, 4, 6), { replace: undefined });
  assert.deepEqual(connection(nodes, edges, 5, 6), { replace: undefined });

  // Verify downstream traversal covers all reachable descendants
  assert.deepEqual([...downstream(edges, 1)].sort((a, b) => a - b), [2, 3, 4, 5]);
});

// ============================================================================
// 2. Upstream Collection, WYSIWYG Isolation, Moodboard Expansion & Conflicts
// ============================================================================

test("collectUpstreamNodes enforces WYSIWYG isolation, disabled skipping, moodboard expansion & deduplication", () => {
  const nodes: CanvasNode[] = [
    makeNode(1, "brief", { title: "连入需求", text: "海报需求" }),
    makeNode(2, "brief", { title: "未连入需求", text: "绝不能被偷取" }),
    makeNode(3, "asset", { name: "组内图A", image: "data:image/png;base64,AAA", groupId: 10 }),
    makeNode(4, "asset", { name: "组内禁用图B", image: "data:image/png;base64,BBB", groupId: 10, disabled: true }),
    makeNode(5, "asset", { name: "边连情绪板图C", image: "data:image/png;base64,CCC" }),
    makeNode(6, "brief", { title: "情绪板间接需求", text: "不应穿透到探索" }),
    makeNode(7, "asset", { name: "色板取样图", image: "data:image/png;base64,PAL" }),
    makeNode(8, "palette", { name: "品牌色板", colors: ["#111111", "#222222", "#FF3366"] }),
    makeNode(9, "asset", { name: "上游探索主图", image: "data:image/png;base64,OLD" }),
    makeNode(10, "style", { name: "情绪板", tags: ["胶片", "暖光"] }),
    makeNode(11, "generate", { directions: [makeDirection("d1", "A", "初稿", { image: "data:image/png;base64,GEN1" })] }),
    makeNode(12, "edit", { artwork: makeArtwork({ image: "data:image/png;base64,EDIT1" }) }),
    makeNode(13, "style", { name: "禁用情绪板", disabled: true, tags: ["禁用"] }),
    makeNode(14, "asset", { name: "禁用情绪板成员", image: "data:image/png;base64,DIS", groupId: 13 }),
    makeNode(20, "generate", { note: "主探索" }),
  ];

  const edges: CanvasEdge[] = [
    { from: 1, to: 20 },  // direct brief
    { from: 3, to: 20 },  // diamond: asset(3) ALSO in style(10)
    { from: 5, to: 10 },  // asset(5) -> style(10)
    { from: 6, to: 10 },  // brief(6) -> style(10) (must NOT leak to 20)
    { from: 10, to: 20 }, // style(10) -> generate(20)
    { from: 7, to: 8 },   // asset(7) -> palette(8) (must NOT leak to 20)
    { from: 8, to: 20 },  // palette(8) -> generate(20)
    { from: 9, to: 11 },  // asset(9) -> generate(11)
    { from: 11, to: 12 }, // generate(11) -> edit(12)
    { from: 12, to: 20 }, // edit(12) -> generate(20) (generate(11) must NOT leak to 20)
    { from: 13, to: 20 }, // disabled style(13) -> generate(20) (must NOT expand 14)
  ];

  const upstream = collectUpstreamNodes(nodes, edges, 20);
  const ids = upstream.map((n) => n.id);

  // Expected included: 1 (brief), 3 (asset, once!), 10 (style), 5 (wired asset in style), 8 (palette), 12 (edit)
  assert.deepEqual([...ids].sort((a, b) => a - b), [1, 3, 5, 8, 10, 12]);
  // Verify diamond asset(3) is NOT duplicated
  assert.equal(ids.filter((id) => id === 3).length, 1);
  // Verify isolated/indirect/disabled nodes are NOT included
  for (const forbidden of [2, 4, 6, 7, 9, 11, 13, 14]) {
    assert.equal(ids.includes(forbidden), false, `Node ${forbidden} should NOT leak into upstream`);
  }
});

test("inputConflict distinguishes a moodboard reference from a directly connected draft", () => {
  // 1) edit + asset(作为主图) => conflict
  const editNode = makeNode(1, "edit", { artwork: makeArtwork({ image: "data:image/png;base64,E1" }) });
  const mainAsset = makeNode(2, "asset", { role: "作为主图", image: "data:image/png;base64,A1" });
  const refAsset = makeNode(3, "asset", { role: "只作参考", image: "data:image/png;base64,A2" });
  assert.ok(inputConflict([editNode, mainAsset]));
  assert.equal(inputConflict([editNode, refAsset]), undefined);

  // 2) A grouped draft is a reference via the board, but remains a draft on its explicit wire.
  const style = makeNode(10, "style", { name: "板" });
  const origAsset = makeNode(4, "asset", { role: "已有原稿", image: "data:image/png;base64,O1", groupId: 10 });
  const gen = makeNode(20, "generate");
  const upstream = collectUpstreamNodes(
    [editNode, style, origAsset, gen],
    [
      { from: 1, to: 20 },
      { from: 10, to: 20 },
    ],
    20,
  );
  assert.equal(inputConflict(upstream), undefined);
  assert.equal(upstream.find((n) => n.id === 4)?.role, "只作参考");
  assert.equal(origAsset.role, "已有原稿");
  const direct = collectUpstreamNodes([editNode, style, origAsset, gen], [
    { from: 10, to: 20 }, { from: 1, to: 20 }, { from: 4, to: 20 },
  ], 20);
  assert.ok(inputConflict(direct));
  assert.equal(direct.filter((n) => n.id === 4).length, 1);

  // 3) empty upstream generate -> generate => conflict; populated generate -> generate => allowed
  const oldGen = makeNode(5, "generate");
  assert.ok(inputConflict([oldGen]));
  const populatedGen = makeNode(6, "generate", {
    directions: [
      makeDirection("dir-a", "A", "方向A", { image: "data:image/png;base64,GA" }),
      makeDirection("dir-b", "B", "方向B", { image: "data:image/png;base64,GB" }),
    ],
  });
  assert.equal(inputConflict([populatedGen]), undefined);
  assert.equal(inputConflict([populatedGen, refAsset]), undefined);
  assert.ok(inputConflict([populatedGen, mainAsset]));
  assert.equal(sourceImage([populatedGen]), "data:image/png;base64,GA");
  assert.equal(sourceImage([populatedGen], "B"), "data:image/png;base64,GB");
});

// ============================================================================
// 3. Exploration Input & Design IR Structures for Diverse Combinations
// ============================================================================

test("full fan-in (brief + main asset + ref asset + logo + palette + style + layout -> generate) builds expected ExploreInputs & DesignIR", () => {
  const nodes: CanvasNode[] = [
    makeNode(1, "brief", {
      title: "夏日音乐节",
      text: "海边落日电子音乐节海报",
      lockedFacts: { title: "夏日音乐节", badge: "VOL.08", cta: "立即购票" },
    }),
    makeNode(2, "asset", {
      name: "香水主图.png",
      role: "作为主图",
      image: "data:image/png;base64,MAIN",
      dimensions: [],
    }),
    makeNode(3, "asset", {
      name: "胶片参考.png",
      role: "只作参考",
      image: "data:image/png;base64,REF1",
      dimensions: ["palette", "texture", "mood"],
      analyzedColors: ["#AA1111", "#BB2222", "#CC3333"],
      analyzedLock: "#CC3333",
      analyzedPaletteName: "参考红",
      analyzedMoodTags: ["胶片颗粒"],
    }),
    makeNode(4, "asset", {
      name: "品牌Logo.png",
      role: "Logo",
      image: "data:image/png;base64,LOGO",
      dimensions: ["palette"],
      analyzedColors: ["#000000"],
    }),
    makeNode(5, "palette", {
      name: "海风青蓝",
      colors: ["#0A2540", "#1E4E79", "#00D4FF", "#E6F7FF"],
      lockColor: "#00D4FF",
    }),
    makeNode(6, "style", {
      name: "夏日情绪板",
      tags: ["清透", "高饱和"],
      strength: "强风格",
    }),
    makeNode(7, "layout", {
      ratio: "4:5",
      layouts: ["票面分区"],
    }),
    makeNode(10, "generate", {
      mode: "poster",
      directionCount: 3,
    }),
  ];
  const edges: CanvasEdge[] = [
    { from: 1, to: 10 },
    { from: 2, to: 10 },
    { from: 3, to: 10 },
    { from: 4, to: 10 },
    { from: 5, to: 10 },
    { from: 6, to: 10 },
    { from: 7, to: 10 },
  ];

  const collected = collectExploreInputs(nodes, edges, nodes[7]!, new Set());
  assert.equal(collected.ok, true);
  if (!collected.ok) return;
  const { data } = collected;

  // Poster mode preserves lockedFacts & brief copy
  assert.equal(data.resolvedMode, "poster");
  assert.equal(data.isVisual, false);
  assert.equal(data.title, "夏日音乐节");
  assert.equal(data.badgeDefault, "VOL.08");
  assert.equal(data.ctaDefault, "立即购票");

  // Main image selected properly; Logo excluded from referencePlan
  assert.equal(data.img, "data:image/png;base64,MAIN");
  assert.equal(data.planRefs.some((r) => r.image === "data:image/png;base64,LOGO"), false);

  // Palette node wins over reference asset colors
  assert.deepEqual(data.baseColors, ["#0A2540", "#1E4E79", "#00D4FF", "#E6F7FF"]);
  assert.equal(data.accent, "#00D4FF");

  // Layout ratio inherited when gen.ratio is unset
  assert.equal(data.ratio, "4:5");
  assert.deepEqual(data.layoutSequence, ["ticket"]);

  // Mood tags merged from style + reference asset
  assert.ok(data.uniqueMoodTags.includes("清透"));
  assert.ok(data.uniqueMoodTags.includes("胶片颗粒"));

  // DesignIR arbitrates palette node over asset auto-extracted colors
  const ir = compileDesignIR(data.upstream, { isVisual: false, brief: data.brief });
  assert.equal(ir.palette?.sourceKind, "palette");
  assert.equal(ir.palette?.explicitOverride, true);
  assert.equal(ir.overrides.length, 1);
  assert.equal(ir.overrides[0]?.dimension, "palette");
  assert.equal(ir.copy.forbidText, false);

  // Gene recipe attributes subject/palette/texture/mood without Logo
  const recipe = buildGeneRecipe(data.upstream);
  assert.equal(recipe.find((s) => s.dim === "subject")?.sourceNodeId, 2);
  assert.equal(recipe.find((s) => s.dim === "palette")?.sourceKind, "palette");
  assert.equal(recipe.find((s) => s.dim === "texture")?.sourceNodeId, 3);
  assert.equal(recipe.some((s) => s.sourceNodeId === 4), false);

  // styleTransferJob carries non-main styleRef, explicit DesignIR palette override & merged moodTags
  const job = styleTransferJob({
    photos: data.photos,
    img: data.img,
    instruction: data.instruction || "保持主体并应用配色",
    scope: data.scope,
    brief: data.brief,
    gen: nodes[7]!,
    pal: data.pal,
    style: data.style,
    moodTags: data.uniqueMoodTags,
    multiImageSupported: true,
  });
  assert.equal(job.designIr.palette?.explicitOverride, true);
  assert.ok(job.styleRefs.some((r) => r.image === "data:image/png;base64,REF1"));
  assert.equal(job.styleRefs.some((r) => r.image === "data:image/png;base64,MAIN"), false);
  assert.deepEqual(job.styleContext.paletteColors, ["#0A2540", "#1E4E79", "#00D4FF", "#E6F7FF"]);
});

test("visual mode strictly isolates copy and lockedFacts even when brief is connected", () => {
  const brief = makeNode(1, "brief", {
    title: "不应出现的标题",
    text: "优化这个图标的材质质感",
    lockedFacts: { title: "不应出现的标题", cta: "不应出现的按钮" },
  });
  const asset = makeNode(2, "asset", {
    role: "作为主图",
    image: "data:image/png;base64,ICON",
  });
  const gen = makeNode(3, "generate", { mode: "visual" });

  const collected = collectExploreInputs(
    [brief, asset, gen],
    [
      { from: 1, to: 3 },
      { from: 2, to: 3 },
    ],
    gen,
    new Set(),
  );
  assert.equal(collected.ok, true);
  if (!collected.ok) return;
  assert.equal(collected.data.isVisual, true);
  assert.equal(collected.data.title, "");
  assert.equal(collected.data.sub, "");
  assert.equal(collected.data.locked, undefined);

  const ir = compileDesignIR(collected.data.upstream, { isVisual: true, brief });
  assert.equal(ir.copy.forbidText, true);
  assert.equal(ir.copy.lockedFacts, undefined);
});

test("multi-hop chain generate(1) -> mix(2) -> edit(3) -> generate(4) propagates artwork cleanly without leaking upstream generate(1)", () => {
  const gen1 = makeNode(1, "generate", {
    status: "ready",
    directions: [
      makeDirection("d1", "A", "冷调科技", {
        mode: "visual",
        image: "data:image/png;base64,GEN1_A",
        title: "",
        sub: "",
        badge: "",
        cta: "",
      }),
      makeDirection("d2", "B", "暖调胶片", {
        mode: "visual",
        image: "data:image/png;base64,GEN1_B",
        title: "",
        sub: "",
        badge: "",
        cta: "",
      }),
    ],
  });
  const pal = makeNode(2, "palette", {
    name: "薄荷冰蓝",
    colors: ["#0B1F2A", "#16425B", "#2EC4B6", "#E0FBFC"],
    lockColor: "#2EC4B6",
  });
  const mix = makeNode(3, "mix");
  const edit = makeNode(4, "edit");
  const gen4 = makeNode(5, "generate", { mode: "visual", note: "继续强化玻璃质感" });

  const edges: CanvasEdge[] = [
    { from: 1, to: 3 },
    { from: 2, to: 3 },
    { from: 3, to: 4 },
    { from: 4, to: 5 },
  ];

  // Run store's exact sync pipeline: syncMixNodes -> syncEditInputs
  const synced = syncEditInputs(syncMixNodes([gen1, pal, mix, edit, gen4], edges), edges);
  const syncedMix = synced.find((n) => n.id === 3)!;
  const syncedEdit = synced.find((n) => n.id === 4)!;

  assert.equal(syncedMix.status, "ready");
  assert.equal(syncedMix.artwork?.image, "data:image/png;base64,GEN1_B");
  assert.equal(syncedMix.artwork?.accent, "#2EC4B6");

  assert.equal(syncedEdit.status, "ready");
  assert.equal(syncedEdit.artwork?.image, "data:image/png;base64,GEN1_B");
  assert.equal(syncedEdit.reason, "跟随混搭稿 #3");

  // Downstream generate(5) receives edit(4) as main image and does NOT see gen1 or mix(3)
  const collected = collectExploreInputs(synced, edges, gen4, new Set());
  assert.equal(collected.ok, true);
  if (!collected.ok) return;
  assert.deepEqual(collected.data.upstream.map((n) => n.id), [4]);
  assert.equal(collected.data.img, "data:image/png;base64,GEN1_B");
  assert.equal(sourceImage(collected.data.upstream), "data:image/png;base64,GEN1_B");
});

// ============================================================================
// 4. Mix & Edit Node Combinations
// ============================================================================

test("mix node with container moodboard (groupId members) + asset produces expected candidates & styleImages", () => {
  const mainAsset = makeNode(1, "asset", {
    name: "主图.png",
    image: "data:image/png;base64,MAIN_IMG",
    analyzedColors: ["#222222", "#555555", "#FF8800"],
  });
  const member1 = makeNode(2, "asset", {
    name: "风格图1.png",
    image: "data:image/png;base64,STYLE_1",
    groupId: 10,
    analyzedMoodTags: ["赛博霓虹"],
  });
  const member2 = makeNode(3, "asset", {
    name: "风格图2.png",
    image: "data:image/png;base64,STYLE_2",
    groupId: 10,
  });
  // Container moodboard created via createMoodboardFromAssets has no embedded `images` array
  const styleBoard = makeNode(10, "style", {
    name: "霓虹情绪板",
    tags: [],
  });
  const mix = makeNode(20, "mix");
  const edges: CanvasEdge[] = [
    { from: 1, to: 20 },
    { from: 10, to: 20 },
  ];

  const candidates = collectMixCandidates([mainAsset, member1, member2, styleBoard, mix], edges, 20);
  const styleCandidate = candidates.find((c) => c.kind === "style");
  assert.ok(styleCandidate, "Container moodboard with groupId asset members should produce a style candidate in mix");
  assert.ok(styleCandidate.extraImages?.includes("data:image/png;base64,STYLE_1"));
  assert.ok(styleCandidate.extraImages?.includes("data:image/png;base64,STYLE_2"));

  const spec = buildMixGenerationSpec(candidates, undefined, undefined, { multiImageSupported: true });
  assert.equal(spec.sourceImage, "data:image/png;base64,MAIN_IMG");
  assert.ok(spec.styleImages.some((s) => s.image === "data:image/png;base64,STYLE_1"));
});

test("mix node with wired asset -> style -> mix also collects wired moodboard images", () => {
  const mainAsset = makeNode(1, "asset", {
    name: "主图.png",
    image: "data:image/png;base64,MAIN_IMG",
  });
  const wiredAsset = makeNode(2, "asset", {
    name: "边连风格图.png",
    image: "data:image/png;base64,WIRED_STYLE",
    analyzedMoodTags: ["复古颗粒"],
  });
  const styleBoard = makeNode(10, "style", { name: "边连情绪板" });
  const mix = makeNode(20, "mix");
  const edges: CanvasEdge[] = [
    { from: 1, to: 20 },
    { from: 2, to: 10 },
    { from: 10, to: 20 },
  ];

  const candidates = collectMixCandidates([mainAsset, wiredAsset, styleBoard, mix], edges, 20);
  const styleCandidate = candidates.find((c) => c.kind === "style");
  assert.ok(styleCandidate, "Wired asset -> style -> mix should produce a style candidate");
  assert.ok(styleCandidate.extraImages?.includes("data:image/png;base64,WIRED_STYLE"));
});

test("edit node follows asset/generate/mix, preserves preview on disconnect, and locks once edited", () => {
  const asset = makeNode(1, "asset", { image: "data:image/png;base64,A", analyzedRatio: "4:5" });
  const edit = makeNode(2, "edit");
  const synced1 = syncEditInputs([asset, edit], [{ from: 1, to: 2 }]);
  const e1 = synced1.find((n) => n.id === 2)!;
  assert.equal(e1.status, "ready");
  assert.equal(e1.artwork?.originalImage, true);
  assert.equal(e1.artwork?.ratio, "4:5");
  assert.equal(canFollowEdit(e1), true);

  // Disconnect -> preserves preview, marks stale
  const synced2 = syncEditInputs(synced1, []);
  const e2 = synced2.find((n) => n.id === 2)!;
  assert.equal(e2.status, "stale");
  assert.equal(e2.stale, true);
  assert.equal(e2.artwork?.image, "data:image/png;base64,A");
  assert.equal(e2.reason, "已断开，保留上次预览");

  // Once user saves a version on edit, canFollowEdit becomes false
  const savedEdit: CanvasNode = {
    ...e1,
    versions: [{ label: "手调", data: { artwork: e1.artwork! } }],
  };
  assert.equal(canFollowEdit(savedEdit), false);
});

// ============================================================================
// 5. Store Integration: Connect, Replace, Disconnect & Stale Propagation
// ============================================================================

test("canvasStore connectNodes enforces branchBase lock, saved edit lock, mix last-connected-wins, and edit->style->generate stale propagation", () => {
  const prevState = useCanvasStore.getState();
  try {
    const editNode = makeNode(1, "edit", {
      artwork: makeArtwork({ image: "data:image/png;base64,E1" }),
      versions: [{ label: "已保存", data: { artwork: makeArtwork({ image: "data:image/png;base64,E1" }) } }],
    });
    const styleNode = makeNode(2, "style", { name: "风格组", tags: ["极简"] });
    const genNode = makeNode(3, "generate", { status: "ready", stale: false, note: "测试" });
    const branchGen = makeNode(4, "generate", {
      branchBase: makeDirection("d1", "A", "分支底稿"),
    });
    const assetNode = makeNode(5, "asset", { name: "参考图", image: "data:image/png;base64,REF" });
    const palNode = makeNode(6, "palette", { name: "青绿", colors: ["#102020", "#205050", "#00CCAA"] });
    const mixNode = makeNode(7, "mix");

    useCanvasStore.setState({
      nodes: [editNode, styleNode, genNode, branchGen, assetNode, palNode, mixNode],
      edges: [
        { from: 1, to: 2 }, // edit(1) -> style(2)
        { from: 2, to: 3 }, // style(2) -> generate(3)
      ],
      aiConfig: { ...prevState.aiConfig, enabled: true }, // Cloud mode: mark stale, never auto-run
      selectedIds: [],
    });

    const store = useCanvasStore.getState();

    // 1) Connecting to branchBase generate node is rejected
    assert.equal(store.connectNodes(5, 4), false);

    // 2) Connecting to saved edit node (!canFollowEdit) is rejected
    assert.equal(store.connectNodes(5, 1), false);

    // 3) Connecting asset + palette to mix updates mixPicks via last-connected-wins
    assert.equal(store.connectNodes(5, 7), true);
    assert.equal(store.connectNodes(6, 7), true);
    const updatedMix = useCanvasStore.getState().nodes.find((n) => n.id === 7)!;
    assert.equal(updatedMix.mixPicks?.image, "asset:5");
    assert.equal(updatedMix.mixPicks?.palette, "pal:6");
    assert.equal(updatedMix.status, "ready");
    assert.equal(updatedMix.artwork?.accent, "#00CCAA");

    // 4) Updating edit(1) in chain edit(1) -> style(2) -> generate(3) MUST mark generate(3) stale
    useCanvasStore.getState().updateNode(1, {
      artwork: makeArtwork({ image: "data:image/png;base64,E1_UPDATED" }),
    });
    const updatedGen = useCanvasStore.getState().nodes.find((n) => n.id === 3)!;
    assert.equal(updatedGen.stale, true, "Updating edit in edit -> style -> generate should mark generate stale");
    assert.equal(updatedGen.status, "stale");
  } finally {
    useCanvasStore.setState({
      nodes: prevState.nodes,
      edges: prevState.edges,
      aiConfig: prevState.aiConfig,
      selectedIds: prevState.selectedIds,
    });
  }
});

test("sourceImage falls back to directly connected dropped asset without dropping it in poster mode", () => {
  const droppedAsset = makeNode(101, "asset", {
    image: "data:image/png;base64,GAMER_GIRL",
    role: "只作参考",
  });
  const paletteOnlyRef = makeNode(102, "asset", {
    image: "data:image/png;base64,PALETTE_REF",
    role: "只作参考",
    dimensions: ["palette"],
  });
  const logoAsset = makeNode(103, "asset", {
    image: "data:image/png;base64,LOGO",
    role: "Logo",
  });
  const explicitMain = makeNode(104, "asset", {
    image: "data:image/png;base64,EXPLICIT_MAIN",
    role: "作为主图",
  });

  // Directly connected dropped asset (default role "只作参考", no borrow-only dimensions) is preserved
  assert.equal(sourceImage([droppedAsset]), "data:image/png;base64,GAMER_GIRL");
  // Borrow-only reference or Logo is NOT promoted to sourceImage
  assert.equal(sourceImage([paletteOnlyRef]), undefined);
  assert.equal(sourceImage([logoAsset]), undefined);
  // Explicit primary asset still takes priority
  assert.equal(sourceImage([droppedAsset, explicitMain]), "data:image/png;base64,EXPLICIT_MAIN");
});

test("旧主图与不同的情绪板直连时按图编辑，换版沿用同一图片顺序，手动参考和借色不被提升", async () => {
  const { exploreRequest } = await import("../src/store/explorationPipeline.ts");
  const { DEFAULT_AI_CONFIG } = await import("../src/core/aiConfig.ts");
  const gen = makeNode(13, "generate", { mode: "visual", directionCount: 1 });
  const dropped = makeNode(11, "asset", {
    role: "只作参考", dimensions: ["palette", "composition", "mood"], image: "sheep",
    analyzedColors: ["#F4B121", "#723F2D"],
  });
  const style = makeNode(12, "style", { images: ["board"] });
  const edges = [{ from: 12, to: 13 }, { from: 11, to: 13 }];
  const input = (asset: CanvasNode, wires: CanvasEdge[] = edges) => {
    const result = collectExploreInputs(
      [asset, style, gen, makeNode(45, "asset", { image: "unrelated", role: "作为主图" })],
      wires, gen, new Set(),
    );
    assert.ok(result.ok);
    return result.data;
  };
  const inputs = input(dropped);
  assert.equal(inputs.img, "sheep");
  assert.equal(inputs.requiresSource, true);
  assert.match(inputs.instruction, /保持原图主体/);
  assert.doesNotMatch(inputs.instruction, /#F4B121/);
  assert.equal(dropped.role, "只作参考");
  const edit = { model: "seedream-4", provider: "火山方舟", units: 3, version: "v1" };
  const cfg = {
    ...DEFAULT_AI_CONFIG, enabled: true,
    platform: { quality: "balanced" as const, maxTask: 10, routes: { edit } },
  };
  for (const retry of [false, true]) {
    const run = exploreRequest(cfg, inputs, gen, retry);
    assert.equal(run.breakdown[0]?.task, "edit");
    assert.deepEqual(run.photos.map((p) => p.image), ["sheep", "board"]);
    assert.match(run.photos[1]!.scope, /情绪板/);
  }
  assert.equal(input({ ...dropped, referenceOnly: true }).img, undefined);
  assert.equal(input({ ...dropped, role: "Logo" }).img, undefined);
  assert.equal(input({ ...dropped, dimensions: ["palette"] }).img, undefined);
  assert.equal(input(dropped, [{ from: 11, to: 13, dimension: "palette" }, edges[0]!]).img, undefined);
  assert.equal(input({ ...dropped, groupId: 12 }, [edges[0]!]).img, undefined);
});

test("多张参考分别参与借色、构图与氛围，重试保持原图顺序且缓存属于探索", async () => {
  const { exploreRequest } = await import("../src/store/explorationPipeline.ts");
  const { DEFAULT_AI_CONFIG } = await import("../src/core/aiConfig.ts");
  const gen = makeNode(10, "generate", { mode: "visual", directionCount: 1 });
  const nodes = [
    makeNode(1, "asset", { role: "作为主图", image: "main" }),
    makeNode(2, "style", { images: ["colors"], tags: ["不借用"], imageSettings: [
      { dimensions: ["palette"], analyzedColors: ["#335577", "#112233"] },
    ] }),
    makeNode(3, "style", { images: ["layout"], imageSettings: [
      { dimensions: ["composition"], analyzedLayouts: ["杂志分栏"] },
    ] }),
    makeNode(4, "style", { images: ["mood"], tags: ["柔光"], imageSettings: [{ dimensions: ["mood"] }] }),
    makeNode(5, "style", { images: ["ignored"], tags: ["暗调"], disabled: true }),
    makeNode(6, "style", { images: ["layout"] }),
    gen,
  ];
  const edges: CanvasEdge[] = [];
  for (const from of [1, 2, 3, 4, 5, 6]) {
    assert.deepEqual(connection(nodes, edges, from, 10), { replace: undefined });
    edges.push({ from, to: 10 });
  }
  const result = collectExploreInputs(nodes, edges, gen, new Set());
  assert.ok(result.ok);
  const { data } = result;
  assert.equal(data.styleCache?.id, gen.id);
  const mixed = collectExploreInputs([...nodes, makeNode(7, "asset", { role: "作为主图", image: "wire-ref" })],
    [{ from: 1, to: 10 }, { from: 3, to: 10 }, { from: 7, to: 10, imageRole: "reference" }], gen, new Set());
  assert.ok(mixed.ok);
  assert.equal(mixed.data.styleCache?.id, gen.id);
  const single = collectExploreInputs(nodes, [{ from: 1, to: 10 }, { from: 3, to: 10 }], gen, new Set());
  assert.ok(single.ok);
  assert.equal(single.data.styleCache?.id, 3);
  assert.deepEqual(data.baseColors, ["#335577", "#112233"]);
  assert.equal(data.compAsset?.image, "layout");
  assert.deepEqual(data.uniqueMoodTags, ["柔光"]);
  assert.equal(buildGeneRecipe(data.upstream).find((slot) => slot.dim === "mood")?.sourceNodeId, 4);
  const edit = { model: "seedream-4", provider: "火山方舟", units: 3, version: "v1" };
  const cfg = { ...DEFAULT_AI_CONFIG, enabled: true,
    platform: { quality: "balanced" as const, maxTask: 10, routes: { edit } } };
  for (const retry of [false, true]) {
    const run = exploreRequest(cfg, data, gen, retry);
    assert.deepEqual(run.photos.map((photo) => photo.image), ["main", "layout", "mood"]);
  }
});

test("主图用途限于一条探索连线，保留其他分支、原节点与配方隐私", async () => {
  const { buildRecipeFile, parseRecipeJson, validGraph } = await import("../src/core/recipe.ts");
  const prev = useCanvasStore.getState();
  const nodes = [
    makeNode(1, "asset", { image: "private-one", role: "作为主图" }),
    makeNode(2, "asset", { image: "private-two", role: "作为主图" }),
    makeNode(3, "generate", { mode: "visual" }),
    makeNode(4, "generate", { mode: "visual" }),
  ];
  const state = useCanvasStore.getState;
  try {
    useCanvasStore.setState({ nodes, edges: [{ from: 1, to: 3 }, { from: 2, to: 4 }],
      aiConfig: { ...prev.aiConfig, enabled: true } });
    assert.ok(state().connectNodes(2, 3));
    assert.match(state().toast!, /多个主图/);
    state().setExploreImageRole(2, 3, "reference");
    const { edges } = state();
    const current = collectExploreInputs(nodes, edges, nodes[2]!, new Set());
    const other = collectExploreInputs(nodes, edges, nodes[3]!, new Set());
    assert.ok(current.ok && other.ok);
    assert.equal(current.data.img, "private-one");
    const typedFirst = collectExploreInputs(nodes, [
      { from: 2, to: 3, dimension: "palette" }, ...edges,
    ], nodes[2]!, new Set());
    assert.ok(typedFirst.ok);
    assert.equal(typedFirst.data.img, "private-one");
    assert.equal(other.data.img, "private-two");
    assert.equal(state().nodes[1]?.role, "作为主图");
    assert.equal(state().nodes[2]?.stale, true);
    assert.ok(!state().nodes[3]?.stale);
    const file = JSON.stringify(buildRecipeFile("共享", nodes, edges));
    assert.doesNotMatch(file, /private-/);
    assert.deepEqual(parseRecipeJson(file).edges, edges);
    assert.equal(validGraph(nodes, [{ from: 3, to: 4, imageRole: "main" }]), false);
  } finally {
    useCanvasStore.setState(prev);
  }
});

test("混搭直连探索只读取当前底图，不穿透来源，不复用过期结果", () => {
  const mix = makeNode(2, "mix", { artwork: makeArtwork({ image: "combined", mode: "visual" }) });
  const gen = makeNode(3, "generate", { mode: "visual" });
  const edges = [{ from: 1, to: 2 }, { from: 2, to: 3 }];
  const input = (source: CanvasNode) => collectExploreInputs(
    [makeNode(1, "asset", { image: "unrelated" }), source, gen], edges, gen, new Set());
  const result = input(mix);
  assert.ok(result.ok);
  assert.equal(result.data.img, "combined");
  assert.equal(result.data.requiresSource, true);
  assert.deepEqual(result.data.upstream.map((n) => n.id), [2]);
  assert.equal(input({ ...mix, stale: true }).ok, false);
  assert.equal(input({ ...mix, artwork: undefined }).ok, false);
});

test("风格拆解只读取指定的探索方向，过期或已消失的方向不会被其他方向代替", async () => {
  const { dnaImages, dnaSources, syncDnaNodes } = await import("../src/core/designDeconstruct.ts");
  const gen = makeNode(1, "generate", { directions: [
    makeDirection("a", "A", "甲", { image: "one" }),
    makeDirection("b", "B", "乙", { image: "two", colors: ["#334455", "#558899"] }),
  ] });
  const card = makeNode(2, "dna", { upstreamDirectionLabel: "B" });
  const edges = [{ from: 1, to: 2 }];
  const read = (source: CanvasNode) => [...dnaImages(dnaSources(2, [source, card], edges)).values()];
  assert.deepEqual(read(gen), ["two"]);
  assert.deepEqual(syncDnaNodes([gen, card], edges)[1]?.colors, ["#334455", "#558899"]);
  assert.deepEqual(read({ ...gen, stale: true }), []);
  assert.deepEqual(read({ ...gen, directions: gen.directions?.slice(0, 1) }), []);
});
