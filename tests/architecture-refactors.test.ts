import test from "node:test";
import assert from "node:assert/strict";
import "./source.mjs";
import {
  clearMediaAssets,
  dehydrateHistoryImages,
  getMediaAssetStats,
  MEDIA_REF_PREFIX,
  registerMediaAsset,
  rehydrateHistoryImages,
  resolveMediaAsset,
} from "../src/core/mediaAssets.ts";
import {
  getNodePlugin,
  hasUpstreamContent,
  NODE_REGISTRY,
  summarizeUpstreamContext,
} from "../src/core/nodeRegistry.ts";
import { AUX_KINDS, connection, CORE_KINDS, GENE_KINDS, NODE_META } from "../src/core/graph.ts";
import {
  buildMixGenerationSpec,
  collectMixCandidates,
  composeMixedArtwork,
  mixPicksForNewSource,
  resolveMixPicks,
  syncMixNodes,
} from "../src/core/mixEngine.ts";
import { compileDesignIR } from "../src/core/designIr.ts";
import { describeHexColor, SWATCH_SCOPE } from "../src/core/paletteSwatch.ts";
import { imageInstruction } from "../src/core/imageTask.ts";
import { syncEditInputs } from "../src/core/editInputs.ts";
import { validGraph } from "../src/core/recipe.ts";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";
import type { AiConfig } from "../src/core/aiConfig.ts";
import { MemoryShareStore } from "../server/storage.ts";
import { createLangfuseTracer, sanitizeForTrace } from "../server/observability.ts";
import { paletteAdherenceScore } from "../src/core/imageQuality.ts";

test("mediaAssets dehydrates large images to deduplicated media: pointers and rehydrates losslessly", () => {
  clearMediaAssets();
  const largePng = "data:image/png;base64," + "A".repeat(6000);
  const smallPng = "data:image/png;base64,AAAA";
  const userText = "data:image/png;base64," + "B".repeat(6000);

  const id1 = registerMediaAsset(largePng);
  const id2 = registerMediaAsset(largePng);
  assert.ok(id1.startsWith(MEDIA_REF_PREFIX));
  assert.equal(id1, id2);
  assert.equal(resolveMediaAsset(id1), largePng);
  assert.equal(registerMediaAsset(smallPng), smallPng);

  const unchangedBrief: CanvasNode = {
    id: 1,
    kind: "brief",
    x: 0,
    y: 0,
    width: 240,
    text: userText,
  };
  const assetNode: CanvasNode = {
    id: 2,
    kind: "asset",
    x: 100,
    y: 0,
    width: 240,
    image: largePng,
  };
  const dehydrated = dehydrateHistoryImages([unchangedBrief, assetNode]);
  assert.equal(dehydrated[0], unchangedBrief, "unchanged nodes keep reference equality");
  assert.equal(dehydrated[0]!.text, userText, "user text fields are never rewritten");
  assert.equal(dehydrated[1]!.image, id1, "image field is replaced with compact media pointer");

  const rehydrated = rehydrateHistoryImages(dehydrated);
  assert.equal(rehydrated[1]!.image, largePng, "rehydration restores original data URL");
  assert.equal(getMediaAssetStats().count, 1);
  clearMediaAssets();
});

test("nodeRegistry serves as single source of truth for graph metadata and upstream context", () => {
  assert.deepEqual(CORE_KINDS, ["asset", "brief", "style", "generate", "mix"]);
  assert.deepEqual(AUX_KINDS, ["mutation", "material", "model3d", "palette", "dna", "edit", "mockup"]);
  assert.equal(Object.hasOwn(NODE_REGISTRY, "series"), false);
  assert.equal(NODE_META.asset.label, "主图");
  assert.equal(NODE_META.style.label, "参考");
  assert.ok(GENE_KINDS.has("palette") && GENE_KINDS.has("style"));
  for (const kind of Object.keys(NODE_REGISTRY) as Array<keyof typeof NODE_REGISTRY>) {
    assert.equal(NODE_META[kind].label, getNodePlugin(kind).label);
  }

  const nodes: CanvasNode[] = [
    { id: 1, kind: "palette", x: 0, y: 0, width: 200, name: "暖砂", colors: ["#111111", "#FF7749"] },
    { id: 2, kind: "style", x: 0, y: 0, width: 200, name: "杂志感", tags: ["高对比", "网格"] },
    { id: 3, kind: "export", x: 0, y: 0, width: 200 },
  ];
  assert.equal(hasUpstreamContent([nodes[2]!]), false);
  assert.equal(hasUpstreamContent(nodes), true);

  const summary = summarizeUpstreamContext(nodes);
  assert.equal(summary.paletteName, "暖砂");
  assert.deepEqual(summary.moodTags, ["高对比", "网格"]);
  assert.deepEqual(summary.descriptions, ["配色:暖砂", "参考:杂志感"]);
});

test("explorationPipeline collectExploreInputs, resolveVisualModel, and styleTransferJob enforce invariants", async () => {
  const { collectExploreInputs, resolveVisualModel, styleTransferJob } = await import(
    "../src/store/explorationPipeline.ts"
  );
  const gen: CanvasNode = { id: 10, kind: "generate", x: 0, y: 0, width: 320, directionCount: 3 };
  const emptyRes = collectExploreInputs([gen], [], gen, new Set());
  assert.equal(emptyRes.ok, false);

  const brief: CanvasNode = {
    id: 1,
    kind: "brief",
    x: 0,
    y: 0,
    width: 240,
    title: "设计周海报",
    text: "10月18日 上海西岸",
  };
  const edges: CanvasEdge[] = [{ from: 1, to: 10 }];
  const okRes = collectExploreInputs([brief, gen], edges, gen, new Set());
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.data.resolvedMode, "poster");
    assert.equal(okRes.data.title, "设计周海报");
    assert.equal(okRes.data.count, 3);
  }

  const disabledCfg: AiConfig = {
    enabled: false,
    provider: "custom",
    baseUrl: "",
    apiKey: "",
    model: "",
    imageModel: "",
    rememberKey: false,
  };
  const redesignCheck = resolveVisualModel(disabledCfg, gen, true, "data:image/png;base64,AA", "把首页改成暗黑风格卡片布局");
  assert.equal(redesignCheck.ok, false);

  const job = styleTransferJob({
    photos: [
      { image: "main-img", scope: "编辑主图", required: true },
      { image: "style-img", scope: "风格参考", required: false },
    ],
    img: "main-img",
    instruction: "参考情绪板重构页面风格",
    scope: "both",
    gen,
    moodTags: ["极简"],
    multiImageSupported: true,
  });
  assert.equal(job.styleRefs.length, 1);
  assert.equal(job.intent, "page_style");
  assert.equal(job.frame, "original");
  assert.equal(job.qualityOptions.skipOcr, true);
});

test("MemoryShareStore enforces owner limits, expiry pruning, and owner-scoped revocation", () => {
  const store = new MemoryShareStore();
  const now = 1_700_000_000_000;
  assert.equal(
    store.insert(
      { id: "a".repeat(32), owner: "u1", expiresAt: now + 1000, recipeJson: "{}" },
      { maxPerOwner: 1, maxGlobal: 5 },
    ),
    true,
  );
  assert.equal(
    store.insert(
      { id: "b".repeat(32), owner: "u1", expiresAt: now + 2000, recipeJson: "{}" },
      { maxPerOwner: 1, maxGlobal: 5 },
    ),
    false,
    "rejects when owner limit reached",
  );
  assert.equal(store.revoke("u2", "a".repeat(32)), false, "cannot revoke another user's share");
  assert.equal(store.listByOwner("u1").length, 1);

  store.pruneExpired(now + 1000);
  assert.equal(store.getById("a".repeat(32)), undefined, "expired share is pruned");
});

test("mix node composes dimensions across upstream directions, palettes, and assets and feeds edit downstream", () => {
  const dirA = {
    id: "d-a",
    label: "A",
    concept: "氛围沉浸",
    rationale: "暗调主视觉",
    artwork: {
      mode: "poster" as const,
      layout: "hero" as const,
      ratio: "3:4",
      bg: "#12162E",
      fg: "#F5F7FF",
      accent: "#6247EF",
      colors: ["#12162E", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
      image: "/moon.png",
      title: "月球漫游",
      sub: "12月19日",
      badge: "NO.01",
      cta: "立即报名",
    },
  };
  const dirB = {
    id: "d-b",
    label: "B",
    concept: "票面秩序",
    rationale: "暖橙票根",
    artwork: {
      mode: "poster" as const,
      layout: "ticket" as const,
      ratio: "3:4",
      bg: "#211B19",
      fg: "#FFF1DA",
      accent: "#FF7749",
      colors: ["#211B19", "#6E2E1D", "#FF7749", "#FFB685", "#FFF1DA"],
      image: "/sun.png",
      title: "星夜票根",
      sub: "佘山天文台",
      badge: "VIP",
      cta: "预约席位",
    },
  };

  const gen: CanvasNode = {
    id: 1,
    kind: "generate",
    x: 0,
    y: 0,
    width: 668,
    directions: [dirA, dirB],
  };
  const pal: CanvasNode = {
    id: 2,
    kind: "palette",
    x: 0,
    y: 300,
    width: 300,
    name: "松林冷绿",
    colors: ["#102320", "#1E463F", "#1FD8A4", "#8EF5D6", "#ECFFF9"],
    lockColor: "#1FD8A4",
  };
  const mix: CanvasNode = {
    id: 3,
    kind: "mix",
    x: 720,
    y: 0,
    width: 360,
    mixPicks: {},
  };
  const edit: CanvasNode = {
    id: 4,
    kind: "edit",
    x: 1140,
    y: 0,
    width: 280,
  };
  const edges: CanvasEdge[] = [
    { from: 1, to: 3 },
    { from: 2, to: 3 },
    { from: 3, to: 4 },
  ];
  assert.equal(validGraph([gen, pal, mix, edit], edges, true), true);

  // Explicit palette overrides color, B is default layout, and downstream edit follows mix
  const candidates = collectMixCandidates([gen, pal, mix], edges, 3);
  assert.equal(candidates.length, 3);
  const composed = composeMixedArtwork(candidates);
  assert.equal(composed.artwork?.layout, "ticket");
  assert.equal(composed.artwork?.accent, "#1FD8A4");
  assert.match(composed.reason, /松林冷绿/);
  assert.match(composed.reason, /票面秩序/);

  const synced = syncEditInputs(syncMixNodes([gen, pal, mix, edit], edges), edges);
  const syncedMix = synced.find((n) => n.id === 3)!;
  const syncedEdit = synced.find((n) => n.id === 4)!;
  assert.equal(syncedMix.status, "ready");
  assert.equal(syncedEdit.artwork?.accent, "#1FD8A4");
  assert.equal(syncedEdit.artwork?.layout, "ticket");

  // Connection limit: max 4 upstream inputs into mix
  const extraNodes: CanvasNode[] = [
    gen,
    pal,
    { id: 5, kind: "asset", x: 0, y: 0, width: 200 },
    { id: 6, kind: "asset", x: 0, y: 0, width: 200 },
    { id: 7, kind: "asset", x: 0, y: 0, width: 200 },
    mix,
  ];
  const fourEdges: CanvasEdge[] = [
    { from: 1, to: 3 },
    { from: 2, to: 3 },
    { from: 5, to: 3 },
    { from: 6, to: 3 },
  ];
  const overLimit = connection(extraNodes, fourEdges, 7, 3);
  assert.equal(overLimit.error, "混搭最多连接 4 个上游来源");
});

test("mix node works immediately with asset + palette + style moodboard and builds AI fusion spec", () => {
  const asset: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 320,
    name: "主视觉.png",
    image: "data:image/png;base64,AAAA",
    analyzedRatio: "1:1",
  };
  const pal: CanvasNode = {
    id: 2,
    kind: "palette",
    x: 0,
    y: 300,
    width: 300,
    name: "赛博粉紫",
    colors: ["#141413", "#2A1B3D", "#EC4899", "#A855F7", "#FDF4FF"],
    lockColor: "#EC4899",
  };
  const style: CanvasNode = {
    id: 3,
    kind: "style",
    x: 0,
    y: 520,
    width: 260,
    name: "玻璃拟态",
    images: ["data:image/png;base64,BBBB"],
    tags: ["磨砂玻璃", "高光描边"],
  };
  const mix: CanvasNode = {
    id: 4,
    kind: "mix",
    x: 420,
    y: 80,
    width: 360,
    note: "保留主体轮廓，套用玻璃拟态质感",
  };
  const edges: CanvasEdge[] = [
    { from: 1, to: 4 },
    { from: 2, to: 4 },
    { from: 3, to: 4 },
  ];
  assert.equal(validGraph([asset, pal, style, mix], edges, true), true);

  const candidates = collectMixCandidates([asset, pal, style, mix], edges, 4);
  const spec = buildMixGenerationSpec(candidates, mix.mixPicks, mix.note);
  assert.equal(spec.sourceImage, "data:image/png;base64,AAAA");
  assert.equal(spec.styleImages.length, 1);
  assert.equal(spec.isVisual, true);
  assert.equal(spec.fallbackArtwork?.mode, "visual");
  assert.equal(spec.fallbackArtwork?.accent, "#EC4899");
  assert.match(spec.prompt, /#EC4899/);
  assert.match(spec.prompt, /磨砂玻璃/);
  assert.match(spec.prompt, /Do not add any text/);
});

test("compileDesignIR arbitrates palette conflicts deterministically and imageInstruction supports swatch cards", () => {
  assert.match(describeHexColor("#0E231E"), /forest pine green|emerald teal green/);
  assert.match(describeHexColor("#14B89A"), /emerald teal green/);

  const asset: CanvasNode = {
    id: 1,
    kind: "asset",
    x: 0,
    y: 0,
    width: 300,
    name: "琥珀瓶.png",
    dimensions: ["palette", "mood"],
    analyzedColors: ["#211B19", "#8B4513", "#D97706"],
    analyzedMoodTags: ["暖光", "木质"],
  };
  const pal: CanvasNode = {
    id: 2,
    kind: "palette",
    x: 0,
    y: 260,
    width: 300,
    name: "松林绿",
    colors: ["#0E231E", "#194C42", "#14B89A", "#7CEAD5", "#E4FCF7"],
    lockColor: "#14B89A",
  };
  const ir = compileDesignIR([asset, pal], { isVisual: true });
  assert.equal(ir.palette?.sourceKind, "palette");
  assert.equal(ir.palette?.explicitOverride, true);
  assert.equal(ir.palette?.accent, "#14B89A");
  assert.equal(ir.copy.forbidText, true);
  assert.equal(ir.overrides.length, 1);
  assert.match(ir.overrides[0]!.winner, /松林绿/);
  assert.match(ir.overrides[0]!.overridden[0]!, /琥珀瓶/);

  const prompt = imageInstruction("换色重塑氛围", "both", true, 0, {
    styleRefCount: 1,
    styleRefScopes: [SWATCH_SCOPE],
    paletteName: "松林绿",
    paletteColors: pal.colors,
    multiImageSupported: true,
  });
  assert.match(prompt, /\[COLOR SWATCH CARD from Image 2\]/);
  assert.match(prompt, /emerald teal green/);
});

test("Langfuse tracer stays disabled without keys and sends sanitized ingestion batches when configured", async () => {
  const disabled = createLangfuseTracer({});
  assert.equal(disabled.enabled, false);
  await disabled.recordGeneration({
    requestId: "req-1",
    userId: "u1",
    name: "test",
    task: "edit",
    model: "test-model",
    status: "ready",
    latencyMs: 120,
  });

  const sent: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    sent.push({
      url: String(input),
      auth: headers.Authorization || "",
      body: JSON.parse(String(init?.body || "{}")) as Record<string, unknown>,
    });
    return new Response(JSON.stringify({ successes: [] }), { status: 207 });
  }) as typeof fetch;

  const tracer = createLangfuseTracer(
    {
      LANGFUSE_PUBLIC_KEY: "pk-lf-test",
      LANGFUSE_SECRET_KEY: "sk-lf-secret",
      LANGFUSE_BASE_URL: "https://langfuse.example.com/",
    },
    mockFetch,
  );
  assert.equal(tracer.enabled, true);

  await tracer.recordGeneration({
    requestId: "req-2",
    userId: "u2",
    name: "altera.exploration.edit",
    task: "edit",
    quality: "balanced",
    model: "seedream-4",
    status: "ready",
    latencyMs: 850,
    units: 5,
    input: {
      image: "data:image/png;base64," + "X".repeat(500),
      apiKey: "sk-should-be-redacted",
      prompt: "recolor to pine green",
    },
    output: { successful: 1 },
  });

  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.url, "https://langfuse.example.com/api/public/ingestion");
  assert.equal(
    sent[0]!.auth,
    "Basic " + Buffer.from("pk-lf-test:sk-lf-secret").toString("base64"),
  );
  const serialized = JSON.stringify(sent[0]!.body);
  assert.ok(!serialized.includes("sk-should-be-redacted"), "secrets must be redacted");
  assert.ok(!serialized.includes("XXXXXX"), "raw base64 images must be redacted");
  assert.match(serialized, /\[image:\d+b\]/);
  assert.equal((sanitizeForTrace({ token: "abc" }) as Record<string, unknown>).token, "[redacted]");
});

test("mix palette transfer isolates layout reference colors, respects multiImageSupported, and marks stale on palette edits", () => {
  const gen: CanvasNode = {
    id: 1,
    kind: "generate",
    x: 0,
    y: 0,
    width: 480,
    directions: [
      {
        id: "A",
        label: "A",
        concept: "忠实精炼",
        rationale: "原构图",
        artwork: {
          mode: "visual",
          layout: "hero",
          ratio: "1:1",
          bg: "#211B19",
          fg: "#F5F7FF",
          accent: "#D97706",
          colors: ["#211B19", "#8B4513", "#D97706"],
          image: "data:image/png;base64,AMBER_A",
          title: "",
          sub: "",
          badge: "",
          cta: "",
        },
      },
      {
        id: "B",
        label: "B",
        concept: "光影跃迁",
        rationale: "暖光",
        artwork: {
          mode: "visual",
          layout: "hero",
          ratio: "1:1",
          bg: "#2B1B12",
          fg: "#F5F7FF",
          accent: "#B45309",
          colors: ["#2B1B12", "#92400E", "#B45309"],
          image: "data:image/png;base64,AMBER_B",
          title: "",
          sub: "",
          badge: "",
          cta: "",
        },
      },
    ],
  };
  const pal: CanvasNode = {
    id: 2,
    kind: "palette",
    x: 0,
    y: 360,
    width: 300,
    name: "松林绿",
    colors: ["#0E231E", "#194C42", "#14B89A", "#7CEAD5", "#E4FCF7"],
    lockColor: "#14B89A",
  };
  const mix: CanvasNode = {
    id: 3,
    kind: "mix",
    x: 560,
    y: 40,
    width: 360,
    mixPicks: {
      layout: "gen:1:A",
      palette: "pal:2",
      image: "gen:1:B",
    },
  };
  const edges: CanvasEdge[] = [
    { from: 1, to: 3 },
    { from: 2, to: 3 },
  ];

  const candidates = collectMixCandidates([gen, pal, mix], edges, 3);
  const spec = buildMixGenerationSpec(candidates, mix.mixPicks, undefined, {
    multiImageSupported: true,
  });
  assert.equal(spec.sourceImage, "data:image/png;base64,AMBER_B");
  // When an explicit palette node drives recolor on sourceImage, do NOT send a second conflicting full-color layout photo
  assert.equal(
    spec.styleImages.some((s) => s.image === "data:image/png;base64,AMBER_A"),
    false,
    "conflicting amber layout photo must not be sent alongside explicit palette recolor",
  );
  assert.match(spec.prompt, /HARD COLOR-GRADING OVERRIDE/);
  assert.ok(
    !spec.prompt.includes("Transfer the color harmony, lighting"),
    "layout reference must never be prompted as a color harmony reference when a palette is connected",
  );
  assert.match(spec.prompt, /#14B89A/);

  const singleImgSpec = buildMixGenerationSpec(candidates, mix.mixPicks, undefined, {
    multiImageSupported: false,
  });
  assert.equal(singleImgSpec.styleImages.length, 0);
  assert.ok(
    !singleImgSpec.prompt.includes("Image 2"),
    "single-image models must not receive dangling Image 2 references",
  );

  // Editing colors inside the connected palette (without changing its name/reason) must mark an AI-fused mix stale
  const aiFusedMix: CanvasNode = {
    ...mix,
    status: "ready",
    stale: false,
    reason: spec.reason,
    artwork: {
      ...spec.fallbackArtwork!,
      image: "data:image/png;base64,FUSED_GREEN",
      isAiGeneratedImage: true,
    },
  };
  const editedPal: CanvasNode = {
    ...pal,
    colors: ["#101828", "#1D4ED8", "#3B82F6", "#93C5FD", "#EFF6FF"],
    lockColor: "#3B82F6",
  };
  const synced = syncMixNodes([gen, editedPal, aiFusedMix], edges);
  const updatedMix = synced.find((n) => n.id === 3)!;
  assert.equal(updatedMix.stale, true);
  assert.equal(updatedMix.artwork?.image, "data:image/png;base64,FUSED_GREEN");
});

test("mix follows last-connected-wins for new sources and falls back to newest remaining source", () => {
  const palOld: CanvasNode = {
    id: 10,
    kind: "palette",
    x: 0,
    y: 0,
    width: 260,
    name: "旧色板",
    colors: ["#111111", "#222222", "#FF0000"],
    lockColor: "#FF0000",
  };
  const palNew: CanvasNode = {
    id: 11,
    kind: "palette",
    x: 0,
    y: 200,
    width: 260,
    name: "松林绿",
    colors: ["#0E231E", "#194C42", "#14B89A"],
    lockColor: "#14B89A",
  };
  const editNode: CanvasNode = {
    id: 12,
    kind: "edit",
    x: 0,
    y: 400,
    width: 300,
    artwork: {
      mode: "visual",
      layout: "hero",
      ratio: "1:1",
      bg: "#211B19",
      fg: "#FFFFFF",
      accent: "#D97706",
      colors: ["#211B19", "#D97706"],
      image: "data:image/png;base64,EDIT_IMG",
      title: "",
      sub: "",
      badge: "",
      cta: "",
    },
  };
  const mix: CanvasNode = { id: 20, kind: "mix", x: 400, y: 100, width: 360 };
  const edges: CanvasEdge[] = [
    { from: 10, to: 20 },
    { from: 11, to: 20 },
    { from: 12, to: 20 },
  ];

  // Connecting palNew overrides palOld; connecting editNode updates layout+image while preserving palNew
  const picksAfterPal = mixPicksForNewSource(palNew, { palette: "pal:10" });
  assert.equal(picksAfterPal?.palette, "pal:11");
  const picksAfterEdit = mixPicksForNewSource(editNode, picksAfterPal ?? undefined);
  assert.equal(picksAfterEdit?.palette, "pal:11");
  assert.equal(picksAfterEdit?.layout, "edit:12");
  assert.equal(picksAfterEdit?.image, "edit:12");

  // Without explicit picks, resolveMixPicks picks the most recently connected palette (palNew)
  const candidates = collectMixCandidates([palOld, palNew, editNode, mix], edges, 20);
  const resolved = resolveMixPicks(candidates);
  assert.equal(resolved.palette, "pal:11");
  assert.equal(resolved.layout, "edit:12");

  // Unified inputSignature detects note & image changes and auto-clears stale when reverted
  const spec = buildMixGenerationSpec(candidates, { palette: "pal:11", layout: "edit:12", image: "edit:12" }, "冷绿质感");
  const fusedMix: CanvasNode = {
    ...mix,
    mixPicks: { palette: "pal:11", layout: "edit:12", image: "edit:12" },
    note: "冷绿质感",
    status: "ready",
    stale: false,
    reason: spec.reason,
    lastRunInputSignature: spec.inputSignature,
    artwork: {
      ...spec.fallbackArtwork!,
      image: "data:image/png;base64,FUSED_RESULT",
      isAiGeneratedImage: true,
    },
  };
  const editedNoteMix: CanvasNode = { ...fusedMix, note: "改为极简白底" };
  const afterNoteChange = syncMixNodes([palOld, palNew, editNode, editedNoteMix], edges).find((n) => n.id === 20)!;
  assert.equal(afterNoteChange.stale, true, "changing mix note must mark AI-fused mix stale via inputSignature");

  const revertedNoteMix: CanvasNode = { ...afterNoteChange, note: "冷绿质感" };
  const afterRevert = syncMixNodes([palOld, palNew, editNode, revertedNoteMix], edges).find((n) => n.id === 20)!;
  assert.equal(afterRevert.stale, false, "reverting to exact lastRunInputSignature must clear stale");
});

test("paletteAdherenceScore accurately scores matching vs mismatched target palettes in OKLab", () => {
  const pinePalette = ["#0E231E", "#194C42", "#14B89A", "#7CEAD5", "#E4FCF7"];
  // 16x16 image filled with emerald teal (#14B89A -> RGB 20, 184, 154)
  const matching = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < matching.length; i += 4) {
    matching[i] = 20;
    matching[i + 1] = 184;
    matching[i + 2] = 154;
    matching[i + 3] = 255;
  }
  const good = paletteAdherenceScore(matching, pinePalette);
  assert.equal(good.score, 100);
  assert.ok(good.meanDistance < 0.05);

  // 16x16 image filled with warm amber brown (#C2590A -> RGB 194, 89, 10)
  const mismatched = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < mismatched.length; i += 4) {
    mismatched[i] = 194;
    mismatched[i + 1] = 89;
    mismatched[i + 2] = 10;
    mismatched[i + 3] = 255;
  }
  const bad = paletteAdherenceScore(mismatched, pinePalette);
  assert.equal(bad.score, 0);
  assert.ok(bad.meanDistance > 0.25);
});

test("混搭提交只给获准参考图编号，单维配色不附带原始照片", () => {
  const base: CanvasNode = {
    id: 1, x: 0, y: 0, width: 320, kind: "asset", role: "作为主图",
    image: "base", subjectProtection: false,
  };
  const ref: CanvasNode = { ...base, id: 2, role: "只作参考", image: "ref" };
  const light = { ...ref, id: 3, image: "light" };
  const candidates = collectMixCandidates([base, ref, light], [
    { from: 1, to: 4 }, { from: 2, to: 4 }, { from: 3, to: 4, dimension: "lighting" },
  ], 4);
  const all = buildMixGenerationSpec(candidates);
  assert.deepEqual(all.styleImages.map((r) => r.image), ["light", "ref"]);
  const approved = buildMixGenerationSpec(candidates, undefined, undefined, {
    approvedReferences: ["ref"],
  });
  assert.deepEqual(approved.styleImages.map((r) => r.image), ["ref"]);
  assert.match(approved.prompt, /Image 2/);
  assert.doesNotMatch(approved.prompt, /Image 3/);
  const onlyColor = { ...ref, dimensions: ["palette" as const], analyzedColors: ["#AABBCC"] };
  const recolor = buildMixGenerationSpec(collectMixCandidates([base, onlyColor], [
    { from: 1, to: 4 }, { from: 2, to: 4 },
  ], 4));
  assert.equal(recolor.sourceImage, base.image);
  assert.ok(!recolor.styleImages.some((r) => r.image === onlyColor.image));
  assert.match(recolor.prompt, /#AABBCC/);
});

test("混搭选定精修稿时另一张商品主图不会劫持底图或其保护策略", () => {
  const product: CanvasNode = {
    id: 1, x: 0, y: 0, width: 320, kind: "asset", role: "作为主图",
    image: "product", subjectProtection: true,
  };
  const edited: CanvasNode = {
    id: 2, x: 0, y: 0, width: 320, kind: "edit",
    artwork: {
      mode: "visual", layout: "hero", ratio: "1:1", image: "edited",
      title: "", sub: "", badge: "", cta: "", bg: "#000000", fg: "#FFFFFF",
      accent: "#666666", colors: ["#000000", "#FFFFFF", "#666666"],
    },
  };
  const candidates = collectMixCandidates([product, edited], [
    { from: 1, to: 3 }, { from: 2, to: 3 },
  ], 3);
  const spec = buildMixGenerationSpec(candidates, { image: "edit:2", layout: "edit:2" });
  assert.equal(spec.sourceImage, edited.artwork?.image);
  assert.equal(spec.sourceImage, spec.fallbackArtwork?.image);
  assert.equal(spec.productPolicy.protectProductSubject, false);
  const original = buildMixGenerationSpec(candidates, { image: "asset:1", layout: "asset:1" });
  assert.equal(original.sourceImage, product.image);
  assert.equal(original.productPolicy.protectProductSubject, true);
});
