import assert from "node:assert/strict";
import test from "node:test";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";
import { compileDesignIR } from "../src/core/designIr.ts";
import { syncDnaNodes } from "../src/core/designDeconstruct.ts";
import {
  extractGeneFromNode,
  resolveGeneBindings,
  toggleGeneBindingFollow,
  upsertGeneBinding,
  type GeneBinding,
} from "../src/core/geneBindings.ts";
import { buildMixGenerationSpec, collectMixCandidates } from "../src/core/mixEngine.ts";

const BOTTLE_IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const STAGE_IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const STUDIO_IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg==";

function makeFixtureNodes() {
  const bottle: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 240,
    name: "无字琥珀精华瓶",
    role: "作为主图",
    image: BOTTLE_IMG,
    subjectProtection: true,
    analyzedColors: ["#281411", "#924622", "#F3AE64"],
  };
  const stageA: CanvasNode = {
    id: 2,
    kind: "asset",
    x: 0,
    y: 280,
    width: 240,
    name: "舞台 A",
    role: "只作参考",
    image: STAGE_IMG,
    analyzedColors: ["#243950", "#86B3CE", "#E6FAFD"],
    analyzedLock: "#86B3CE",
    decomposition: {
      palette: {
        name: "冰蓝舞台",
        colors: ["#243950", "#86B3CE", "#E6FAFD"],
        lockColor: "#86B3CE",
        mood: "冷调冰蓝",
      },
      layout: {
        skeleton: "居中聚焦",
        ratio: "1:1",
        focalPoint: "中心主体",
        whitespace: "上方留白",
        summary: "舞台居中构图",
      },
      subject: {
        label: "舞台人物",
        background: "蓝紫光束",
        replaceable: true,
      },
      typography: {
        style: "无衬线",
        hierarchy: "主副标题",
        tone: "现代",
      },
      texture: {
        lighting: "左侧冷暖双色柔光",
        material: "金属反光亮面",
        moodTags: ["舞台", "冷暖"],
      },
      source: "vlm",
      updatedAt: 1,
    },
  };
  const studioB: CanvasNode = {
    id: 3,
    kind: "asset",
    x: 0,
    y: 560,
    width: 240,
    name: "棚拍 B",
    role: "只作参考",
    image: STUDIO_IMG,
    analyzedColors: ["#794331", "#E1986E", "#FFEDC4"],
    analyzedLock: "#E1986E",
    decomposition: {
      palette: {
        name: "杏橙棚拍",
        colors: ["#794331", "#E1986E", "#FFEDC4"],
        lockColor: "#E1986E",
        mood: "暖杏橙",
      },
      layout: {
        skeleton: "留白窄栏",
        ratio: "1:1",
        focalPoint: "右偏三分点",
        whitespace: "左侧大留白",
        summary: "三分法静物构图",
      },
      subject: {
        label: "静物台面",
        background: "暖石材",
        replaceable: true,
      },
      typography: {
        style: "杂志衬线",
        hierarchy: "编辑排版",
        tone: "克制",
      },
      texture: {
        lighting: "柔和棚拍侧逆光",
        material: "粗糙哑光石材",
        moodTags: ["棚拍", "暖调"],
      },
      source: "local",
      updatedAt: 1,
    },
  };
  return { bottle, stageA, studioB };
}

test("P0.2 #1: 借 A 的构图、B 的环境色与 A 的光影，保护商品时仅作用于环境且光影不附带材质", () => {
  const { bottle, stageA, studioB } = makeFixtureNodes();
  const mixNode: CanvasNode = { id: 10, kind: "mix", x: 360, y: 200, width: 340 };
  const edges: CanvasEdge[] = [
    { from: 1, to: 10 },
    { from: 2, to: 10 },
    { from: 3, to: 10 },
  ];

  let bindings: GeneBinding[] = [];
  const palB = extractGeneFromNode(studioB, "palette", { protectProduct: true })!;
  const compA = extractGeneFromNode(stageA, "composition", { protectProduct: true })!;
  const lightA = extractGeneFromNode(stageA, "lighting", { protectProduct: true })!;
  bindings = upsertGeneBinding(bindings, palB);
  bindings = upsertGeneBinding(bindings, compA);
  bindings = upsertGeneBinding(bindings, lightA);

  const candidates = collectMixCandidates([bottle, stageA, studioB, mixNode], edges, 10);
  const spec = buildMixGenerationSpec(candidates, undefined, "保持瓶身不变", {
    geneBindings: bindings,
  });

  assert.equal(spec.strategy, "product_swap");
  assert.equal(spec.geneState.entries.palette?.binding.source.nodeId, 3);
  assert.equal(spec.geneState.entries.palette?.binding.scope, "background");
  assert.equal(spec.geneState.entries.composition?.binding.source.nodeId, 2);
  assert.equal(spec.geneState.entries.lighting?.binding.source.nodeId, 2);
  assert.equal(spec.geneState.entries.lighting?.binding.scope, "background");

  assert.match(spec.prompt, /ENVIRONMENT PALETTE ONLY/);
  assert.match(spec.prompt, /\[LIGHTING ONLY\]: 左侧冷暖双色柔光/);
  assert.match(spec.prompt, /\[COMPOSITION REFERENCE\]: skeleton=居中聚焦/);
  assert.equal(
    spec.prompt.includes("金属反光亮面"),
    false,
    "binding lighting must NEVER implicitly pull in material",
  );
  assert.equal(
    spec.prompt.includes("HARD COLOR-GRADING OVERRIDE"),
    false,
    "protected product mix must not emit full-scene HARD COLOR-GRADING OVERRIDE",
  );
});

test("P0.2 #2: 跟随来源与固定版本分开处理，上游变更标有新版，断线时可解释且不跨链偷图", () => {
  const { stageA, studioB } = makeFixtureNodes();
  const palA = extractGeneFromNode(stageA, "palette", { protectProduct: true, follow: true })!;
  const compB = extractGeneFromNode(studioB, "composition", { protectProduct: true, follow: false })!;

  // Pin palette A
  const pinnedPalA = toggleGeneBindingFollow(palA);
  assert.equal(pinnedPalA.follow, false);

  // Edit stageA colors upstream -> pinned palette A keeps snapshot & reports pinned_stale
  const stageAEdited: CanvasNode = {
    ...stageA,
    analyzedColors: ["#143C36", "#8EAA81", "#F1EFC2"],
    decomposition: {
      ...stageA.decomposition!,
      palette: {
        ...stageA.decomposition!.palette,
        colors: ["#143C36", "#8EAA81", "#F1EFC2"],
      },
    },
  };
  const resolvedAfterEdit = resolveGeneBindings([pinnedPalA, compB], [stageAEdited, studioB], {
    protectProduct: true,
  });
  assert.equal(resolvedAfterEdit.entries.palette?.status, "pinned_stale");
  assert.equal(resolvedAfterEdit.entries.palette?.hasNewerVersion, true);
  assert.deepEqual(
    resolvedAfterEdit.entries.palette?.binding.key === "palette"
      ? resolvedAfterEdit.entries.palette.binding.value.colors
      : [],
    ["#243950", "#86B3CE", "#E6FAFD"],
    "pinned palette must preserve snapshot colors until user updates",
  );

  // Disconnect both stageA and studioB:
  // - pinned structured palette keeps values (pinned_detached)
  // - pinned image-dependent composition flags source_missing (never steals unrelated images)
  const resolvedAfterDisconnect = resolveGeneBindings([pinnedPalA, compB], [], {
    protectProduct: true,
  });
  assert.equal(resolvedAfterDisconnect.entries.palette?.status, "pinned_detached");
  assert.equal(resolvedAfterDisconnect.entries.composition?.status, "source_missing");
  assert.equal(resolvedAfterDisconnect.entries.composition?.enforcementLabel, "来源缺失");

  // Follow mode disconnect falls back to remaining connected source with explanation
  const followPalA = extractGeneFromNode(stageA, "palette", { protectProduct: true, follow: true })!;
  const resolvedFallback = resolveGeneBindings([followPalA], [studioB], {
    protectProduct: true,
  });
  assert.equal(resolvedFallback.entries.palette?.status, "fallback");
  assert.equal(resolvedFallback.entries.palette?.binding.source.nodeId, studioB.id);
  assert.ok(resolvedFallback.entries.palette?.statusNote);
});

test("P0.2 #3: 固定配色与新连入色板互斥时提示冲突，禁止静默覆盖", () => {
  const { stageA } = makeFixtureNodes();
  const pinnedPalA = extractGeneFromNode(stageA, "palette", {
    protectProduct: true,
    follow: false,
  })!;
  const newPaletteNode: CanvasNode = {
    id: 9,
    kind: "palette",
    x: 0,
    y: 800,
    width: 240,
    name: "暖日落色板",
    colors: ["#261421", "#FF6B4A", "#FFBE5C"],
    lockColor: "#FF6B4A",
  };

  const ir = compileDesignIR([stageA, newPaletteNode], {
    isVisual: true,
    geneBindings: [pinnedPalA],
    protectProduct: true,
  });

  assert.equal(ir.geneState.conflicts.length, 1);
  assert.equal(ir.geneState.conflicts[0]!.incomingNodeId, 9);
  assert.deepEqual(
    ir.palette?.colors,
    ["#243950", "#86B3CE", "#E6FAFD"],
    "pinned palette must NOT be silently overwritten by newly connected palette node",
  );
  assert.ok(
    ir.overrides.some((o) => o.dimension === "palette" && o.reason.includes("冲突")),
    "compileDesignIR must surface conflict in overrides",
  );
});

test("Design DNA 节点：未连入时不给默认配置；单维连线仅同步该维度；断开后清空", () => {
  const { stageA, studioB } = makeFixtureNodes();
  studioB.decomposition!.source = "vlm";
  const blankDna: CanvasNode = {
    id: 20,
    kind: "dna",
    x: 400,
    y: 100,
    width: 320,
    status: "idle",
  };

  // 1. Unconnected DNA node must stay completely empty (no default config)
  const unconnected = syncDnaNodes([stageA, blankDna], []);
  const dnaIdle = unconnected.find((n) => n.id === 20)!;
  assert.equal(dnaIdle.status, "idle");
  assert.equal(dnaIdle.decomposition, undefined);
  assert.equal(dnaIdle.dnaActiveDims, undefined);
  assert.equal(dnaIdle.colors, undefined);

  // 2. Single-dimension wire (palette only) -> populates ONLY palette with real colors
  const singleWired = syncDnaNodes(
    [stageA, blankDna],
    [{ from: stageA.id, to: blankDna.id, dimension: "palette" }],
  );
  const dnaPalOnly = singleWired.find((n) => n.id === 20)!;
  assert.equal(dnaPalOnly.status, "ready");
  assert.deepEqual(dnaPalOnly.dnaActiveDims, ["palette"]);
  assert.deepEqual(dnaPalOnly.colors, ["#243950", "#86B3CE", "#E6FAFD"]);
  assert.equal(dnaPalOnly.decomposition?.palette.name, "冰蓝舞台");

  // 3. Adding a second single-dimension wire (lighting from studioB) merges both
  const multiWired = syncDnaNodes(
    [stageA, studioB, dnaPalOnly],
    [
      { from: stageA.id, to: blankDna.id, dimension: "palette" },
      { from: studioB.id, to: blankDna.id, dimension: "lighting" },
    ],
  );
  const dnaMerged = multiWired.find((n) => n.id === 20)!;
  assert.deepEqual(dnaMerged.dnaActiveDims, ["palette", "lighting"]);
  assert.equal(dnaMerged.decomposition?.texture.lighting, "柔和棚拍侧逆光");

  // 4. Disconnecting all wires resets back to clean empty state
  const disconnected = syncDnaNodes([stageA, studioB, dnaMerged], []);
  const dnaCleared = disconnected.find((n) => n.id === 20)!;
  assert.equal(dnaCleared.status, "idle");
  assert.equal(dnaCleared.decomposition, undefined);
  assert.equal(dnaCleared.dnaActiveDims, undefined);
  assert.equal(dnaCleared.colors, undefined);
});
