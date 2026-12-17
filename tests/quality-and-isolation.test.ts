import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import { packWorkspace, readPackedIdb, writePackedIdb, type IdbWriteStore, type PackedWorkspace } from "../src/core/assetStorage.ts";
import { checkArtworkText, planArtworkMix } from "../src/core/directions.ts";
import { composeMixedArtwork, type MixCandidate } from "../src/core/mixEngine.ts";
import { effectiveConfig, preferences, quote, type Capabilities, type PlatformConfig } from "../src/core/platform.ts";
import { imageInstruction, visualPlan, visualRequest } from "../src/core/imageTask.ts";
import { renderArtworkSvg, type ArtworkSpec } from "../src/core/posterSvg.ts";
import type { PersistedWorkspace } from "../src/core/persistence.ts";
import { contrastRatio } from "../src/features/exploration/colorUtils.ts";
import type { CanvasNode } from "../src/core/types.ts";

const { buildExploreDirections, collectExploreInputs } = await import(
  "../src/store/explorationPipeline.ts"
);
const { inferExploreMode } = await import("../src/store/graphHelpers.ts");

function makeMemoryIdbStore(): IdbWriteStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    async get(key) {
      return map.get(String(key));
    },
    async getAllKeys() {
      return [...map.keys()];
    },
    async put(value, key) {
      const k = String(key);
      map.set(k, value);
      return k;
    },
    async delete(key) {
      map.delete(String(key));
    },
  };
}

test("multi-project writePackedIdb never deletes asset blobs still referenced by another project", async () => {
  const store = makeMemoryIdbStore();
  const imgA = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=";
  const imgB = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  const projectA: PersistedWorkspace = {
    schema: "altera.workspace.v1",
    graphVersion: 2,
    projectName: "原项目",
    nodes: [
      { id: 1, kind: "asset", x: 0, y: 0, width: 280, name: "原图A", image: imgA },
    ],
    edges: [],
    techniques: [],
    savedAt: 1000,
  };
  const projectB: PersistedWorkspace = {
    schema: "altera.workspace.v1",
    graphVersion: 2,
    projectName: "原项目 副本",
    nodes: [
      { id: 1, kind: "asset", x: 0, y: 0, width: 280, name: "副本图B", image: imgB },
    ],
    edges: [],
    techniques: [],
    savedAt: 2000,
  };

  const packedA = await packWorkspace(projectA);
  await writePackedIdb(store, "current", packedA.packed, packedA.urls);

  const packedB = await packWorkspace(projectB);
  await writePackedIdb(store, "project:p-copy", packedB.packed, packedB.urls);

  // Project A must still unpack cleanly with its original image intact after Project B saves!
  const restoredA = await readPackedIdb(store, store.map.get("current") as PackedWorkspace);
  assert.equal(restoredA.projectName, "原项目");
  assert.equal(restoredA.nodes[0]?.image, imgA);

  const restoredB = await readPackedIdb(store, store.map.get("project:p-copy") as PackedWorkspace);
  assert.equal(restoredB.projectName, "原项目 副本");
  assert.equal(restoredB.nodes[0]?.image, imgB);
});

test("remix quality gatekeeper locks image atmosphere, inherits all 5 layers, and enforces contrast", () => {
  const layoutArt: ArtworkSpec = {
    mode: "poster",
    layout: "ticket",
    ratio: "3:4",
    bg: "#12162E",
    fg: "#F5F7FF",
    accent: "#8B74FF",
    colors: ["#12162E", "#24306B", "#8B74FF"],
    visualMotif: "sunset",
    texture: "linen",
    imageCrop: "top",
    fontPersonality: "editorial",
    title: "夏日来信",
    sub: "8 月 16 日 · 青岛",
    badge: "LIVE",
    cta: "立即购票",
  };
  // Deliberately low-contrast palette (dark navy bg + dark text + dark accent)
  const lowContrastPalette: MixCandidate = {
    key: "pal:2",
    nodeId: 2,
    kind: "palette",
    label: "配色 · 暗夜",
    shortLabel: "暗夜",
    bg: "#101426",
    fg: "#22263A",
    accent: "#1C2138",
    colors: ["#101426", "#1C2138", "#2E3552"],
  };
  const layoutCandidate: MixCandidate = {
    key: "gen:1:d-a",
    nodeId: 1,
    kind: "generate",
    label: "A · 票面",
    shortLabel: "A 票面",
    artwork: layoutArt,
    bg: layoutArt.bg,
    fg: layoutArt.fg,
    accent: layoutArt.accent,
    colors: layoutArt.colors,
    title: layoutArt.title,
    sub: layoutArt.sub,
    badge: layoutArt.badge,
    cta: layoutArt.cta,
  };

  const { artwork, reason } = composeMixedArtwork([layoutCandidate, lowContrastPalette], {
    layout: "gen:1:d-a",
    palette: "pal:2",
  });
  assert.ok(artwork);
  // Atmosphere locked
  assert.equal(artwork.atmosphereLocked, true);
  assert.equal(artwork.visualMotif, "sunset");
  assert.equal(artwork.texture, "linen");
  assert.equal(artwork.imageCrop, "top");
  assert.equal(artwork.fontPersonality, "editorial");
  // Full-layer palette inheritance
  assert.ok(artwork.layerColors?.bg);
  assert.ok(artwork.layerColors?.title);
  assert.ok(artwork.layerColors?.sub);
  assert.ok(artwork.layerColors?.badge);
  assert.ok(artwork.layerColors?.cta);
  // WCAG 4.5:1 text & >= 3.0:1 UI contrast automatically repaired
  assert.ok(contrastRatio(artwork.fg, artwork.bg) >= 4.5);
  assert.ok(contrastRatio(artwork.layerColors!.title!, artwork.bg) >= 4.5);
  assert.ok(contrastRatio(artwork.layerColors!.sub!, artwork.bg) >= 4.5);
  assert.ok(contrastRatio(artwork.layerColors!.badge!, artwork.bg) >= 3.0);
  assert.ok(contrastRatio(artwork.layerColors!.cta!, artwork.bg) >= 3.0);
  assert.match(reason, /已自动校验对比度/);

  // Also verify planArtworkMix locks atmosphere and populates all 5 layerColors
  const planRes = planArtworkMix(
    { nodeId: 1, directionId: "a", version: 1, label: "A", concept: "票面", artwork: layoutArt },
    {
      nodeId: 1,
      directionId: "b",
      version: 1,
      label: "B",
      concept: "暖色",
      artwork: { ...layoutArt, bg: "#FFF3E4", fg: "#2A1F18", accent: "#E05A36", colors: ["#FFF3E4", "#E05A36"] },
    },
  );
  assert.equal(planRes.artwork.atmosphereLocked, true);
  assert.equal(planRes.artwork.layerColors?.bg, "#FFF3E4");
  assert.equal(planRes.artwork.layerColors?.cta, "#E05A36");
  assert.ok(planRes.note?.includes("已锁图片氛围"));
});

test("directions differentiate font personality, crop strategy, structure, and strictly preserve locked palette", () => {
  const palNode: CanvasNode = {
    id: 1,
    kind: "palette",
    x: 0,
    y: 0,
    width: 360,
    name: "品牌锁定色",
    colors: ["#143125", "#2D6A4F", "#E09F3E", "#84C7A5", "#F4F1E8"],
    lockColor: "#E09F3E",
    lockedColors: ["#143125", "#E09F3E"],
  };
  const briefNode: CanvasNode = {
    id: 2,
    kind: "brief",
    x: 0,
    y: 260,
    width: 360,
    title: "纸上春天",
    text: "独立出版市集，4月18日，杭州良渚艺术中心",
    lockedCount: 0,
  };
  const genNode: CanvasNode = {
    id: 3,
    kind: "generate",
    x: 420,
    y: 0,
    width: 668,
    mode: "poster",
    ratio: "3:4",
    directionCount: 4,
    status: "idle",
    directions: [],
    borrowIdx: 0,
    keepIdx: 1,
  };

  const collected = collectExploreInputs(
    [palNode, briefNode, genNode],
    [
      { from: 1, to: 3 },
      { from: 2, to: 3 },
    ],
    genNode,
    new Map(),
  );
  assert.equal(collected.ok, true);
  const { newDirs } = buildExploreDirections({
    nodeId: 3,
    gen: genNode,
    inputs: collected.data,
    aiConfig: { enabled: false, provider: "custom", apiKey: "", rememberKey: false, baseUrl: "", model: "", imageModel: "" },
    model: "",
    requestedTarget: "auto",
    aiDirs: null,
    styles: ["clean", "glass", "matte", "duotone"],
    generatedImages: [],
    sizes: [],
    reports: [],
    imageErrors: [],
    latencyMs: 5,
  });

  assert.equal(newDirs.length, 4);
  // Real differentiation: distinct font personalities & crop strategies across directions
  const personalities = new Set(newDirs.map((d) => d.artwork.fontPersonality));
  const crops = new Set(newDirs.map((d) => d.artwork.imageCrop));
  assert.equal(personalities.size, 4);
  assert.equal(crops.size, 4);

  // Strict locked palette enforcement across ALL 4 directions
  for (const dir of newDirs) {
    assert.equal(dir.artwork.bg.toUpperCase(), "#143125");
    assert.equal(dir.artwork.accent.toUpperCase(), "#E09F3E");
    const svg = renderArtworkSvg({ ...dir.artwork, image: "data:image/png;base64,AAA" });
    assert.match(svg, /data-font="/);
    assert.match(svg, /data-crop="/);
  }

  // Verify checkArtworkText respects locked accent while repairing unlocked text
  const checked = checkArtworkText(
    { ...newDirs[0]!.artwork, fg: "#143125" },
    (hex) => hex.toUpperCase() === "#E09F3E",
  );
  assert.equal(checked.artwork.accent.toUpperCase(), "#E09F3E");
  assert.ok(contrastRatio(checked.artwork.fg, checked.artwork.bg) >= 4.5);
});

test("credit terminology is unified to 积分 in platform quote", () => {
  const cfg: PlatformConfig = {
    quality: "balanced",
    maxTask: 100,
    routes: {
      plan: { model: "test-model", provider: "Test", units: 2, version: "v1" },
    },
  };
  const q = quote(cfg, "plan", 3);
  assert.equal(q.cost, 6);
  assert.match(q.label, /最多 6 积分/);
  assert.doesNotMatch(q.label, /\d+\s*点/);

  // Keyless stale developer config must auto-heal to managed platform mode instead of hitting /api/ai-proxy
  const keylessDev = {
    enabled: true,
    provider: "custom" as const,
    apiKey: "",
    rememberKey: false,
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    model: "doubao-seed-2-0-lite-260428",
    imageModel: "doubao-seedream-4-0-20260415",
  };
  assert.equal(preferences(keylessDev).mode, "smart");
  const mockService: Capabilities = {
    catalog: { fast: {}, balanced: cfg.routes, high: {} },
    usage: { limit: 40, available: 40, held: 0, resetsAt: "", recent: [] },
    maxTask: 100,
  };
  const resolved = effectiveConfig("developer", "balanced", keylessDev, mockService);
  assert.ok(resolved.platform);
  assert.equal(resolved.enabled, true);
});

test("background replacement brief resolves to visual background-replace even with template title, empty lockedFacts, or connected palette", () => {
  const assetNode: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 300,
    name: "产品主图",
    image: "data:image/png;base64,AAA",
    role: "作为主图",
  };
  const briefWithTemplateTitle: CanvasNode = {
    id: 2,
    kind: "brief",
    x: 0,
    y: 240,
    width: 360,
    title: "海报示例",
    text: "更换背景",
    lockedFacts: {},
  };
  const genNode: CanvasNode = {
    id: 3,
    kind: "generate",
    x: 420,
    y: 0,
    width: 668,
    mode: "poster",
    ratio: "3:4",
    status: "idle",
  };

  assert.equal(inferExploreMode(briefWithTemplateTitle, genNode), "visual");

  // Title-only brief with empty lockedFacts: {} must keep "更换背景" as instruction & background scope
  const titleOnlyBrief: CanvasNode = {
    id: 4,
    kind: "brief",
    x: 0,
    y: 240,
    width: 360,
    title: "更换背景",
    text: "",
    lockedFacts: {},
  };
  const plan = visualPlan(genNode, titleOnlyBrief, [assetNode, titleOnlyBrief]);
  assert.equal(plan.scope, "background");
  assert.match(plan.instruction, /更换背景/);

  // Connected palette must NOT hijack scope="background" into recolor-only mode
  const req0 = visualRequest(plan.instruction, 0, "clean", 1, { scope: "background" });
  const req1 = visualRequest(plan.instruction, 1, "glass", 1, { scope: "background" });
  assert.notEqual(req0, req1);
  assert.match(req0, /New Background/);
  const prompt = imageInstruction(req0, "background", true, 0, {
    paletteColors: ["#143125", "#E09F3E"],
    paletteName: "森林剪纸",
  });
  assert.match(prompt, /REPLACE THE BACKGROUND ONLY/);
  assert.doesNotMatch(prompt, /Recolor Image 1 using the target color palette/);
});
