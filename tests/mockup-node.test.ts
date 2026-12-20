import assert from "node:assert/strict";
import test from "node:test";
import { syncEditInputs } from "../src/core/editInputs.ts";
import type { CanvasNode } from "../src/core/types.ts";
import type { Capabilities } from "../src/core/platform.ts";
import { connection, inputs, template } from "../src/features/exploration/graph.ts";
import {
  buildMockupAiPrompt,
  createDefaultMockupState,
  MOCKUP_LIGHTING_PRESETS,
  MOCKUP_SCENES,
  quoteMockupEdit,
  resolveMockupInput,
} from "../src/core/mockupEngine.ts";

test("mockup node accepts mutation/generate/edit/mix/asset upstream and replaces existing input", () => {
  assert.deepEqual(inputs.mockup, ["mutation", "material", "generate", "edit", "mix", "asset"]);

  const nodes = [
    { id: 1, kind: "generate" as const },
    { id: 2, kind: "edit" as const },
    { id: 3, kind: "brief" as const },
    { id: 4, kind: "mockup" as const },
  ];

  const ok = connection(nodes, [], 1, 4);
  assert.equal("error" in ok, false);
  assert.equal(ok.replace, undefined);

  // Connecting a second upstream replaces the first cleanly (single-source mockup)
  const replaceRes = connection(nodes, [{ from: 1, to: 4 }], 2, 4);
  assert.equal("error" in replaceRes, false);
  assert.deepEqual(replaceRes.replace, { from: 1, to: 4 });

  // Brief cannot connect directly to mockup
  const invalid = connection(nodes, [], 3, 4);
  assert.ok("error" in invalid);
});

test("实景样机只使用已应用且未过期的材质结果", () => {
  const src: CanvasNode = {
    id: 1, kind: "material", x: 0, y: 0, width: 320,
    image: "applied", materialResult: { stamp: "v1", method: "local" },
  };
  assert.equal(resolveMockupInput(src).visual?.image, "applied");
  assert.equal(resolveMockupInput({ ...src, materialResult: undefined }).visual, undefined);
  assert.equal(resolveMockupInput({ ...src, image: undefined }).visual, undefined);
  assert.equal(resolveMockupInput({ ...src, stale: true }).visual, undefined);
});

test("mockup engine exposes 6 commercial scenes, 3 lighting presets, and faithful AI refinement prompts", () => {
  assert.equal(MOCKUP_SCENES.length, 6);
  assert.equal(MOCKUP_LIGHTING_PRESETS.length, 3);

  const def = createDefaultMockupState();
  assert.equal(def.sceneId, "lightbox");
  assert.equal(def.fitMode, "cover");
  assert.equal(def.lighting, "natural");
  assert.equal(def.viewMode, "single");

  for (const scene of MOCKUP_SCENES) {
    const prompt = buildMockupAiPrompt(scene.id, "studio");
    assert.ok(prompt.includes("100% faithful"));
    assert.ok(prompt.includes(scene.aiPrompt));
  }
});

test("recipe template() allow-list never leaks mockup refined images", () => {
  const recipe = template(
    [
      {
        id: 10,
        kind: "mockup",
        x: 400,
        y: 200,
        // Extra private field should be stripped by template() allow-list
        ...({ mockup: { refinedImages: { lightbox: "data:image/png;base64,SECRET" } } } as Record<string, unknown>),
      },
    ],
    [],
  );
  const serialized = JSON.stringify(recipe);
  assert.equal(serialized.includes("SECRET"), false);
  assert.equal(recipe.nodes[0]?.kind, "mockup");
});

test("AI 实景只报价一张平台编辑图，遵守账号可用档位", () => {
  const edit = { model: "studio-edit", provider: "Test", units: 4, version: "v1" };
  const service: Capabilities = {
    catalog: { fast: { edit }, balanced: { edit: { ...edit, units: 7 } }, high: { generate: edit } },
    maxTask: 10,
    usage: { available: 8, limit: 30, held: 0, recent: [], resetsAt: "" },
  };
  const standard = quoteMockupEdit(service, "balanced");
  assert.equal(standard.cost, 7);
  assert.equal(standard.config.platform?.quality, "balanced");
  assert.equal(standard.config.imageModel, edit.model);
  assert.equal(standard.config.apiKey, "");
  assert.equal(quoteMockupEdit(service, "high").quality, "balanced");

  service.tier = { id: "free", label: "免费", allowedQualities: ["fast"], maxDirections: 3 };
  assert.equal(quoteMockupEdit(service, "balanced").cost, 4);
  assert.throws(() => quoteMockupEdit({ ...service, authRequired: true }, "fast"), /登录/);
  assert.throws(() => quoteMockupEdit({ ...service, maxTask: 2 }, "fast"), /单次上限/);
  service.usage.available = 3;
  assert.equal(quoteMockupEdit(service, "fast").shortfall, 1);
  service.catalog.fast = { generate: edit };
  assert.throws(() => quoteMockupEdit(service, "fast"), /暂无可用/);
});

test("样机仅复用仍在连线中的有效方向，不把已断开、暂停或失败的编辑历史当作当前稿", () => {
  const artwork = {
    mode: "visual" as const, layout: "hero" as const, ratio: "1:1", image: "sheep",
    colors: [], title: "", sub: "", badge: "", cta: "", bg: "#000000", accent: "#FFFFFF", fg: "#FFFFFF",
  };
  const direction = { id: "a", label: "A", concept: "主图", rationale: "", artwork };
  const gen: CanvasNode = {
    id: 1, kind: "generate", x: 0, y: 0, width: 480,
    stale: true, status: "stale", directions: [direction],
  };
  const edit: CanvasNode = {
    id: 2, kind: "edit", x: 600, y: 0, width: 320, editLink: { sourceId: 1, label: "A" },
  };
  const edges = [{ from: 1, to: 2 }];
  const linked = syncEditInputs([gen, edit], edges)[1]!;
  const result = resolveMockupInput(linked);
  assert.equal(result.visual?.image, "sheep");
  assert.equal(result.visual?.retained, true);
  assert.equal(linked.stale, true);
  for (const [source, wires] of [
    [gen, []],
    [{ ...gen, disabled: true }, edges],
    [{ ...gen, status: "error" }, edges],
    [{ ...gen, directions: [] }, edges],
    [{ ...gen, directions: [{ ...direction, error: "失败" }] }, edges],
  ] satisfies [CanvasNode, typeof edges][]) {
    const history = syncEditInputs([source, linked], wires)[1]!;
    assert.equal(history.artwork?.image, "sheep");
    assert.equal(resolveMockupInput(history).visual, undefined);
  }
  const current = syncEditInputs([{ ...gen, status: "ready", stale: false }, linked], edges)[1]!;
  assert.equal(resolveMockupInput(current).visual?.retained, false);
  assert.equal(resolveMockupInput({ ...current, image: "applied" }).visual?.image, "applied");
});
