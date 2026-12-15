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
import { AUX_KINDS, CORE_KINDS, GENE_KINDS, NODE_META } from "../src/core/graph.ts";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";
import type { AiConfig } from "../src/core/aiConfig.ts";
import { MemoryShareStore } from "../server/storage.ts";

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
  assert.deepEqual(AUX_KINDS, ["palette", "edit"]);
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
