import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import {
  checkExportLockedFacts,
  extractBriefFacts,
  extractBriefParts,
} from "../src/core/briefFacts.ts";
import { inferSemanticMotif, inferSemanticPalette } from "../src/core/localSemantics.ts";
import { renderArtworkSvg } from "../src/core/posterSvg.ts";
import { editableSvg } from "../src/core/exportImage.ts";
import { collectMixCandidates, composeMixedArtwork } from "../src/core/mixEngine.ts";
import type { AiConfig } from "../src/core/aiConfig.ts";
import type { CanvasEdge, CanvasNode } from "../src/core/types.ts";

const { buildExploreDirections, collectExploreInputs } = await import(
  "../src/store/explorationPipeline.ts"
);
const { buildTemplateWorkspace } = await import("../src/core/projects.ts");
const { computeSafeFitViewport, isNodeOutsideViewport } = await import(
  "../src/store/graphHelpers.ts"
);
const { safeRandomUUID } = await import("../src/core/uuid.ts");

const LOCAL_AI: AiConfig = {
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

function isAchromaticHex(hex: string): boolean {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return Math.max(r, g, b) - Math.min(r, g, b) <= 8;
}

function runLocalExplore(briefText: string, extraNodes: CanvasNode[] = [], extraEdges: CanvasEdge[] = []) {
  const facts = extractBriefFacts(briefText);
  const brief: CanvasNode = {
    id: 1,
    kind: "brief",
    x: 0,
    y: 0,
    width: 320,
    text: briefText,
    lockedFacts: facts,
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
  const nodes = [brief, gen, ...extraNodes];
  const edges: CanvasEdge[] = [{ from: 1, to: 2 }, ...extraEdges];
  const collected = collectExploreInputs(nodes, edges, gen, new Set());
  if (!collected.ok) throw new Error(collected.error);
  const result = buildExploreDirections({
    nodeId: 2,
    gen,
    inputs: collected.data,
    aiConfig: LOCAL_AI,
    model: "",
    requestedTarget: "auto",
    aiDirs: null,
    styles: [],
    generatedImages: [null, null, null],
    sizes: [],
    reports: [],
    imageErrors: [],
    latencyMs: 10,
  });
  return { brief, gen: { ...gen, directions: result.newDirs, keepIdx: 0 }, result };
}

test("P0-1: all 12 evaluation date/time formats are preserved without truncation", () => {
  const cases = [
    "2027年3月6日 19:30",
    "3月6日 19:30",
    "3月6日 19:30-21:00",
    "3/6 19:30",
    "03.06 19:30",
    "03-06 19:30",
    "2027-03-06 19:30",
    "2027/03/06 19:30",
    "2027.03.06 19:30",
    "3月6日（周六）19:30",
    "3月6日 晚7点半",
    "3月6日晚7点半",
    "3月6日至7日",
  ];

  for (const dt of cases) {
    const brief = `「追光夜跑」活动海报，${dt}，杭州奥体中心，立即报名`;
    const facts = extractBriefFacts(brief);
    assert.equal(facts.title, "追光夜跑", `title failed for: ${dt}`);
    assert.equal(facts.sub, `${dt} · 杭州奥体中心`, `sub truncated for: ${dt}`);
    assert.equal(facts.cta, "立即报名", `cta failed for: ${dt}`);
  }
});

test("P0-1: extractBriefParts separates date, time, place and rejects non-place constraints", () => {
  const parts = extractBriefParts("「追光夜跑」2027-03-06 19:30，限额30人，粉色为主");
  assert.equal(parts.date, "2027-03-06");
  assert.equal(parts.time, "19:30");
  assert.equal(parts.place, undefined);
  assert.equal(parts.sub, "2027-03-06 19:30");

  const noFakePlace = extractBriefFacts("「科技峰会」2027/05/12 14:00，粉色为主，早鸟票99元");
  assert.equal(noFakePlace.sub, "2027/05/12 14:00");
});

test("P0-1: night-run full date survives single draft SVG and cross-draft mix combo export", async () => {
  const { brief, gen, result } = runLocalExplore(
    "「追光夜跑」城市夜跑海报，时间：2027-03-06 19:30，地点：杭州奥体中心，立即报名",
  );
  assert.equal(brief.lockedFacts?.sub, "2027-03-06 19:30 · 杭州奥体中心");

  for (const dir of result.newDirs) {
    const svg = await editableSvg(dir.artwork);
    assert.ok(svg.includes("2027-03-06 19:30 · 杭州奥体中心"), "single draft SVG lost full date");
    assert.ok(!svg.includes(">27-03"), "single draft SVG still has truncated 27-03");
  }

  // Mix: borrow color from A (dir 0), layout from B (dir 1), copy from A (dir 0)
  const dirA = result.newDirs[0]!;
  const dirB = result.newDirs[1]!;
  const mixNode: CanvasNode = {
    id: 3,
    kind: "mix",
    x: 1100,
    y: 0,
    width: 360,
    mixPicks: {
      palette: `gen:2:${dirA.id}`,
      layout: `gen:2:${dirB.id}`,
      copy: `gen:2:${dirA.id}`,
    },
  };
  const candidates = collectMixCandidates([gen, mixNode], [{ from: 2, to: 3 }], 3);
  const { artwork: mixed } = composeMixedArtwork(candidates, mixNode.mixPicks);
  assert.ok(mixed, "mix artwork should resolve");
  const mixSvg = await editableSvg(mixed);
  assert.ok(mixSvg.includes("2027-03-06 19:30 · 杭州奥体中心"), "combo SVG lost full date");
  assert.ok(!mixSvg.includes(">27-03"), "combo SVG has truncated 27-03");

  // Export fact check on mix node inherits source direction locks
  const brokenMixNode: CanvasNode = {
    ...mixNode,
    artwork: { ...mixed, sub: "27-03 · 杭州奥体中心" },
  };
  const check = checkExportLockedFacts(brokenMixNode, [gen]);
  assert.equal(check.missing.length, 1);
  assert.equal(check.missing[0]?.key, "sub");
});

test("P0-2: explicit visual constraints beat genre defaults across adversarial cross-tests", () => {
  // 1. Monochrome indoor music festival vs outdoor sunset music festival
  const sunset = runLocalExplore(
    "「海风来信」音乐节海报，8月16日 19:30，青岛金沙滩，要求夕阳、吉他剪影、橘红与海蓝",
  );
  const bwMusic = runLocalExplore(
    "「午夜回声」冬季室内音乐节海报，12月20日 20:00，上海现代艺术馆，黑白极简、黑底白字",
  );

  const sunsetA = sunset.result.newDirs[0]!.artwork;
  const bwA = bwMusic.result.newDirs[0]!.artwork;
  assert.notEqual(bwA.bg, sunsetA.bg);
  assert.notEqual(bwA.visualMotif, "sunset");
  assert.ok(isAchromaticHex(bwA.bg), `expected dark achromatic bg, got ${bwA.bg}`);
  assert.ok(isAchromaticHex(bwA.fg), `expected light achromatic fg, got ${bwA.fg}`);
  assert.ok(isAchromaticHex(bwA.accent), `expected achromatic accent, got ${bwA.accent}`);
  assert.ok(bwA.colors.every(isAchromaticHex), `monochrome palette leaked color: ${bwA.colors.join(",")}`);
  // Black background requested by 黑底白字
  assert.ok(parseInt(bwA.bg.slice(1, 3), 16) < 40, `expected black bg for 黑底白字, got ${bwA.bg}`);

  // 2. Monochrome architecture photo exhibition must NOT have gold accent
  const bwPhoto = inferSemanticPalette("「光影尺度」黑白建筑摄影展，白底黑字");
  assert.equal(bwPhoto.priority, "explicit");
  assert.equal(bwPhoto.monochrome, true);
  assert.ok(bwPhoto.colors.every(isAchromaticHex), `bw photo leaked color: ${bwPhoto.colors.join(",")}`);
  assert.ok(isAchromaticHex(bwPhoto.accent), `bw photo accent leaked color: ${bwPhoto.accent}`);
  assert.ok(parseInt(bwPhoto.themes[0]!.bg.slice(1, 3), 16) > 220, "白底黑字 should start with light bg");

  // 3. Pink tech launch beats tech neon default
  const pinkTech = inferSemanticPalette("「星云 Pro」粉色科技发布会海报");
  assert.equal(pinkTech.priority, "explicit");
  assert.equal(pinkTech.name, "柔粉花序");
  assert.equal(inferSemanticMotif("「星云 Pro」粉色科技发布会海报"), "neon");

  // 4. Minimalist Spring Festival beats loud festive red-gold default
  const minSpring = inferSemanticPalette("「立春新岁」极简春节海报");
  assert.equal(minSpring.priority, "explicit");
  assert.equal(minSpring.name, "极简留白");

  // 5. Cool-tone cafe beats warm brown cafe default
  const coolCafe = inferSemanticPalette("「冰萃研究所」冷色咖啡馆海报");
  assert.equal(coolCafe.priority, "explicit");
  assert.equal(coolCafe.name, "冷调静谧");

  // 6. Night run with black bg + fluorescent yellow accent beats default cyan/pink neon
  const nightRun = inferSemanticPalette(
    "设计一张城市夜跑活动海报，标题「追光夜跑」，时间：2027-03-06 19:30，地点：杭州奥体中心，按钮：立即报名。黑色底，荧光黄作为强调色。",
  );
  assert.equal(nightRun.priority, "explicit");
  assert.equal(nightRun.name, "荧光暗夜");
  assert.equal(nightRun.themes[0]?.bg, "#0B0D0F");
  assert.equal(nightRun.themes[0]?.accent, "#D9FF00");
});

test("P0-2: priority order enforces locked palette > explicit brief color > reference image color", () => {
  const colorRef: CanvasNode = {
    id: 10,
    kind: "asset",
    x: 0,
    y: 300,
    width: 240,
    dimensions: ["palette"],
    analyzedColors: ["#FF5500", "#0044AA", "#FFAA00"],
    analyzedLock: "#FF5500",
  };
  const explicitOverRef = runLocalExplore(
    "「午夜回声」冬季室内音乐节，黑白极简、黑底白字",
    [colorRef],
    [{ from: 10, to: 2 }],
  );
  assert.ok(
    explicitOverRef.result.newDirs[0]!.artwork.colors.every(isAchromaticHex),
    "explicit brief monochrome should beat reference image color",
  );

  const lockedPal: CanvasNode = {
    id: 11,
    kind: "palette",
    x: 0,
    y: 520,
    width: 240,
    colors: ["#102030", "#224466", "#EE5533", "#FFD166", "#FFF8F0"],
    lockColor: "#EE5533",
  };
  const lockedOverExplicit = runLocalExplore(
    "「午夜回声」冬季室内音乐节，黑白极简、黑底白字",
    [lockedPal],
    [{ from: 11, to: 2 }],
  );
  assert.equal(
    lockedOverExplicit.result.newDirs[0]!.artwork.accent,
    "#EE5533",
    "manually locked palette node must beat explicit brief color",
  );
});

test("P0-3: default SVG delivery excludes internal direction names while opt-in includes them", async () => {
  const { result } = runLocalExplore(
    "「海风来信」音乐节海报，8月16日 19:30，青岛金沙滩，要求夕阳、橘红与海蓝，立即购票",
  );
  const internalNames = ["编辑分栏", "结构网格", "票面秩序", "情绪主图", "杂志分栏", "视觉聚焦"];

  for (const dir of result.newDirs) {
    assert.ok(dir.artwork.idea, "direction metadata should still retain idea for canvas UI");
    const defaultSvg = renderArtworkSvg(dir.artwork);
    const exportedSvg = await editableSvg(dir.artwork);

    for (const label of internalNames) {
      assert.ok(!defaultSvg.includes(label), `default render leaked internal note: ${label}`);
      assert.ok(!exportedSvg.includes(label), `exported SVG leaked internal note: ${label}`);
    }

    // Opt-in annotated mode still supports rendering the design note
    const annotatedSvg = renderArtworkSvg(dir.artwork, null, undefined, { includeDesignNote: true });
    assert.ok(annotatedSvg.includes(dir.artwork.idea!), "opt-in annotated SVG should include idea");
  }
});

test("P1-3: same brief generates 3 structurally distinct concepts in grayscale, while color-only marks palette variants", () => {
  const briefText =
    "「海风来信」音乐节海报，8月16日 19:30，青岛金沙滩，要求夕阳、吉他剪影、橘红与海蓝，立即购票";
  const { result } = runLocalExplore(briefText);
  assert.equal(result.newDirs.length, 3);

  const motifs = new Set(result.newDirs.map((d) => d.artwork.visualMotif));
  const layouts = new Set(result.newDirs.map((d) => d.artwork.layout));
  const concepts = new Set(result.newDirs.map((d) => d.concept));
  assert.equal(motifs.size, 3, "3 directions should use 3 distinct visual motifs");
  assert.equal(layouts.size, 3, "3 directions should use 3 distinct layouts");
  assert.equal(concepts.size, 3, "3 directions should have 3 distinct creative concepts");

  // Strip all hex colors so only pure geometry & typography structure remain
  const strippedGeometries = new Set(
    result.newDirs.map((d) =>
      renderArtworkSvg(d.artwork).replace(/#[0-9a-fA-F]{3,8}/g, "#GRAY"),
    ),
  );
  assert.equal(
    strippedGeometries.size,
    3,
    "even with all colors removed, all 3 directions must remain structurally distinct",
  );

  // Explicit color-only exploration keeps same motif and labels directions as 配色变体
  const facts = extractBriefFacts(briefText);
  const brief: CanvasNode = {
    id: 1,
    kind: "brief",
    x: 0,
    y: 0,
    width: 320,
    text: briefText,
    lockedFacts: facts,
  };
  const colorGen: CanvasNode = {
    id: 2,
    kind: "generate",
    x: 400,
    y: 0,
    width: 640,
    mode: "poster",
    directionCount: 3,
    exploreDimension: "palette",
  };
  const collected = collectExploreInputs([brief, colorGen], [{ from: 1, to: 2 }], colorGen, new Set());
  if (!collected.ok) throw new Error(collected.error);
  const colorOnly = buildExploreDirections({
    nodeId: 2,
    gen: colorGen,
    inputs: collected.data,
    aiConfig: LOCAL_AI,
    model: "",
    requestedTarget: "auto",
    aiDirs: null,
    styles: [],
    generatedImages: [null, null, null],
    sizes: [],
    reports: [],
    imageErrors: [],
    latencyMs: 10,
  });
  const colorMotifs = new Set(colorOnly.newDirs.map((d) => d.artwork.visualMotif));
  assert.equal(colorMotifs.size, 1, "color-only exploration should keep the same base motif");
  for (const dir of colorOnly.newDirs) {
    assert.match(dir.concept, /配色变体/, "color-only exploration should explicitly label 配色变体");
  }
});

test("P1-4: homepage remix preset carries chosen palette and layout into canvas mix node", () => {
  const ws = buildTemplateWorkspace("森林剪纸 × 票面分栏", "poster-demo", {
    colorId: "paper",
    layoutId: "ticket",
  });
  const paletteNode = ws.nodes.find((n) => n.kind === "palette");
  const mixNode = ws.nodes.find((n) => n.kind === "mix");
  assert.equal(paletteNode?.name, "森林剪纸");
  assert.equal(paletteNode?.lockColor, "#E09F3E");
  assert.ok(mixNode?.artwork, "mix node should have pre-composed preview artwork");
  assert.equal(mixNode.artwork.layout, "ticket");
  assert.equal(mixNode.artwork.bg, "#143125");
  assert.equal(mixNode.artwork.accent, "#E09F3E");
});

test("P1-5: isNodeOutsideViewport flags off-screen nodes at 1280x720 so viewport auto-pans", () => {
  assert.equal(
    isNodeOutsideViewport(
      { kind: "mix", x: 1320, y: 120, width: 360 },
      [0, 0],
      1,
      1280,
      720,
    ),
    true,
  );
  assert.equal(
    isNodeOutsideViewport(
      { kind: "mix", x: 420, y: 120, width: 360 },
      [0, 0],
      1,
      1280,
      720,
    ),
    false,
  );
});

test("P1-6: same-brief directions use distinct visual motifs and SVG geometry", () => {
  const { result } = runLocalExplore(
    "「海风来信」音乐节海报，8月16日 19:30，青岛金沙滩，要求夕阳、橘红与海蓝，立即购票",
  );
  const motifs = result.newDirs.map((d) => d.artwork.visualMotif);
  assert.deepEqual(motifs, ["sunset", "waveform", "collage"]);
  const svgs = result.newDirs.map((d) => renderArtworkSvg(d.artwork));
  assert.ok(svgs[0]!.includes('data-motif="sunset"'));
  assert.ok(svgs[1]!.includes('data-motif="waveform"'));
  assert.ok(svgs[2]!.includes('data-motif="collage"'));
});

test("P0-HTTP: safeRandomUUID works even when crypto.randomUUID is undefined (non-HTTPS IP)", () => {
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  assert.match(safeRandomUUID(), uuidRe);

  const origCrypto = globalThis.crypto;
  try {
    Object.defineProperty(globalThis, "crypto", {
      value: { getRandomValues: origCrypto.getRandomValues.bind(origCrypto) },
      configurable: true,
    });
    const fallbackId = safeRandomUUID();
    assert.match(fallbackId, uuidRe, "fallback UUID must remain valid RFC 4122 v4");
  } finally {
    Object.defineProperty(globalThis, "crypto", { value: origCrypto, configurable: true });
  }
});

test("P1-fitView: computeSafeFitViewport clears Topbar, LeftRail, right edge, and BottomDock", () => {
  const ws = buildTemplateWorkspace("森林剪纸 × 票面分栏", "poster-demo", {
    colorId: "paper",
    layoutId: "ticket",
  });
  const vw = 1280;
  const vh = 720;
  const vp = computeSafeFitViewport(ws.nodes, vw, vh);
  assert.ok(vp, "should compute safe viewport");
  for (const n of ws.nodes) {
    const left = n.x * vp.zoom + vp.x;
    const right = (n.x + n.width) * vp.zoom + vp.x;
    const top = n.y * vp.zoom + vp.y;
    assert.ok(left >= 87, `node ${n.id} clipped on left: ${left}`);
    assert.ok(right <= vw - 39, `node ${n.id} clipped on right: ${right}`);
    assert.ok(top >= 75, `node ${n.id} clipped under topbar: ${top}`);
  }
});

test("内测 · 分项锁定副标题、日期、场次、场馆、票价及名额，保留旧稿说明", async () => {
  const { editableFacts, resolvedBriefLocks, reviewFacts } = await import("../src/core/briefFacts.ts");
  const text = "标题：玻璃海。副标题：听见潮汐。票价 39.90 元。日期：2027年6月12日，时间：19:30，地点：厦门音乐厅。限额30人。按钮：立即购票。";
  const fields = editableFacts(text);
  assert.deepEqual(fields, {
    title: "玻璃海", subtitle: "听见潮汐", price: "票价 39.90 元", date: "2027年6月12日",
    time: "19:30", place: "厦门音乐厅", quota: "限额30人", cta: "立即购票",
  });
  const brief: CanvasNode = { id: 1, kind: "brief", x: 0, y: 0, width: 380, text,
    lockedFacts: { ...fields, place: "新音乐厅" } };
  const locked = resolvedBriefLocks(brief)!;
  assert.equal(locked.sub, "听见潮汐 · 2027年6月12日 19:30 · 新音乐厅 · 票价 39.90 元 · 限额30人");
  assert.equal(reviewFacts(brief).place, "新音乐厅");
  assert.equal(resolvedBriefLocks({ ...brief, lockedFacts: { sub: "旧版说明" } })?.sub, "旧版说明");
  const draft = runLocalExplore(text).result.newDirs[0]!.artwork;
  const edited: CanvasNode = { ...brief, kind: "edit", artwork: { ...draft, ...locked, sub: locked.sub!.replace("新音乐厅", "") } };
  assert.deepEqual(checkExportLockedFacts(edited, []).missing.map((f) => f.key), ["place"]);
  const svg = await editableSvg({ ...draft, ...locked, layout: "split" });
  const rendered = svg.match(/<text id="altera-sub"[^>]*>(.*?)<\/text>/s)?.[1]?.replace(/<[^>]*>/g, "");
  assert.equal(rendered, locked.sub);
});

test("内测 · 跨日、每日时段、价格干扰、门牌与楼层均不截断", () => {
  const examples = [
    ["时间：2027年6月12日—6月14日，每日 10:00-18:00，地点：青岛市美术馆。", "2027年6月12日—6月14日 每日 10:00-18:00 · 青岛市美术馆"],
    ["时间：2027-09-01 10:00 至 2027-09-02 16:00，地点：上海展览中心", "2027-09-01 10:00 至 2027-09-02 16:00 · 上海展览中心"],
    ["地址：上海市徐汇区龙腾大道2600号西岸艺术中心B馆。时间：9月5日 18:00。", "9月5日 18:00 · 上海市徐汇区龙腾大道2600号西岸艺术中心B馆"],
    ["时间：2027年5月12日 10:30，地点：书店一层 / 中庭。", "2027年5月12日 10:30 · 书店一层 / 中庭"],
    ["票价 12.10 元，时间：9月5日 14:00，地点：南京美术馆。", "9月5日 14:00 · 南京美术馆"],
  ] as const;
  for (const [input, expected] of examples) assert.equal(extractBriefFacts(input).sub, expected);
});

test("内测 · 否定词不参与配色匹配，底色和指定 HEX 在三稿中一致生效", async () => {
  const ice = inferSemanticPalette("咖啡馆开业，深蓝和冰蓝色，不要粉色。");
  assert.equal(ice.name, "冷调静谧");
  assert.equal(inferSemanticPalette("禁止黑白，用粉红色和白色").name, "柔粉花序");
  for (const dir of runLocalExplore("室内音乐节，黑底白字。").result.newDirs) {
    assert.ok(parseInt(dir.artwork.bg.slice(1, 3), 16) < 40);
    assert.ok(dir.artwork.colors.every(isAchromaticHex));
  }
  for (const dir of runLocalExplore("夜跑活动海报，黑色底，荧光黄作为强调色。").result.newDirs) {
    assert.ok(parseInt(dir.artwork.bg.slice(1, 3), 16) < 40);
  }
  for (const dir of runLocalExplore("标题：无界。背景色 #132B46，文字 #FAF3E2，强调色 #EF5350。").result.newDirs) {
    const svg = await editableSvg(dir.artwork);
    for (const hex of ["#132B46", "#FAF3E2", "#EF5350"]) assert.ok(svg.includes(hex));
  }
  assert.ok(inferSemanticPalette("背景色 #FFFFFF，文字 #FFFFFF").notice);
});

test("内测 · 场地不干扰剪纸，咖啡、建筑和海浪各有独立的主图", () => {
  for (const place of ["上海西岸美术馆", "上海西岸展厅"]) {
    const sample = runLocalExplore("标题：纸上春天。地点：" + place + "。绿色剪纸和杂志拼贴风格。");
    assert.equal(sample.result.newDirs[0]!.artwork.visualMotif, "papercut");
  }
  for (const [brief, motif] of [["咖啡馆", "coffee"], ["建筑摄影展", "facade"], ["潮汐", "tide"]] as const) {
    const drawings = runLocalExplore(brief + "主题海报，标题：相约").result.newDirs.map((d) => renderArtworkSvg(d.artwork));
    assert.ok(drawings.some((svg) => svg.includes('data-motif="' + motif + '"')));
  }
});

test("内测 · 四种首页 A、B、D 预览与新建画布的实际绘图参数逐一相同", async () => {
  const { buildHeroRemixGraph } = await import("../src/core/projects.ts");
  for (const colorId of ["sunset", "paper"] as const) {
    for (const layoutId of ["editorial", "ticket"] as const) {
      const { preview } = buildHeroRemixGraph({ colorId, layoutId });
      const ws = buildTemplateWorkspace("测试", "poster-demo", { colorId, layoutId });
      const directions = ws.nodes.find((n) => n.kind === "generate")!.directions!;
      const mix = ws.nodes.find((n) => n.kind === "mix")!;
      assert.deepEqual(preview.color, directions[0]!.artwork);
      assert.deepEqual(preview.layout, directions[1]!.artwork);
      assert.equal(await editableSvg(preview.combined), await editableSvg(mix.artwork!));
    }
  }
});
