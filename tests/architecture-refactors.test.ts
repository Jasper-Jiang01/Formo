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
  assert.deepEqual(CORE_KINDS, ["asset", "brief", "style", "generate"]);
  assert.deepEqual(AUX_KINDS, ["mix", "palette", "edit"]);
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
  assert.deepEqual(summary.descriptions, ["配色:暖砂", "情绪板:杂志感"]);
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
