import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import {
  checkExportLockedFacts,
  extractBriefFacts,
  findMissingLockedFacts,
} from "../src/core/briefFacts.ts";
import {
  buildLocalDirectionMeta,
  inferSemanticLayoutOrder,
  inferSemanticPalette,
} from "../src/core/localSemantics.ts";
import type { AiConfig } from "../src/core/aiConfig.ts";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";

const LOCAL_AI_CONFIG: AiConfig = {
  enabled: false,
  provider: "custom",
  baseUrl: "",
  apiKey: "",
  model: "",
  imageModel: "",
  textImageModel: "",
  maskModel: "",
  rememberKey: false,
};

test("extractBriefFacts captures unlabeled comma/newline locations and avoids style clauses", () => {
  const festival = extractBriefFacts(
    "「海风来信」音乐节海报，8月16日 19:30，青岛金沙滩，要求夕阳、吉他剪影、橘红与海蓝，立即购票",
  );
  assert.equal(festival.title, "海风来信");
  assert.equal(festival.sub, "8月16日 19:30 · 青岛金沙滩");
  assert.equal(festival.cta, "立即购票");

  const newlineBrief = extractBriefFacts(
    "标题：纸上春天\n10月1日 10:00\n上海西岸艺术中心\n绿色剪纸和杂志拼贴，免费预约",
  );
  assert.equal(newlineBrief.title, "纸上春天");
  assert.equal(newlineBrief.sub, "10月1日 10:00 · 上海西岸艺术中心");
  assert.equal(newlineBrief.cta, "免费预约");

  const labeledFair = extractBriefFacts(
    "「纸上春天」出版市集报名卡，5月2日 14:00，地点：北京郎园Vintage，按钮：立即报名",
  );
  assert.equal(labeledFair.title, "纸上春天");
  assert.equal(labeledFair.sub, "5月2日 14:00 · 北京郎园Vintage");
  assert.equal(labeledFair.cta, "立即报名");

  const noPlaceStyleClause = extractBriefFacts(
    "「夏夜电台」8月16日 19:30，要求极简留白和黑金配色",
  );
  assert.equal(noPlaceStyleClause.sub, "8月16日 19:30");
});

test("findMissingLockedFacts and checkNodeExportFacts detect missing poster facts and ignore visual mode", () => {
  const posterNode: CanvasNode = {
    id: 2,
    kind: "generate",
    x: 400,
    y: 0,
    width: 600,
    keepIdx: 0,
    directions: [
      {
        id: "d1",
        label: "A",
        concept: "主视觉沉浸",
        rationale: "test",
        locks: {
          lockedFacts: {
            title: "海风来信",
            sub: "8月16日 19:30 · 青岛金沙滩",
            cta: "立即购票",
          },
        },
        artwork: {
          mode: "poster",
          layout: "hero",
          ratio: "3:4",
          bg: "#0F243B",
          fg: "#FFF6EC",
          accent: "#F25C3B",
          colors: ["#0F243B", "#F25C3B"],
          title: "海风来信",
          sub: "8月16日 19:30",
          badge: "",
          cta: "立即购票",
        },
      },
    ],
  };

  const missing = findMissingLockedFacts(
    posterNode.directions![0]!.artwork,
    posterNode.directions![0]!.locks?.lockedFacts,
  );
  assert.equal(missing.length, 1);
  assert.equal(missing[0]!.key, "sub");
  assert.match(missing[0]!.expected, /青岛金沙滩/);

  const check = checkExportLockedFacts(posterNode, [], 0);
  assert.equal(check.missing.length, 1);
  assert.match(check.draftLabel, /方向 A/);

  const visualMissing = findMissingLockedFacts(
    { ...posterNode.directions![0]!.artwork, mode: "visual", title: "", sub: "" },
    { title: "海风来信", sub: "青岛金沙滩" },
  );
  assert.equal(visualMissing.length, 0);
});

test("semantic local exploration differentiates sunset music festival vs spring book fair", async () => {
  const { buildExploreDirections, collectExploreInputs } = await import(
    "../src/store/explorationPipeline.ts"
  );
  const sunsetPalette = inferSemanticPalette("「海风来信」音乐节海报，要求夕阳、吉他剪影、橘红与海蓝");
  const springPalette = inferSemanticPalette("「纸上春天」出版市集报名卡，要求绿色剪纸和杂志拼贴");

  assert.equal(sunsetPalette.matched, true);
  assert.equal(springPalette.matched, true);
  assert.notEqual(sunsetPalette.name, springPalette.name);
  assert.notEqual(sunsetPalette.colors[0], springPalette.colors[0]);
  assert.notEqual(sunsetPalette.accent, springPalette.accent);

  const sunsetLayouts = inferSemanticLayoutOrder("「海风来信」音乐节海报，要求夕阳");
  const springLayouts = inferSemanticLayoutOrder("「纸上春天」出版市集报名卡，绿色剪纸和杂志拼贴");
  assert.equal(sunsetLayouts[0], "hero");
  assert.equal(springLayouts[0], "split");

  const buildForBrief = (briefText: string, lockedSub: string) => {
    const brief: CanvasNode = {
      id: 1,
      kind: "brief",
      x: 0,
      y: 0,
      width: 320,
      text: briefText,
      idea: "沉浸氛围",
      lockedFacts: { sub: lockedSub },
    };
    const gen: CanvasNode = {
      id: 2,
      kind: "generate",
      x: 400,
      y: 0,
      width: 640,
      mode: "poster",
      directionCount: 3,
    };
    const edges: CanvasEdge[] = [{ from: 1, to: 2 }];
    const collected = collectExploreInputs([brief, gen], edges, gen, new Set());
    if (!collected.ok) throw new Error(collected.error);
    return buildExploreDirections({
      nodeId: 2,
      gen,
      inputs: collected.data,
      aiConfig: LOCAL_AI_CONFIG,
      model: "",
      requestedTarget: "auto",
      aiDirs: null,
      styles: [],
      generatedImages: [null, null, null],
      sizes: [],
      reports: [],
      imageErrors: [],
      latencyMs: 12,
    });
  };

  const musicRun = buildForBrief(
    "「海风来信」音乐节海报，8月16日 19:30，青岛金沙滩，要求夕阳、吉他剪影、橘红与海蓝",
    "8月16日 19:30 · 青岛金沙滩",
  );
  const fairRun = buildForBrief(
    "「纸上春天」出版市集报名卡，5月2日 14:00，地点：北京郎园，要求绿色剪纸和杂志拼贴",
    "5月2日 14:00 · 北京郎园",
  );

  // Different briefs produce distinct palettes and distinct leading layouts
  assert.notEqual(musicRun.newDirs[0]!.artwork.bg, fairRun.newDirs[0]!.artwork.bg);
  assert.notEqual(musicRun.newDirs[0]!.artwork.accent, fairRun.newDirs[0]!.artwork.accent);
  assert.notEqual(musicRun.newDirs[0]!.artwork.layout, fairRun.newDirs[0]!.artwork.layout);

  // Within a single run, all 3 directions have distinct concepts, layouts, and ideas (no repeated 沉浸氛围)
  const musicIdeas = new Set(musicRun.newDirs.map((d) => d.artwork.idea));
  const musicConcepts = new Set(musicRun.newDirs.map((d) => d.concept));
  const musicLayouts = new Set(musicRun.newDirs.map((d) => d.artwork.layout));
  assert.equal(musicIdeas.size, 3);
  assert.equal(musicConcepts.size, 3);
  assert.equal(musicLayouts.size, 3);
  assert.equal(musicIdeas.has("沉浸氛围"), false);

  // Locked facts survive in every direction
  for (const dir of musicRun.newDirs) {
    assert.equal(dir.artwork.sub, "8月16日 19:30 · 青岛金沙滩");
  }

  // Palette-only exploration marks results as 配色变体
  const paletteGen: CanvasNode = {
    id: 3,
    kind: "generate",
    x: 400,
    y: 0,
    width: 640,
    mode: "poster",
    exploreDimension: "palette",
    directionCount: 3,
  };
  const briefNode: CanvasNode = {
    id: 1,
    kind: "brief",
    x: 0,
    y: 0,
    width: 320,
    text: "「海风来信」音乐节海报，要求夕阳",
  };
  const palCollected = collectExploreInputs(
    [briefNode, paletteGen],
    [{ from: 1, to: 3 }],
    paletteGen,
    new Set(),
  );
  if (!palCollected.ok) throw new Error(palCollected.error);
  const palRun = buildExploreDirections({
    nodeId: 3,
    gen: paletteGen,
    inputs: palCollected.data,
    aiConfig: LOCAL_AI_CONFIG,
    model: "",
    requestedTarget: "auto",
    aiDirs: null,
    styles: [],
    generatedImages: [null, null, null],
    sizes: [],
    reports: [],
    imageErrors: [],
    latencyMs: 8,
  });
  for (const dir of palRun.newDirs) {
    assert.match(dir.concept, /^配色变体/);
  }

  const meta = buildLocalDirectionMeta("ticket", "出版市集报名卡", "春日纸艺");
  assert.match(meta.rationale, /时间|地点/);
});

test("placeNonOverlappingBatch prevents 3 imported reference images from overlapping existing nodes", async () => {
  const { placeNonOverlappingBatch } = await import("../src/core/canvasAlignment.ts");
  const existing: CanvasNode[] = [
    { id: 1, kind: "brief", x: 100, y: 100, width: 380 },
    { id: 2, kind: "generate", x: 560, y: 100, width: 640 },
  ];
  const incoming = [
    { width: 280, height: 380 },
    { width: 280, height: 380 },
    { width: 280, height: 380 },
  ];

  // Dropping right on top of the existing brief + generate row should relocate cleanly
  const placed = placeNonOverlappingBatch(existing, incoming, { x: 120, y: 120 });
  assert.equal(placed.length, 3);

  for (let i = 0; i < placed.length; i++) {
    const p = placed[i]!;
    const item = incoming[i]!;
    // Must not overlap BriefNode (100..480, 100..420) or GenerateNode (560..1200, 100..520)
    const overlapsBrief = !(p.x + item.width <= 100 || 480 <= p.x || p.y + item.height <= 100 || 360 <= p.y);
    const overlapsGen = !(p.x + item.width <= 560 || 1200 <= p.x || p.y + item.height <= 100 || 500 <= p.y);
    assert.equal(overlapsBrief, false, `card ${i} should not overlap BriefNode`);
    assert.equal(overlapsGen, false, `card ${i} should not overlap GenerateNode`);
  }

  // Dropping on open empty space keeps the preferred origin
  const openPlaced = placeNonOverlappingBatch(existing, incoming, { x: 100, y: 900 });
  assert.equal(openPlaced[0]!.x, 100);
  assert.equal(openPlaced[0]!.y, 900);
});

test("editableSvg includes xmlns:xlink and xlink:href for embedded images (Figma + Illustrator compatibility)", async () => {
  const { editableSvg } = await import("../src/core/exportImage.ts");
  const svg = await editableSvg({
    mode: "poster",
    layout: "split",
    ratio: "3:4",
    bg: "#F4F1E8",
    fg: "#163324",
    accent: "#2D6A4F",
    colors: ["#F4F1E8", "#2D6A4F"],
    title: "纸上春天",
    sub: "5月2日 14:00 · 北京郎园Vintage",
    badge: "市集",
    cta: "立即报名",
    image:
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  });
  assert.match(svg, /xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/);
  assert.match(svg, /<image[^>]*\sxlink:href="data:image\/png;base64,/);
  // Ensure embedded raster payload is written only once (no href + xlink:href double-write bloat)
  assert.equal((svg.match(/data:image\/png;base64,/g) ?? []).length, 1);
  assert.match(svg, /id="altera-title"/);
});

test("imageInstruction forbids hallucinating fake labels or text onto blank source subjects", async () => {
  const { imageInstruction } = await import("../src/core/imageTask.ts");
  const prompt = imageInstruction("保持玻璃瓶身不变，替换成温暖午后光影场景", "background", true, 0);
  assert.match(prompt, /fake labels/i);
  assert.match(prompt, /blank or unlabeled surfaces/i);
});

test("extractBriefFacts captures landmarks across space-separated, slash-separated, and unlabeled phrasings", () => {
  const spaceLabeled = extractBriefFacts("夏日音乐节，时间 8月16日 19:30，地点 青岛金沙滩，按钮 立即购票");
  assert.match(spaceLabeled.sub ?? "", /8月16日 19:30/);
  assert.match(spaceLabeled.sub ?? "", /青岛金沙滩/);

  const slashSeparated = extractBriefFacts("夏日音乐节海报，8月16日 19:30 / 青岛金沙滩 / 立即购票");
  assert.match(slashSeparated.sub ?? "", /青岛金沙滩/);
  assert.doesNotMatch(slashSeparated.sub ?? "", /立即购票/);

  const unlabeledLandmark = extractBriefFacts("为青岛金沙滩夏日音乐节设计海报，夕阳吉他剪影，8月16日 19:30，立即购票");
  assert.match(unlabeledLandmark.sub ?? "", /青岛金沙滩/);
});

test("procedural SVG visual motifs differentiate unrelated local poster themes structurally", async () => {
  const { renderArtworkSvg } = await import("../src/core/posterSvg.ts");
  const { inferSemanticMotif, inferSemanticPalette } = await import("../src/core/localSemantics.ts");

  const musicText = "夏日音乐节，夕阳、吉他剪影、橘红色与海蓝色，8月16日 青岛金沙滩，立即购票";
  const fairText = "独立出版市集，绿色剪纸、杂志拼贴风格，4月20日 衡山书店";

  const musicPal = inferSemanticPalette(musicText);
  const fairPal = inferSemanticPalette(fairText);
  const musicMotif = inferSemanticMotif(musicText);
  const fairMotif = inferSemanticMotif(fairText);

  assert.equal(musicMotif, "sunset");
  assert.equal(fairMotif, "papercut");
  assert.notEqual(musicPal.accent, fairPal.accent);

  const musicSvg = renderArtworkSvg({
    mode: "poster",
    layout: "hero",
    ratio: "3:4",
    visualMotif: musicMotif,
    bg: musicPal.themes[0]!.bg,
    fg: musicPal.themes[0]!.fg,
    accent: musicPal.themes[0]!.accent,
    colors: musicPal.themes[0]!.colors,
    title: "夏日音乐节",
    sub: "8月16日 · 青岛金沙滩",
    badge: "",
    cta: "立即购票",
  });
  const fairSvg = renderArtworkSvg({
    mode: "poster",
    layout: "split",
    ratio: "3:4",
    visualMotif: fairMotif,
    bg: fairPal.themes[0]!.bg,
    fg: fairPal.themes[0]!.fg,
    accent: fairPal.themes[0]!.accent,
    colors: fairPal.themes[0]!.colors,
    title: "独立出版市集",
    sub: "4月20日 · 衡山书店",
    badge: "",
    cta: "免费预约",
  });

  assert.match(musicSvg, /data-motif="sunset"/);
  assert.match(fairSvg, /data-motif="papercut"/);
  assert.match(musicSvg, /青岛金沙滩/);
  assert.notEqual(musicSvg.replace(/<text[\s\S]*?<\/text>/g, ""), fairSvg.replace(/<text[\s\S]*?<\/text>/g, ""));
});
