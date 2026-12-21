import assert from "node:assert/strict";
import test from "node:test";
import {
  applyLockedPaletteToArtwork,
  auditArtworkPaletteCompliance,
} from "../src/core/artworkQuality.ts";
import { estimateExportDimensions } from "../src/core/exportImage.ts";
import { isLowVariancePlaceholder } from "../src/core/imageQuality.ts";
import { createInitialGraph } from "../src/core/initialGraph.ts";
import {
  formatCreditBalance,
  quoteExploreRun,
  type PlatformConfig,
} from "../src/core/platform.ts";
import { renderArtworkSvg, type ArtworkSpec } from "../src/core/posterSvg.ts";
import {
  duplicateProject,
  listProjects,
  renameProject,
  resolveProjectName,
  updateProjectMeta,
} from "../src/core/projects.ts";
import { detectPlaceholderImagePayload } from "../server/platform.ts";

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  return store;
}

test("P0 #1: duplicateProject deep-clones live workspace with verification and refuses silent 2-node data loss", async () => {
  installMemoryLocalStorage();
  const initial = createInitialGraph();
  updateProjectMeta("proj-live", { name: "月球漫游报名卡", nodeCount: initial.nodes.length });

  // Without liveWorkspace and without IndexedDB record, blank meta with >2 nodes must throw instead of losing nodes
  await assert.rejects(
    () => duplicateProject("proj-live"),
    /尚未完成本机同步|先打开原项目/,
  );

  // With liveWorkspace fallback, duplicateProject deep-clones and verifies exact node/edge counts
  const liveWorkspace = {
    schema: "altera.workspace.v1" as const,
    graphVersion: 2 as const,
    projectName: "月球漫游报名卡",
    nodes: initial.nodes,
    edges: initial.edges,
    techniques: [],
    savedAt: Date.now(),
  };
  const res = await duplicateProject("proj-live", liveWorkspace);
  assert.ok(res);
  assert.equal(res.meta.name, "月球漫游报名卡 副本");
  assert.equal(res.nodeCount, initial.nodes.length);
  assert.equal(res.edgeCount, initial.edges.length);
  assert.ok(listProjects().some((p) => p.id === res.meta.id && p.nodeCount === initial.nodes.length));
});

test("P0 #1: renameProject & resolveProjectName keep project title single-source-of-truth", async () => {
  installMemoryLocalStorage();
  updateProjectMeta("proj-title", { name: "旧标题", nodeCount: 6 });
  await renameProject("proj-title", "新活动海报");
  assert.equal(
    resolveProjectName("proj-title", "旧标题"),
    "新活动海报",
    "ProjectMeta authoritative title must beat stale savedName",
  );
});

test("P0 #2: credit balance formatting hides 999999 and quoteExploreRun produces itemized breakdown", () => {
  assert.equal(formatCreditBalance(999999), "无限积分");
  assert.equal(formatCreditBalance(40), "40 积分");
  assert.equal(formatCreditBalance(undefined), "");

  const platform: PlatformConfig = {
    quality: "balanced",
    maxTask: 120,
    agentPlan: true,
    routes: {
      plan: { model: "gemini-2.5-flash", provider: "OpenRouter", units: 2, version: "v1" },
      generate: { model: "seedream-4.0", provider: "火山方舟", units: 6, version: "v2" },
    },
  };

  const posterQuote = quoteExploreRun(platform, { isVisual: false, count: 3 });
  assert.ok(posterQuote);
  assert.equal(posterQuote.cost, 6);
  assert.equal(posterQuote.breakdown.length, 1);
  assert.equal(posterQuote.breakdown[0]!.quantity, 3);
  assert.equal(posterQuote.breakdown[0]!.unitLabel, "步");

  const visualQuote = quoteExploreRun(platform, { isVisual: true, hasMainImage: false, count: 2 });
  assert.ok(visualQuote);
  assert.equal(visualQuote.cost, 12);
  assert.equal(visualQuote.breakdown[0]!.quantity, 2);
  assert.equal(visualQuote.breakdown[0]!.unitLabel, "张");
});

test("P0 #3: initialGraph A/B/C obey locked #6247EF and color audit detects & snaps deviations", () => {
  const initial = createInitialGraph();
  const gen = initial.nodes.find((n) => n.kind === "generate")!;
  const pal = initial.nodes.find((n) => n.kind === "palette")!;
  assert.equal(pal.lockColor, "#6247EF");

  for (const dir of gen.directions ?? []) {
    const audit = auditArtworkPaletteCompliance(dir.artwork, {
      lockColor: pal.lockColor,
      lockedColors: pal.lockedColors,
    });
    assert.equal(
      audit.compliant,
      true,
      `Direction ${dir.label} must obey locked primary #6247EF (actual: ${audit.actualAccent})`,
    );
  }

  // Simulate a deviating orange artwork and verify audit + one-click snap back
  const rogue: ArtworkSpec = {
    ...gen.directions![1]!.artwork,
    accent: "#FF7749",
    layerColors: { cta: "#FF7749" },
  };
  const badAudit = auditArtworkPaletteCompliance(rogue, { lockColor: "#6247EF" });
  assert.equal(badAudit.compliant, false);
  assert.deepEqual(badAudit.missingHexes, ["#6247EF"]);

  const snapped = applyLockedPaletteToArtwork(rogue, {
    lockColor: "#6247EF",
    paletteColors: pal.colors,
  });
  const fixedAudit = auditArtworkPaletteCompliance(snapped, { lockColor: "#6247EF" });
  assert.equal(fixedAudit.compliant, true);
  assert.equal(fixedAudit.bgLocked, false);
  assert.equal(snapped.accent, "#6247EF");
  assert.equal(snapped.layerColors?.cta, "#6247EF");

  // Regression: locked background must be audited by role, not fooled by art.colors metadata injection
  const bgDrift: ArtworkSpec = {
    ...snapped,
    bg: "#00B4D8", // drifted cyan background
    layerColors: { ...snapped.layerColors, bg: "#00B4D8" },
    colors: ["#141413", "#6247EF", "#F5F2EB"], // metadata still claims locked bg
  };
  const bgAudit = auditArtworkPaletteCompliance(bgDrift, {
    lockColor: "#6247EF",
    lockedColors: ["#141413", "#6247EF"],
    paletteColors: ["#141413", "#6247EF", "#F5F2EB"],
  });
  assert.equal(bgAudit.bgLocked, true);
  assert.equal(bgAudit.bgCompliant, false);
  assert.equal(bgAudit.compliant, false);
  assert.ok(bgAudit.missingHexes.includes("#141413"));
});

test("P0 #4: estimateExportDimensions returns accurate 2x poster & native visual pixel dimensions", () => {
  const initial = createInitialGraph();
  const posterArt = initial.nodes.find((n) => n.kind === "generate")!.directions![0]!.artwork;
  const [pw, ph] = estimateExportDimensions(posterArt, 2);
  assert.ok(pw >= 1200 && ph >= 1600, `expected >= 1200x1600, got ${pw}x${ph}`);

  const visualArt: ArtworkSpec = {
    ...posterArt,
    mode: "visual",
    nativeSize: [1024, 1024],
    image: "data:image/png;base64,AAAA",
  };
  assert.deepEqual(estimateExportDimensions(visualArt, 2), [1024, 1024]);
});

test("P0 #5: placeholder detection rejects empty/SVG/flat images and posterSvg clamps CTA inside safe bounds", () => {
  assert.ok(detectPlaceholderImagePayload({ data: [{ b64_json: "" }] }));
  assert.ok(detectPlaceholderImagePayload({ data: [{ b64_json: "PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==" }] }));
  assert.ok(detectPlaceholderImagePayload({ data: [{ b64_json: "YWJj" }] }));
  assert.equal(
    detectPlaceholderImagePayload({ data: [{ b64_json: "A".repeat(120) }] }),
    null,
  );

  // Flat gray 16x16 RGBA pixel array must be flagged as low-variance placeholder
  const flatGray = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < flatGray.length; i += 4) {
    flatGray[i] = 128;
    flatGray[i + 1] = 128;
    flatGray[i + 2] = 128;
    flatGray[i + 3] = 255;
  }
  assert.equal(isLowVariancePlaceholder(flatGray), true);

  // Poster SVG uses gradient scrim (not hard solid rect) and keeps CTA inside safe viewport
  const initial = createInitialGraph();
  const heroArt = initial.nodes.find((n) => n.kind === "generate")!.directions![0]!.artwork;
  const svg = renderArtworkSvg(heroArt);
  assert.ok(svg.includes('id="heroTextScrim"'), "Hero layout should use smooth gradient scrim");
  const ctaMatch = svg.match(/data-layer="cta"[\s\S]*?<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/);
  assert.ok(ctaMatch, "CTA rect should be rendered");
  const ctaY = Number(ctaMatch[2]);
  const ctaH = Number(ctaMatch[4]);
  assert.ok(ctaY + ctaH <= 960 - 32, `CTA bottom (${ctaY + ctaH}) must stay inside safe bottom margin`);
});

test("P0 #1 regression: duplicateProject prefers fresher liveWorkspace over stale persisted state and blocks silent template reset on edited non-blank projects", async () => {
  const store = installMemoryLocalStorage();
  const initial = createInitialGraph();
  const now = Date.now();
  // Seed an edited poster-demo project whose IndexedDB payload is missing
  store.set(
    "altera_projects_index_v1",
    JSON.stringify([
      {
        id: "proj-edited-demo",
        name: "已改过的新品海报",
        template: "poster-demo",
        createdAt: now - 60_000,
        updatedAt: now,
        nodeCount: 6,
        accent: "#6247EF",
      },
    ]),
  );

  // Without liveWorkspace or IndexedDB, edited non-blank project must throw rather than cloning pristine demo template
  await assert.rejects(
    () => duplicateProject("proj-edited-demo"),
    /尚未完成本机同步|先打开原项目/,
  );

  // Persist an older 1-node snapshot in localStorage fallback, then pass a fresher full liveWorkspace
  store.set(
    "altera_workspace_v1:proj-edited-demo",
    JSON.stringify({
      schema: "altera.workspace.v1",
      graphVersion: 2,
      projectName: "旧快照",
      nodes: [initial.nodes[0]!],
      edges: [],
      techniques: [],
      savedAt: now - 30_000,
    }),
  );
  const liveWorkspace = {
    schema: "altera.workspace.v1" as const,
    graphVersion: 2 as const,
    projectName: "已改过的新品海报",
    nodes: initial.nodes,
    edges: initial.edges,
    techniques: [],
    savedAt: now,
  };
  const res = await duplicateProject("proj-edited-demo", liveWorkspace);
  assert.ok(res);
  assert.equal(
    res.nodeCount,
    initial.nodes.length,
    "duplicateProject must clone fresher liveWorkspace instead of stale persisted snapshot",
  );
});
